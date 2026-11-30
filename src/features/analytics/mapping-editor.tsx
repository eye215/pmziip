"use client";

import { useId, useState } from "react";
import {
  guessFields,
  statusLabels,
  statusValues,
  targetFields,
  targetLabels,
  transformLabels,
  transforms,
  type MappingTemplate,
  type StatusValue,
  type Transform,
} from "../../lib/analytics/mapping";
import { normalizeImport } from "../../lib/analytics/normalize-run";
import type { ImportMeta } from "../../lib/analytics/store";
import { analyticsStore } from "./browser";
import {
  latestTemplates,
  loadTemplates,
  saveTemplateVersion,
} from "./templates-browser";

const int = (n: number) => n.toLocaleString("ko-KR");
const ZONES = [
  "Asia/Seoul",
  "UTC",
  "America/New_York",
  "Europe/London",
  "Asia/Kolkata",
];

/** Map a table import's columns to the common session model and run it. */
export function MappingEditor({
  raw,
  projectId,
}: {
  raw: ImportMeta;
  projectId: string | null;
}) {
  const ids = useId();
  const columns = raw.table?.columns ?? [];
  const [templates, setTemplates] = useState(() =>
    latestTemplates(loadTemplates()),
  );
  const [draft, setDraft] = useState<
    Omit<MappingTemplate, "id" | "version" | "createdAt">
  >(() => ({
    lineage: crypto.randomUUID(),
    projectId,
    name: `${raw.label.replace(/\.[^.]+$/, "")} 매핑`.slice(0, 80),
    timeZone: "Asia/Seoul",
    fields: guessFields(columns),
    statusMap: {},
    testValues: [],
  }));
  const [saved, setSaved] = useState<MappingTemplate | null>(null);
  const [statusSeen, setStatusSeen] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [issues, setIssues] = useState<Record<string, number> | null>(null);

  function pick(t: MappingTemplate) {
    setDraft({
      lineage: t.lineage,
      projectId: t.projectId,
      name: t.name,
      timeZone: t.timeZone,
      fields: t.fields,
      statusMap: t.statusMap,
      testValues: t.testValues,
    });
    setSaved(t);
    setMessage(`${t.name} v${t.version}을(를) 불러왔습니다.`);
  }
  async function loadStatusValues() {
    const col = draft.fields.status?.column;
    if (!col) return;
    const seen = new Set<string>();
    await (
      await analyticsStore()
    ).eachRow(raw.id, (rows) => {
      for (const r of rows) {
        const v = r[col];
        if (v !== null && v !== undefined && v !== "" && seen.size < 40)
          seen.add(String(v).trim());
      }
    });
    setStatusSeen([...seen].sort());
  }
  function save() {
    setError("");
    try {
      const t = saveTemplateVersion(draft);
      setSaved(t);
      setTemplates(latestTemplates(loadTemplates()));
      setMessage(
        `${t.name} v${t.version}로 저장했습니다. 이전 버전은 그대로 남습니다.`,
      );
      return t;
    } catch (e) {
      setError(e instanceof Error ? e.message : "저장하지 못했습니다.");
      return null;
    }
  }
  async function run() {
    setError("");
    setMessage("");
    const t = saved ?? save();
    if (!t) return;
    setBusy(true);
    try {
      const r = await normalizeImport(await analyticsStore(), raw, t, {
        id: crypto.randomUUID(),
        now: new Date().toISOString(),
        onProgress: (n) => setMessage(`세션 ${int(n)}개 저장 중…`),
      });
      if (r.status === "duplicate") {
        setMessage(
          `이미 이 템플릿 버전으로 정규화했습니다(${r.existing.importedAt.slice(0, 10)}).`,
        );
        setIssues(r.existing.mapping?.issues ?? null);
      } else {
        const s = r.meta.summary!;
        setMessage(
          `세션 ${int(s.sessions)}개(완료 ${int(s.completions)}, 사용자 ${int(s.users)}명, 가명) 정규화했습니다.`,
        );
        setIssues(r.meta.mapping?.issues ?? null);
      }
      window.dispatchEvent(new Event("pmzip:analytics"));
    } catch (e) {
      setError(e instanceof Error ? e.message : "정규화하지 못했습니다.");
    } finally {
      setBusy(false);
    }
  }
  const setField = (
    f: (typeof targetFields)[number],
    patch: Partial<{ column: string | null; transform: Transform }>,
  ) => {
    setSaved(null);
    setDraft({
      ...draft,
      fields: { ...draft.fields, [f]: { ...draft.fields[f], ...patch } },
    });
  };

  return (
    <details className="mapping-editor">
      <summary>필드 매핑 · 공통 세션 모델로 정규화</summary>
      {templates.length > 0 && (
        <div className="field">
          <label htmlFor={`${ids}-t`}>저장된 템플릿</label>
          <select
            id={`${ids}-t`}
            value={saved?.lineage ?? ""}
            onChange={(e) => {
              const t = templates.find((x) => x.lineage === e.target.value);
              if (t) pick(t);
            }}
          >
            <option value="">새 템플릿</option>
            {templates.map((t) => (
              <option key={t.lineage} value={t.lineage}>
                {t.name} v{t.version}
              </option>
            ))}
          </select>
        </div>
      )}
      <div className="seg-form">
        <div className="field">
          <label htmlFor={`${ids}-n`}>템플릿 이름</label>
          <input
            id={`${ids}-n`}
            value={draft.name}
            maxLength={80}
            onChange={(e) => {
              setSaved(null);
              setDraft({ ...draft, name: e.target.value });
            }}
          />
        </div>
        <div className="field">
          <label htmlFor={`${ids}-z`}>시간대 없는 날짜의 기준</label>
          <select
            id={`${ids}-z`}
            value={draft.timeZone}
            onChange={(e) => {
              setSaved(null);
              setDraft({ ...draft, timeZone: e.target.value });
            }}
          >
            {ZONES.map((z) => (
              <option key={z} value={z}>
                {z}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div className="table-scroll">
        <table className="seg-table" aria-label="필드 매핑">
          <thead>
            <tr>
              <th scope="col">공통 필드</th>
              <th scope="col">원본 열</th>
              <th scope="col">변환</th>
            </tr>
          </thead>
          <tbody>
            {targetFields.map((f) => (
              <tr key={f}>
                <td>{targetLabels[f]}</td>
                <td>
                  <select
                    aria-label={`${targetLabels[f]} 원본 열`}
                    value={draft.fields[f]?.column ?? ""}
                    onChange={(e) =>
                      setField(f, { column: e.target.value || null })
                    }
                  >
                    <option value="">(없음)</option>
                    {columns.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </td>
                <td>
                  <select
                    aria-label={`${targetLabels[f]} 변환`}
                    value={draft.fields[f]?.transform ?? "text"}
                    onChange={(e) =>
                      setField(f, { transform: e.target.value as Transform })
                    }
                  >
                    {transforms.map((t) => (
                      <option key={t} value={t}>
                        {transformLabels[t]}
                      </option>
                    ))}
                  </select>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {draft.fields.status?.column && (
        <div className="status-map">
          <div className="actions">
            <button type="button" onClick={() => void loadStatusValues()}>
              상태값 불러오기
            </button>
            <span className="subtle">
              완료로 셀 값을 정합니다. 지정하지 않은 값은
              &apos;모름&apos;입니다.
            </span>
          </div>
          {statusSeen.map((v) => (
            <div className="field" key={v}>
              <label htmlFor={`${ids}-s-${v}`}>상태 &apos;{v}&apos;</label>
              <select
                id={`${ids}-s-${v}`}
                value={draft.statusMap[v] ?? "unknown"}
                onChange={(e) => {
                  setSaved(null);
                  setDraft({
                    ...draft,
                    statusMap: {
                      ...draft.statusMap,
                      [v]: e.target.value as StatusValue,
                    },
                  });
                }}
              >
                {statusValues.map((s) => (
                  <option key={s} value={s}>
                    {statusLabels[s]}
                  </option>
                ))}
              </select>
            </div>
          ))}
        </div>
      )}
      {draft.fields.is_test_user?.column && (
        <div className="field">
          <label htmlFor={`${ids}-tv`}>테스트 사용자로 볼 값 (쉼표로)</label>
          <input
            id={`${ids}-tv`}
            value={draft.testValues.join(", ")}
            onChange={(e) => {
              setSaved(null);
              setDraft({
                ...draft,
                testValues: e.target.value
                  .split(",")
                  .map((x) => x.trim())
                  .filter(Boolean)
                  .slice(0, 50),
              });
            }}
          />
        </div>
      )}
      <div className="actions">
        <button type="button" onClick={() => void save()} disabled={busy}>
          템플릿 저장(새 버전)
        </button>
        <button
          type="button"
          className="primary"
          onClick={() => void run()}
          disabled={busy}
        >
          {busy ? "정규화 중…" : "이 매핑으로 정규화"}
        </button>
      </div>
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
      {issues && Object.keys(issues).length > 0 && (
        <ul className="mapping-issues" aria-label="정규화 검증 결과">
          {Object.entries(issues)
            .sort((a, b) => b[1] - a[1])
            .map(([k, n]) => (
              <li key={k}>
                {k} {int(n)}건
              </li>
            ))}
        </ul>
      )}
    </details>
  );
}
