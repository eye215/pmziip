/**
 * Personal performance reports (F57), builder "personal-report-1".
 * Deterministic Markdown from approved/confirmed records only: approved KPI
 * runs and comparisons, confirmed collaboration reviews, contribution
 * records and initiative case-study fields. Missing data is written as
 * "미수집"/N/A, never as 0 or an invented number. The portfolio type
 * replaces client/project names, drops links and e-mails, and shows
 * changes instead of absolute counts.
 */
import { anonymize, type MaskTerm } from "../portfolio/anonymize";

export const PERSONAL_REPORT_VERSION = "personal-report-1";
export const reportTypes = [
  "monthly",
  "self_review",
  "salary",
  "portfolio",
  "retrospective",
  "client_collab",
  "before_after",
  "case_book",
] as const;
export type ReportType = (typeof reportTypes)[number];
export const reportTypeLabels: Record<ReportType, string> = {
  monthly: "월간 업무 성과 보고서",
  self_review: "인사평가용 자기평가",
  salary: "연봉협상용 성과 요약",
  portfolio: "이직용 포트폴리오",
  retrospective: "프로젝트 회고",
  client_collab: "고객사 협업 성과 보고서",
  before_after: "서비스 개선 전후 분석 보고서",
  case_book: "포트폴리오 사례집",
};
type SectionKey =
  | "summary"
  | "problem"
  | "role"
  | "improvements"
  | "kpi"
  | "client"
  | "business"
  | "sources"
  | "limits"
  | "next";
const headings: Record<SectionKey, string> = {
  summary: "핵심 성과 요약",
  problem: "문제 및 목표",
  role: "개인의 역할과 기여",
  improvements: "수행한 개선 사항",
  kpi: "개선 전후 KPI",
  client: "고객사 평가",
  business: "사업 기여",
  sources: "데이터 출처",
  limits: "분석 한계",
  next: "후속 개선 전략",
};
const order: Record<ReportType, SectionKey[]> = {
  monthly: [
    "summary",
    "improvements",
    "kpi",
    "client",
    "role",
    "sources",
    "limits",
    "next",
  ],
  self_review: [
    "summary",
    "role",
    "problem",
    "improvements",
    "kpi",
    "client",
    "sources",
    "limits",
    "next",
  ],
  salary: ["summary", "role", "kpi", "business", "client", "sources", "limits"],
  portfolio: [
    "summary",
    "problem",
    "role",
    "improvements",
    "kpi",
    "client",
    "limits",
    "next",
  ],
  retrospective: [
    "problem",
    "improvements",
    "kpi",
    "limits",
    "next",
    "role",
    "sources",
  ],
  client_collab: [
    "summary",
    "client",
    "role",
    "improvements",
    "sources",
    "limits",
    "next",
  ],
  before_after: [
    "summary",
    "problem",
    "improvements",
    "kpi",
    "sources",
    "limits",
    "next",
  ],
  case_book: [],
};

export type ReportInput = {
  type: ReportType;
  fromMonth: string;
  toMonth: string;
  projectId: string | null;
  person: string | null;
  timeZone: string;
  clients: { id: string; name: string }[];
  projects: { id: string; name: string; clientId: string | null }[];
  initiatives: {
    id: string;
    projectId: string;
    title: string;
    problem: string;
    expectedChange: string;
    decisionReason: string;
    contribution: string;
    changeSummary: string;
    status: string;
    releasedAt: string | null;
    retro: string;
    nextTime: string;
  }[];
  contributions: {
    person: string;
    periodStart: string;
    periodEnd: string;
    typeLabels: string[];
    role: string;
    projectId: string | null;
    initiativeIds: string[];
    coContributors: string;
    evidence: string;
  }[];
  kpiRuns: {
    name: string;
    from: string;
    to: string;
    version: string;
    activeUsers: number;
    sessions: number;
    activeUsersGrowth: number | null;
    sessionsGrowth: number | null;
    completionRate: number | null;
    previousCovered: boolean;
  }[];
  comparisons: {
    title: string;
    initiativeId: string | null;
    releaseDate: string;
    comparable: boolean;
    reasons: string[];
    metrics: {
      label: string;
      kind: string;
      before: number | null;
      after: number | null;
      diff: number | null;
      change: number | null;
    }[];
  }[];
  collab: {
    workItems: number;
    mails: number;
    directRequests: number;
    proposals: number;
    accepted: number;
    rejected: number;
    pendingProposals: number;
    acceptanceRate: number | null;
    positive: number;
    negative: number;
    newBusiness: number;
    followupRequests: number;
    roles: number;
  } | null;
  sources: string[];
  /** Extra words to hide in anonymized types (portfolio, case book). */
  maskTerms?: MaskTerm[];
};
export type BuiltReport = {
  version: string;
  title: string;
  sections: { key: string; heading: string; lines: string[] }[];
  markdown: string;
};

const month = (iso: string) => iso.slice(0, 7);
const inPeriod = (m: string, a: string, b: string) => m >= a && m <= b;
const pct = (v: number | null) =>
  v === null ? "N/A" : `${(v * 100).toFixed(1)}%`;
const signed = (v: number | null) =>
  v === null
    ? "N/A"
    : `${v > 0 ? "+" : v < 0 ? "−" : "±"}${Math.abs(v * 100).toFixed(1)}%`;
const pp = (v: number | null) =>
  v === null
    ? "N/A"
    : `${v > 0 ? "+" : v < 0 ? "−" : "±"}${Math.abs(v * 100).toFixed(1)}%p`;
const int = (n: number) => n.toLocaleString("ko-KR");

export function buildPersonalReport(i: ReportInput): BuiltReport {
  const portfolio = i.type === "portfolio" || i.type === "case_book";
  // Aliases for the portfolio: 고객사 A, 프로젝트 1 …
  const alias = new Map<string, string>();
  i.clients.forEach((c, k) =>
    alias.set(c.name, `고객사 ${String.fromCharCode(65 + (k % 26))}`),
  );
  i.projects.forEach((p, k) => alias.set(p.name, `프로젝트 ${k + 1}`));
  const clean = (t: string) => {
    let s = t;
    if (portfolio) {
      for (const [name, a] of [...alias].sort(
        (x, y) => y[0].length - x[0].length,
      ))
        if (name) s = s.split(name).join(a);
      s = anonymize(s, i.maskTerms ?? []);
    }
    return s.trim();
  };
  const projOk = (pid: string | null) => !i.projectId || pid === i.projectId;
  const works = i.initiatives.filter(
    (w) =>
      projOk(w.projectId) &&
      (w.releasedAt
        ? inPeriod(month(w.releasedAt), i.fromMonth, i.toMonth)
        : false),
  );
  const contribs = i.contributions.filter(
    (c) =>
      projOk(c.projectId) &&
      (!i.person || c.person === i.person) &&
      c.periodStart.slice(0, 7) <= i.toMonth &&
      c.periodEnd.slice(0, 7) >= i.fromMonth,
  );
  const runs = i.kpiRuns.filter(
    (r) =>
      inPeriod(r.from.slice(0, 7), i.fromMonth, i.toMonth) ||
      inPeriod(r.to.slice(0, 7), i.fromMonth, i.toMonth),
  );
  const comps = i.comparisons.filter((c) =>
    inPeriod(c.releaseDate.slice(0, 7), i.fromMonth, i.toMonth),
  );
  if (i.type === "case_book") return caseBook(i, works, contribs, comps, clean);
  const s: Record<SectionKey, string[]> = {
    summary: [],
    problem: [],
    role: [],
    improvements: [],
    kpi: [],
    client: [],
    business: [],
    sources: [],
    limits: [],
    next: [],
  };
  // Summary: counts of what is recorded, and the best observed changes.
  s.summary.push(
    `배포한 개선 ${works.length}건, 기여 기록 ${contribs.length}건, 승인된 KPI 분석 ${runs.length}건, 승인된 전후 비교 ${comps.length}건.`,
  );
  const good = comps
    .filter((c) => c.comparable)
    .flatMap((c) =>
      c.metrics
        .filter((m) => m.kind === "rate" && m.diff !== null && m.diff > 0)
        .map((m) => `${clean(c.title)}: ${m.label} ${pp(m.diff)}(관찰)`),
    );
  if (good.length) s.summary.push(...good.slice(0, 3));
  if (i.collab)
    s.summary.push(
      `고객사 업무 ${int(i.collab.workItems)}건(메일·대화 ${int(i.collab.mails)}건), 제안 채택률 ${pct(i.collab.acceptanceRate)}(결정된 제안 기준).`,
    );
  for (const w of works) {
    if (w.problem)
      s.problem.push(
        `${clean(w.title)}: ${clean(w.problem)}${w.expectedChange ? ` → 목표: ${clean(w.expectedChange)}` : ""}`,
      );
    s.improvements.push(
      `${clean(w.title)} (배포 ${w.releasedAt!.slice(0, 10)})${w.changeSummary ? `: ${clean(w.changeSummary)}` : ""}${w.decisionReason ? ` · 결정 사유: ${clean(w.decisionReason)}` : ""}`,
    );
    if (w.retro || w.nextTime)
      s.next.push(
        `${clean(w.title)}: ${w.retro ? `아쉬운 점 ${clean(w.retro)}` : ""}${w.retro && w.nextTime ? " / " : ""}${w.nextTime ? `다음에는 ${clean(w.nextTime)}` : ""}`,
      );
    if (w.contribution)
      s.role.push(`${clean(w.title)}: ${clean(w.contribution)} (과제 기록)`);
  }
  for (const c of contribs)
    s.role.push(
      `${c.periodStart}~${c.periodEnd} · ${c.typeLabels.join("·")} — ${clean(c.role)}${c.coContributors ? ` (함께: ${portfolio ? "동료" : clean(c.coContributors)})` : " (공동 기여자 미기록)"}${c.evidence && !portfolio ? ` · 증빙: ${clean(c.evidence)}` : ""}`,
    );
  for (const c of comps) {
    if (!c.comparable) {
      s.kpi.push(
        `${clean(c.title)} (${c.releaseDate}): 비교 불가 — ${c.reasons.join("; ")}`,
      );
      continue;
    }
    const parts = c.metrics
      .filter((m) => m.after !== null || m.before !== null)
      .map((m) =>
        m.kind === "rate"
          ? `${m.label} ${pct(m.before)}→${pct(m.after)} (${pp(m.diff)})`
          : portfolio
            ? `${m.label} ${signed(m.change)}`
            : `${m.label} ${m.before === null ? "N/A" : m.kind === "score" ? m.before.toFixed(2) : int(m.before)}→${m.after === null ? "N/A" : m.kind === "score" ? m.after.toFixed(2) : int(m.after)} (${signed(m.change)})`,
      );
    s.kpi.push(
      `${clean(c.title)} (배포 ${c.releaseDate}, 관찰값): ${parts.join(", ")}`,
    );
  }
  for (const r of runs)
    s.kpi.push(
      portfolio
        ? `${clean(r.name)}: 활성 사용자 증감 ${signed(r.activeUsersGrowth)}, 세션 증감 ${signed(r.sessionsGrowth)}, 세션 완료율 ${pct(r.completionRate)} (${r.version})`
        : `${clean(r.name)} (${r.from}~${r.to}): 활성 사용자 ${int(r.activeUsers)} (${signed(r.activeUsersGrowth)}), 세션 ${int(r.sessions)} (${signed(r.sessionsGrowth)}), 세션 완료율 ${pct(r.completionRate)}${r.previousCovered ? "" : " · 직전 기간 미관측"} (${r.version})`,
    );
  if (i.collab) {
    const c = i.collab;
    s.client.push(
      `업무 요청 ${int(c.directRequests)}건, 자체 제안 ${int(c.proposals)}건(채택 ${int(c.accepted)} · 반려 ${int(c.rejected)} · 검토 중 ${int(c.pendingProposals)}), 긍정 피드백 ${int(c.positive)}건, 부정 피드백 ${int(c.negative)}건, 후속 개발 요청 ${int(c.followupRequests)}건, 신규 사업 협의 ${int(c.newBusiness)}건, 협업 담당 역할 ${int(c.roles)}개.`,
      "공식 만족도 조사가 없어 만족도·신뢰도 점수는 제시하지 않으며, 위 협업 행동을 간접 근거로만 씁니다.",
    );
  }
  s.business.push(
    "매출·영업이익 데이터는 연결되지 않았습니다. 이용량을 재무 성과로 환산하지 않습니다.",
  );
  s.sources.push(
    ...(portfolio ? ["사내 데이터(이름 비공개)"] : i.sources.map(clean)),
    `작성 규칙 ${PERSONAL_REPORT_VERSION}, 기간 ${i.fromMonth}~${i.toMonth}, 시간대 ${i.timeZone}`,
  );
  s.limits.push(
    "지표 변화는 관찰값이며 개선 때문이라고 단정하지 않습니다.",
    "승인된 분석 결과와 확정된 기록만 사용했고, 기록되지 않은 항목은 미수집으로 둡니다.",
    "팀 성과는 개인의 단독 성과로 계산하지 않습니다.",
  );
  const missing = "미수집 — 해당 기간에 기록·승인된 내용이 없습니다.";
  const scopeName = i.projectId
    ? (i.projects.find((p) => p.id === i.projectId)?.name ?? "")
    : "전체 프로젝트";
  const title = `${reportTypeLabels[i.type]} · ${i.fromMonth}~${i.toMonth} · ${clean(scopeName)}${i.person ? ` · ${portfolio ? "본인" : i.person}` : ""}`;
  const sections = order[i.type].map((key) => ({
    key,
    heading: headings[key],
    lines: s[key].length ? s[key] : [missing],
  }));
  const markdown = [
    `# ${title}`,
    "",
    ...sections.flatMap((x) => [
      `## ${x.heading}`,
      "",
      ...x.lines.map((l) => `- ${l}`),
      "",
    ]),
  ].join("\n");
  return { version: PERSONAL_REPORT_VERSION, title, sections, markdown };
}

/**
 * Case book: one section per released initiative in the period —
 * problem, my role, what I did, observed result, lessons. Anonymized like
 * the portfolio; results are changes, never absolute counts.
 */
function caseBook(
  i: ReportInput,
  works: ReportInput["initiatives"],
  contribs: ReportInput["contributions"],
  comps: ReportInput["comparisons"],
  clean: (t: string) => string,
): BuiltReport {
  const missing = "미수집";
  const sections = works.map((w, k) => {
    const mine = contribs.filter((c) => c.initiativeIds.includes(w.id));
    const comp = comps.filter((c) => c.initiativeId === w.id);
    const result = comp.flatMap((c) =>
      !c.comparable
        ? [`비교 불가 — ${c.reasons.join("; ")}`]
        : [
            c.metrics
              .filter((m) => m.after !== null || m.before !== null)
              .map((m) =>
                m.kind === "rate"
                  ? `${m.label} ${pp(m.diff)}`
                  : `${m.label} ${signed(m.change)}`,
              )
              .join(", ") + " (관찰된 변화, 원인 단정 아님)",
          ],
    );
    const lines = [
      `문제: ${w.problem ? clean(w.problem) : missing}`,
      `내 역할: ${
        [
          ...(w.contribution ? [clean(w.contribution)] : []),
          ...mine.map(
            (c) =>
              `${c.typeLabels.join("·")} — ${clean(c.role)}${c.coContributors ? " (동료와 함께)" : ""}`,
          ),
        ].join(" / ") || missing
      }`,
      `한 일: ${w.changeSummary ? clean(w.changeSummary) : missing} (배포 ${w.releasedAt!.slice(0, 7)})`,
      `결과: ${result.length ? result.join(" / ") : "미수집 — 승인된 전후 비교가 없습니다."}`,
      `배운 점: ${[w.retro && clean(w.retro), w.nextTime && `다음에는 ${clean(w.nextTime)}`].filter(Boolean).join(" / ") || missing}`,
    ];
    return {
      key: `case-${k + 1}`,
      heading: `사례 ${k + 1}. ${clean(w.title)}`,
      lines: lines.map((l) => l.replace(/\s*\n\s*/g, " ")),
    };
  });
  const tail = {
    key: "limits",
    heading: headings.limits,
    lines: [
      "지표 변화는 관찰값이며 개선 때문이라고 단정하지 않습니다.",
      "팀 성과는 개인의 단독 성과로 계산하지 않습니다.",
      "고객사·프로젝트·회사 이름과 링크·연락처는 가렸습니다.",
      `작성 규칙 ${PERSONAL_REPORT_VERSION}, 기간 ${i.fromMonth}~${i.toMonth}`,
    ],
  };
  const all = sections.length
    ? [...sections, tail]
    : [
        {
          key: "summary",
          heading: headings.summary,
          lines: ["미수집 — 해당 기간에 배포한 과제가 없습니다."],
        },
        tail,
      ];
  const title = `${reportTypeLabels.case_book} · ${i.fromMonth}~${i.toMonth}`;
  const markdown = [
    `# ${title}`,
    "",
    ...all.flatMap((x) => [
      `## ${x.heading}`,
      "",
      ...x.lines.map((l) => `- ${l}`),
      "",
    ]),
  ].join("\n");
  return { version: PERSONAL_REPORT_VERSION, title, sections: all, markdown };
}
