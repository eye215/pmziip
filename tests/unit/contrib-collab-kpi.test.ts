import { describe, expect, it } from "vitest";
import { collabKpi } from "../../src/lib/collab/kpi";
import { buildThreads } from "../../src/lib/collab/threads";
import type { Review } from "../../src/lib/collab/store";
import {
  contributionSchema,
  contribWarnings,
} from "../../src/lib/contrib/model";

// Synthetic records only; expected values by hand.
const src = (id: string, title: string, at: string, projectIds = ["p1"]) => ({
  id,
  title,
  at,
  projectIds,
});
const sources = [
  src("1", "[합성] 필터 요청", "2026-03-02T01:00:00Z"),
  src("2", "RE: [합성] 필터 요청", "2026-03-03T01:00:00Z"),
  src("3", "[합성] 국가 확대 제안", "2026-03-10T01:00:00Z"),
  src("4", "RE: [합성] 국가 확대 제안", "2026-03-20T01:00:00Z"),
  src("5", "[합성] 결제 오류", "2026-04-01T01:00:00Z"),
  src("6", "RE: [합성] 결제 오류", "2026-04-04T01:00:00Z"),
  src("7", "[합성] 두 번째 제안", "2026-04-05T01:00:00Z"),
  src("8", "[합성] 다른 프로젝트 요청", "2026-04-06T01:00:00Z", ["p2"]),
];
const rv = (types: Review["types"], role = ""): Review => ({
  status: "confirmed",
  types,
  counterpartRole: role,
  note: "",
  decidedAt: "2026-04-30T00:00:00.000Z",
  rulesVersion: "collab-rules-1",
});
const reviews: Record<string, Review> = {
  "1": rv(["direct_request", "new_feature"], "고객사 PM"),
  "2": rv(["positive_feedback"], "고객사 PM"),
  "3": rv(["pm_proposal"]),
  "4": rv(["proposal_accepted"], "고객사 팀장"),
  "5": rv(["complaint"]),
  "6": rv(["resolution"]),
  "7": rv(["pm_proposal"]), // still pending
  "8": rv(["direct_request"]),
};
const threads = buildThreads(
  sources.map((s) => ({
    id: s.id,
    title: s.title,
    reference: "",
    collectedAt: s.at,
  })),
);
const base = {
  sources: sources.map((s) => ({
    id: s.id,
    collectedAt: s.at,
    projectIds: s.projectIds,
  })),
  threads,
  reviews,
  initiatives: [
    { id: "w1", plannedAt: "2026-03-12T01:00:00Z", sourceIds: ["1"] }, // 10 days
    { id: "w2", plannedAt: null, sourceIds: ["3"] },
  ],
  timeZone: "UTC",
  fromMonth: "2026-03",
  toMonth: "2026-04",
  projectId: "p1",
};

describe("collab-kpi-1", () => {
  const k = collabKpi(base);
  it("counts work items, not mails; only confirmed reviews", () => {
    expect(k.months.map((m) => [m.month, m.mails, m.workItems])).toEqual([
      ["2026-03", 4, 2],
      ["2026-04", 3, 2],
    ]);
    expect(k.total.directRequests).toBe(1);
    expect(k.total.positive).toBe(1);
    expect(k.total.newFeatureRequests).toBe(1);
  });
  it("acceptance rate uses decided proposals only", () => {
    expect([
      k.total.proposals,
      k.total.accepted,
      k.total.pendingProposals,
    ]).toEqual([2, 1, 1]);
    expect(k.total.acceptanceRate).toBe(1); // 1 accepted / 1 decided
    expect(k.months[1].acceptanceRate).toBeNull(); // April: only a pending one
  });
  it("roles (not names), issue resolution and requirement lead time", () => {
    expect(k.counterpartRoles).toEqual(["고객사 PM", "고객사 팀장"]);
    expect(k.issueResolutionDays).toEqual({ median: 3, resolved: 1, open: 0 });
    expect(k.requirementLeadDays).toEqual({ median: 10, count: 1, missing: 1 });
  });
  it("project filter; unconfirmed drafts never count", () => {
    expect(collabKpi({ ...base, projectId: "p2" }).total.directRequests).toBe(
      1,
    );
    expect(collabKpi({ ...base, reviews: {} }).total.directRequests).toBe(0);
  });
});

describe("contribution records", () => {
  const c = {
    id: "00000000-0000-4000-8000-000000000701",
    person: "나",
    periodStart: "2026-03-01",
    periodEnd: "2026-03-31",
    types: ["data_analysis" as const],
    role: "완료율 하락 원인 분석과 개선안 정리",
    projectId: null,
    initiativeIds: [],
    artifacts: "",
    kpiRunIds: ["k1"],
    comparisonIds: [],
    feedbackSourceIds: [],
    evidence: "",
    coContributors: "",
    createdAt: "2026-04-01T00:00:00.000Z",
    updatedAt: "2026-04-01T00:00:00.000Z",
  };
  it("needs a type and my role; warns instead of turning team results into solo ones", () => {
    expect(contributionSchema.safeParse({ ...c, types: [] }).success).toBe(
      false,
    );
    expect(contributionSchema.safeParse({ ...c, role: "" }).success).toBe(
      false,
    );
    const w = contribWarnings(contributionSchema.parse(c));
    expect(w.join(" ")).toContain("공동 기여자");
    expect(w.join(" ")).toContain("개인 단독 성과로 계산하지 않습니다");
  });
});
