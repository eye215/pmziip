"use client";

import { useEffect, useId, useState } from "react";
import { session } from "../records/browser-store";
import { LineChart } from "../performance/charts";
import type { ImportMeta } from "../../lib/analytics/store";
import {
  computeKpis,
  relativeGrowth,
  toKpiSession,
  type Grain,
  type KpiResult,
  type KpiSession,
} from "../../lib/analytics/kpi";
import {
  computeRetention,
  RETENTION_DAYS,
  type RetentionResult,
} from "../../lib/analytics/retention";
import { analyticsStore } from "./browser";
import { addRun, loadRuns, type KpiRun } from "./kpi-runs";

const int = (n: number) => n.toLocaleString("ko-KR");
const pct = (v: number | null) =>
  v === null ? "N/A" : `${(v * 100).toFixed(1)}%`;
const signedPct = (v: number | null) =>
  v === null
    ? "N/A"
    : `${v > 0 ? "+" : v < 0 ? "−" : "±"}${Math.abs(v * 100).toFixed(1)}%`;
const num = (v: number | null, d = 2) => (v === null ? "N/A" : v.toFixed(d));
const grainLabel: Record<Grain, string> = {
  day: "일",
  week: "주",
  month: "월",
};
const dimLabel = {
  country: "국가",
  subsidiary: "법인",
  language: "언어",
  scenario: "시나리오",
} as const;

async function sessionsOf(m: ImportMeta): Promise<KpiSession[]> {
  const out: KpiSession[] = [];
  const kind = m.sourceKind === "coach_db" ? "coach_db" : "sessions";
  await (
    await analyticsStore()
  ).eachRow(m.id, (rows) => {
    for (const r of rows) {
      const s = toKpiSession(r, kind);
      if (s) out.push(s);
    }
  });
  return out;
}
function lastMonth() {
  const d = new Date();
  const first = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 1, 1));
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 0));
  return {
    from: first.toISOString().slice(0, 10),
    to: last.toISOString().slice(0, 10),
  };
}

/** Perf tab: growth and quality KPIs from normalized sessions (F49, F50). */
export function KpiPanel({ timeZone: projectZone }: { timeZone: string }) {
  const ids = useId();
  const [imports, setImports] = useState<ImportMeta[]>([]);
  const [importId, setImportId] = useState("");
  const [compareId, setCompareId] = useState("");
  const [range, setRange] = useState(lastMonth);
  const [grain, setGrain] = useState<Grain>("week");
  const [timeZone, setTimeZone] = useState(projectZone);
  const [excludeTest, setExcludeTest] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<KpiResult | null>(null);
  const [platform, setPlatform] = useState<KpiResult | null>(null);
  const [ret, setRet] = useState<RetentionResult | null>(null);
  const [dim, setDim] = useState<keyof typeof dimLabel>("country");
  const [runs, setRuns] = useState<KpiRun[]>(() =>
    typeof window === "undefined" ? [] : loadRuns(),
  );
  const [runName, setRunName] = useState("");
  const [message, setMessage] = useState("");

  useEffect(() => {
    const load = async () => {
      try {
        const list = (
          await (await analyticsStore()).listImports(session.workspaceId)
        ).filter(
          (m) =>
            (m.sourceKind === "sessions" || m.sourceKind === "coach_db") &&
            !m.supersededBy,
        );
        setImports(list);
        setImportId((cur) => cur || list[0]?.id || "");
      } catch {
        setImports([]);
      }
    };
    const t = setTimeout(() => void load(), 0);
    window.addEventListener("pmzip:analytics", load);
    return () => {
      clearTimeout(t);
      window.removeEventListener("pmzip:analytics", load);
    };
  }, []);

  async function run() {
    setError("");
    setMessage("");
    const m = imports.find((x) => x.id === importId);
    if (!m) return;
    setBusy(true);
    try {
      const params = {
        timeZone,
        grain,
        from: range.from,
        to: range.to,
        excludeTest,
      };
      const rows = await sessionsOf(m);
      setResult(computeKpis(rows, params));
      setRet(
        computeRetention(rows, {
          timeZone,
          from: range.from,
          to: range.to,
          excludeTest,
        }),
      );
      const c = imports.find((x) => x.id === compareId);
      setPlatform(c ? computeKpis(await sessionsOf(c), params) : null);
      setRunName(`${m.label.slice(0, 40)} ${range.from}~${range.to}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "계산하지 못했습니다.");
    } finally {
      setBusy(false);
    }
  }
  function approve() {
    if (!result) return;
    const m = imports.find((x) => x.id === importId)!;
    const c = imports.find((x) => x.id === compareId) ?? null;
    addRun({
      id: crypto.randomUUID(),
      name: runName.trim() || "KPI 분석",
      importId: m.id,
      importLabel: m.label,
      sourceKind: m.sourceKind === "coach_db" ? "coach_db" : "sessions",
      comparisonLabel: c?.label ?? null,
      approvedAt: new Date().toISOString(),
      result,
      retention: ret ?? undefined,
      platform: platform
        ? {
            sessions: platform.current.sessions,
            activeUsers: platform.current.activeUsers,
            sessionsGrowth: platform.growth.sessions,
            activeUsersGrowth: platform.growth.activeUsers,
          }
        : null,
    });
    setRuns(loadRuns());
    setMessage("승인했습니다. 보고서에는 승인된 결과만 쓰입니다.");
  }

  const r = result;
  return (
    <section className="panel" aria-labelledby={`${ids}-h`}>
      <h2 id={`${ids}-h`}>KPI 분석 · 성장과 품질</h2>
      <p className="subtle">
        정규화한 세션(필드 매핑 결과 또는 Coach DB)으로 계산합니다. 사용자 수는
        기간·구간마다 고유 사용자이며 더하지 않습니다. 신규는 &apos;관측 기간 내
        처음&apos;입니다. 분모가 0이거나 비교 기간 데이터가 없으면 N/A입니다.
        산식 kpi-1.
      </p>
      {imports.length === 0 ? (
        <p className="subtle">
          정규화된 세션이 없습니다. 설정 &gt; 데이터 소스에서 파일을 가져와 필드
          매핑을 하거나 Coach DB 세션을 집계해 주세요.
        </p>
      ) : (
        <>
          <div className="seg-form">
            <div className="field seg-source">
              <label htmlFor={`${ids}-i`}>분석할 데이터</label>
              <select
                id={`${ids}-i`}
                value={importId}
                onChange={(e) => setImportId(e.target.value)}
              >
                {imports.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label} ({int(m.rows)}세션)
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor={`${ids}-f`}>시작일</label>
              <input
                id={`${ids}-f`}
                type="date"
                value={range.from}
                onChange={(e) => setRange({ ...range, from: e.target.value })}
              />
            </div>
            <div className="field">
              <label htmlFor={`${ids}-t`}>끝일</label>
              <input
                id={`${ids}-t`}
                type="date"
                value={range.to}
                onChange={(e) => setRange({ ...range, to: e.target.value })}
              />
            </div>
            <div className="field">
              <label htmlFor={`${ids}-z`}>기준 시간대</label>
              <select
                id={`${ids}-z`}
                value={timeZone}
                onChange={(e) => setTimeZone(e.target.value)}
              >
                {[...new Set([projectZone, "UTC", "Asia/Seoul"])].map((z) => (
                  <option key={z} value={z}>
                    {z}
                  </option>
                ))}
              </select>
            </div>
            <div className="field seg-source">
              <label htmlFor={`${ids}-c`}>
                비교 서비스·플랫폼 (같은 단위일 때만)
              </label>
              <select
                id={`${ids}-c`}
                value={compareId}
                onChange={(e) => setCompareId(e.target.value)}
              >
                <option value="">없음</option>
                {imports
                  .filter((m) => m.id !== importId)
                  .map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label}
                    </option>
                  ))}
              </select>
            </div>
          </div>
          <div className="status-chips" role="group" aria-label="구간 단위">
            {(["day", "week", "month"] as Grain[]).map((g) => (
              <button
                key={g}
                type="button"
                aria-pressed={grain === g}
                onClick={() => setGrain(g)}
              >
                {grainLabel[g]}별
              </button>
            ))}
            <label className="check chip-toggle">
              <input
                type="checkbox"
                checked={excludeTest}
                onChange={(e) => setExcludeTest(e.target.checked)}
              />
              테스트 사용자 제외
            </label>
          </div>
          <div className="actions">
            <button
              type="button"
              className="primary"
              disabled={busy || !importId}
              onClick={() => void run()}
            >
              {busy ? "계산 중…" : "계산"}
            </button>
          </div>
        </>
      )}
      {error && (
        <p role="alert" className="error-box">
          {error}
        </p>
      )}
      {r && (
        <div className="kpi-result">
          <p className="subtle">
            관측 데이터 {r.observedFrom ?? "-"} ~ {r.observedTo ?? "-"} · 비교
            기간 {r.previous.from} ~ {r.previous.to}
            {r.previous.covered ? "" : " (관측 범위 밖 → 성장률 N/A)"}
            {r.excludedTest
              ? ` · 테스트 사용자 세션 ${int(r.excludedTest)}개 제외`
              : ""}
          </p>
          <dl className="report-summary" aria-label="성장 요약">
            <div>
              <dt>활성 사용자</dt>
              <dd>{int(r.current.activeUsers)}</dd>
              <span className="subtle">
                이전 대비 {signedPct(r.growth.activeUsers)}
              </span>
            </div>
            <div>
              <dt>이용 건수(세션)</dt>
              <dd>{int(r.current.sessions)}</dd>
              <span className="subtle">
                이전 대비 {signedPct(r.growth.sessions)}
              </span>
            </div>
            <div>
              <dt>신규 사용자(관측 기간 내)</dt>
              <dd>{int(r.current.newUsers)}</dd>
              <span className="subtle">
                이전 대비 {signedPct(r.growth.newUsers)}
              </span>
            </div>
            <div>
              <dt>사용자당 이용</dt>
              <dd>{num(r.current.sessionsPerUser)}</dd>
            </div>
          </dl>
          {platform && (
            <p className="notice">
              비교 대상 대비: 이용 건수 비중{" "}
              {pct(
                platform.current.sessions
                  ? r.current.sessions / platform.current.sessions
                  : null,
              )}{" "}
              · 상대 성장(세션, %p){" "}
              {signedPct(
                relativeGrowth(r.growth.sessions, platform.growth.sessions),
              )}{" "}
              · 상대 성장(활성 사용자, %p){" "}
              {signedPct(
                relativeGrowth(
                  r.growth.activeUsers,
                  platform.growth.activeUsers,
                ),
              )}
            </p>
          )}
          {r.buckets.length > 0 && (
            <LineChart
              title={`${grainLabel[grain]}별 활성 사용자`}
              points={r.buckets.map((b) => ({
                label: b.bucket,
                value: b.activeUsers,
              }))}
              format={(v) => int(Math.round(v))}
              short={(l) => (l.length > 7 ? l.slice(5) : l.slice(2))}
            />
          )}
          <div className="table-scroll">
            <table className="seg-table" aria-label="구간별 성장">
              <thead>
                <tr>
                  <th scope="col">구간</th>
                  <th scope="col">활성 사용자</th>
                  <th scope="col">세션</th>
                  <th scope="col">신규</th>
                  <th scope="col">누적 사용자</th>
                  <th scope="col">이전 구간 대비</th>
                </tr>
              </thead>
              <tbody>
                {r.buckets.map((b) => (
                  <tr key={b.bucket}>
                    <td>{b.bucket}</td>
                    <td>{int(b.activeUsers)}</td>
                    <td>{int(b.sessions)}</td>
                    <td>{int(b.newUsers)}</td>
                    <td>{int(b.cumulativeUsers)}</td>
                    <td>{signedPct(b.activeUsersGrowth)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <h3>품질</h3>
          <dl className="report-summary" aria-label="품질 요약">
            <div>
              <dt>시작 / 완료 / 미완료</dt>
              <dd>
                {int(r.quality.started)} / {int(r.quality.completed)} /{" "}
                {int(r.quality.incomplete)}
              </dd>
            </div>
            <div>
              <dt>세션 완료율</dt>
              <dd>{pct(r.quality.sessionCompletionRate)}</dd>
            </div>
            <div>
              <dt>사용자 완료율</dt>
              <dd>{pct(r.quality.userCompletionRate)}</dd>
            </div>
            <div>
              <dt>평균 점수 (중앙값)</dt>
              <dd>
                {num(r.quality.scoreAvg)} ({num(r.quality.scoreMedian)})
              </dd>
              <span className="subtle">
                점수 있는 세션 {int(r.quality.scoreCount)}
              </span>
            </div>
            <div>
              <dt>소요 시간 중앙값</dt>
              <dd>
                {r.quality.durationMedianSec === null
                  ? "N/A"
                  : `${(r.quality.durationMedianSec / 60).toFixed(1)}분`}
              </dd>
              <span className="subtle">
                {r.quality.durationCount
                  ? `완료 시각 있는 ${int(r.quality.durationCount)}건`
                  : "실제 완료 시각 없음"}
              </span>
            </div>
          </dl>
          {r.quality.scoreDistribution.length > 0 && (
            <ul className="score-dist" aria-label="점수 분포">
              {r.quality.scoreDistribution.map((d) => (
                <li key={d.value}>
                  <span>{d.value}점</span>
                  <span className="fn-track">
                    <span
                      className="fn-bar st-impact"
                      style={{
                        width: `${(d.count / r.quality.scoreCount) * 100}%`,
                      }}
                    />
                  </span>
                  <b>{int(d.count)}</b>
                </li>
              ))}
            </ul>
          )}
          <div className="status-chips" role="group" aria-label="차원">
            {(Object.keys(dimLabel) as (keyof typeof dimLabel)[]).map((k) => (
              <button
                key={k}
                type="button"
                aria-pressed={dim === k}
                onClick={() => setDim(k)}
              >
                {dimLabel[k]}별
              </button>
            ))}
          </div>
          <div className="table-scroll">
            <table
              className="seg-table"
              aria-label={`${dimLabel[dim]}별 완료율`}
            >
              <thead>
                <tr>
                  <th scope="col">{dimLabel[dim]}</th>
                  <th scope="col">세션</th>
                  <th scope="col">완료</th>
                  <th scope="col">완료율</th>
                  <th scope="col">사용자</th>
                </tr>
              </thead>
              <tbody>
                {r.dims[dim].slice(0, 50).map((d) => (
                  <tr key={d.key}>
                    <td>{d.key}</td>
                    <td>{int(d.sessions)}</td>
                    <td>{int(d.completed)}</td>
                    <td>{pct(d.rate)}</td>
                    <td>{int(d.users)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {ret && <RetentionView r={ret} />}
          <div className="seg-form">
            <div className="field seg-source">
              <label htmlFor={`${ids}-n`}>승인 이름</label>
              <input
                id={`${ids}-n`}
                value={runName}
                maxLength={100}
                onChange={(e) => setRunName(e.target.value)}
              />
            </div>
          </div>
          <div className="actions">
            <button type="button" className="primary commit" onClick={approve}>
              이 결과 승인
            </button>
          </div>
        </div>
      )}
      {message && (
        <p role="status" className="notice">
          {message}
        </p>
      )}
      {runs.length > 0 && (
        <details>
          <summary>승인된 KPI 결과 {runs.length}개</summary>
          <ul className="rule-list">
            {[...runs].reverse().map((x) => (
              <li key={x.id}>
                <span>
                  {x.name} · 활성 {int(x.result.current.activeUsers)} · 세션{" "}
                  {int(x.result.current.sessions)} · 완료율{" "}
                  {pct(x.result.quality.sessionCompletionRate)} · 승인{" "}
                  {x.approvedAt.slice(0, 10)}
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}

const rateText = (x: { rate: number | null } | null) =>
  !x || x.rate === null ? "미집계" : `${(x.rate * 100).toFixed(1)}%`;

function RetentionView({ r }: { r: RetentionResult }) {
  const offsets = r.cohorts[0]?.cells.length ?? 0;
  const shownCohorts = r.cohorts.filter((c) => c.size > 0);
  const hiddenCohorts = r.cohorts.length - shownCohorts.length;
  const maxUsers = Math.max(1, ...r.usageDistribution.map((d) => d.users));
  return (
    <section className="retention" aria-label="재이용·리텐션">
      <h3>재이용·리텐션</h3>
      <p className="subtle">
        최초 이용은 &apos;관측 기간 내 첫 이용&apos;입니다
        {r.dataStartsLate
          ? `(데이터가 ${r.observedFrom}부터라 실제 첫 이용은 더 이를 수 있음)`
          : ""}
        . N일 뒤가 아직 관측되지 않은 사용자는 분모에서 빼며, 남는 사용자가
        없으면 &apos;미집계&apos;입니다. 산식 {r.version}.
      </p>
      <dl className="report-summary" aria-label="재이용 요약">
        <div>
          <dt>2회 이상 이용</dt>
          <dd>{rateText(r.repeatSessions)}</dd>
        </div>
        <div>
          <dt>서로 다른 날 이용</dt>
          <dd>{rateText(r.repeatDays)}</dd>
          <span className="subtle">
            같은 날만 반복 {int(r.sameDayOnlyRepeat)}명
          </span>
        </div>
        <div>
          <dt>2회 이상 완료</dt>
          <dd>{rateText(r.repeatCompletions)}</dd>
        </div>
        <div>
          <dt>재이용 간격 중앙값</dt>
          <dd>
            {r.reuseIntervalMedianDays === null
              ? "N/A"
              : `${r.reuseIntervalMedianDays}일`}
          </dd>
        </div>
        <div>
          <dt>사용자당 시나리오 (완료)</dt>
          <dd>
            {r.scenariosPerUser === null
              ? "N/A"
              : r.scenariosPerUser.toFixed(2)}{" "}
            (
            {r.completedScenariosPerUser === null
              ? "N/A"
              : r.completedScenariosPerUser.toFixed(2)}
            )
          </dd>
        </div>
      </dl>
      <div className="table-scroll">
        <table className="seg-table" aria-label="D-N 리텐션">
          <thead>
            <tr>
              <th scope="col">기준</th>
              <th scope="col">정확히 N일 후</th>
              <th scope="col">N일 이내 누적</th>
              <th scope="col">분모(관측된 사용자)</th>
            </tr>
          </thead>
          <tbody>
            {RETENTION_DAYS.map((d) => (
              <tr key={d}>
                <td>D{d}</td>
                <td>{rateText(r.dExact[d])}</td>
                <td>{rateText(r.dWithin[d])}</td>
                <td>{int(r.dExact[d].denominator)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="rule-list" aria-label="익월 재이용">
        {r.nextMonth.map((m) => (
          <li key={m.month}>
            <span>
              {m.month} 이용자 중 다음 달 재이용 {rateText(m.rate)}
              {m.rate
                ? ` (${int(m.rate.numerator)}/${int(m.rate.denominator)})`
                : ""}
            </span>
          </li>
        ))}
      </ul>
      {shownCohorts.length > 0 && (
        <p className="subtle cohort-help">
          <b>월별 신규 코호트</b> — 처음 이용한 달(첫 이용 월)별로 사용자를
          묶고, 그 사용자 중 몇 %가 M+1(다음 달), M+2(두 달 뒤)… 에 다시
          이용했는지 봅니다. M+0은 첫 달이라 항상 100%입니다. “–”는 아직 그 달이
          끝나지 않았거나 데이터 기간 밖이라 셀 수 없는 칸입니다.
          {hiddenCohorts > 0
            ? ` 사용자가 0명인 달 ${hiddenCohorts}개는 숨겼습니다.`
            : ""}
        </p>
      )}
      {shownCohorts.length > 0 && (
        <div className="table-scroll">
          <table
            className="seg-table cohort"
            aria-label="월별 신규 코호트 리텐션"
          >
            <thead>
              <tr>
                <th scope="col">첫 이용 월</th>
                <th scope="col">사용자</th>
                {Array.from({ length: offsets }, (_, k) => (
                  <th key={k} scope="col">
                    M+{k}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {shownCohorts.map((c) => (
                <tr key={c.month}>
                  <td>{c.month}</td>
                  <td>{int(c.size)}</td>
                  {c.cells.map((v, k) => (
                    <td
                      key={k}
                      className={v === null ? "cell-na" : "cell-v"}
                      style={
                        v === null
                          ? undefined
                          : { ["--v" as string]: String(v) }
                      }
                    >
                      {v === null ? (
                        <span aria-label="미집계">–</span>
                      ) : (
                        `${Math.round(v * 100)}%`
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <ul className="score-dist" aria-label="이용 횟수별 사용자">
        {r.usageDistribution.map((d) => (
          <li key={d.bucket}>
            <span>{d.bucket}</span>
            <span className="fn-track">
              <span
                className="fn-bar st-collect"
                style={{ width: `${(d.users / maxUsers) * 100}%` }}
              />
            </span>
            <b>{int(d.users)}</b>
          </li>
        ))}
      </ul>
    </section>
  );
}
