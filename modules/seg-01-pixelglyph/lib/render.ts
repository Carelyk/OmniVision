import { baseCellSize } from "./presets";
import type { CellColor, GlyphMode, SelectionRect } from "./types";

export interface RenderGrid {
  lines: readonly string[];
  cols: number;
  rows: number;
  colors?: Record<string, CellColor>;
}

export interface RenderOptions {
  background: string;
  foreground: string;
  mode: GlyphMode;
  /** Bitmap scale factor (1 for preview, 3 for PNG export). */
  scale?: number;
  /** Device pixel ratio multiplier for crisp previews. */
  dpr?: number;
  fontFamily: string;
  gridLines?: boolean;
  /** Draw coordinate rulers along the top and left cell edges. */
  rulers?: boolean;
  selection?: SelectionRect | null;
  /** Cells highlighted as a shape or marquee drag ghost. */
  ghostCells?: readonly number[] | null;
  ghostChar?: string | null;
  textCursor?: number | null;
  /** Paint the global background rectangle (false for transparent exports). */
  paintBackground?: boolean;
  /** Custom cell size override (used by Animated Glyph Timeline frames). */
  cellSize?: { w: number; h: number; fontSize: number };
}

export interface RenderMetrics {
  cellW: number;
  cellH: number;
  fontSize: number;
  cssW: number;
  cssH: number;
}

export function renderMetrics(grid: Pick<RenderGrid, "cols" | "rows">, mode: GlyphMode, cellOverride?: { w: number; h: number; fontSize: number }): RenderMetrics {
  const cell = cellOverride ?? baseCellSize(mode);
  return {
    cellW: cell.w,
    cellH: cell.h,
    fontSize: cell.fontSize,
    cssW: Math.max(1, Math.round(grid.cols * cell.w)),
    cssH: Math.max(1, Math.round(grid.rows * cell.h)),
  };
}

export function drawGlyphGrid(
  canvas: HTMLCanvasElement,
  grid: RenderGrid,
  options: RenderOptions,
): RenderMetrics {
  const scale = options.scale ?? 1;
  const dpr = options.dpr ?? 1;
  const pixelScale = scale * dpr;
  const metrics = renderMetrics(grid, options.mode, options.cellSize);
  const { cellW: w, cellH: h, fontSize, cssW, cssH } = metrics;
  const targetW = Math.max(1, Math.round(cssW * pixelScale));
  const targetH = Math.max(1, Math.round(cssH * pixelScale));
  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW;
    canvas.height = targetH;
  }
  canvas.style.width = `${cssW}px`;
  canvas.style.height = `${cssH}px`;
  const ctx = canvas.getContext("2d");
  if (!ctx) return metrics;
  ctx.setTransform(pixelScale, 0, 0, pixelScale, 0, 0);
  ctx.clearRect(0, 0, cssW, cssH);
  if (options.paintBackground !== false) {
    ctx.fillStyle = options.background;
    ctx.fillRect(0, 0, cssW, cssH);
  }

  ctx.font = `${fontSize}px ${options.fontFamily}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const colors = grid.colors ?? {};

  for (let r = 0; r < grid.rows; r++) {
    const cells = Array.from(grid.lines[r] ?? "");
    for (let c = 0; c < grid.cols; c++) {
      const index = r * grid.cols + c;
      const ch = cells[c] ?? " ";
      const cellColor = colors[String(index)];
      if (cellColor?.bg && cellColor.bg !== options.background) {
        ctx.fillStyle = cellColor.bg;
        ctx.fillRect(c * w, r * h, w, h);
      }
      if (ch === " " || ch === "\u2800") continue;
      ctx.fillStyle = cellColor?.fg ?? options.foreground;
      ctx.fillText(ch, c * w + w / 2, r * h + h / 2);
    }
  }

  if (options.gridLines) {
    ctx.strokeStyle = "rgba(148, 148, 170, 0.28)";
    ctx.lineWidth = 0.5;
    ctx.beginPath();
    for (let c = 1; c < grid.cols; c++) {
      const x = Math.round(c * w) + 0.25;
      ctx.moveTo(x, 0);
      ctx.lineTo(x, cssH);
    }
    for (let r = 1; r < grid.rows; r++) {
      const y = Math.round(r * h) + 0.25;
      ctx.moveTo(0, y);
      ctx.lineTo(cssW, y);
    }
    ctx.stroke();
  }

  if (options.rulers) {
    ctx.save();
    ctx.font = "7px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    ctx.fillStyle = "rgba(167, 139, 250, 0.85)";
    for (let c = 0; c < grid.cols; c += 5) {
      ctx.fillText(String(c), c * w + 1, 1);
    }
    for (let r = 5; r < grid.rows; r += 5) {
      ctx.fillText(String(r), 1, r * h + 1);
    }
    ctx.restore();
  }

  if (options.ghostCells && options.ghostCells.length > 0) {
    ctx.fillStyle = "rgba(139, 92, 246, 0.4)";
    for (const index of options.ghostCells) {
      const r = Math.floor(index / grid.cols);
      const c = index % grid.cols;
      if (c < 0 || c >= grid.cols || r < 0 || r >= grid.rows) continue;
      ctx.fillRect(c * w, r * h, w, h);
    }
    if (options.ghostChar && options.ghostChar !== " ") {
      ctx.fillStyle = options.foreground;
      for (const index of options.ghostCells) {
        const r = Math.floor(index / grid.cols);
        const c = index % grid.cols;
        if (c < 0 || c >= grid.cols || r < 0 || r >= grid.rows) continue;
        ctx.fillText(options.ghostChar, c * w + w / 2, r * h + h / 2);
      }
    }
  }

  if (options.selection) {
    const s = options.selection;
    ctx.save();
    ctx.strokeStyle = "#A78BFA";
    ctx.lineWidth = 1.25;
    ctx.setLineDash([4, 3]);
    ctx.strokeRect(s.x * w + 0.75, s.y * h + 0.75, s.w * w - 1.5, s.h * h - 1.5);
    ctx.restore();
  }

  if (typeof options.textCursor === "number" && options.textCursor >= 0) {
    const r = Math.floor(options.textCursor / grid.cols);
    const c = options.textCursor % grid.cols;
    ctx.save();
    ctx.strokeStyle = "#FBBF24";
    ctx.lineWidth = 1.5;
    ctx.strokeRect(c * w + 0.75, r * h + 0.75, w - 1.5, h - 1.5);
    ctx.restore();
  }

  return metrics;
}

export function exportPngBlob(
  grid: RenderGrid,
  options: Omit<RenderOptions, "scale" | "dpr" | "gridLines" | "selection" | "ghostCells" | "ghostChar" | "textCursor">,
  scale = 3,
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const canvas = document.createElement("canvas");
    try {
      drawGlyphGrid(canvas, grid, { ...options, scale, dpr: 1 });
    } catch (error) {
      reject(error instanceof Error ? error : new Error("PNG encoding failed"));
      return;
    }
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error("PNG encoding failed"));
    }, "image/png");
  });
}
