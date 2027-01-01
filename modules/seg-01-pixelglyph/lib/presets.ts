import type {
  FilterPreset,
  FilterSettings,
  FontOption,
  GlyphMode,
  GlyphSettings,
  PalettePreset,
  ProcessorSettings,
  SourceSettings,
} from "./types";

/**
 * Density ramps ordered from lightest visual ink to heaviest.
 * Index 0 is always the empty background character.
 */
export const GLYPH_RAMPS: Record<"letters" | "numbers" | "symbols", string> = {
  letters: " .,:;ilI!tfrxnuvczXYUJCLQOZmwpqdbkhaMWNBHK",
  numbers: " .1742356908",
  symbols: " .:-=+*#%@",
};

export const GLYPH_LABELS: Record<GlyphMode, string> = {
  braille: "Braille",
  blocks: "Blocks",
  boxline: "Box Line",
  letters: "Letters",
  numbers: "Numbers",
  symbols: "Symbols",
};

export const GLYPH_MODES: GlyphMode[] = ["braille", "blocks", "boxline", "letters", "numbers", "symbols"];

export const FONT_OPTIONS: Array<{ value: FontOption; label: string }> = [
  { value: "system", label: "Inter Mono / System Mono" },
  { value: "jetbrains", label: "JetBrains Mono" },
  { value: "fira", label: "Fira Code" },
  { value: "ibm", label: "IBM Plex Mono" },
  { value: "courier", label: "Courier Prime" },
];

export const PALETTE_PRESETS: PalettePreset[] = [
  { name: "Obsidian Mono", background: "#09090B", foreground: "#FAFAFA" },
  { name: "Electric Violet", background: "#09090B", foreground: "#A78BFA" },
  { name: "Warm Amber", background: "#09090B", foreground: "#FBBF24" },
  { name: "Cyber Cyan", background: "#09090B", foreground: "#00F5D4" },
  { name: "Neon Rose", background: "#09090B", foreground: "#FF2D87" },
  { name: "Paper Light", background: "#FAFAFA", foreground: "#18181B" },
];

/** Glyph stamp palette, grouped exactly as shown in the Edit tab. */
export const STAMP_GROUPS: Array<{ id: string; chars: string[] }> = [
  {
    id: "blocksShade",
    chars: Array.from("█▓▒░▀▄▌▐■▪▫"),
  },
  {
    id: "geometricStickers",
    chars: Array.from("▲▼◄►◆◇◈◎●○◉✦✧"),
  },
  {
    id: "boxLines",
    chars: Array.from("─│┌┐└┘├┤┬┴┼╱╲╳═║"),
  },
  {
    id: "cliSymbols",
    chars: Array.from("★✓✕➜›»•⌘❖"),
  },
];

export const FRAME_STYLE_OPTIONS: Array<{ value: "single" | "double" | "rounded" | "heavy"; label: string; sample: string }> = [
  { value: "single", label: "Single", sample: "┌─┐" },
  { value: "double", label: "Double", sample: "╔═╗" },
  { value: "rounded", label: "Rounded", sample: "╭─╮" },
  { value: "heavy", label: "Heavy", sample: "┏━┓" },
];

/** Default glyph written by the Brush Add tool per engine. */
export const ADD_GLYPH: Record<GlyphMode, string> = {
  braille: "\u28FF",
  blocks: "█",
  boxline: "┼",
  letters: "#",
  numbers: "8",
  symbols: "@",
};

export const DEFAULT_SOURCE: SourceSettings = {
  rotation: 0,
  flipH: false,
  flipV: false,
  borderTolerance: 0,
  transparentAsEmpty: true,
};

export const DEFAULT_FILTERS: FilterSettings = {
  brightness: 0,
  contrast: 0,
  gamma: 1,
  clahe: false,
  posterize: 0,
  mixR: 0.299,
  mixG: 0.587,
  mixB: 0.114,
  gaussian: 0,
  median: 0,
  smoothMode: "off",
  smoothStrength: 4,
  sharpen: 0,
  edgeMode: "none",
  cannyLow: 40,
  cannyHigh: 110,
  overlayEdges: true,
  dilate: 0,
  erode: 0,
  open: 0,
  close: 0,
};

export const DEFAULT_GLYPH: GlyphSettings = {
  mode: "braille",
  charWidth: 110,
  aspectFineTune: 1,
  dither: "manual",
  threshold: 128,
  invert: false,
  directionalFlow: false,
  asciiCutoff: 6,
  customRamp: "",
  font: "jetbrains",
};

export const DEFAULT_SETTINGS: ProcessorSettings = {
  source: DEFAULT_SOURCE,
  filters: DEFAULT_FILTERS,
  glyph: DEFAULT_GLYPH,
};

export const FILTER_PRESETS: FilterPreset[] = [
  {
    id: "default",
    filters: { ...DEFAULT_FILTERS },
    glyph: { mode: "braille", dither: "manual", threshold: 128, invert: false, directionalFlow: false, asciiCutoff: 6 },
  },
  {
    id: "high-detail-braille",
    filters: {
      ...DEFAULT_FILTERS,
      contrast: 18,
      gamma: 1.15,
      clahe: true,
      sharpen: 0.8,
    },
    glyph: { mode: "braille", dither: "floyd-steinberg", threshold: 128, invert: false, asciiCutoff: 6 },
  },
  {
    id: "clean-ascii-portrait",
    filters: {
      ...DEFAULT_FILTERS,
      brightness: 8,
      contrast: 14,
      gamma: 1.1,
      gaussian: 0.4,
    },
    glyph: { mode: "letters", dither: "manual", threshold: 128, invert: false, asciiCutoff: 10 },
  },
  {
    id: "retro-dither",
    filters: {
      ...DEFAULT_FILTERS,
      contrast: 24,
      posterize: 8,
      sharpen: 0.4,
    },
    glyph: { mode: "symbols", dither: "bayer4", threshold: 128, invert: false, asciiCutoff: 8 },
  },
  {
    id: "manga-line-art",
    filters: {
      ...DEFAULT_FILTERS,
      clahe: true,
      edgeMode: "canny",
      cannyLow: 35,
      cannyHigh: 95,
      overlayEdges: false,
    },
    glyph: { mode: "symbols", dither: "manual", threshold: 96, invert: false, directionalFlow: true, asciiCutoff: 8 },
  },
  {
    id: "high-contrast-silhouette",
    filters: {
      ...DEFAULT_FILTERS,
      brightness: 6,
      contrast: 55,
      gamma: 0.85,
      gaussian: 0.6,
      dilate: 1,
    },
    glyph: { mode: "braille", dither: "manual", threshold: 150, invert: false, asciiCutoff: 12 },
  },
];

/** Cell aspect ratio (width / height) used for aspect-correction and canvas layout. */
export function cellAspect(mode: GlyphMode): number {
  if (mode === "braille") return 0.5;
  if (mode === "blocks") return 0.5;
  return 0.6;
}

/** Sub-pixel grid used by each engine: 2x4 for Braille, 1x2 for Blocks, 1x1 for the rest. */
export function subPixelGrid(mode: GlyphMode): { x: number; y: number } {
  if (mode === "braille") return { x: 2, y: 4 };
  if (mode === "blocks") return { x: 1, y: 2 };
  return { x: 1, y: 1 };
}

export function baseCellSize(mode: GlyphMode): { w: number; h: number; fontSize: number } {
  if (mode === "braille") return { w: 8, h: 16, fontSize: 16 };
  if (mode === "blocks") return { w: 8, h: 16, fontSize: 16 };
  return { w: 9.6, h: 16, fontSize: 16 };
}

export function normalizeCustomRamp(raw: string): string {
  const cleaned = Array.from(raw).filter((ch) => {
    const code = ch.codePointAt(0) ?? 0;
    return code >= 32 && code !== 127 && ch !== "\u2800";
  }).join("");
  return cleaned.startsWith(" ") ? cleaned : ` ${cleaned}`;
}

/**
 * Resolve the active density ramp for ASCII-family modes.
 * A user-supplied custom ramp applies to Letters, Numbers and Symbols; every other mode
 * keeps its built-in ramp. The result is always at least two characters long.
 */
export function resolveGlyphRamp(mode: GlyphMode, customRamp: string): string {
  const supportsCustom = mode === "letters" || mode === "numbers" || mode === "symbols";
  const builtin = supportsCustom ? GLYPH_RAMPS[mode] : GLYPH_RAMPS.symbols;
  const raw = supportsCustom && customRamp ? normalizeCustomRamp(customRamp) : builtin;
  return raw.length >= 2 ? raw : " .:-=+*#%@";
}
