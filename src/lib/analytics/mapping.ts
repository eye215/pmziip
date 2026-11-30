import { z } from "zod";
import type { Cell } from "../tabular/flatten";

/**
 * Field mapping (F46): a versioned, per-project template that turns rows of
 * any imported table into the common session model. Dates, numbers, status
 * values and test users are converted deterministically; rows that cannot
 * be used are reported with a reason instead of being guessed.
 */
export const targetFields = [
  "session_id",
  "user_id",
  "started_at",
  "completed_at",
  "updated_at",
  "status",
  "country",
  "subsidiary",
  "language",
  "scenario_id",
  "scenario_type",
  "product",
  "score",
  "duration",
  "is_test_user",
] as const;
export type TargetField = (typeof targetFields)[number];
export const requiredFields: TargetField[] = ["session_id", "started_at"];
export const targetLabels: Record<TargetField, string> = {
  session_id: "세션 ID (필수)",
  user_id: "사용자 ID (가명화됨)",
  started_at: "시작 일시 (필수)",
  completed_at: "완료 일시",
  updated_at: "수정 일시",
  status: "상태",
  country: "국가",
  subsidiary: "법인",
  language: "언어",
  scenario_id: "시나리오 ID",
  scenario_type: "시나리오 유형",
  product: "제품",
  score: "점수",
  duration: "소요 시간(초)",
  is_test_user: "테스트 사용자 여부",
};
export const transforms = [
  "text",
  "datetime",
  "yyyymmdd",
  "excel_serial",
  "epoch_ms",
  "epoch_s",
  "number",
  "bool",
  "country",
] as const;
export type Transform = (typeof transforms)[number];
export const transformLabels: Record<Transform, string> = {
  text: "글자 그대로",
  datetime: "날짜·시각(ISO 등)",
  yyyymmdd: "YYYYMMDD(GA4)",
  excel_serial: "엑셀 날짜 숫자",
  epoch_ms: "유닉스 시간(밀리초)",
  epoch_s: "유닉스 시간(초)",
  number: "숫자",
  bool: "예/아니오",
  country: "국가 코드(대문자 2~3자)",
};
export const statusValues = [
  "completed",
  "started",
  "in_progress",
  "abandoned",
  "unknown",
] as const;
export type StatusValue = (typeof statusValues)[number];
export const statusLabels: Record<StatusValue, string> = {
  completed: "완료",
  started: "시작",
  in_progress: "진행 중",
  abandoned: "중단",
  unknown: "모름",
};

const fieldMap = z
  .object({
    column: z.string().max(200).nullable(),
    transform: z.enum(transforms),
  })
  .strict();
export const templateSchema = z
  .object({
    id: z.uuid(),
    /** Same lineage across versions. */
    lineage: z.uuid(),
    version: z.number().int().positive(),
    projectId: z.uuid().nullable(),
    name: z.string().trim().min(1).max(80),
    /** IANA zone for date-times without an offset. */
    timeZone: z.string().max(64),
    fields: z.record(z.enum(targetFields), fieldMap),
    statusMap: z.record(z.string().max(100), z.enum(statusValues)),
    testValues: z.array(z.string().max(100)).max(50),
    createdAt: z.iso.datetime({ offset: true }),
  })
  .strict();
export type MappingTemplate = z.infer<typeof templateSchema>;

/** Guess a column per target field from header names (user confirms). */
const HINTS: Record<TargetField, RegExp> = {
  session_id: /^(session(_?id)?|_id|sid)$|session/i,
  user_id: /^(user(_?id)?|uid|member(_?id)?)$|user/i,
  started_at: /(start|created|begin|date$|^date|timestamp)/i,
  completed_at: /(complet|finish|end(ed)?_?(at|time))/i,
  updated_at: /updat|modif/i,
  status: /status|state$|step/i,
  country: /country|국가/i,
  subsidiary: /subsidiar|법인|legal/i,
  language: /lang|언어|locale/i,
  scenario_id: /scenario_?id|scenario$/i,
  scenario_type: /scenario_?type|sales_?case|type$/i,
  product: /product|제품|device|model/i,
  score: /score|점수|nsp_value/i,
  duration: /duration|elapsed|소요/i,
  is_test_user: /test/i,
};
export function guessFields(columns: string[]): MappingTemplate["fields"] {
  const used = new Set<string>();
  const out = {} as MappingTemplate["fields"];
  for (const t of targetFields) {
    const col = columns.find((c) => !used.has(c) && HINTS[t].test(c)) ?? null;
    if (col) used.add(col);
    out[t] = { column: col, transform: defaultTransform(t) };
  }
  return out;
}
export function defaultTransform(t: TargetField): Transform {
  if (["started_at", "completed_at", "updated_at"].includes(t))
    return "datetime";
  if (t === "score" || t === "duration") return "number";
  if (t === "is_test_user") return "bool";
  if (t === "country") return "country";
  return "text";
}

// ── conversion ──────────────────────────────────────────────────────
/** Offset (minutes) of a zone at an instant. */
function zoneOffset(ms: number, timeZone: string) {
  const p = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(new Date(ms));
  const g = (t: string) => Number(p.find((x) => x.type === t)!.value);
  const asUtc = Date.UTC(
    g("year"),
    g("month") - 1,
    g("day"),
    g("hour"),
    g("minute"),
    g("second"),
  );
  return (asUtc - ms) / 60000;
}
/** Wall-clock parts in a zone → UTC ISO. */
function wallToUtc(
  y: number,
  mo: number,
  d: number,
  h: number,
  mi: number,
  s: number,
  timeZone: string,
) {
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59 || s > 59)
    return null;
  const guess = Date.UTC(y, mo - 1, d, h, mi, s);
  const check = new Date(guess);
  if (check.getUTCDate() !== d) return null; // e.g. 02-30
  const off = zoneOffset(guess - zoneOffset(guess, timeZone) * 60000, timeZone);
  return new Date(guess - off * 60000).toISOString();
}

export function convert(
  v: Cell | undefined,
  t: Transform,
  timeZone: string,
): Cell | "INVALID" {
  if (v === null || v === undefined || v === "") return null;
  const s = String(v).trim();
  if (s === "") return null;
  switch (t) {
    case "text":
      return s.slice(0, 300);
    case "number": {
      const n = typeof v === "number" ? v : Number(s.replace(/,/g, ""));
      return Number.isFinite(n) ? n : "INVALID";
    }
    case "bool":
      if (/^(true|1|y|yes|예|o|테스트|test)$/i.test(s)) return true;
      if (/^(false|0|n|no|아니오|x)$/i.test(s)) return false;
      return "INVALID";
    case "country": {
      const c = s.toUpperCase();
      return /^[A-Z]{2,3}$/.test(c) ? c : "INVALID";
    }
    case "yyyymmdd": {
      const m = s.match(/^(\d{4})(\d{2})(\d{2})$/);
      return m
        ? (wallToUtc(+m[1], +m[2], +m[3], 0, 0, 0, timeZone) ?? "INVALID")
        : "INVALID";
    }
    case "excel_serial": {
      const n = typeof v === "number" ? v : Number(s);
      if (!Number.isFinite(n) || n < 1 || n > 2958465) return "INVALID";
      // Excel day 25569 = 1970-01-01; the fraction is the wall-clock time.
      const ms = Math.round((n - 25569) * 86400000);
      const d = new Date(ms);
      return (
        wallToUtc(
          d.getUTCFullYear(),
          d.getUTCMonth() + 1,
          d.getUTCDate(),
          d.getUTCHours(),
          d.getUTCMinutes(),
          d.getUTCSeconds(),
          timeZone,
        ) ?? "INVALID"
      );
    }
    case "epoch_ms":
    case "epoch_s": {
      const n = typeof v === "number" ? v : Number(s);
      if (!Number.isFinite(n)) return "INVALID";
      const d = new Date(t === "epoch_s" ? n * 1000 : n);
      return Number.isNaN(d.getTime()) ? "INVALID" : d.toISOString();
    }
    case "datetime": {
      // With an offset or Z: exact instant. Without: wall clock in timeZone.
      if (/([zZ]|[+-]\d{2}:?\d{2})$/.test(s)) {
        const d = new Date(s);
        return Number.isNaN(d.getTime()) ? "INVALID" : d.toISOString();
      }
      const m = s.match(
        /^(\d{4})[-./](\d{1,2})[-./](\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?/,
      );
      if (!m) return "INVALID";
      return (
        wallToUtc(
          +m[1],
          +m[2],
          +m[3],
          +(m[4] ?? 0),
          +(m[5] ?? 0),
          +(m[6] ?? 0),
          timeZone,
        ) ?? "INVALID"
      );
    }
  }
}

export type MappedSession = {
  session_id: string;
  user_id: string | null;
  started_at: string;
  completed_at: string | null;
  updated_at: string | null;
  status: StatusValue;
  is_completed: boolean;
  country: string;
  subsidiary: string | null;
  language: string | null;
  scenario_id: string | null;
  scenario_type: string | null;
  product: string | null;
  score: number | null;
  duration: number | null;
  is_test_user: boolean | null;
};
export type RowIssue = { check: string; detail: string };

/**
 * One row → a session or the reasons it cannot be used. completed_at is
 * never filled from updated_at; an unmapped status value becomes "unknown".
 */
export function mapRow(
  row: Record<string, Cell>,
  tpl: MappingTemplate,
):
  | { session: MappedSession; warnings: RowIssue[] }
  | { session: null; errors: RowIssue[] } {
  const errors: RowIssue[] = [];
  const warnings: RowIssue[] = [];
  const get = (f: TargetField) => {
    const m = tpl.fields[f];
    if (!m?.column) return null;
    const v = convert(row[m.column], m.transform, tpl.timeZone);
    if (v === "INVALID") {
      (requiredFields.includes(f) ? errors : warnings).push({
        check: f.endsWith("_at") ? "잘못된 날짜" : "변환 실패",
        detail: `${targetLabels[f]}: ${String(row[m.column]).slice(0, 60)}`,
      });
      return null;
    }
    return v;
  };
  const sid = get("session_id");
  const started = get("started_at");
  if (sid === null && !errors.length)
    errors.push({ check: "필수값 누락", detail: "세션 ID 없음" });
  if (started === null && !errors.some((e) => e.check === "잘못된 날짜"))
    errors.push({ check: "필수값 누락", detail: "시작 일시 없음" });
  if (errors.length) return { session: null, errors };
  const rawStatus = tpl.fields.status?.column
    ? row[tpl.fields.status.column]
    : null;
  let status: StatusValue = "unknown";
  if (rawStatus !== null && rawStatus !== undefined && rawStatus !== "") {
    const mapped = tpl.statusMap[String(rawStatus).trim()];
    if (mapped) status = mapped;
    else
      warnings.push({
        check: "상태값 미지정",
        detail: `'${String(rawStatus).slice(0, 40)}' → 모름`,
      });
  }
  const completedAt = get("completed_at") as string | null;
  const doneCol = tpl.fields.completed_at?.column;
  if (status === "completed" && doneCol && doneCol in row && !completedAt)
    warnings.push({
      check: "완료 시각 없음",
      detail: "완료 상태지만 완료 시각이 비어 있음(수정 일시로 대신하지 않음)",
    });
  const testCol = tpl.fields.is_test_user?.column;
  let isTest = get("is_test_user") as boolean | null;
  if (
    testCol &&
    tpl.testValues.length &&
    row[testCol] !== null &&
    row[testCol] !== undefined
  )
    isTest =
      tpl.testValues.includes(String(row[testCol]).trim()) || isTest === true;
  const num = (v: Cell) => (typeof v === "number" ? v : null);
  const str = (v: Cell) => (v === null ? null : String(v));
  return {
    session: {
      session_id: String(sid),
      user_id: str(get("user_id")),
      started_at: String(started),
      completed_at: completedAt,
      updated_at: get("updated_at") as string | null,
      status,
      is_completed: status === "completed",
      country: (get("country") as string | null) ?? "UNKNOWN",
      subsidiary: str(get("subsidiary")),
      language: str(get("language")),
      scenario_id: str(get("scenario_id")),
      scenario_type: str(get("scenario_type")),
      product: str(get("product")),
      score: num(get("score")),
      duration: num(get("duration")),
      is_test_user: isTest,
    },
    warnings,
  };
}
