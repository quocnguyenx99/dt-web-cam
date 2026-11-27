import { describe, expect, it } from "vitest";
import { cleanDisplayName, normalizeName } from "./normalize";

describe("normalizeName", () => {
  it("maps @, case, whitespace, NFKC, zero-width, and control variants to the same key", () => {
    const variants = [
      "@abc",
      "@@abc",
      "abc",
      "ABC",
      " abc ",
      "\u200Babc",
      "a\u200Cbc",
      "ab\u200Dc",
      "\uFEFFabc",
      "abc\u2060",
      "\u200B@ABC\uFEFF",
      "＠ＡＢＣ",
      "a\u0000b\u0007c",
      "@ abc",
    ];
    for (const v of variants) {
      expect(normalizeName(v), `variant=${JSON.stringify(v)}`).toBe("abc");
    }
  });

  it("folds Vietnamese accents, collapses internal whitespace, and preserves non-leading @", () => {
    expect(normalizeName("  Linh   Nguyễn ")).toBe("linh nguyen");
    expect(normalizeName("ĐẶNG Thị Hồng")).toBe("dang thi hong");
    expect(normalizeName("a\t\nb   c")).toBe("a b c");
    expect(normalizeName("user@domain")).toBe("user@domain");
  });

  it("returns empty string for empty, whitespace, zero-width, or @-only input", () => {
    expect(normalizeName("")).toBe("");
    expect(normalizeName("   ")).toBe("");
    expect(normalizeName("@@@")).toBe("");
    expect(normalizeName("\u200B\u200C\u200D\uFEFF\u2060")).toBe("");
    expect(normalizeName(" @ \u200B @ ")).toBe("");
  });
});

describe("cleanDisplayName", () => {
  it("strips zero-width and control characters and collapses whitespace", () => {
    expect(cleanDisplayName("  \u200B@abc\u0000   def\uFEFF ")).toBe("@abc def");
  });
});
