import { unzipSync, strFromU8 } from "fflate";

/**
 * Reads the first worksheet of an .xlsx (shared strings, inline strings,
 * numbers, booleans). Dates stay Excel serial numbers; the mapping step
 * converts them. No formulas are evaluated (cached values only).
 */
const unescape = (s: string) =>
  s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&amp;/g, "&");
const textOf = (xml: string) =>
  unescape(
    [...xml.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)]
      .map((m) => m[1])
      .join(""),
  );
const colIndex = (ref: string) => {
  let n = 0;
  for (const ch of ref.replace(/\d+$/, ""))
    n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
};

export function readXlsx(
  bytes: Uint8Array,
  onRow: (row: (string | number | boolean | null)[]) => void,
) {
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes, {
      filter: (f) =>
        f.name === "xl/sharedStrings.xml" ||
        f.name === "xl/workbook.xml" ||
        f.name === "xl/_rels/workbook.xml.rels" ||
        /^xl\/worksheets\/sheet\d+\.xml$/.test(f.name),
    });
  } catch {
    throw new Error(
      "XLSX 파일을 열지 못했습니다(손상되었거나 암호가 걸린 파일).",
    );
  }
  const shared = files["xl/sharedStrings.xml"]
    ? [
        ...strFromU8(files["xl/sharedStrings.xml"]).matchAll(
          /<si>([\s\S]*?)<\/si>/g,
        ),
      ].map((m) => textOf(m[1]))
    : [];
  // First sheet in workbook order.
  let sheetPath = "xl/worksheets/sheet1.xml";
  const wb = files["xl/workbook.xml"] && strFromU8(files["xl/workbook.xml"]);
  const rels =
    files["xl/_rels/workbook.xml.rels"] &&
    strFromU8(files["xl/_rels/workbook.xml.rels"]);
  const rid = wb?.match(/<sheet\b[^>]*r:id="([^"]+)"/)?.[1];
  const target =
    rid && rels?.match(new RegExp(`Id="${rid}"[^>]*Target="([^"]+)"`))?.[1];
  if (target)
    sheetPath = `xl/${target.replace(/^\/?xl\//, "").replace(/^\//, "")}`;
  const sheet = files[sheetPath];
  if (!sheet) throw new Error("XLSX에서 첫 시트를 찾지 못했습니다.");
  const xml = strFromU8(sheet);
  let count = 0;
  for (const rm of xml.matchAll(/<row\b[^>]*?(?:\/>|>([\s\S]*?)<\/row>)/g)) {
    const row: (string | number | boolean | null)[] = [];
    for (const cm of (rm[1] ?? "").matchAll(
      /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g,
    )) {
      const attrs = cm[1];
      const body = cm[2] ?? "";
      const ref = attrs.match(/\br="([A-Z]+\d+)"/)?.[1];
      const t = attrs.match(/\bt="([^"]+)"/)?.[1] ?? "n";
      const i = ref ? colIndex(ref) : row.length;
      const v = body.match(/<v>([\s\S]*?)<\/v>/)?.[1];
      let value: string | number | boolean | null = null;
      if (t === "s")
        value = v === undefined ? null : (shared[Number(v)] ?? null);
      else if (t === "inlineStr") value = textOf(body);
      else if (t === "b") value = v === "1";
      else if (t === "str" || t === "e")
        value = v === undefined ? null : unescape(v);
      else if (v !== undefined) value = Number(v);
      while (row.length < i) row.push(null);
      row[i] = value;
    }
    onRow(row);
    count++;
  }
  return count;
}
