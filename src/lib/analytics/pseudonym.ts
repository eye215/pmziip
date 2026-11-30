import { Sha256 } from "../coach-db/sha256";

/**
 * Pseudonymous user ids: HMAC-SHA256(workspace key, "<kind>:<raw id>"),
 * first 80 bits as "p_" + hex. The same raw id of the same kind gives the
 * same pseudonym across every data source of the workspace, so sources can
 * be joined without keeping the real id. The key never leaves the browser
 * unless the user exports it.
 */
export const PSEUDONYM_VERSION = "hmac-sha256-80/1";

function hmacHex(key: Uint8Array, message: string) {
  let k = key;
  if (k.length > 64) k = hexBytes(new Sha256().update(k).hex());
  const block = new Uint8Array(64);
  block.set(k);
  const ipad = block.map((b) => b ^ 0x36);
  const opad = block.map((b) => b ^ 0x5c);
  const inner = hexBytes(new Sha256().update(ipad).update(message).hex());
  return new Sha256().update(opad).update(inner).hex();
}
function hexBytes(hex: string) {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++)
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}
export const hmacSha256Hex = hmacHex;

export type IdKind = "user" | "splus";

/** Cached pseudonymizer for one run (same input → same output). */
export function pseudonymizer(key: Uint8Array) {
  if (key.length < 32) throw new Error("가명화 키가 너무 짧습니다.");
  const cache = new Map<string, string>();
  return (kind: IdKind, raw: string | null): string | null => {
    if (raw === null || raw === "") return null;
    const m = `${kind}:${raw}`;
    let p = cache.get(m);
    if (!p) {
      p = `p_${hmacHex(key, m).slice(0, 20)}`;
      cache.set(m, p);
    }
    return p;
  };
}

export function newKey(): Uint8Array {
  const k = new Uint8Array(32);
  crypto.getRandomValues(k);
  return k;
}
export const keyToText = (k: Uint8Array) =>
  btoa(String.fromCharCode(...k))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
export function keyFromText(t: string): Uint8Array {
  const s = t.trim().replace(/-/g, "+").replace(/_/g, "/");
  let bin: string;
  try {
    bin = atob(s + "===".slice((s.length + 3) % 4));
  } catch {
    throw new Error("키 형식이 아닙니다.");
  }
  const k = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  if (k.length !== 32) throw new Error("키 길이가 맞지 않습니다(32바이트).");
  return k;
}
