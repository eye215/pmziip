import { dateOf, idOf } from "../coach-db/ejson";

export type Cell = string | number | boolean | null;
const MAX_STR = 1000;
const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * One JSON document → flat record of dotted paths (depth ≤ 4). Extended
 * JSON $oid/$date/$number* become plain values; arrays become a short JSON
 * text; long strings are cut at 1,000 characters (original is not kept).
 */
export function flatten(
  doc: Record<string, unknown>,
  maxDepth = 4,
): Record<string, Cell> {
  const out: Record<string, Cell> = {};
  const walk = (v: unknown, path: string, depth: number) => {
    if (isObj(v)) {
      if ("$oid" in v) return void (out[path] = idOf(v));
      if ("$date" in v) return void (out[path] = dateOf(v));
      for (const k of [
        "$numberInt",
        "$numberLong",
        "$numberDouble",
        "$numberDecimal",
      ])
        if (k in v) return void (out[path] = Number(v[k]));
      if (depth >= maxDepth)
        return void (out[path] = JSON.stringify(v).slice(0, MAX_STR));
      for (const [k, x] of Object.entries(v))
        walk(x, path ? `${path}.${k}` : k, depth + 1);
      return;
    }
    if (Array.isArray(v))
      return void (out[path] = JSON.stringify(v).slice(0, MAX_STR));
    if (typeof v === "string")
      return void (out[path] = v.length > MAX_STR ? v.slice(0, MAX_STR) : v);
    if (typeof v === "number" || typeof v === "boolean" || v === null)
      return void (out[path] = v);
  };
  walk(doc, "", 0);
  return out;
}
