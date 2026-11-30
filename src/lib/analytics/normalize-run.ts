import { mapRow, type MappingTemplate, type MappedSession } from "./mapping";
import { workspaceKey } from "./imports";
import { pseudonymizer, PSEUDONYM_VERSION } from "./pseudonym";
import type { AnalyticsStore, ErrorRow, ImportMeta } from "./store";
import type { Cell } from "../tabular/flatten";

export type NormalizeResult =
  | { status: "duplicate"; existing: ImportMeta }
  | { status: "saved"; meta: ImportMeta };

/**
 * Raw table import + mapping template → a "sessions" import (separate
 * from the raw rows): deduplicated by session_id (first row wins, later
 * ones reported), user ids pseudonymized, row problems counted by check.
 * The same raw import with the same template version is not run twice.
 */
export async function normalizeImport(
  store: AnalyticsStore,
  raw: ImportMeta,
  tpl: MappingTemplate,
  opts: { id: string; now: string; onProgress?: (done: number) => void },
): Promise<NormalizeResult> {
  if (raw.sourceKind !== "table")
    throw new Error("표 가져오기만 매핑할 수 있습니다.");
  const all = await store.listImports(raw.workspaceId);
  const existing = all.find(
    (m) =>
      m.sourceKind === "sessions" &&
      !m.supersededBy &&
      m.mapping?.rawImportId === raw.id &&
      m.mapping.templateId === tpl.id,
  );
  if (existing) return { status: "duplicate", existing };
  const { key } = await workspaceKey(store, raw.workspaceId, opts.now);
  const pseudo = pseudonymizer(key);
  const seen = new Set<string>();
  const issues: Record<string, number> = {};
  let errors: ErrorRow[] = [];
  let errorCount = 0;
  let out: MappedSession[] = [];
  let written = 0;
  let done = 0;
  const users = new Set<string>();
  let completions = 0;
  const note = (check: string, detail: string, n: number) => {
    issues[check] = (issues[check] ?? 0) + 1;
    errorCount++;
    if (errorCount <= 10_000)
      errors.push({
        importId: opts.id,
        n: errorCount - 1,
        check,
        recordId: `${n + 1}행`,
        detail: detail.slice(0, 300),
      });
  };
  const pending: { rows: MappedSession[]; start: number }[] = [];
  await store.eachRow(raw.id, (rows) => {
    for (const r of rows) {
      const res = mapRow(r as unknown as Record<string, Cell>, tpl);
      const n = r.n;
      if (!res.session) {
        for (const e of res.errors) note(e.check, e.detail, n);
        continue;
      }
      for (const w of res.warnings) note(w.check, w.detail, n);
      const s = res.session;
      if (seen.has(s.session_id)) {
        note("세션 ID 중복", `${s.session_id} → 첫 행만 사용`, n);
        continue;
      }
      seen.add(s.session_id);
      s.user_id = pseudo("user", s.user_id);
      if (s.user_id) users.add(s.user_id);
      if (s.is_completed) completions++;
      out.push(s);
      if (out.length >= 5000) {
        pending.push({ rows: out, start: written });
        written += out.length;
        out = [];
      }
    }
    done += rows.length;
  });
  if (out.length) {
    pending.push({ rows: out, start: written });
    written += out.length;
  }
  for (const p of pending) {
    await store.putRows(
      opts.id,
      p.rows as unknown as Record<string, unknown>[],
      p.start,
    );
    opts.onProgress?.(p.start + p.rows.length);
  }
  for (let i = 0; i < errors.length; i += 5000)
    await store.putErrors(errors.slice(i, i + 5000));
  errors = [];
  const meta: ImportMeta = {
    id: opts.id,
    workspaceId: raw.workspaceId,
    sourceKind: "sessions",
    label: `${raw.label} → ${tpl.name} v${tpl.version}`.slice(0, 300),
    files: raw.files,
    contentHash: raw.contentHash,
    rows: written,
    errorRows: errorCount,
    importedAt: opts.now,
    calcVersion: "mapping-1",
    pseudonymVersion: PSEUDONYM_VERSION,
    supersededBy: null,
    summary: { sessions: written, completions, users: users.size },
    mapping: {
      rawImportId: raw.id,
      templateId: tpl.id,
      templateName: tpl.name,
      templateVersion: tpl.version,
      projectId: tpl.projectId,
      issues,
    },
  };
  await store.putImport(meta);
  // An older mapping of the same raw import is kept but marked replaced.
  for (const m of all)
    if (
      m.sourceKind === "sessions" &&
      !m.supersededBy &&
      m.mapping?.rawImportId === raw.id
    )
      await store.putImport({ ...m, supersededBy: opts.id });
  void done;
  return { status: "saved", meta };
}
