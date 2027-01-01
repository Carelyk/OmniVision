import { describe, expect, test } from "bun:test";
import { MESSAGES, formatMessage } from "../modules/seg-01-pixelglyph/lib/i18n";

describe("seg-01 i18n", () => {
  test("English and Indonesian dictionaries expose the same keys", () => {
    const enKeys = Object.keys(MESSAGES.en).sort();
    const idKeys = Object.keys(MESSAGES.id).sort();
    expect(enKeys).toEqual(idKeys);
    for (const key of enKeys) {
      expect(MESSAGES.en[key as keyof typeof MESSAGES.en].length).toBeGreaterThan(0);
      expect(MESSAGES.id[key as keyof typeof MESSAGES.id].length).toBeGreaterThan(0);
    }
  });

  test("new PixelGlyph Pro labels exist in both locales", () => {
    const keys = [
      "modeBlocks",
      "modeBoxLine",
      "copyAnsi",
      "copyCode",
      "toolStamp",
      "toolFill",
      "toolText",
      "toolMarquee",
      "toolEyedropper",
      "glyphStamps",
      "layers",
      "mirrorX",
      "mirrorY",
      "resizeCanvas",
      "nudge",
      "showGridLines",
      "showRulers",
      "tuiFrame",
      "wrapFrame",
      "cellColors",
      "regeneratePending",
      "regenerateApply",
      "regenerateKeep",
      "plainTextLimitation",
    ] as const;
    for (const key of keys) {
      expect(MESSAGES.en[key]).toBeTruthy();
      expect(MESSAGES.id[key]).toBeTruthy();
    }
  });

  test("formatMessage replaces named placeholders", () => {
    expect(formatMessage(MESSAGES.en.gridInfo, { cols: 40, rows: 20, glyphs: 123 })).toBe(
      "40 \u00d7 20 chars | 123 glyphs",
    );
    expect(formatMessage(MESSAGES.id.gridInfo, { cols: 4, rows: 2, glyphs: 7 })).toBe(
      "4 \u00d7 2 karakter | 7 glif",
    );
  });
});
