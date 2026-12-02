import { describe, expect, it } from "vitest";
import { joinItems } from "../../src/lib/pdf/extract";

describe("pdf text join", () => {
  it("keeps line ends, trims trailing spaces, collapses blank runs", () => {
    expect(
      joinItems([
        { str: "리포트에 국가별 필터를 ", hasEOL: false },
        { str: "추가해 주세요.  ", hasEOL: true },
        { str: "", hasEOL: true },
        { str: "", hasEOL: true },
        { str: "", hasEOL: true },
        { str: "다음 주까지", hasEOL: false },
        {},
      ]),
    ).toBe("리포트에 국가별 필터를 추가해 주세요.\n\n다음 주까지");
  });
});
