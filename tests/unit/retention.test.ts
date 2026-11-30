import { describe, expect, it } from "vitest";
import type { KpiSession } from "../../src/lib/analytics/kpi";
import { computeRetention } from "../../src/lib/analytics/retention";

// Synthetic sessions; expected values worked out by hand.
let n = 0;
const s = (
  user: string,
  day: string,
  done = false,
  scenario: string | null = null,
): KpiSession => ({
  session_id: `x${n++}`,
  user_id: user,
  started_at: `${day}T03:00:00Z`,
  completed_at: null,
  is_completed: done,
  country: null,
  subsidiary: null,
  language: null,
  scenario,
  score: null,
  duration: null,
  is_test_user: null,
});
const data = [
  // a: first 01-05, back on day 1 and day 7
  s("a", "2026-01-05", true, "S1"),
  s("a", "2026-01-06", true, "S2"),
  s("a", "2026-01-12"),
  // b: twice on the same day only
  s("b", "2026-01-10"),
  s("b", "2026-01-10"),
  // c: first 01-20, back on day 3
  s("c", "2026-01-20"),
  s("c", "2026-01-23"),
  // d: first 01-30 — D7 not observable unless data reaches 02-06
  s("d", "2026-01-30"),
  // February / March activity (data ends 03-31)
  s("a", "2026-02-03"),
  s("e", "2026-02-10"),
  s("e", "2026-03-31"),
];
const p = {
  timeZone: "UTC",
  from: "2026-01-01",
  to: "2026-01-31",
  excludeTest: true,
};

describe("retention-1", () => {
  const r = computeRetention(data, p, 3);
  it("same-day repeats are not reuse on different days", () => {
    expect(r.activeUsers).toBe(4);
    expect(r.repeatSessions).toEqual({
      rate: 0.75,
      numerator: 3,
      denominator: 4,
    }); // a, b, c
    expect(r.repeatDays).toEqual({ rate: 0.5, numerator: 2, denominator: 4 }); // a, c
    expect(r.sameDayOnlyRepeat).toBe(1); // b
    expect(r.repeatCompletions.numerator).toBe(1); // a
  });
  it("D-N exact vs within; only matured users in the denominator", () => {
    expect(r.dExact[1]).toEqual({ rate: 0.25, numerator: 1, denominator: 4 }); // a
    expect(r.dWithin[7]).toEqual({ rate: 0.5, numerator: 2, denominator: 4 }); // a, c
    expect(r.dExact[7]).toEqual({ rate: 0.25, numerator: 1, denominator: 4 }); // a (01-12)
    expect(r.dWithin[30].numerator).toBe(2);
  });
  it("immature users are excluded; all immature → 미집계 (null), not 0%", () => {
    const short = computeRetention(
      data.filter((x) => x.started_at < "2026-02-01"),
      p,
      3,
    );
    // data ends 01-30: d (01-30) has no D1; c (01-20) has D7 but not D14.
    expect(short.dExact[1].denominator).toBe(3);
    expect(short.dWithin[14].denominator).toBe(2);
    expect(short.dExact[30]).toEqual({
      rate: null,
      numerator: 0,
      denominator: 0,
    });
  });
  it("next-month reuse and cohort cells only for fully observed months", () => {
    expect(r.nextMonth).toEqual([
      { month: "2026-01", rate: { rate: 0.25, numerator: 1, denominator: 4 } },
    ]);
    // January cohort (a,b,c,d): Feb active a → 1/4; Mar none → 0; data ends 03-31.
    expect(r.cohorts).toEqual([
      { month: "2026-01", size: 4, cells: [1, 0.25, 0] },
    ]);
    // Data observed only until 03-14: March is partial.
    const cut = computeRetention(
      [
        ...data.filter((x) => x.started_at < "2026-03-15"),
        s("f", "2026-03-14"),
      ],
      p,
      3,
    );
    expect(cut.cohorts[0].cells).toEqual([1, 0.25, null]); // March only half observed
  });
  it("usage distribution, reuse interval, scenarios per user", () => {
    expect(r.usageDistribution.slice(0, 3)).toEqual([
      { bucket: "1회", users: 1 },
      { bucket: "2회", users: 2 },
      { bucket: "3회", users: 1 },
    ]);
    expect(r.reuseIntervalMedianDays).toBe(3); // a: 1, 6; c: 3 → median 3
    expect(r.scenariosPerUser).toBe(0.5);
    expect(r.dataStartsLate).toBe(true);
  });
});
