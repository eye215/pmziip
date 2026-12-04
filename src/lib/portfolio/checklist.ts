/**
 * Portfolio progress per initiative (a "case"): four steps, each read from
 * what is recorded — nothing is guessed or filled in.
 *  1. 기록: problem and my contribution written
 *  2. 배포·회고: released with a date, what changed and a retrospective
 *  3. 숫자 근거: an approved before/after comparison linked to it
 *  4. 내 역할: a contribution record linked to it
 */
export const portfolioSteps = [
  { key: "record", label: "문제·내 기여 기록" },
  { key: "release", label: "배포·변경·회고" },
  { key: "evidence", label: "전후 비교 승인" },
  { key: "role", label: "개인 기여 기록" },
] as const;
export type StepKey = (typeof portfolioSteps)[number]["key"];

export type CaseInput = {
  id: string;
  title: string;
  status: string;
  mergedInto: string | null;
  problem: string;
  contribution: string;
  releasedAt: string | null;
  changeSummary: string;
  retro: string;
};
export type CaseRow = {
  id: string;
  title: string;
  released: boolean;
  done: Record<StepKey, boolean>;
  count: number;
  next: StepKey | null;
};

export function portfolioChecklist(input: {
  initiatives: CaseInput[];
  comparedIds: Iterable<string>;
  contributedIds: Iterable<string>;
}): { rows: CaseRow[]; complete: number; total: number } {
  const compared = new Set(input.comparedIds);
  const contributed = new Set(input.contributedIds);
  const rows = input.initiatives
    .filter(
      (w) =>
        !w.mergedInto && w.status !== "archived" && w.status !== "canceled",
    )
    .map((w) => {
      const released = w.status === "released" && !!w.releasedAt;
      const done: Record<StepKey, boolean> = {
        record: !!w.problem.trim() && !!w.contribution.trim(),
        release: released && !!w.changeSummary.trim() && !!w.retro.trim(),
        evidence: compared.has(w.id),
        role: contributed.has(w.id),
      };
      const count = Object.values(done).filter(Boolean).length;
      const next = portfolioSteps.find((s) => !done[s.key])?.key ?? null;
      return { id: w.id, title: w.title, released, done, count, next };
    })
    // Released and nearly finished cases first: they are closest to usable.
    .sort(
      (a, b) =>
        Number(b.released) - Number(a.released) ||
        b.count - a.count ||
        a.title.localeCompare(b.title, "ko"),
    );
  return {
    rows,
    complete: rows.filter((r) => r.count === portfolioSteps.length).length,
    total: rows.length,
  };
}
