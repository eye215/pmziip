import type { CoachSession, Issue } from "../coach-db/normalize";
import { toCsv, sessionColumns } from "../coach-db/export";
import {
  keyFromText,
  keyToText,
  newKey,
  pseudonymizer,
  PSEUDONYM_VERSION,
} from "./pseudonym";
import type { AnalyticsStore, ImportMeta } from "./store";

const keyName = (ws: string) => `pseudonymKey:${ws}`;
type KeyRecord = {
  key: string;
  createdAt: string;
  source: "generated" | "imported";
};

/** The workspace pseudonym key, created on first use. */
export async function workspaceKey(
  store: AnalyticsStore,
  ws: string,
  now: string,
) {
  const rec = (await store.getMeta(keyName(ws))) as KeyRecord | undefined;
  if (rec?.key)
    return {
      key: keyFromText(rec.key),
      createdAt: rec.createdAt,
      source: rec.source,
    };
  const key = newKey();
  await store.setMeta(keyName(ws), {
    key: keyToText(key),
    createdAt: now,
    source: "generated",
  });
  return { key, createdAt: now, source: "generated" as const };
}
export async function exportKey(store: AnalyticsStore, ws: string) {
  const rec = (await store.getMeta(keyName(ws))) as KeyRecord | undefined;
  return rec?.key ?? null;
}
/**
 * Use another device's key so the same people get the same pseudonyms.
 * Refused while imports exist (their pseudonyms would no longer match).
 */
export async function importKey(
  store: AnalyticsStore,
  ws: string,
  text: string,
  now: string,
) {
  keyFromText(text);
  if ((await store.listImports(ws)).length)
    throw new Error(
      "저장된 가져오기가 있으면 키를 바꿀 수 없습니다. 먼저 지우거나 이 기기의 키를 쓰세요.",
    );
  await store.setMeta(keyName(ws), {
    key: text.trim(),
    createdAt: now,
    source: "imported",
  });
}

export type SaveResult =
  | { status: "duplicate"; existing: ImportMeta }
  | {
      status: "saved";
      meta: ImportMeta;
      previous: ImportMeta | null;
      change: { sessions: number; completions: number; users: number } | null;
    };

/**
 * Stores one Coach DB run: rows with pseudonymous ids, error rows apart.
 * Same content hash as a current import → not stored again. A changed
 * re-import supersedes the previous one and reports the difference.
 */
export async function saveCoachImport(
  store: AnalyticsStore,
  input: {
    id: string;
    workspaceId: string;
    files: { name: string; docs: number }[];
    contentHash: string;
    calcVersion: string;
    sessions: CoachSession[];
    issues: Issue[];
    now: string;
    onProgress?: (share: number) => void;
  },
): Promise<SaveResult> {
  const { workspaceId: ws } = input;
  const current = (await store.listImports(ws)).filter(
    (m) => m.sourceKind === "coach_db" && !m.supersededBy,
  );
  const same = current.find((m) => m.contentHash === input.contentHash);
  if (same) return { status: "duplicate", existing: same };
  const { key } = await workspaceKey(store, ws, input.now);
  const pseudo = pseudonymizer(key);
  const users = new Set<string>();
  let completions = 0;
  const BATCH = 5000;
  for (let i = 0; i < input.sessions.length; i += BATCH) {
    const part = input.sessions.slice(i, i + BATCH).map((s) => {
      const user = pseudo("user", s.user_id);
      if (user) users.add(user);
      if (s.is_completed) completions++;
      return { ...s, user_id: user, splus_uuid: pseudo("splus", s.splus_uuid) };
    });
    await store.putRows(input.id, part, i);
    input.onProgress?.(
      Math.min(0.99, (i + part.length) / Math.max(1, input.sessions.length)),
    );
  }
  const errs = input.issues
    .filter((x) => x.recordId)
    .slice(0, 10_000)
    .map((x, n) => ({
      importId: input.id,
      n,
      check: x.check,
      recordId: x.recordId,
      detail: x.detail.slice(0, 300),
    }));
  for (let i = 0; i < errs.length; i += BATCH)
    await store.putErrors(errs.slice(i, i + BATCH));
  const meta: ImportMeta = {
    id: input.id,
    workspaceId: ws,
    sourceKind: "coach_db",
    label: input.files
      .map((f) => f.name)
      .join(", ")
      .slice(0, 300),
    files: input.files,
    contentHash: input.contentHash,
    rows: input.sessions.length,
    errorRows: errs.length,
    importedAt: input.now,
    calcVersion: input.calcVersion,
    pseudonymVersion: PSEUDONYM_VERSION,
    supersededBy: null,
    summary: {
      sessions: input.sessions.length,
      completions,
      users: users.size,
    },
  };
  await store.putImport(meta);
  const previous = current[0] ?? null;
  for (const p of current)
    await store.putImport({ ...p, supersededBy: input.id });
  input.onProgress?.(1);
  return {
    status: "saved",
    meta,
    previous,
    change: previous
      ? {
          sessions: meta.summary!.sessions - (previous.summary?.sessions ?? 0),
          completions:
            meta.summary!.completions - (previous.summary?.completions ?? 0),
          users: meta.summary!.users - (previous.summary?.users ?? 0),
        }
      : null,
  };
}

/** Deletes imports older than the retention period (days); returns how many. */
export async function purgeExpired(
  store: AnalyticsStore,
  ws: string,
  retentionDays: number | null,
  now: string,
) {
  if (!retentionDays) return 0;
  const limit = Date.parse(now) - retentionDays * 86_400_000;
  let n = 0;
  for (const m of await store.listImports(ws))
    if (Date.parse(m.importedAt) < limit) {
      await store.deleteImport(m.id);
      n++;
    }
  return n;
}

/** Session CSV of a stored import (pseudonymous ids), built in parts. */
export async function storedSessionsCsv(
  store: AnalyticsStore,
  importId: string,
) {
  const parts: string[] = [];
  let first = true;
  await store.eachRow(importId, (rows) => {
    const csv = toCsv(rows, sessionColumns);
    // Header (and BOM) only once.
    parts.push(first ? csv : csv.slice(csv.indexOf("\r\n") + 2));
    first = false;
  });
  if (first) parts.push(toCsv([], sessionColumns));
  return parts;
}
