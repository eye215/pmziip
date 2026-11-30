import { ObjectSplitter } from "../coach-db/stream";
import { Sha256 } from "../coach-db/sha256";
import { toCsv } from "../coach-db/export";
import type { AnalyticsStore, ErrorRow, ImportMeta } from "../analytics/store";
import { CsvParser, headerNames } from "./csv";
import { readXlsx } from "./xlsx";
import { flatten, type Cell } from "./flatten";

/**
 * Generic table import (CSV/TSV/XLSX/JSON/JSONL) into the analytics store.
 * Runs in a Web Worker in the browser (and directly in tests): streamed,
 * hashed as it reads, rows written in batches, bad rows kept apart with
 * their reason, cancellable (the partial import is removed), and an
 * identical file is not stored twice.
 */
export type FileType = "csv" | "xlsx" | "json";
export function fileTypeOf(name: string): FileType | null {
  const ext = name.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1];
  if (ext === "csv" || ext === "tsv" || ext === "txt") return "csv";
  if (ext === "xlsx") return "xlsx";
  if (ext === "json" || ext === "jsonl" || ext === "ndjson") return "json";
  return null;
}

export type TableImportInput = {
  file: Blob & { name?: string };
  fileName: string;
  importId: string;
  workspaceId: string;
  sourceKey: string | null;
  now: string;
};
export type TableImportResult =
  | { status: "saved"; meta: ImportMeta; previous: ImportMeta | null }
  | { status: "duplicate"; existing: ImportMeta }
  | { status: "cancelled" };

const BATCH = 5000;
const MAX_ERRORS = 10_000;
const MAX_COLUMNS = 500;
const MAX_XLSX = 200 * 1024 * 1024;

export async function importTable(
  store: AnalyticsStore,
  input: TableImportInput,
  hooks: {
    onProgress?: (share: number, rows: number) => void;
    cancelled?: () => boolean;
  } = {},
): Promise<TableImportResult> {
  const type = fileTypeOf(input.fileName);
  if (!type) throw new Error("CSV·TSV·XLSX·JSON 파일만 가져올 수 있습니다.");
  const hash = new Sha256();
  let columns: string[] | null = null;
  const colSet = new Set<string>();
  let batch: Record<string, Cell>[] = [];
  let rows = 0;
  let line = 0;
  let errors: ErrorRow[] = [];
  let errorCount = 0;
  const preview: Record<string, Cell>[] = [];
  const pending: Promise<void>[] = [];
  const flushRows = async () => {
    if (!batch.length) return;
    const b = batch;
    batch = [];
    await store.putRows(input.importId, b, rows - b.length);
  };
  const flushErrors = async () => {
    if (!errors.length) return;
    const e = errors;
    errors = [];
    await store.putErrors(e);
  };
  const addRow = (r: Record<string, Cell>) => {
    rows++;
    if (preview.length < 20) preview.push(r);
    batch.push(r);
  };
  const addError = (check: string, detail: string) => {
    errorCount++;
    if (errorCount <= MAX_ERRORS)
      errors.push({
        importId: input.importId,
        n: errorCount - 1,
        check,
        recordId: `${line}행`,
        detail: detail.slice(0, 300),
      });
  };
  const cancelled = () => hooks.cancelled?.() ?? false;
  const stop = async (): Promise<TableImportResult> => {
    await Promise.all(pending);
    await store.deleteImport(input.importId);
    return { status: "cancelled" };
  };

  if (type === "xlsx") {
    if (input.file.size > MAX_XLSX)
      throw new Error(
        "XLSX는 200MB까지 읽을 수 있습니다. CSV로 저장해 주세요.",
      );
    const bytes = new Uint8Array(await input.file.arrayBuffer());
    hash.update(bytes);
    readXlsx(bytes, (r) => {
      line++;
      if (!columns) {
        if (r.every((v) => v === null || v === "")) return;
        columns = headerNames(r.map((v) => (v === null ? "" : String(v))));
        return;
      }
      if (r.every((v) => v === null || v === "")) return;
      if (
        r.length > columns.length &&
        r.slice(columns.length).some((v) => v !== null && v !== "")
      )
        addError("열 개수 초과", `${r.length}칸 / 머리글 ${columns.length}칸`);
      else addRow(Object.fromEntries(columns.map((c, i) => [c, r[i] ?? null])));
    });
    hooks.onProgress?.(0.5, rows);
    for (let i = 0; i < batch.length; i += BATCH) {
      if (cancelled()) return stop();
      await store.putRows(input.importId, batch.slice(i, i + BATCH), i);
    }
    batch = [];
  } else {
    // Read 4MB slices: bounded memory and exact byte progress.
    const SLICE = 4 * 1024 * 1024;
    const decoder = new TextDecoder("utf-8");
    let offset = 0;
    const reader = {
      async read(): Promise<
        { value: string; done: false } | { value: undefined; done: true }
      > {
        if (offset >= input.file.size) {
          const tail = offset === Infinity ? "" : decoder.decode();
          offset = Infinity;
          return tail
            ? { value: tail, done: false }
            : { value: undefined, done: true };
        }
        const part = input.file.slice(offset, offset + SLICE);
        offset += SLICE;
        return {
          value: decoder.decode(new Uint8Array(await part.arrayBuffer()), {
            stream: true,
          }),
          done: false,
        };
      },
      async cancel() {
        offset = Infinity;
      },
    };
    let read = 0;
    let last = 0;
    const csv =
      type === "csv"
        ? new CsvParser(
            (r) => {
              line++;
              if (!columns) {
                columns = headerNames(r);
                return;
              }
              if (r.length !== columns.length) {
                const extraEmpty =
                  r.length > columns.length &&
                  r.slice(columns.length).every((v) => v === "");
                if (!extraEmpty) {
                  addError(
                    "열 개수 불일치",
                    `${r.length}칸 / 머리글 ${columns.length}칸: ${r.join(" | ").slice(0, 200)}`,
                  );
                  return;
                }
              }
              addRow(
                Object.fromEntries(columns.map((c, i) => [c, r[i] ?? ""])),
              );
            },
            input.fileName.toLowerCase().endsWith(".tsv") ? "\t" : null,
          )
        : null;
    const onJson = (t: string) => {
      line++;
      let doc: unknown;
      try {
        doc = JSON.parse(t);
      } catch {
        addError("JSON 오류", t.slice(0, 200));
        return;
      }
      if (typeof doc !== "object" || doc === null || Array.isArray(doc)) {
        addError("JSON 오류", "객체가 아닌 값");
        return;
      }
      const flat = flatten(doc as Record<string, unknown>);
      for (const k of Object.keys(flat))
        if (!colSet.has(k) && colSet.size < MAX_COLUMNS) colSet.add(k);
      addRow(flat);
    };
    // JSON lines: one document per line, so a broken line stays one error.
    const lines = /\.(jsonl|ndjson)$/i.test(input.fileName);
    let carry = "";
    const lineSplitter = {
      push(chunk: string) {
        const parts = (carry + chunk).split(/\r?\n/);
        carry = parts.pop() ?? "";
        for (const l of parts) if (l.trim()) onJson(l);
      },
      end() {
        if (carry.trim()) onJson(carry);
        carry = "";
      },
    };
    const json =
      type !== "json"
        ? null
        : lines
          ? lineSplitter
          : new ObjectSplitter(onJson);
    for (;;) {
      if (cancelled()) {
        await reader.cancel();
        return stop();
      }
      const { value, done } = await reader.read();
      if (done) break;
      hash.update(value);
      if (csv) csv.push(value);
      else json!.push(value);
      read += value.length;
      if (batch.length >= BATCH) await flushRows();
      if (errors.length >= BATCH) await flushErrors();
      if (hooks.onProgress && read - last > 1_000_000) {
        last = read;
        hooks.onProgress(
          Math.min(0.99, read / Math.max(1, input.file.size)),
          rows,
        );
      }
    }
    try {
      csv?.end();
      json?.end();
    } catch (e) {
      addError("파일 끝 오류", e instanceof Error ? e.message : String(e));
    }
    await flushRows();
  }
  await flushErrors();
  if (cancelled()) return stop();
  const finalColumns: string[] = columns ?? [...colSet];
  if (!rows && !finalColumns.length) {
    await store.deleteImport(input.importId);
    throw new Error("읽을 수 있는 행이 없습니다.");
  }
  const contentHash = hash.hex();
  const others = (await store.listImports(input.workspaceId)).filter(
    (m) => m.sourceKind === "table" && m.id !== input.importId,
  );
  const same = others.find((m) => m.contentHash === contentHash);
  if (same) {
    await store.deleteImport(input.importId);
    return { status: "duplicate", existing: same };
  }
  const current = others.filter(
    (m) =>
      !m.supersededBy &&
      (m.table?.sourceKey ?? null) === input.sourceKey &&
      input.sourceKey !== null,
  );
  const meta: ImportMeta = {
    id: input.importId,
    workspaceId: input.workspaceId,
    sourceKind: "table",
    label: input.fileName.slice(0, 300),
    files: [{ name: input.fileName.slice(0, 200), docs: rows }],
    contentHash,
    rows,
    errorRows: errorCount,
    importedAt: input.now,
    calcVersion: "table-import-1",
    pseudonymVersion: "none",
    supersededBy: null,
    table: {
      fileType: type,
      sourceKey: input.sourceKey,
      columns: finalColumns,
      preview,
    },
  };
  await store.putImport(meta);
  for (const p of current)
    await store.putImport({ ...p, supersededBy: input.importId });
  hooks.onProgress?.(1, rows);
  return { status: "saved", meta, previous: current[0] ?? null };
}

/** CSV of a stored table import (original columns), built in parts. */
export async function storedTableCsv(store: AnalyticsStore, meta: ImportMeta) {
  const cols = meta.table?.columns ?? [];
  const parts: string[] = [];
  let first = true;
  await store.eachRow(meta.id, (rows) => {
    const csv = toCsv(rows, cols);
    parts.push(first ? csv : csv.slice(csv.indexOf("\r\n") + 2));
    first = false;
  });
  if (first) parts.push(toCsv([], cols));
  return parts;
}
