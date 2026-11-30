import { describe, expect, it } from "vitest";
import {
  buildPersonalReport,
  type ReportInput,
} from "../../src/lib/reports/personal";
import {
  finalizeSnapshot,
  loadSnapshots,
} from "../../src/lib/reports/snapshots";

// Synthetic records only.
const base: ReportInput = {
  type: "monthly",
  fromMonth: "2026-03",
  toMonth: "2026-03",
  projectId: null,
  person: null,
  timeZone: "Asia/Seoul",
  clients: [{ id: "c1", name: "합성고객사" }],
  projects: [{ id: "p1", name: "합성코치", clientId: "c1" }],
  initiatives: [
    {
      id: "w1",
      projectId: "p1",
      title: "합성코치 다시하기 버튼 개선",
      problem: "결과 화면에서 다시하기가 안 됨",
      expectedChange: "완료율 상승",
      decisionReason: "문의 최다",
      contribution: "원인 분석",
      changeSummary: "버튼 위치 이동, 상세 https://docs.example.invalid/x",
      status: "released",
      releasedAt: "2026-03-10T00:00:00.000Z",
      retro: "사전 테스트 부족",
      nextTime: "QA 체크리스트",
    },
  ],
  contributions: [
    {
      person: "나",
      periodStart: "2026-03-01",
      periodEnd: "2026-03-31",
      typeLabels: ["데이터 분석"],
      role: "합성고객사 담당자와 우선순위 협의",
      projectId: "p1",
      initiativeIds: ["w1"],
      coContributors: "",
      evidence: "a@example.invalid 회의록",
    },
  ],
  kpiRuns: [],
  comparisons: [
    {
      title: "합성코치 다시하기 버튼 개선",
      initiativeId: "w1",
      releaseDate: "2026-03-10",
      comparable: true,
      reasons: [],
      metrics: [
        {
          label: "이용 건수(세션)",
          kind: "count",
          before: 100,
          after: 150,
          diff: 50,
          change: 0.5,
        },
        {
          label: "세션 완료율",
          kind: "rate",
          before: 0.5,
          after: 0.6,
          diff: 0.1,
          change: null,
        },
      ],
    },
  ],
  collab: null,
  sources: ["Galaxy Coach DB 세션"],
};

describe("personal-report-1", () => {
  it("uses only recorded/approved data; unrecorded sections say 미수집", () => {
    const r = buildPersonalReport(base);
    expect(r.markdown).toContain("## 핵심 성과 요약");
    expect(r.markdown).toContain("세션 완료율 +10.0%p(관찰)");
    expect(r.markdown).toContain("이용 건수(세션) 100→150 (+50.0%)");
    expect(r.sections.find((x) => x.key === "client")!.lines[0]).toContain(
      "미수집",
    );
    expect(r.markdown).toContain("공동 기여자 미기록");
    expect(buildPersonalReport({ ...base, type: "salary" }).markdown).toContain(
      "이용량을 재무 성과로 환산하지 않습니다",
    );
  });
  it("portfolio: aliases, no links/e-mails, changes instead of counts", () => {
    const r = buildPersonalReport({ ...base, type: "portfolio" });
    expect(r.markdown).not.toContain("합성고객사");
    expect(r.markdown).not.toContain("합성코치");
    expect(r.markdown).toContain("고객사 A");
    expect(r.markdown).toContain("프로젝트 1");
    expect(r.markdown).not.toContain("https://");
    expect(r.markdown).not.toContain("@example.invalid");
    expect(r.markdown).toContain("이용 건수(세션) +50.0%");
    expect(r.markdown).not.toContain("100→150");
  });
  it("non-comparable comparisons are reported as such, not as numbers", () => {
    const r = buildPersonalReport({
      ...base,
      type: "before_after",
      comparisons: [
        {
          ...base.comparisons[0],
          comparable: false,
          reasons: ["집계 단위가 바뀜(V1 → V2)"],
        },
      ],
    });
    expect(r.markdown).toContain("비교 불가 — 집계 단위가 바뀜(V1 → V2)");
    expect(r.markdown).not.toContain("100→150");
  });
  it("snapshots are immutable: same content refused, changes become a new version", () => {
    const m = new Map<string, string>();
    const st = {
      getItem: (k: string) => m.get(k) ?? null,
      setItem: (k: string, v: string) => void m.set(k, v),
    };
    const s = {
      ownerId: "00000000-0000-4000-8000-000000000010",
      workspaceId: "00000000-0000-4000-8000-000000000001",
    };
    let n = 0;
    const rt = {
      id: () =>
        `00000000-0000-4000-8000-${String(900 + n++).padStart(12, "0")}`,
      now: () => "2026-04-01T00:00:00.000Z",
    };
    const r = buildPersonalReport(base);
    const d = {
      type: "monthly",
      title: r.title,
      fromMonth: "2026-03",
      toMonth: "2026-03",
      projectId: null,
      person: null,
      builder: r.version,
      markdown: r.markdown,
    };
    expect(finalizeSnapshot(st, s, d, rt).version).toBe(1);
    expect(() => finalizeSnapshot(st, s, d, rt)).toThrow("이미 같은 내용");
    const v2 = finalizeSnapshot(
      st,
      s,
      { ...d, markdown: d.markdown + "\n- 추가" },
      rt,
    );
    expect([v2.version, v2.supersedesId]).toEqual([
      2,
      loadSnapshots(st, s)[0].id,
    ]);
  });
});
