import { localDate, type KpiSession } from "./kpi";

/**
 * Reuse and retention (F51), formula "retention-1". Pure, deterministic.
 * - "First use" is the first day seen in the observed data (it can be
 *   earlier in reality when the data starts later) — labelled as such.
 * - D-N exact = used on first day + N; D-N within = used on any day in
 *   (first day, first day + N]. Both only for users whose first day + N is
 *   inside the observed data; otherwise "미집계" (null), never 0%.
 * - Month cells count only fully observed months; partial ones are null.
 * - Same-day repeat use and use on different days are reported apart.
 */
export const RETENTION_VERSION = "retention-1";
export const RETENTION_DAYS = [1, 7, 14, 30] as const;

export type RetentionParams = {
  timeZone: string;
  from: string;
  to: string;
  excludeTest: boolean;
};
type Rate = { rate: number | null; numerator: number; denominator: number };
const rate = (n: number, d: number): Rate => ({
  rate: d === 0 ? null : n / d,
  numerator: n,
  denominator: d,
});

const dn = (d: string) =>
  Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)) / 86400000;
const addMonths = (m: string, k: number) => {
  const y = +m.slice(0, 4);
  const mo = +m.slice(5, 7) - 1 + k;
  return `${y + Math.floor(mo / 12)}-${String((((mo % 12) + 12) % 12) + 1).padStart(2, "0")}`;
};
const monthEnd = (m: string) =>
  new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7), 0))
    .toISOString()
    .slice(0, 10);

export type RetentionResult = {
  version: string;
  params: RetentionParams;
  observedFrom: string | null;
  observedTo: string | null;
  /** True when the data starts after the period start (first uses may be earlier in reality). */
  dataStartsLate: boolean;
  activeUsers: number;
  repeatSessions: Rate; // users with ≥2 sessions in the period
  repeatDays: Rate; // users with sessions on ≥2 different days in the period
  repeatCompletions: Rate; // users with ≥2 completed sessions in the period
  sameDayOnlyRepeat: number; // ≥2 sessions but all on one day
  dExact: Record<(typeof RETENTION_DAYS)[number], Rate>;
  dWithin: Record<(typeof RETENTION_DAYS)[number], Rate>;
  nextMonth: { month: string; rate: Rate | null }[];
  cohorts: { month: string; size: number; cells: (number | null)[] }[];
  usageDistribution: { bucket: string; users: number }[];
  reuseIntervalMedianDays: number | null;
  scenariosPerUser: number | null;
  completedScenariosPerUser: number | null;
};

const BUCKETS: [string, number, number][] = [
  ["1회", 1, 1],
  ["2회", 2, 2],
  ["3회", 3, 3],
  ["4~5회", 4, 5],
  ["6~10회", 6, 10],
  ["11회 이상", 11, Infinity],
];

export function computeRetention(
  all: KpiSession[],
  p: RetentionParams,
  maxCohortMonths = 12,
): RetentionResult {
  if (p.from > p.to) throw new Error("기간 시작이 끝보다 늦습니다.");
  const seen = new Set<string>();
  // Per user: set of days, sessions, completions, scenarios (whole data).
  type U = { days: Set<string>; first: string };
  const users = new Map<string, U>();
  const inPeriod: { s: KpiSession; day: string }[] = [];
  let observedFrom: string | null = null;
  let observedTo: string | null = null;
  for (const s of all) {
    if (seen.has(s.session_id)) continue;
    seen.add(s.session_id);
    if (p.excludeTest && s.is_test_user === true) continue;
    const day = localDate(s.started_at, p.timeZone);
    if (!observedFrom || day < observedFrom) observedFrom = day;
    if (!observedTo || day > observedTo) observedTo = day;
    if (s.user_id) {
      const u = users.get(s.user_id) ?? { days: new Set<string>(), first: day };
      u.days.add(day);
      if (day < u.first) u.first = day;
      users.set(s.user_id, u);
    }
    if (day >= p.from && day <= p.to) inPeriod.push({ s, day });
  }
  // Period behaviour per user.
  const per = new Map<
    string,
    {
      sessions: number;
      completions: number;
      days: Set<string>;
      scen: Set<string>;
      doneScen: Set<string>;
    }
  >();
  for (const { s, day } of inPeriod) {
    if (!s.user_id) continue;
    const g = per.get(s.user_id) ?? {
      sessions: 0,
      completions: 0,
      days: new Set(),
      scen: new Set(),
      doneScen: new Set(),
    };
    g.sessions++;
    g.days.add(day);
    if (s.is_completed) g.completions++;
    if (s.scenario) {
      g.scen.add(s.scenario);
      if (s.is_completed) g.doneScen.add(s.scenario);
    }
    per.set(s.user_id, g);
  }
  const active = per.size;
  let rs = 0,
    rd = 0,
    rc = 0,
    sameDay = 0,
    scen = 0,
    doneScen = 0;
  const intervals: number[] = [];
  const dist = BUCKETS.map(([b]) => ({ bucket: b, users: 0 }));
  for (const g of per.values()) {
    if (g.sessions >= 2) rs++;
    if (g.days.size >= 2) rd++;
    if (g.sessions >= 2 && g.days.size === 1) sameDay++;
    if (g.completions >= 2) rc++;
    scen += g.scen.size;
    doneScen += g.doneScen.size;
    const i = BUCKETS.findIndex(
      ([, lo, hi]) => g.sessions >= lo && g.sessions <= hi,
    );
    dist[i].users++;
    const ds = [...g.days].sort();
    for (let k = 1; k < ds.length; k++)
      intervals.push(dn(ds[k]) - dn(ds[k - 1]));
  }
  intervals.sort((a, b) => a - b);
  const median = intervals.length
    ? intervals.length % 2
      ? intervals[intervals.length >> 1]
      : (intervals[intervals.length / 2 - 1] +
          intervals[intervals.length / 2]) /
        2
    : null;

  // D-N: users whose first observed day is in the period and matured.
  const end = observedTo ? dn(observedTo) : -Infinity;
  const cohortUsers = [...users.values()].filter(
    (u) => u.first >= p.from && u.first <= p.to,
  );
  const dExact = {} as RetentionResult["dExact"];
  const dWithin = {} as RetentionResult["dWithin"];
  for (const N of RETENTION_DAYS) {
    let den = 0,
      ex = 0,
      wi = 0;
    for (const u of cohortUsers) {
      const f = dn(u.first);
      if (f + N > end) continue; // not observable yet → excluded, not 0
      den++;
      let exact = false,
        within = false;
      for (const d of u.days) {
        const k = dn(d) - f;
        if (k === N) exact = true;
        if (k >= 1 && k <= N) within = true;
      }
      if (exact) ex++;
      if (within) wi++;
    }
    dExact[N] = rate(ex, den);
    dWithin[N] = rate(wi, den);
  }

  // Months fully observed.
  /** A month counts only when the data covers all of it. */
  const fullyObserved = (m: string) =>
    observedFrom !== null &&
    observedTo !== null &&
    observedFrom <= `${m}-01` &&
    monthEnd(m) <= observedTo;
  const monthActive = new Map<string, Set<string>>();
  for (const [id, u] of users)
    for (const d of u.days) {
      const m = d.slice(0, 7);
      const s = monthActive.get(m) ?? new Set<string>();
      s.add(id);
      monthActive.set(m, s);
    }
  const months: string[] = [];
  for (let m = p.from.slice(0, 7); m <= p.to.slice(0, 7); m = addMonths(m, 1))
    months.push(m);
  const nextMonth = months.map((m) => {
    const now = monthActive.get(m) ?? new Set<string>();
    const nxt = addMonths(m, 1);
    if (!now.size || !fullyObserved(nxt)) return { month: m, rate: null };
    const later = monthActive.get(nxt) ?? new Set<string>();
    let k = 0;
    for (const u of now) if (later.has(u)) k++;
    return { month: m, rate: rate(k, now.size) };
  });
  const cohorts = months.map((m) => {
    const members = [...users]
      .filter(([, u]) => u.first.slice(0, 7) === m)
      .map(([id]) => id);
    const cells: (number | null)[] = [];
    for (let k = 0; k < maxCohortMonths; k++) {
      const mk = addMonths(m, k);
      if (!members.length || !(k === 0 || fullyObserved(mk))) {
        cells.push(null);
        continue;
      }
      const act = monthActive.get(mk) ?? new Set<string>();
      cells.push(members.filter((u) => act.has(u)).length / members.length);
    }
    return { month: m, size: members.length, cells };
  });
  return {
    version: RETENTION_VERSION,
    params: p,
    observedFrom,
    observedTo,
    dataStartsLate: observedFrom !== null && observedFrom > p.from,
    activeUsers: active,
    repeatSessions: rate(rs, active),
    repeatDays: rate(rd, active),
    repeatCompletions: rate(rc, active),
    sameDayOnlyRepeat: sameDay,
    dExact,
    dWithin,
    nextMonth,
    cohorts,
    usageDistribution: dist,
    reuseIntervalMedianDays: median,
    scenariosPerUser: active ? scen / active : null,
    completedScenariosPerUser: active ? doneScen / active : null,
  };
}
