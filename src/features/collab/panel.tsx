"use client";

import { useEffect, useId, useMemo, useState } from "react";
import { session } from "../records/browser-store";
import type { RecordsState } from "../records/model";
import {
  classify,
  collabLabels,
  collabTypes,
  COLLAB_VERSION,
  type CollabType,
} from "../../lib/collab/classify";
import { buildThreads } from "../../lib/collab/threads";
import {
  loadCollab,
  saveCollab,
  type CollabStore,
} from "../../lib/collab/store";

const read = () => {
  try {
    return loadCollab(window.localStorage, session);
  } catch {
    return null;
  }
};
type Filter = "pending" | "confirmed" | "all";

/** 수집함: customer collaboration types per source, grouped into work items. */
export function CollabPanel({ state }: { state: RecordsState }) {
  const ids = useId();
  const [store, setStore] = useState<CollabStore | null>(read);
  const [filter, setFilter] = useState<Filter>("pending");
  const [open, setOpen] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  useEffect(() => {
    const again = () => setStore(read());
    window.addEventListener("pmzip:synced", again);
    return () => window.removeEventListener("pmzip:synced", again);
  }, []);
  const sources = state.sources.filter((s) => s.status !== "archived");
  const threads = useMemo(
    () =>
      buildThreads(
        sources.map((s) => ({
          id: s.id,
          title: s.title,
          reference: s.reference,
          collectedAt: s.collectedAt,
        })),
        store?.threadOf ?? {},
      ),
    [sources, store],
  );
  const drafts = useMemo(
    () => new Map(sources.map((s) => [s.id, classify(s.title, s.rawText)])),
    [sources],
  );
  if (!store)
    return <p className="error-box">협업 분류 기록을 읽지 못했습니다.</p>;
  const reviewed = (id: string) => store.reviews[id];
  const pending = sources.filter(
    (s) => !reviewed(s.id) && (drafts.get(s.id)?.length ?? 0) > 0,
  ).length;
  const commit = (next: CollabStore, msg: string) => {
    saveCollab(window.localStorage, session, next);
    setStore(next);
    setMessage(msg);
  };
  const visible = threads.filter((t) =>
    t.sourceIds.some((id) => {
      const r = reviewed(id);
      return (
        filter === "all" ||
        (filter === "pending"
          ? !r && (drafts.get(id)?.length ?? 0) > 0
          : r?.status === "confirmed")
      );
    }),
  );
  const linksOf = (sourceId: string) =>
    state.links
      .filter((l) => l.sourceId === sourceId)
      .map((l) => state.initiatives.find((w) => w.id === l.initiativeId))
      .filter((w) => !!w);

  return (
    <section className="panel list-panel collab" aria-labelledby={`${ids}-h`}>
      <div className="section-heading">
        <h2 id={`${ids}-h`}>고객사 협업 분류</h2>
      </div>
      <p className="scope-note">
        원문 {sources.length}건 · 업무 {threads.length}건 · 검토 대기 {pending}
        건. 규칙({COLLAB_VERSION})이 찾은 유형은 초안이며, 확정해야 협업 지표에
        쓰입니다. 같은 요청의 반복 메일·대화는 한 업무 건으로 묶습니다. 담당자는
        이름 대신 역할로 적습니다.
      </p>
      <div className="status-chips" role="group" aria-label="검토 상태">
        {(
          [
            ["pending", "검토 대기"],
            ["confirmed", "확정"],
            ["all", "전체"],
          ] as [Filter, string][]
        ).map(([f, l]) => (
          <button
            key={f}
            type="button"
            aria-pressed={filter === f}
            onClick={() => setFilter(f)}
          >
            {l}
          </button>
        ))}
      </div>
      {message && (
        <p role="status" className="notice">
          {message}
        </p>
      )}
      {visible.length === 0 && (
        <p className="empty-state">이 조건의 업무 건이 없습니다.</p>
      )}
      {visible.map((t) => (
        <article
          key={t.key + t.sourceIds[0]}
          className="record-row"
          aria-label={`${t.title} 업무 건`}
        >
          <div className="tag-row">
            <span className="tag">원문 {t.sourceIds.length}건 → 업무 1건</span>
            <span className="tag-time">
              {t.first.slice(0, 10)}
              {t.last.slice(0, 10) !== t.first.slice(0, 10)
                ? ` ~ ${t.last.slice(0, 10)}`
                : ""}
            </span>
          </div>
          <h3>{t.title}</h3>
          {t.sourceIds.map((sid) => {
            const s = sources.find((x) => x.id === sid)!;
            const d = drafts.get(sid) ?? [];
            const r = reviewed(sid);
            const linked = linksOf(sid);
            return (
              <div key={sid} className="collab-source">
                <div className="tag-row">
                  <strong className="collab-title">{s.title}</strong>
                  <span className="tag-time">{s.collectedAt.slice(0, 10)}</span>
                  {r ? (
                    <span
                      className={`tag ${r.status === "confirmed" ? "tag-linked" : "tag-archived"}`}
                    >
                      {r.status === "confirmed" ? "확정" : "해당 없음"}
                    </span>
                  ) : (
                    <span className="tag tag-inbox">초안</span>
                  )}
                </div>
                <ul className="collab-types" aria-label={`${s.title} 유형`}>
                  {(r?.status === "confirmed"
                    ? r.types.map((type) => ({ type, evidence: "" }))
                    : d
                  ).map((x) => (
                    <li key={x.type}>
                      <span className="tag tag-w-draft">
                        {collabLabels[x.type]}
                      </span>
                      {x.evidence && (
                        <q className="collab-evidence">{x.evidence}</q>
                      )}
                    </li>
                  ))}
                  {!r && !d.length && (
                    <li className="subtle">규칙에 맞는 유형 없음</li>
                  )}
                </ul>
                {(linked.length > 0 || r?.counterpartRole) && (
                  <p className="subtle">
                    {linked.length > 0 &&
                      `요구사항: ${linked.map((w) => w!.title).join(", ")}`}
                    {r?.counterpartRole
                      ? ` · 담당 역할: ${r.counterpartRole}`
                      : ""}
                  </p>
                )}
                <div className="actions">
                  <button
                    type="button"
                    aria-expanded={open === sid}
                    onClick={() => setOpen(open === sid ? null : sid)}
                  >
                    {r ? "다시 검토" : "검토"}
                  </button>
                </div>
                {open === sid && (
                  <ReviewForm
                    sourceTitle={s.title}
                    initial={r?.types ?? d.map((x) => x.type)}
                    role={r?.counterpartRole ?? ""}
                    note={r?.note ?? ""}
                    threads={threads
                      .filter((x) => x.key !== t.key)
                      .map((x) => ({ key: x.key, title: x.title }))}
                    onDecide={(status, types, counterpartRole, note) => {
                      commit(
                        {
                          ...store,
                          reviews: {
                            ...store.reviews,
                            [sid]: {
                              status,
                              types,
                              counterpartRole,
                              note,
                              decidedAt: new Date().toISOString(),
                              rulesVersion: COLLAB_VERSION,
                            },
                          },
                        },
                        status === "confirmed"
                          ? `${s.title}: 유형을 확정했습니다.`
                          : `${s.title}: 협업 분류 대상 아님으로 표시했습니다.`,
                      );
                      setOpen(null);
                    }}
                    onMove={(key) => {
                      commit(
                        {
                          ...store,
                          threadOf: { ...store.threadOf, [sid]: key },
                        },
                        `${s.title}: 다른 업무 건으로 옮겼습니다.`,
                      );
                      setOpen(null);
                    }}
                  />
                )}
              </div>
            );
          })}
        </article>
      ))}
    </section>
  );
}

function ReviewForm({
  sourceTitle,
  initial,
  role,
  note,
  threads,
  onDecide,
  onMove,
}: {
  sourceTitle: string;
  initial: CollabType[];
  role: string;
  note: string;
  threads: { key: string; title: string }[];
  onDecide: (
    status: "confirmed" | "rejected",
    types: CollabType[],
    role: string,
    note: string,
  ) => void;
  onMove: (key: string) => void;
}) {
  const ids = useId();
  const [types, setTypes] = useState<CollabType[]>(initial);
  const [r, setR] = useState(role);
  const [n, setN] = useState(note);
  const [move, setMove] = useState("");
  return (
    <div className="collab-review">
      <fieldset>
        <legend>{sourceTitle} 유형 (여러 개 선택)</legend>
        <div className="collab-checks">
          {collabTypes.map((t) => (
            <label key={t} className="check">
              <input
                type="checkbox"
                checked={types.includes(t)}
                onChange={(e) =>
                  setTypes(
                    e.target.checked
                      ? [...types, t]
                      : types.filter((x) => x !== t),
                  )
                }
              />
              {collabLabels[t]}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="seg-form">
        <div className="field">
          <label htmlFor={`${ids}-r`}>상대 담당 역할 (이름 말고)</label>
          <input
            id={`${ids}-r`}
            value={r}
            maxLength={60}
            placeholder="예: 고객사 교육 PM"
            onChange={(e) => setR(e.target.value)}
          />
        </div>
        <div className="field seg-source">
          <label htmlFor={`${ids}-n`}>메모</label>
          <input
            id={`${ids}-n`}
            value={n}
            maxLength={500}
            onChange={(e) => setN(e.target.value)}
          />
        </div>
      </div>
      <div className="actions">
        <button
          type="button"
          className="primary"
          disabled={!types.length}
          onClick={() => onDecide("confirmed", types, r, n)}
        >
          확정
        </button>
        <button type="button" onClick={() => onDecide("rejected", [], r, n)}>
          해당 없음
        </button>
      </div>
      {threads.length > 0 && (
        <div className="seg-form">
          <div className="field seg-source">
            <label htmlFor={`${ids}-m`}>다른 업무 건으로 옮기기</label>
            <select
              id={`${ids}-m`}
              value={move}
              onChange={(e) => setMove(e.target.value)}
            >
              <option value="">선택</option>
              {threads.map((x) => (
                <option key={x.key} value={x.key}>
                  {x.title}
                </option>
              ))}
            </select>
          </div>
          <div className="actions">
            <button type="button" disabled={!move} onClick={() => onMove(move)}>
              옮기기
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
