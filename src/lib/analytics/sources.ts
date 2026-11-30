import { z } from "zod";
import { Sha256 } from "../coach-db/sha256";

/**
 * Data source registry (F45): one row per data source of a project with
 * the metadata analyses depend on. Connected sources (GA4 sheet, DART,
 * StatCounter, Coach DB) are derived from what is stored; manual sources
 * are typed by the user. A fingerprint of the stored content tells when a
 * source changed since the user last confirmed it.
 */
export const sourceTypes = [
  "ga4_sheet",
  "ga4_file",
  "mongo_json",
  "csv",
  "xlsx",
  "manual",
  "mail_export",
  "req_export",
  "dart",
  "statcounter",
] as const;
export type SourceType = (typeof sourceTypes)[number];
export const sourceTypeLabels: Record<SourceType, string> = {
  ga4_sheet: "GA4 (Apps Script 시트)",
  ga4_file: "GA4 CSV·TSV·XLSX",
  mongo_json: "MongoDB JSON",
  csv: "CSV",
  xlsx: "XLSX",
  manual: "수동 입력",
  mail_export: "메일·메신저 내보내기",
  req_export: "요구사항 관리 내보내기",
  dart: "공시(DART)",
  statcounter: "점유율(StatCounter)",
};
export const triState = ["yes", "no", "unknown"] as const;
export type Tri = (typeof triState)[number];
export const triLabels: Record<Tri, string> = {
  yes: "예",
  no: "아니오",
  unknown: "모름",
};

export type SourceFacts = {
  key: string;
  projectId: string | null;
  name: string;
  type: SourceType;
  extractedAt: string | null;
  periodStart: string | null;
  periodEnd: string | null;
  timezone: string | null;
  grain: string;
  sourceVersion: string | null;
  sampled: Tri;
  testExcluded: Tri;
  quality: "ok" | "warn" | "error" | "none";
  qualityNote: string;
  /** Changes whenever the stored content changes; null = nothing stored. */
  fingerprint: string | null;
  filters: string;
  mapping: string;
  derived: boolean;
};

const text = (max: number) => z.string().trim().max(max);
export const overrideSchema = z
  .object({
    filters: text(300).optional(),
    sampled: z.enum(triState).optional(),
    testExcluded: z.enum(triState).optional(),
    note: text(500).optional(),
    ackFingerprint: z.string().max(80).nullable().optional(),
  })
  .strict();
export const manualSourceSchema = z
  .object({
    key: z.string().regex(/^manual:[0-9a-f-]{36}$/),
    projectId: z.uuid().nullable(),
    name: text(100).min(1, "이름을 적어 주세요."),
    type: z.enum(sourceTypes),
    extractedAt: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .nullable(),
    periodStart: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .nullable(),
    periodEnd: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .nullable(),
    timezone: text(64),
    grain: text(40),
    sourceVersion: text(80),
    mapping: text(300),
  })
  .strict()
  .refine(
    (m) => !m.periodStart || !m.periodEnd || m.periodStart <= m.periodEnd,
    "조회 기간 시작이 끝보다 늦습니다.",
  );
export type ManualSource = z.infer<typeof manualSourceSchema>;
export const registrySchema = z
  .object({
    schemaVersion: z.literal(1),
    ownerId: z.uuid(),
    workspaceId: z.uuid(),
    overrides: z.record(z.string().max(120), overrideSchema),
    manual: z.array(manualSourceSchema).max(200),
  })
  .strict();
export type Registry = z.infer<typeof registrySchema>;

export const fingerprintOf = (parts: (string | number | null)[]) =>
  new Sha256().update(JSON.stringify(parts)).hex().slice(0, 16);

export function manualFacts(m: ManualSource): SourceFacts {
  return {
    key: m.key,
    projectId: m.projectId,
    name: m.name,
    type: m.type,
    extractedAt: m.extractedAt,
    periodStart: m.periodStart,
    periodEnd: m.periodEnd,
    timezone: m.timezone || null,
    grain: m.grain,
    sourceVersion: m.sourceVersion || null,
    sampled: "unknown",
    testExcluded: "unknown",
    quality: "none",
    qualityNote: "직접 등록한 정보입니다(파일은 아직 연결되지 않음).",
    fingerprint: fingerprintOf([
      m.extractedAt,
      m.periodStart,
      m.periodEnd,
      m.sourceVersion,
      m.mapping,
    ]),
    filters: "",
    mapping: m.mapping,
    derived: false,
  };
}

export type SourceRow = SourceFacts & {
  note: string;
  /** "new" = never confirmed; "changed" = content differs from confirmed. */
  change: "same" | "new" | "changed" | "empty";
};

/** Derived facts + manual entries, with user overrides and change state. */
export function registryRows(
  derived: SourceFacts[],
  reg: Registry,
): SourceRow[] {
  return [...derived, ...reg.manual.map(manualFacts)].map((f) => {
    const o = reg.overrides[f.key] ?? {};
    const ack = o.ackFingerprint;
    return {
      ...f,
      filters: o.filters ?? f.filters,
      sampled: o.sampled ?? f.sampled,
      testExcluded: o.testExcluded ?? f.testExcluded,
      note: o.note ?? "",
      change:
        f.fingerprint === null
          ? "empty"
          : ack === undefined || ack === null
            ? "new"
            : ack === f.fingerprint
              ? "same"
              : "changed",
    };
  });
}

/** Marks the current content as confirmed (clears "새로·변경됨"). */
export function acknowledge(
  reg: Registry,
  key: string,
  fingerprint: string | null,
): Registry {
  return {
    ...reg,
    overrides: {
      ...reg.overrides,
      [key]: { ...(reg.overrides[key] ?? {}), ackFingerprint: fingerprint },
    },
  };
}

/** Same name + type + period in the same project = the same source. */
export function duplicateOf(
  reg: Registry,
  m: ManualSource,
): ManualSource | null {
  return (
    reg.manual.find(
      (x) =>
        x.key !== m.key &&
        x.projectId === m.projectId &&
        x.type === m.type &&
        x.name.toLowerCase() === m.name.toLowerCase() &&
        x.periodStart === m.periodStart &&
        x.periodEnd === m.periodEnd,
    ) ?? null
  );
}
