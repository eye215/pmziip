"use client";
import type {
  TableImportInput,
  TableImportResult,
} from "../../lib/tabular/import";

export type ImportJob = {
  done: Promise<TableImportResult>;
  cancel: () => void;
};

/** Starts a table import in a Web Worker (falls back to the page). */
export function startImport(
  file: File,
  input: Omit<TableImportInput, "file">,
  onProgress: (share: number, rows: number) => void,
): ImportJob {
  if (typeof Worker === "undefined") {
    let cancelled = false;
    const done = (async () => {
      const [{ importTable }, { analyticsStore }] = await Promise.all([
        import("../../lib/tabular/import"),
        import("./browser"),
      ]);
      return importTable(
        await analyticsStore(),
        { ...input, file },
        {
          onProgress,
          cancelled: () => cancelled,
        },
      );
    })();
    return { done, cancel: () => void (cancelled = true) };
  }
  const worker = new Worker(new URL("./import.worker.ts", import.meta.url), {
    type: "module",
  });
  const done = new Promise<TableImportResult>((resolve, reject) => {
    worker.onmessage = (e: MessageEvent) => {
      const m = e.data;
      if (m.type === "progress") onProgress(m.share, m.rows);
      else if (m.type === "done") {
        resolve(m.result);
        worker.terminate();
      } else if (m.type === "error") {
        reject(new Error(m.message));
        worker.terminate();
      }
    };
    worker.onerror = (e) => {
      reject(new Error(e.message || "가져오기 작업이 중단되었습니다."));
      worker.terminate();
    };
  });
  worker.postMessage({ type: "start", input, file });
  return { done, cancel: () => worker.postMessage({ type: "cancel" }) };
}
