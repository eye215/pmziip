import { describe, expect, it } from "vitest";
import {
  autoContributions,
  type AutoInitiative,
} from "../../src/lib/portfolio/auto";

// Synthetic records only.
let n = 0;
const id = () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`;
const P = "00000000-0000-4000-8000-0000000000aa";
const base: AutoInitiative = {
  id: "w1",
  title: "합성 과제",
  projectId: P,
  status: "released",
  mergedInto: null,
  category: "fix",
  contribution: " 원인 분석과 정책 정리 ",
  assignee: "",
  specUrl: "https://example.invalid/spec",
  siteUrl: "",
  createdAt: "2026-08-31T16:00:00Z",
  updatedAt: "2026-10-01T00:00:00Z",
  releasedAt: "2026-09-10T03:00:00Z",
};

describe("autoContributions", () => {
  it("copies the initiative's own text, dates and links only", () => {
    const [c] = autoContributions({
      initiatives: [base],
      contributedIds: [],
      timeZone: "Asia/Seoul",
      now: "2026-12-01T00:00:00.000Z",
      id,
    });
    expect(c).toMatchObject({
      person: "나",
      periodStart: "2026-09-01",
      periodEnd: "2026-09-10",
      types: ["issue_resolution"],
      role: "원인 분석과 정책 정리",
      projectId: P,
      initiativeIds: ["w1"],
      artifacts: "https://example.invalid/spec",
      coContributors: "",
    });
  });

  it("skips linked, empty, merged and canceled initiatives", () => {
    const out = autoContributions({
      initiatives: [
        base,
        { ...base, id: "w2", contribution: "  " },
        { ...base, id: "w3", mergedInto: "w1" },
        { ...base, id: "w4", status: "canceled" },
        { ...base, id: "w5", releasedAt: null, category: "new" },
      ],
      contributedIds: ["w1"],
      timeZone: "Asia/Seoul",
      now: "2026-12-01T00:00:00.000Z",
      id,
    });
    expect(
      out.map((c) => [c.initiativeIds[0], c.types[0], c.periodEnd]),
    ).toEqual([["w5", "feature_planning", "2026-10-01"]]);
  });
});
