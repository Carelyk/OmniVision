import type {
  CellColor,
  ClipboardCells,
  ComposedGrid,
  FrameStyle,
  GlyphDocument,
  GlyphLayer,
  GlyphMode,
  GlyphSnapshot,
  MirrorAxis,
  ResizeAnchor,
  SelectionRect,
  ShapeTool,
} from "./types";

/**
 * Pure multi-layer glyph document operations.
 * Every function returns a new document (or the same reference when nothing changed).
 *
 * Layer order: `layers[0]` is the bottom layer, the last entry is the top layer.
 * Blank rules: " " and "\u2800" (Braille blank) both count as empty cells.
 * Colors: `colorMap[cellIndex]` stores optional per-cell foreground/background hex colors.
 */

export const BRAILLE_BLANK = "\u2800";

let layerSequence = 0;

export function newLayerId(): string {
  layerSequence += 1;
  return `layer-${Date.now().toString(36)}-${layerSequence.toString(36)}`;
}

export function isBlankGlyph(ch: string): boolean {
  return ch === " " || ch === BRAILLE_BLANK || ch === "";
}

export function blankChar(mode: GlyphMode): string {
  return mode === "braille" ? BRAILLE_BLANK : " ";
}

export function cellIndex(cols: number, col: number, row: number): number {
  return row * cols + col;
}

export function cellKey(index: number): string {
  return String(index);
}

function rowToCells(line: string | undefined, cols: number): string[] {
  const cells = line ? Array.from(line) : [];
  while (cells.length < cols) cells.push(" ");
  return cells.length > cols ? cells.slice(0, cols) : cells;
}

function normalizeLayerGrid(grid: string[] | undefined, cols: number, rows: number): string[] {
  const out: string[] = new Array(rows);
  for (let r = 0; r < rows; r++) {
    out[r] = rowToCells(grid?.[r], cols).join("");
  }
  return out;
}

function cloneColorMap(map: Record<string, CellColor>): Record<string, CellColor> {
  const out: Record<string, CellColor> = {};
  for (const key of Object.keys(map)) {
    const value = map[key];
    if (value && (value.fg !== undefined || value.bg !== undefined)) out[key] = { ...value };
  }
  return out;
}

export function makeLayer(
  id: string,
  name: string,
  cols: number,
  rows: number,
  grid?: string[],
  colorMap?: Record<string, CellColor>,
): GlyphLayer {
  const blank = " ".repeat(Math.max(1, cols));
  return {
    id,
    name,
    visible: true,
    locked: false,
    grid: grid ? normalizeLayerGrid(grid, cols, rows) : new Array<string>(rows).fill(blank),
    colorMap: colorMap ? cloneColorMap(colorMap) : {},
  };
}

/** Build a one-layer document from engine output lines. */
export function createDocument(
  lines: readonly string[],
  cols: number,
  rows: number,
  options?: { name?: string; id?: string; mode?: GlyphMode },
): GlyphDocument {
  const safeCols = Math.max(1, cols);
  const safeRows = Math.max(1, rows);
  const id = options?.id ?? newLayerId();
  const layer = makeLayer(id, options?.name ?? "Base", safeCols, safeRows, lines.slice(0, safeRows));
  void options?.mode;
  return { cols: safeCols, rows: safeRows, layers: [layer], activeLayerId: id };
}

export function blankDocument(cols: number, rows: number, options?: { name?: string }): GlyphDocument {
  const safeCols = Math.max(1, cols);
  const safeRows = Math.max(1, rows);
  const id = newLayerId();
  return {
    cols: safeCols,
    rows: safeRows,
    layers: [makeLayer(id, options?.name ?? "Base", safeCols, safeRows)],
    activeLayerId: id,
  };
}

export function normalizeDocument(doc: GlyphDocument): GlyphDocument {
  const cols = Math.max(1, doc.cols);
  const rows = Math.max(1, doc.rows);
  const layers = doc.layers.length > 0 ? doc.layers : [makeLayer(newLayerId(), "Base", cols, rows)];
  let changed = cols !== doc.cols || rows !== doc.rows || doc.layers.length === 0;
  const normalized = layers.map((layer) => {
    const grid = normalizeLayerGrid(layer.grid, cols, rows);
    const gridChanged = grid.some((line, i) => line !== layer.grid[i]) || layer.grid.length !== rows;
    if (gridChanged) changed = true;
    return gridChanged ? { ...layer, grid } : layer;
  });
  const activeExists = normalized.some((layer) => layer.id === doc.activeLayerId);
  if (!activeExists) changed = true;
  if (!changed) return doc;
  return {
    cols,
    rows,
    layers: normalized,
    activeLayerId: activeExists ? doc.activeLayerId : normalized[normalized.length - 1].id,
  };
}

export function activeLayer(doc: GlyphDocument): GlyphLayer | null {
  return doc.layers.find((layer) => layer.id === doc.activeLayerId) ?? doc.layers[doc.layers.length - 1] ?? null;
}

export function activeLayerIndex(doc: GlyphDocument): number {
  const index = doc.layers.findIndex((layer) => layer.id === doc.activeLayerId);
  return index >= 0 ? index : doc.layers.length - 1;
}

export function isLayerEditable(layer: GlyphLayer | null | undefined): layer is GlyphLayer {
  return Boolean(layer && layer.visible && !layer.locked);
}

function replaceLayer(doc: GlyphDocument, layerId: string, next: GlyphLayer): GlyphDocument {
  let changed = false;
  const layers = doc.layers.map((layer) => {
    if (layer.id !== layerId) return layer;
    if (layer === next) return layer;
    changed = true;
    return next;
  });
  return changed ? { ...doc, layers } : doc;
}

function updateActiveLayer(doc: GlyphDocument, updater: (layer: GlyphLayer) => GlyphLayer): GlyphDocument {
  const layer = activeLayer(doc);
  if (!layer || !isLayerEditable(layer)) return doc;
  const next = updater(layer);
  if (next === layer) return doc;
  return replaceLayer(doc, layer.id, next);
}

/** Read a cell from a layer (out-of-range returns blank). */
export function readLayerCell(layer: GlyphLayer, cols: number, index: number): string {
  const row = Math.floor(index / cols);
  const col = index % cols;
  const cells = rowToCells(layer.grid[row], cols);
  return cells[col] ?? " ";
}

export function colorEquals(a: CellColor | undefined, b: CellColor | undefined): boolean {
  return (a?.fg ?? "") === (b?.fg ?? "") && (a?.bg ?? "") === (b?.bg ?? "");
}

function mergeCellColor(existing: CellColor | undefined, patch: CellColor): CellColor | undefined {
  const next: CellColor = { ...(existing ?? {}) };
  if (patch.fg !== undefined) next.fg = patch.fg;
  if (patch.bg !== undefined) next.bg = patch.bg;
  if (next.fg === undefined && next.bg === undefined) return undefined;
  return next;
}

/**
 * Paint a batch of cells on the active layer.
 * `color` undefined keeps existing cell colors, an object patches them, "clear" removes them.
 * Locked or hidden layers are never modified.
 */
export function setCells(
  doc: GlyphDocument,
  cells: readonly number[],
  value: string,
  color?: CellColor | "clear",
): GlyphDocument {
  if (cells.length === 0) return doc;
  const ch = Array.from(value)[0] ?? " ";
  return updateActiveLayer(doc, (layer) => {
    const grid = layer.grid.slice();
    const rowsTouched = new Set<number>();
    const rowCells = new Map<number, string[]>();
    const colorMap = { ...layer.colorMap };
    let changed = false;

    for (const rawIndex of cells) {
      if (rawIndex < 0 || rawIndex >= doc.cols * doc.rows) continue;
      const row = Math.floor(rawIndex / doc.cols);
      const col = rawIndex % doc.cols;
      let arr = rowCells.get(row);
      if (!arr) {
        arr = rowToCells(grid[row], doc.cols);
        rowCells.set(row, arr);
      }
      if (arr[col] !== ch) {
        arr[col] = ch;
        rowsTouched.add(row);
        changed = true;
      }
      const key = cellKey(rawIndex);
      if (color === "clear") {
        if (colorMap[key] !== undefined) {
          delete colorMap[key];
          changed = true;
        }
      } else if (color) {
        const merged = mergeCellColor(colorMap[key], color);
        if (!colorEquals(merged, colorMap[key])) {
          if (merged) colorMap[key] = merged;
          else delete colorMap[key];
          changed = true;
        }
      }
    }

    if (!changed) return layer;
    for (const row of rowsTouched) {
      grid[row] = (rowCells.get(row) ?? []).join("");
    }
    return { ...layer, grid, colorMap };
  });
}

export interface ComposedCell {
  ch: string;
  color?: CellColor;
  /** Index of the layer that supplied the visible glyph, or -1 for an empty cell. */
  layerIndex: number;
}

/** Resolve the visible glyph and color for one cell using bottom-to-top composition. */
export function composeCell(doc: GlyphDocument, index: number): ComposedCell {
  const row = Math.floor(index / doc.cols);
  const col = index % doc.cols;
  let ch = " ";
  let color: CellColor | undefined;
  let layerIndex = -1;
  for (let i = 0; i < doc.layers.length; i++) {
    const layer = doc.layers[i];
    if (!layer.visible) continue;
    const cell = rowToCells(layer.grid[row], doc.cols)[col] ?? " ";
    const own = layer.colorMap[cellKey(index)];
    if (!isBlankGlyph(cell)) {
      ch = cell;
      layerIndex = i;
      color = own ? { ...own } : undefined;
    } else if (own) {
      color = { ...own };
    }
  }
  return { ch, color, layerIndex };
}

/**
 * Composite all visible layers (bottom to top) into the grid shown in preview and exports.
 * `fillBlank` is the character used for empty cells (Braille passes U+2800, other modes use a space).
 */
export function composeDocument(doc: GlyphDocument, fillBlank = " "): ComposedGrid {
  const { cols, rows } = doc;
  const lines: string[] = new Array(rows);
  const colors: Record<string, CellColor> = {};
  let glyphs = 0;
  const blankFill = Array.from(fillBlank)[0] ?? " ";

  for (let r = 0; r < rows; r++) lines[r] = blankFill.repeat(cols);

  for (const layer of doc.layers) {
    if (!layer.visible) continue;
    for (let r = 0; r < rows; r++) {
      const cells = rowToCells(layer.grid[r], cols);
      const out = Array.from(lines[r]);
      for (let c = 0; c < cols; c++) {
        const index = r * cols + c;
        const key = cellKey(index);
        const ch = cells[c];
        const own = layer.colorMap[key];
        if (!isBlankGlyph(ch)) {
          if (out[c] === " " || out[c] === BRAILLE_BLANK) glyphs += 1;
          else if (ch === " " || ch === BRAILLE_BLANK) glyphs -= 1;
          out[c] = ch;
          if (own) colors[key] = { ...own };
          else delete colors[key];
        } else if (own) {
          colors[key] = { ...own };
        }
      }
      lines[r] = out.join("");
    }
  }
  return { lines, cols, rows, glyphs, colors };
}

export function countDocumentGlyphs(doc: GlyphDocument): number {
  return composeDocument(doc).glyphs;
}

export interface FloodFillOptions {
  /** Also require the same per-cell color (fg + bg) as the start cell. */
  matchColor?: boolean;
  color?: CellColor | "clear";
}

/**
 * Four-direction BFS flood fill on the active layer only.
 * Matching rule: the cell must have the same character as the start cell; with `matchColor`,
 * it must also have identical per-cell fg/bg colors. Movement never crosses the canvas edge or
 * cells that do not match. Locked/hidden layers are refused (document returned unchanged).
 */
export function floodFill(
  doc: GlyphDocument,
  startIndex: number,
  replacement: string,
  options: FloodFillOptions = {},
): GlyphDocument {
  const layer = activeLayer(doc);
  if (!layer || !isLayerEditable(layer)) return doc;
  const { cols, rows } = doc;
  if (startIndex < 0 || startIndex >= cols * rows) return doc;
  const startRow = Math.floor(startIndex / cols);
  const startCol = startIndex % cols;
  const first = rowToCells(layer.grid[startRow], cols);
  const targetChar = first[startCol] ?? " ";
  const targetColor = layer.colorMap[cellKey(startIndex)];
  const replacementChar = Array.from(replacement)[0] ?? " ";
  if (
    targetChar === replacementChar &&
    (options.color === undefined ||
      (options.color === "clear" ? targetColor === undefined : colorEquals(options.color, targetColor)))
  ) {
    return doc;
  }

  const visited = new Uint8Array(cols * rows);
  const queue = new Int32Array(cols * rows);
  let head = 0;
  let tail = 0;
  const matches = (index: number): boolean => {
    const r = Math.floor(index / cols);
    const c = index % cols;
    const ch = rowToCells(layer.grid[r], cols)[c] ?? " ";
    if (ch !== targetChar) return false;
    if (!options.matchColor) return true;
    return colorEquals(layer.colorMap[cellKey(index)], targetColor);
  };
  if (!matches(startIndex)) return doc;
  visited[startIndex] = 1;
  queue[tail++] = startIndex;
  const cells: number[] = [];

  while (head < tail) {
    const index = queue[head++];
    cells.push(index);
    const r = Math.floor(index / cols);
    const c = index % cols;
    const neighbors: number[] = [];
    if (c > 0) neighbors.push(index - 1);
    if (c < cols - 1) neighbors.push(index + 1);
    if (r > 0) neighbors.push(index - cols);
    if (r < rows - 1) neighbors.push(index + cols);
    for (const next of neighbors) {
      if (visited[next]) continue;
      if (!matches(next)) continue;
      visited[next] = 1;
      queue[tail++] = next;
    }
  }
  return setCells(doc, cells, replacementChar, options.color);
}

/** Set of cells along a Bresenham line, inclusive. */
export function rasterLine(cols: number, x0: number, y0: number, x1: number, y1: number): number[] {
  const out: number[] = [];
  let x = x0;
  let y = y0;
  const dx = Math.abs(x1 - x0);
  const dy = Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx - dy;
  for (let guard = 0; guard < 100000; guard++) {
    if (x >= 0 && y >= 0) out.push(y * cols + x);
    if (x === x1 && y === y1) break;
    const e2 = 2 * err;
    if (e2 > -dy) {
      err -= dy;
      x += sx;
    }
    if (e2 < dx) {
      err += dx;
      y += sy;
    }
  }
  return out;
}

function normalizeBox(x0: number, y0: number, x1: number, y1: number) {
  return {
    left: Math.min(x0, x1),
    right: Math.max(x0, x1),
    top: Math.min(y0, y1),
    bottom: Math.max(y0, y1),
  };
}

/** Cells of a rectangle outline or filled rectangle, inclusive of both corners. */
export function rasterRect(
  cols: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  filled: boolean,
): number[] {
  const { left, right, top, bottom } = normalizeBox(x0, y0, x1, y1);
  const out: number[] = [];
  for (let y = top; y <= bottom; y++) {
    for (let x = left; x <= right; x++) {
      const edge = x === left || x === right || y === top || y === bottom;
      if (filled || edge) out.push(y * cols + x);
    }
  }
  return out;
}

function ellipseFill(cols: number, left: number, top: number, right: number, bottom: number): number[] {
  const out: number[] = [];
  if (right < left || bottom < top) return out;
  const cx = (left + right) / 2;
  const cy = (top + bottom) / 2;
  const rx = (right - left) / 2;
  const ry = (bottom - top) / 2;
  if (rx < 0.5 || ry < 0.5) {
    // Degenerate single row or column: fill straight line.
    for (let y = top; y <= bottom; y++) for (let x = left; x <= right; x++) out.push(y * cols + x);
    return out;
  }
  for (let y = top; y <= bottom; y++) {
    const ny = (y - cy) / ry;
    const inside = 1 - ny * ny;
    if (inside < 0) continue;
    const half = rx * Math.sqrt(inside);
    const from = Math.max(left, Math.round(cx - half));
    const to = Math.min(right, Math.round(cx + half));
    for (let x = from; x <= to; x++) out.push(y * cols + x);
  }
  return out;
}

/** Cells of an ellipse/circle inside the drag bounding box. Outline uses filled-minus-inset. */
export function rasterEllipse(
  cols: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  filled: boolean,
): number[] {
  const { left, right, top, bottom } = normalizeBox(x0, y0, x1, y1);
  const outer = ellipseFill(cols, left, top, right, bottom);
  if (filled) return outer;
  if (right - left < 2 || bottom - top < 2) return outer;
  const inner = new Set(ellipseFill(cols, left + 1, top + 1, right - 1, bottom - 1));
  return outer.filter((index) => !inner.has(index));
}

export function rasterShape(
  cols: number,
  tool: ShapeTool,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
): number[] {
  switch (tool) {
    case "line":
      return rasterLine(cols, x0, y0, x1, y1);
    case "rect":
      return rasterRect(cols, x0, y0, x1, y1, false);
    case "rect-filled":
      return rasterRect(cols, x0, y0, x1, y1, true);
    case "ellipse":
      return rasterEllipse(cols, x0, y0, x1, y1, false);
    case "ellipse-filled":
      return rasterEllipse(cols, x0, y0, x1, y1, true);
  }
}

export function applyShape(
  doc: GlyphDocument,
  tool: ShapeTool,
  start: { x: number; y: number },
  end: { x: number; y: number },
  value: string,
  color?: CellColor | "clear",
): GlyphDocument {
  const cells = rasterShape(doc.cols, tool, start.x, start.y, end.x, end.y);
  return setCells(doc, cells, value, color);
}

/**
 * Expand a list of cell indices with their mirrored counterparts across the canvas axes.
 * Returns a de-duplicated list in original order.
 */
export function expandMirrorCells(
  cols: number,
  rows: number,
  cells: readonly number[],
  mirrorX: boolean,
  mirrorY: boolean,
): number[] {
  if (!mirrorX && !mirrorY) return cells.slice();
  const seen = new Set<number>();
  const out: number[] = [];
  const add = (index: number) => {
    if (index < 0 || index >= cols * rows || seen.has(index)) return;
    seen.add(index);
    out.push(index);
  };
  for (const index of cells) {
    const col = index % cols;
    const row = Math.floor(index / cols);
    add(row * cols + col);
    if (mirrorX) add(row * cols + (cols - 1 - col));
    if (mirrorY) add((rows - 1 - row) * cols + col);
    if (mirrorX && mirrorY) add((rows - 1 - row) * cols + (cols - 1 - col));
  }
  return out;
}

export function normalizeSelection(a: { x: number; y: number }, b: { x: number; y: number }): SelectionRect {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return { x, y, w: Math.abs(a.x - b.x) + 1, h: Math.abs(a.y - b.y) + 1 };
}

export function clampSelection(selection: SelectionRect, cols: number, rows: number): SelectionRect | null {
  const x0 = Math.max(0, selection.x);
  const y0 = Math.max(0, selection.y);
  const x1 = Math.min(cols, selection.x + selection.w);
  const y1 = Math.min(rows, selection.y + selection.h);
  if (x1 <= x0 || y1 <= y0) return null;
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

export function selectionIndices(cols: number, selection: SelectionRect): number[] {
  const out: number[] = [];
  for (let r = selection.y; r < selection.y + selection.h; r++) {
    for (let c = selection.x; c < selection.x + selection.w; c++) out.push(r * cols + c);
  }
  return out;
}

/** Copy the selected cells from the active layer, including per-cell colors. */
export function copySelection(doc: GlyphDocument, selection: SelectionRect): ClipboardCells | null {
  const layer = activeLayer(doc);
  if (!layer) return null;
  const clamped = clampSelection(selection, doc.cols, doc.rows);
  if (!clamped) return null;
  const cells: ClipboardCells["cells"] = [];
  for (let dy = 0; dy < clamped.h; dy++) {
    for (let dx = 0; dx < clamped.w; dx++) {
      const c = clamped.x + dx;
      const r = clamped.y + dy;
      const index = r * doc.cols + c;
      const ch = rowToCells(layer.grid[r], doc.cols)[c] ?? " ";
      const color = layer.colorMap[cellKey(index)];
      cells.push({ dx, dy, ch, color: color ? { ...color } : undefined });
    }
  }
  return { cols: clamped.w, rows: clamped.h, cells };
}

function writeCells(
  doc: GlyphDocument,
  entries: Array<{ index: number; ch: string; color?: CellColor | "clear" }>,
): GlyphDocument {
  return updateActiveLayer(doc, (layer) => {
    const grid = layer.grid.slice();
    const colorMap = { ...layer.colorMap };
    const rowCache = new Map<number, string[]>();
    let changed = false;
    for (const entry of entries) {
      if (entry.index < 0 || entry.index >= doc.cols * doc.rows) continue;
      const r = Math.floor(entry.index / doc.cols);
      const c = entry.index % doc.cols;
      let arr = rowCache.get(r);
      if (!arr) {
        arr = rowToCells(grid[r], doc.cols);
        rowCache.set(r, arr);
      }
      if (arr[c] !== entry.ch) {
        arr[c] = entry.ch;
        changed = true;
        grid[r] = arr.join("");
      }
      const key = cellKey(entry.index);
      if (entry.color === "clear") {
        if (colorMap[key]) {
          delete colorMap[key];
          changed = true;
        }
      } else if (entry.color) {
        const merged = mergeCellColor(colorMap[key], entry.color);
        if (!colorEquals(merged, colorMap[key])) {
          if (merged) colorMap[key] = merged;
          else delete colorMap[key];
          changed = true;
        }
      }
    }
    if (!changed) return layer;
    return { ...layer, grid, colorMap };
  });
}

/** Paste copied cells at (targetX, targetY) on the active layer. Cells outside the canvas are clipped. */
export function pasteSelection(
  doc: GlyphDocument,
  clipboard: ClipboardCells,
  targetX: number,
  targetY: number,
): GlyphDocument {
  const entries = clipboard.cells.map((cell) => {
    const c = targetX + cell.dx;
    const r = targetY + cell.dy;
    const inside = c >= 0 && c < doc.cols && r >= 0 && r < doc.rows;
    return {
      index: inside ? r * doc.cols + c : -1,
      ch: cell.ch,
      color: cell.color ? cell.color : ("clear" as const),
    };
  });
  return writeCells(doc, entries);
}

/** Clear selected cells (glyph + colors) on the active layer. */
export function clearSelection(doc: GlyphDocument, selection: SelectionRect): GlyphDocument {
  const clamped = clampSelection(selection, doc.cols, doc.rows);
  if (!clamped) return doc;
  return setCells(doc, selectionIndices(doc.cols, clamped), " ", "clear");
}

/** Move the content inside a selection by (dx, dy); colors travel with the glyphs. */
export function moveSelection(
  doc: GlyphDocument,
  selection: SelectionRect,
  dx: number,
  dy: number,
): { doc: GlyphDocument; selection: SelectionRect } {
  const clamped = clampSelection(selection, doc.cols, doc.rows);
  if (!clamped || (dx === 0 && dy === 0)) return { doc, selection: clamped ?? selection };
  const layer = activeLayer(doc);
  if (!layer || !isLayerEditable(layer)) return { doc, selection: clamped };
  const entries: Array<{ index: number; ch: string; color?: CellColor | "clear" }> = [];
  for (let r = clamped.y; r < clamped.y + clamped.h; r++) {
    for (let c = clamped.x; c < clamped.x + clamped.w; c++) {
      entries.push({ index: r * doc.cols + c, ch: " ", color: "clear" });
    }
  }
  const moved = writeCells(doc, entries);
  const targetX = clamped.x + dx;
  const targetY = clamped.y + dy;
  const pasted = pasteSelection(moved, copySelection(doc, clamped) as ClipboardCells, targetX, targetY);
  const nextSelection = clampSelection({ x: targetX, y: targetY, w: clamped.w, h: clamped.h }, doc.cols, doc.rows);
  return { doc: pasted, selection: nextSelection ?? clamped };
}

/** Mirror a region (selection or whole canvas) horizontally (axis "x") or vertically (axis "y"). */
export function mirrorLayer(
  doc: GlyphDocument,
  axis: MirrorAxis,
  selection?: SelectionRect | null,
): GlyphDocument {
  const layer = activeLayer(doc);
  if (!layer || !isLayerEditable(layer)) return doc;
  const region = (selection && clampSelection(selection, doc.cols, doc.rows)) || {
    x: 0,
    y: 0,
    w: doc.cols,
    h: doc.rows,
  };
  const grid = layer.grid.slice();
  const colorMap = { ...layer.colorMap };
  const rowsCache = new Map<number, string[]>();
  const getRow = (r: number) => {
    let arr = rowsCache.get(r);
    if (!arr) {
      arr = rowToCells(grid[r], doc.cols);
      rowsCache.set(r, arr);
    }
    return arr;
  };
  // Snapshot the region first so we can overwrite in place without losing data.
  const source: Array<{ r: number; c: number; ch: string; color?: CellColor }> = [];
  for (let r = region.y; r < region.y + region.h; r++) {
    for (let c = region.x; c < region.x + region.w; c++) {
      const index = r * doc.cols + c;
      const ch = rowToCells(layer.grid[r], doc.cols)[c] ?? " ";
      const color = layer.colorMap[cellKey(index)];
      source.push({ r, c, ch, color: color ? { ...color } : undefined });
    }
  }
  for (const entry of source) {
    const targetC = axis === "x" ? region.x + (region.w - 1 - (entry.c - region.x)) : entry.c;
    const targetR = axis === "y" ? region.y + (region.h - 1 - (entry.r - region.y)) : entry.r;
    const targetIndex = targetR * doc.cols + targetC;
    getRow(targetR)[targetC] = entry.ch;
    if (entry.color) colorMap[cellKey(targetIndex)] = entry.color;
    else delete colorMap[cellKey(targetIndex)];
  }
  for (const [r, arr] of rowsCache) grid[r] = arr.join("");
  return { ...doc, layers: doc.layers.map((l) => (l.id === layer.id ? { ...l, grid, colorMap } : l)) };
}

/** Shift content one cell toward (dx, dy) with edge clipping. Selection (if present) also moves. */
export function nudgeLayer(
  doc: GlyphDocument,
  dx: number,
  dy: number,
  selection?: SelectionRect | null,
): { doc: GlyphDocument; selection: SelectionRect | null } {
  const layer = activeLayer(doc);
  if (!layer || !isLayerEditable(layer)) return { doc, selection: selection ?? null };
  const region = (selection && clampSelection(selection, doc.cols, doc.rows)) || {
    x: 0,
    y: 0,
    w: doc.cols,
    h: doc.rows,
  };
  const source: Array<{ r: number; c: number; ch: string; color?: CellColor }> = [];
  for (let r = region.y; r < region.y + region.h; r++) {
    for (let c = region.x; c < region.x + region.w; c++) {
      const index = r * doc.cols + c;
      const ch = rowToCells(layer.grid[r], doc.cols)[c] ?? " ";
      const color = layer.colorMap[cellKey(index)];
      source.push({ r, c, ch, color: color ? { ...color } : undefined });
    }
  }
  const grid = layer.grid.slice();
  const colorMap = { ...layer.colorMap };
  const rowsCache = new Map<number, string[]>();
  const getRow = (r: number) => {
    let arr = rowsCache.get(r);
    if (!arr) {
      arr = rowToCells(grid[r], doc.cols);
      rowsCache.set(r, arr);
    }
    return arr;
  };
  // Clear source region first.
  for (const entry of source) {
    const index = entry.r * doc.cols + entry.c;
    getRow(entry.r)[entry.c] = " ";
    delete colorMap[cellKey(index)];
  }
  // Then write shifted cells clipped to the canvas.
  for (const entry of source) {
    const tc = entry.c + dx;
    const tr = entry.r + dy;
    if (tc < 0 || tc >= doc.cols || tr < 0 || tr >= doc.rows) continue;
    getRow(tr)[tc] = entry.ch;
    const targetKey = cellKey(tr * doc.cols + tc);
    if (entry.color) colorMap[targetKey] = entry.color;
    else delete colorMap[targetKey];
  }
  for (const [r, arr] of rowsCache) grid[r] = arr.join("");
  const nextDoc = { ...doc, layers: doc.layers.map((l) => (l.id === layer.id ? { ...l, grid, colorMap } : l)) };
  const nextSelection =
    selection && clampSelection({ x: region.x + dx, y: region.y + dy, w: region.w, h: region.h }, doc.cols, doc.rows);
  return { doc: nextDoc, selection: nextSelection ?? selection ?? null };
}

function anchorOffset(oldSize: number, newSize: number, anchor: ResizeAnchor): number {
  if (anchor === "start") return 0;
  if (anchor === "center") return Math.floor((newSize - oldSize) / 2);
  return newSize - oldSize;
}

/**
 * Resize the canvas while preserving every cell that still lies inside the new bounds.
 * `anchorX` / `anchorY` decide where the old content sits: start (top-left), center, end (bottom-right).
 */
export function resizeDocument(
  doc: GlyphDocument,
  newCols: number,
  newRows: number,
  anchorX: ResizeAnchor,
  anchorY: ResizeAnchor,
): GlyphDocument {
  const cols = Math.max(1, Math.min(600, Math.round(newCols)));
  const rows = Math.max(1, Math.min(600, Math.round(newRows)));
  if (cols === doc.cols && rows === doc.rows) return doc;
  const dx = anchorOffset(doc.cols, cols, anchorX);
  const dy = anchorOffset(doc.rows, rows, anchorY);
  const layers = doc.layers.map((layer) => {
    const grid: string[] = [];
    for (let r = 0; r < rows; r++) grid.push(" ".repeat(cols));
    const colorMap: Record<string, CellColor> = {};
    for (let r = 0; r < doc.rows; r++) {
      const sourceCells = rowToCells(layer.grid[r], doc.cols);
      const tr = r + dy;
      if (tr < 0 || tr >= rows) continue;
      const target = Array.from(grid[tr]);
      for (let c = 0; c < doc.cols; c++) {
        const tc = c + dx;
        if (tc < 0 || tc >= cols) continue;
        target[tc] = sourceCells[c];
        const sourceColor = layer.colorMap[cellKey(r * doc.cols + c)];
        if (sourceColor) colorMap[cellKey(tr * cols + tc)] = { ...sourceColor };
      }
      grid[tr] = target.join("");
    }
    return { ...layer, grid, colorMap };
  });
  return { ...doc, cols, rows, layers };
}

interface FrameChars {
  tl: string;
  tr: string;
  bl: string;
  br: string;
  h: string;
  v: string;
}

export const FRAME_CHARS: Record<FrameStyle, FrameChars> = {
  single: { tl: "┌", tr: "┐", bl: "└", br: "┘", h: "─", v: "│" },
  double: { tl: "╔", tr: "╗", bl: "╚", br: "╝", h: "═", v: "║" },
  rounded: { tl: "╭", tr: "╮", bl: "╰", br: "╯", h: "─", v: "│" },
  heavy: { tl: "┏", tr: "┓", bl: "┗", br: "┛", h: "━", v: "┃" },
};

function sanitizeFrameText(text: string): string[] {
  return Array.from(text).map((ch) => {
    const code = ch.codePointAt(0) ?? 0;
    return code < 32 || (code >= 127 && code <= 159) ? " " : ch;
  });
}

/**
 * Wrap the canvas in a TUI frame. The canvas grows by one cell on every side (the old content
 * stays centered) and the frame is drawn on the active layer, which must be editable.
 * `title` overwrites the top border and `label` the bottom border, starting one cell after the corner.
 */
export function wrapInTuiFrame(
  doc: GlyphDocument,
  style: FrameStyle,
  title = "",
  label = "",
): GlyphDocument {
  const layer = activeLayer(doc);
  if (!layer || !isLayerEditable(layer)) return doc;
  const chars = FRAME_CHARS[style];
  const expanded = resizeDocument(doc, doc.cols + 2, doc.rows + 2, "center", "center");
  const cols = expanded.cols;
  const rows = expanded.rows;
  const grid = expanded.layers.map((l) => l.grid.slice());
  const colorMaps = expanded.layers.map((l) => ({ ...l.colorMap }));
  const layerIndex = expanded.layers.findIndex((l) => l.id === layer.id);
  if (layerIndex < 0) return doc;
  const target = grid[layerIndex].map((line) => Array.from(line));
  const put = (r: number, c: number, ch: string) => {
    if (r < 0 || r >= rows || c < 0 || c >= cols) return;
    target[r][c] = ch;
  };
  for (let c = 1; c < cols - 1; c++) {
    put(0, c, chars.h);
    put(rows - 1, c, chars.h);
  }
  for (let r = 1; r < rows - 1; r++) {
    put(r, 0, chars.v);
    put(r, cols - 1, chars.v);
  }
  put(0, 0, chars.tl);
  put(0, cols - 1, chars.tr);
  put(rows - 1, 0, chars.bl);
  put(rows - 1, cols - 1, chars.br);

  const placeText = (row: number, raw: string) => {
    const charsOfText = sanitizeFrameText(raw);
    if (charsOfText.length === 0) return;
    const tokens = [" ", ...charsOfText, " "];
    for (let i = 0; i < tokens.length; i++) {
      const c = 1 + i;
      if (c >= cols - 1) break;
      put(row, c, tokens[i]);
    }
  };
  if (title) placeText(0, title);
  if (label) placeText(rows - 1, label);

  const layers = expanded.layers.map((l, i) =>
    i === layerIndex ? { ...l, grid: target.map((arr) => arr.join("")), colorMap: colorMaps[i] } : l,
  );
  return { ...expanded, layers };
}

/* ------------------------------- Layer operations ------------------------------- */

export function setActiveLayer(doc: GlyphDocument, layerId: string): GlyphDocument {
  if (doc.activeLayerId === layerId) return doc;
  if (!doc.layers.some((layer) => layer.id === layerId)) return doc;
  return { ...doc, activeLayerId: layerId };
}

export function addLayer(doc: GlyphDocument, name?: string): GlyphDocument {
  const id = newLayerId();
  const layer = makeLayer(id, name?.trim() || `Layer ${doc.layers.length + 1}`, doc.cols, doc.rows);
  return { ...doc, layers: [...doc.layers, layer], activeLayerId: id };
}

export function duplicateLayer(doc: GlyphDocument): GlyphDocument {
  const index = activeLayerIndex(doc);
  const source = doc.layers[index];
  if (!source) return doc;
  const id = newLayerId();
  const copy = makeLayer(id, `${source.name} copy`, doc.cols, doc.rows, source.grid, source.colorMap);
  const layers = doc.layers.slice();
  layers.splice(index + 1, 0, copy);
  return { ...doc, layers, activeLayerId: id };
}

export function renameLayer(doc: GlyphDocument, layerId: string, name: string): GlyphDocument {
  const trimmed = name.trim();
  if (!trimmed) return doc;
  let changed = false;
  const layers = doc.layers.map((layer) => {
    if (layer.id !== layerId || layer.name === trimmed) return layer;
    changed = true;
    return { ...layer, name: trimmed };
  });
  return changed ? { ...doc, layers } : doc;
}

export function deleteLayer(doc: GlyphDocument, layerId: string): GlyphDocument {
  if (doc.layers.length <= 1) return doc;
  const index = doc.layers.findIndex((layer) => layer.id === layerId);
  if (index < 0) return doc;
  const layers = doc.layers.filter((layer) => layer.id !== layerId);
  let activeLayerId = doc.activeLayerId;
  if (layerId === doc.activeLayerId) {
    const fallback = layers[Math.min(index, layers.length - 1)];
    activeLayerId = fallback.id;
  }
  return { ...doc, layers, activeLayerId };
}

/** Move the layer one step: direction 1 = up (toward the top layer), -1 = down. */
export function moveLayer(doc: GlyphDocument, layerId: string, direction: 1 | -1): GlyphDocument {
  const index = doc.layers.findIndex((layer) => layer.id === layerId);
  const targetIndex = index + direction;
  if (index < 0 || targetIndex < 0 || targetIndex >= doc.layers.length) return doc;
  const layers = doc.layers.slice();
  const [entry] = layers.splice(index, 1);
  layers.splice(targetIndex, 0, entry);
  return { ...doc, layers };
}

export function toggleLayerVisibility(doc: GlyphDocument, layerId: string): GlyphDocument {
  let changed = false;
  const layers = doc.layers.map((layer) => {
    if (layer.id !== layerId) return layer;
    changed = true;
    return { ...layer, visible: !layer.visible };
  });
  return changed ? { ...doc, layers } : doc;
}

export function toggleLayerLock(doc: GlyphDocument, layerId: string): GlyphDocument {
  let changed = false;
  const layers = doc.layers.map((layer) => {
    if (layer.id !== layerId) return layer;
    changed = true;
    return { ...layer, locked: !layer.locked };
  });
  return changed ? { ...doc, layers } : doc;
}

/**
 * Merge the active layer into the layer directly below it.
 * Non-blank cells overwrite the lower glyph and colour; blank cells with a colour only paint
 * the lower background colour. Locked layers (source or target) and the bottom layer are refused.
 */
export function mergeLayerDown(doc: GlyphDocument): GlyphDocument {
  const index = activeLayerIndex(doc);
  if (index <= 0) return doc;
  const upper = doc.layers[index];
  const lower = doc.layers[index - 1];
  if (upper.locked || lower.locked) return doc;
  const cols = doc.cols;
  const rows = doc.rows;
  const upperColor = { ...upper.colorMap };
  const lowerColor = { ...lower.colorMap };
  const grid: string[] = new Array(rows);
  for (let r = 0; r < rows; r++) {
    const up = rowToCells(upper.grid[r], cols);
    const low = rowToCells(lower.grid[r], cols);
    for (let c = 0; c < cols; c++) {
      const index2 = r * cols + c;
      const key = cellKey(index2);
      const own = upperColor[key];
      if (!isBlankGlyph(up[c])) {
        low[c] = up[c];
        if (own) lowerColor[key] = { ...own };
        else delete lowerColor[key];
      } else if (own) {
        lowerColor[key] = { ...own };
      }
    }
    grid[r] = low.join("");
  }
  const merged: GlyphLayer = { ...lower, grid, colorMap: lowerColor };
  const layers = doc.layers.filter((layer) => layer.id !== upper.id).map((layer) => (layer.id === lower.id ? merged : layer));
  return { ...doc, layers, activeLayerId: lower.id };
}

/** Clear the active layer only (glyphs + colors). Locked/hidden layers are refused. */
export function clearActiveLayer(doc: GlyphDocument): GlyphDocument {
  return updateActiveLayer(doc, (layer) => {
    const blank = " ".repeat(doc.cols);
    const grid = new Array<string>(doc.rows).fill(blank);
    return { ...layer, grid, colorMap: {} };
  });
}

/* --------------------------------- Text typing --------------------------------- */

/**
 * Type one printable character at a cell index on the active layer.
 * At the right edge the cursor stays on the last column (no wrap); the next character
 * overwrites that last cell. Enter moves the cursor down one row on the same column.
 */
export function typeCharAt(
  doc: GlyphDocument,
  index: number,
  ch: string,
  color?: CellColor | "clear",
): { doc: GlyphDocument; nextIndex: number } {
  const cols = doc.cols;
  const rows = doc.rows;
  if (index < 0 || index >= cols * rows) return { doc, nextIndex: index };
  const row = Math.floor(index / cols);
  const col = index % cols;
  if (ch === "Enter") {
    const nextRow = Math.min(rows - 1, row + 1);
    return { doc, nextIndex: nextRow * cols + col };
  }
  const chars = Array.from(ch);
  if (chars.length === 0) return { doc, nextIndex: index };
  const nextDoc = setCells(doc, [index], chars[0], color);
  const nextIndex = col + 1 < cols ? index + 1 : index;
  return { doc: nextDoc, nextIndex };
}

/* ------------------------------ Snapshot utilities ------------------------------ */

export function cloneDocument(doc: GlyphDocument): GlyphDocument {
  return {
    cols: doc.cols,
    rows: doc.rows,
    activeLayerId: doc.activeLayerId,
    layers: doc.layers.map((layer) => ({
      ...layer,
      grid: layer.grid.slice(),
      colorMap: cloneColorMap(layer.colorMap),
    })),
  };
}

export function cloneSnapshot(snapshot: GlyphSnapshot): GlyphSnapshot {
  return {
    doc: cloneDocument(snapshot.doc),
    selection: snapshot.selection ? { ...snapshot.selection } : null,
  };
}

export function snapshotFromDocument(doc: GlyphDocument, selection: SelectionRect | null = null): GlyphSnapshot {
  return { doc, selection };
}

export function sameDocument(a: GlyphDocument, b: GlyphDocument): boolean {
  if (a === b) return true;
  if (a.cols !== b.cols || a.rows !== b.rows || a.activeLayerId !== b.activeLayerId) return false;
  if (a.layers.length !== b.layers.length) return false;
  for (let i = 0; i < a.layers.length; i++) {
    const la = a.layers[i];
    const lb = b.layers[i];
    if (la.id !== lb.id || la.name !== lb.name || la.visible !== lb.visible || la.locked !== lb.locked) return false;
    if (la.grid.length !== lb.grid.length) return false;
    for (let r = 0; r < la.grid.length; r++) {
      if (la.grid[r] !== lb.grid[r]) return false;
    }
    const keysA = Object.keys(la.colorMap);
    const keysB = Object.keys(lb.colorMap);
    if (keysA.length !== keysB.length) return false;
    for (const key of keysA) {
      if (!colorEquals(la.colorMap[key], lb.colorMap[key])) return false;
    }
  }
  return true;
}

export function sameSnapshot(a: GlyphSnapshot | null, b: GlyphSnapshot | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  if (!sameDocument(a.doc, b.doc)) return false;
  const sa = a.selection;
  const sb = b.selection;
  if (!sa || !sb) return sa === sb;
  return sa.x === sb.x && sa.y === sb.y && sa.w === sb.w && sa.h === sb.h;
}
