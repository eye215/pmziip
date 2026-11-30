"use client";
import { z } from "zod";
import { session } from "../records/browser-store";
import type { KpiResult } from "../../lib/analytics/kpi";
import type { RetentionResult } from "../../lib/analytics/retention";

/** Approved KPI results (aggregates only). Reports use only these. */
const runSchema = z
  .object({
    id: z.uuid(),
    name: z.string().trim().min(1).max(100),
    importId: z.string().max(80),
    importLabel: z.string().max(300),
    sourceKind: z.enum(["sessions", "coach_db"]),
    comparisonLabel: z.string().max(300).nullable(),
    approvedAt: z.iso.datetime({ offset: true }),
    result: z.custom<KpiResult>(
      (v) => typeof v === "object" && v !== null && "version" in v,
    ),
    retention: z
      .custom<RetentionResult>(
        (v) => typeof v === "object" && v !== null && "version" in v,
      )
      .optional(),
    platform: z
      .object({
        sessions: z.number(),
        activeUsers: z.number(),
        sessionsGrowth: z.number().nullable(),
        activeUsersGrowth: z.number().nullable(),
      })
      .strict()
      .nullable(),
  })
  .strict();
export type KpiRun = z.infer<typeof runSchema>;
export const kpiRunsKey = () =>
  `pmzip:kpi-runs:v1:${session.ownerId}:${session.workspaceId}`;
export const kpiRunsSchema = z.array(runSchema).max(500);

export function loadRuns(): KpiRun[] {
  try {
    const raw = window.localStorage.getItem(kpiRunsKey());
    return raw ? kpiRunsSchema.parse(JSON.parse(raw)) : [];
  } catch {
    return [];
  }
}
export function addRun(run: KpiRun) {
  const all = loadRuns();
  window.localStorage.setItem(
    kpiRunsKey(),
    JSON.stringify(kpiRunsSchema.parse([...all, run])),
  );
}
