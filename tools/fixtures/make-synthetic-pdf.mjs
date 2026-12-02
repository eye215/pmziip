// Writes tests/fixtures/intake/synthetic.pdf: two pages of synthetic Korean
// text (Type0 font + ToUnicode, no embedded glyphs — enough for text
// extraction). No real company content. Run: node tools/fixtures/make-synthetic-pdf.mjs
import { writeFileSync } from "node:fs";

const pages = [
  ["[합성] 리포트 개선 요청", "리포트에 국가별 필터를 추가해 주세요.", "다음 주까지 가능할까요?"],
  ["[합성] 오류 문의", "로그인 후 결과 화면이 멈추는 오류가 있습니다."],
];
const chars = [...new Set(pages.flat().join(""))];
const cid = (ch) => (chars.indexOf(ch) + 1).toString(16).padStart(4, "0");
const hex = (s) => [...s].map(cid).join("");

const objs = [];
const add = (body) => objs.push(body) && objs.length;
const catalog = add("");
const pagesObj = add("");
const cmapBody = [
  "/CIDInit /ProcSet findresource begin 12 dict begin begincmap",
  "/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def",
  "/CMapName /Synthetic-UCS def /CMapType 2 def",
  "1 begincodespacerange <0000> <FFFF> endcodespacerange",
  `${chars.length} beginbfchar`,
  ...chars.map((c) => `<${cid(c)}> <${c.codePointAt(0).toString(16).padStart(4, "0")}>`),
  "endbfchar endcmap CMapName currentdict /CMap defineresource pop end end",
].join("\n");
const toUni = add(`<< /Length ${Buffer.byteLength(cmapBody)} >>\nstream\n${cmapBody}\nendstream`);
const desc = add(
  "<< /Type /Font /Subtype /CIDFontType2 /BaseFont /SyntheticSans /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /DW 1000 >>",
);
const font = add(
  `<< /Type /Font /Subtype /Type0 /BaseFont /SyntheticSans /Encoding /Identity-H /DescendantFonts [${desc} 0 R] /ToUnicode ${toUni} 0 R >>`,
);
const kids = pages.map((lines) => {
  const content = lines
    .map((l, i) => `BT /F1 14 Tf 50 ${750 - i * 24} Td <${hex(l)}> Tj ET`)
    .join("\n");
  const c = add(`<< /Length ${Buffer.byteLength(content)} >>\nstream\n${content}\nendstream`);
  return add(
    `<< /Type /Page /Parent ${pagesObj} 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 ${font} 0 R >> >> /Contents ${c} 0 R >>`,
  );
});
objs[catalog - 1] = `<< /Type /Catalog /Pages ${pagesObj} 0 R >>`;
objs[pagesObj - 1] = `<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(" ")}] /Count ${kids.length} >>`;

let out = "%PDF-1.7\n";
const offsets = [];
objs.forEach((b, i) => {
  offsets.push(Buffer.byteLength(out));
  out += `${i + 1} 0 obj\n${b}\nendobj\n`;
});
const xref = Buffer.byteLength(out);
out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
out += offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("");
out += `trailer\n<< /Size ${objs.length + 1} /Root ${catalog} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
writeFileSync("tests/fixtures/intake/synthetic.pdf", out);
console.log("wrote", Buffer.byteLength(out), "bytes");
