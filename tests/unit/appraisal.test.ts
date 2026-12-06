import { describe, expect, it } from "vitest";
import {
  appraisalStoreSchema,
  blankItem,
  finalizeForm,
  formCoverage,
  formMarkdown,
  itemWarnings,
  parseItemLines,
  SAMPLE_ITEMS,
  type AppraisalForm,
  type EvidenceContext,
} from "../../src/lib/appraisal/model";

// Synthetic ids and text only.
let n = 0;
const id = () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`;
const NOW = "2026-12-01T00:00:00.000Z";
const ctx: EvidenceContext = {
  contributions: [
    {
      id: "c-in",
      role: "합성 요구사항 정리",
      periodStart: "2026-08-01",
      periodEnd: "2026-08-31",
      kpiOrComparison: false,
    },
    {
      id: "c-out",
      role: "합성 이전 업무",
      periodStart: "2025-01-01",
      periodEnd: "2025-01-31",
      kpiOrComparison: true,
    },
  ],
  initiatives: [
    { id: "w1", title: "합성 과제", releasedAt: "2026-09-02T01:00:00Z" },
  ],
  comparisons: [{ id: "cmp", title: "합성 비교" }],
  feedback: [],
};
const form = (items = parseItemLines(SAMPLE_ITEMS, id)): AppraisalForm => ({
  id: id(),
  name: "합성 하반기 평가",
  cycle: "2026 하반기",
  periodStart: "2026-07-01",
  periodEnd: "2026-12-31",
  items,
  createdAt: NOW,
  updatedAt: NOW,
});

describe("appraisal mapping", () => {
  it("parses pasted items with groups, bullets and criteria", () => {
    const items = parseItemLines(
      "# 성과\n1. 목표 달성 | 결과 근거\n- 품질\n\n역량：\n가) 협업\t사례",
      id,
    );
    expect(items.map((i) => [i.group, i.title, i.criteria])).toEqual([
      ["성과", "목표 달성", "결과 근거"],
      ["성과", "품질", ""],
      ["역량", "협업", "사례"],
    ]);
    expect(parseItemLines(SAMPLE_ITEMS, id)).toHaveLength(6);
  });

  it("flags comments without evidence, out-of-period and team results", () => {
    const f = form([
      { ...blankItem(id(), "", "A"), comment: "내가 쓴 코멘트" },
      {
        ...blankItem(id(), "", "B"),
        contributionIds: ["c-out", "gone"],
        comparisonIds: ["cmp"],
      },
      { ...blankItem(id(), "", "C"), contributionIds: ["c-in"], comment: "x" },
    ]);
    const [a, b, c] = f.items.map((i) => itemWarnings(i, f, ctx));
    expect(a.join()).toContain("근거 없는 코멘트");
    expect(b.join()).toContain("지워진 것");
    expect(b.join()).toContain("기간 밖의 기여 기록 1건");
    expect(b.join()).toContain("팀) 성과");
    expect(c).toEqual([]);
    expect(formCoverage(f, ctx)).toEqual({
      total: 3,
      withEvidence: 2,
      withComment: 2,
      unsupported: 1,
    });
  });

  it("writes markdown with evidence and never invents a comment", () => {
    const f = form();
    f.items[0] = { ...f.items[0], initiativeIds: ["w1"] };
    const md = formMarkdown(f, ctx);
    expect(md).toContain("## 업무 성과");
    expect(md).toContain("- 과제: 합성 과제 · 배포 2026-09-02");
    expect(md).toContain("_(코멘트 미작성)_");
    expect(md).toContain("자동 생성하지 않았습니다");
    expect(md).toContain("- 미연결");
  });

  it("finalizes immutable versions and refuses identical content", () => {
    const f = form();
    const st = appraisalStoreSchema.parse({
      schemaVersion: 1,
      ownerId: id(),
      workspaceId: id(),
      forms: [f],
      finals: [],
    });
    const rt = { id, now: () => NOW };
    const one = finalizeForm(st, f, "# a\n", rt);
    expect(one.final.version).toBe(1);
    expect(() => finalizeForm(one.store, f, "# a\n", rt)).toThrow(/v1/);
    const two = finalizeForm(one.store, f, "# b\n", rt);
    expect(two.final.version).toBe(2);
    expect(two.final.supersedesId).toBe(one.final.id);
    expect(two.store.finals[0].markdown).toBe("# a\n");
  });
});
