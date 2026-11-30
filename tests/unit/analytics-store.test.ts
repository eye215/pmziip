import { describe, expect, it } from "vitest";
import { memoryStore } from "../../src/lib/analytics/store";
import {
  exportKey,
  importKey,
  purgeExpired,
  saveCoachImport,
  storedSessionsCsv,
  workspaceKey,
} from "../../src/lib/analytics/imports";
import {
  defaultCoachDbConfig,
  normalizeAll,
} from "../../src/lib/coach-db/normalize";

// Synthetic sessions only.
const WS = "00000000-0000-4000-8000-000000000001";
const oid = (n: number) => ({ $oid: n.toString(16).padStart(24, "0") });
function run(extra = 0) {
  return normalizeAll(
    {
      users: [{ _id: oid(1), personalData: { countryCode: "KR" } }],
      stageInfos: [],
      voiceSessions: Array.from({ length: 3 + extra }, (_, i) => ({
        _id: oid(100 + i),
        user: oid(1),
        createdAt: { $date: "2026-05-01T00:00:00Z" },
        state: {},
      })),
      salesInfos: [
        {
          _id: oid(300),
          user: oid(1),
          createdAt: { $date: "2026-09-01T00:00:00Z" },
          status: "completed",
          state: { sales_info: { session: "s1", report: 1 } },
        },
      ],
    },
    defaultCoachDbConfig,
  );
}
let n = 0;
const save = (
  store: ReturnType<typeof memoryStore>,
  hash: string,
  extra = 0,
  now = "2026-11-30T00:00:00.000Z",
) => {
  const out = run(extra);
  return saveCoachImport(store, {
    id: `00000000-0000-4000-8000-${String(900 + n++).padStart(12, "0")}`,
    workspaceId: WS,
    files: [{ name: "voice_sessions.json", docs: 3 + extra }],
    contentHash: hash.repeat(64).slice(0, 64),
    calcVersion: "coach-db-1.0",
    sessions: out.sessions,
    issues: out.issues,
    now,
  });
};

describe("analytics store (raw rows apart, pseudonymous)", () => {
  it("stores pseudonymous rows and error rows; raw ids never stored", async () => {
    const store = memoryStore();
    const r = await save(store, "a");
    expect(r.status).toBe("saved");
    const rows: Record<string, unknown>[] = [];
    await store.eachRow(r.status === "saved" ? r.meta.id : "", (b) =>
      rows.push(...b),
    );
    expect(rows).toHaveLength(4);
    expect(
      rows.every(
        (x) => typeof x.user_id === "string" && /^p_/.test(x.user_id as string),
      ),
    ).toBe(true);
    expect(JSON.stringify(rows)).not.toContain("000000000000000000000001");
    // V1 and V2 rows of the same person share one pseudonym.
    expect(new Set(rows.map((x) => x.user_id)).size).toBe(1);
    const csv = (
      await storedSessionsCsv(store, rows[0].importId as string)
    ).join("");
    expect(csv.split("\r\n").filter(Boolean)).toHaveLength(5); // header + 4
    expect(
      (await store.errors(rows[0].importId as string, 10)).length,
    ).toBeGreaterThan(0);
  });

  it("same file again is not stored twice; a changed file supersedes and shows the change", async () => {
    const store = memoryStore();
    await save(store, "a");
    expect((await save(store, "a")).status).toBe("duplicate");
    const r = await save(store, "b", 2);
    expect(r.status).toBe("saved");
    if (r.status !== "saved") return;
    expect(r.change).toEqual({ sessions: 2, completions: 0, users: 0 });
    const list = await store.listImports(WS);
    expect(list.map((m) => [m.rows, m.supersededBy === null])).toEqual([
      [6, true],
      [4, false],
    ]);
  });

  it("pseudonyms stay the same across imports (one key per workspace)", async () => {
    const store = memoryStore();
    const a = await save(store, "a");
    const b = await save(store, "b", 1);
    const users = async (id: string) => {
      const s = new Set<unknown>();
      await store.eachRow(id, (r) => r.forEach((x) => s.add(x.user_id)));
      return [...s];
    };
    if (a.status !== "saved" || b.status !== "saved") throw new Error();
    expect(await users(a.meta.id)).toEqual(await users(b.meta.id));
    // A key can be moved to another device only before anything is stored.
    const text = await exportKey(store, WS);
    const other = memoryStore();
    await importKey(other, WS, text!, "2026-11-30T00:00:00.000Z");
    const k1 = await workspaceKey(store, WS, "x");
    const k2 = await workspaceKey(other, WS, "x");
    expect(k2.key).toEqual(k1.key);
    await expect(importKey(store, WS, text!, "x")).rejects.toThrow(
      "저장된 가져오기",
    );
  });

  it("retention deletes old imports with their rows", async () => {
    const store = memoryStore();
    const old = await save(store, "a", 0, "2026-01-01T00:00:00.000Z");
    await save(store, "b", 0, "2026-11-29T00:00:00.000Z");
    expect(await purgeExpired(store, WS, 90, "2026-11-30T00:00:00.000Z")).toBe(
      1,
    );
    expect(await store.listImports(WS)).toHaveLength(1);
    if (old.status !== "saved") throw new Error();
    expect(await store.eachRow(old.meta.id, () => {})).toBe(0);
    expect(
      await purgeExpired(store, WS, null, "2026-11-30T00:00:00.000Z"),
    ).toBe(0);
  });
});
