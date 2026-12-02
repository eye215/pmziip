"use client";

import { useEffect, useId, useState } from "react";
import {
  acknowledge,
  duplicateOf,
  manualSourceSchema,
  registryRows,
  sourceTypeLabels,
  sourceTypes,
  triLabels,
  triState,
  type Registry,
  type SourceRow,
  type Tri,
} from "../../lib/analytics/sources";
import { derivedFacts, loadRegistry, saveRegistry } from "./sources-browser";
import { FileImport } from "./file-import";

type Project = {
  id: string;
  name: string;
  kind: string;
  timezone: string;
  archivedAt: string | null;
};
const qualityText = {
  ok: "정상",
  warn: "확인 필요",
  error: "오류",
  none: "데이터 없음",
} as const;
const day = (s: string | null) => (s ? s.slice(0, 10) : "-");

/** Settings: every data source of the workspace with its analysis metadata. */
export function DataSourcesPanel({ projects }: { projects: Project[] }) {
  const ids = useId();
  const [reg, setReg] = useState<Registry>(() => loadRegistry());
  const [rows, setRows] = useState<SourceRow[]>(() =>
    registryRows(derivedFacts(projects), loadRegistry()),
  );
  const [editing, setEditing] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  useEffect(() => {
    const again = () => {
      const r = loadRegistry();
      setReg(r);
      setRows(registryRows(derivedFacts(projects), r));
    };
    window.addEventListener("pmzip:view", again);
    window.addEventListener("pmzip:synced", again);
    return () => {
      window.removeEventListener("pmzip:view", again);
      window.removeEventListener("pmzip:synced", again);
    };
  }, [projects]);
  const commit = (next: Registry, msg: string) => {
    saveRegistry(next);
    setReg(next);
    setRows(registryRows(derivedFacts(projects), next));
    setMessage(msg);
    setError("");
  };
  const projectName = (id: string | null) =>
    id
      ? (projects.find((p) => p.id === id)?.name ?? "삭제된 프로젝트")
      : "전체(공통)";

  return (
    <section className="panel coach-data" aria-labelledby={`${ids}-h`}>
      <h2 id={`${ids}-h`}>데이터 소스</h2>
      <div className="source-guide">
        <p>
          보고서·KPI 숫자가 <b>어디서 왔는지</b> 적어 두는 목록입니다. 평소에는
          할 일이 없습니다.
        </p>
        <ol>
          <li>
            시트(GA4·공시·점유율)와 Coach DB는 연결하면 자동으로 올라옵니다.
          </li>
          <li>
            카드에 <b>할 일</b>이 보일 때만 기간·추출일이 맞는지 보고
            &apos;확인함&apos;을 누르세요.
          </li>
          <li>
            시트가 아니라 파일(CSV·엑셀·JSON)로 받은 데이터가 있을 때만 맨 아래
            &apos;데이터 소스 직접 등록&apos; → 파일 가져오기를 씁니다.
          </li>
        </ol>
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
      {rows.length === 0 && (
        <p className="subtle">아직 연결되거나 등록된 데이터 소스가 없습니다.</p>
      )}
      <ul className="source-list" aria-label="데이터 소스 목록">
        {rows.map((r) => (
          <li key={r.key} className={`source-card src-${r.change}`}>
            <div className="source-head">
              <strong>{r.name}</strong>
              <span className="tag">{sourceTypeLabels[r.type]}</span>
              {r.change === "changed" && (
                <span className="tag tag-warn">데이터 바뀜</span>
              )}
              {r.change === "new" && (
                <span className="tag tag-inbox">새로 연결</span>
              )}
              <span className={`tag q-${r.quality}`}>
                {qualityText[r.quality]}
              </span>
            </div>
            <p className="source-summary">
              {projectName(r.projectId)} · {r.periodStart ?? "-"} ~{" "}
              {r.periodEnd ?? "-"} · 추출 {day(r.extractedAt)}
            </p>
            {r.change === "new" && (
              <p className="source-todo">
                <b>할 일</b> 새로 연결된 데이터입니다. 위 기간·추출일이 맞으면
                &apos;확인함&apos;을 누르세요.
              </p>
            )}
            {r.change === "changed" && (
              <p className="source-todo">
                <b>할 일</b> 데이터 내용이 바뀌었습니다. 이 데이터로 승인한
                KPI·비교·리포트가 있으면 다시 확인한 뒤 &apos;확인함&apos;을
                누르세요.
              </p>
            )}
            <details className="source-more">
              <summary>조건 자세히 보기</summary>
              <dl className="source-facts">
                <div>
                  <dt>프로젝트</dt>
                  <dd>{projectName(r.projectId)}</dd>
                </div>
                <div>
                  <dt>조회 기간</dt>
                  <dd>
                    {r.periodStart ?? "-"} ~ {r.periodEnd ?? "-"}
                  </dd>
                </div>
                <div>
                  <dt>추출 일시</dt>
                  <dd>{day(r.extractedAt)}</dd>
                </div>
                <div>
                  <dt>타임존</dt>
                  <dd>{r.timezone ?? "-"}</dd>
                </div>
                <div>
                  <dt>집계 단위</dt>
                  <dd>{r.grain || "-"}</dd>
                </div>
                <div>
                  <dt>원본 버전</dt>
                  <dd>{r.sourceVersion ?? "-"}</dd>
                </div>
                <div>
                  <dt>샘플링</dt>
                  <dd>{triLabels[r.sampled]}</dd>
                </div>
                <div>
                  <dt>테스트 계정 제외</dt>
                  <dd>{triLabels[r.testExcluded]}</dd>
                </div>
                <div>
                  <dt>필터 조건</dt>
                  <dd>{r.filters || "-"}</dd>
                </div>
                <div>
                  <dt>필드 매핑</dt>
                  <dd>{r.mapping || "-"}</dd>
                </div>
              </dl>
              <p className="subtle">
                {r.qualityNote}
                {r.note ? ` · 메모: ${r.note}` : ""}
              </p>
            </details>
            <div className="actions">
              {(r.change === "changed" || r.change === "new") && (
                <button
                  type="button"
                  onClick={() =>
                    commit(
                      acknowledge(reg, r.key, r.fingerprint),
                      `${r.name}: 현재 내용을 확인했습니다.`,
                    )
                  }
                >
                  확인함
                </button>
              )}
              <button
                type="button"
                aria-expanded={editing === r.key}
                onClick={() => setEditing(editing === r.key ? null : r.key)}
              >
                조건 수정
              </button>
              {!r.derived && (
                <button
                  type="button"
                  onClick={() => {
                    if (!window.confirm(`"${r.name}" 등록을 지울까요?`)) return;
                    const rest = { ...reg.overrides };
                    delete rest[r.key];
                    commit(
                      {
                        ...reg,
                        manual: reg.manual.filter((m) => m.key !== r.key),
                        overrides: rest,
                      },
                      "등록을 지웠습니다.",
                    );
                  }}
                >
                  등록 지우기
                </button>
              )}
            </div>
            {!r.derived && (
              <FileImport
                sourceKey={r.key}
                label={r.name}
                projectId={r.projectId}
              />
            )}
            {editing === r.key && (
              <OverrideForm
                row={r}
                onSave={(o) => {
                  commit(
                    {
                      ...reg,
                      overrides: {
                        ...reg.overrides,
                        [r.key]: { ...(reg.overrides[r.key] ?? {}), ...o },
                      },
                    },
                    `${r.name}: 조건을 저장했습니다.`,
                  );
                  setEditing(null);
                }}
              />
            )}
          </li>
        ))}
      </ul>
      <div className="actions">
        <button
          type="button"
          aria-expanded={adding}
          onClick={() => setAdding(!adding)}
        >
          데이터 소스 직접 등록
        </button>
      </div>
      {adding && (
        <ManualForm
          projects={projects.filter((p) => !p.archivedAt)}
          onSave={(m) => {
            const parsed = manualSourceSchema.safeParse(m);
            if (!parsed.success) {
              setError(parsed.error.issues[0].message);
              return;
            }
            const dup = duplicateOf(reg, parsed.data);
            if (dup) {
              setError(
                `같은 데이터 소스가 이미 있습니다: ${dup.name} (${dup.periodStart ?? "-"} ~ ${dup.periodEnd ?? "-"})`,
              );
              return;
            }
            commit(
              { ...reg, manual: [...reg.manual, parsed.data] },
              `${parsed.data.name}을(를) 등록했습니다.`,
            );
            setAdding(false);
          }}
        />
      )}
    </section>
  );
}

function OverrideForm({
  row,
  onSave,
}: {
  row: SourceRow;
  onSave: (o: {
    filters: string;
    sampled: Tri;
    testExcluded: Tri;
    note: string;
  }) => void;
}) {
  const ids = useId();
  const [filters, setFilters] = useState(row.filters);
  const [sampled, setSampled] = useState<Tri>(row.sampled);
  const [testExcluded, setTestExcluded] = useState<Tri>(row.testExcluded);
  const [note, setNote] = useState(row.note);
  return (
    <div className="seg-form source-edit">
      <div className="field seg-source">
        <label htmlFor={`${ids}-f`}>필터 조건</label>
        <input
          id={`${ids}-f`}
          value={filters}
          maxLength={300}
          onChange={(e) => setFilters(e.target.value)}
        />
      </div>
      <div className="field">
        <label htmlFor={`${ids}-s`}>샘플링</label>
        <select
          id={`${ids}-s`}
          value={sampled}
          onChange={(e) => setSampled(e.target.value as Tri)}
        >
          {triState.map((t) => (
            <option key={t} value={t}>
              {triLabels[t]}
            </option>
          ))}
        </select>
      </div>
      <div className="field">
        <label htmlFor={`${ids}-t`}>테스트 계정 제외</label>
        <select
          id={`${ids}-t`}
          value={testExcluded}
          onChange={(e) => setTestExcluded(e.target.value as Tri)}
        >
          {triState.map((t) => (
            <option key={t} value={t}>
              {triLabels[t]}
            </option>
          ))}
        </select>
      </div>
      <div className="field seg-source">
        <label htmlFor={`${ids}-n`}>메모</label>
        <input
          id={`${ids}-n`}
          value={note}
          maxLength={500}
          onChange={(e) => setNote(e.target.value)}
        />
      </div>
      <div className="actions">
        <button
          type="button"
          className="primary"
          onClick={() => onSave({ filters, sampled, testExcluded, note })}
        >
          조건 저장
        </button>
      </div>
    </div>
  );
}

function ManualForm({
  projects,
  onSave,
}: {
  projects: Project[];
  onSave: (m: unknown) => void;
}) {
  const ids = useId();
  const [v, setV] = useState({
    projectId: projects[0]?.id ?? "",
    name: "",
    type: "csv",
    extractedAt: "",
    periodStart: "",
    periodEnd: "",
    timezone: projects[0]?.timezone ?? "Asia/Seoul",
    grain: "",
    sourceVersion: "",
    mapping: "",
  });
  const f = (k: keyof typeof v) => (e: { target: { value: string } }) =>
    setV({ ...v, [k]: e.target.value });
  return (
    <div className="seg-form source-edit">
      <div className="field">
        <label htmlFor={`${ids}-p`}>프로젝트</label>
        <select id={`${ids}-p`} value={v.projectId} onChange={f("projectId")}>
          <option value="">전체(공통)</option>
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </div>
      <div className="field">
        <label htmlFor={`${ids}-n`}>데이터 소스명</label>
        <input
          id={`${ids}-n`}
          value={v.name}
          maxLength={100}
          onChange={f("name")}
        />
      </div>
      <div className="field">
        <label htmlFor={`${ids}-ty`}>데이터 유형</label>
        <select id={`${ids}-ty`} value={v.type} onChange={f("type")}>
          {sourceTypes
            .filter(
              (t) => t !== "ga4_sheet" && t !== "dart" && t !== "statcounter",
            )
            .map((t) => (
              <option key={t} value={t}>
                {sourceTypeLabels[t]}
              </option>
            ))}
        </select>
      </div>
      <div className="field">
        <label htmlFor={`${ids}-e`}>추출 일자</label>
        <input
          id={`${ids}-e`}
          type="date"
          value={v.extractedAt}
          onChange={f("extractedAt")}
        />
      </div>
      <div className="field">
        <label htmlFor={`${ids}-a`}>조회 시작</label>
        <input
          id={`${ids}-a`}
          type="date"
          value={v.periodStart}
          onChange={f("periodStart")}
        />
      </div>
      <div className="field">
        <label htmlFor={`${ids}-b`}>조회 끝</label>
        <input
          id={`${ids}-b`}
          type="date"
          value={v.periodEnd}
          onChange={f("periodEnd")}
        />
      </div>
      <div className="field">
        <label htmlFor={`${ids}-z`}>타임존</label>
        <input
          id={`${ids}-z`}
          value={v.timezone}
          maxLength={64}
          onChange={f("timezone")}
        />
      </div>
      <div className="field">
        <label htmlFor={`${ids}-g`}>집계 단위</label>
        <input
          id={`${ids}-g`}
          value={v.grain}
          maxLength={40}
          placeholder="예: 일·국가"
          onChange={f("grain")}
        />
      </div>
      <div className="field">
        <label htmlFor={`${ids}-v`}>원본 버전</label>
        <input
          id={`${ids}-v`}
          value={v.sourceVersion}
          maxLength={80}
          onChange={f("sourceVersion")}
        />
      </div>
      <div className="field seg-source">
        <label htmlFor={`${ids}-m`}>필드 매핑 메모</label>
        <input
          id={`${ids}-m`}
          value={v.mapping}
          maxLength={300}
          onChange={f("mapping")}
        />
      </div>
      <div className="actions">
        <button
          type="button"
          className="primary"
          onClick={() =>
            onSave({
              key: `manual:${crypto.randomUUID()}`,
              projectId: v.projectId || null,
              name: v.name,
              type: v.type,
              extractedAt: v.extractedAt || null,
              periodStart: v.periodStart || null,
              periodEnd: v.periodEnd || null,
              timezone: v.timezone,
              grain: v.grain,
              sourceVersion: v.sourceVersion,
              mapping: v.mapping,
            })
          }
        >
          등록
        </button>
      </div>
    </div>
  );
}
