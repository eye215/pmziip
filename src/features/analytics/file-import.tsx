"use client";

import { useEffect, useId, useRef, useState } from "react";
import { session } from "../records/browser-store";
import type { ImportMeta } from "../../lib/analytics/store";
import { analyticsStore } from "./browser";
import { startImport, type ImportJob } from "./import-client";
import { MappingEditor } from "./mapping-editor";

const int = (n: number) => n.toLocaleString("ko-KR");

/** File import for one data source: worker, progress, cancel, preview. */
export function FileImport({
  sourceKey,
  label,
  projectId = null,
}: {
  sourceKey: string;
  label: string;
  projectId?: string | null;
}) {
  const ids = useId();
  const job = useRef<ImportJob | null>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<{ share: number; rows: number }>({
    share: 0,
    rows: 0,
  });
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [latest, setLatest] = useState<ImportMeta | null>(null);

  async function refresh() {
    try {
      const list = await (
        await analyticsStore()
      ).listImports(session.workspaceId);
      setLatest(
        list.find((m) => m.table?.sourceKey === sourceKey && !m.supersededBy) ??
          null,
      );
    } catch {
      setLatest(null);
    }
  }
  useEffect(() => {
    const t = setTimeout(() => void refresh(), 0);
    return () => {
      clearTimeout(t);
      job.current?.cancel();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per source
  }, [sourceKey]);

  async function run(file: File) {
    setError("");
    setMessage("");
    setBusy(true);
    setProgress({ share: 0, rows: 0 });
    const j = startImport(
      file,
      {
        fileName: file.name,
        importId: crypto.randomUUID(),
        workspaceId: session.workspaceId,
        sourceKey,
        now: new Date().toISOString(),
      },
      (share, rows) => setProgress({ share, rows }),
    );
    job.current = j;
    try {
      const r = await j.done;
      if (r.status === "cancelled")
        setMessage("가져오기를 취소했습니다. 저장된 것은 없습니다.");
      else if (r.status === "duplicate")
        setMessage(
          `같은 파일이 이미 있습니다(${r.existing.label}, ${r.existing.importedAt.slice(0, 10)}). 다시 저장하지 않았습니다.`,
        );
      else
        setMessage(
          `${int(r.meta.rows)}행을 가져왔습니다${r.meta.errorRows ? ` · 오류 행 ${int(r.meta.errorRows)}개는 따로 보관` : ""}${r.previous ? ` · 이전 파일 대비 ${r.meta.rows - r.previous.rows >= 0 ? "+" : ""}${int(r.meta.rows - r.previous.rows)}행` : ""}.`,
        );
      window.dispatchEvent(new Event("pmzip:analytics"));
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "가져오지 못했습니다.");
    } finally {
      job.current = null;
      setBusy(false);
    }
  }

  const cols = latest?.table?.columns.slice(0, 8) ?? [];
  return (
    <div className="file-import">
      <div className="field">
        <label htmlFor={`${ids}-f`}>
          {label} 파일 가져오기 (CSV·TSV·XLSX·JSON)
        </label>
        <input
          id={`${ids}-f`}
          type="file"
          accept=".csv,.tsv,.txt,.xlsx,.json,.jsonl,.ndjson"
          disabled={busy}
          onChange={(e) => {
            const el = e.target;
            const f = el.files?.[0];
            // Clear only after the import, so the same file can be picked
            // again without touching the file while it is being read.
            if (f) void run(f).finally(() => (el.value = ""));
          }}
        />
      </div>
      {busy && (
        <div className="import-progress">
          <progress
            max={1}
            value={progress.share}
            aria-label="가져오기 진행률"
          />
          <span role="status" className="subtle">
            {Math.round(progress.share * 100)}% · {int(progress.rows)}행
          </span>
          <button type="button" onClick={() => job.current?.cancel()}>
            취소
          </button>
        </div>
      )}
      {error && (
        <p role="alert" className="error-box">
          {error}
        </p>
      )}
      {message && !busy && (
        <p role="status" className="notice">
          {message}
        </p>
      )}
      {latest && (
        <details>
          <summary>
            미리보기 · {latest.label} · {int(latest.rows)}행 · 열{" "}
            {latest.table?.columns.length ?? 0}개
          </summary>
          <div className="table-scroll">
            <table className="seg-table" aria-label={`${label} 미리보기`}>
              <thead>
                <tr>
                  {cols.map((c) => (
                    <th key={c} scope="col">
                      {c}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {(latest.table?.preview ?? []).slice(0, 10).map((r, i) => (
                  <tr key={i}>
                    {cols.map((c) => (
                      <td key={c}>
                        {r[c] === null || r[c] === undefined
                          ? ""
                          : String(r[c]).slice(0, 60)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
      {latest && (
        <MappingEditor key={latest.id} raw={latest} projectId={projectId} />
      )}
    </div>
  );
}
