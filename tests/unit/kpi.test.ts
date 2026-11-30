import { describe, expect, it } from "vitest";
import {
  bucketOf,
  computeKpis,
  previousRange,
  type KpiSession,
} from "../../src/lib/analytics/kpi";

// Synthetic sessions; expected values computed by hand.
const s = (
  id: string,
  user: string | null,
  started: string,
  done = false,
  extra: Partial<KpiSession> = {},
): KpiSession => ({
  session_id: id,
  user_id: user,
  started_at: started,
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
const data: KpiSession[] = [
  // February (previous period for March)
  s("p1", "a", "2026-02-10T01:00:00Z", true),
  s("p2", "b", "2026-02-11T01:00:00Z"),
  // March
  s("m1", "a", "2026-03-02T01:00:00Z", true, {
    score: 4,
    completed_at: "2026-03-02T01:10:00Z",
    scenario: "S1",
  }),
  s("m2", "a", "2026-03-02T05:00:00Z", false, { scenario: "S1" }),
  s("m3", "c", "2026-03-09T01:00:00Z", true, {
    score: 5,
    scenario: "S2",
    country: "US",
  }),
  s("m4", "d", "2026-03-31T16:00:00Z", true, { score: 2 }), // 04-01 in Seoul
  s("m3", "c", "2026-03-09T01:00:00Z", true), // duplicate id
  s("t1", "z", "2026-03-10T01:00:00Z", true, { is_test_user: true }),
];
const p = {
  timeZone: "UTC",
  grain: "month" as const,
  from: "2026-03-01",
  to: "2026-03-31",
  excludeTest: true,
};

describe("KPI engine", () => {
  it("period summary, observed-new users, growth vs previous period", () => {
    const r = computeKpis(data, p);
    expect(r.excludedTest).toBe(1);
    expect(r.current).toEqual({
      activeUsers: 3,
      sessions: 4,
      newUsers: 2,
      sessionsPerUser: 4 / 3,
    });
    expect(r.previous).toMatchObject({
      from: "2026-01-29",
      to: "2026-02-28",
      activeUsers: 2,
      sessions: 2,
      covered: false,
    });
    // Observed data starts 02-10, after the previous window starts → no growth claimed.
    expect(r.growth).toEqual({
      activeUsers: null,
      sessions: null,
      newUsers: null,
    });
  });
  it("weekly buckets: unique users per bucket, cumulative, new by first-seen week", () => {
    const r = computeKpis(data, { ...p, grain: "week" });
    expect(
      r.buckets.map((b) => [
        b.bucket,
        b.activeUsers,
        b.sessions,
        b.newUsers,
        b.cumulativeUsers,
      ]),
    ).toEqual([
      ["2026-03-02", 1, 2, 0, 2], // a seen in Feb; b counted in cumulative from Feb
      ["2026-03-09", 1, 1, 1, 3],
      ["2026-03-30", 1, 1, 1, 4],
    ]);
    expect(r.buckets[1].activeUsersGrowth).toBe(0);
  });
  it("quality: completion rates, scores, duration only from real completion times", () => {
    const q = computeKpis(data, p).quality;
    expect([q.started, q.completed, q.incomplete]).toEqual([4, 3, 1]);
    expect(q.sessionCompletionRate).toBe(0.75);
    expect(q.userCompletionRate).toBe(1); // a, c, d each completed once
    expect([q.scoreCount, q.scoreAvg, q.scoreMedian]).toEqual([3, 11 / 3, 4]);
    expect(q.scoreDistribution).toEqual([
      { value: "2", count: 1 },
      { value: "4", count: 1 },
      { value: "5", count: 1 },
    ]);
    expect([q.durationCount, q.durationMedianSec]).toEqual([1, 600]); // m3, m4 have none
  });
  it("time zone moves sessions across month ends; dims by key", () => {
    const r = computeKpis(data, { ...p, timeZone: "Asia/Seoul" });
    expect(r.current.sessions).toBe(3); // m4 is April in Seoul
    expect(r.dims.scenario.map((d) => [d.key, d.sessions, d.rate])).toEqual([
      ["S1", 2, 0.5],
      ["S2", 1, 1],
    ]);
  });
  it("empty period: N/A rates, not 0", () => {
    const r = computeKpis(data, { ...p, from: "2025-01-01", to: "2025-01-31" });
    expect(r.quality.sessionCompletionRate).toBeNull();
    expect(r.current.sessionsPerUser).toBeNull();
    expect(r.quality.scoreAvg).toBeNull();
  });
  it("helpers", () => {
    expect(bucketOf("2026-03-08", "week")).toBe("2026-03-02"); // Sunday → Monday start
    expect(previousRange("2026-03-01", "2026-03-31")).toEqual({
      from: "2026-01-29",
      to: "2026-02-28",
      days: 31,
    });
  });
});
