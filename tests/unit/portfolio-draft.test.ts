import { describe, expect, it } from "vitest";
import {
  dateIn,
  draftCase,
  type DraftSource,
} from "../../src/lib/portfolio/draft";

// Synthetic originals only.
const src = (
  id: string,
  collectedAt: string,
  rawText: string,
  sourceType = "mail",
): DraftSource => ({
  id,
  title: `합성 원문 ${id}`,
  rawText,
  collectedAt,
  sourceType,
});
const sources = [
  src(
    "a",
    "2026-08-03T01:00:00Z",
    "결제 화면에서 오류가 발생합니다. 버튼 위치 변경을 요청드립니다.",
  ),
  src(
    "b",
    "2026-09-10T08:30:00Z",
    "9/9 운영에 배포 완료했습니다. 버튼을 상단으로 이동했습니다.",
    "slack",
  ),
  src("c", "2026-09-20T02:00:00Z", "배포 후 일부 화면에서 오류가 납니다."),
  src("d", "2026-08-05T00:00:00Z", "다음 주까지 배포 예정입니다."),
];
const by = (f: ReturnType<typeof draftCase>, k: string) =>
  f.find((d) => d.field === k);

describe("draftCase", () => {
  it("finds a done release with its stated date, not a plan", () => {
    const d = draftCase({
      sources,
      timeZone: "Asia/Seoul",
      category: "improvement",
      releasedAt: null,
    });
    expect(by(d, "releasedAt")).toMatchObject({
      value: "2026-09-09T00:00",
      from: ["합성 원문 b"],
    });
    expect(by(d, "changeSummary")?.value).toContain("상단으로 이동했습니다");
    expect(by(d, "changeSummary")?.value).not.toContain("예정");
    expect(by(d, "problem")?.value).toContain("결제 화면에서 오류");
    expect(by(d, "problem")?.value).not.toContain("배포 후");
    expect(by(d, "retro")?.value).toContain("배포 후 일부 화면에서 오류");
    expect(by(d, "contribution")?.value).toMatch(
      /^원문 4건\(메일 3·Slack 1\)에서 요구사항 \d+건을 모아 개선 요구사항 정리와 개선안 기획, 배포 확인$/,
    );
  });

  it("uses the received time when no date is written, and nothing without sources", () => {
    const d = draftCase({
      sources: [
        src("x", "2026-10-01T05:07:00Z", "기능 업데이트 완료했습니다."),
      ],
      timeZone: "Asia/Seoul",
      category: "new",
      releasedAt: null,
    });
    expect(by(d, "releasedAt")?.value).toBe("2026-10-01T14:07");
    expect(by(d, "releasedAt")?.why).toContain("시각 확인 필요");
    expect(by(d, "problem")).toBeUndefined();
    expect(
      draftCase({
        sources: [],
        timeZone: "UTC",
        category: "new",
        releasedAt: null,
      }),
    ).toEqual([]);
  });

  it("reads dates but ignores impossible ones", () => {
    expect(dateIn("2026.9.9 배포", 2025)).toBe("2026-09-09");
    expect(dateIn("10월 3일 반영", 2026)).toBe("2026-10-03");
    expect(dateIn("13/40 반영", 2026)).toBeNull();
  });
});
