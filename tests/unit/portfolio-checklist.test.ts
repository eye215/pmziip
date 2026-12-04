import { describe, expect, it } from "vitest";
import {
  portfolioChecklist,
  type CaseInput,
} from "../../src/lib/portfolio/checklist";

// Synthetic initiatives.
const base: CaseInput = {
  id: "w1",
  title: "합성 버튼 개선",
  status: "released",
  mergedInto: null,
  problem: "다시하기가 안 됨",
  contribution: "원인 분석",
  releasedAt: "2026-09-01T00:00:00.000Z",
  changeSummary: "버튼 이동",
  retro: "사전 테스트 부족",
};

describe("portfolio checklist", () => {
  it("reads each step from records only and orders released/most-done first", () => {
    const r = portfolioChecklist({
      initiatives: [
        {
          ...base,
          id: "w2",
          title: "합성 기획만",
          status: "planned",
          releasedAt: null,
          retro: "",
          changeSummary: "",
        },
        base,
        { ...base, id: "w3", title: "합성 병합됨", mergedInto: "w1" },
        { ...base, id: "w4", title: "합성 취소", status: "canceled" },
        { ...base, id: "w5", title: "합성 회고 없음", retro: "  " },
      ],
      comparedIds: ["w1"],
      contributedIds: ["w1", "w5"],
    });
    expect(r.total).toBe(3);
    expect(r.complete).toBe(1);
    expect(r.rows.map((x) => [x.id, x.count, x.next])).toEqual([
      ["w1", 4, null],
      ["w5", 2, "release"],
      ["w2", 1, "release"],
    ]);
  });
  it("released without a date is not released", () => {
    const r = portfolioChecklist({
      initiatives: [{ ...base, releasedAt: null }],
      comparedIds: [],
      contributedIds: [],
    });
    expect(r.rows[0].released).toBe(false);
    expect(r.rows[0].done.release).toBe(false);
  });
});
