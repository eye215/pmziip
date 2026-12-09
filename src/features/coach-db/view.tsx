"use client";

import {
  fileSetWarnings,
  unknownCountryMonths,
} from "../../lib/coach-db/files-check";
import { useEffect, useId, useState } from "react";
import { session } from "../records/browser-store";
import { LineChart } from "../performance/charts";
import { loadCoachDb, type CoachDbStore } from "./store";

const int = (n: number) => n.toLocaleString("ko-KR");
const pct = (v: number | null) => (v === null ? "N/A" : `${v.toFixed(1)}%`);
const read = () => {
  try {
    return loadCoachDb(window.localStorage, session);
  } catch {
    return null;
  }
};

/** Perf tab: DB-session metrics by month (separate from GA; never mixed). */
export function CoachDbView() {
  const ids = useId();
  const [s, setS] = useState<CoachDbStore | null>(read);
  const [month, setMonth] = useState("");
  useEffect(() => {
    const again = () => setS(read());
    window.addEventListener("pmzip:view", again);
    window.addEventListener("storage", again);
    window.addEventListener("pmzip:synced", again);
    return () => {
      window.removeEventListener("pmzip:synced", again);
      window.removeEventListener("pmzip:view", again);
      window.removeEventListener("storage", again);
    };
  }, []);
  if (!s) return null;
  const months = s.global.map((g) => g.year_month);
  const pick = months.includes(month) ? month : (months.at(-1) ?? "");
  const countries = s.country
    .filter((c) => c.year_month === pick)
    .sort(
      (a, b) =>
        b.entries - a.entries || a.country_code.localeCompare(b.country_code),
    );
  return (
    <section className="panel" aria-labelledby={`${ids}-h`}>
      <h2 id={`${ids}-h`}>Galaxy Coach 이용 · DB 세션 기준</h2>
      <p className="subtle">
        V1(Stage)·V2(Sales) 세션을 맞춘 값입니다. GA 이벤트 기준 숫자와 정의가
        달라 합치지 않습니다. 월은 진입 일시 기준({s.config.timeZone}), 완료율 =
        전체 완료 건수 ÷ 전체 진입 건수. 마지막 집계{" "}
        {s.generatedAt.slice(0, 10)}.
      </p>
      <CoverageHint s={s} />
      <LineChart
        title="월별 세션 완료율"
        points={s.global.map((g) => ({
          label: g.year_month,
          value: g.session_completion_rate,
        }))}
        format={(v) => `${v.toFixed(1)}%`}
        percent
        short={(l) => `${l.slice(2, 4)}.${Number(l.slice(5))}`}
      />
      <div className="table-scroll">
        <table className="seg-table" aria-label="월별 전체">
          <thead>
            <tr>
              <th scope="col">월</th>
              <th scope="col">진입 건수</th>
              <th scope="col">완료 건수</th>
              <th scope="col">세션 완료율</th>
              <th scope="col">진입 사용자</th>
              <th scope="col">사용자 완료율</th>
              <th scope="col">V1 / V2 진입</th>
            </tr>
          </thead>
          <tbody>
            {s.global.map((g) => {
              const v = (k: "V1" | "V2") =>
                s.version.find(
                  (x) => x.year_month === g.year_month && x.version === k,
                )?.entries ?? 0;
              return (
                <tr key={g.year_month}>
                  <td>{g.year_month}</td>
                  <td>{int(g.entries)}</td>
                  <td>{int(g.completions)}</td>
                  <td>{pct(g.session_completion_rate)}</td>
                  <td>{int(g.entry_users)}</td>
                  <td>{pct(g.user_completion_rate)}</td>
                  <td>
                    {int(v("V1"))} / {int(v("V2"))}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="field">
        <label htmlFor={`${ids}-m`}>국가별 보기 월</label>
        <select
          id={`${ids}-m`}
          value={pick}
          onChange={(e) => setMonth(e.target.value)}
        >
          {months.map((m) => (
            <option key={m} value={m}>
              {m}
            </option>
          ))}
        </select>
      </div>
      <div className="table-scroll">
        <table className="seg-table" aria-label={`${pick} 국가별`}>
          <thead>
            <tr>
              <th scope="col">국가</th>
              <th scope="col">진입 건수</th>
              <th scope="col">완료 건수</th>
              <th scope="col">세션 완료율</th>
              <th scope="col">진입 사용자</th>
              <th scope="col">사용자 완료율</th>
            </tr>
          </thead>
          <tbody>
            {countries.map((c) => (
              <tr key={c.country_code}>
                <td>
                  {c.country_code === "UNKNOWN" ? "미확인" : c.country_code}
                </td>
                <td>{int(c.entries)}</td>
                <td>{int(c.completions)}</td>
                <td>{pct(c.session_completion_rate)}</td>
                <td>{int(c.entry_users)}</td>
                <td>{pct(c.user_completion_rate)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/**
 * Says plainly why months may be missing: no V2 (Sales) rows at all, and
 * whether the sales_infos file was part of this run or its rows were
 * dropped by a quality check. Uses only the stored summary (no user ids).
 */
function CoverageHint({ s }: { s: CoachDbStore }) {
  const fileNotes = fileSetWarnings(s.files.map((f) => f.name));
  const unknown = unknownCountryMonths(s.country);
  return (
    <>
      {fileNotes.map((w) => (
        <div key={w} className="source-todo" role="note">
          <b>확인 필요</b> {w} 지금 결과는 고른 파일만으로 계산했습니다.
        </div>
      ))}
      {unknown.length > 0 && (
        <div className="source-todo" role="note">
          <b>확인 필요</b> 국가를 모르는 세션이 절반 이상인 달:{" "}
          {unknown.map((u) => `${u.month}(${u.unknown}/${u.total})`).join(", ")}
          . users 파일을 세션 파일보다 먼저 내보냈다면 최근 가입자가 빠져
          &quot;미확인&quot;으로 보입니다. 세션 파일과 같은 날 내보낸 users
          파일로 다시 집계해 주세요.
        </div>
      )}
      <V2Hint s={s} />
    </>
  );
}
function V2Hint({ s }: { s: CoachDbStore }) {
  const v2 = s.version
    .filter((x) => x.version === "V2")
    .reduce((n, x) => n + x.entries, 0);
  const span = (v: "V1" | "V2") =>
    s.quality.find((q) => q.check === `${v} 최초·최종 생성 일시`)?.detail;
  const first = s.global[0]?.year_month;
  const last = s.global.at(-1)?.year_month;
  if (v2 > 0) return null;
  const salesFile = s.files.find((f) => /sales[_-]?infos?/i.test(f.name));
  const dropped = s.quality.filter(
    (q) =>
      q.collection === "sales_infos" &&
      q.count > 0 &&
      !q.check.includes("최초·최종"),
  );
  return (
    <div className="source-todo" role="note">
      <b>확인 필요</b> V2(Sales) 세션이 0건이라 {first ?? "-"} ~ {last ?? "-"}만
      보입니다(V1 {span("V1") ?? "데이터 없음"}).{" "}
      {!salesFile ? (
        <>
          이번 집계에 sales_infos 파일이 없었습니다. 설정 → Galaxy Coach DB 세션
          가져오기에서 voice_sessions·stage_infos·users와 함께{" "}
          <b>sales_infos</b> JSON도 골라 다시 집계해 주세요. 파일 이름에
          “sales_infos”가 들어가야 V2로 인식합니다.
        </>
      ) : dropped.length ? (
        <>
          {salesFile.name}({salesFile.docs.toLocaleString("ko-KR")}건)은
          읽었지만 다음 이유로 집계에서 빠졌습니다:{" "}
          {dropped
            .map(
              (q) =>
                `${q.check} ${q.count.toLocaleString("ko-KR")}건(${q.detail})`,
            )
            .join(", ")}
          . 이 항목 이름과 건수를 알려 주시면 필드 구조를 맞추겠습니다.
        </>
      ) : (
        <>
          {salesFile.name}({salesFile.docs.toLocaleString("ko-KR")}건)을
          읽었지만 세션이 없습니다. 파일이 비어 있거나 다른 컬렉션일 수
          있습니다.
        </>
      )}
    </div>
  );
}
