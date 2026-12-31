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

export type GlyphMode = "braille" | "letters" | "numbers" | "symbols";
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
export type EditTool = "pan" | "add" | "erase";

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

export interface GridSnapshot {
  lines: string[];
  cols: number;
  rows: number;
  glyphs: number;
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
