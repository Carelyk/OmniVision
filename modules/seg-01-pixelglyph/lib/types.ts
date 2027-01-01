import type { GlyphTimelineState } from "./timeline";

export type Locale = "en" | "id";
export type Accent = "violet" | "amber" | "rose";
export type FontOption = "system" | "jetbrains" | "fira" | "ibm" | "courier";
export type FilterPresetId =
  | "default"
  | "high-detail-braille"
  | "clean-ascii-portrait"
  | "retro-dither"
  | "manga-line-art"
  | "high-contrast-silhouette";

export type GlyphMode = "braille" | "blocks" | "boxline" | "letters" | "numbers" | "symbols";
export type DitherMode =
  | "manual"
  | "otsu"
  | "floyd-steinberg"
  | "atkinson"
  | "bayer4"
  | "bayer8"
  | "stucki";
export type EdgeMode = "none" | "sobel" | "canny" | "dog";
export type SmoothMode = "off" | "bilateral" | "kuwahara";
export type EditTool =
  | "pan"
  | "add"
  | "stamp"
  | "erase"
  | "fill"
  | "text"
  | "marquee"
  | "line"
  | "rect"
  | "rect-filled"
  | "ellipse"
  | "ellipse-filled"
  | "eyedropper";
export type ShapeTool = "line" | "rect" | "rect-filled" | "ellipse" | "ellipse-filled";
export type FrameStyle = "single" | "double" | "rounded" | "heavy";
export type ResizeAnchor = "start" | "center" | "end";
export type MirrorAxis = "x" | "y";
export type CodeLanguage = "python" | "typescript" | "javascript" | "bash";

export interface SourceSettings {
  rotation: 0 | 90 | 180 | 270;
  flipH: boolean;
  flipV: boolean;
  borderTolerance: number;
  transparentAsEmpty: boolean;
}

export interface FilterSettings {
  brightness: number;
  contrast: number;
  gamma: number;
  clahe: boolean;
  posterize: number;
  mixR: number;
  mixG: number;
  mixB: number;
  gaussian: number;
  median: number;
  smoothMode: SmoothMode;
  smoothStrength: number;
  sharpen: number;
  edgeMode: EdgeMode;
  cannyLow: number;
  cannyHigh: number;
  overlayEdges: boolean;
  dilate: number;
  erode: number;
  open: number;
  close: number;
}

export interface GlyphSettings {
  mode: GlyphMode;
  charWidth: number;
  aspectFineTune: number;
  dither: DitherMode;
  threshold: number;
  invert: boolean;
  directionalFlow: boolean;
  asciiCutoff: number;
  customRamp: string;
  font: FontOption;
}

export interface ProcessorSettings {
  source: SourceSettings;
  filters: FilterSettings;
  glyph: GlyphSettings;
}

export interface PrepareRequest {
  type: "prepare";
  id: number;
  cacheKey: string;
  width: number;
  height: number;
  rgba: ArrayBuffer;
  settings: ProcessorSettings;
}

export interface ProcessRequest {
  type: "process";
  id: number;
  cacheKey: string;
  settings: ProcessorSettings;
}

export type WorkerRequest = PrepareRequest | ProcessRequest;

export interface PreparedResponse {
  type: "prepared";
  id: number;
  cacheKey: string;
}

export interface ProcessResult {
  type: "result";
  id: number;
  cols: number;
  rows: number;
  text: string;
  glyphs: number;
}

export interface CacheMissResponse {
  type: "cache-miss";
  id: number;
  cacheKey: string;
}

export interface WorkerErrorResponse {
  type: "error";
  id: number;
  error: string;
}

export type WorkerResponse =
  | PreparedResponse
  | ProcessResult
  | CacheMissResponse
  | WorkerErrorResponse;

/** Optional per-cell foreground/background override. Missing fields fall back to the global palette. */
export interface CellColor {
  fg?: string;
  bg?: string;
}

/** One independent editor layer. Layers are stored bottom first (index 0 is the bottom layer). */
export interface GlyphLayer {
  id: string;
  name: string;
  visible: boolean;
  locked: boolean;
  grid: string[];
  /** Keyed by cell index (`row * cols + col`). */
  colorMap: Record<string, CellColor>;
}

/** Multi-layer glyph document. `cols` / `rows` are the canvas dimensions in cells. */
export interface GlyphDocument {
  cols: number;
  rows: number;
  layers: GlyphLayer[];
  activeLayerId: string;
}

/** Rectangular marquee selection in cell coordinates. */
export interface SelectionRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Complete editor state captured by undo/redo. */
export interface GlyphSnapshot {
  doc: GlyphDocument;
  selection: SelectionRect | null;
}

/** Composed visible grid with per-cell colors resolved from all visible layers. */
export interface ComposedGrid {
  lines: string[];
  cols: number;
  rows: number;
  glyphs: number;
  colors: Record<string, CellColor>;
}

/** Cells copied from a layer for marquee copy/paste. */
export interface ClipboardCells {
  cols: number;
  rows: number;
  cells: Array<{ dx: number; dy: number; ch: string; color?: CellColor }>;
}

export interface PalettePreset {
  name: string;
  background: string;
  foreground: string;
}

export interface FilterPreset {
  id: FilterPresetId;
  filters: Partial<FilterSettings>;
  glyph: Partial<GlyphSettings>;
}

/** Persisted PixelGlyph editor state inside `.omnivision` workspaces. */
export interface PixelGlyphWorkspaceState {
  settings: ProcessorSettings;
  background: string;
  foreground: string;
  activePreset: string | null;
  tool: EditTool;
  brushSize: number;
  stampChar: string;
  fillMatchColor: boolean;
  paintFgEnabled: boolean;
  paintBgEnabled: boolean;
  cellFg: string;
  cellBg: string;
  gridLines: boolean;
  rulers: boolean;
  mirrorX: boolean;
  mirrorY: boolean;
  snapshot: GlyphSnapshot | null;
  /** Animated Glyph Timeline frames (OmniVision v2). */
  timeline: GlyphTimelineState;
}
