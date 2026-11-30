/**
 * Analytics data store: imports (metadata), normalized rows (pseudonymous)
 * and error rows are kept apart from the small aggregates in localStorage.
 * Browser: IndexedDB ("pmzip-analytics"). Tests: in-memory. Same interface.
 */
export type ImportMeta = {
  id: string;
  workspaceId: string;
  sourceKind: "coach_db" | "table" | "sessions";
  label: string;
  files: { name: string; docs: number }[];
  contentHash: string;
  rows: number;
  errorRows: number;
  importedAt: string;
  calcVersion: string;
  pseudonymVersion: string;
  /** Set when a later import of the same kind replaced it in analysis. */
  supersededBy: string | null;
  /** Coach DB imports only. */
  summary?: { sessions: number; completions: number; users: number };
  /** Normalized sessions made from a table import with a mapping. */
  mapping?: {
    rawImportId: string;
    templateId: string;
    templateName: string;
    templateVersion: number;
    projectId: string | null;
    issues: Record<string, number>;
  };
  /** Table imports (CSV/TSV/XLSX/JSON) only. */
  table?: {
    fileType: "csv" | "xlsx" | "json";
    sourceKey: string | null;
    columns: string[];
    preview: Record<string, string | number | boolean | null>[];
  };
};
export type ErrorRow = {
  importId: string;
  n: number;
  check: string;
  recordId: string | null;
  detail: string;
};
export type StoredRow = Record<string, unknown> & {
  importId: string;
  n: number;
};

export interface AnalyticsStore {
  getMeta(key: string): Promise<unknown>;
  setMeta(key: string, value: unknown): Promise<void>;
  listImports(workspaceId: string): Promise<ImportMeta[]>;
  putImport(meta: ImportMeta): Promise<void>;
  /** Rows are written in batches (one stored chunk each); n = first row's order. */
  putRows(
    importId: string,
    rows: Record<string, unknown>[],
    startN: number,
  ): Promise<void>;
  putErrors(rows: ErrorRow[]): Promise<void>;
  eachRow(
    importId: string,
    onBatch: (rows: StoredRow[]) => void,
    batch?: number,
  ): Promise<number>;
  errors(importId: string, limit: number): Promise<ErrorRow[]>;
  deleteImport(importId: string): Promise<void>;
  usage(): Promise<{ usedBytes: number | null; quotaBytes: number | null }>;
}

export function memoryStore(): AnalyticsStore {
  const meta = new Map<string, unknown>();
  const imports = new Map<string, ImportMeta>();
  const rows = new Map<string, StoredRow[]>();
  const errs = new Map<string, ErrorRow[]>();
  return {
    async getMeta(k) {
      return structuredClone(meta.get(k));
    },
    async setMeta(k, v) {
      meta.set(k, structuredClone(v));
    },
    async listImports(ws) {
      return [...imports.values()]
        .filter((m) => m.workspaceId === ws)
        .sort((a, b) => (a.importedAt < b.importedAt ? 1 : -1))
        .map((m) => structuredClone(m));
    },
    async putImport(m) {
      imports.set(m.id, structuredClone(m));
    },
    async putRows(id, list, startN) {
      const cur = rows.get(id) ?? [];
      list.forEach((r, i) =>
        cur.push({ ...structuredClone(r), importId: id, n: startN + i }),
      );
      rows.set(id, cur);
    },
    async putErrors(list) {
      for (const e of list)
        errs.set(e.importId, [...(errs.get(e.importId) ?? []), e]);
    },
    async eachRow(id, onBatch, batch = 5000) {
      const all = rows.get(id) ?? [];
      for (let i = 0; i < all.length; i += batch)
        onBatch(all.slice(i, i + batch));
      return all.length;
    },
    async errors(id, limit) {
      return (errs.get(id) ?? []).slice(0, limit);
    },
    async deleteImport(id) {
      imports.delete(id);
      rows.delete(id);
      errs.delete(id);
    },
    async usage() {
      return { usedBytes: null, quotaBytes: null };
    },
  };
}

const DB = "pmzip-analytics";
const req = <T>(r: IDBRequest<T>) =>
  new Promise<T>((ok, no) => {
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
  });
const done = (tx: IDBTransaction) =>
  new Promise<void>((ok, no) => {
    tx.oncomplete = () => ok();
    tx.onerror = () => no(tx.error);
    tx.onabort = () => no(tx.error ?? new Error("저장이 취소되었습니다."));
  });

export async function indexedDbStore(): Promise<AnalyticsStore> {
  if (typeof indexedDB === "undefined")
    throw new Error("이 브라우저는 IndexedDB를 지원하지 않습니다.");
  const open = indexedDB.open(DB, 1);
  open.onupgradeneeded = () => {
    const db = open.result;
    db.createObjectStore("meta");
    db.createObjectStore("imports", { keyPath: "id" });
    db.createObjectStore("rows", { keyPath: ["importId", "n"] });
    db.createObjectStore("errors", { keyPath: ["importId", "n"] });
  };
  const db = await req(open);
  const range = (id: string) =>
    IDBKeyRange.bound([id, 0], [id, Number.MAX_SAFE_INTEGER]);
  return {
    async getMeta(k) {
      return req(db.transaction("meta").objectStore("meta").get(k));
    },
    async setMeta(k, v) {
      const tx = db.transaction("meta", "readwrite");
      tx.objectStore("meta").put(v, k);
      await done(tx);
    },
    async listImports(ws) {
      const all = (await req(
        db.transaction("imports").objectStore("imports").getAll(),
      )) as ImportMeta[];
      return all
        .filter((m) => m.workspaceId === ws)
        .sort((a, b) => (a.importedAt < b.importedAt ? 1 : -1));
    },
    async putImport(m) {
      const tx = db.transaction("imports", "readwrite");
      tx.objectStore("imports").put(m);
      await done(tx);
    },
    async putRows(id, list, startN) {
      // One record per batch: per-row records make large imports very slow.
      const tx = db.transaction("rows", "readwrite");
      tx.objectStore("rows").put({
        importId: id,
        n: startN,
        rows: list.map((r, i) => ({ ...r, importId: id, n: startN + i })),
      });
      await done(tx);
    },
    async putErrors(list) {
      const tx = db.transaction("errors", "readwrite");
      const st = tx.objectStore("errors");
      for (const e of list) st.put(e);
      await done(tx);
    },
    async eachRow(id, onBatch) {
      let count = 0;
      let lower: IDBValidKey = [id, 0];
      for (;;) {
        const chunks = (await req(
          db
            .transaction("rows")
            .objectStore("rows")
            .getAll(IDBKeyRange.bound(lower, [id, Number.MAX_SAFE_INTEGER]), 4),
        )) as { n: number; rows: StoredRow[] }[];
        if (!chunks.length) break;
        for (const c of chunks) {
          onBatch(c.rows);
          count += c.rows.length;
        }
        lower = [id, chunks.at(-1)!.n + 1];
      }
      return count;
    },
    async errors(id, limit) {
      return (await req(
        db.transaction("errors").objectStore("errors").getAll(range(id), limit),
      )) as ErrorRow[];
    },
    async deleteImport(id) {
      const tx = db.transaction(["imports", "rows", "errors"], "readwrite");
      tx.objectStore("imports").delete(id);
      tx.objectStore("rows").delete(range(id));
      tx.objectStore("errors").delete(range(id));
      await done(tx);
    },
    async usage() {
      try {
        const e = await navigator.storage.estimate();
        return { usedBytes: e.usage ?? null, quotaBytes: e.quota ?? null };
      } catch {
        return { usedBytes: null, quotaBytes: null };
      }
    },
  };
}
