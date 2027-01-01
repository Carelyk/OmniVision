import { describe, expect, test } from "bun:test";
import {
  ADD_GLYPH,
  FRAME_STYLE_OPTIONS,
  GLYPH_LABELS,
  GLYPH_MODES,
  GLYPH_RAMPS,
  PALETTE_PRESETS,
  STAMP_GROUPS,
  baseCellSize,
  cellAspect,
  normalizeCustomRamp,
  resolveGlyphRamp,
  subPixelGrid,
} from "../modules/seg-01-pixelglyph/lib/presets";

describe("glyph modes and presets", () => {
  test("exposes the six glyph modes with labels and default add glyphs", () => {
    expect(GLYPH_MODES).toEqual(["braille", "blocks", "boxline", "letters", "numbers", "symbols"]);
    expect(GLYPH_MODES.map((mode) => GLYPH_LABELS[mode])).toEqual([
      "Braille",
      "Blocks",
      "Box Line",
      "Letters",
      "Numbers",
      "Symbols",
    ]);
    for (const mode of GLYPH_MODES) {
      expect(typeof ADD_GLYPH[mode]).toBe("string");
      expect(Array.from(ADD_GLYPH[mode]).length).toBe(1);
    }
    expect(Array.from(ADD_GLYPH.braille).map((ch) => ch.codePointAt(0))).toEqual([0x28ff]);
  });

  test("keeps ramp modes with the empty character first", () => {
    for (const ramp of Object.values(GLYPH_RAMPS)) {
      expect(ramp.startsWith(" ")).toBe(true);
    }
    expect(GLYPH_RAMPS.symbols).toBe(" .:-=+*#%@");
  });

  test("stamp groups match the four requested palettes", () => {
    expect(STAMP_GROUPS.map((group) => group.id)).toEqual([
      "blocksShade",
      "geometricStickers",
      "boxLines",
      "cliSymbols",
    ]);
    expect(STAMP_GROUPS[0].chars.join("")).toBe("█▓▒░▀▄▌▐■▪▫");
    expect(STAMP_GROUPS[1].chars.join("")).toBe("▲▼◄►◆◇◈◎●○◉✦✧");
    expect(STAMP_GROUPS[2].chars.join("")).toBe("─│┌┐└┘├┤┬┴┼╱╲╳═║");
    expect(STAMP_GROUPS[3].chars.join("")).toBe("★✓✕➜›»•⌘❖");
  });

  test("palette presets include Cyber Cyan and Neon Rose", () => {
    const cyan = PALETTE_PRESETS.find((preset) => preset.name === "Cyber Cyan");
    expect(cyan).toEqual({ name: "Cyber Cyan", background: "#09090B", foreground: "#00F5D4" });
    const rose = PALETTE_PRESETS.find((preset) => preset.name === "Neon Rose");
    expect(rose).toEqual({ name: "Neon Rose", background: "#09090B", foreground: "#FF2D87" });
    expect(PALETTE_PRESETS[0]).toEqual({ name: "Obsidian Mono", background: "#09090B", foreground: "#FAFAFA" });
  });

  test("frame styles offer single, double, rounded and heavy", () => {
    expect(FRAME_STYLE_OPTIONS.map((option) => option.value)).toEqual(["single", "double", "rounded", "heavy"]);
    expect(FRAME_STYLE_OPTIONS.map((option) => option.sample)).toEqual(["┌─┐", "╔═╗", "╭─╮", "┏━┓"]);
  });

  test("cell geometry matches the sub-pixel layout of each engine", () => {
    expect(cellAspect("braille")).toBe(0.5);
    expect(cellAspect("blocks")).toBe(0.5);
    expect(cellAspect("boxline")).toBe(0.6);
    expect(cellAspect("letters")).toBe(0.6);
    expect(subPixelGrid("braille")).toEqual({ x: 2, y: 4 });
    expect(subPixelGrid("blocks")).toEqual({ x: 1, y: 2 });
    expect(subPixelGrid("boxline")).toEqual({ x: 1, y: 1 });
    expect(baseCellSize("braille")).toEqual({ w: 8, h: 16, fontSize: 16 });
    expect(baseCellSize("symbols")).toEqual({ w: 9.6, h: 16, fontSize: 16 });
  });

  test("normalizeCustomRamp prepends the blank and strips control characters", () => {
    expect(normalizeCustomRamp("abc")).toBe(" abc");
    expect(normalizeCustomRamp(" #@")).toBe(" #@");
    expect(normalizeCustomRamp("a\x01b\u2800c")).toBe(" abc");
    expect(normalizeCustomRamp("")).toBe(" ");
  });

  test("resolveGlyphRamp accepts a custom ramp for Letters, Numbers and Symbols only", () => {
    expect(resolveGlyphRamp("letters", "@#%")).toBe(" @#%");
    expect(resolveGlyphRamp("numbers", "0123456789")).toBe(" 0123456789");
    expect(resolveGlyphRamp("symbols", " .oO@")).toBe(" .oO@");
    expect(resolveGlyphRamp("letters", "")).toBe(GLYPH_RAMPS.letters);
    expect(resolveGlyphRamp("numbers", "")).toBe(GLYPH_RAMPS.numbers);
    expect(resolveGlyphRamp("symbols", "")).toBe(GLYPH_RAMPS.symbols);
    expect(resolveGlyphRamp("braille", "@#%")).toBe(GLYPH_RAMPS.symbols);
    expect(resolveGlyphRamp("blocks", "@#%")).toBe(GLYPH_RAMPS.symbols);
    expect(resolveGlyphRamp("boxline", "@#%")).toBe(GLYPH_RAMPS.symbols);
    expect(resolveGlyphRamp("symbols", " ")).toBe(" .:-=+*#%@");
  });
});
