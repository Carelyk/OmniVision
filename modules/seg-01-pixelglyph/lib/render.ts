import { baseCellSize } from "./presets";
import type { GlyphMode } from "./types";

export function drawGlyphGrid(
  canvas: HTMLCanvasElement,
  lines: readonly string[],
  background: string,
  foreground: string,
  mode: GlyphMode,
  scale: number,
  fontFamily: string,
): void {
  const { w, h, fontSize } = baseCellSize(mode);
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const pixelScale = scale * dpr;
  const cols = Math.max(1, lines[0]?.length ?? 1);
  const rows = Math.max(1, lines.length);
  const cssW = Math.round(cols * w);
  const cssH = Math.round(rows * h);
  const targetW = Math.max(1, Math.round(cssW * pixelScale));
  const targetH = Math.max(1, Math.round(cssH * pixelScale));
  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW;
    canvas.height = targetH;
  }
  canvas.style.width = `${cssW}px`;
  canvas.style.height = `${cssH}px`;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.setTransform(pixelScale, 0, 0, pixelScale, 0, 0);
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, cssW, cssH);
  ctx.fillStyle = foreground;
  ctx.font = `${fontSize}px ${fontFamily}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (let r = 0; r < lines.length; r++) {
    const line = lines[r];
    const y = r * h + h / 2;
    for (let c = 0; c < line.length; c++) {
      const ch = line[c];
      if (ch === " " || ch === "\u2800") continue;
      ctx.fillText(ch, c * w + w / 2, y);
    }
  }
}

export function exportPngBlob(
  lines: readonly string[],
  background: string,
  foreground: string,
  mode: GlyphMode,
  fontFamily: string,
  scale = 3,
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const canvas = document.createElement("canvas");
    drawGlyphGrid(canvas, lines, background, foreground, mode, scale, fontFamily);
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error("PNG encoding failed"));
    }, "image/png");
  });
}
