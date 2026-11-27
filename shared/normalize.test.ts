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

  it("strips format, bidi, soft-hyphen, variation selector, and grapheme-joiner characters", () => {
    const invisibleChars = [
      "\u200E", // LEFT-TO-RIGHT MARK
      "\u200F", // RIGHT-TO-LEFT MARK
      "\u00AD", // SOFT HYPHEN
      "\u202A", // LEFT-TO-RIGHT EMBEDDING
      "\u2063", // INVISIBLE SEPARATOR
      "\u180E", // MONGOLIAN VOWEL SEPARATOR
      "\uFE0F", // VARIATION SELECTOR-16
      "\u034F", // COMBINING GRAPHEME JOINER
    ];
    const baseline = normalizeName("abc");
    expect(baseline).toBe("abc");

    for (const ch of invisibleChars) {
      const hex = `U+${ch.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0")}`;
      expect(normalizeName(`a${ch}bc`), `inside ${hex}`).toBe(baseline);
      expect(normalizeName(`abc${ch}`), `after ${hex}`).toBe(baseline);
    }
  });

  it("folds Vietnamese accents stably, collapses internal whitespace, and preserves non-leading @", () => {
    expect(normalizeName("  Linh   Nguyễn ")).toBe("linh nguyen");
    expect(normalizeName("ĐẶNG Thị Hồng")).toBe("dang thi hong");
    expect(normalizeName("Nguyễn Hoàng Quốc")).toBe("nguyen hoang quoc");
    expect(normalizeName("Trần Ánh Ước Ở Ấy")).toBe("tran anh uoc o ay");
    expect(normalizeName("Nguy\u0065\u0302\u0303n")).toBe("nguyen");
    expect(normalizeName("Nguy\u200Eễn\u00AD")).toBe("nguyen");
    expect(normalizeName("a\t\nb   c")).toBe("a b c");
    expect(normalizeName("user@domain")).toBe("user@domain");
  });

  it("returns empty string for empty, whitespace, invisible-only, or @-only input", () => {
    expect(normalizeName("")).toBe("");
    expect(normalizeName("   ")).toBe("");
    expect(normalizeName("@@@")).toBe("");
    expect(normalizeName("\u200B\u200C\u200D\uFEFF\u2060")).toBe("");
    expect(normalizeName("\u200E\u200F\u00AD\u202A\u2063\u180E\uFE0F\u034F")).toBe("");
    expect(normalizeName(" @ \u200B @ ")).toBe("");
  });
});

describe("cleanDisplayName", () => {
  it("strips zero-width, format, variation selector, grapheme joiner, and control characters", () => {
    expect(cleanDisplayName("  \u200B@abc\u0000   def\uFEFF ")).toBe("@abc def");
    expect(cleanDisplayName("a\u200Eb\u200Fc\u00AD\u202A\u2063\u180E\uFE0F\u034F")).toBe("abc");
    expect(cleanDisplayName("Linh\t\nNguyễn")).toBe("Linh Nguyễn");
  });
});
