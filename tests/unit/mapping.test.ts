import { describe, expect, it } from "vitest";
import {
  convert,
  guessFields,
  mapRow,
  templateSchema,
  type MappingTemplate,
} from "../../src/lib/analytics/mapping";
import { memoryStore } from "../../src/lib/analytics/store";
import { normalizeImport } from "../../src/lib/analytics/normalize-run";
import { importTable } from "../../src/lib/tabular/import";

// Synthetic rows only.
const tpl = (over: Partial<MappingTemplate> = {}): MappingTemplate =>
  templateSchema.parse({
    id: "00000000-0000-4000-8000-000000000501",
    lineage: "00000000-0000-4000-8000-000000000500",
    version: 1,
    projectId: null,
    name: "합성 매핑",
    timeZone: "Asia/Seoul",
    fields: {
      ...guessFields([
        "sid",
        "user",
        "start",
        "completed_at",
        "updated_at",
        "status",
        "country",
        "score",
        "is_test",
      ]),
    },
    statusMap: { done: "completed", open: "started" },
    testValues: [],
    createdAt: "2026-11-30T00:00:00.000Z",
    ...over,
  });

describe("conversions", () => {
  it("wall-clock times use the template zone; offsets are kept exact", () => {
    expect(convert("2026-03-01 09:00", "datetime", "Asia/Seoul")).toBe(
      "2026-03-01T00:00:00.000Z",
    );
    expect(convert("2026-03-01T09:00:00+09:00", "datetime", "UTC")).toBe(
      "2026-03-01T00:00:00.000Z",
    );
    // New York in summer is UTC-4, in winter UTC-5.
    expect(convert("2026-07-01 12:00", "datetime", "America/New_York")).toBe(
      "2026-07-01T16:00:00.000Z",
    );
    expect(convert("2026-01-01 12:00", "datetime", "America/New_York")).toBe(
      "2026-01-01T17:00:00.000Z",
    );
    expect(convert("20260102", "yyyymmdd", "Asia/Seoul")).toBe(
      "2026-01-01T15:00:00.000Z",
    );
    expect(convert(46023.5, "excel_serial", "UTC")).toBe(
      "2026-01-01T12:00:00.000Z",
    );
    expect(convert("2026-02-30", "datetime", "UTC")).toBe("INVALID");
    expect(convert("kr", "country", "UTC")).toBe("KR");
    expect(convert("1,234", "number", "UTC")).toBe(1234);
    expect(convert("", "number", "UTC")).toBeNull(); // missing stays null, never 0
  });
  it("guesses columns from headers", () => {
    const f = guessFields([
      "Session ID",
      "User",
      "Created At",
      "Status",
      "Country",
    ]);
    expect([
      f.session_id.column,
      f.user_id.column,
      f.started_at.column,
      f.status.column,
      f.country.column,
    ]).toEqual(["Session ID", "User", "Created At", "Status", "Country"]);
  });
});

describe("mapRow", () => {
  const t = tpl();
  it("maps status, never fills completed_at from updated_at", () => {
    const r = mapRow(
      {
        sid: "a",
        user: "u1",
        start: "2026-03-01 10:00",
        completed_at: "",
        updated_at: "2026-03-01 11:00",
        status: "done",
        country: "us",
        score: "4",
      },
      t,
    );
    expect(r.session).toMatchObject({
      status: "completed",
      is_completed: true,
      completed_at: null,
      updated_at: "2026-03-01T02:00:00.000Z",
      country: "US",
      score: 4,
    });
    expect(
      r.session && "warnings" in r && r.warnings.map((w) => w.check),
    ).toEqual(["완료 시각 없음"]);
  });
  it("unknown status → 모름 with a warning; missing required → error", () => {
    const a = mapRow({ sid: "b", start: "2026-03-01", status: "weird" }, t);
    expect(a.session?.status).toBe("unknown");
    const b = mapRow({ sid: "", start: "2026-03-01" }, t);
    expect(b.session).toBeNull();
    const c = mapRow({ sid: "c", start: "not a date" }, t);
    expect(!c.session && c.errors[0].check).toBe("잘못된 날짜");
    expect(mapRow({ sid: "d", start: "2026-03-01" }, t).session?.country).toBe(
      "UNKNOWN",
    );
  });
});

describe("normalizeImport", () => {
  it("raw table → sessions: deduplicated, pseudonymous, issues counted, not run twice", async () => {
    const store = memoryStore();
    const csv =
      "sid,user,start,status,country\na,u1,2026-03-01 10:00,done,KR\na,u1,2026-03-01 10:00,done,KR\nb,u2,2026-03-02 10:00,open,US\nc,,bad,open,US\n";
    const raw = await importTable(store, {
      file: new Blob([csv]),
      fileName: "s.csv",
      importId: "00000000-0000-4000-8000-000000000601",
      workspaceId: "00000000-0000-4000-8000-000000000001",
      sourceKey: null,
      now: "2026-11-30T00:00:00.000Z",
    });
    if (raw.status !== "saved") throw new Error();
    const r = await normalizeImport(store, raw.meta, tpl(), {
      id: "00000000-0000-4000-8000-000000000602",
      now: "2026-11-30T00:00:00.000Z",
    });
    if (r.status !== "saved") throw new Error();
    expect(r.meta.summary).toEqual({ sessions: 2, completions: 1, users: 2 });
    expect(r.meta.mapping?.issues).toEqual({
      "세션 ID 중복": 1,
      "잘못된 날짜": 1,
    });
    const rows: Record<string, unknown>[] = [];
    await store.eachRow(r.meta.id, (b) => rows.push(...b));
    expect(rows.every((x) => /^p_/.test(String(x.user_id)))).toBe(true);
    expect(
      (
        await normalizeImport(store, raw.meta, tpl(), {
          id: "00000000-0000-4000-8000-000000000603",
          now: "x",
        })
      ).status,
    ).toBe("duplicate");
  });
});
