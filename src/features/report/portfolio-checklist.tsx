"use client";

import { useEffect, useId, useMemo, useState } from "react";
import { session } from "../records/browser-store";
import type { RecordsState } from "../records/model";
import { loadContrib, saveContrib } from "../../lib/contrib/model";
import {
  autoContributions,
  COMPARE_PICK,
  REPORT_PICK,
} from "../../lib/portfolio/auto";
import { loadSaved } from "../analytics/compare-panel";
import {
  portfolioChecklist,
  portfolioSteps,
  type StepKey,
} from "../../lib/portfolio/checklist";

const SHOW = 5;

const hint: Record<StepKey, string> = {
  record:
    "과제를 열어 '원문에서 초안 채우기'를 누르거나 '문제'와 '개인 기여'를 적어 주세요",
  release:
    "과제를 열어 '원문에서 초안 채우기'를 누르거나 '배포됨'·'배포 일시'·'바뀐 점'·'아쉬운 점'을 채워 주세요",
  evidence:
    "버튼을 누르면 성과 → 개편 전후 비교가 이 과제의 배포일로 자동 계산됩니다. 결과를 보고 승인만 눌러 주세요",
  role: "위의 '기여 기록 자동 만들기'를 누르거나, 성과 → 개인 기여 기록에서 직접 적어 주세요",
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
  const [message, setMessage] = useState("");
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

  const auto = useMemo(() => {
    void version;
    if (typeof window === "undefined") return [];
    let contributed: string[];
    try {
      contributed = loadContrib(window.localStorage, session).items.flatMap(
        (c) => c.initiativeIds,
      );
    } catch {
      return [];
    }
    const now = new Date().toISOString();
    return state.workspace.projects.flatMap((p) =>
      autoContributions({
        initiatives: state.initiatives.filter((w) => w.projectId === p.id),
        contributedIds: contributed,
        timeZone: p.timezone || "Asia/Seoul",
        now,
        id: () => crypto.randomUUID(),
      }),
    );
  }, [state, version]);
  const titleOf = (id: string) =>
    state.initiatives.find((w) => w.id === id)?.title ?? id;
  function fillContributions() {
    if (
      !window.confirm(
        `과제에 적은 '개인 기여' ${auto.length}건을 개인 기여 기록으로 옮길까요? 나중에 성과 → 개인 기여 기록에서 고칠 수 있습니다.`,
      )
    )
      return;
    try {
      const st = loadContrib(window.localStorage, session);
      saveContrib(window.localStorage, session, {
        ...st,
        items: [...st.items, ...auto],
      });
      setVersion((v) => v + 1);
      setMessage(
        `개인 기여 기록 ${auto.length}건을 만들었습니다. 함께한 사람(공동 기여자)은 직접 채워 주세요.`,
      );
    } catch {
      setMessage("기여 기록을 저장하지 못했습니다.");
    }
  }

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
  const act = (id: string, step: StepKey) => {
    if (step === "record" || step === "release") return openInitiative(id);
    if (step === "evidence")
      try {
        window.sessionStorage.setItem(COMPARE_PICK, id);
      } catch {
        // Without session storage the panel just opens unselected.
      }
    toPerf(step === "evidence" ? "perf-compare" : "perf-contrib");
  };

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
          onClick={() => {
            try {
              window.sessionStorage.setItem(REPORT_PICK, "case_book");
            } catch {
              // The report panel then opens with its default type.
            }
            toPerf("perf-report");
          }}
        >
          포트폴리오 문서 만들기
        </button>
      </div>
      {message && (
        <p role="status" className="notice">
          {message}
        </p>
      )}
      {auto.length > 0 && (
        <div className="auto-fill">
          <p>
            <strong>자동으로 채울 수 있어요</strong> — 과제에 적어 둔 &apos;개인
            기여&apos; {auto.length}건을 개인 기여 기록으로 옮깁니다
            (기간·프로젝트·기획서 링크 포함).
          </p>
          <details>
            <summary>옮길 과제 보기</summary>
            <ul>
              {auto.map((c) => (
                <li key={c.id}>
                  {titleOf(c.initiativeIds[0])} — {c.role} ({c.periodStart} ~{" "}
                  {c.periodEnd})
                </li>
              ))}
            </ul>
          </details>
          <button type="button" className="primary" onClick={fillContributions}>
            기여 기록 {auto.length}건 자동 만들기
          </button>
        </div>
      )}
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
