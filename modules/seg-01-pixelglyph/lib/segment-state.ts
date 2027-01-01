import { clampSelection, makeLayer, normalizeDocument, newLayerId } from "./document";
import { sanitizeTimelineState } from "./timeline";
import {
  DEFAULT_GLYPH,
  DEFAULT_SETTINGS,
  GLYPH_MODES,
  PALETTE_PRESETS,
} from "./presets";
import type {
  CellColor,
  DitherMode,
  EdgeMode,
  EditTool,
  FilterSettings,
  FontOption,
  GlyphDocument,
  GlyphLayer,
  GlyphMode,
  GlyphSettings,
  GlyphSnapshot,
  PixelGlyphWorkspaceState,
  ProcessorSettings,
  SelectionRect,
  SmoothMode,
  SourceSettings,
} from "./types";

const HEX_COLOR = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

const DITHER_MODES: DitherMode[] = [
  "manual",
  "otsu",
  "floyd-steinberg",
  "atkinson",
  "bayer4",
  "bayer8",
  "stucki",
];
const EDGE_MODES: EdgeMode[] = ["none", "sobel", "canny", "dog"];
const SMOOTH_MODES: SmoothMode[] = ["off", "bilateral", "kuwahara"];
const FONT_OPTIONS: FontOption[] = ["system", "jetbrains", "fira", "ibm", "courier"];
const EDIT_TOOLS: EditTool[] = [
  "pan",
  "add",
  "stamp",
  "erase",
  "fill",
  "text",
  "marquee",
  "line",
  "rect",
  "rect-filled",
  "ellipse",
  "ellipse-filled",
  "eyedropper",
];

function mergeSection<T extends object>(defaults: T, raw: unknown): T {
  if (!raw || typeof raw !== "object") return { ...defaults };
  const record = raw as Record<string, unknown>;
  const defaultsRecord = defaults as unknown as Record<string, unknown>;
  const out: Record<string, unknown> = { ...defaultsRecord };
  for (const key of Object.keys(defaults) as Array<keyof T & string>) {
    const def = defaultsRecord[key];
    const value = record[key];
    if (typeof def === "number") {
      if (typeof value === "number" && Number.isFinite(value)) out[key] = value;
    } else if (typeof def === "boolean") {
      if (typeof value === "boolean") out[key] = value;
    } else if (typeof def === "string") {
      if (typeof value === "string") out[key] = value;
    }
  }
  return out as T;
}

function oneOf<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return typeof value === "string" && (allowed as readonly string[]).includes(value) ? (value as T) : fallback;
}

function safeColor(value: unknown, fallback: string): string {
  return typeof value === "string" && HEX_COLOR.test(value) ? value : fallback;
}

function clampNumber(value: number, lo: number, hi: number): number {
  if (!Number.isFinite(value)) return lo;
  return Math.min(hi, Math.max(lo, value));
}

/** Sanitize persisted processor settings against the current defaults and enum values. */
export function sanitizeSettings(raw: unknown): ProcessorSettings {
  const obj = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const sourceRaw = mergeSection<SourceSettings>(DEFAULT_SETTINGS.source, obj.source);
  const rotationRaw = (obj.source as Record<string, unknown> | undefined)?.rotation;
  const rotation = rotationRaw === 90 || rotationRaw === 180 || rotationRaw === 270 ? rotationRaw : 0;
  const source: SourceSettings = {
    rotation,
    flipH: sourceRaw.flipH,
    flipV: sourceRaw.flipV,
    borderTolerance: clampNumber(sourceRaw.borderTolerance, 0, 255),
    transparentAsEmpty: sourceRaw.transparentAsEmpty,
  };

  const filtersRaw = mergeSection<FilterSettings>(DEFAULT_SETTINGS.filters, obj.filters);
  const filtersObj = (obj.filters ?? {}) as Record<string, unknown>;
  const filters: FilterSettings = {
    ...filtersRaw,
    smoothMode: oneOf(filtersObj.smoothMode, SMOOTH_MODES, DEFAULT_SETTINGS.filters.smoothMode),
    edgeMode: oneOf(filtersObj.edgeMode, EDGE_MODES, DEFAULT_SETTINGS.filters.edgeMode),
  };

  const glyphRaw = mergeSection<GlyphSettings>(DEFAULT_GLYPH, obj.glyph);
  const glyphObj = (obj.glyph ?? {}) as Record<string, unknown>;
  const glyph: GlyphSettings = {
    ...glyphRaw,
    mode: oneOf<GlyphMode>(glyphObj.mode, GLYPH_MODES, DEFAULT_SETTINGS.glyph.mode),
    dither: oneOf(glyphObj.dither, DITHER_MODES, DEFAULT_SETTINGS.glyph.dither),
    font: oneOf(glyphObj.font, FONT_OPTIONS, DEFAULT_SETTINGS.glyph.font),
    charWidth: clampNumber(glyphRaw.charWidth, 30, 260),
    aspectFineTune: clampNumber(glyphRaw.aspectFineTune, 0.5, 2),
    threshold: clampNumber(glyphRaw.threshold, 0, 255),
    asciiCutoff: clampNumber(glyphRaw.asciiCutoff, 0, 240),
  };

  return { source, filters, glyph };
}

function sanitizeColorMap(raw: unknown): Record<string, CellColor> {
  const out: Record<string, CellColor> = {};
  if (!raw || typeof raw !== "object") return out;
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!/^\d+$/.test(key) || !value || typeof value !== "object") continue;
    const entry = value as Record<string, unknown>;
    const color: CellColor = {};
    if (typeof entry.fg === "string" && HEX_COLOR.test(entry.fg)) color.fg = entry.fg;
    if (typeof entry.bg === "string" && HEX_COLOR.test(entry.bg)) color.bg = entry.bg;
    if (color.fg !== undefined || color.bg !== undefined) out[key] = color;
  }
  return out;
}

/** Validate an untrusted document snapshot (from workspace files or old versions). */
export function sanitizeSnapshot(raw: unknown): GlyphSnapshot | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as { doc?: unknown; selection?: unknown };
  if (!obj.doc || typeof obj.doc !== "object") return null;
  const docRaw = obj.doc as { cols?: unknown; rows?: unknown; layers?: unknown; activeLayerId?: unknown };
  const cols = Math.round(clampNumber(typeof docRaw.cols === "number" ? docRaw.cols : 0, 1, 600));
  const rows = Math.round(clampNumber(typeof docRaw.rows === "number" ? docRaw.rows : 0, 1, 600));
  if (!Array.isArray(docRaw.layers) || docRaw.layers.length === 0) return null;
  const usedIds = new Set<string>();
  const layers: GlyphLayer[] = [];
  for (const entry of docRaw.layers) {
    if (!entry || typeof entry !== "object") continue;
    const layerRaw = entry as Record<string, unknown>;
    let id = typeof layerRaw.id === "string" && layerRaw.id ? layerRaw.id : newLayerId();
    if (usedIds.has(id)) id = newLayerId();
    usedIds.add(id);
    const grid = Array.isArray(layerRaw.grid)
      ? layerRaw.grid.map((line) => (typeof line === "string" ? line : ""))
      : [];
    const layer = makeLayer(
      id,
      typeof layerRaw.name === "string" && layerRaw.name.trim() ? layerRaw.name : `Layer ${layers.length + 1}`,
      cols,
      rows,
      grid,
      sanitizeColorMap(layerRaw.colorMap),
    );
    layer.visible = typeof layerRaw.visible === "boolean" ? layerRaw.visible : true;
    layer.locked = typeof layerRaw.locked === "boolean" ? layerRaw.locked : false;
    layers.push(layer);
  }
  if (layers.length === 0) return null;
  const activeLayerId =
    typeof docRaw.activeLayerId === "string" && usedIds.has(docRaw.activeLayerId)
      ? docRaw.activeLayerId
      : layers[layers.length - 1].id;
  const doc: GlyphDocument = normalizeDocument({ cols, rows, layers, activeLayerId });
  let selection: SelectionRect | null = null;
  if (obj.selection && typeof obj.selection === "object") {
    const sel = obj.selection as Record<string, unknown>;
    if (
      typeof sel.x === "number" &&
      typeof sel.y === "number" &&
      typeof sel.w === "number" &&
      typeof sel.h === "number"
    ) {
      selection = clampSelection({ x: sel.x, y: sel.y, w: sel.w, h: sel.h }, doc.cols, doc.rows);
    }
  }
  return { doc, selection };
}

/** Validate a persisted PixelGlyph workspace state; returns null when the payload is unusable. */
export function sanitizePixelGlyphState(raw: unknown): PixelGlyphWorkspaceState | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  if (!obj.settings || typeof obj.settings !== "object") return null;
  const palette = PALETTE_PRESETS[0];
  return {
    settings: sanitizeSettings(obj.settings),
    background: safeColor(obj.background, palette.background),
    foreground: safeColor(obj.foreground, palette.foreground),
    activePreset: typeof obj.activePreset === "string" ? obj.activePreset : null,
    tool: oneOf(obj.tool, EDIT_TOOLS, "pan"),
    brushSize: Math.round(clampNumber(typeof obj.brushSize === "number" ? obj.brushSize : 3, 1, 12)),
    stampChar: typeof obj.stampChar === "string" && obj.stampChar ? Array.from(obj.stampChar)[0] : "█",
    fillMatchColor: typeof obj.fillMatchColor === "boolean" ? obj.fillMatchColor : false,
    paintFgEnabled: typeof obj.paintFgEnabled === "boolean" ? obj.paintFgEnabled : false,
    paintBgEnabled: typeof obj.paintBgEnabled === "boolean" ? obj.paintBgEnabled : false,
    cellFg: safeColor(obj.cellFg, palette.foreground),
    cellBg: safeColor(obj.cellBg, palette.background),
    gridLines: typeof obj.gridLines === "boolean" ? obj.gridLines : false,
    rulers: typeof obj.rulers === "boolean" ? obj.rulers : false,
    mirrorX: typeof obj.mirrorX === "boolean" ? obj.mirrorX : false,
    mirrorY: typeof obj.mirrorY === "boolean" ? obj.mirrorY : false,
    snapshot: obj.snapshot ? sanitizeSnapshot(obj.snapshot) : null,
    timeline: sanitizeTimelineState(obj.timeline),
  };
}
