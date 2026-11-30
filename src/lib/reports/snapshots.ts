import { z } from "zod";
import { Sha256 } from "../coach-db/sha256";

/** Finalized personal reports: immutable snapshots, new versions only. */
export const snapshotSchema = z
  .object({
    id: z.uuid(),
    type: z.string().max(40),
    title: z.string().max(300),
    fromMonth: z.string().regex(/^\d{4}-\d{2}$/),
    toMonth: z.string().regex(/^\d{4}-\d{2}$/),
    projectId: z.string().max(80).nullable(),
    person: z.string().max(60).nullable(),
    builder: z.string().max(40),
    version: z.number().int().positive(),
    supersedesId: z.uuid().nullable(),
    markdown: z.string().max(400_000),
    contentHash: z.string().regex(/^[0-9a-f]{64}$/),
    finalizedAt: z.iso.datetime({ offset: true }),
  })
  .strict();
export type Snapshot = z.infer<typeof snapshotSchema>;
export const snapshotsSchema = z.array(snapshotSchema).max(1000);
type S = { ownerId: string; workspaceId: string };
export const snapshotsKey = (s: S) =>
  `pmzip:personal-reports:v1:${s.ownerId}:${s.workspaceId}`;

export function loadSnapshots(
  storage: { getItem: (k: string) => string | null },
  s: S,
): Snapshot[] {
  const raw = storage.getItem(snapshotsKey(s));
  return raw ? snapshotsSchema.parse(JSON.parse(raw)) : [];
}

/** Adds a version; the same content as the latest version is refused. */
export function finalizeSnapshot(
  storage: {
    getItem: (k: string) => string | null;
    setItem: (k: string, v: string) => void;
  },
  s: S,
  draft: Omit<
    Snapshot,
    "id" | "version" | "supersedesId" | "contentHash" | "finalizedAt"
  >,
  rt: { id: () => string; now: () => string },
): Snapshot {
  const all = loadSnapshots(storage, s);
  const same = all
    .filter(
      (x) =>
        x.type === draft.type &&
        x.fromMonth === draft.fromMonth &&
        x.toMonth === draft.toMonth &&
        x.projectId === draft.projectId &&
        x.person === draft.person,
    )
    .sort((a, b) => b.version - a.version);
  const contentHash = new Sha256().update(draft.markdown).hex();
  if (same[0]?.contentHash === contentHash)
    throw new Error(
      `이미 같은 내용으로 확정했습니다(v${same[0].version}). 확정본은 고칠 수 없습니다.`,
    );
  const snap = snapshotSchema.parse({
    ...draft,
    id: rt.id(),
    version: (same[0]?.version ?? 0) + 1,
    supersedesId: same[0]?.id ?? null,
    contentHash,
    finalizedAt: rt.now(),
  });
  storage.setItem(
    snapshotsKey(s),
    JSON.stringify(snapshotsSchema.parse([...all, snap])),
  );
  return snap;
}
