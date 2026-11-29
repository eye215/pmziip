import { at } from "./ejson";

/**
 * Streaming reader for large Mongo exports: splits a JSON array or JSON
 * lines into top-level objects without holding the whole file as one
 * string, and keeps only the fields the session rules use (projection).
 * Memory stays near the size of the projected documents.
 */
type Doc = Record<string, unknown>;

/** Incremental splitter: feed text chunks, get complete top-level objects. */
export class ObjectSplitter {
  private depth = 0;
  private inString = false;
  private escape = false;
  private carry = "";
  count = 0;
  constructor(private emit: (objectText: string) => void) {}
  push(chunk: string) {
    let start = this.depth > 0 ? 0 : -1;
    for (let i = 0; i < chunk.length; i++) {
      const c = chunk.charCodeAt(i);
      if (this.depth === 0) {
        if (c === 123 /* { */) {
          this.depth = 1;
          start = i;
          this.carry = "";
        }
        continue; // "[", ",", "]", whitespace, newlines between objects
      }
      if (this.inString) {
        if (this.escape) this.escape = false;
        else if (c === 92 /* \\ */) this.escape = true;
        else if (c === 34 /* " */) this.inString = false;
        continue;
      }
      if (c === 34) this.inString = true;
      else if (c === 123 || c === 91) this.depth++;
      else if (c === 125 || c === 93) {
        this.depth--;
        if (this.depth === 0) {
          this.emit(this.carry + chunk.slice(start, i + 1));
          this.carry = "";
          this.count++;
          start = -1;
        }
      }
    }
    if (this.depth > 0 && start >= 0) this.carry += chunk.slice(start);
  }
  end() {
    if (this.depth !== 0)
      throw new Error("파일이 중간에 끊겼습니다(닫히지 않은 객체).");
  }
}

const set = (out: Doc, path: string, v: unknown) => {
  if (v === undefined) return;
  const keys = path.split(".");
  let cur = out;
  for (const k of keys.slice(0, -1)) {
    if (!cur[k] || typeof cur[k] !== "object") cur[k] = {};
    cur = cur[k] as Doc;
  }
  cur[keys.at(-1)!] = v;
};
const pick = (doc: unknown, paths: string[]) => {
  const out: Doc = {};
  for (const p of paths) set(out, p, at(doc, p));
  return out;
};

const DELETED = ["deletedAt", "deleted_at", "state.deletedAt"];
const CHANNEL = [
  "channelId",
  "channel_id",
  "channel",
  "state.channelId",
  "state.channel",
];

/** Report kept only as "present" (+ its score), never the whole report. */
function reportMarker(v: unknown) {
  if (v === undefined || v === null) return undefined;
  if (Array.isArray(v)) return v.length ? 1 : [];
  if (typeof v === "object") {
    const score = at(v, "score");
    return score === undefined ? 1 : { score };
  }
  return 1;
}

function stageEntry(e: unknown) {
  return pick(e, ["session", "step", "score", "totalScore", "result.score"]);
}
function salesEntry(e: unknown) {
  const out = pick(e, [
    "session",
    "createdAt",
    "startedAt",
    "startTime",
    "start_at",
    "updatedAt",
    "status",
    "step",
    "reportId",
    "simulationId",
    "simulation_id",
    "simulationType",
    "simulation_type",
    "type",
    "sales_case",
    "salesCase",
    "sales_type",
    "salesType",
    "scenario_id",
    "scenarioId",
    "target_product",
    "targetProduct",
    "score",
    "totalScore",
    ...CHANNEL,
    ...DELETED,
  ]);
  const r = reportMarker(at(e, "report"));
  if (r !== undefined) out.report = r;
  return out;
}
const many = (v: unknown, f: (e: unknown) => Doc) =>
  Array.isArray(v) ? v.map(f) : v && typeof v === "object" ? f(v) : undefined;

export type Kind = "voiceSessions" | "stageInfos" | "salesInfos" | "users";

/** Only the fields normalize.ts reads, per collection. */
export function project(kind: Kind, doc: Doc): Doc {
  if (kind === "users")
    return pick(doc, [
      "_id",
      "personalData.countryCode",
      "splusUuid",
      "splus_uuid",
      "personalData.splusUuid",
      "personalData.splus_uuid",
    ]);
  if (kind === "voiceSessions")
    return pick(doc, [
      "_id",
      "createdAt",
      "updatedAt",
      "user",
      "userId",
      "user_id",
      "state.user",
      "state.countryCode",
      "simulationId",
      "simulation_id",
      "state.simulationId",
      "simulationType",
      "simulation_type",
      "state.simulationType",
      "type",
      "stage",
      "state.stage",
      "scenarioId",
      "scenario_id",
      "state.scenarioId",
      "targetProduct",
      "target_product",
      "state.targetProduct",
      ...CHANNEL,
      ...DELETED,
    ]);
  if (kind === "stageInfos") {
    const out = pick(doc, ["_id", "user"]);
    for (const n of [1, 2, 3])
      set(
        out,
        `state.stage_info.stage${n}`,
        many(at(doc, `state.stage_info.stage${n}`), stageEntry),
      );
    return out;
  }
  const out = pick(doc, [
    "_id",
    "user",
    "userId",
    "user_id",
    "createdAt",
    "updatedAt",
    "status",
    "state.status",
    "reportId",
    ...CHANNEL,
    ...DELETED,
  ]);
  for (const p of ["report", "state.report"]) {
    const r = reportMarker(at(doc, p));
    if (r !== undefined) set(out, p, r);
  }
  set(out, "state.sales_info", many(at(doc, "state.sales_info"), salesEntry));
  return out;
}

/**
 * Streams a File (or any Blob): every top-level document is projected and
 * handed to onDoc, then dropped — nothing is collected here, so the file
 * size does not decide memory use. Returns how many documents were read.
 * onProgress gets the share of bytes read (0..1).
 */
export async function readCollection(
  file: Blob,
  kind: Kind,
  onDoc: (doc: Doc) => void,
  onProgress?: (share: number) => void,
): Promise<{ docs: number; bad: number }> {
  let docs = 0;
  let bad = 0;
  const splitter = new ObjectSplitter((text) => {
    let parsed: Doc;
    try {
      parsed = JSON.parse(text);
    } catch {
      bad++;
      return;
    }
    docs++;
    onDoc(project(kind, parsed));
  });
  const reader = file.stream().pipeThrough(new TextDecoderStream()).getReader();
  // Bytes are approximated by decoded characters for progress only.
  let read = 0;
  let lastShown = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    splitter.push(value);
    read += value.length;
    if (onProgress && read - lastShown > 4_000_000) {
      lastShown = read;
      onProgress(Math.min(0.99, read / Math.max(1, file.size)));
    }
  }
  splitter.end();
  if (bad && !docs) throw new Error("JSON 문서를 읽지 못했습니다.");
  onProgress?.(1);
  return { docs, bad };
}
