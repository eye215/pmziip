/// <reference lib="webworker" />
import { indexedDbStore } from "../../lib/analytics/store";
import { importTable, type TableImportInput } from "../../lib/tabular/import";

// Parsing, hashing and IndexedDB writes run here so the page stays responsive.
let cancelled = false;
const post = (m: unknown) => (self as unknown as Worker).postMessage(m);
self.onmessage = async (e: MessageEvent) => {
  const m = e.data as
    | { type: "cancel" }
    | { type: "start"; input: Omit<TableImportInput, "file">; file: File };
  if (m.type === "cancel") {
    cancelled = true;
    return;
  }
  cancelled = false;
  try {
    const store = await indexedDbStore();
    const result = await importTable(
      store,
      { ...m.input, file: m.file },
      {
        onProgress: (share, rows) => post({ type: "progress", share, rows }),
        cancelled: () => cancelled,
      },
    );
    post({ type: "done", result });
  } catch (err) {
    post({
      type: "error",
      message: err instanceof Error ? err.message : String(err),
    });
  }
};
