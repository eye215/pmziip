import {
  cleanMessage,
  extractCandidates,
  isBoilerplate,
  splitUnits,
} from "../connectors/requirement-extract";

/**
 * Rule-based case drafts from the originals linked to an initiative (no AI).
 * Each draft quotes the original sentences it came from and names the
 * source; the editor only fills empty fields, and nothing is saved until the
 * user confirms. Sentences are read, never executed.
 */
export const CASE_DRAFT_VERSION = "case-draft-1";

export type DraftSource = {
  id: string;
  title: string;
  rawText: string;
  collectedAt: string;
  sourceType: string;
};
export type DraftField =
  "problem" | "contribution" | "releasedAt" | "changeSummary" | "retro";
export type FieldDraft = {
  field: DraftField;
  /** For releasedAt: a local "YYYY-MM-DDTHH:mm" in the given time zone. */
  value: string;
  from: string[];
  why: string;
};

const RELEASE = /(배포|릴리[즈스]|반영|오픈|런칭|출시|적용|업데이트)/;
const DONE =
  /(완료|했습니다|했어요|했음|하였|되었|됐|진행했|나갔|끝났|마쳤|올렸|done|released|deployed)/i;
const CHANGE = /(변경|개선|추가|수정|삭제|바뀌|바꿨|바꾸었|교체|이동)/;
const FUTURE = /(예정|할\s?게|하겠|할\s?예정|까지|필요|부탁|요청)/;

const parts = (iso: string, timeZone: string) => {
  const f = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(iso));
  const g = (t: string) => f.find((p) => p.type === t)?.value ?? "00";
  return {
    day: `${g("year")}-${g("month")}-${g("day")}`,
    time: `${g("hour")}:${g("minute")}`,
  };
};
const pad = (n: number) => String(n).padStart(2, "0");

/** An explicit date in the sentence (not a due date), else null. */
export function dateIn(unit: string, year: number): string | null {
  const full = unit.match(
    /(\d{4})\s*[-./년]\s*(\d{1,2})\s*[-./월]\s*(\d{1,2})/,
  );
  const short = unit.match(/(?<![\d.])(\d{1,2})\s*(?:\/|월)\s*(\d{1,2})\s*일?/);
  const m = full
    ? [Number(full[1]), Number(full[2]), Number(full[3])]
    : short
      ? [year, Number(short[1]), Number(short[2])]
      : null;
  if (!m) return null;
  const [y, mo, d] = m;
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  return `${y}-${pad(mo)}-${pad(d)}`;
}

type Unit = { text: string; source: DraftSource };
function unitsOf(sources: DraftSource[]): Unit[] {
  return [...sources]
    .sort((a, b) => (a.collectedAt < b.collectedAt ? -1 : 1))
    .flatMap((source) =>
      splitUnits(cleanMessage(source.rawText))
        .filter((u) => !isBoilerplate(u))
        .map((text) => ({ text: text.replace(/\s+/g, " ").trim(), source })),
    );
}
const clip = (t: string, n = 200) =>
  t.length > n ? `${t.slice(0, n - 1)}…` : t;
const uniq = <T>(xs: T[]) => [...new Set(xs)];
const typeNames: Record<string, string> = {
  mail: "메일",
  slack: "Slack",
  teams: "Teams",
  manual: "직접 입력",
  other: "기타",
};

export function draftCase(input: {
  sources: DraftSource[];
  timeZone: string;
  category: "fix" | "improvement" | "new" | "other";
  /** Existing release instant; used to tell "after release" sources. */
  releasedAt: string | null;
}): FieldDraft[] {
  const { sources, timeZone } = input;
  if (!sources.length) return [];
  const units = unitsOf(sources);
  const out: FieldDraft[] = [];

  // Release: a sentence that says a release happened (not a plan or due).
  const releases = units.filter(
    (u) => RELEASE.test(u.text) && DONE.test(u.text) && !FUTURE.test(u.text),
  );
  let releaseDay: string | null = input.releasedAt
    ? parts(input.releasedAt, timeZone).day
    : null;
  if (releases.length) {
    const last = releases[releases.length - 1];
    const at = parts(last.source.collectedAt, timeZone);
    const explicit = dateIn(last.text, Number(at.day.slice(0, 4)));
    const day = explicit && explicit <= at.day ? explicit : at.day;
    releaseDay ??= day;
    out.push({
      field: "releasedAt",
      value: `${day}T${explicit && explicit !== at.day ? "00:00" : at.time}`,
      from: [last.source.title],
      why: `"${clip(last.text, 120)}"${explicit ? "" : " (원문 받은 시각 기준, 시각 확인 필요)"}`,
    });
  }

  // What changed: done-sentences about a release or a change.
  const changed = uniq(
    units
      .filter(
        (u) =>
          (RELEASE.test(u.text) || CHANGE.test(u.text)) &&
          DONE.test(u.text) &&
          !FUTURE.test(u.text),
      )
      .map((u) => u.text),
  ).slice(-3);
  if (changed.length)
    out.push({
      field: "changeSummary",
      value: changed.map((t) => `- ${clip(t)}`).join("\n"),
      from: uniq(
        units
          .filter((u) => changed.includes(u.text))
          .map((u) => u.source.title),
      ),
      why: "배포·변경을 마쳤다고 적힌 문장",
    });

  // Problem: requirement candidates before the release.
  const before = sources.filter(
    (s) => !releaseDay || parts(s.collectedAt, timeZone).day <= releaseDay,
  );
  const cands = before
    .flatMap((s) =>
      extractCandidates(s.rawText)
        .filter((c) => c.type !== "question" && c.type !== "decision")
        .map((c) => ({ c, s })),
    )
    .filter(({ c }) => !(RELEASE.test(c.evidence) && DONE.test(c.evidence)));
  const top = [...cands].sort((a, b) => b.c.score - a.c.score).slice(0, 3);
  if (top.length)
    out.push({
      field: "problem",
      value: top.map(({ c }) => `- ${clip(c.evidence)}`).join("\n"),
      from: uniq(top.map(({ s }) => s.title)),
      why: "원문에서 오류·요청·변경으로 찾은 문장",
    });

  // Retro: problems reported after the release.
  if (releaseDay) {
    const after = sources
      .filter((s) => parts(s.collectedAt, timeZone).day > releaseDay!)
      .flatMap((s) =>
        extractCandidates(s.rawText)
          .filter((c) => c.type === "bug")
          .map((c) => ({ c, s })),
      )
      .slice(0, 3);
    if (after.length)
      out.push({
        field: "retro",
        value:
          "배포 후 들어온 문의·오류:\n" +
          after.map(({ c }) => `- ${clip(c.evidence)}`).join("\n"),
        from: uniq(after.map(({ s }) => s.title)),
        why: "배포일 뒤에 받은 원문의 오류 문장",
      });
  }

  // My contribution: only countable facts from the linked originals.
  const byType = Object.entries(
    sources.reduce<Record<string, number>>((m, s) => {
      m[s.sourceType] = (m[s.sourceType] ?? 0) + 1;
      return m;
    }, {}),
  )
    .map(([t, n]) => `${typeNames[t] ?? t} ${n}`)
    .join("·");
  const verb = {
    fix: "오류 원인 확인과 수정 요구사항 정리",
    improvement: "개선 요구사항 정리와 개선안 기획",
    new: "신규 기능 요구사항 정리와 기획",
    other: "요구사항 정리",
  }[input.category];
  out.push({
    field: "contribution",
    value: `원문 ${sources.length}건(${byType})${cands.length ? `에서 요구사항 ${cands.length}건을 모아` : "을 바탕으로"} ${verb}${releases.length ? ", 배포 확인" : ""}`,
    from: uniq(sources.map((s) => s.title)),
    why: "연결된 원문 수·요구사항 수·과제 유형으로 만든 문장(내가 한 일을 꼭 확인해 고쳐 주세요)",
  });
  return out;
}
