import { describe, expect, it } from "vitest";
import { classify, sentences, threadKey } from "../../src/lib/collab/classify";
import { buildThreads } from "../../src/lib/collab/threads";

// Synthetic messages only.
describe("collaboration rules", () => {
  it("suggests types with the triggering sentence", () => {
    const s = classify(
      "[합성] 리포트 필터 요청",
      "안녕하세요.\n국가별 필터를 추가해 주세요.\n지난번 개선 덕분에 현장 반응이 좋았습니다.\n> 이전 메일 인용: 오류가 있습니다\n-- 서명",
    );
    expect(s.map((x) => x.type)).toEqual([
      "direct_request",
      "positive_feedback",
      "new_feature",
    ]);
    expect(s.find((x) => x.type === "positive_feedback")!.evidence).toBe(
      "지난번 개선 덕분에 현장 반응이 좋았습니다.",
    );
    // Quoted lines are ignored.
    expect(s.some((x) => x.type === "complaint")).toBe(false);
  });
  it("proposals, decisions, rejections, issues, new business", () => {
    const t = (b: string) => classify("", b).map((x) => x.type);
    expect(t("다음 분기 국가 확대 방안을 제안드립니다.")).toContain(
      "pm_proposal",
    );
    expect(t("말씀하신 안으로 그대로 진행하시죠.")).toContain(
      "proposal_accepted",
    );
    expect(t("이번 분기에는 어렵겠습니다.")).toContain("proposal_rejected");
    expect(t("결과 화면에서 오류가 납니다.")).toContain("complaint");
    expect(t("해당 문제는 수정 완료했습니다.")).toContain("resolution");
    expect(t("내년에는 신규 국가로 확대 적용을 검토합니다.")).toContain(
      "new_business",
    );
    expect(t("회의에서 정한 일정대로 확정되었습니다.")).toContain("decision");
    expect(t("감사합니다.")).toEqual([]); // a bare sign-off is not positive feedback
  });
  it("sentences and thread keys", () => {
    expect(sentences("첫 문장입니다. 둘째!\n셋째")).toEqual([
      "첫 문장입니다.",
      "둘째!",
      "셋째",
    ]);
    expect(threadKey("RE: FW: [합성] 리포트 필터 요청")).toBe(
      "리포트 필터 요청",
    );
    expect(threadKey("회신: 리포트  필터 요청!")).toBe("리포트 필터 요청");
  });
});

describe("work items (repeated mails → one item)", () => {
  const src = (id: string, title: string, at: string, reference = "") => ({
    id,
    title,
    reference,
    collectedAt: at,
  });
  it("joins by subject and by shared link; overrides move a source", () => {
    const t = buildThreads([
      src(
        "1",
        "[합성] 리포트 필터 요청",
        "2026-03-01T00:00:00Z",
        "https://mail.example/t1",
      ),
      src("2", "RE: [합성] 리포트 필터 요청", "2026-03-02T00:00:00Z"),
      src("3", "다른 제목", "2026-03-03T00:00:00Z", "https://mail.example/t1"),
      src("4", "결제 오류", "2026-03-04T00:00:00Z"),
    ]);
    expect(t.map((x) => x.sourceIds)).toEqual([["1", "2", "3"], ["4"]]);
    const o = buildThreads(
      [
        src("4", "결제 오류", "2026-03-04T00:00:00Z"),
        src("5", "결제 문의", "2026-03-05T00:00:00Z"),
      ],
      { "5": "결제 오류" },
    );
    expect(o.map((x) => x.sourceIds)).toEqual([["4", "5"]]);
  });
});
