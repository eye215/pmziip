"use client";

import { useEffect, useId, useMemo, useState } from "react";
import { session } from "../records/browser-store";
import type { RecordsState } from "../records/model";
import { loadContrib } from "../../lib/contrib/model";
import { loadSaved } from "../analytics/compare-panel";
import {
  portfolioChecklist,
  portfolioSteps,
  type StepKey,
} from "../../lib/portfolio/checklist";

const SHOW = 5;
const hint: Record<StepKey, string> = {
  record: "과제 편집에서 '문제'와 '개인 기여'를 적어 주세요",
  release:
    "상태를 '배포됨'으로 바꾸고 '배포 일시'·'바뀐 점'·'아쉬운 점'을 채워 주세요",
  evidence: "성과 → 개편 전후 비교에서 이 과제를 골라 승인해 주세요",
  role: "성과 → 개인 기여 기록에서 이 과제를 연결해 주세요",
};
const button: Record<StepKey, string> = {
  record: "과제 기록 채우기",
  release: "배포·회고 채우기",
  evidence: "전후 비교하러 가기",
  role: "기여 기록하러 가기",
};

/**
 * Home: how far each initiative is from being a portfolio case, and the one
 * next thing to fill. Reads records, approved comparisons and contribution
 * records only.
 */
export function PortfolioChecklist({
  state,
  go,
  openInitiative,
}: {
  state: RecordsState;
  go: (values: Record<string, string>) => void;
  openInitiative: (id: string) => void;
}) {
  const ids = useId();
  const [version, setVersion] = useState(0);
  const [all, setAll] = useState(false);
  useEffect(() => {
    const again = () => setVersion((v) => v + 1);
    window.addEventListener("pmzip:synced", again);
    window.addEventListener("pmzip:view", again);
    return () => {
      window.removeEventListener("pmzip:synced", again);
      window.removeEventListener("pmzip:view", again);
    };
  }, []);
  const list = useMemo(() => {
    void version;
    let contributed: string[] = [];
    try {
      contributed = loadContrib(window.localStorage, session).items.flatMap(
        (c) => c.initiativeIds,
      );
    } catch {
      contributed = [];
    }
    return portfolioChecklist({
      initiatives: state.initiatives,
      comparedIds: loadSaved().flatMap((c) =>
        c.initiativeId ? [c.initiativeId] : [],
      ),
      contributedIds: contributed,
    });
  }, [state, version]);

  const toPerf = (anchor: string) => {
    go({ tab: "perf" });
    setTimeout(
      () =>
        document
          .getElementById(anchor)
          ?.scrollIntoView({ behavior: "smooth", block: "start" }),
      60,
    );
  };
  const act = (id: string, step: StepKey) =>
    step === "record" || step === "release"
      ? openInitiative(id)
      : toPerf(step === "evidence" ? "perf-compare" : "perf-contrib");

  const rows = all ? list.rows : list.rows.slice(0, SHOW);
  return (
    <section className="panel portfolio-check" aria-labelledby={`${ids}-h`}>
      <div className="section-heading">
        <div>
          <h2 id={`${ids}-h`}>포트폴리오 진행</h2>
          <p>
            완성된 사례 {list.complete}개 / 과제 {list.total}개 — 과제 하나가
            4단계를 다 채우면 포트폴리오 사례 하나가 됩니다.
          </p>
        </div>
        <button
          type="button"
          className="primary"
          onClick={() => toPerf("perf-report")}
        >
          포트폴리오 문서 만들기
        </button>
      </div>
      {list.total === 0 ? (
        <div className="empty-state">
          <p>
            아직 과제가 없습니다. 올해 한 일 중 가장 자랑하고 싶은 것 하나를
            과제로 적는 데서 시작하세요.
          </p>
          <button type="button" onClick={() => go({ tab: "work" })}>
            과제 탭으로
          </button>
        </div>
      ) : (
        <ul className="case-list" aria-label="과제별 포트폴리오 진행">
          {rows.map((r) => (
            <li key={r.id}>
              <div className="case-head">
                <strong>{r.title}</strong>
                <span className="subtle">
                  {r.count}/{portfolioSteps.length}
                </span>
              </div>
              <ol className="case-steps" aria-label={`${r.title} 단계`}>
                {portfolioSteps.map((s) => (
                  <li key={s.key} className={r.done[s.key] ? "done" : "todo"}>
                    <span aria-hidden="true">{r.done[s.key] ? "✓" : "○"}</span>{" "}
                    {s.label}
                    <span className="sr-only">
                      {r.done[s.key] ? " 완료" : " 남음"}
                    </span>
                  </li>
                ))}
              </ol>
              {r.next ? (
                <div className="case-next">
                  <span>다음: {hint[r.next]}</span>
                  <button type="button" onClick={() => act(r.id, r.next!)}>
                    {button[r.next]}
                  </button>
                </div>
              ) : (
                <p className="case-next done">
                  사례 완성 — 포트폴리오 문서에 들어갑니다.
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
      {list.rows.length > SHOW && (
        <button type="button" onClick={() => setAll(!all)}>
          {all ? "접기" : `과제 ${list.rows.length - SHOW}개 더 보기`}
        </button>
      )}
    </section>
  );
}
