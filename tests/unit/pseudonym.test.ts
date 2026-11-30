import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  hmacSha256Hex,
  keyFromText,
  keyToText,
  pseudonymizer,
} from "../../src/lib/analytics/pseudonym";

describe("pseudonymous ids", () => {
  const key = Uint8Array.from({ length: 32 }, (_, i) => i * 7);
  it("HMAC matches node crypto (short and long keys, UTF-8)", () => {
    for (const msg of ["", "user:abc", "user:합성-사용자", "x".repeat(500)]) {
      expect(hmacSha256Hex(key, msg)).toBe(
        createHmac("sha256", Buffer.from(key))
          .update(msg, "utf8")
          .digest("hex"),
      );
    }
    const long = Uint8Array.from({ length: 100 }, (_, i) => i);
    expect(hmacSha256Hex(long, "m")).toBe(
      createHmac("sha256", Buffer.from(long)).update("m").digest("hex"),
    );
  });
  it("same raw id + kind → same pseudonym across runs; kinds and keys differ", () => {
    const a = pseudonymizer(key);
    const b = pseudonymizer(key);
    expect(a("user", "u1")).toBe(b("user", "u1"));
    expect(a("user", "u1")).toMatch(/^p_[0-9a-f]{20}$/);
    expect(a("user", "u1")).not.toBe(a("splus", "u1"));
    expect(a("user", null)).toBeNull();
    const other = pseudonymizer(Uint8Array.from({ length: 32 }, () => 9));
    expect(other("user", "u1")).not.toBe(a("user", "u1"));
  });
  it("key text round trip and validation", () => {
    expect(keyFromText(keyToText(key))).toEqual(key);
    expect(() => keyFromText("abc")).toThrow();
    expect(() => pseudonymizer(new Uint8Array(8))).toThrow();
  });
});
