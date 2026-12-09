/**
 * File-set checks before/after a Coach DB import: split exports where some
 * parts are missing ("sales_infos_1.json" alone), sample files, and months
 * where most sessions have no country (users file older than the sessions).
 * Advice only; nothing is blocked or changed.
 */
const KINDS: [string, RegExp][] = [
  ["voice_sessions", /voice[_-]?sessions?/i],
  ["stage_infos", /stage[_-]?infos?/i],
  ["sales_infos", /sales[_-]?infos?/i],
  ["users", /users?/i],
];
const kindOf = (name: string) => KINDS.find(([, re]) => re.test(name))?.[0];
const PART = /(?:[_\-. ](?:part)?|\()(\d{1,3})\)?\.(?:json|jsonl|ndjson)$/i;
const SAMPLE =
  /(?:^|[_\-. ])(small|sample|test|head|top\d*|mini)(?:[_\-. ]|\.json)/i;

export function fileSetWarnings(names: string[]): string[] {
  const out: string[] = [];
  const parts = new Map<string, number[]>();
  for (const n of names) {
    const k = kindOf(n);
    if (!k) continue;
    if (SAMPLE.test(n))
      out.push(
        `${n}은 이름으로 보아 일부만 담은 샘플 파일 같습니다. 전체 ${k} 파일로 집계해야 모든 달이 맞습니다.`,
      );
    const m = n.match(PART);
    if (m) parts.set(k, [...(parts.get(k) ?? []), Number(m[1])]);
  }
  for (const [k, list] of parts) {
    const have = [...new Set(list)].sort((a, b) => a - b);
    const max = have[have.length - 1];
    const missing = [];
    for (let i = 1; i <= max; i++) if (!have.includes(i)) missing.push(i);
    if (missing.length)
      out.push(
        `${k} 나눠진 파일 중 ${missing.join(", ")}번이 없습니다. 모든 조각을 한 번에 함께 골라 주세요.`,
      );
    else if (have.length === 1)
      out.push(
        `${k} 파일이 ${have[0]}번 하나뿐입니다. 큰 파일을 나눠 받았다면 2번, 3번… 조각도 함께 골라야 뒤쪽 달이 빠지지 않습니다(나누지 않은 원본 하나도 그대로 읽을 수 있습니다).`,
      );
  }
  return out;
}

/** Months where at least half of the entries have no country. */
export function unknownCountryMonths(
  rows: { year_month: string; country_code: string; entries: number }[],
): { month: string; unknown: number; total: number }[] {
  const by = new Map<string, { unknown: number; total: number }>();
  for (const r of rows) {
    const x = by.get(r.year_month) ?? { unknown: 0, total: 0 };
    x.total += r.entries;
    if (r.country_code === "UNKNOWN") x.unknown += r.entries;
    by.set(r.year_month, x);
  }
  return [...by]
    .filter(([, x]) => x.total > 0 && x.unknown * 2 >= x.total)
    .map(([month, x]) => ({ month, ...x }))
    .sort((a, b) => (a.month < b.month ? -1 : 1));
}
