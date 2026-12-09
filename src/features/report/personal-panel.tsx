"use client";

import { useEffect, useId, useMemo, useState } from "react";
import { session } from "../records/browser-store";
import type { RecordsState } from "../records/model";
import {
  buildPersonalReport,
  reportTypeLabels,
  reportTypes,
  type ReportType,
} from "../../lib/reports/personal";
import {
  finalizeSnapshot,
  loadSnapshots,
  type Snapshot,
} from "../../lib/reports/snapshots";
import { contribLabels, loadContrib } from "../../lib/contrib/model";
import { loadRuns } from "../analytics/kpi-runs";
import { loadSaved } from "../analytics/compare-panel";
import { collabFor } from "../collab/kpi-panel";
import { REPORT_PICK } from "../../lib/portfolio/auto";
import {
  leakCheck,
  loadMaskTerms,
  markdownToHtml,
  maskTermsText,
  parseMaskTerms,
  saveMaskTerms,
  type MaskTerm,
} from "../../lib/portfolio/anonymize";

type Preset = "month" | "quarter" | "half" | "year" | "custom";
const presetLabels: Record<Preset, string> = {
  month: "이번 달",
  quarter: "이번 분기",
  half: "이번 반기",
  year: "올해",
  custom: "직접 선택",
};

/** Local YYYY-MM of now in the project time zone. */
function nowMonth(tz: string) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
  })
    .format(new Date())
    .slice(0, 7);
}
function presetRange(p: Preset, tz: string): [string, string] | null {
  const now = nowMonth(tz);
  const [y, m] = now.split("-").map(Number);
  const mm = (n: number) => `${y}-${String(n).padStart(2, "0")}`;
  if (p === "month") return [now, now];
  if (p === "quarter") {
    const q = Math.floor((m - 1) / 3) * 3 + 1;
    return [mm(q), mm(q + 2)];
  }
  if (p === "half") return m <= 6 ? [mm(1), mm(6)] : [mm(7), mm(12)];
  if (p === "year") return [mm(1), mm(12)];
  return null;
}

function download(name: string, text: string) {
  const type = name.endsWith(".html")
    ? "text/html;charset=utf-8"
    : "text/markdown;charset=utf-8";
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
const fileName = (
  type: string,
  from: string,
  to: string,
  v?: number,
  ext: "md" | "html" = "md",
) => `pmzip-report-${type}-${from}_${to}${v ? `-v${v}` : "-draft"}.${ext}`;
const masked = (t: string) => t === "portfolio" || t === "case_book";
const readTerms = (): MaskTerm[] => {
  try {
    return loadMaskTerms(window.localStorage, session);
  } catch {
    return [];
  }
};

/** 성과: personal reports from approved results only; finalized = immutable. */
export function PersonalReportPanel({ state }: { state: RecordsState }) {
  const ids = useId();
  const tz = state.workspace.projects[0]?.timezone || "Asia/Seoul";
  const [type, setType] = useState<ReportType>("monthly");
  const [preset, setPreset] = useState<Preset>("month");
  const [from, setFrom] = useState(() => nowMonth(tz));
  const [to, setTo] = useState(() => nowMonth(tz));
  const [projectId, setProjectId] = useState("");
  const [person, setPerson] = useState("");
  const [version, setVersion] = useState(0);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [snaps, setSnaps] = useState<Snapshot[]>([]);
  const [open, setOpen] = useState<Snapshot | null>(null);
  // Opened from the home checklist: the case book for this year.
  useEffect(() => {
    const t = setTimeout(() => {
      let pick: string | null = null;
      try {
        pick = window.sessionStorage.getItem(REPORT_PICK);
        window.sessionStorage.removeItem(REPORT_PICK);
      } catch {
        pick = null;
      }
      if (!pick || !(reportTypes as readonly string[]).includes(pick)) return;
      setType(pick as ReportType);
      setPreset("year");
      const r = presetRange("year", tz);
      if (r) {
        setFrom(r[0]);
        setTo(r[1]);
      }
    }, 0);
    return () => clearTimeout(t);
  }, [tz]);
  const [terms, setTerms] = useState<MaskTerm[]>([]);
  const [termText, setTermText] = useState("");
  useEffect(() => {
    const t = setTimeout(() => {
      const list = readTerms();
      setTerms(list);
      setTermText(maskTermsText(list));
    }, 0);
    return () => clearTimeout(t);
  }, [version]);

  useEffect(() => {
    const again = () => setVersion((v) => v + 1);
    window.addEventListener("pmzip:synced", again);
    window.addEventListener("pmzip:analytics", again);
    return () => {
      window.removeEventListener("pmzip:synced", again);
      window.removeEventListener("pmzip:analytics", again);
    };
  }, []);
  useEffect(() => {
    const t = setTimeout(() => {
      try {
        setSnaps(loadSnapshots(window.localStorage, session));
      } catch {
        setSnaps([]);
      }
    }, 0);
    return () => clearTimeout(t);
  }, [version]);

  const people = useMemo(() => {
    void version;
    try {
      return [
        ...new Set(
          loadContrib(window.localStorage, session).items.map((c) => c.person),
        ),
      ].sort();
    } catch {
      return [];
    }
  }, [version]);

  const report = useMemo(() => {
    void version;
    if (!from || !to || from > to) return null;
    let contribs: ReturnType<typeof loadContrib>["items"] = [];
    try {
      contribs = loadContrib(window.localStorage, session).items;
    } catch {
      contribs = [];
    }
    const runs = loadRuns();
    const comps = loadSaved();
    const c0 = collabFor(state, from, to, projectId, tz);
    // Nothing confirmed in the period → 미수집, not a row of zeros.
    const collab = c0 && c0.total.workItems > 0 ? c0 : null;
    const sources = [
      ...new Set([
        ...runs.map((r) => r.importLabel),
        ...comps.map((c) => c.importLabel),
        ...(collab ? ["수집함 협업 분류(확정분)"] : []),
        ...(contribs.length ? ["개인 기여 기록"] : []),
      ]),
    ];
    return buildPersonalReport({
      type,
      fromMonth: from,
      toMonth: to,
      projectId: projectId || null,
      person: person || null,
      timeZone: tz,
      clients: state.workspace.clients.map((c) => ({ id: c.id, name: c.name })),
      projects: state.workspace.projects.map((p) => ({
        id: p.id,
        name: p.name,
        clientId: p.clientId ?? null,
      })),
      initiatives: state.initiatives
        .filter((w) => !w.mergedInto)
        .map((w) => ({
          id: w.id,
          projectId: w.projectId,
          title: w.title,
          problem: w.problem,
          expectedChange: w.expectedChange,
          decisionReason: w.decisionReason,
          contribution: w.contribution,
          changeSummary: w.changeSummary,
          status: w.status,
          releasedAt: w.releasedAt,
          retro: w.retro,
          nextTime: w.nextTime,
        })),
      contributions: contribs.map((c) => ({
        person: c.person,
        periodStart: c.periodStart,
        periodEnd: c.periodEnd,
        typeLabels: c.types.map((t) => contribLabels[t]),
        role: c.role,
        projectId: c.projectId,
        initiativeIds: c.initiativeIds,
        coContributors: c.coContributors,
        evidence: c.evidence,
      })),
      kpiRuns: runs.map((r) => ({
        name: r.name,
        from: r.result.params.from,
        to: r.result.params.to,
        version: r.result.version,
        activeUsers: r.result.current.activeUsers,
        sessions: r.result.current.sessions,
        activeUsersGrowth: r.result.growth.activeUsers,
        sessionsGrowth: r.result.growth.sessions,
        completionRate: r.result.quality.sessionCompletionRate,
        previousCovered: r.result.previous.covered,
      })),
      comparisons: comps.map((c) => ({
        title: c.title,
        initiativeId: c.initiativeId,
        releaseDate: c.result.params.releaseDate,
        comparable: c.result.comparable,
        reasons: c.result.reasons,
        metrics: c.result.metrics.map((m) => ({
          label: m.label,
          kind: m.kind,
          before: m.before,
          after: m.after,
          diff: m.diff,
          change: m.change,
        })),
      })),
      collab: collab
        ? {
            workItems: collab.total.workItems,
            mails: collab.total.mails,
            directRequests: collab.total.directRequests,
            proposals: collab.total.proposals,
            accepted: collab.total.accepted,
            rejected: collab.total.rejected,
            pendingProposals: collab.total.pendingProposals,
            acceptanceRate: collab.total.acceptanceRate,
            positive: collab.total.positive,
            negative: collab.total.negative,
            newBusiness: collab.total.newBusiness,
            followupRequests: collab.total.followupRequests,
            roles: collab.counterpartRoles.length,
          }
        : null,
      sources,
      maskTerms: terms,
    });
  }, [state, type, from, to, projectId, person, tz, version, terms]);
  const leaks =
    report && masked(type)
      ? leakCheck(report.markdown, [
          ...state.workspace.clients.map((c) => c.name),
          ...state.workspace.projects.map((p) => p.name),
          ...terms.filter((t) => t.to !== t.from).map((t) => t.from),
        ])
      : [];

  function pickPreset(p: Preset) {
    setPreset(p);
    const r = presetRange(p, tz);
    if (r) {
      setFrom(r[0]);
      setTo(r[1]);
    }
  }

  function finalize() {
    if (!report) return;
    setError("");
    setMessage("");
    try {
      const snap = finalizeSnapshot(
        window.localStorage,
        session,
        {
          type,
          title: report.title,
          fromMonth: from,
          toMonth: to,
          projectId: projectId || null,
          person: person || null,
          builder: report.version,
          markdown: report.markdown,
        },
        {
          id: () => crypto.randomUUID(),
          now: () => new Date().toISOString(),
        },
      );
      setSnaps(loadSnapshots(window.localStorage, session));
      setMessage(
        `v${snap.version}로 확정했습니다. 확정본은 고칠 수 없고, 바뀐 내용은 새 버전으로 남습니다.`,
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "확정하지 못했습니다.");
    }
  }

  const shown = open ?? null;
  return (
    <section id="perf-report" className="panel" aria-labelledby={`${ids}-h`}>
      <h2 id={`${ids}-h`}>개인 성과 리포트</h2>
      <p className="subtle">
        승인한 KPI·전후 비교, 확정한 협업 분류, 기여 기록, 과제 기록만 씁니다.
        기록이 없는 항목은 “미수집”으로 두고, 지표 변화는 관찰값으로만 적습니다.
        이직 포트폴리오와 포트폴리오 사례집은 고객사·프로젝트·회사 이름과
        연락처를 가리고 절대 수치 대신 변화율만 씁니다. 사례집은 배포한 과제마다
        문제 → 내 역할 → 한 일 → 결과 → 배운 점으로 정리합니다.
      </p>
      <div className="seg-form">
        <div className="field">
          <label htmlFor={`${ids}-type`}>리포트 종류</label>
          <select
            id={`${ids}-type`}
            value={type}
            onChange={(e) => setType(e.target.value as ReportType)}
          >
            {reportTypes.map((t) => (
              <option key={t} value={t}>
                {reportTypeLabels[t]}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor={`${ids}-pre`}>기간</label>
          <select
            id={`${ids}-pre`}
            value={preset}
            onChange={(e) => pickPreset(e.target.value as Preset)}
          >
            {(Object.keys(presetLabels) as Preset[]).map((p) => (
              <option key={p} value={p}>
                {presetLabels[p]}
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
            onChange={(e) => {
              setPreset("custom");
              setFrom(e.target.value);
            }}
          />
        </div>
        <div className="field">
          <label htmlFor={`${ids}-t`}>끝 월</label>
          <input
            id={`${ids}-t`}
            type="month"
            value={to}
            onChange={(e) => {
              setPreset("custom");
              setTo(e.target.value);
            }}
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
        <div className="field">
          <label htmlFor={`${ids}-who`}>담당자</label>
          <select
            id={`${ids}-who`}
            value={person}
            onChange={(e) => setPerson(e.target.value)}
          >
            <option value="">전체</option>
            {people.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
        </div>
      </div>
      {!report && (
        <p role="alert" className="error-box">
          시작 월이 끝 월보다 늦습니다.
        </p>
      )}
      {masked(type) && (
        <details className="mask-terms">
          <summary>가릴 단어 ({terms.length}개)</summary>
          <p className="subtle">
            고객사·프로젝트 이름, 링크·메일·전화번호, &quot;(주)OO&quot; 같은
            회사명은 자동으로 가립니다. 제품명·팀명·사람 이름처럼 더 가릴 말을
            한 줄에 하나씩 적으세요. &quot;원래 말 = 바꿀 말&quot;로 쓰면 그
            말로, 아니면 &quot;○○&quot;으로 바뀝니다. 이 브라우저에만
            저장됩니다.
          </p>
          <div className="field">
            <label htmlFor={`${ids}-mask`}>가릴 단어 목록</label>
            <textarea
              id={`${ids}-mask`}
              rows={4}
              value={termText}
              maxLength={30_000}
              placeholder={"합성앱 = 학습 앱\n김합성"}
              onChange={(e) => setTermText(e.target.value)}
            />
          </div>
          <button
            type="button"
            onClick={() => {
              const list = parseMaskTerms(termText);
              try {
                saveMaskTerms(window.localStorage, session, list);
                setTerms(list);
                setTermText(maskTermsText(list));
                setMessage(`가릴 단어 ${list.length}개를 저장했습니다.`);
              } catch {
                setError("가릴 단어를 저장하지 못했습니다.");
              }
            }}
          >
            가릴 단어 저장
          </button>
        </details>
      )}
      {report && masked(type) && (
        <div
          className={leaks.length ? "leak-check warn" : "leak-check"}
          aria-label="공유 전 점검"
          role="group"
        >
          {leaks.length ? (
            <>
              <p>
                <strong>공유 전 점검: 가려지지 않은 것 {leaks.length}개</strong>{" "}
                — &apos;가릴 단어&apos;에 추가하거나 원래 기록을 고쳐 주세요.
              </p>
              <ul>
                {leaks.slice(0, 20).map((l) => (
                  <li key={`${l.kind}:${l.text}`}>
                    {l.kind}: {l.text}
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <p>
              <strong>공유 전 점검: 통과</strong> — 고객사·프로젝트·가릴 단어,
              링크·메일·전화번호·회사명이 남아 있지 않습니다. 그래도 공유 전에
              한 번 더 읽어 주세요.
            </p>
          )}
        </div>
      )}
      {report && (
        <>
          <div className="toolbar-row">
            <button type="button" className="primary" onClick={finalize}>
              이 내용으로 확정
            </button>
            <button
              type="button"
              onClick={() =>
                download(fileName(type, from, to), report.markdown)
              }
            >
              초안 .md 받기
            </button>
            <button
              type="button"
              onClick={() =>
                download(
                  fileName(type, from, to, undefined, "html"),
                  markdownToHtml(report.markdown, report.title),
                )
              }
            >
              초안 웹 페이지(.html) 받기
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
          <article
            className="report-preview"
            aria-label="리포트 미리보기(초안)"
          >
            <ReportBody title={report.title} sections={report.sections} draft />
          </article>
        </>
      )}
      <h3>확정본</h3>
      {snaps.length === 0 ? (
        <p className="subtle">아직 확정한 리포트가 없습니다.</p>
      ) : (
        <ul className="snapshot-list">
          {[...snaps]
            .sort((a, b) => b.finalizedAt.localeCompare(a.finalizedAt))
            .map((s) => (
              <li key={s.id}>
                <span>
                  {s.title} · v{s.version} · {s.finalizedAt.slice(0, 10)}
                </span>
                <span className="snapshot-actions">
                  <button type="button" onClick={() => setOpen(s)}>
                    보기
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      download(
                        fileName(s.type, s.fromMonth, s.toMonth, s.version),
                        s.markdown,
                      )
                    }
                  >
                    .md
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      download(
                        fileName(
                          s.type,
                          s.fromMonth,
                          s.toMonth,
                          s.version,
                          "html",
                        ),
                        markdownToHtml(s.markdown, s.title),
                      )
                    }
                  >
                    .html
                  </button>
                </span>
              </li>
            ))}
        </ul>
      )}
      {shown && (
        <article
          className="report-preview print-target"
          aria-label={`확정본 v${shown.version}`}
        >
          <p className="subtle">
            확정 {shown.finalizedAt.slice(0, 16).replace("T", " ")} UTC · v
            {shown.version} · 작성 규칙 {shown.builder} · 해시{" "}
            {shown.contentHash.slice(0, 12)}
          </p>
          <MarkdownView text={shown.markdown} />
          <div className="toolbar-row no-print">
            <button type="button" onClick={() => window.print()}>
              인쇄·PDF 저장
            </button>
            <button type="button" onClick={() => setOpen(null)}>
              닫기
            </button>
          </div>
        </article>
      )}
    </section>
  );
}

function ReportBody({
  title,
  sections,
  draft,
}: {
  title: string;
  sections: { key: string; heading: string; lines: string[] }[];
  draft?: boolean;
}) {
  return (
    <>
      <h3>
        {title}
        {draft ? " (초안)" : ""}
      </h3>
      {sections.map((s) => (
        <div key={s.key}>
          <h4>{s.heading}</h4>
          <ul>
            {s.lines.map((l, i) => (
              <li key={i} className={l.startsWith("미수집") ? "subtle" : ""}>
                {l}
              </li>
            ))}
          </ul>
        </div>
      ))}
    </>
  );
}

/** Renders the builder's own Markdown subset (#, ##, - ) as plain text. */
function MarkdownView({ text }: { text: string }) {
  const out: {
    title: string;
    sections: { key: string; heading: string; lines: string[] }[];
  } = { title: "", sections: [] };
  for (const l of text.split("\n")) {
    if (l.startsWith("## "))
      out.sections.push({
        key: String(out.sections.length),
        heading: l.slice(3),
        lines: [],
      });
    else if (l.startsWith("# ")) out.title = l.slice(2);
    else if (l.startsWith("- ") && out.sections.length)
      out.sections[out.sections.length - 1].lines.push(l.slice(2));
  }
  return <ReportBody title={out.title} sections={out.sections} />;
}
