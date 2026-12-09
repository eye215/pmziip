"use client";

import { useEffect, useId, useState } from "react";
import { z } from "zod";
import { session } from "../records/browser-store";
import type { RecordsState } from "../records/model";
import { dayIn } from "../records/case-study";
import type { ImportMeta } from "../../lib/analytics/store";
import { toKpiSession, type KpiSession } from "../../lib/analytics/kpi";
import { compareRelease, type Comparison } from "../../lib/analytics/compare";
import { analyticsStore } from "./browser";
import { COMPARE_PICK } from "../../lib/portfolio/auto";

const int = (n: number) => n.toLocaleString("ko-KR");
const pp = (v: number | null) =>
  v === null
    ? "N/A"
    : `${v > 0 ? "+" : v < 0 ? "−" : "±"}${Math.abs(v * 100).toFixed(1)}%p`;
const pctChange = (v: number | null) =>
  v === null
    ? "N/A"
    : `${v > 0 ? "+" : v < 0 ? "−" : "±"}${Math.abs(v * 100).toFixed(1)}%`;
const show = (v: number | null, kind: string) =>
  v === null
    ? "N/A"
    : kind === "rate"
      ? `${(v * 100).toFixed(1)}%`
      : kind === "score"
        ? v.toFixed(2)
        : int(v);

const savedSchema = z.array(
  z
    .object({
      id: z.uuid(),
      initiativeId: z.string().max(80).nullable(),
      title: z.string().max(200),
      importLabel: z.string().max(300),
      approvedAt: z.iso.datetime({ offset: true }),
      result: z.custom<Comparison>(
        (v) => typeof v === "object" && v !== null && "version" in v,
      ),
    })
    .strict(),
);
type Saved = z.infer<typeof savedSchema>[number];
export const comparisonsKey = () =>
  `pmzip:comparisons:v1:${session.ownerId}:${session.workspaceId}`;
export function loadSaved(): Saved[] {
  try {
    const raw = window.localStorage.getItem(comparisonsKey());
    return raw ? savedSchema.parse(JSON.parse(raw)) : [];
  } catch {
    return [];
  }
}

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

/** Perf tab: before/after comparison tied to a released initiative (F52). */
export function ComparePanel({ state }: { state: RecordsState }) {
  const ids = useId();
  const zone = state.workspace.projects[0]?.timezone || "Asia/Seoul";
  const released = state.initiatives.filter(
    (w) => w.releasedAt && !w.mergedInto,
  );
  const [imports, setImports] = useState<ImportMeta[]>([]);
  const [importId, setImportId] = useState("");
  const [platformId, setPlatformId] = useState("");
  const [initiativeId, setInitiativeId] = useState("");
  const [releaseDate, setReleaseDate] = useState("");
  const [beforeDays, setBeforeDays] = useState(28);
  const [afterDays, setAfterDays] = useState(28);
  const [stab, setStab] = useState(0);
  const [countries, setCountries] = useState("");
  const [timeZone, setTimeZone] = useState(zone);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<Comparison | null>(null);
  const [saved, setSaved] = useState<Saved[]>(() =>
    typeof window === "undefined" ? [] : loadSaved(),
  );
  const [message, setMessage] = useState("");
  const [autoRun, setAutoRun] = useState(false);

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
        setImportId((c) => c || list[0]?.id || "");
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

  // Opened from the home checklist: preselect that initiative and its
  // release day once, then calculate as soon as data is listed. Approval
  // stays a separate, manual step.
  useEffect(() => {
    const t = setTimeout(() => {
      let id: string | null = null;
      try {
        id = window.sessionStorage.getItem(COMPARE_PICK);
        window.sessionStorage.removeItem(COMPARE_PICK);
      } catch {
        id = null;
      }
      const w = released.find((x) => x.id === id);
      if (!w?.releasedAt) return;
      const proj = state.workspace.projects.find((p) => p.id === w.projectId);
      setInitiativeId(w.id);
      setReleaseDate(dayIn(w.releasedAt, proj?.timezone ?? zone));
      setAutoRun(true);
    }, 0);
    return () => clearTimeout(t);
    // Read once when the panel opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (!autoRun || !importId || !releaseDate) return;
    const t = setTimeout(() => {
      setAutoRun(false);
      void run();
    }, 0);
    return () => clearTimeout(t);
    // run reads the current form values.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoRun, importId, releaseDate]);

  async function run() {
    setError("");
    setMessage("");
    const m = imports.find((x) => x.id === importId);
    if (!m) return;
    setBusy(true);
    try {
      const pl = imports.find((x) => x.id === platformId);
      setResult(
        compareRelease(
          await sessionsOf(m),
          {
            releaseDate,
            beforeDays,
            afterDays,
            stabilizationDays: stab,
            timeZone,
            excludeTest: true,
            countries: countries
              .split(/[,\s]+/)
              .map((c) => c.trim().toUpperCase())
              .filter(Boolean),
          },
          pl ? await sessionsOf(pl) : undefined,
        ),
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "비교하지 못했습니다.");
    } finally {
      setBusy(false);
    }
  }
  function approve() {
    if (!result) return;
    const w = released.find((x) => x.id === initiativeId);
    const m = imports.find((x) => x.id === importId)!;
    const next = [
      ...loadSaved(),
      {
        id: crypto.randomUUID(),
        initiativeId: w?.id ?? null,
        title: w?.title ?? `배포 ${releaseDate}`,
        importLabel: m.label,
        approvedAt: new Date().toISOString(),
        result,
      },
    ];
    window.localStorage.setItem(
      comparisonsKey(),
      JSON.stringify(savedSchema.parse(next)),
    );
    setSaved(next);
    setMessage("비교 결과를 승인했습니다.");
  }

  const r = result;
  return (
    <section id="perf-compare" className="panel" aria-labelledby={`${ids}-h`}>
      <h2 id={`${ids}-h`}>개편 전후 비교</h2>
      <p className="subtle">
        배포일을 기준으로 개편 전·후 같은 길이의 기간을 비교합니다. 배포일과
        안정화 기간은 빼고, 관측 범위가 모자라거나 집계 단위·스키마가 바뀌면
        &apos;비교 불가&apos;로 둡니다. 결과는 관찰된 변화이며 개편 때문이라고
        단정하지 않습니다. 산식 compare-1.
      </p>
      {imports.length === 0 ? (
        <p className="subtle">
          정규화된 세션이 없습니다. 먼저 데이터를 가져와 정규화해 주세요.
        </p>
      ) : (
        <>
          <div className="seg-form">
            <div className="field seg-source">
              <label htmlFor={`${ids}-w`}>
                연결할 과제 (배포 일시가 있는 과제)
              </label>
              <select
                id={`${ids}-w`}
                value={initiativeId}
                onChange={(e) => {
                  setInitiativeId(e.target.value);
                  const w = released.find((x) => x.id === e.target.value);
                  const proj = state.workspace.projects.find(
                    (p) => p.id === w?.projectId,
                  );
                  if (w?.releasedAt)
                    setReleaseDate(dayIn(w.releasedAt, proj?.timezone ?? zone));
                }}
              >
                <option value="">직접 날짜 입력</option>
                {released.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.title}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor={`${ids}-d`}>배포일</label>
              <input
                id={`${ids}-d`}
                type="date"
                value={releaseDate}
                onChange={(e) => setReleaseDate(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor={`${ids}-b`}>개편 전 기간(일)</label>
              <input
                id={`${ids}-b`}
                type="number"
                min={1}
                max={365}
                value={beforeDays}
                onChange={(e) => setBeforeDays(Number(e.target.value))}
              />
            </div>
            <div className="field">
              <label htmlFor={`${ids}-s`}>안정화 기간(일, 제외)</label>
              <input
                id={`${ids}-s`}
                type="number"
                min={0}
                max={90}
                value={stab}
                onChange={(e) => setStab(Number(e.target.value))}
              />
            </div>
            <div className="field">
              <label htmlFor={`${ids}-a`}>개편 후 기간(일)</label>
              <input
                id={`${ids}-a`}
                type="number"
                min={1}
                max={365}
                value={afterDays}
                onChange={(e) => setAfterDays(Number(e.target.value))}
              />
            </div>
            <div className="field">
              <label htmlFor={`${ids}-z`}>기준 시간대</label>
              <select
                id={`${ids}-z`}
                value={timeZone}
                onChange={(e) => setTimeZone(e.target.value)}
              >
                {[...new Set([zone, "UTC", "Asia/Seoul"])].map((z) => (
                  <option key={z} value={z}>
                    {z}
                  </option>
                ))}
              </select>
            </div>
            <div className="field seg-source">
              <label htmlFor={`${ids}-i`}>데이터</label>
              <select
                id={`${ids}-i`}
                value={importId}
                onChange={(e) => setImportId(e.target.value)}
              >
                {imports.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor={`${ids}-c`}>대상 국가(쉼표, 비우면 전체)</label>
              <input
                id={`${ids}-c`}
                value={countries}
                onChange={(e) => setCountries(e.target.value)}
              />
            </div>
            <div className="field seg-source">
              <label htmlFor={`${ids}-p`}>
                비교 서비스·플랫폼 (같은 단위일 때만)
              </label>
              <select
                id={`${ids}-p`}
                value={platformId}
                onChange={(e) => setPlatformId(e.target.value)}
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
          <div className="actions">
            <button
              type="button"
              className="primary"
              disabled={busy || !releaseDate}
              onClick={() => void run()}
            >
              {busy ? "비교 중…" : "비교"}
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
            개편 전 {r.before.from} ~ {r.before.to} ({r.before.days}일) · 개편
            후 {r.after.from} ~ {r.after.to} ({r.after.days}일)
          </p>
          {!r.comparable && (
            <div className="error-box" role="alert">
              <strong>비교 불가</strong>
              <ul>
                {r.reasons.map((x) => (
                  <li key={x}>{x}</li>
                ))}
              </ul>
            </div>
          )}
          <div className="table-scroll">
            <table className="seg-table" aria-label="개편 전후 지표">
              <thead>
                <tr>
                  <th scope="col">지표</th>
                  <th scope="col">개편 전</th>
                  <th scope="col">개편 후</th>
                  <th scope="col">증감</th>
                  <th scope="col">증가율</th>
                  <th scope="col">배수</th>
                  <th scope="col">월평균 전→후</th>
                </tr>
              </thead>
              <tbody>
                {r.metrics.map((m) => (
                  <tr key={m.key}>
                    <td>{m.label}</td>
                    <td>{show(m.before, m.kind)}</td>
                    <td>{show(m.after, m.kind)}</td>
                    <td>
                      {m.diff === null
                        ? "N/A"
                        : m.kind === "rate"
                          ? pp(m.diff)
                          : m.kind === "score"
                            ? `${m.diff >= 0 ? "+" : ""}${m.diff.toFixed(2)}`
                            : `${m.diff >= 0 ? "+" : ""}${int(m.diff)}`}
                    </td>
                    <td>{m.kind === "rate" ? "-" : pctChange(m.change)}</td>
                    <td>
                      {m.kind === "count"
                        ? m.multiple === null
                          ? "N/A"
                          : `${m.multiple.toFixed(2)}배`
                        : "-"}
                    </td>
                    <td>
                      {m.kind === "count" &&
                      m.beforePerMonth !== null &&
                      m.afterPerMonth !== null
                        ? `${int(Math.round(m.beforePerMonth))} → ${int(Math.round(m.afterPerMonth))}`
                        : "-"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {r.platform && (
            <p className="notice">
              비교 대상 세션 {pctChange(r.platform.sessionsChange)}, 활성 사용자{" "}
              {pctChange(r.platform.usersChange)} → 상대 성장 세션{" "}
              {pp(r.relative?.sessions ?? null)}, 활성 사용자{" "}
              {pp(r.relative?.activeUsers ?? null)}
            </p>
          )}
          <div className="table-scroll">
            <table className="seg-table" aria-label="주별 추이">
              <thead>
                <tr>
                  <th scope="col">주(월요일)</th>
                  <th scope="col">구분</th>
                  <th scope="col">세션</th>
                  <th scope="col">완료율</th>
                </tr>
              </thead>
              <tbody>
                {r.weekly.map((w) => (
                  <tr
                    key={w.week}
                    className={
                      w.phase === "release" ? "row-release" : undefined
                    }
                  >
                    <td>{w.week}</td>
                    <td>
                      {
                        {
                          before: "개편 전",
                          after: "개편 후",
                          release: "배포 주",
                          other: "안정화 포함",
                        }[w.phase]
                      }
                    </td>
                    <td>{int(w.sessions)}</td>
                    <td>
                      {w.completionRate === null
                        ? "N/A"
                        : `${(w.completionRate * 100).toFixed(1)}%`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="actions">
            <button type="button" className="primary commit" onClick={approve}>
              비교 결과 승인
            </button>
          </div>
        </div>
      )}
      {message && (
        <p role="status" className="notice">
          {message}
        </p>
      )}
      {saved.length > 0 && (
        <details>
          <summary>승인된 비교 {saved.length}개</summary>
          <ul className="rule-list">
            {[...saved].reverse().map((x) => (
              <li key={x.id}>
                <span>
                  {x.title} · 배포 {x.result.params.releaseDate} ·{" "}
                  {x.result.comparable ? "비교 가능" : "비교 불가"} · 승인{" "}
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
