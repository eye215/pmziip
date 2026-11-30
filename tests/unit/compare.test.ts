import { describe, expect, it } from "vitest";
import type { KpiSession } from "../../src/lib/analytics/kpi";
import { compareRelease, windowsOf } from "../../src/lib/analytics/compare";

// Synthetic sessions, numbers worked out by hand.
let n = 0;
const s = (
  user: string,
  day: string,
  done: boolean,
  extra: Partial<KpiSession> = {},
): KpiSession => ({
  session_id: `c${n++}`,
  user_id: user,
  started_at: `${day}T03:00:00Z`,
  completed_at: null,
  is_completed: done,
  country: "KR",
  subsidiary: null,
  language: null,
  scenario: null,
  score: null,
  duration: null,
  is_test_user: null,
  ...extra,
});
const p = {
  releaseDate: "2026-03-15",
  beforeDays: 7,
  afterDays: 7,
  stabilizationDays: 2,
  timeZone: "UTC",
  excludeTest: true,
  countries: [] as string[],
};
// before = 03-08..03-14, release 03-15, stabilization 03-16..17, after = 03-18..03-24
const data = [
  s("a", "2026-03-01", false), // before observation start (coverage)
  s("a", "2026-03-08", false, { score: 3 }),
  s("b", "2026-03-10", true, { score: 4 }),
  s("a", "2026-03-15", true), // release day: excluded
  s("c", "2026-03-16", true), // stabilization: excluded
  s("a", "2026-03-18", true, { score: 5 }),
  s("b", "2026-03-19", true, { score: 5 }),
  s("c", "2026-03-20", true),
  s("d", "2026-03-24", false, { country: "US" }),
];

describe("compare-1", () => {
  it("windows skip the release and stabilization days", () => {
    expect(windowsOf(p)).toEqual({
      before: { from: "2026-03-08", to: "2026-03-14" },
      after: { from: "2026-03-18", to: "2026-03-24" },
    });
  });
  it("absolute, difference, change, multiple, per-month; rates as pp only", () => {
    const r = compareRelease(data, p);
    expect(r.comparable).toBe(true);
    const m = Object.fromEntries(r.metrics.map((x) => [x.key, x]));
    expect([
      m.sessions.before,
      m.sessions.after,
      m.sessions.diff,
      m.sessions.change,
      m.sessions.multiple,
    ]).toEqual([2, 4, 2, 1, 2]);
    expect(m.sessions.afterPerMonth).toBeCloseTo((4 / 7) * 30);
    expect([
      m.sessionCompletionRate.before,
      m.sessionCompletionRate.after,
      m.sessionCompletionRate.diff,
    ]).toEqual([0.5, 0.75, 0.25]);
    expect(m.sessionCompletionRate.change).toBeNull();
    expect(m.sessionCompletionRate.multiple).toBeNull();
    expect([m.scoreAvg.before, m.scoreAvg.after]).toEqual([3.5, 5]);
  });
  it("country filter", () => {
    const r = compareRelease(data, { ...p, countries: ["KR"] });
    expect(r.after.sessions).toBe(3);
  });
  it("not comparable: short observation, or a unit/schema change", () => {
    const late = compareRelease(
      data.filter((x) => x.started_at >= "2026-03-09"),
      p,
    );
    expect(late.comparable).toBe(false);
    expect(late.reasons[0]).toContain("개편 전 기간");
    expect(late.metrics[0].diff).toBeNull();
    const mixed = compareRelease(
      data.map((x) => ({
        ...x,
        unit: x.started_at < "2026-03-15" ? "V1" : "V2",
      })),
      p,
    );
    expect(mixed.comparable).toBe(false);
    expect(mixed.reasons.join()).toContain("집계 단위가 바뀜(V1 → V2)");
  });
  it("relative growth vs a platform in the same unit", () => {
    const platform = [
      ...data,
      s("x", "2026-03-09", false),
      s("y", "2026-03-11", false),
      s("z", "2026-03-21", false),
      s("w", "2026-03-22", false),
    ];
    const r = compareRelease(data, p, platform);
    // service sessions +100%; platform 4 → 6 = +50% → relative +50pp
    expect(r.platform?.sessionsChange).toBe(0.5);
    expect(r.relative?.sessions).toBe(0.5);
    expect(r.weekly.map((w) => w.phase)).toEqual([
      "before",
      "release",
      "other", // contains the stabilization days
      "after",
    ]);
  });
});
