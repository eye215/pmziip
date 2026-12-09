import { z } from "zod";

/**
 * Effort in man-months (F56). Estimates and confirmed values are kept apart;
 * efficiency uses confirmed values only and shows estimates separately.
 * Nothing is converted to money or revenue.
 */
export const EFFORT_VERSION = "effort-mm-1";
export const effortRoles = [
  "planning",
  "development",
  "design",
  "qa",
  "operations",
] as const;
export type EffortRole = (typeof effortRoles)[number];
export const roleLabels: Record<EffortRole, string> = {
  planning: "기획",
  development: "개발",
  design: "디자인",
  qa: "QA",
  operations: "운영",
};
const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "월을 골라 주세요.");
export const effortEntrySchema = z
  .object({
    id: z.uuid(),
    projectId: z.uuid({ message: "프로젝트를 골라 주세요." }),
    month,
    role: z.enum(effortRoles),
    mm: z
      .number({ message: "M/M을 숫자로 적어 주세요." })
      .gt(0, "M/M은 0보다 커야 합니다.")
      .max(100, "M/M이 너무 큽니다(최대 100)."),
    kind: z.enum(["estimate", "confirmed"]),
    initiativeId: z.string().max(80).nullable(),
    note: z.string().trim().max(300),
    createdAt: z.iso.datetime({ offset: true }),
    updatedAt: z.iso.datetime({ offset: true }),
  })
  .strict();
export type EffortEntry = z.infer<typeof effortEntrySchema>;
export const effortStoreSchema = z
  .object({
    schemaVersion: z.literal(1),
    ownerId: z.uuid(),
    workspaceId: z.uuid(),
    entries: z.array(effortEntrySchema).max(5000),
  })
  .strict();
export type EffortStore = z.infer<typeof effortStoreSchema>;
type S = { ownerId: string; workspaceId: string };
export const effortKey = (s: S) =>
  `pmzip:effort:v1:${s.ownerId}:${s.workspaceId}`;

export function loadEffort(
  storage: { getItem: (k: string) => string | null },
  s: S,
): EffortStore {
  const raw = storage.getItem(effortKey(s));
  if (raw === null)
    return {
      schemaVersion: 1,
      ownerId: s.ownerId,
      workspaceId: s.workspaceId,
      entries: [],
    };
  const st = effortStoreSchema.parse(JSON.parse(raw));
  if (st.ownerId !== s.ownerId || st.workspaceId !== s.workspaceId)
    throw new Error("다른 워크스페이스의 M/M 기록입니다.");
  return st;
}
export function saveEffort(
  storage: { setItem: (k: string, v: string) => void },
  s: S,
  st: EffortStore,
) {
  storage.setItem(effortKey(s), JSON.stringify(effortStoreSchema.parse(st)));
}

/** Same project, month, role and kind is one entry (no double counting). */
export function findDuplicate(entries: EffortEntry[], e: EffortEntry) {
  return entries.find(
    (x) =>
      x.id !== e.id &&
      x.projectId === e.projectId &&
      x.month === e.month &&
      x.role === e.role &&
      x.kind === e.kind &&
      (x.initiativeId ?? null) === (e.initiativeId ?? null),
  );
}

const round2 = (n: number) => Math.round(n * 100) / 100;
export type EffortSummary = {
  version: string;
  projectId: string;
  fromMonth: string;
  toMonth: string;
  confirmed: number;
  estimate: number;
  byRole: { role: EffortRole; confirmed: number; estimate: number }[];
  months: { month: string; confirmed: number; estimate: number }[];
  /** Months in range with no confirmed entry (not treated as 0 M/M). */
  missingMonths: string[];
};

export function monthsBetween(from: string, to: string) {
  const out: string[] = [];
  let [y, m] = from.split("-").map(Number);
  const [ty, tm] = to.split("-").map(Number);
  while (y < ty || (y === ty && m <= tm)) {
    out.push(`${y}-${String(m).padStart(2, "0")}`);
    if (++m > 12) {
      m = 1;
      y++;
    }
    if (out.length > 240) break;
  }
  return out;
}

export function summarize(
  entries: EffortEntry[],
  projectId: string,
  fromMonth: string,
  toMonth: string,
): EffortSummary {
  const months = monthsBetween(fromMonth, toMonth);
  const inRange = entries.filter(
    (e) => e.projectId === projectId && months.includes(e.month),
  );
  const sum = (xs: EffortEntry[]) => round2(xs.reduce((n, e) => n + e.mm, 0));
  const conf = inRange.filter((e) => e.kind === "confirmed");
  const est = inRange.filter((e) => e.kind === "estimate");
  return {
    version: EFFORT_VERSION,
    projectId,
    fromMonth,
    toMonth,
    confirmed: sum(conf),
    estimate: sum(est),
    byRole: effortRoles
      .map((role) => ({
        role,
        confirmed: sum(conf.filter((e) => e.role === role)),
        estimate: sum(est.filter((e) => e.role === role)),
      }))
      .filter((r) => r.confirmed || r.estimate),
    months: months.map((month) => ({
      month,
      confirmed: sum(conf.filter((e) => e.month === month)),
      estimate: sum(est.filter((e) => e.month === month)),
    })),
    missingMonths: months.filter((m) => !conf.some((e) => e.month === m)),
  };
}

export type EfficiencyRow = {
  label: string;
  value: number | null;
  perConfirmed: number | null;
  perEstimate: number | null;
  note: string;
};
/** value ÷ M/M; a missing value or 0 M/M gives N/A (null), never 0. */
export function efficiency(
  metrics: { label: string; value: number | null; note: string }[],
  s: Pick<EffortSummary, "confirmed" | "estimate">,
): EfficiencyRow[] {
  const per = (v: number | null, mm: number) =>
    v === null || mm <= 0 ? null : v / mm;
  return metrics.map((m) => ({
    ...m,
    perConfirmed: per(m.value, s.confirmed),
    perEstimate: per(m.value, s.estimate),
  }));
}
