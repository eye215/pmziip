"use client";

import { useEffect, useId, useMemo, useState } from "react";
import { session } from "../records/browser-store";
import type { RecordsState } from "../records/model";
import { loadContrib } from "../../lib/contrib/model";
import { loadCollab } from "../../lib/collab/store";
import { collabLabels } from "../../lib/collab/classify";
import { loadSaved } from "../analytics/compare-panel";
import {
  appraisalFormSchema,
  blankItem,
  finalizeForm,
  formCoverage,
  formMarkdown,
  itemEvidence,
  itemWarnings,
  loadAppraisal,
  parseItemLines,
  SAMPLE_ITEMS,
  saveAppraisal,
  type AppraisalForm,
  type AppraisalItem,
  type AppraisalStore,
  type EvidenceContext,
} from "../../lib/appraisal/model";

const read = (): AppraisalStore | null => {
  try {
    return loadAppraisal(window.localStorage, session);
  } catch {
    return null;
  }
};
const uuid = () => crypto.randomUUID();
const today = () => new Date().toISOString().slice(0, 10);
function download(name: string, text: string) {
  const url = URL.createObjectURL(
    new Blob([text], { type: "text/markdown;charset=utf-8" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
type LinkKey =
  "contributionIds" | "initiativeIds" | "comparisonIds" | "feedbackSourceIds";

/**
 * 성과: map the user's own appraisal form items to evidence already kept in
 * PM.zip. The user writes every comment; this panel only links evidence,
 * flags comments without it, and keeps finalized versions immutable.
 */
export function AppraisalPanel({ state }: { state: RecordsState }) {
  const ids = useId();
  const [store, setStore] = useState<AppraisalStore | null>(read);
  const [selected, setSelected] = useState<string | null>(
    () => read()?.forms[0]?.id ?? null,
  );
  const [draft, setDraft] = useState<AppraisalForm | null>(
    () => read()?.forms[0] ?? null,
  );
  const [dirty, setDirty] = useState(false);
  const [paste, setPaste] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [version, setVersion] = useState(0);

  useEffect(() => {
    const again = () => {
      const st = read();
      setStore(st);
      setVersion((v) => v + 1);
      if (!dirty) {
        const f = st?.forms.find((x) => x.id === selected) ?? st?.forms[0];
        setSelected(f?.id ?? null);
        setDraft(f ?? null);
      }
    };
    window.addEventListener("pmzip:synced", again);
    return () => window.removeEventListener("pmzip:synced", again);
  }, [dirty, selected]);

  const ctx: EvidenceContext = useMemo(() => {
    void version;
    const empty: EvidenceContext = {
      contributions: [],
      initiatives: [],
      comparisons: [],
      feedback: [],
    };
    if (typeof window === "undefined") return empty;
    let contributions: EvidenceContext["contributions"] = [];
    try {
      contributions = loadContrib(window.localStorage, session).items.map(
        (c) => ({
          id: c.id,
          role: c.role,
          periodStart: c.periodStart,
          periodEnd: c.periodEnd,
          kpiOrComparison: c.kpiRunIds.length + c.comparisonIds.length > 0,
        }),
      );
    } catch {
      contributions = [];
    }
    let feedback: EvidenceContext["feedback"] = [];
    try {
      const c = loadCollab(window.localStorage, session);
      feedback = state.sources.flatMap((s) => {
        const r = c.reviews[s.id];
        return r?.status === "confirmed"
          ? [
              {
                id: s.id,
                title: `${s.title} · ${r.types.map((t) => collabLabels[t]).join("·")}`,
              },
            ]
          : [];
      });
    } catch {
      feedback = [];
    }
    return {
      contributions,
      initiatives: state.initiatives
        .filter((w) => !w.mergedInto)
        .map((w) => ({
          id: w.id,
          title: w.title,
          releasedAt: w.releasedAt ?? null,
        })),
      comparisons: loadSaved().map((c) => ({ id: c.id, title: c.title })),
      feedback,
    };
  }, [state, version]);

  if (!store)
    return (
      <section id="perf-appraisal" className="panel">
        <h2>인사평가 양식 매핑</h2>
        <p className="error-box">인사평가 양식을 읽지 못했습니다.</p>
      </section>
    );

  const persist = (next: AppraisalStore) => {
    saveAppraisal(window.localStorage, session, next);
    setStore(next);
  };
  const edit = (f: AppraisalForm) => {
    setDraft(f);
    setDirty(true);
    setMessage("");
  };
  const editItem = (i: number, patch: Partial<AppraisalItem>) =>
    draft &&
    edit({
      ...draft,
      items: draft.items.map((x, k) => (k === i ? { ...x, ...patch } : x)),
    });
  const toggle = (i: number, key: LinkKey, v: string) => {
    if (!draft) return;
    const list = draft.items[i][key];
    editItem(i, {
      [key]: list.includes(v) ? list.filter((x) => x !== v) : [...list, v],
    });
  };
  const confirmLeave = () =>
    !dirty || window.confirm("저장하지 않은 변경이 있습니다. 버릴까요?");

  function create(items: AppraisalItem[]) {
    if (!confirmLeave()) return;
    const now = new Date().toISOString();
    const year = today().slice(0, 4);
    const f: AppraisalForm = {
      id: uuid(),
      name: "새 인사평가 양식",
      cycle: "",
      periodStart: `${year}-01-01`,
      periodEnd: `${year}-12-31`,
      items,
      createdAt: now,
      updatedAt: now,
    };
    persist({ ...store!, forms: [...store!.forms, f] });
    setSelected(f.id);
    setDraft(f);
    setDirty(false);
    setPaste("");
    setError("");
    setMessage(
      `양식을 만들었습니다(항목 ${items.length}개). 양식 이름과 기간을 회사 양식에 맞게 고쳐 주세요.`,
    );
  }
  function save() {
    if (!draft) return false;
    setError("");
    const r = appraisalFormSchema.safeParse({
      ...draft,
      updatedAt: new Date().toISOString(),
    });
    if (!r.success) {
      const at = r.error.issues[0].path;
      const n = at[0] === "items" ? Number(at[1]) + 1 : null;
      setError((n ? `항목 ${n}: ` : "") + r.error.issues[0].message);
      return false;
    }
    persist({
      ...store!,
      forms: store!.forms.map((f) => (f.id === r.data.id ? r.data : f)),
    });
    setDraft(r.data);
    setDirty(false);
    setMessage("저장했습니다.");
    return true;
  }

  const saved = store.forms.find((f) => f.id === selected) ?? null;
  const cov = draft ? formCoverage(draft, ctx) : null;
  const finals = store.finals
    .filter((f) => f.formId === selected)
    .sort((a, b) => b.version - a.version);
  const fileBase = (f: AppraisalForm) =>
    `pmzip-appraisal-${f.periodStart}_${f.periodEnd}`;
  const inPeriod = (c: EvidenceContext["contributions"][number]) =>
    !draft ||
    (c.periodEnd >= draft.periodStart && c.periodStart <= draft.periodEnd);

  return (
    <section
      id="perf-appraisal"
      className="panel appraisal"
      aria-labelledby={`${ids}-h`}
    >
      <h2 id={`${ids}-h`}>인사평가 양식 매핑</h2>
      <p className="subtle">
        회사 인사평가 양식의 항목을 옮겨 적고, 항목마다 이미 기록한
        기여·과제·전후 비교·고객 피드백을 근거로 연결합니다. 코멘트는 직접
        씁니다(자동으로 만들지 않음). 근거 없는 코멘트는 표시해 드립니다. 양식은
        이 브라우저에만 저장되고 기기 간 동기화로만 옮겨집니다.
      </p>
      {message && (
        <p role="status" className="notice">
          {message}
        </p>
      )}

      {store.forms.length > 0 && (
        <div className="seg-form">
          <div className="field">
            <label htmlFor={`${ids}-sel`}>양식</label>
            <select
              id={`${ids}-sel`}
              value={selected ?? ""}
              onChange={(e) => {
                if (!confirmLeave()) return;
                const f = store.forms.find((x) => x.id === e.target.value);
                setSelected(f?.id ?? null);
                setDraft(f ?? null);
                setDirty(false);
                setError("");
                setMessage("");
              }}
            >
              {store.forms.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                  {f.cycle ? ` (${f.cycle})` : ""}
                </option>
              ))}
            </select>
          </div>
        </div>
      )}

      <details open={store.forms.length === 0} className="appraisal-start">
        <summary>새 양식 만들기</summary>
        <p className="subtle">
          회사 양식의 항목을 한 줄에 하나씩 붙여넣으세요. &quot;역량:&quot;처럼
          끝에 콜론(:)을 붙이거나 #으로 시작하면 묶음 이름이 되고, &quot;항목 |
          기준&quot;처럼 | 뒤에 평가 기준을 적을 수 있습니다.
        </p>
        <div className="field">
          <label htmlFor={`${ids}-paste`}>양식 항목 붙여넣기</label>
          <textarea
            id={`${ids}-paste`}
            rows={6}
            value={paste}
            maxLength={20_000}
            placeholder={
              "업무 성과:\n목표 달성 | 기간 목표 대비 결과\n역량:\n문제 해결"
            }
            onChange={(e) => setPaste(e.target.value)}
          />
        </div>
        <div className="actions">
          <button
            type="button"
            className="primary"
            disabled={!parseItemLines(paste, uuid).length}
            onClick={() => create(parseItemLines(paste, uuid))}
          >
            붙여넣은 항목으로 만들기
          </button>
          <button
            type="button"
            onClick={() => create(parseItemLines(SAMPLE_ITEMS, uuid))}
          >
            예시 항목으로 시작
          </button>
        </div>
      </details>

      {draft && cov && (
        <div className="appraisal-form">
          <div className="seg-form">
            <div className="field seg-source">
              <label htmlFor={`${ids}-name`}>양식 이름</label>
              <input
                id={`${ids}-name`}
                value={draft.name}
                maxLength={100}
                onChange={(e) => edit({ ...draft, name: e.target.value })}
              />
            </div>
            <div className="field">
              <label htmlFor={`${ids}-cycle`}>평가 차수 (선택)</label>
              <input
                id={`${ids}-cycle`}
                value={draft.cycle}
                maxLength={60}
                placeholder="예: 2026 하반기"
                onChange={(e) => edit({ ...draft, cycle: e.target.value })}
              />
            </div>
            <div className="field">
              <label htmlFor={`${ids}-from`}>평가 기간 시작</label>
              <input
                id={`${ids}-from`}
                type="date"
                value={draft.periodStart}
                onChange={(e) =>
                  edit({ ...draft, periodStart: e.target.value })
                }
              />
            </div>
            <div className="field">
              <label htmlFor={`${ids}-to`}>평가 기간 끝</label>
              <input
                id={`${ids}-to`}
                type="date"
                value={draft.periodEnd}
                onChange={(e) => edit({ ...draft, periodEnd: e.target.value })}
              />
            </div>
          </div>
          <p className="appraisal-coverage" aria-live="polite">
            근거 연결 {cov.withEvidence}/{cov.total} · 코멘트 작성{" "}
            {cov.withComment}/{cov.total}
            {cov.unsupported > 0 && (
              <span className="warn-line">
                {" "}
                · 근거 없는 코멘트 {cov.unsupported}개
              </span>
            )}
          </p>

          <ol className="appraisal-items" aria-label="평가 항목">
            {draft.items.map((it, i) => {
              const n = i + 1;
              const ev = itemEvidence(it, ctx);
              const warns = itemWarnings(it, draft, ctx);
              const groups: [string, LinkKey, [string, string][]][] = [
                [
                  "기여 기록",
                  "contributionIds",
                  [...ctx.contributions]
                    .sort((a, b) => Number(inPeriod(b)) - Number(inPeriod(a)))
                    .map((c) => [
                      c.id,
                      `${c.role} (${c.periodStart} ~ ${c.periodEnd})${inPeriod(c) ? "" : " · 기간 밖"}`,
                    ]),
                ],
                [
                  "과제",
                  "initiativeIds",
                  ctx.initiatives.map((w) => [
                    w.id,
                    w.title + (w.releasedAt ? " · 배포됨" : ""),
                  ]),
                ],
                [
                  "승인된 전후 비교",
                  "comparisonIds",
                  ctx.comparisons.map((c) => [c.id, c.title]),
                ],
                [
                  "확정된 고객사 협업",
                  "feedbackSourceIds",
                  ctx.feedback.map((s) => [s.id, s.title]),
                ],
              ];
              const linked =
                it.contributionIds.length +
                it.initiativeIds.length +
                it.comparisonIds.length +
                it.feedbackSourceIds.length;
              return (
                <li key={it.id} className="source-card">
                  <div className="source-head">
                    {it.group && <span className="tag">{it.group}</span>}
                    <strong>{it.title || `항목 ${n}`}</strong>
                    <span className="subtle">
                      근거 {ev.filter((e) => !e.missing).length}
                    </span>
                  </div>
                  {it.criteria && <p className="subtle">기준: {it.criteria}</p>}
                  {ev.length > 0 ? (
                    <ul
                      className="appraisal-evidence"
                      aria-label={`항목 ${n} 근거`}
                    >
                      {ev.map((e, k) => (
                        <li
                          key={k}
                          className={e.missing ? "warn-line" : undefined}
                        >
                          <b>{e.kind}</b> {e.text}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="subtle">아직 연결한 근거가 없습니다.</p>
                  )}
                  <details>
                    <summary>근거 연결 ({linked})</summary>
                    {groups.every(([, , list]) => !list.length) && (
                      <p className="subtle">
                        연결할 기록이 없습니다. 성과 → 개인 기여 기록이나 과제
                        탭에서 먼저 기록해 주세요.
                      </p>
                    )}
                    {groups.map(([label, key, list]) =>
                      list.length ? (
                        <fieldset key={key} className="collab-review">
                          <legend>{label}</legend>
                          <div className="collab-checks">
                            {list.map(([id, t]) => (
                              <label key={id} className="check">
                                <input
                                  type="checkbox"
                                  checked={it[key].includes(id)}
                                  onChange={() => toggle(i, key, id)}
                                />
                                {t}
                              </label>
                            ))}
                          </div>
                        </fieldset>
                      ) : null,
                    )}
                    <div className="field">
                      <label htmlFor={`${ids}-ev-${it.id}`}>
                        항목 {n} 기타 증빙 (링크·문서 이름)
                      </label>
                      <input
                        id={`${ids}-ev-${it.id}`}
                        value={it.evidence}
                        maxLength={1000}
                        onChange={(e) =>
                          editItem(i, { evidence: e.target.value })
                        }
                      />
                    </div>
                  </details>
                  <div className="field">
                    <label htmlFor={`${ids}-c-${it.id}`}>
                      항목 {n} 내 코멘트 (직접 작성)
                    </label>
                    <textarea
                      id={`${ids}-c-${it.id}`}
                      rows={3}
                      value={it.comment}
                      maxLength={3000}
                      onChange={(e) => editItem(i, { comment: e.target.value })}
                    />
                  </div>
                  {warns.map((w) => (
                    <p key={w} className="subtle warn-line">
                      {w}
                    </p>
                  ))}
                  <details>
                    <summary>항목 고치기</summary>
                    <div className="seg-form">
                      <div className="field">
                        <label htmlFor={`${ids}-g-${it.id}`}>
                          항목 {n} 묶음
                        </label>
                        <input
                          id={`${ids}-g-${it.id}`}
                          value={it.group}
                          maxLength={60}
                          onChange={(e) =>
                            editItem(i, { group: e.target.value })
                          }
                        />
                      </div>
                      <div className="field">
                        <label htmlFor={`${ids}-t-${it.id}`}>
                          항목 {n} 이름
                        </label>
                        <input
                          id={`${ids}-t-${it.id}`}
                          value={it.title}
                          maxLength={200}
                          onChange={(e) =>
                            editItem(i, { title: e.target.value })
                          }
                        />
                      </div>
                      <div className="field seg-source">
                        <label htmlFor={`${ids}-k-${it.id}`}>
                          항목 {n} 평가 기준
                        </label>
                        <input
                          id={`${ids}-k-${it.id}`}
                          value={it.criteria}
                          maxLength={1000}
                          onChange={(e) =>
                            editItem(i, { criteria: e.target.value })
                          }
                        />
                      </div>
                    </div>
                    <div className="actions">
                      <button
                        type="button"
                        disabled={i === 0}
                        onClick={() => {
                          const items = [...draft.items];
                          [items[i - 1], items[i]] = [items[i], items[i - 1]];
                          edit({ ...draft, items });
                        }}
                      >
                        위로
                      </button>
                      <button
                        type="button"
                        disabled={i === draft.items.length - 1}
                        onClick={() => {
                          const items = [...draft.items];
                          [items[i + 1], items[i]] = [items[i], items[i + 1]];
                          edit({ ...draft, items });
                        }}
                      >
                        아래로
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (!window.confirm(`항목 ${n}을 지울까요?`)) return;
                          edit({
                            ...draft,
                            items: draft.items.filter((_, k) => k !== i),
                          });
                        }}
                      >
                        항목 지우기
                      </button>
                    </div>
                  </details>
                </li>
              );
            })}
          </ol>
          <div className="actions">
            <button
              type="button"
              onClick={() =>
                edit({
                  ...draft,
                  items: [
                    ...draft.items,
                    blankItem(
                      uuid(),
                      draft.items.at(-1)?.group ?? "",
                      "새 항목",
                    ),
                  ],
                })
              }
            >
              항목 추가
            </button>
          </div>

          <div className="actions appraisal-actions">
            <button
              type="button"
              className="primary"
              disabled={!dirty}
              onClick={save}
            >
              양식 저장
            </button>
            {dirty && (
              <button
                type="button"
                onClick={() => {
                  setDraft(saved);
                  setDirty(false);
                  setError("");
                }}
              >
                변경 취소
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                if (dirty && !save()) return;
                download(
                  `${fileBase(draft)}-draft.md`,
                  formMarkdown(draft, ctx),
                );
              }}
            >
              초안 내려받기 (.md)
            </button>
            <button
              type="button"
              onClick={() => {
                if (dirty && !save()) return;
                setError("");
                try {
                  const r = finalizeForm(
                    store,
                    draft,
                    formMarkdown(draft, ctx),
                    {
                      id: uuid,
                      now: () => new Date().toISOString(),
                    },
                  );
                  persist(r.store);
                  setMessage(
                    `v${r.final.version}로 확정했습니다. 확정본은 고칠 수 없고, 바꾸면 새 버전으로 확정합니다.`,
                  );
                } catch (e) {
                  setError(
                    e instanceof Error ? e.message : "확정하지 못했습니다.",
                  );
                }
              }}
            >
              이 내용으로 확정
            </button>
            <button
              type="button"
              onClick={() => {
                if (
                  !window.confirm(
                    `'${draft.name}' 양식을 지울까요? 확정본은 남습니다.`,
                  )
                )
                  return;
                const forms = store.forms.filter((f) => f.id !== draft.id);
                persist({ ...store, forms });
                setSelected(forms[0]?.id ?? null);
                setDraft(forms[0] ?? null);
                setDirty(false);
                setMessage("양식을 지웠습니다.");
              }}
            >
              양식 지우기
            </button>
          </div>
          {dirty && <p className="subtle">저장하지 않은 변경이 있습니다.</p>}
        </div>
      )}
      {error && (
        <p role="alert" className="error-box">
          {error}
        </p>
      )}

      {finals.length > 0 && (
        <div>
          <h3>확정본</h3>
          <ul className="source-list" aria-label="인사평가 확정본">
            {finals.map((f) => (
              <li key={f.id} className="source-card">
                <div className="source-head">
                  <strong>
                    {f.name} v{f.version}
                  </strong>
                  <span className="subtle">{f.finalizedAt.slice(0, 10)}</span>
                </div>
                <div className="actions">
                  <button
                    type="button"
                    onClick={() =>
                      download(
                        `pmzip-appraisal-${f.finalizedAt.slice(0, 10)}-v${f.version}.md`,
                        f.markdown,
                      )
                    }
                  >
                    v{f.version} 내려받기
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
