import { describe, expect, it } from "vitest";
import {
  acknowledge,
  duplicateOf,
  manualSourceSchema,
  registryRows,
  type Registry,
  type SourceFacts,
} from "../../src/lib/analytics/sources";

// Synthetic metadata only.
const reg = (): Registry => ({
  schemaVersion: 1,
  ownerId: "00000000-0000-4000-8000-000000000010",
  workspaceId: "00000000-0000-4000-8000-000000000001",
  overrides: {},
  manual: [],
});
const fact = (fingerprint: string | null): SourceFacts => ({
  key: "coach_db",
  projectId: null,
  name: "합성 DB",
  type: "mongo_json",
  extractedAt: "2026-11-30T00:00:00.000Z",
  periodStart: "2026-01",
  periodEnd: "2026-10",
  timezone: "UTC",
  grain: "세션",
  sourceVersion: "coach-db-1.0",
  sampled: "no",
  testExcluded: "unknown",
  quality: "ok",
  qualityNote: "",
  fingerprint,
  filters: "채널 전체",
  mapping: "",
  derived: true,
});

describe("data source registry", () => {
  it("new → confirmed → changed when the stored content changes", () => {
    let r = reg();
    expect(registryRows([fact("aaa")], r)[0].change).toBe("new");
    r = acknowledge(r, "coach_db", "aaa");
    expect(registryRows([fact("aaa")], r)[0].change).toBe("same");
    expect(registryRows([fact("bbb")], r)[0].change).toBe("changed");
    expect(registryRows([fact(null)], r)[0].change).toBe("empty");
  });
  it("user overrides apply; unknown stays unknown (never guessed)", () => {
    const r = reg();
    r.overrides.coach_db = {
      testExcluded: "yes",
      filters: "운영 채널만",
      note: "합성 메모",
    };
    const row = registryRows([fact("a")], r)[0];
    expect([row.testExcluded, row.filters, row.note, row.sampled]).toEqual([
      "yes",
      "운영 채널만",
      "합성 메모",
      "no",
    ]);
  });
  it("manual sources: validated, duplicates refused", () => {
    const m = manualSourceSchema.parse({
      key: "manual:00000000-0000-4000-8000-000000000123",
      projectId: null,
      name: "합성 GA4 CSV",
      type: "ga4_file",
      extractedAt: "2026-11-30",
      periodStart: "2026-01-01",
      periodEnd: "2026-10-31",
      timezone: "Asia/Seoul",
      grain: "일",
      sourceVersion: "",
      mapping: "",
    });
    const r = { ...reg(), manual: [m] };
    expect(
      duplicateOf(r, {
        ...m,
        key: "manual:00000000-0000-4000-8000-000000000124",
        name: "합성 ga4 csv",
      }),
    ).not.toBeNull();
    expect(
      duplicateOf(r, {
        ...m,
        key: "manual:00000000-0000-4000-8000-000000000124",
        periodEnd: "2026-11-30",
      }),
    ).toBeNull();
    expect(
      manualSourceSchema.safeParse({ ...m, periodStart: "2026-12-01" }).success,
    ).toBe(false);
    expect(registryRows([], r)[0]).toMatchObject({
      derived: false,
      quality: "none",
      change: "new",
    });
  });
});
