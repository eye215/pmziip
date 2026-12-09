"use client";

import { useEffect, useId, useState } from "react";
import { session } from "../records/browser-store";
import type { RecordsState } from "../records/model";
import { loadRuns } from "../analytics/kpi-runs";
import {
  efficiency,
  effortEntrySchema,
  effortRoles,
  EFFORT_VERSION,
  findDuplicate,
  loadEffort,
  monthsBetween,
  roleLabels,
  saveEffort,
  summarize,
  type EffortEntry,
  type EffortRole,
  type EffortStore,
} from "../../lib/effort/model";

const read = (): EffortStore | null => {
  try {
    return loadEffort(window.localStorage, session);
  } catch {
    return null;
  }
};
const monthIn = (iso: string, timeZone: string) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
  })
    .format(new Date(iso))
    .slice(0, 7);
const fmt = (v: number | null, digits = 1) =>
  v === null
    ? "N/A"
    : v.toLocaleString("ko-KR", { maximumFractionDigits: digits });

type Draft = {
  month: string;
  role: EffortRole;
  mm: string;
  kind: "estimate" | "confirmed";
  initiativeId: string;
  note: string;
};

/** 성과: man-months per project and observed results per confirmed M/M. */
export function EffortPanel({ state }: { state: RecordsState }) {
  const ids = useId();
  const projects = state.workspace.projects.filter((p) => !p.archivedAt);
  const [store, setStore] = useState<EffortStore | null>(read);
  const [projectId, setProjectId] = useState(projects[0]?.id ?? "");
  const project = projects.find((p) => p.id === projectId);
  const zone = project?.timezone || "Asia/Seoul";
  const now = monthIn(new Date().toISOString(), zone);
  const [from, setFrom] = useState(`${now.slice(0, 4)}-01`);
  const [to, setTo] = useState(now);
  const blank = (): Draft => ({
    month: now,
    role: "planning",
    mm: "",
    kind: "confirmed",
    initiativeId: "",
    note: "",
  });
  const [draft, setDraft] = useState<Draft>(blank);
  const [editing, setEditing] = useState<string | null>(null);
  const [runId, setRunId] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  useEffect(() => {
    const again = () => setStore(read());
    window.addEventListener("pmzip:synced", again);
    return () => window.removeEventListener("pmzip:synced", again);
  }, []);

  if (!store)
    return (
      <section id="perf-effort" className="panel">
        <h2>M/M 투입·효율</h2>
        <p className="error-box">M/M 기록을 읽지 못했습니다.</p>
      </section>
    );
  if (!project)
    return (
      <section id="perf-effort" className="panel">
        <h2>M/M 투입·효율</h2>
        <p className="subtle">먼저 프로젝트를 추가해 주세요.</p>
      </section>
    );

  const range = from <= to ? [from, to] : [to, from];
  const s = summarize(store.entries, projectId, range[0], range[1]);
  const months = monthsBetween(range[0], range[1]);
  const inits = state.initiatives.filter(
    (w) => w.projectId === projectId && !w.mergedInto,
  );
  const releasedIn = inits.filter(
    (w) =>
      w.status === "released" &&
      w.releasedAt &&
      months.includes(monthIn(w.releasedAt, zone)),
  ).length;
  const runs = typeof window === "undefined" ? [] : loadRuns();
  const run = runs.find((r) => r.id === runId);
  const runOutside =
    run &&
    (run.result.params.from.slice(0, 7) < range[0] ||
      run.result.params.to.slice(0, 7) > range[1]);
  const rows = efficiency(
    [
      {
        label: "배포한 과제",
        value: releasedIn,
        note: "기간 안 배포 일시가 있는 과제 수",
      },
      ...(run
        ? [
            {
              label: "활성 사용자",
              value: run.result.current.activeUsers,
              note: `${run.name} · ${run.result.params.from} ~ ${run.result.params.to}`,
            },
            {
              label: "이용 세션",
              value: run.result.current.sessions,
              note: run.name,
            },
            {
              label: "완료 세션",
              value: run.result.quality.completed,
              note: run.name,
            },
          ]
        : []),
    ],
    s,
  );
  const list = store.entries
    .filter((e) => e.projectId === projectId && months.includes(e.month))
    .sort((a, b) =>
      a.month === b.month
        ? effortRoles.indexOf(a.role) - effortRoles.indexOf(b.role)
        : a.month < b.month
          ? 1
          : -1,
    );

  function save() {
    setError("");
    setMessage("");
    const prev = store!.entries.find((e) => e.id === editing);
    const stamp = new Date().toISOString();
    const mm = Number(draft.mm.replace(",", "."));
    const r = effortEntrySchema.safeParse({
      id: prev?.id ?? crypto.randomUUID(),
      projectId,
      month: draft.month,
      role: draft.role,
      mm: draft.mm.trim() === "" || Number.isNaN(mm) ? undefined : mm,
      kind: draft.kind,
      initiativeId: draft.initiativeId || null,
      note: draft.note,
      createdAt: prev?.createdAt ?? stamp,
      updatedAt: stamp,
    });
    if (!r.success) {
      setError(r.error.issues[0].message);
      return;
    }
    const dup = findDuplicate(store!.entries, r.data);
    if (dup) {
      setError(
        `${dup.month} ${roleLabels[dup.role]} ${dup.kind === "confirmed" ? "확정" : "예상"} M/M이 이미 있습니다(${dup.mm}). 그 기록을 고쳐 주세요.`,
      );
      return;
    }
    const entries = prev
      ? store!.entries.map((e) => (e.id === prev.id ? r.data : e))
      : [...store!.entries, r.data];
    const next = { ...store!, entries };
    saveEffort(window.localStorage, session, next);
    setStore(next);
    setEditing(null);
    setDraft({ ...blank(), month: draft.month, kind: draft.kind });
    setMessage(prev ? "M/M을 고쳤습니다." : "M/M을 추가했습니다.");
  }
  const titleOf = (id: string | null) =>
    id
      ? (state.initiatives.find((w) => w.id === id)?.title ?? "지워진 과제")
      : "";

  return (
    <section
      id="perf-effort"
      className="panel effort"
      aria-labelledby={`${ids}-h`}
    >
      <h2 id={`${ids}-h`}>M/M 투입·효율</h2>
      <p className="subtle">
        프로젝트에 들인 M/M(사람·월)을 역할별로 적고, 같은 기간의 결과를 확정
        M/M으로 나눠 봅니다. 예상치는 따로 참고로만 보여 주고, 확정 M/M이 없는
        달은 0으로 치지 않습니다. 금액·매출로 바꾸지 않으며 결과는 팀
        성과입니다. 산식 {EFFORT_VERSION}.
      </p>
      <div className="seg-form">
        <div className="field">
          <label htmlFor={`${ids}-p`}>프로젝트</label>
          <select
            id={`${ids}-p`}
            value={projectId}
            onChange={(e) => {
              setProjectId(e.target.value);
              setEditing(null);
              setDraft(blank());
            }}
          >
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor={`${ids}-f`}>시작 월</label>
          <input
            id={`${ids}-f`}
            type="month"
            value={from}
            onChange={(e) => e.target.value && setFrom(e.target.value)}
          />
        </div>
        <div className="field">
          <label htmlFor={`${ids}-t`}>끝 월</label>
          <input
            id={`${ids}-t`}
            type="month"
            value={to}
            onChange={(e) => e.target.value && setTo(e.target.value)}
          />
        </div>
      </div>

      <dl className="effort-total" aria-label="M/M 합계">
        <div>
          <dt>확정 M/M</dt>
          <dd>{fmt(s.confirmed, 2)}</dd>
        </div>
        <div>
          <dt>예상 M/M (참고)</dt>
          <dd>{fmt(s.estimate, 2)}</dd>
        </div>
      </dl>
      {s.missingMonths.length > 0 && (
        <p className="subtle warn-line">
          확정 M/M이 없는 달 {s.missingMonths.length}개(
          {s.missingMonths.slice(0, 6).join(", ")}
          {s.missingMonths.length > 6 ? " …" : ""}) — 0으로 계산하지 않았습니다.
        </p>
      )}
      {s.byRole.length > 0 && (
        <table className="effort-table" aria-label="역할별 M/M">
          <thead>
            <tr>
              <th scope="col">역할</th>
              <th scope="col">확정</th>
              <th scope="col">예상</th>
            </tr>
          </thead>
          <tbody>
            {s.byRole.map((r) => (
              <tr key={r.role}>
                <th scope="row">{roleLabels[r.role]}</th>
                <td>{fmt(r.confirmed, 2)}</td>
                <td>{fmt(r.estimate, 2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <h3>M/M당 결과</h3>
      <div className="field">
        <label htmlFor={`${ids}-run`}>함께 볼 승인된 KPI 결과 (선택)</label>
        <select
          id={`${ids}-run`}
          value={runId}
          onChange={(e) => setRunId(e.target.value)}
        >
          <option value="">없음</option>
          {runs.map((r) => (
            <option key={r.id} value={r.id}>
              {r.name} ({r.result.params.from} ~ {r.result.params.to})
            </option>
          ))}
        </select>
      </div>
      {runOutside && (
        <p className="subtle warn-line">
          KPI 결과 기간이 M/M 기간 밖까지 걸칩니다. 기간을 맞춰야 바르게 비교할
          수 있습니다.
        </p>
      )}
      <table className="effort-table" aria-label="M/M당 결과">
        <thead>
          <tr>
            <th scope="col">지표</th>
            <th scope="col">값</th>
            <th scope="col">확정 M/M당</th>
            <th scope="col">예상 M/M당(참고)</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.label}>
              <th scope="row">
                {r.label}
                <span className="subtle"> · {r.note}</span>
              </th>
              <td>{fmt(r.value, 0)}</td>
              <td>{fmt(r.perConfirmed)}</td>
              <td>{fmt(r.perEstimate)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="subtle">
        관찰된 결과를 투입량으로 나눈 값이며 원인을 단정하지 않습니다. M/M이
        0이거나 값이 없으면 N/A입니다.
      </p>

      <h3>{editing ? "M/M 고치기" : "M/M 추가"}</h3>
      {message && (
        <p role="status" className="notice">
          {message}
        </p>
      )}
      <div className="seg-form">
        <div className="field">
          <label htmlFor={`${ids}-m`}>월</label>
          <input
            id={`${ids}-m`}
            type="month"
            value={draft.month}
            onChange={(e) => setDraft({ ...draft, month: e.target.value })}
          />
        </div>
        <div className="field">
          <label htmlFor={`${ids}-r`}>역할</label>
          <select
            id={`${ids}-r`}
            value={draft.role}
            onChange={(e) =>
              setDraft({ ...draft, role: e.target.value as EffortRole })
            }
          >
            {effortRoles.map((r) => (
              <option key={r} value={r}>
                {roleLabels[r]}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor={`${ids}-mm`}>M/M</label>
          <input
            id={`${ids}-mm`}
            inputMode="decimal"
            placeholder="예: 0.5"
            value={draft.mm}
            onChange={(e) => setDraft({ ...draft, mm: e.target.value })}
          />
        </div>
        <div className="field">
          <label htmlFor={`${ids}-k`}>구분</label>
          <select
            id={`${ids}-k`}
            value={draft.kind}
            onChange={(e) =>
              setDraft({
                ...draft,
                kind: e.target.value as Draft["kind"],
              })
            }
          >
            <option value="confirmed">확정</option>
            <option value="estimate">예상</option>
          </select>
        </div>
        <div className="field">
          <label htmlFor={`${ids}-w`}>과제 (선택)</label>
          <select
            id={`${ids}-w`}
            value={draft.initiativeId}
            onChange={(e) =>
              setDraft({ ...draft, initiativeId: e.target.value })
            }
          >
            <option value="">프로젝트 전체</option>
            {inits.map((w) => (
              <option key={w.id} value={w.id}>
                {w.title}
              </option>
            ))}
          </select>
        </div>
        <div className="field seg-source">
          <label htmlFor={`${ids}-n`}>메모 (선택)</label>
          <input
            id={`${ids}-n`}
            value={draft.note}
            maxLength={300}
            onChange={(e) => setDraft({ ...draft, note: e.target.value })}
          />
        </div>
      </div>
      <div className="actions">
        <button type="button" className="primary" onClick={save}>
          {editing ? "고친 내용 저장" : "M/M 추가"}
        </button>
        {editing && (
          <button
            type="button"
            onClick={() => {
              setEditing(null);
              setDraft(blank());
            }}
          >
            취소
          </button>
        )}
      </div>
      {error && (
        <p role="alert" className="error-box">
          {error}
        </p>
      )}

      {list.length > 0 && (
        <table className="effort-table" aria-label="M/M 기록">
          <thead>
            <tr>
              <th scope="col">월</th>
              <th scope="col">역할</th>
              <th scope="col">M/M</th>
              <th scope="col">과제·메모</th>
              <th scope="col">
                <span className="sr-only">동작</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {list.map((e: EffortEntry) => (
              <tr key={e.id}>
                <td>{e.month}</td>
                <td>
                  {roleLabels[e.role]}
                  {e.kind === "estimate" ? " (예상)" : ""}
                </td>
                <td>{fmt(e.mm, 2)}</td>
                <td>
                  {[titleOf(e.initiativeId), e.note]
                    .filter(Boolean)
                    .join(" · ")}
                </td>
                <td className="effort-actions">
                  <button
                    type="button"
                    aria-label={`${e.month} ${roleLabels[e.role]} 고치기`}
                    onClick={() => {
                      setEditing(e.id);
                      setError("");
                      setDraft({
                        month: e.month,
                        role: e.role,
                        mm: String(e.mm),
                        kind: e.kind,
                        initiativeId: e.initiativeId ?? "",
                        note: e.note,
                      });
                    }}
                  >
                    고치기
                  </button>
                  <button
                    type="button"
                    aria-label={`${e.month} ${roleLabels[e.role]} 지우기`}
                    onClick={() => {
                      if (!window.confirm("이 M/M 기록을 지울까요?")) return;
                      const next = {
                        ...store,
                        entries: store.entries.filter((x) => x.id !== e.id),
                      };
                      saveEffort(window.localStorage, session, next);
                      setStore(next);
                    }}
                  >
                    지우기
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
