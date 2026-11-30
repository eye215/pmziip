import { describe, expect, it } from "vitest";
import { CsvParser, headerNames } from "../../src/lib/tabular/csv";
import { readXlsx } from "../../src/lib/tabular/xlsx";
import { flatten } from "../../src/lib/tabular/flatten";
import { toXlsx } from "../../src/lib/coach-db/export";

function parse(text: string, size = text.length) {
  const rows: string[][] = [];
  const p = new CsvParser((r) => rows.push(r));
  for (let i = 0; i < text.length; i += size) p.push(text.slice(i, i + size));
  p.end();
  return { rows, delim: p.delimiter };
}

describe("CSV streaming parser", () => {
  const text =
    '﻿# GA4 report\r\n# Start date: 20260101\r\nDate,Country,"Users, active",Note\r\n20260101,KR,10,"줄\r\n바꿈 ""인용"""\r\n\r\n20260102,US,,끝\r\n';
  const want = [
    ["Date", "Country", "Users, active", "Note"],
    ["20260101", "KR", "10", '줄\r\n바꿈 "인용"'],
    ["20260102", "US", "", "끝"],
  ];
  it("handles BOM, comments, quotes, CRLF and newlines in quotes at any chunk size", () => {
    for (const size of [1, 2, 3, 5, 17, 1000]) {
      const r = parse(text, size);
      expect(r.rows).toEqual(want);
      expect(r.delim).toBe(",");
    }
  });
  it("detects tab and semicolon; unclosed quote is an error", () => {
    expect(parse("a\tb\n1\t2").rows).toEqual([
      ["a", "b"],
      ["1", "2"],
    ]);
    expect(parse("a;b\n1;2\n").delim).toBe(";");
    expect(() => parse('a,b\n"open,2\n')).toThrow("따옴표");
    expect(headerNames(["a", "", "a", " "])).toEqual([
      "a",
      "column_2",
      "a_2",
      "column_4",
    ]);
  });
});

describe("XLSX reader", () => {
  it("reads the first sheet (strings, numbers, gaps)", () => {
    const z = toXlsx([
      {
        name: "s",
        rows: [
          { a: "국가", b: "UU" },
          { a: "KR", b: 12 },
          { a: null, b: 3.5 },
        ],
        columns: ["a", "b"],
      },
    ]);
    const rows: unknown[][] = [];
    readXlsx(z, (r) => rows.push(r));
    expect(rows).toEqual([
      ["a", "b"],
      ["국가", "UU"],
      ["KR", 12],
      [null, 3.5],
    ]);
    expect(() => readXlsx(new Uint8Array([1, 2, 3]), () => {})).toThrow("XLSX");
  });
});

describe("JSON flatten", () => {
  it("flattens paths, Extended JSON values, arrays as short text", () => {
    expect(
      flatten({
        _id: { $oid: "abc" },
        createdAt: { $date: "2026-01-01T00:00:00Z" },
        n: { $numberLong: "5" },
        state: {
          countryCode: "KR",
          deep: { a: { b: { c: 1 } } },
          list: [1, 2],
        },
        long: "x".repeat(1500),
      }),
    ).toEqual({
      _id: "abc",
      createdAt: "2026-01-01T00:00:00.000Z",
      n: 5,
      "state.countryCode": "KR",
      "state.deep.a.b": '{"c":1}',
      "state.list": "[1,2]",
      long: "x".repeat(1000),
    });
  });
});

describe("table import into the analytics store", async () => {
  const { importTable, storedTableCsv, fileTypeOf } =
    await import("../../src/lib/tabular/import");
  const { memoryStore } = await import("../../src/lib/analytics/store");
  const WS = "00000000-0000-4000-8000-000000000001";
  let n = 0;
  const run = (
    store: ReturnType<typeof memoryStore>,
    name: string,
    text: string | Uint8Array,
    sourceKey: string | null = "manual:x",
    cancelled?: () => boolean,
  ) =>
    importTable(
      store,
      {
        file: new Blob([text as BlobPart]),
        fileName: name,
        importId: `00000000-0000-4000-8000-${String(800 + n++).padStart(12, "0")}`,
        workspaceId: WS,
        sourceKey,
        now: "2026-11-30T00:00:00.000Z",
      },
      { cancelled },
    );

  it("CSV: rows stored, bad rows kept apart, preview, round trip", async () => {
    const store = memoryStore();
    const r = await run(
      store,
      "합성.csv",
      "# GA4\nDate,Users\n20260101,10\n20260102,11,extra\n20260103,12,\n",
    );
    expect(r.status).toBe("saved");
    if (r.status !== "saved") return;
    expect(r.meta.rows).toBe(2);
    expect(r.meta.errorRows).toBe(1);
    expect(r.meta.table?.columns).toEqual(["Date", "Users"]);
    expect(r.meta.table?.preview[0]).toEqual({ Date: "20260101", Users: "10" });
    expect((await store.errors(r.meta.id, 5))[0].check).toBe("열 개수 불일치");
    expect((await storedTableCsv(store, r.meta)).join("")).toBe(
      "﻿Date,Users\r\n20260101,10\r\n20260103,12\r\n",
    );
  });
  it("same file again is refused; a new version supersedes the same source", async () => {
    const store = memoryStore();
    await run(store, "a.csv", "x\n1\n");
    expect((await run(store, "a-copy.csv", "x\n1\n")).status).toBe("duplicate");
    const v2 = await run(store, "a.csv", "x\n1\n2\n");
    expect(v2.status === "saved" && v2.previous?.rows).toBe(1);
    const list = await store.listImports(WS);
    expect(list.filter((m) => !m.supersededBy)).toHaveLength(1);
  });
  it("cancel removes the partial import", async () => {
    const store = memoryStore();
    const big = "a,b\n" + "1,2\n".repeat(200_000);
    let calls = 0;
    const r = await run(store, "big.csv", big, null, () => ++calls > 2);
    expect(r.status).toBe("cancelled");
    expect(await store.listImports(WS)).toEqual([]);
  });
  it("JSON lines and XLSX", async () => {
    const store = memoryStore();
    const j = await run(
      store,
      "s.jsonl",
      '{"_id":{"$oid":"a"},"state":{"c":"KR"}}\n{"oops"\n{"_id":"b"}\n',
      null,
    );
    expect(
      j.status === "saved" && [j.meta.rows, j.meta.table?.columns],
    ).toEqual([2, ["_id", "state.c"]]);
    const x = await run(
      store,
      "t.xlsx",
      toXlsx([{ name: "s", rows: [{ k: "v" }, { k: 1 }], columns: ["k"] }]),
      null,
    );
    expect(x.status === "saved" && x.meta.table?.preview).toEqual([
      { k: "v" },
      { k: 1 },
    ]);
    expect(fileTypeOf("a.TSV")).toBe("csv");
    expect(fileTypeOf("a.pdf")).toBeNull();
  });
});
