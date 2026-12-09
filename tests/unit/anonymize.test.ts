import { describe, expect, it } from "vitest";
import {
  anonymize,
  leakCheck,
  markdownToHtml,
  maskTermsText,
  parseMaskTerms,
} from "../../src/lib/portfolio/anonymize";
import { buildPersonalReport } from "../../src/lib/reports/personal";

// Synthetic names only.
describe("anonymize-1", () => {
  it("parses terms and hides terms, companies, phones, mails and links", () => {
    const terms = parseMaskTerms("합성앱 = 학습 앱\n김합성\n\n합성앱 = 중복");
    expect(terms).toEqual([
      { from: "합성앱", to: "학습 앱" },
      { from: "김합성", to: "○○" },
    ]);
    expect(maskTermsText(terms)).toBe("합성앱 = 학습 앱\n김합성");
    const out = anonymize(
      "김합성 님이 합성앱 개선을 (주)가상상사와 협의. 010-1234-5678, x@example.invalid, https://a.invalid/b, Fake Corp.",
      terms,
    );
    expect(out).toBe(
      "○○ 님이 학습 앱 개선을 [회사명]와 협의. [전화번호 제외], [메일 제외], [링크 제외], [회사명]",
    );
  });

  it("finds what is left before sharing", () => {
    const leaks = leakCheck(
      "합성고객사 요청, 연락처 02-123-4567, 주식회사 가상",
      ["합성고객사", "없는이름"],
    );
    expect(leaks.map((l) => l.kind)).toEqual([
      "가릴 이름",
      "전화번호",
      "회사명",
    ]);
  });

  it("writes an escaped standalone page", () => {
    const page = markdownToHtml(
      "# 제목 <b>\n\n## 사례\n\n- 문제: a & b\n> 기준",
      "T",
    );
    expect(page).toContain("<h1>제목 &lt;b&gt;</h1>");
    expect(page).toContain("<ul>\n<li>문제: a &amp; b</li>\n</ul>");
    expect(page).toContain("<blockquote>기준</blockquote>");
    expect(page).not.toContain("<script");
  });

  it("case book: one case per release, anonymized, changes only", () => {
    const r = buildPersonalReport({
      type: "case_book",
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
          title: "합성코치 버튼 개선",
          problem: "합성고객사 문의: 버튼이 안 보임",
          expectedChange: "",
          decisionReason: "",
          contribution: "원인 분석",
          changeSummary: "버튼 이동\n색상 변경",
          status: "released",
          releasedAt: "2026-03-10T00:00:00.000Z",
          retro: "",
          nextTime: "",
        },
      ],
      contributions: [],
      kpiRuns: [],
      comparisons: [
        {
          title: "x",
          initiativeId: "w1",
          releaseDate: "2026-03-10",
          comparable: true,
          reasons: [],
          metrics: [
            {
              label: "이용 건수",
              kind: "count",
              before: 100,
              after: 150,
              diff: 50,
              change: 0.5,
            },
          ],
        },
      ],
      collab: null,
      sources: [],
      maskTerms: [{ from: "버튼", to: "버튼" }],
    });
    expect(r.markdown).toContain("## 사례 1. 프로젝트 1 버튼 개선");
    expect(r.markdown).toContain("- 문제: 고객사 A 문의: 버튼이 안 보임");
    expect(r.markdown).toContain("- 한 일: 버튼 이동 색상 변경 (배포 2026-03)");
    expect(r.markdown).toContain("이용 건수 +50.0%");
    expect(r.markdown).not.toContain("150");
    expect(r.markdown).toContain("- 배운 점: 미수집");
  });
});
