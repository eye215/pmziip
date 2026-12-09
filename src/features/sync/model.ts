import { z } from "zod";
import {
  loadLocal,
  storageKey,
  type LocalStorage,
} from "../records/persistence";
import { loadReports, reportKey } from "../report/model";
import { loadSegments, segmentStorageKey } from "../segment-fin/store";
import { loadRules, rulesKey } from "../intake/rules-store";
import { coachDbKey, loadCoachDb } from "../coach-db/store";
import { registrySchema } from "../../lib/analytics/sources";
import { templateSchema } from "../../lib/analytics/mapping";
import { collabKey, loadCollab } from "../../lib/collab/store";
import { contribKey, loadContrib } from "../../lib/contrib/model";
import { appraisalKey, loadAppraisal } from "../../lib/appraisal/model";
import { effortKey, loadEffort } from "../../lib/effort/model";
import { loadMaskTerms, maskTermsKey } from "../../lib/portfolio/anonymize";
import { loadSnapshots, snapshotsKey } from "../../lib/reports/snapshots";

/**
 * Records sync through the user's own PMZIP spreadsheet (Apps Script web app,
 * company Google account). What travels: the records written in this app —
 * sources/initiatives/measurement, finalized reports, hand-entered segment
 * results. Sheet-backed data (GA, DART, share) is not included: every device
 * reads it from its sheet already. Each item is the exact stored text, so a
 * device ends up byte-identical; remote text is validated before it is used.
 */
export type Session = { ownerId: string; workspaceId: string };
export const SYNC_FORMAT = "pmzip.records-sync";
export const syncItems = [
  "records",
  "reports",
  "segments",
  "rules",
  "coachDb",
  "sources",
  "templates",
  "kpiRuns",
  "comparisons",
  "collab",
  "contributions",
  "personalReports",
  "appraisals",
  "effort",
  "maskTerms",
] as const;
export type SyncItem = (typeof syncItems)[number];

const keyOf = (item: SyncItem, s: Session) =>
  item === "records"
    ? storageKey({ ...s, mode: "synthetic" })
    : item === "reports"
      ? reportKey(s)
      : item === "segments"
        ? segmentStorageKey(s)
        : item === "rules"
          ? rulesKey(s)
          : item === "coachDb"
            ? coachDbKey(s)
            : item === "sources"
              ? `pmzip:data-sources:v1:${s.ownerId}:${s.workspaceId}`
              : item === "templates"
                ? `pmzip:mapping-templates:v1:${s.ownerId}:${s.workspaceId}`
                : item === "kpiRuns"
                  ? `pmzip:kpi-runs:v1:${s.ownerId}:${s.workspaceId}`
                  : item === "comparisons"
                    ? `pmzip:comparisons:v1:${s.ownerId}:${s.workspaceId}`
                    : item === "collab"
                      ? collabKey(s)
                      : item === "contributions"
                        ? contribKey(s)
                        : item === "appraisals"
                          ? appraisalKey(s)
                          : item === "effort"
                            ? effortKey(s)
                            : item === "maskTerms"
                              ? maskTermsKey(s)
                              : snapshotsKey(s);

export const bundleSchema = z
  .object({
    format: z.literal(SYNC_FORMAT),
    formatVersion: z.literal(1),
    items: z
      .object({
        records: z.string().max(8_000_000).nullable(),
        reports: z.string().max(4_000_000).nullable(),
        segments: z.string().max(1_000_000).nullable(),
        // Added later: bundles from older app versions have no rules.
        rules: z.string().max(200_000).nullable().default(null),
        // Coach DB monthly aggregates (no user ids).
        coachDb: z.string().max(6_000_000).nullable().default(null),
        // Data source registry (overrides + manual entries).
        sources: z.string().max(500_000).nullable().default(null),
        // Field mapping templates (all versions).
        templates: z.string().max(1_000_000).nullable().default(null),
        // Approved KPI results (aggregates only).
        kpiRuns: z.string().max(3_000_000).nullable().default(null),
        // Approved before/after comparisons (aggregates only).
        comparisons: z.string().max(3_000_000).nullable().default(null),
        // Collaboration review decisions.
        collab: z.string().max(2_000_000).nullable().default(null),
        // Personal contribution records.
        contributions: z.string().max(2_000_000).nullable().default(null),
        // Finalized personal reports (immutable snapshots).
        personalReports: z.string().max(6_000_000).nullable().default(null),
        // Appraisal forms, evidence links and finalized versions.
        appraisals: z.string().max(6_000_000).nullable().default(null),
        // Man-month entries (estimate/confirmed).
        effort: z.string().max(2_000_000).nullable().default(null),
        // Words to hide in anonymized exports.
        maskTerms: z.string().max(100_000).nullable().default(null),
      })
      .strict(),
  })
  .strict();
export type Bundle = z.infer<typeof bundleSchema>;

export function readBundle(storage: LocalStorage, s: Session): Bundle {
  const items = Object.fromEntries(
    syncItems.map((i) => [i, storage.getItem(keyOf(i, s))]),
  ) as Bundle["items"];
  return { format: SYNC_FORMAT, formatVersion: 1, items };
}

/** Stable text for hashing / comparing two bundles. */
export const bundleText = (b: Bundle) =>
  JSON.stringify(syncItems.map((i) => b.items[i]));

/** True when nothing worth keeping is stored (fresh device). */
export function isEmptyBundle(b: Bundle, s: Session) {
  if (
    b.items.reports ||
    b.items.segments ||
    b.items.rules ||
    b.items.coachDb ||
    b.items.sources ||
    b.items.templates ||
    b.items.kpiRuns ||
    b.items.comparisons ||
    b.items.collab ||
    b.items.contributions ||
    b.items.personalReports ||
    b.items.appraisals ||
    b.items.effort ||
    b.items.maskTerms
  )
    return false;
  if (!b.items.records) return true;
  try {
    const st = loadLocal(memory({ [keyOf("records", s)]: b.items.records }), {
      ...s,
      mode: "synthetic",
    }).state;
    return st.sources.length === 0 && st.initiatives.length === 0;
  } catch {
    return false;
  }
}

function memory(init: Record<string, string>): LocalStorage {
  const m = new Map(Object.entries(init));
  return {
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => void m.set(k, v),
  };
}

/** Throws unless every present item parses as this workspace's data. */
export function validateBundle(raw: unknown, s: Session): Bundle {
  const b = bundleSchema.parse(raw);
  const store = memory(
    Object.fromEntries(
      syncItems
        .filter((i) => b.items[i] !== null)
        .map((i) => [keyOf(i, s), b.items[i] as string]),
    ),
  );
  if (b.items.records !== null) loadLocal(store, { ...s, mode: "synthetic" });
  if (b.items.reports !== null) loadReports(store, s);
  if (b.items.segments !== null) loadSegments(store, s);
  if (b.items.rules !== null) loadRules(store, s);
  if (b.items.coachDb !== null) loadCoachDb(store, s);
  if (b.items.collab !== null) loadCollab(store, s);
  if (b.items.contributions !== null) loadContrib(store, s);
  if (b.items.personalReports !== null) loadSnapshots(store, s);
  if (b.items.appraisals !== null) loadAppraisal(store, s);
  if (b.items.effort !== null) loadEffort(store, s);
  if (b.items.maskTerms !== null) loadMaskTerms(store, s);
  if (
    b.items.comparisons !== null &&
    !Array.isArray(JSON.parse(b.items.comparisons))
  )
    throw new Error("비교 결과 형식이 아닙니다.");
  if (b.items.kpiRuns !== null && !Array.isArray(JSON.parse(b.items.kpiRuns)))
    throw new Error("승인된 KPI 결과 형식이 아닙니다.");
  if (b.items.templates !== null)
    z.array(templateSchema).max(500).parse(JSON.parse(b.items.templates));
  if (b.items.sources !== null) {
    const r = registrySchema.parse(JSON.parse(b.items.sources));
    if (r.ownerId !== s.ownerId || r.workspaceId !== s.workspaceId)
      throw new Error("다른 워크스페이스의 데이터 소스입니다.");
  }
  return b;
}

/**
 * Writes a validated remote bundle. The previous local text of each changed
 * item is kept under a backup key first, so nothing is lost. Returns the
 * items that changed.
 */
export function applyBundle(
  storage: LocalStorage & { removeItem?: (k: string) => void },
  s: Session,
  b: Bundle,
  stamp: string,
): SyncItem[] {
  const changed: SyncItem[] = [];
  for (const i of syncItems) {
    const key = keyOf(i, s);
    const before = storage.getItem(key);
    const after = b.items[i];
    if (before === after || after === null) continue;
    if (before !== null) storage.setItem(`${key}:before-sync:${stamp}`, before);
    storage.setItem(key, after);
    changed.push(i);
  }
  return changed;
}

export type SyncState = {
  /** Sheet revision this device last matched; null = never synced. */
  lastRevision: number | null;
  /** Hash of the local bundle at that moment. */
  lastHash: string | null;
};
export type Decision =
  "in_sync" | "push" | "pull" | "conflict" | "first_push" | "first_pull";

/** What to do, from revisions and hashes only (deterministic). */
export function decide(input: {
  state: SyncState;
  localHash: string;
  localEmpty: boolean;
  remoteRevision: number;
  remoteHash: string | null;
}): Decision {
  const { state, localHash, localEmpty, remoteRevision, remoteHash } = input;
  if (state.lastRevision === null) {
    if (remoteRevision === 0 || remoteHash === null) return "first_push";
    if (remoteHash === localHash) return "in_sync";
    return localEmpty ? "first_pull" : "conflict";
  }
  const localChanged = localHash !== state.lastHash;
  const remoteChanged = remoteRevision !== state.lastRevision;
  if (!localChanged && !remoteChanged) return "in_sync";
  if (localChanged && !remoteChanged) return "push";
  if (!localChanged && remoteChanged) return "pull";
  return remoteHash === localHash ? "in_sync" : "conflict";
}
