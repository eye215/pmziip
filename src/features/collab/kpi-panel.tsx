"use client";

import { useEffect, useId, useMemo, useState } from "react";
import { session } from "../records/browser-store";
import type { RecordsState } from "../records/model";
import { buildThreads } from "../../lib/collab/threads";
import { loadCollab } from "../../lib/collab/store";
import {
  collabKpi,
  COLLAB_KPI_VERSION,
  type MonthRow,
} from "../../lib/collab/kpi";

const pct = (v: number | null) =>
  v === null ? "N/A" : `${(v * 100).toFixed(0)}%`;
const daysText = (v: number | null) =>
  v === null ? "N/A" : `${v.toFixed(1)}일`;

/** Collaboration KPI over a period, from confirmed reviews only. */
export function collabFor(
  state: RecordsState,
  from: string,
  to: string,
  projectId: string,
  tz: string,
) {
  let store;
  try {
    store = loadCollab(window.localStorage, session);
  } catch {
    return null;
  }
  const live = state.sources.filter((s) => s.status !== "archived");
  const projOf = (sid: string) =>
    state.links
      .filter((l) => l.sourceId === sid)
      .map(
        (l) =>
          state.initiatives.find((w) => w.id === l.initiativeId)?.projectId,
      )
      .filter((x): x is string => !!x);
  return collabKpi({
    sources: live.map((s) => ({
      id: s.id,
      collectedAt: s.collectedAt,
      projectIds: projOf(s.id),
    })),
    threads: buildThreads(
      live.map((s) => ({
        id: s.id,
        title: s.title,
        reference: s.reference,
        collectedAt: s.collectedAt,
      })),
      store.threadOf,
    ),
    reviews: store.reviews,
    initiatives: state.initiatives
      .filter((w) => !w.mergedInto)
      .map((w) => ({
        id: w.id,
        plannedAt: w.plannedAt,
        sourceIds: state.links
          .filter((l) => l.initiativeId === w.id)
          .map((l) => l.sourceId),
      })),
    timeZone: tz,
    fromMonth: from,
    toMonth: to,
    projectId: projectId || null,
  });
}

/** 성과: observed customer collaboration (no satisfaction score). */
export function CollabKpiPanel({ state }: { state: RecordsState }) {
  const ids = useId();
  const year = new Date().getUTCFullYear();
  const [from, setFrom] = useState(`${year}-01`);
  const [to, setTo] = useState(new Date().toISOString().slice(0, 7));
  const [projectId, setProjectId] = useState("");
  const [version, setVersion] = useState(0);
  useEffect(() => {
    const again = () => setVersion((v) => v + 1);
    window.addEventListener("pmzip:synced", again);
    return () => window.removeEventListener("pmzip:synced", again);
  }, []);
  const tz = state.workspace.projects[0]?.timezone || "Asia/Seoul";
  const result = useMemo(() => {
    void version;
    return collabFor(state, from, to, projectId, tz);
  }, [state, from, to, projectId, tz, version]);
  const cols: [keyof MonthRow, string][] = [
    ["mails", "메일·대화"],
    ["workItems", "업무 건"],
    ["directRequests", "직접 요청"],
    ["advisoryRequests", "자문 요청"],
    ["proposals", "자체 제안"],
    ["accepted", "채택"],
    ["rejected", "반려"],
    ["pendingProposals", "검토 중"],
    ["acceptanceRate", "채택률"],
    ["positive", "긍정"],
    ["negative", "부정"],
    ["newFeatureRequests", "신규 기능"],
    ["followupRequests", "후속 개발"],
    ["newBusiness", "신규 사업"],
    ["decisions", "의사결정"],
  ];
  return (
    <section className="panel" aria-labelledby={`${ids}-h`}>
      <h2 id={`${ids}-h`}>고객사 협업 지표</h2>
      <p className="subtle">
        수집함에서 확정한 협업 분류만 셉니다. 건수는 메일 수가 아니라 업무 건
        기준이며, 채택률은 결정이 끝난 제안만 분모로 씁니다(검토 중은 따로).
        공식 조사가 없으므로 만족도·신뢰도 점수는 만들지 않고, 관찰된 협업
        행동만 보여줍니다. 산식 {COLLAB_KPI_VERSION}.
      </p>
      <div className="seg-form">
        <div className="field">
          <label htmlFor={`${ids}-f`}>시작 월</label>
          <input
            id={`${ids}-f`}
            type="month"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
          />
        </div>
        <div className="field">
          <label htmlFor={`${ids}-t`}>끝 월</label>
          <input
            id={`${ids}-t`}
            type="month"
            value={to}
            onChange={(e) => setTo(e.target.value)}
          />
        </div>
        <div className="field">
          <label htmlFor={`${ids}-p`}>프로젝트</label>
          <select
            id={`${ids}-p`}
            value={projectId}
            onChange={(e) => setProjectId(e.target.value)}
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
      {!result ? (
        <p className="error-box">협업 분류 기록을 읽지 못했습니다.</p>
      ) : result.months.length === 0 ? (
        <p className="subtle">이 기간에 수집된 원문이 없습니다.</p>
      ) : (
        <>
          <div className="table-scroll">
            <table className="seg-table" aria-label="월별 협업 지표">
              <thead>
                <tr>
                  <th scope="col">월</th>
                  {cols.map(([, l]) => (
                    <th key={l} scope="col">
                      {l}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {[
                  ...result.months,
                  { ...result.total, month: "합계" } as MonthRow,
                ].map((m) => (
                  <tr
                    key={m.month}
                    className={m.month === "합계" ? "row-total" : undefined}
                  >
                    <td>{m.month}</td>
                    {cols.map(([k]) => (
                      <td key={k}>
                        {k === "acceptanceRate"
                          ? pct(m.acceptanceRate)
                          : String(m[k])}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <dl className="report-summary" aria-label="협업 요약">
            <div>
              <dt>직접 협업 담당자(역할)</dt>
              <dd>{result.counterpartRoles.length}</dd>
              <span className="subtle">
                {result.counterpartRoles.join(", ") || "기록 없음"}
              </span>
            </div>
            <div>
              <dt>요구사항 확정 소요(중앙값)</dt>
              <dd>{daysText(result.requirementLeadDays.median)}</dd>
              <span className="subtle">
                {result.requirementLeadDays.count}건
                {result.requirementLeadDays.missing
                  ? ` · 기획 일시 미기록 ${result.requirementLeadDays.missing}건`
                  : ""}
              </span>
            </div>
            <div>
              <dt>이슈 해결 소요(중앙값)</dt>
              <dd>{daysText(result.issueResolutionDays.median)}</dd>
              <span className="subtle">
                해결 {result.issueResolutionDays.resolved}건 · 미해결{" "}
                {result.issueResolutionDays.open}건
              </span>
            </div>
          </dl>
        </>
      )}
    </section>
  );
}
