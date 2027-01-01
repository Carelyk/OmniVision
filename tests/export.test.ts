import { describe, expect, test } from "bun:test";
import {
  buildAnsiText,
  buildCodeSnippet,
  buildHtmlSnippet,
  buildPlainText,
  buildSvgMarkup,
  fontFamilyForExport,
  hexToRgb,
  safeCssColor,
  sanitizeControlChars,
} from "../modules/seg-01-pixelglyph/lib/export";

const SGR = /\x1b\[[0-9;]*m/g;

describe("export color and control-character safety", () => {
  test("safeCssColor accepts only hex colors", () => {
    expect(safeCssColor("#abc", "#000000")).toBe("#abc");
    expect(safeCssColor("#112233", "#000000")).toBe("#112233");
    expect(safeCssColor("#112233cc", "#000000")).toBe("#112233cc");
    expect(safeCssColor("#fff;background:url(x)", "#000000")).toBe("#000000");
    expect(safeCssColor("red", "#000000")).toBe("#000000");
    expect(safeCssColor(undefined, "#000000")).toBe("#000000");
  });

  test("hexToRgb expands short hex and falls back on invalid input", () => {
    expect(hexToRgb("#ff8000", [0, 0, 0])).toEqual([255, 128, 0]);
    expect(hexToRgb("#fff", [0, 0, 0])).toEqual([255, 255, 255]);
    expect(hexToRgb("#11223380", [0, 0, 0])).toEqual([17, 34, 51]);
    expect(hexToRgb("rgb(1,2,3)", [9, 9, 9])).toEqual([9, 9, 9]);
  });

  test("sanitizeControlChars removes C0, DEL and C1 characters", () => {
    const dirty = "a\x1b[31mb\x07c\x7fd\u009bc";
    const clean = sanitizeControlChars(dirty);
    expect(clean).toBe("a [31mb c d c");
    expect(/[\x00-\x1f\x7f-\x9f]/.test(clean)).toBe(false);
  });

  test("fontFamilyForExport exposes a usable fallback stack", () => {
    expect(fontFamilyForExport("jetbrains")).toContain("JetBrains Mono");
    expect(fontFamilyForExport("courier")).toContain("Courier New");
  });
});

describe("plain text and ANSI export", () => {
  test("buildPlainText pads short rows to cols", () => {
    expect(buildPlainText({ lines: ["A"], cols: 3, rows: 2 })).toBe("A  \n   ");
  });

  test("buildAnsiText emits true-colour SGR sequences with per-cell changes", () => {
    const out = buildAnsiText(
      {
        lines: ["AB"],
        cols: 2,
        rows: 1,
        colors: { "0": { fg: "#FF0000", bg: "#00FF00" }, "1": { fg: "#0000FF" } },
      },
      "#09090B",
      "#FAFAFA",
    );
    expect(out.startsWith("\x1b[0m\x1b[38;2;250;250;250m\x1b[48;2;9;9;11m")).toBe(true);
    expect(out).toContain("\x1b[38;2;255;0;0m");
    expect(out).toContain("\x1b[48;2;0;255;0m");
    expect(out).toContain("\x1b[38;2;0;0;255m");
    expect(out).toContain("\x1b[48;2;9;9;11m");
    expect(out.endsWith("\x1b[0m\x1b[0m")).toBe(true);
    expect(out.replace(SGR, "")).toBe("AB");
  });

  test("buildAnsiText neutralizes escape sequences embedded in cell glyphs", () => {
    const out = buildAnsiText({ lines: ["\x1b[31mB"], cols: 6, rows: 1 }, "#000000", "#FFFFFF");
    const visible = out.replace(SGR, "");
    expect(visible).toBe(" [31mB");
    expect(visible).not.toContain("\x1b");
  });

  test("buildAnsiText resets colors for every row", () => {
    const out = buildAnsiText({ lines: ["A", "B"], cols: 1, rows: 2 }, "#000000", "#FFFFFF");
    const rows = out.split("\n");
    expect(rows.length).toBe(2);
    expect(rows[0].startsWith("\x1b[0m")).toBe(true);
    expect(rows[0].endsWith("\x1b[0m")).toBe(true);
  });
});

describe("copy as code", () => {
  const grid = { lines: ['A"B\\C', "tab\there", "it's \x01"], cols: 8, rows: 3 };

  test("Python snippet emits ART list and print call with escaping", () => {
    const code = buildCodeSnippet(grid, "python");
    expect(code.startsWith("ART = [\n")).toBe(true);
    expect(code).toContain('    "A\\"B\\\\C   ",');
    expect(code).toContain('    "tab\\x09here",');
    expect(code).toContain('    "it\'s \\x01  ",');
    expect(code.endsWith('print("\\n".join(ART))')).toBe(true);
  });

  test("TypeScript and JavaScript snippets escape quotes and control characters", () => {
    const ts = buildCodeSnippet(grid, "typescript");
    expect(ts.startsWith("export const ART: string[] = [\n")).toBe(true);
    expect(ts).toContain('  "A\\"B\\\\C   ",');
    expect(ts).toContain('  "tab\\u0009here",');
    expect(ts).toContain('  "it\'s \\u0001  ",');
    expect(ts.endsWith("];")).toBe(true);

    const js = buildCodeSnippet(grid, "javascript");
    expect(js.startsWith("const ART = [\n")).toBe(true);
    expect(js).toContain('  "tab\\u0009here",');
  });

  test("Bash snippet uses printf with single-quote escaping and strips control chars", () => {
    const bash = buildCodeSnippet(grid, "bash");
    expect(bash.startsWith("printf '%s\\n' ")).toBe(true);
    expect(bash).toContain(`'A"B\\C   '`);
    expect(bash).toContain(`'tab here'`);
    expect(bash).toContain(`'it'\\''s    '`);
    expect(bash).not.toContain("\x01");
    expect(bash).not.toContain("\t");
  });

  test("snippets escape line/paragraph separators in JS strings", () => {
    const js = buildCodeSnippet({ lines: ["a\u2028b\u2029c"], cols: 5, rows: 1 }, "javascript");
    expect(js).toContain('"a\\u2028b\\u2029c"');
  });
});

describe("HTML and SVG export", () => {
  test("HTML snippet applies per-cell colors and escapes markup", () => {
    const html = buildHtmlSnippet(
      {
        lines: ["A<B"],
        cols: 3,
        rows: 1,
        colors: { "2": { fg: "#FF0000", bg: "#00FF00" }, "1": { fg: "#fff;background:url(x)" } },
      },
      "#09090B",
      "#FAFAFA",
      "blocks",
      "jetbrains",
    );
    expect(html.startsWith("<pre ")).toBe(true);
    expect(html).toContain("A<span");
    expect(html).toContain("&lt;");
    expect(html).toContain('<span style="color:#FF0000;background:#00FF00">B</span>');
    expect(html).not.toContain("url(");
    expect(html).toContain("JetBrains Mono");
  });

  test("SVG markup draws the background, per-cell background rects and glyph colors", () => {
    const svg = buildSvgMarkup(
      {
        lines: ["A B"],
        cols: 3,
        rows: 1,
        colors: { "0": { fg: "#FF0000" }, "2": { bg: "#00FF00", fg: "#0000FF" } },
      },
      "#09090B",
      "#FAFAFA",
      "blocks",
      "system",
    );
    expect(svg.startsWith("<svg ")).toBe(true);
    expect(svg).toContain('<rect width="24" height="16" fill="#09090B"/>');
    expect(svg).toContain('<rect x="16" y="0" width="8" height="16" fill="#00FF00"/>');
    expect(svg).toContain('fill="#FF0000">A</text>');
    expect(svg).toContain('fill="#0000FF">B</text>');
    expect(svg).not.toContain("> </text>");
    expect(svg.trim().endsWith("</svg>")).toBe(true);
  });

  test("SVG escapes markup in cell glyphs and rejects non-hex colors", () => {
    const svg = buildSvgMarkup(
      {
        lines: ["<&"],
        cols: 2,
        rows: 1,
        colors: { "0": { fg: "url(x)", bg: "red" } },
      },
      "#09090B",
      "#FAFAFA",
      "letters",
      "system",
    );
    expect(svg).toContain("&lt;</text>");
    expect(svg).toContain("&amp;</text>");
    expect(svg).not.toContain("url(");
    expect(svg).not.toContain('fill="red"');
    expect(svg).toContain('fill="#FAFAFA">');
  });
});
