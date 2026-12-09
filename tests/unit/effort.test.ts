import { describe, expect, it } from "vitest";
import {
  efficiency,
  findDuplicate,
  monthsBetween,
  summarize,
  type EffortEntry,
} from "../../src/lib/effort/model";

// Synthetic values only.
const P = "00000000-0000-4000-8000-0000000000aa";
const Q = "00000000-0000-4000-8000-0000000000bb";
let n = 0;
const e = (p: Partial<EffortEntry>): EffortEntry => ({
  id: `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`,
  projectId: P,
  month: "2026-09",
  role: "planning",
  mm: 1,
  kind: "confirmed",
  initiativeId: null,
  note: "",
  createdAt: "2026-12-01T00:00:00Z",
  updatedAt: "2026-12-01T00:00:00Z",
  ...p,
});

describe("effort M/M", () => {
  it("keeps confirmed and estimate apart and never mixes projects", () => {
    const list = [
      e({ mm: 0.5 }),
      e({ role: "development", mm: 2.25 }),
      e({ month: "2026-10", kind: "estimate", mm: 3 }),
      e({ projectId: Q, mm: 9 }),
      e({ month: "2026-12", mm: 4 }),
    ];
    const s = summarize(list, P, "2026-09", "2026-11");
    expect(s.confirmed).toBe(2.75);
    expect(s.estimate).toBe(3);
    expect(s.byRole).toEqual([
      { role: "planning", confirmed: 0.5, estimate: 3 },
      { role: "development", confirmed: 2.25, estimate: 0 },
    ]);
    expect(s.missingMonths).toEqual(["2026-10", "2026-11"]);
  });

  it("gives N/A for 0 M/M or a missing value, never 0", () => {
    const r = efficiency(
      [
        { label: "활성 사용자", value: 110, note: "" },
        { label: "없음", value: null, note: "" },
      ],
      { confirmed: 2.75, estimate: 0 },
    );
    expect(r[0].perConfirmed).toBeCloseTo(40);
    expect(r[0].perEstimate).toBeNull();
    expect(r[1].perConfirmed).toBeNull();
  });

  it("finds duplicates and walks months across a year", () => {
    const a = e({});
    expect(findDuplicate([a], { ...e({}), id: "x" } as EffortEntry)).toBe(a);
    expect(findDuplicate([a], e({ kind: "estimate" }))).toBeUndefined();
    expect(monthsBetween("2026-11", "2027-02")).toEqual([
      "2026-11",
      "2026-12",
      "2027-01",
      "2027-02",
    ]);
  });
});
