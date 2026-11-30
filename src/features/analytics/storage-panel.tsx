"use client";

import { useCallback, useEffect, useId, useState } from "react";
import { session } from "../records/browser-store";
import type { ImportMeta } from "../../lib/analytics/store";
import {
  exportKey,
  importKey,
  purgeExpired,
  storedSessionsCsv,
  workspaceKey,
} from "../../lib/analytics/imports";
import { analyticsStore, readRetention, writeRetention } from "./browser";
import { storedTableCsv } from "../../lib/tabular/import";

const mb = (b: number | null) =>
  b === null ? "알 수 없음" : `${(b / 1_000_000).toFixed(1)}MB`;
const int = (n: number) => n.toLocaleString("ko-KR");

function download(name: string, parts: BlobPart[], type: string) {
  const url = URL.createObjectURL(new Blob(parts, { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Settings: imported analysis data kept in IndexedDB, separate from records. */
export function AnalyticsStoragePanel() {
  const ids = useId();
  const ws = session.workspaceId;
  const [imports, setImports] = useState<ImportMeta[] | null>(null);
  const [usage, setUsage] = useState<{
    usedBytes: number | null;
    quotaBytes: number | null;
  }>({
    usedBytes: null,
    quotaBytes: null,
  });
  const [key, setKey] = useState<{ createdAt: string; source: string } | null>(
    null,
  );
  const [retention, setRetention] = useState<number | null>(() =>
    typeof window === "undefined" ? null : readRetention(),
  );
  const [keyText, setKeyText] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const refresh = useCallback(async () => {
    try {
      const store = await analyticsStore();
      const now = new Date().toISOString();
      const purged = await purgeExpired(store, ws, readRetention(), now);
      if (purged)
        setMessage(`보존 기간이 지난 가져오기 ${purged}건을 지웠습니다.`);
      setImports(await store.listImports(ws));
      setUsage(await store.usage());
      const k = await workspaceKey(store, ws, now);
      setKey({ createdAt: k.createdAt, source: k.source });
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "분석 저장소를 열지 못했습니다.",
      );
      setImports([]);
    }
  }, [ws]);
  useEffect(() => {
    const t = setTimeout(() => void refresh(), 0);
    window.addEventListener("pmzip:analytics", refresh);
    return () => {
      clearTimeout(t);
      window.removeEventListener("pmzip:analytics", refresh);
    };
  }, [refresh]);

  async function remove(m: ImportMeta) {
    if (
      !window.confirm(
        `가져오기 "${m.label}"(${int(m.rows)}행)를 지울까요? 원본 파일과 월별 집계는 그대로입니다.`,
      )
    )
      return;
    const store = await analyticsStore();
    await store.deleteImport(m.id);
    setMessage("가져오기를 지웠습니다.");
    void refresh();
  }
  async function csv(m: ImportMeta) {
    const store = await analyticsStore();
    download(
      m.sourceKind === "table"
        ? m.label.replace(/\.[^.]+$/, "") + `_${m.importedAt.slice(0, 10)}.csv`
        : `galaxy_coach_sessions_${m.importedAt.slice(0, 10)}.csv`,
      m.sourceKind === "table"
        ? await storedTableCsv(store, m)
        : m.sourceKind === "sessions"
          ? await storedTableCsv(store, {
              ...m,
              table: {
                fileType: "csv",
                sourceKey: null,
                preview: [],
                columns: [
                  "session_id",
                  "user_id",
                  "started_at",
                  "completed_at",
                  "updated_at",
                  "status",
                  "is_completed",
                  "country",
                  "subsidiary",
                  "language",
                  "scenario_id",
                  "scenario_type",
                  "product",
                  "score",
                  "duration",
                  "is_test_user",
                ],
              },
            })
          : await storedSessionsCsv(store, m.id),
      "text/csv;charset=utf-8",
    );
  }
  async function copyKey() {
    const text = await exportKey(await analyticsStore(), ws);
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setMessage(
        "가명화 키를 복사했습니다. 다른 기기의 같은 칸에 붙여넣으세요. 남에게 보내지 마세요.",
      );
    } catch {
      setKeyText(text);
      setMessage("복사하지 못해 아래 칸에 표시했습니다.");
    }
  }
  async function applyKey() {
    setError("");
    try {
      await importKey(
        await analyticsStore(),
        ws,
        keyText,
        new Date().toISOString(),
      );
      setKeyText("");
      setMessage("다른 기기의 가명화 키로 바꿨습니다.");
      void refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "키를 바꾸지 못했습니다.");
    }
  }

  return (
    <section className="panel coach-data" aria-labelledby={`${ids}-h`}>
      <h2 id={`${ids}-h`}>분석 데이터 저장소</h2>
      <p className="subtle">
        가져온 세션 데이터는 기록(원문·과제)과 따로 이 브라우저의 IndexedDB에
        둡니다. 사용자 ID는 이 워크스페이스의 키로 가명화(HMAC)해 저장하며 실제
        ID는 남지 않습니다. 같은 사람은 모든 데이터 소스에서 같은 가명으로
        연결됩니다. 서버로 보내지 않습니다.
      </p>
      <p className="subtle">
        사용량 {mb(usage.usedBytes)} / 한도 {mb(usage.quotaBytes)} · 가명화 키{" "}
        {key
          ? `${key.source === "imported" ? "다른 기기에서 가져옴" : "이 기기에서 생성"} ${key.createdAt.slice(0, 10)}`
          : "-"}
      </p>
      {error && (
        <p role="alert" className="error-box">
          {error}
        </p>
      )}
      {message && (
        <p role="status" className="notice">
          {message}
        </p>
      )}
      {imports === null ? (
        <p className="subtle">불러오는 중…</p>
      ) : imports.length === 0 ? (
        <p className="subtle">
          아직 저장된 가져오기가 없습니다. Galaxy Coach DB 세션을 집계하면
          여기에 쌓입니다.
        </p>
      ) : (
        <div className="table-scroll">
          <table className="seg-table" aria-label="저장된 가져오기">
            <thead>
              <tr>
                <th scope="col">가져온 날</th>
                <th scope="col">파일</th>
                <th scope="col">세션·행</th>
                <th scope="col">완료</th>
                <th scope="col">사용자(가명)</th>
                <th scope="col">오류 행</th>
                <th scope="col">상태</th>
                <th scope="col">
                  <span className="visually-hidden">작업</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {imports.map((m) => (
                <tr key={m.id}>
                  <td>{m.importedAt.slice(0, 16).replace("T", " ")}</td>
                  <td className="wrap">{m.label}</td>
                  <td>{int(m.summary?.sessions ?? m.rows)}</td>
                  <td>{m.summary ? int(m.summary.completions) : "-"}</td>
                  <td>{m.summary ? int(m.summary.users) : "-"}</td>
                  <td>{int(m.errorRows)}</td>
                  <td>{m.supersededBy ? "이전 버전" : "현재"}</td>
                  <td>
                    <span className="actions">
                      <button
                        type="button"
                        onClick={() => void csv(m)}
                        aria-label={`${m.importedAt.slice(0, 10)} 세션 CSV`}
                      >
                        세션 CSV
                      </button>
                      <button
                        type="button"
                        onClick={() => void remove(m)}
                        aria-label={`${m.importedAt.slice(0, 10)} 가져오기 지우기`}
                      >
                        지우기
                      </button>
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="seg-form">
        <div className="field">
          <label htmlFor={`${ids}-r`}>보존 기간</label>
          <select
            id={`${ids}-r`}
            value={retention ?? 0}
            onChange={(e) => {
              const v = Number(e.target.value) || null;
              writeRetention(v);
              setRetention(v);
              void refresh();
            }}
          >
            <option value={0}>지우지 않음</option>
            <option value={30}>30일</option>
            <option value={90}>90일</option>
            <option value={365}>1년</option>
          </select>
        </div>
      </div>
      <details>
        <summary>가명화 키 (다른 기기와 같은 가명 쓰기)</summary>
        <p className="subtle">
          두 기기에서 같은 사람을 같은 가명으로 맞추려면 한쪽 키를 다른 쪽에
          넣습니다. 키가 있으면 가명을 실제 ID와 다시 맞춰볼 수 있으니 본인만
          보관하세요. 이미 가져오기가 있는 기기는 키를 바꿀 수 없습니다.
        </p>
        <div className="actions">
          <button type="button" onClick={() => void copyKey()}>
            이 기기 키 복사
          </button>
        </div>
        <div className="field">
          <label htmlFor={`${ids}-k`}>다른 기기의 키 붙여넣기</label>
          <input
            id={`${ids}-k`}
            type="password"
            autoComplete="off"
            value={keyText}
            onChange={(e) => setKeyText(e.target.value)}
          />
        </div>
        <div className="actions">
          <button
            type="button"
            disabled={!keyText.trim()}
            onClick={() => void applyKey()}
          >
            이 키로 바꾸기
          </button>
        </div>
      </details>
    </section>
  );
}
