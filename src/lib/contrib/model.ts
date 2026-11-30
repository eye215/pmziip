import { z } from "zod";

/**
 * Personal contribution records (F55). A record says what *I* did, kept
 * apart from the project's results: linked KPIs, comparisons and feedback
 * are evidence of the team outcome, never converted into a solo result.
 */
export const contribTypes = [
  "problem_discovery",
  "requirements",
  "feature_planning",
  "ux_improvement",
  "policy_design",
  "proactive_proposal",
  "data_analysis",
  "client_alignment",
  "dev_coordination",
  "qa",
  "issue_resolution",
  "release_management",
  "follow_up_business",
] as const;
export type ContribType = (typeof contribTypes)[number];
export const contribLabels: Record<ContribType, string> = {
  problem_discovery: "문제 발견",
  requirements: "요구사항 정의",
  feature_planning: "기능 기획",
  ux_improvement: "UX 개선",
  policy_design: "정책 설계",
  proactive_proposal: "선제적 제안",
  data_analysis: "데이터 분석",
  client_alignment: "고객사 협의",
  dev_coordination: "개발 조율",
  qa: "QA·검증",
  issue_resolution: "이슈 해결",
  release_management: "배포 관리",
  follow_up_business: "후속 사업 기획",
};
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const ids = z.array(z.string().max(80)).max(50);
export const contributionSchema = z
  .object({
    id: z.uuid(),
    person: z.string().trim().min(1).max(60),
    periodStart: day,
    periodEnd: day,
    types: z
      .array(z.enum(contribTypes))
      .min(1, "기여 유형을 하나 이상 골라 주세요.")
      .max(13),
    role: z.string().trim().min(1, "내가 한 역할을 적어 주세요.").max(300),
    projectId: z.uuid().nullable(),
    initiativeIds: ids,
    artifacts: z.string().trim().max(1000),
    kpiRunIds: ids,
    comparisonIds: ids,
    feedbackSourceIds: ids,
    evidence: z.string().trim().max(1000),
    coContributors: z.string().trim().max(300),
    createdAt: z.iso.datetime({ offset: true }),
    updatedAt: z.iso.datetime({ offset: true }),
  })
  .strict()
  .refine((c) => c.periodStart <= c.periodEnd, "기간 시작이 끝보다 늦습니다.");
export type Contribution = z.infer<typeof contributionSchema>;
export const contribStoreSchema = z
  .object({
    schemaVersion: z.literal(1),
    ownerId: z.uuid(),
    workspaceId: z.uuid(),
    items: z.array(contributionSchema).max(2000),
  })
  .strict();
export type ContribStore = z.infer<typeof contribStoreSchema>;
type S = { ownerId: string; workspaceId: string };
export const contribKey = (s: S) =>
  `pmzip:contributions:v1:${s.ownerId}:${s.workspaceId}`;
export function loadContrib(
  storage: { getItem: (k: string) => string | null },
  s: S,
): ContribStore {
  const raw = storage.getItem(contribKey(s));
  if (raw === null)
    return {
      schemaVersion: 1,
      ownerId: s.ownerId,
      workspaceId: s.workspaceId,
      items: [],
    };
  const st = contribStoreSchema.parse(JSON.parse(raw));
  if (st.ownerId !== s.ownerId || st.workspaceId !== s.workspaceId)
    throw new Error("다른 워크스페이스의 기여 기록입니다.");
  return st;
}
export function saveContrib(
  storage: { setItem: (k: string, v: string) => void },
  s: S,
  st: ContribStore,
) {
  storage.setItem(contribKey(s), JSON.stringify(contribStoreSchema.parse(st)));
}
/** Warnings shown with a record (never blocking). */
export function contribWarnings(c: Contribution) {
  const w: string[] = [];
  if (!c.coContributors)
    w.push(
      "공동 기여자가 비어 있습니다. 팀 성과라면 함께한 사람·역할을 적어 주세요.",
    );
  if (!c.initiativeIds.length && !c.evidence && !c.artifacts)
    w.push("연결된 과제·산출물·증빙이 없습니다.");
  if (c.kpiRunIds.length || c.comparisonIds.length)
    w.push(
      "연결한 KPI·비교는 프로젝트(팀) 성과이며 개인 단독 성과로 계산하지 않습니다.",
    );
  return w;
}
