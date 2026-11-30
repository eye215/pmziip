/**
 * KPI engine (F49 growth, F50 quality), formula version "kpi-1".
 * Pure and deterministic over normalized sessions. Rules: a zero
 * denominator is null (N/A), missing values are never 0, users are counted
 * as unique ids per bucket and never added across buckets, "new" means
 * first seen inside the observed data, durations need a real completion
 * time (updated_at is never used).
 */
export const KPI_VERSION = "kpi-1";

export type KpiSession = {
  session_id: string;
  user_id: string | null;
  started_at: string;
  completed_at: string | null;
  is_completed: boolean;
  country: string | null;
  subsidiary: string | null;
  language: string | null;
  scenario: string | null;
  score: number | null;
  duration: number | null;
  is_test_user: boolean | null;
  /** Collection unit/schema (e.g. Coach DB V1 vs V2); windows with different units are not compared. */
  unit?: string | null;
};
export type Grain = "day" | "week" | "month";
export type KpiParams = {
  timeZone: string;
  grain: Grain;
  /** Inclusive local dates YYYY-MM-DD. */
  from: string;
  to: string;
  excludeTest: boolean;
};

const ratio = (n: number, d: number) => (d === 0 ? null : n / d);
const growth = (cur: number, prev: number | null) =>
  prev === null || prev === 0 ? null : (cur - prev) / prev;

const fmts = new Map<string, Intl.DateTimeFormat>();
/** Local calendar date YYYY-MM-DD of an instant. */
export function localDate(iso: string, timeZone: string) {
  if (timeZone === "UTC") return iso.slice(0, 10);
  let f = fmts.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    });
    fmts.set(timeZone, f);
  }
  return f.format(new Date(iso));
}
const dayNum = (d: string) =>
  Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)) / 86400000;
const fromDayNum = (n: number) =>
  new Date(n * 86400000).toISOString().slice(0, 10);
/** Bucket key: the day, ISO week start (Monday) or month. */
export function bucketOf(day: string, grain: Grain) {
  if (grain === "day") return day;
  if (grain === "month") return day.slice(0, 7);
  const n = dayNum(day);
  const dow = (new Date(n * 86400000).getUTCDay() + 6) % 7; // Monday = 0
  return fromDayNum(n - dow);
}
export function previousRange(from: string, to: string) {
  const len = dayNum(to) - dayNum(from) + 1;
  return {
    from: fromDayNum(dayNum(from) - len),
    to: fromDayNum(dayNum(from) - 1),
    days: len,
  };
}

export type GrowthBucket = {
  bucket: string;
  activeUsers: number;
  sessions: number;
  newUsers: number;
  cumulativeUsers: number;
  sessionsPerUser: number | null;
  activeUsersGrowth: number | null;
  sessionsGrowth: number | null;
};
export type PeriodSummary = {
  activeUsers: number;
  sessions: number;
  newUsers: number;
  sessionsPerUser: number | null;
};
export type QualityStats = {
  started: number;
  completed: number;
  incomplete: number;
  sessionCompletionRate: number | null;
  userCompletionRate: number | null;
  scoreCount: number;
  scoreAvg: number | null;
  scoreMedian: number | null;
  scoreDistribution: { value: string; count: number }[];
  durationCount: number;
  durationMedianSec: number | null;
  durationAvgSec: number | null;
};
export type DimRow = {
  key: string;
  sessions: number;
  completed: number;
  rate: number | null;
  users: number;
};
export type KpiResult = {
  version: string;
  params: KpiParams;
  observedFrom: string | null;
  observedTo: string | null;
  excludedTest: number;
  current: PeriodSummary;
  previous: PeriodSummary & { from: string; to: string; covered: boolean };
  growth: {
    activeUsers: number | null;
    sessions: number | null;
    newUsers: number | null;
  };
  buckets: GrowthBucket[];
  quality: QualityStats;
  dims: Record<"country" | "subsidiary" | "language" | "scenario", DimRow[]>;
};

function median(sorted: number[]) {
  if (!sorted.length) return null;
  const m = sorted.length >> 1;
  return sorted.length % 2 ? sorted[m] : (sorted[m - 1] + sorted[m]) / 2;
}

function summary(
  rows: { s: KpiSession; day: string }[],
  firstSeen: Map<string, string>,
  from: string,
  to: string,
): PeriodSummary {
  const users = new Set<string>();
  let fresh = 0;
  for (const { s } of rows) if (s.user_id) users.add(s.user_id);
  for (const u of users) {
    const f = firstSeen.get(u)!;
    if (f >= from && f <= to) fresh++;
  }
  return {
    activeUsers: users.size,
    sessions: rows.length,
    newUsers: fresh,
    sessionsPerUser: ratio(rows.length, users.size),
  };
}

export function computeKpis(all: KpiSession[], p: KpiParams): KpiResult {
  if (p.from > p.to) throw new Error("기간 시작이 끝보다 늦습니다.");
  let excludedTest = 0;
  // Unique sessions (first by session_id), test users excluded when asked.
  const seen = new Set<string>();
  const rows: { s: KpiSession; day: string }[] = [];
  for (const s of all) {
    if (seen.has(s.session_id)) continue;
    seen.add(s.session_id);
    if (p.excludeTest && s.is_test_user === true) {
      excludedTest++;
      continue;
    }
    rows.push({ s, day: localDate(s.started_at, p.timeZone) });
  }
  rows.sort((a, b) =>
    a.s.started_at < b.s.started_at
      ? -1
      : a.s.started_at > b.s.started_at
        ? 1
        : 0,
  );
  const firstSeen = new Map<string, string>();
  for (const r of rows)
    if (r.s.user_id && !firstSeen.has(r.s.user_id))
      firstSeen.set(r.s.user_id, r.day);
  const observedFrom = rows[0]?.day ?? null;
  const observedTo = rows.at(-1)?.day ?? null;
  const inRange = (d: string, a: string, b: string) => d >= a && d <= b;
  const cur = rows.filter((r) => inRange(r.day, p.from, p.to));
  const prevR = previousRange(p.from, p.to);
  const prev = rows.filter((r) => inRange(r.day, prevR.from, prevR.to));
  const current = summary(cur, firstSeen, p.from, p.to);
  const prevSummary = summary(prev, firstSeen, prevR.from, prevR.to);
  // The previous window counts only if the data covers it.
  const covered = observedFrom !== null && observedFrom <= prevR.from;

  // Buckets: per-bucket unique users, never summed across buckets.
  const byBucket = new Map<string, { s: KpiSession; day: string }[]>();
  for (const r of cur) {
    const k = bucketOf(r.day, p.grain);
    const l = byBucket.get(k);
    if (l) l.push(r);
    else byBucket.set(k, [r]);
  }
  const cumulative = new Set<string>();
  for (const r of rows)
    if (r.day < p.from && r.s.user_id) cumulative.add(r.s.user_id);
  const buckets: GrowthBucket[] = [];
  let last: GrowthBucket | null = null;
  for (const k of [...byBucket.keys()].sort()) {
    const list = byBucket.get(k)!;
    const users = new Set<string>();
    let fresh = 0;
    for (const { s } of list) if (s.user_id) users.add(s.user_id);
    for (const u of users) {
      if (bucketOf(firstSeen.get(u)!, p.grain) === k) fresh++;
      cumulative.add(u);
    }
    const b: GrowthBucket = {
      bucket: k,
      activeUsers: users.size,
      sessions: list.length,
      newUsers: fresh,
      cumulativeUsers: cumulative.size,
      sessionsPerUser: ratio(list.length, users.size),
      activeUsersGrowth: growth(users.size, last?.activeUsers ?? null),
      sessionsGrowth: growth(list.length, last?.sessions ?? null),
    };
    buckets.push(b);
    last = b;
  }

  // Quality over the current period.
  const completed = cur.filter((r) => r.s.is_completed);
  const startedUsers = new Set(
    cur.map((r) => r.s.user_id).filter(Boolean) as string[],
  );
  const doneUsers = new Set(
    completed.map((r) => r.s.user_id).filter(Boolean) as string[],
  );
  const scores = cur
    .map((r) => r.s.score)
    .filter((x): x is number => x !== null && Number.isFinite(x))
    .sort((a, b) => a - b);
  const dist = new Map<string, number>();
  for (const v of scores) {
    const k = Number.isInteger(v) ? String(v) : v.toFixed(1);
    dist.set(k, (dist.get(k) ?? 0) + 1);
  }
  const durations = completed
    .map(({ s }) =>
      s.duration !== null
        ? s.duration
        : s.completed_at
          ? (Date.parse(s.completed_at) - Date.parse(s.started_at)) / 1000
          : null,
    )
    .filter((x): x is number => x !== null && Number.isFinite(x) && x >= 0)
    .sort((a, b) => a - b);
  const quality: QualityStats = {
    started: cur.length,
    completed: completed.length,
    incomplete: cur.length - completed.length,
    sessionCompletionRate: ratio(completed.length, cur.length),
    userCompletionRate: ratio(doneUsers.size, startedUsers.size),
    scoreCount: scores.length,
    scoreAvg: scores.length
      ? scores.reduce((a, b) => a + b, 0) / scores.length
      : null,
    scoreMedian: median(scores),
    scoreDistribution: [...dist]
      .map(([value, count]) => ({ value, count }))
      .sort((a, b) => Number(a.value) - Number(b.value)),
    durationCount: durations.length,
    durationMedianSec: median(durations),
    durationAvgSec: durations.length
      ? durations.reduce((a, b) => a + b, 0) / durations.length
      : null,
  };
  const dim = (pick: (s: KpiSession) => string | null): DimRow[] => {
    const m = new Map<
      string,
      { sessions: number; completed: number; users: Set<string> }
    >();
    for (const { s } of cur) {
      const k = pick(s) ?? "미확인";
      const g = m.get(k) ?? {
        sessions: 0,
        completed: 0,
        users: new Set<string>(),
      };
      g.sessions++;
      if (s.is_completed) g.completed++;
      if (s.user_id) g.users.add(s.user_id);
      m.set(k, g);
    }
    return [...m]
      .map(([key, g]) => ({
        key,
        sessions: g.sessions,
        completed: g.completed,
        rate: ratio(g.completed, g.sessions),
        users: g.users.size,
      }))
      .sort((a, b) => b.sessions - a.sessions || (a.key < b.key ? -1 : 1));
  };
  return {
    version: KPI_VERSION,
    params: p,
    observedFrom,
    observedTo,
    excludedTest,
    current,
    previous: { ...prevSummary, from: prevR.from, to: prevR.to, covered },
    growth: covered
      ? {
          activeUsers: growth(current.activeUsers, prevSummary.activeUsers),
          sessions: growth(current.sessions, prevSummary.sessions),
          newUsers: growth(current.newUsers, prevSummary.newUsers),
        }
      : { activeUsers: null, sessions: null, newUsers: null },
    buckets,
    quality,
    dims: {
      country: dim((s) => s.country),
      subsidiary: dim((s) => s.subsidiary),
      language: dim((s) => s.language),
      scenario: dim((s) => s.scenario),
    },
  };
}

/** Relative growth vs a platform/other service in the same unit. */
export function relativeGrowth(
  service: number | null,
  platform: number | null,
) {
  return service === null || platform === null ? null : service - platform;
}

/** Rows of a stored "sessions" import or Coach DB import → KpiSession. */
export function toKpiSession(
  r: Record<string, unknown>,
  kind: "sessions" | "coach_db",
): KpiSession | null {
  const str = (v: unknown) =>
    v === null || v === undefined || v === "" ? null : String(v);
  const num = (v: unknown) =>
    typeof v === "number" && Number.isFinite(v) ? v : null;
  const sid = str(r.session_id);
  const started = str(r.started_at);
  if (!sid || !started) return null;
  if (kind === "coach_db")
    return {
      session_id: `${r.version}|${sid}`,
      user_id: str(r.user_id),
      started_at: started,
      completed_at: null, // the DB rows have no real completion time
      is_completed: r.is_completed === true,
      country: str(r.country_code),
      subsidiary: null,
      language: null,
      scenario:
        str(r.sales_case) ??
        str(r.scenario_id) ??
        (r.version === "V1" ? `V1 Stage ${r.stage_no ?? "?"}` : null),
      score: num(r.score),
      duration: null,
      is_test_user: null,
      unit: str(r.version),
    };
  return {
    session_id: sid,
    user_id: str(r.user_id),
    started_at: started,
    completed_at: str(r.completed_at),
    is_completed: r.is_completed === true,
    country: str(r.country),
    subsidiary: str(r.subsidiary),
    language: str(r.language),
    scenario: str(r.scenario_id) ?? str(r.scenario_type),
    score: num(r.score),
    duration: num(r.duration),
    is_test_user: typeof r.is_test_user === "boolean" ? r.is_test_user : null,
  };
}
