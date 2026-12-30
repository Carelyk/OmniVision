import { baseCellSize } from "./presets";
import type { FontOption, GlyphMode } from "./types";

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
    .replace(/"/g, "&quot;");
}

export function buildHtmlSnippet(
  lines: readonly string[],
  background: string,
  foreground: string,
  mode: GlyphMode,
  font: FontOption,
): string {
  const { w, h, fontSize } = baseCellSize(mode);
  const letterSpacing = mode === "braille" ? 0 : Number((w - fontSize * 0.6).toFixed(2));
  const body = lines.map(escapeHtml).join("\n");
  return [
    `<pre style="margin:0;padding:16px;background:${background};color:${foreground};font-family:${fontFamilyForExport(font)};font-size:${fontSize}px;line-height:${h}px;letter-spacing:${letterSpacing}px;white-space:pre;overflow:auto">${body}</pre>`,
  ].join("\n");
}

export function buildSvgMarkup(
  lines: readonly string[],
  background: string,
  foreground: string,
  mode: GlyphMode,
  font: FontOption,
): string {
  const { w, h, fontSize } = baseCellSize(mode);
  const cols = lines[0]?.length ?? 0;
  const rows = lines.length;
  const width = Math.max(1, Math.round(cols * w));
  const height = Math.max(1, Math.round(rows * h));
  const family = escapeHtml(fontFamilyForExport(font));
  const parts: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="PixelGlyph output">`,
    `  <rect width="${width}" height="${height}" fill="${escapeHtml(background)}"/>`,
    `  <g fill="${escapeHtml(foreground)}" font-family="${family}" font-size="${fontSize}" text-anchor="middle">`,
  ];
  for (let r = 0; r < rows; r++) {
    const line = lines[r];
    const y = Number((r * h + (h + fontSize) / 2 - 2).toFixed(2));
    for (let c = 0; c < line.length; c++) {
      const ch = line[c];
      if (ch === " " || ch === "\u2800") continue;
      const x = Number((c * w + w / 2).toFixed(2));
      parts.push(`    <text x="${x}" y="${y}">${escapeHtml(ch)}</text>`);
    }
  }
  parts.push("  </g>", "</svg>");
  return parts.join("\n");
}

export function exportSvgBlob(
  lines: readonly string[],
  background: string,
  foreground: string,
  mode: GlyphMode,
  font: FontOption,
): Blob {
  return new Blob([buildSvgMarkup(lines, background, foreground, mode, font)], {
    type: "image/svg+xml;charset=utf-8",
  });
}
