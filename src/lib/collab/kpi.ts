import type { CollabType } from "./classify";
import type { Review } from "./store";
import type { WorkThread } from "./threads";

/**
 * Collaboration KPIs (F54), formula "collab-kpi-1". Counts are work items
 * (threads), not mails; only confirmed reviews count. Acceptance rate uses
 * decided proposals only (pending ones are shown apart). No satisfaction
 * or trust score is produced — only observed behaviour.
 */
export const COLLAB_KPI_VERSION = "collab-kpi-1";

export type CollabSource = {
  id: string;
  collectedAt: string;
  projectIds: string[];
};
export type CollabInitiative = {
  id: string;
  plannedAt: string | null;
  sourceIds: string[];
};
export type MonthRow = {
  month: string;
  mails: number;
  workItems: number;
  directRequests: number;
  advisoryRequests: number;
  proposals: number;
  accepted: number;
  rejected: number;
  pendingProposals: number;
  acceptanceRate: number | null;
  positive: number;
  negative: number;
  newFeatureRequests: number;
  followupRequests: number;
  newBusiness: number;
  decisions: number;
};
export type CollabKpi = {
  version: string;
  months: MonthRow[];
  total: Omit<MonthRow, "month">;
  counterpartRoles: string[];
  requirementLeadDays: {
    median: number | null;
    count: number;
    missing: number;
  };
  issueResolutionDays: {
    median: number | null;
    resolved: number;
    open: number;
  };
};

const monthIn = (iso: string, tz: string) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
  })
    .format(new Date(iso))
    .slice(0, 7);
const median = (xs: number[]) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const days = (a: string, b: string) =>
  (Date.parse(b) - Date.parse(a)) / 86400000;

export function collabKpi(input: {
  sources: CollabSource[];
  threads: WorkThread[];
  reviews: Record<string, Review>;
  initiatives: CollabInitiative[];
  timeZone: string;
  fromMonth: string;
  toMonth: string;
  projectId: string | null;
}): CollabKpi {
  const { reviews, timeZone } = input;
  const byId = new Map(input.sources.map((s) => [s.id, s]));
  const inProject = (s: CollabSource) =>
    !input.projectId || s.projectIds.includes(input.projectId);
  const rows = new Map<string, MonthRow>();
  const row = (m: string) => {
    let r = rows.get(m);
    if (!r) {
      r = {
        month: m,
        mails: 0,
        workItems: 0,
        directRequests: 0,
        advisoryRequests: 0,
        proposals: 0,
        accepted: 0,
        rejected: 0,
        pendingProposals: 0,
        acceptanceRate: null,
        positive: 0,
        negative: 0,
        newFeatureRequests: 0,
        followupRequests: 0,
        newBusiness: 0,
        decisions: 0,
      };
      rows.set(m, r);
    }
    return r;
  };
  const inRange = (m: string) => m >= input.fromMonth && m <= input.toMonth;
  const roles = new Set<string>();
  const resolution: number[] = [];
  let open = 0;
  for (const t of input.threads) {
    const srcs = t.sourceIds
      .map((id) => byId.get(id))
      .filter((s): s is CollabSource => !!s && inProject(s));
    if (!srcs.length) continue;
    // Month of a work item = month of its first source.
    const m = monthIn(srcs[0].collectedAt, timeZone);
    for (const s of srcs) {
      const sm = monthIn(s.collectedAt, timeZone);
      if (inRange(sm)) row(sm).mails++;
    }
    if (!inRange(m)) continue;
    const r = row(m);
    r.workItems++;
    const typesOf = new Map<CollabType, string>(); // type → first date
    for (const s of srcs) {
      const rv = reviews[s.id];
      if (rv?.status !== "confirmed") continue;
      if (rv.counterpartRole) roles.add(rv.counterpartRole);
      for (const ty of rv.types)
        if (!typesOf.has(ty)) typesOf.set(ty, s.collectedAt);
    }
    const has = (ty: CollabType) => typesOf.has(ty);
    if (has("direct_request")) r.directRequests++;
    if (has("advisory_request")) r.advisoryRequests++;
    if (has("pm_proposal")) {
      r.proposals++;
      if (has("proposal_accepted")) r.accepted++;
      else if (has("proposal_rejected")) r.rejected++;
      else r.pendingProposals++;
    }
    if (has("positive_feedback")) r.positive++;
    if (has("complaint")) r.negative++;
    if (has("new_feature")) r.newFeatureRequests++;
    if (has("followup_dev")) r.followupRequests++;
    if (has("new_business")) r.newBusiness++;
    if (has("decision")) r.decisions++;
    if (has("complaint")) {
      const start = typesOf.get("complaint")!;
      const fixed = srcs.find(
        (s) =>
          reviews[s.id]?.status === "confirmed" &&
          reviews[s.id].types.includes("resolution") &&
          s.collectedAt >= start,
      );
      if (fixed) resolution.push(days(start, fixed.collectedAt));
      else open++;
    }
  }
  const months = [...rows.values()].sort((a, b) =>
    a.month < b.month ? -1 : 1,
  );
  for (const r of months)
    r.acceptanceRate =
      r.accepted + r.rejected ? r.accepted / (r.accepted + r.rejected) : null;
  const total = months.reduce(
    (acc, r) => {
      for (const k of Object.keys(acc) as (keyof typeof acc)[])
        if (k !== "acceptanceRate") (acc[k] as number) += r[k] as number;
      return acc;
    },
    {
      mails: 0,
      workItems: 0,
      directRequests: 0,
      advisoryRequests: 0,
      proposals: 0,
      accepted: 0,
      rejected: 0,
      pendingProposals: 0,
      acceptanceRate: null as number | null,
      positive: 0,
      negative: 0,
      newFeatureRequests: 0,
      followupRequests: 0,
      newBusiness: 0,
      decisions: 0,
    },
  );
  total.acceptanceRate =
    total.accepted + total.rejected
      ? total.accepted / (total.accepted + total.rejected)
      : null;
  // Requirement lead time: first linked source → plannedAt of the initiative.
  const leads: number[] = [];
  let missing = 0;
  for (const w of input.initiatives) {
    const srcs = w.sourceIds
      .map((id) => byId.get(id))
      .filter((s): s is CollabSource => !!s && inProject(s));
    if (!srcs.length) continue;
    const first = srcs.map((s) => s.collectedAt).sort()[0];
    if (!inRange(monthIn(first, timeZone))) continue;
    if (!w.plannedAt) {
      missing++;
      continue;
    }
    leads.push(Math.max(0, days(first, w.plannedAt)));
  }
  return {
    version: COLLAB_KPI_VERSION,
    months,
    total,
    counterpartRoles: [...roles].sort(),
    requirementLeadDays: {
      median: median(leads),
      count: leads.length,
      missing,
    },
    issueResolutionDays: {
      median: median(resolution),
      resolved: resolution.length,
      open,
    },
  };
}
