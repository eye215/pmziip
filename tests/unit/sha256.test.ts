import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { Sha256 } from "../../src/lib/coach-db/sha256";

describe("incremental SHA-256", () => {
  it("matches node crypto for any split and length", () => {
    for (const n of [0, 1, 55, 56, 63, 64, 65, 119, 120, 1000, 100_000]) {
      const text = Array.from({ length: n }, (_, i) => String.fromCharCode(44032 + (i % 50))).join("");
      const want = createHash("sha256").update(text, "utf8").digest("hex");
      expect(new Sha256().update(text).hex()).toBe(want);
      const h = new Sha256();
      for (let i = 0; i < text.length; i += 37) h.update(text.slice(i, i + 37));
      expect(h.hex()).toBe(want);
    }
  });
});
