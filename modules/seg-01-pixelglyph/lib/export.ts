import { baseCellSize } from "./presets";
import type { CodeLanguage, FontOption, GlyphMode } from "./types";

export const FONT_FALLBACKS: Record<FontOption, string> = {
  system: "'Inter', 'Inter Mono', ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
  jetbrains: "'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
  fira: "'Fira Code', ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
  ibm: "'IBM Plex Mono', ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
  courier: "'Courier Prime', 'Courier New', Courier, monospace",
};

const FONT_VARS: Record<FontOption, string> = {
  system: "--font-sans",
  jetbrains: "--font-jetbrains",
  fira: "--font-fira",
  ibm: "--font-ibm",
  courier: "--font-courier",
};

export interface ExportGrid {
  lines: readonly string[];
  cols: number;
  rows: number;
  colors?: Record<string, { fg?: string; bg?: string }>;
}

export function fontFamilyForCanvas(option: FontOption): string {
  if (typeof window === "undefined") return FONT_FALLBACKS[option];
  const value = getComputedStyle(document.documentElement).getPropertyValue(FONT_VARS[option]).trim();
  return value ? `${value}, ${FONT_FALLBACKS[option]}` : FONT_FALLBACKS[option];
}

export function fontFamilyForExport(option: FontOption): string {
  return FONT_FALLBACKS[option];
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

const HEX_COLOR = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;

/** Accept only plain hex colors so palette or cell colors can never inject CSS or escape sequences. */
export function safeCssColor(value: string | undefined, fallback: string): string {
  return value && HEX_COLOR.test(value) ? value : fallback;
}

export function hexToRgb(hex: string | undefined, fallback: [number, number, number]): [number, number, number] {
  if (!hex || !HEX_COLOR.test(hex)) return fallback;
  let body = hex.slice(1);
  if (body.length === 3) body = body.split("").map((ch) => ch + ch).join("");
  body = body.slice(0, 6);
  return [parseInt(body.slice(0, 2), 16), parseInt(body.slice(2, 4), 16), parseInt(body.slice(4, 6), 16)];
}

/** Replace control characters (C0, DEL, C1) so user cell content cannot inject terminal sequences. */
export function sanitizeControlChars(value: string): string {
  let out = "";
  for (const ch of Array.from(value)) {
    const code = ch.codePointAt(0) ?? 0;
    out += code < 0x20 || (code >= 0x7f && code <= 0x9f) ? " " : ch;
  }
  return out;
}

function gridRows(grid: ExportGrid): string[][] {
  const rows: string[][] = [];
  for (let r = 0; r < grid.rows; r++) {
    const cells = Array.from(grid.lines[r] ?? "");
    while (cells.length < grid.cols) cells.push(" ");
    rows.push(cells.slice(0, grid.cols));
  }
  return rows;
}

export function buildPlainText(grid: ExportGrid): string {
  return gridRows(grid).map((cells) => cells.join("")).join("\n");
}

/**
 * True-colour ANSI export.
 * Each row starts with a reset, the global palette foreground and background, then emits
 * `\x1b[38;2;R;G;Bm` / `\x1b[48;2;R;G;Bm` only when a cell changes color. Every row ends with
 * `\x1b[0m`. Control characters inside cell glyphs are replaced with spaces before output.
 */
export function buildAnsiText(grid: ExportGrid, background: string, foreground: string): string {
  const baseFg = hexToRgb(foreground, [250, 250, 250]);
  const baseBg = hexToRgb(background, [9, 9, 11]);
  const fgSgr = (rgb: [number, number, number]) => `\x1b[38;2;${rgb[0]};${rgb[1]};${rgb[2]}m`;
  const bgSgr = (rgb: [number, number, number]) => `\x1b[48;2;${rgb[0]};${rgb[1]};${rgb[2]}m`;
  const rows = gridRows(grid);
  const out: string[] = [];
  const colors = grid.colors ?? {};

  for (let r = 0; r < rows.length; r++) {
    let line = "\x1b[0m" + fgSgr(baseFg) + bgSgr(baseBg);
    let currentFg = baseFg.join(",");
    let currentBg = baseBg.join(",");
    for (let c = 0; c < rows[r].length; c++) {
      const index = r * grid.cols + c;
      const cellColor = colors[String(index)];
      const fg = hexToRgb(cellColor?.fg, baseFg);
      const bg = hexToRgb(cellColor?.bg, baseBg);
      const fgKey = fg.join(",");
      const bgKey = bg.join(",");
      if (fgKey !== currentFg) {
        line += fgSgr(fg);
        currentFg = fgKey;
      }
      if (bgKey !== currentBg) {
        line += bgSgr(bg);
        currentBg = bgKey;
      }
      line += sanitizeControlChars(rows[r][c]);
    }
    line += "\x1b[0m";
    out.push(line);
  }
  return out.join("\n") + "\x1b[0m";
}

function escapeDoubleQuoted(line: string, language: "python" | "js"): string {
  let out = "";
  for (const ch of Array.from(line)) {
    const code = ch.codePointAt(0) ?? 0;
    if (ch === "\\") out += "\\\\";
    else if (ch === "\"") out += "\\\"";
    else if (code < 0x20 || (code >= 0x7f && code <= 0x9f)) {
      const hex = code.toString(16).padStart(2, "0");
      if (language === "python") {
        out += code <= 0xff ? `\\x${hex}` : `\\u${hex.padStart(4, "0")}`;
      } else {
        out += `\\u${code.toString(16).padStart(4, "0")}`;
      }
    } else if (code === 0x2028 || code === 0x2029) {
      out += `\\u${code.toString(16)}`;
    } else {
      out += ch;
    }
  }
  return out;
}

function escapeBashSingleQuoted(line: string): string {
  const cleaned = sanitizeControlChars(line);
  return cleaned.replace(/'/g, `'\\''`);
}

/**
 * Copy-as-Code snippets. Python emits `ART = [...]` plus a print call, TypeScript/JavaScript emit a
 * string array, and Bash emits `printf '%s\n' ...` with single-quote escaping.
 */
export function buildCodeSnippet(grid: ExportGrid, language: CodeLanguage): string {
  const lines = gridRows(grid).map((cells) => cells.join(""));
  if (language === "python") {
    const body = lines.map((line) => `    "${escapeDoubleQuoted(line, "python")}",`).join("\n");
    return `ART = [\n${body}\n]\nprint("\\n".join(ART))`;
  }
  if (language === "typescript") {
    const body = lines.map((line) => `  "${escapeDoubleQuoted(line, "js")}",`).join("\n");
    return `export const ART: string[] = [\n${body}\n];`;
  }
  if (language === "javascript") {
    const body = lines.map((line) => `  "${escapeDoubleQuoted(line, "js")}",`).join("\n");
    return `const ART = [\n${body}\n];`;
  }
  const args = lines.map((line) => `'${escapeBashSingleQuoted(line)}'`).join(" ");
  return `printf '%s\\n' ${args}`;
}

function styleKey(color?: { fg?: string; bg?: string }): string {
  return `${color?.fg ?? ""}|${color?.bg ?? ""}`;
}

export function buildHtmlSnippet(
  grid: ExportGrid,
  background: string,
  foreground: string,
  mode: GlyphMode,
  font: FontOption,
): string {
  const { w, h, fontSize } = baseCellSize(mode);
  const letterSpacing = mode === "braille" ? 0 : Number((w - fontSize * 0.6).toFixed(2));
  const rows = gridRows(grid);
  const colors = grid.colors ?? {};
  const bg = safeCssColor(background, "#09090B");
  const fg = safeCssColor(foreground, "#FAFAFA");
  const body: string[] = [];
  for (let r = 0; r < rows.length; r++) {
    let line = "";
    let runKey = "";
    let runText = "";
    const flush = () => {
      if (!runText) return;
      if (runKey === "|") {
        line += escapeHtml(runText);
      } else {
        const [cellFg, cellBg] = runKey.split("|");
        const styles: string[] = [];
        if (cellFg) styles.push(`color:${safeCssColor(cellFg, fg)}`);
        if (cellBg) styles.push(`background:${safeCssColor(cellBg, bg)}`);
        line += `<span style="${styles.join(";")}">${escapeHtml(runText)}</span>`;
      }
      runText = "";
    };
    for (let c = 0; c < rows[r].length; c++) {
      const color = colors[String(r * grid.cols + c)];
      const key = styleKey(color);
      if (key !== runKey) {
        flush();
        runKey = key;
      }
      runText += rows[r][c];
    }
    flush();
    body.push(line);
  }
  return [
    `<pre style="margin:0;padding:16px;background:${bg};color:${fg};font-family:${fontFamilyForExport(font)};font-size:${fontSize}px;line-height:${h}px;letter-spacing:${letterSpacing}px;white-space:pre;overflow:auto">${body.join("\n")}</pre>`,
  ].join("\n");
}

export function buildSvgMarkup(
  grid: ExportGrid,
  background: string,
  foreground: string,
  mode: GlyphMode,
  font: FontOption,
): string {
  const { w, h, fontSize } = baseCellSize(mode);
  const cols = grid.cols;
  const rows = grid.rows;
  const width = Math.max(1, Math.round(cols * w));
  const height = Math.max(1, Math.round(rows * h));
  const family = escapeHtml(fontFamilyForExport(font));
  const bg = safeCssColor(background, "#09090B");
  const fg = safeCssColor(foreground, "#FAFAFA");
  const colors = grid.colors ?? {};
  const parts: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="PixelGlyph output">`,
    `  <rect width="${width}" height="${height}" fill="${escapeHtml(bg)}"/>`,
  ];
  // Per-cell background overrides first so glyphs always render on top.
  const rowCells = gridRows(grid);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const cellColor = colors[String(r * cols + c)];
      if (cellColor?.bg && HEX_COLOR.test(cellColor.bg)) {
        const x = Number((c * w).toFixed(2));
        const y = Number((r * h).toFixed(2));
        parts.push(`  <rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${escapeHtml(cellColor.bg)}"/>`);
      }
    }
  }
  parts.push(`  <g font-family="${family}" font-size="${fontSize}" text-anchor="middle">`);
  for (let r = 0; r < rows; r++) {
    const y = Number((r * h + (h + fontSize) / 2 - 2).toFixed(2));
    for (let c = 0; c < cols; c++) {
      const ch = rowCells[r][c];
      if (ch === " " || ch === "\u2800") continue;
      const cellColor = colors[String(r * cols + c)];
      const fill = HEX_COLOR.test(cellColor?.fg ?? "") ? (cellColor?.fg as string) : fg;
      const x = Number((c * w + w / 2).toFixed(2));
      parts.push(`    <text x="${x}" y="${y}" fill="${escapeHtml(fill)}">${escapeHtml(ch)}</text>`);
    }
  }
  parts.push("  </g>", "</svg>");
  return parts.join("\n");
}

export function exportSvgBlob(
  grid: ExportGrid,
  background: string,
  foreground: string,
  mode: GlyphMode,
  font: FontOption,
): Blob {
  return new Blob([buildSvgMarkup(grid, background, foreground, mode, font)], {
    type: "image/svg+xml;charset=utf-8",
  });
}
