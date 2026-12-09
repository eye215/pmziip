import { z } from "zod";

/**
 * Anonymizing exports (P1-4). The user lists words to hide (product, team,
 * people names…); company forms, phone numbers, e-mails and links are
 * hidden by pattern. A leak check scans the final text for anything left.
 * Deterministic and local only.
 */
export const ANONYMIZE_VERSION = "anonymize-1";

export const maskTermSchema = z
  .object({
    from: z.string().trim().min(1).max(100),
    to: z.string().trim().max(60),
  })
  .strict();
export type MaskTerm = z.infer<typeof maskTermSchema>;
export const maskTermsSchema = z.array(maskTermSchema).max(300);
type S = { ownerId: string; workspaceId: string };
export const maskTermsKey = (s: S) =>
  `pmzip:mask-terms:v1:${s.ownerId}:${s.workspaceId}`;

export function loadMaskTerms(
  storage: { getItem: (k: string) => string | null },
  s: S,
): MaskTerm[] {
  const raw = storage.getItem(maskTermsKey(s));
  return raw ? maskTermsSchema.parse(JSON.parse(raw)) : [];
}
export function saveMaskTerms(
  storage: { setItem: (k: string, v: string) => void },
  s: S,
  terms: MaskTerm[],
) {
  storage.setItem(
    maskTermsKey(s),
    JSON.stringify(maskTermsSchema.parse(terms)),
  );
}

/** "원래 말 = 바꿀 말" per line; without "=", the word becomes "○○". */
export function parseMaskTerms(text: string): MaskTerm[] {
  const out: MaskTerm[] = [];
  const seen = new Set<string>();
  for (const line of text.split(/\r?\n/)) {
    const [a, ...b] = line.split("=");
    const from = a.trim().slice(0, 100);
    if (!from || seen.has(from.toLowerCase())) continue;
    seen.add(from.toLowerCase());
    out.push({ from, to: (b.join("=").trim() || "○○").slice(0, 60) });
    if (out.length >= 300) break;
  }
  return out;
}
export const maskTermsText = (terms: MaskTerm[]) =>
  terms.map((t) => (t.to === "○○" ? t.from : `${t.from} = ${t.to}`)).join("\n");

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const URL_RE = /https?:\/\/[^\s<>"',)]+/g;
const MAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const PHONE_RE =
  /(?<!\d)(?:\+82[-\s]?)?0\d{1,2}[-.\s]?\d{3,4}[-.\s]?\d{4}(?!\d)/g;
const COMPANY_RE =
  /(?:\(주\)|㈜|주식회사)\s*[\p{L}\p{N}&]+|[\p{L}\p{N}&]+(?:\(주\)|㈜)|\b[A-Z][\w&]*\s+(?:Inc|Corp|Co|Ltd|LLC|GmbH)\b\.?/gu;
// A Korean particle glued to the name stays after "[회사명]".
const PARTICLE = /(으로|에서|에게|과|와|의|에|은|는|이|가|을|를|로|도)$/;
const company = (m: string) => {
  const p = /^(?:\(주\)|㈜|주식회사)/.test(m) ? m.match(PARTICLE)?.[0] : "";
  return `[회사명]${p ?? ""}`;
};

/** Replaces terms (longest first, case-insensitive) and patterns. */
export function anonymize(text: string, terms: MaskTerm[]): string {
  let s = text;
  for (const t of [...terms].sort((a, b) => b.from.length - a.from.length))
    s = s.replace(new RegExp(esc(t.from), "gi"), t.to);
  return s
    .replace(URL_RE, "[링크 제외]")
    .replace(MAIL_RE, "[메일 제외]")
    .replace(PHONE_RE, "[전화번호 제외]")
    .replace(COMPANY_RE, company);
}

export type Leak = { kind: string; text: string };
/** What could still identify a company or person in the final text. */
export function leakCheck(text: string, names: string[]): Leak[] {
  const out: Leak[] = [];
  const add = (kind: string, re: RegExp) => {
    for (const m of text.matchAll(re)) out.push({ kind, text: m[0] });
  };
  for (const n of [...new Set(names.map((x) => x.trim()).filter(Boolean))])
    if (n.length >= 2) add("가릴 이름", new RegExp(esc(n), "gi"));
  add("링크", URL_RE);
  add("메일", MAIL_RE);
  add("전화번호", PHONE_RE);
  add("회사명", COMPANY_RE);
  const seen = new Set<string>();
  return out.filter((l) => {
    const k = `${l.kind}:${l.text.toLowerCase()}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

const html = (s: string) =>
  s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

/**
 * A standalone web page from the report Markdown (headings, lists,
 * paragraphs, quotes). All text is escaped; no scripts or external files.
 */
export function markdownToHtml(md: string, title: string): string {
  const body: string[] = [];
  let list = false;
  const close = () => {
    if (list) body.push("</ul>");
    list = false;
  };
  for (const raw of md.split(/\r?\n/)) {
    const line = raw.trimEnd();
    const h = line.match(/^(#{1,4})\s+(.*)$/);
    if (h) {
      close();
      const n = h[1].length;
      body.push(`<h${n}>${html(h[2])}</h${n}>`);
    } else if (/^\s*[-*]\s+/.test(line)) {
      if (!list) body.push("<ul>");
      list = true;
      body.push(`<li>${html(line.replace(/^\s*[-*]\s+/, ""))}</li>`);
    } else if (/^>\s?/.test(line)) {
      close();
      body.push(`<blockquote>${html(line.replace(/^>\s?/, ""))}</blockquote>`);
    } else if (!line.trim()) close();
    else {
      close();
      body.push(`<p>${html(line.replace(/^_(.*)_$/, "$1"))}</p>`);
    }
  }
  close();
  return `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<title>${html(title)}</title>
<style>
body{font-family:system-ui,-apple-system,"Apple SD Gothic Neo","Malgun Gothic",sans-serif;line-height:1.65;color:#1d2330;background:#fff;max-width:760px;margin:0 auto;padding:32px 16px}
h1{font-size:1.6rem;margin:0 0 1rem}h2{font-size:1.25rem;margin:2rem 0 .5rem;border-bottom:1px solid #e3e5ea;padding-bottom:.25rem}h3{font-size:1.05rem;margin:1.25rem 0 .25rem}
ul{padding-left:1.2rem}li{margin:.2rem 0}blockquote{margin:.5rem 0;padding:.25rem .75rem;border-left:3px solid #c9ced8;color:#4a5263}
p,li{overflow-wrap:anywhere}
@media print{body{padding:0}h2{break-after:avoid}}
</style>
</head>
<body>
${body.join("\n")}
</body>
</html>
`;
}
