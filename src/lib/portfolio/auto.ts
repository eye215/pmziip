import {
  contributionSchema,
  type ContribType,
  type Contribution,
} from "../contrib/model";

/**
 * Rule-based fill for the portfolio checklist: a contribution record copied
 * from what the initiative already says (its "개인 기여" text, dates and
 * links). Nothing is inferred beyond that; the user confirms before saving
 * and can edit the record afterwards.
 */
/** Session key the compare panel reads once to preselect an initiative. */
export const COMPARE_PICK = "pmzip:compare-pick";
/** Session key the report panel reads once to open a report type. */
export const REPORT_PICK = "pmzip:report-pick";

export type AutoInitiative = {
  id: string;
  title: string;
  projectId: string;
  status: string;
  mergedInto: string | null;
  category: "fix" | "improvement" | "new" | "other";
  contribution: string;
  assignee: string;
  specUrl: string;
  siteUrl: string;
  createdAt: string;
  updatedAt: string;
  releasedAt: string | null;
};

const typeOf: Record<AutoInitiative["category"], ContribType> = {
  fix: "issue_resolution",
  improvement: "ux_improvement",
  new: "feature_planning",
  other: "requirements",
};
const dayIn = (iso: string, timeZone: string) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(iso));

export function autoContributions(input: {
  initiatives: AutoInitiative[];
  contributedIds: Iterable<string>;
  timeZone: string;
  now: string;
  id: () => string;
}): Contribution[] {
  const done = new Set(input.contributedIds);
  return input.initiatives
    .filter(
      (w) =>
        !w.mergedInto &&
        w.status !== "archived" &&
        w.status !== "canceled" &&
        !done.has(w.id) &&
        w.contribution.trim(),
    )
    .map((w) => {
      const start = dayIn(w.createdAt, input.timeZone);
      const endIso = w.releasedAt ?? w.updatedAt;
      const end = dayIn(endIso, input.timeZone);
      return contributionSchema.parse({
        id: input.id(),
        person: (w.assignee.trim() || "나").slice(0, 60),
        periodStart: start <= end ? start : end,
        periodEnd: start <= end ? end : start,
        types: [typeOf[w.category]],
        role: w.contribution.trim().slice(0, 300),
        projectId: w.projectId,
        initiativeIds: [w.id],
        artifacts: w.specUrl,
        kpiRunIds: [],
        comparisonIds: [],
        feedbackSourceIds: [],
        evidence: w.siteUrl,
        coContributors: "",
        createdAt: input.now,
        updatedAt: input.now,
      });
    });
}
