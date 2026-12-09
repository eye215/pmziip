import { describe, expect, it } from "vitest";
import {
  fileSetWarnings,
  unknownCountryMonths,
} from "../../src/lib/coach-db/files-check";

describe("coach-db file checks", () => {
  it("warns about a lone or gapped split part and sample files", () => {
    const one = fileSetWarnings([
      "nsp_ai.sales_infos_1.json",
      "nsp_ai.users.json",
      "nsp_ai.voice_sessions.json",
    ]);
    expect(one).toHaveLength(1);
    expect(one[0]).toContain("sales_infos 파일이 1번 하나뿐");
    expect(
      fileSetWarnings(["sales_infos_1.json", "sales_infos_3.json"])[0],
    ).toContain("2번이 없습니다");
    expect(
      fileSetWarnings(["sales_infos_1.json", "sales_infos_2.json"]),
    ).toEqual([]);
    expect(fileSetWarnings(["nsp_ai.sales_infos_small.json"])[0]).toContain(
      "샘플 파일",
    );
    expect(
      fileSetWarnings(["nsp_ai.users.json", "voice_sessions.json"]),
    ).toEqual([]);
  });

  it("finds months where most sessions have no country", () => {
    expect(
      unknownCountryMonths([
        { year_month: "2026-10", country_code: "US", entries: 20 },
        { year_month: "2026-10", country_code: "UNKNOWN", entries: 2 },
        { year_month: "2026-11", country_code: "UNKNOWN", entries: 8 },
      ]),
    ).toEqual([{ month: "2026-11", unknown: 8, total: 8 }]);
  });
});
