import { z } from "zod";
import { Sha256 } from "../coach-db/sha256";

/**
 * Appraisal form mapping (F58). The user copies their own appraisal form
 * items and links each item to evidence already in PM.zip (contribution
 * records, initiatives, approved comparisons, confirmed feedback). Comments
 * are written by the user; nothing here writes a comment, and a comment
 * without linked evidence is flagged.
 */
export const APPRAISAL_VERSION = "appraisal-1";

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const ids = z.array(z.string().max(80)).max(50);
export const appraisalItemSchema = z
  .object({
    id: z.uuid(),
    group: z.string().trim().max(60),
    title: z.string().trim().min(1, "항목 이름을 적어 주세요.").max(200),
    criteria: z.string().trim().max(1000),
    contributionIds: ids,
    initiativeIds: ids,
    comparisonIds: ids,
    feedbackSourceIds: ids,
    evidence: z.string().trim().max(1000),
    comment: z.string().trim().max(3000),
  })
  .strict();
export type AppraisalItem = z.infer<typeof appraisalItemSchema>;

export const appraisalFormSchema = z
  .object({
    id: z.uuid(),
    name: z.string().trim().min(1, "양식 이름을 적어 주세요.").max(100),
    cycle: z.string().trim().max(60),
    periodStart: day,
    periodEnd: day,
    items: z.array(appraisalItemSchema).max(80),
    createdAt: z.iso.datetime({ offset: true }),
    updatedAt: z.iso.datetime({ offset: true }),
  })
  .strict()
  .refine((f) => f.periodStart <= f.periodEnd, "기간 시작이 끝보다 늦습니다.");
export type AppraisalForm = z.infer<typeof appraisalFormSchema>;

export const appraisalFinalSchema = z
  .object({
    id: z.uuid(),
    formId: z.uuid(),
    name: z.string().max(100),
    version: z.number().int().positive(),
    supersedesId: z.uuid().nullable(),
    markdown: z.string().max(400_000),
    contentHash: z.string().regex(/^[0-9a-f]{64}$/),
    finalizedAt: z.iso.datetime({ offset: true }),
  })
  .strict();
export type AppraisalFinal = z.infer<typeof appraisalFinalSchema>;

export const appraisalStoreSchema = z
  .object({
    schemaVersion: z.literal(1),
    ownerId: z.uuid(),
    workspaceId: z.uuid(),
    forms: z.array(appraisalFormSchema).max(50),
    finals: z.array(appraisalFinalSchema).max(500),
  })
  .strict();
export type AppraisalStore = z.infer<typeof appraisalStoreSchema>;

type S = { ownerId: string; workspaceId: string };
export const appraisalKey = (s: S) =>
  `pmzip:appraisal:v1:${s.ownerId}:${s.workspaceId}`;

export function loadAppraisal(
  storage: { getItem: (k: string) => string | null },
  s: S,
): AppraisalStore {
  const raw = storage.getItem(appraisalKey(s));
  if (raw === null)
    return {
      schemaVersion: 1,
      ownerId: s.ownerId,
      workspaceId: s.workspaceId,
      forms: [],
      finals: [],
    };
  const st = appraisalStoreSchema.parse(JSON.parse(raw));
  if (st.ownerId !== s.ownerId || st.workspaceId !== s.workspaceId)
    throw new Error("다른 워크스페이스의 인사평가 양식입니다.");
  return st;
}
export function saveAppraisal(
  storage: { setItem: (k: string, v: string) => void },
  s: S,
  st: AppraisalStore,
) {
  storage.setItem(
    appraisalKey(s),
    JSON.stringify(appraisalStoreSchema.parse(st)),
  );
}

export const blankItem = (
  id: string,
  group = "",
  title = "",
  criteria = "",
): AppraisalItem => ({
  id,
  group,
  title,
  criteria,
  contributionIds: [],
  initiativeIds: [],
  comparisonIds: [],
  feedbackSourceIds: [],
  evidence: "",
  comment: "",
});

/**
 * Turns a pasted item list into items. A line ending with ":" or starting
 * with "#" opens a group; other lines are items, optionally "이름 | 기준"
 * (also "이름 - 기준" after a leading bullet). Numbering and bullets are
 * dropped. Deterministic; nothing is sent anywhere.
 */
export function parseItemLines(
  text: string,
  id: () => string,
): AppraisalItem[] {
  const out: AppraisalItem[] = [];
  let group = "";
  for (const raw of text.split(/\r?\n/)) {
    let line = raw.trim();
    if (!line) continue;
    if (line.startsWith("#")) {
      group = line.replace(/^#+\s*/, "").slice(0, 60);
      continue;
    }
    if (/[:：]$/.test(line)) {
      group = line
        .replace(/[:：]$/, "")
        .trim()
        .slice(0, 60);
      continue;
    }
    line = line.replace(/^([-*•·]|\d+[.)]|[가-힣][.)]|\(\d+\))\s*/, "").trim();
    if (!line) continue;
    const [title, ...rest] = line.split(/\s*[|｜\t]\s*/);
    if (!title) continue;
    out.push(
      blankItem(
        id(),
        group,
        title.slice(0, 200),
        rest.join(" ").slice(0, 1000),
      ),
    );
    if (out.length >= 80) break;
  }
  return out;
}

/** A neutral sample to edit; replace it with the company's own items. */
export const SAMPLE_ITEMS = `업무 성과:
목표 달성 | 기간 목표 대비 결과와 근거
과제 완료와 품질 | 배포한 과제, 배포 후 이슈와 대응
역량:
문제 해결 | 문제를 찾고 원인을 확인해 해결한 사례
협업·소통 | 관련 부서·고객사와 합의를 이끈 사례
주도성 | 먼저 제안하고 실행한 사례
성장:
학습과 개선 | 회고에서 나온 개선을 다음 업무에 적용한 사례`;

export type EvidenceContext = {
  contributions: {
    id: string;
    role: string;
    periodStart: string;
    periodEnd: string;
    kpiOrComparison: boolean;
  }[];
  initiatives: { id: string; title: string; releasedAt: string | null }[];
  comparisons: { id: string; title: string }[];
  feedback: { id: string; title: string }[];
};
export type EvidenceLine = {
  kind: "기여" | "과제" | "전후 비교" | "고객 피드백" | "증빙";
  text: string;
  missing?: boolean;
};

export function itemEvidence(
  item: AppraisalItem,
  ctx: EvidenceContext,
): EvidenceLine[] {
  const pick = <T extends { id: string }>(
    list: string[],
    from: T[],
    kind: EvidenceLine["kind"],
    label: (x: T) => string,
  ) =>
    list.map((id): EvidenceLine => {
      const x = from.find((y) => y.id === id);
      return x
        ? { kind, text: label(x) }
        : { kind, text: "지워진 기록", missing: true };
    });
  return [
    ...pick(
      item.contributionIds,
      ctx.contributions,
      "기여",
      (c) => `${c.role} (${c.periodStart} ~ ${c.periodEnd})`,
    ),
    ...pick(
      item.initiativeIds,
      ctx.initiatives,
      "과제",
      (w) =>
        w.title + (w.releasedAt ? ` · 배포 ${w.releasedAt.slice(0, 10)}` : ""),
    ),
    ...pick(item.comparisonIds, ctx.comparisons, "전후 비교", (c) => c.title),
    ...pick(
      item.feedbackSourceIds,
      ctx.feedback,
      "고객 피드백",
      (s) => s.title,
    ),
    ...(item.evidence ? [{ kind: "증빙" as const, text: item.evidence }] : []),
  ];
}

/** Warnings per item (never blocking). */
export function itemWarnings(
  item: AppraisalItem,
  form: Pick<AppraisalForm, "periodStart" | "periodEnd">,
  ctx: EvidenceContext,
): string[] {
  const w: string[] = [];
  const ev = itemEvidence(item, ctx);
  const live = ev.filter((e) => !e.missing);
  if (item.comment && !live.length)
    w.push(
      "근거 없는 코멘트입니다. 기여 기록·과제·증빙을 하나 이상 연결해 주세요.",
    );
  if (ev.some((e) => e.missing))
    w.push("연결한 기록 중 지워진 것이 있습니다. 연결을 다시 확인해 주세요.");
  const out = item.contributionIds
    .map((id) => ctx.contributions.find((c) => c.id === id))
    .filter(
      (c) =>
        c && (c.periodEnd < form.periodStart || c.periodStart > form.periodEnd),
    );
  if (out.length)
    w.push(`평가 기간 밖의 기여 기록 ${out.length}건이 연결되어 있습니다.`);
  if (
    item.comparisonIds.length ||
    item.contributionIds.some(
      (id) => ctx.contributions.find((c) => c.id === id)?.kpiOrComparison,
    )
  )
    w.push(
      "전후 비교·KPI는 프로젝트(팀) 성과입니다. 코멘트에는 내 역할을 함께 적어 주세요.",
    );
  return w;
}

export function formCoverage(form: AppraisalForm, ctx: EvidenceContext) {
  const rows = form.items.map((i) => ({
    evidence: itemEvidence(i, ctx).filter((e) => !e.missing).length,
    comment: i.comment.length > 0,
  }));
  return {
    total: rows.length,
    withEvidence: rows.filter((r) => r.evidence > 0).length,
    withComment: rows.filter((r) => r.comment).length,
    unsupported: rows.filter((r) => r.comment && r.evidence === 0).length,
  };
}

export function formMarkdown(form: AppraisalForm, ctx: EvidenceContext) {
  const c = formCoverage(form, ctx);
  const lines = [
    `# ${form.name}`,
    "",
    `- 평가 기간: ${form.periodStart} ~ ${form.periodEnd}${form.cycle ? ` (${form.cycle})` : ""}`,
    `- 근거 연결 항목: ${c.withEvidence}/${c.total} · 코멘트 작성: ${c.withComment}/${c.total}`,
    `- 매핑 규칙: ${APPRAISAL_VERSION} · 코멘트는 본인이 작성했으며 자동 생성하지 않았습니다.`,
    "- 전후 비교·KPI는 프로젝트(팀) 성과이며 개인 단독 성과로 계산하지 않습니다.",
  ];
  let group: string | null = null;
  for (const i of form.items) {
    if (i.group !== group) {
      group = i.group;
      if (group) lines.push("", `## ${group}`);
    }
    lines.push("", `### ${i.title}`);
    if (i.criteria) lines.push("", `> 기준: ${i.criteria}`);
    lines.push("", i.comment || "_(코멘트 미작성)_");
    const ev = itemEvidence(i, ctx);
    lines.push("", "근거:");
    if (!ev.length) lines.push("- 미연결");
    for (const e of ev) lines.push(`- ${e.kind}: ${e.text}`);
  }
  return lines.join("\n") + "\n";
}

/** Adds an immutable version; the same content as the latest is refused. */
export function finalizeForm(
  st: AppraisalStore,
  form: AppraisalForm,
  markdown: string,
  rt: { id: () => string; now: () => string },
): { store: AppraisalStore; final: AppraisalFinal } {
  const prev = st.finals
    .filter((f) => f.formId === form.id)
    .sort((a, b) => b.version - a.version)[0];
  const contentHash = new Sha256().update(markdown).hex();
  if (prev?.contentHash === contentHash)
    throw new Error(
      `이미 같은 내용으로 확정했습니다(v${prev.version}). 확정본은 고칠 수 없습니다.`,
    );
  const final = appraisalFinalSchema.parse({
    id: rt.id(),
    formId: form.id,
    name: form.name,
    version: (prev?.version ?? 0) + 1,
    supersedesId: prev?.id ?? null,
    markdown,
    contentHash,
    finalizedAt: rt.now(),
  });
  return { store: { ...st, finals: [...st.finals, final] }, final };
}
