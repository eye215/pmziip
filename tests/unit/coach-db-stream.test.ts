import { describe, expect, it } from "vitest";
import {
  ObjectSplitter,
  project,
  readCollection,
} from "../../src/lib/coach-db/stream";

// Synthetic documents only.
function split(chunks: string[]) {
  const out: string[] = [];
  const s = new ObjectSplitter((t) => out.push(t));
  for (const c of chunks) s.push(c);
  s.end();
  return out.map((t) => JSON.parse(t));
}

describe("streaming Mongo export reader", () => {
  it("builder from streamed docs = in-memory result; 1GB-style big docs stay small", async () => {
    const { CoachDbBuilder, normalizeAll, defaultCoachDbConfig } =
      await import("../../src/lib/coach-db/normalize");
    const big = "t".repeat(20_000); // per-document transcript we never keep
    const users = [
      { _id: { $oid: "u1" }, personalData: { countryCode: "KR" }, bio: big },
    ];
    const voice = Array.from({ length: 300 }, (_, i) => ({
      _id: { $oid: `v${i}` },
      user: { $oid: "u1" },
      createdAt: { $date: "2026-05-01T00:00:00Z" },
      state: {},
      transcript: big,
    }));
    const stage = [
      {
        _id: "s",
        state: {
          stage_info: {
            stage1: [
              { session: { $oid: "v1" }, step: "completed", audio: big },
            ],
          },
        },
      },
    ];
    const b = new CoachDbBuilder(defaultCoachDbConfig);
    for (const [kind, docs, add] of [
      ["users", users, (d: Record<string, unknown>) => b.addUser(d)],
      ["stageInfos", stage, (d: Record<string, unknown>) => b.addStageInfo(d)],
      [
        "voiceSessions",
        voice,
        (d: Record<string, unknown>) => b.addVoiceSession(d),
      ],
    ] as const) {
      const blob = new Blob([JSON.stringify(docs)]);
      await readCollection(blob, kind, add);
    }
    const streamed = b.finish();
    const memory = normalizeAll(
      { users, stageInfos: stage, voiceSessions: voice, salesInfos: [] },
      defaultCoachDbConfig,
    );
    expect(streamed.sessions).toEqual(memory.sessions);
    expect(streamed.counted.filter((r) => r.is_completed)).toHaveLength(1);
    expect(JSON.stringify(streamed.sessions)).not.toContain("tttt");
  });
  const docs = [
    {
      _id: { $oid: "a1" },
      note: 'brace } in "string" \\ and {',
      arr: [{ x: [1, { y: "]" }] }],
    },
    { _id: { $oid: "a2" }, note: "다음 줄\n문자" },
  ];
  it("splits a JSON array regardless of where chunks break", () => {
    const text = JSON.stringify(docs, null, 2);
    for (const size of [1, 3, 7, 50, text.length]) {
      const chunks: string[] = [];
      for (let i = 0; i < text.length; i += size)
        chunks.push(text.slice(i, i + size));
      expect(split(chunks)).toEqual(docs);
    }
  });
  it("splits JSON lines; a truncated file is reported", () => {
    const lines = docs.map((d) => JSON.stringify(d)).join("\n") + "\n";
    expect(split([lines])).toEqual(docs);
    expect(() => split(['[{"_id": 1, "a": {'])).toThrow("끊겼습니다");
  });
  it("keeps only the fields the rules read (big report bodies dropped)", () => {
    const sales = {
      _id: { $oid: "s" },
      user: { $oid: "u" },
      createdAt: { $date: "2026-09-01T00:00:00Z" },
      status: "completed",
      transcript: "x".repeat(10_000),
      state: {
        sales_info: {
          session: "s-1",
          step: "report",
          goal_complete: true,
          report: { score: 4, body: "y".repeat(10_000) },
          messages: ["z".repeat(5_000)],
        },
      },
    };
    const p = project("salesInfos", sales);
    expect(p).toEqual({
      _id: { $oid: "s" },
      user: { $oid: "u" },
      createdAt: { $date: "2026-09-01T00:00:00Z" },
      status: "completed",
      state: {
        sales_info: { session: "s-1", step: "report", report: { score: 4 } },
      },
    });
    const u = project("users", {
      _id: "u",
      name: "합성 이름",
      email: "x@example.invalid",
      personalData: { countryCode: "KR", phone: "000" },
    });
    expect(u).toEqual({ _id: "u", personalData: { countryCode: "KR" } });
    const st = project("stageInfos", {
      _id: "t",
      state: {
        stage_info: {
          stage1: { session: "v1", step: "completed", audio: "a".repeat(999) },
          stage2: [{ session: "v2", step: "x", log: [] }],
        },
      },
    });
    expect(st).toEqual({
      _id: "t",
      state: {
        stage_info: {
          stage1: { session: "v1", step: "completed" },
          stage2: [{ session: "v2", step: "x" }],
        },
      },
    });
  });
  it("reads a Blob as a stream with progress, projecting each document", async () => {
    const many = Array.from({ length: 5000 }, (_, i) => ({
      _id: { $oid: String(i) },
      personalData: { countryCode: "US", bio: "b".repeat(1000) },
    }));
    const blob = new Blob([many.map((d) => JSON.stringify(d)).join("\n")]);
    const seen: number[] = [];
    const out: unknown[] = [];
    const r = await readCollection(
      blob,
      "users",
      (d) => out.push(d),
      (s) => seen.push(s),
    );
    expect(r).toEqual({ docs: 5000, bad: 0 });
    expect(out).toHaveLength(5000);
    expect(out[0]).toEqual({
      _id: { $oid: "0" },
      personalData: { countryCode: "US" },
    });
    expect(seen.at(-1)).toBe(1);
  });
});
