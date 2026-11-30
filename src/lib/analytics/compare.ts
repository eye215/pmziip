import { localDate, type KpiSession } from "./kpi";

/**
 * Before/after comparison of a release (F52), formula "compare-1".
 * Windows in the project's local dates: before = [D − beforeDays, D − 1],
 * after = [D + stabilization + 1, D + stabilization + afterDays]; the
 * release day and the stabilization days are left out. A window that is
 * not fully inside the observed data, or windows built from different
 * collection units (event/schema change), make the comparison
 * "비교 불가" with the reason. Changes are observations, never causes.
 */
export const COMPARE_VERSION = "compare-1";

export type CompareParams = {
  releaseDate: string;
  beforeDays: number;
  afterDays: number;
  stabilizationDays: number;
  timeZone: string;
  excludeTest: boolean;
  /** Empty = all countries. */
  countries: string[];
};
export type WindowStats = {
  from: string;
  to: string;
  days: number;
  sessions: number;
  activeUsers: number;
  completed: number;
  sessionCompletionRate: number | null;
  userCompletionRate: number | null;
  scoreAvg: number | null;
  units: string[];
};
export type MetricChange = {
  key:
    | "sessions"
    | "activeUsers"
    | "completed"
    | "sessionCompletionRate"
    | "userCompletionRate"
    | "scoreAvg";
  label: string;
  kind: "count" | "rate" | "score";
  before: number | null;
  after: number | null;
  diff: number | null;
  /** Relative change (after − before) / before; counts and scores only. */
  change: number | null;
  /** after ÷ before; counts only. */
  multiple: number | null;
  /** Counts per 30 days, to compare windows of different length. */
  beforePerMonth: number | null;
  afterPerMonth: number | null;
};
export type Comparison = {
  version: string;
  params: CompareParams;
  before: WindowStats;
  after: WindowStats;
  comparable: boolean;
  reasons: string[];
  metrics: MetricChange[];
  platform: {
    before: WindowStats;
    after: WindowStats;
    sessionsChange: number | null;
    usersChange: number | null;
  } | null;
  relative: { sessions: number | null; activeUsers: number | null } | null;
  weekly: {
    week: string;
    sessions: number;
    completionRate: number | null;
    phase: "before" | "release" | "after" | "other";
  }[];
};

const dn = (d: string) =>
  Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)) / 86400000;
const fd = (n: number) => new Date(n * 86400000).toISOString().slice(0, 10);
const ratio = (n: number, d: number) => (d === 0 ? null : n / d);

function windowStats(
  rows: { s: KpiSession; day: string }[],
  from: string,
  to: string,
): WindowStats {
  const inW = rows.filter((r) => r.day >= from && r.day <= to);
  const users = new Set<string>();
  const doneUsers = new Set<string>();
  let completed = 0;
  const scores: number[] = [];
  const units = new Set<string>();
  for (const { s } of inW) {
    if (s.user_id) users.add(s.user_id);
    if (s.is_completed) {
      completed++;
      if (s.user_id) doneUsers.add(s.user_id);
    }
    if (s.score !== null && Number.isFinite(s.score)) scores.push(s.score);
    if (s.unit) units.add(s.unit);
  }
  return {
    from,
    to,
    days: dn(to) - dn(from) + 1,
    sessions: inW.length,
    activeUsers: users.size,
    completed,
    sessionCompletionRate: ratio(completed, inW.length),
    userCompletionRate: ratio(doneUsers.size, users.size),
    scoreAvg: scores.length
      ? scores.reduce((a, b) => a + b, 0) / scores.length
      : null,
    units: [...units].sort(),
  };
}

function prepare(all: KpiSession[], p: CompareParams) {
  const seen = new Set<string>();
  const rows: { s: KpiSession; day: string }[] = [];
  for (const s of all) {
    if (seen.has(s.session_id)) continue;
    seen.add(s.session_id);
    if (p.excludeTest && s.is_test_user === true) continue;
    if (p.countries.length && !(s.country && p.countries.includes(s.country)))
      continue;
    rows.push({ s, day: localDate(s.started_at, p.timeZone) });
  }
  return rows;
}

export function windowsOf(p: CompareParams) {
  const d = dn(p.releaseDate);
  return {
    before: { from: fd(d - p.beforeDays), to: fd(d - 1) },
    after: {
      from: fd(d + p.stabilizationDays + 1),
      to: fd(d + p.stabilizationDays + p.afterDays),
    },
  };
}

export function compareRelease(
  all: KpiSession[],
  p: CompareParams,
  platformAll?: KpiSession[],
): Comparison {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(p.releaseDate))
    throw new Error("배포일을 정해 주세요.");
  if (p.beforeDays < 1 || p.afterDays < 1)
    throw new Error("비교 기간은 1일 이상이어야 합니다.");
  const rows = prepare(all, p);
  const w = windowsOf(p);
  const before = windowStats(rows, w.before.from, w.before.to);
  const after = windowStats(rows, w.after.from, w.after.to);
  // Coverage uses all rows (filters do not shrink what was collected).
  const days = prepare(all, { ...p, countries: [] })
    .map((r) => r.day)
    .sort();
  const obsFrom = days[0] ?? null;
  const obsTo = days.at(-1) ?? null;
  const reasons: string[] = [];
  if (!obsFrom || obsFrom > w.before.from)
    reasons.push(
      `개편 전 기간(${w.before.from}~)이 관측 데이터 시작(${obsFrom ?? "없음"})보다 이름`,
    );
  if (!obsTo || obsTo < w.after.to)
    reasons.push(
      `개편 후 기간(~${w.after.to})이 관측 데이터 끝(${obsTo ?? "없음"})보다 늦음`,
    );
  const unitChanged =
    before.units.length &&
    after.units.length &&
    before.units.join() !== after.units.join();
  if (unitChanged)
    reasons.push(
      `집계 단위가 바뀜(${before.units.join("·")} → ${after.units.join("·")}): 다른 단위의 숫자를 그대로 비교하지 않음`,
    );
  if (!before.sessions) reasons.push("개편 전 기간에 세션이 없음");
  const comparable = reasons.length === 0;
  const metric = (
    key: MetricChange["key"],
    label: string,
    kind: MetricChange["kind"],
  ): MetricChange => {
    const b = before[key];
    const a = after[key];
    const ok = comparable && a !== null && b !== null;
    const perMonth = (v: number | null, d: number) =>
      kind === "count" && v !== null ? (v / d) * 30 : null;
    return {
      key,
      label,
      kind,
      before: b,
      after: a,
      diff: ok ? a! - b! : null,
      change: ok && kind !== "rate" && b !== 0 ? (a! - b!) / b! : null,
      multiple: ok && kind === "count" && b !== 0 ? a! / b! : null,
      beforePerMonth: perMonth(b, before.days),
      afterPerMonth: perMonth(a, after.days),
    };
  };
  const metrics = [
    metric("sessions", "이용 건수(세션)", "count"),
    metric("activeUsers", "활성 사용자", "count"),
    metric("completed", "완료 세션", "count"),
    metric("sessionCompletionRate", "세션 완료율", "rate"),
    metric("userCompletionRate", "사용자 완료율", "rate"),
    metric("scoreAvg", "평균 점수", "score"),
  ];
  let platform: Comparison["platform"] = null;
  let relative: Comparison["relative"] = null;
  if (platformAll) {
    const pr = prepare(platformAll, { ...p, countries: [] });
    const pb = windowStats(pr, w.before.from, w.before.to);
    const pa = windowStats(pr, w.after.from, w.after.to);
    const ch = (a: number, b: number) => (b === 0 ? null : (a - b) / b);
    platform = {
      before: pb,
      after: pa,
      sessionsChange: ch(pa.sessions, pb.sessions),
      usersChange: ch(pa.activeUsers, pb.activeUsers),
    };
    const s = metrics.find((m) => m.key === "sessions")!.change;
    const u = metrics.find((m) => m.key === "activeUsers")!.change;
    relative = {
      sessions:
        s === null || platform.sessionsChange === null
          ? null
          : s - platform.sessionsChange,
      activeUsers:
        u === null || platform.usersChange === null
          ? null
          : u - platform.usersChange,
    };
  }
  // Weekly trend around the release (Monday weeks), phase-tagged.
  const start = dn(w.before.from);
  const end = dn(w.after.to);
  const weeks = new Map<string, { s: number; c: number }>();
  for (const { s, day } of rows) {
    const n = dn(day);
    if (n < start || n > end) continue;
    const wk = fd(n - ((new Date(n * 86400000).getUTCDay() + 6) % 7));
    const g = weeks.get(wk) ?? { s: 0, c: 0 };
    g.s++;
    if (s.is_completed) g.c++;
    weeks.set(wk, g);
  }
  const phaseOf = (wk: string): Comparison["weekly"][number]["phase"] => {
    const a = dn(wk);
    const b = a + 6;
    const r = dn(p.releaseDate);
    if (a <= r && r <= b) return "release";
    if (b <= dn(w.before.to)) return "before";
    if (a >= dn(w.after.from)) return "after";
    return "other";
  };
  const weekly = [...weeks]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([week, g]) => ({
      week,
      sessions: g.s,
      completionRate: ratio(g.c, g.s),
      phase: phaseOf(week),
    }));
  return {
    version: COMPARE_VERSION,
    params: p,
    before,
    after,
    comparable,
    reasons,
    metrics,
    platform,
    relative,
    weekly,
  };
}
