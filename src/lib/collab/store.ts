import { z } from "zod";
import { collabTypes } from "./classify";

/**
 * Review state of collaboration classification, kept apart from records
 * (source ids reference the records). Draft suggestions are recomputed
 * from the text; only the user's decisions are stored here.
 */
export const reviewSchema = z
  .object({
    status: z.enum(["confirmed", "rejected"]),
    types: z.array(z.enum(collabTypes)).max(12),
    /** Role of the counterpart, never a person's name. */
    counterpartRole: z.string().trim().max(60),
    note: z.string().trim().max(500),
    decidedAt: z.iso.datetime({ offset: true }),
    rulesVersion: z.string().max(40),
  })
  .strict();
export const collabStoreSchema = z
  .object({
    schemaVersion: z.literal(1),
    ownerId: z.uuid(),
    workspaceId: z.uuid(),
    reviews: z.record(z.string().max(80), reviewSchema),
    /** Manual thread overrides: source id → thread key. */
    threadOf: z.record(z.string().max(80), z.string().max(200)),
  })
  .strict();
export type CollabStore = z.infer<typeof collabStoreSchema>;
export type Review = z.infer<typeof reviewSchema>;
type S = { ownerId: string; workspaceId: string };
export const collabKey = (s: S) =>
  `pmzip:collab:v1:${s.ownerId}:${s.workspaceId}`;
export function loadCollab(
  storage: { getItem: (k: string) => string | null },
  s: S,
): CollabStore {
  const raw = storage.getItem(collabKey(s));
  const empty: CollabStore = {
    schemaVersion: 1,
    ownerId: s.ownerId,
    workspaceId: s.workspaceId,
    reviews: {},
    threadOf: {},
  };
  if (raw === null) return empty;
  const st = collabStoreSchema.parse(JSON.parse(raw));
  if (st.ownerId !== s.ownerId || st.workspaceId !== s.workspaceId)
    throw new Error("다른 워크스페이스의 협업 분류입니다.");
  return st;
}
export function saveCollab(
  storage: { setItem: (k: string, v: string) => void },
  s: S,
  st: CollabStore,
) {
  storage.setItem(collabKey(s), JSON.stringify(collabStoreSchema.parse(st)));
}
