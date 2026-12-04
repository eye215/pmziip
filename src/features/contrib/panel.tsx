"use client";

import { useEffect, useId, useState } from "react";
import { session } from "../records/browser-store";
import type { RecordsState } from "../records/model";
import {
  contribLabels,
  contribTypes,
  contributionSchema,
  contribWarnings,
  loadContrib,
  saveContrib,
  type ContribStore,
  type ContribType,
  type Contribution,
} from "../../lib/contrib/model";
import { loadCollab } from "../../lib/collab/store";
import { loadRuns } from "../analytics/kpi-runs";
import { comparisonsKey } from "../analytics/compare-panel";

const read = (): ContribStore | null => {
  try {
    return loadContrib(window.localStorage, session);
  } catch {
    return null;
  }
};
type Draft = Omit<Contribution, "id" | "createdAt" | "updatedAt">;
const today = () => new Date().toISOString().slice(0, 10);
const blank = (): Draft => ({
  person: "나",
  periodStart: today().slice(0, 8) + "01",
  periodEnd: today(),
  types: [],
  role: "",
  projectId: null,
  initiativeIds: [],
  artifacts: "",
  kpiRunIds: [],
  comparisonIds: [],
  feedbackSourceIds: [],
  evidence: "",
  coContributors: "",
});

/** 성과: what I did, linked to evidence; team results stay team results. */
export function ContributionsPanel({ state }: { state: RecordsState }) {
  const ids = useId();
  const [store, setStore] = useState<ContribStore | null>(read);
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft>(blank);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  useEffect(() => {
    const again = () => setStore(read());
    window.addEventListener("pmzip:synced", again);
    return () => window.removeEventListener("pmzip:synced", again);
  }, []);
  if (!store) return <p className="error-box">기여 기록을 읽지 못했습니다.</p>;
  const runs = typeof window === "undefined" ? [] : loadRuns();
  const comparisons: { id: string; title: string }[] = (() => {
    try {
      return JSON.parse(window.localStorage.getItem(comparisonsKey()) || "[]");
    } catch {
      return [];
    }
  })();
  const positive = (() => {
    try {
      const c = loadCollab(window.localStorage, session);
      return state.sources.filter(
        (s) =>
          c.reviews[s.id]?.status === "confirmed" &&
          c.reviews[s.id].types.includes("positive_feedback"),
      );
    } catch {
      return [];
    }
  })();
  const inits = state.initiatives.filter(
    (w) =>
      !w.mergedInto && (!draft.projectId || w.projectId === draft.projectId),
  );
  const toggle = (
    k: "initiativeIds" | "kpiRunIds" | "comparisonIds" | "feedbackSourceIds",
    v: string,
  ) =>
    setDraft({
      ...draft,
      [k]: draft[k].includes(v)
        ? draft[k].filter((x) => x !== v)
        : [...draft[k], v],
    });

  function save() {
    setError("");
    const now = new Date().toISOString();
    const prev = store!.items.find((c) => c.id === editing);
    const r = contributionSchema.safeParse({
      ...draft,
      id: prev?.id ?? crypto.randomUUID(),
      createdAt: prev?.createdAt ?? now,
      updatedAt: now,
    });
    if (!r.success) {
      setError(r.error.issues[0].message);
      return;
    }
    const items = prev
      ? store!.items.map((c) => (c.id === prev.id ? r.data : c))
      : [...store!.items, r.data];
    const next = { ...store!, items };
    saveContrib(window.localStorage, session, next);
    setStore(next);
    setEditing(null);
    setDraft(blank());
    setMessage(prev ? "기여 기록을 고쳤습니다." : "기여 기록을 추가했습니다.");
  }
  const titleOf = (id: string) =>
    state.initiatives.find((w) => w.id === id)?.title ?? "삭제된 과제";

  return (
    <section id="perf-contrib" className="panel" aria-labelledby={`${ids}-h`}>
      <h2 id={`${ids}-h`}>개인 기여 기록</h2>
      <p className="subtle">
        프로젝트 성과와 내 기여를 나눠 기록합니다. 연결한 KPI·비교·피드백은 팀
        성과의 근거이며 개인 단독 성과로 바꾸지 않습니다. 공동 기여자와 증빙을
        함께 남기세요.
      </p>
      {message && (
        <p role="status" className="notice">
          {message}
        </p>
      )}
      <ul className="source-list" aria-label="기여 기록 목록">
        {[...store.items]
          .sort((a, b) => (a.periodEnd < b.periodEnd ? 1 : -1))
          .map((c) => (
            <li key={c.id} className="source-card">
              <div className="source-head">
                <strong>{c.role}</strong>
                {c.types.map((t) => (
                  <span key={t} className="tag tag-w-draft">
                    {contribLabels[t]}
                  </span>
                ))}
              </div>
              <p className="subtle">
                {c.person} · {c.periodStart} ~ {c.periodEnd}
                {c.initiativeIds.length
                  ? ` · 과제: ${c.initiativeIds.map(titleOf).join(", ")}`
                  : ""}
                {c.coContributors ? ` · 함께: ${c.coContributors}` : ""}
                {c.kpiRunIds.length ? ` · KPI ${c.kpiRunIds.length}` : ""}
                {c.comparisonIds.length
                  ? ` · 전후 비교 ${c.comparisonIds.length}`
                  : ""}
                {c.feedbackSourceIds.length
                  ? ` · 고객 피드백 ${c.feedbackSourceIds.length}`
                  : ""}
              </p>
              {contribWarnings(c).map((w) => (
                <p key={w} className="subtle warn-line">
                  {w}
                </p>
              ))}
              <div className="actions">
                <button
                  type="button"
                  onClick={() => {
                    setEditing(c.id);
                    const { id: _i, createdAt: _c, updatedAt: _u, ...rest } = c;
                    void _i;
                    void _c;
                    void _u;
                    setDraft(rest);
                  }}
                >
                  고치기
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (!window.confirm("이 기여 기록을 지울까요?")) return;
                    const next = {
                      ...store,
                      items: store.items.filter((x) => x.id !== c.id),
                    };
                    saveContrib(window.localStorage, session, next);
                    setStore(next);
                  }}
                >
                  지우기
                </button>
              </div>
            </li>
          ))}
      </ul>
      <details open={editing !== null || store.items.length === 0}>
        <summary>{editing ? "기여 기록 고치기" : "기여 기록 추가"}</summary>
        <div className="seg-form">
          <div className="field">
            <label htmlFor={`${ids}-who`}>담당자</label>
            <input
              id={`${ids}-who`}
              value={draft.person}
              maxLength={60}
              onChange={(e) => setDraft({ ...draft, person: e.target.value })}
            />
          </div>
          <div className="field">
            <label htmlFor={`${ids}-a`}>수행 시작</label>
            <input
              id={`${ids}-a`}
              type="date"
              value={draft.periodStart}
              onChange={(e) =>
                setDraft({ ...draft, periodStart: e.target.value })
              }
            />
          </div>
          <div className="field">
            <label htmlFor={`${ids}-b`}>수행 끝</label>
            <input
              id={`${ids}-b`}
              type="date"
              value={draft.periodEnd}
              onChange={(e) =>
                setDraft({ ...draft, periodEnd: e.target.value })
              }
            />
          </div>
          <div className="field seg-source">
            <label htmlFor={`${ids}-r`}>내 역할 (내가 한 일)</label>
            <input
              id={`${ids}-r`}
              value={draft.role}
              maxLength={300}
              onChange={(e) => setDraft({ ...draft, role: e.target.value })}
            />
          </div>
          <div className="field">
            <label htmlFor={`${ids}-p`}>프로젝트</label>
            <select
              id={`${ids}-p`}
              value={draft.projectId ?? ""}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  projectId: e.target.value || null,
                  initiativeIds: [],
                })
              }
            >
              <option value="">전체</option>
              {state.workspace.projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
        </div>
        <fieldset className="collab-review">
          <legend>기여 유형</legend>
          <div className="collab-checks">
            {contribTypes.map((t) => (
              <label key={t} className="check">
                <input
                  type="checkbox"
                  checked={draft.types.includes(t)}
                  onChange={() =>
                    setDraft({
                      ...draft,
                      types: draft.types.includes(t)
                        ? draft.types.filter((x) => x !== t)
                        : [...draft.types, t as ContribType],
                    })
                  }
                />
                {contribLabels[t]}
              </label>
            ))}
          </div>
        </fieldset>
        {[
          [
            "과제(요구사항·배포 이력)",
            "initiativeIds",
            inits.map((w) => [
              w.id,
              w.title + (w.releasedAt ? " · 배포됨" : ""),
            ]),
          ],
          ["승인된 KPI 결과", "kpiRunIds", runs.map((r) => [r.id, r.name])],
          [
            "승인된 전후 비교",
            "comparisonIds",
            comparisons.map((c) => [c.id, c.title]),
          ],
          [
            "확정된 긍정 피드백",
            "feedbackSourceIds",
            positive.map((s) => [s.id, s.title]),
          ],
        ].map(([label, key, list]) =>
          (list as string[][]).length ? (
            <fieldset key={key as string} className="collab-review">
              <legend>{label as string}</legend>
              <div className="collab-checks">
                {(list as string[][]).map(([id, t]) => (
                  <label key={id} className="check">
                    <input
                      type="checkbox"
                      checked={(
                        draft[key as "initiativeIds"] as string[]
                      ).includes(id)}
                      onChange={() => toggle(key as "initiativeIds", id)}
                    />
                    {t}
                  </label>
                ))}
              </div>
            </fieldset>
          ) : null,
        )}
        <div className="seg-form">
          <div className="field seg-source">
            <label htmlFor={`${ids}-art`}>기획 산출물 (링크·이름)</label>
            <input
              id={`${ids}-art`}
              value={draft.artifacts}
              maxLength={1000}
              onChange={(e) =>
                setDraft({ ...draft, artifacts: e.target.value })
              }
            />
          </div>
          <div className="field seg-source">
            <label htmlFor={`${ids}-ev`}>증빙 자료</label>
            <input
              id={`${ids}-ev`}
              value={draft.evidence}
              maxLength={1000}
              onChange={(e) => setDraft({ ...draft, evidence: e.target.value })}
            />
          </div>
          <div className="field seg-source">
            <label htmlFor={`${ids}-co`}>공동 기여자 (이름 또는 역할)</label>
            <input
              id={`${ids}-co`}
              value={draft.coContributors}
              maxLength={300}
              onChange={(e) =>
                setDraft({ ...draft, coContributors: e.target.value })
              }
            />
          </div>
        </div>
        <div className="actions">
          <button type="button" className="primary" onClick={save}>
            {editing ? "고친 내용 저장" : "기여 기록 추가"}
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
      </details>
    </section>
  );
}
