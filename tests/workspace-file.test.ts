import { describe, expect, test } from "bun:test";
import {
  parseWorkspaceFile,
  serializeWorkspaceWithAssets,
  validateSnapshot,
} from "../modules/shared-core/lib/workspace-file";
import {
  sanitizePixelGlyphState,
  sanitizeSettings,
  sanitizeSnapshot,
} from "../modules/seg-01-pixelglyph/lib/segment-state";

const baseV1 = {
  format: "omnivision-workspace",
  version: 1,
  savedAt: "2026-01-01T00:00:00.000Z",
  segment: "seg-01-pixelglyph",
  activeAssetId: "asset-1",
  assets: [],
  recipes: [],
  undoDepth: 2,
  redoDepth: 1,
};

describe("workspace file validation and migration", () => {
  test("version 1 files migrate to version 2 with a marker", () => {
    const migrated = validateSnapshot(baseV1);
    expect(migrated).not.toBeNull();
    expect(migrated?.version).toBe(2);
    expect(migrated?.migratedFrom).toBe(1);
    expect(migrated?.segmentState).toBeUndefined();
    expect(migrated?.segment).toBe("seg-01-pixelglyph");
    expect(migrated?.activeAssetId).toBe("asset-1");
    expect(migrated?.undoDepth).toBe(2);
  });

  test("version 2 files keep segment state untouched", () => {
    const v2 = {
      ...baseV1,
      version: 2,
      segmentState: { tool: "brush", snapshot: { demo: true } },
    };
    const result = validateSnapshot(v2);
    expect(result).not.toBeNull();
    expect(result?.version).toBe(2);
    expect(result?.migratedFrom).toBeUndefined();
    expect(result?.segmentState).toEqual({ tool: "brush", snapshot: { demo: true } });
  });

  test("rejects unknown formats, versions and missing required fields", () => {
    expect(validateSnapshot(null)).toBeNull();
    expect(validateSnapshot("nope")).toBeNull();
    expect(validateSnapshot({})).toBeNull();
    expect(validateSnapshot({ ...baseV1, format: "something-else" })).toBeNull();
    expect(validateSnapshot({ ...baseV1, version: 3 })).toBeNull();
    expect(validateSnapshot({ ...baseV1, version: "2" })).toBeNull();
    expect(validateSnapshot({ ...baseV1, segment: "" })).toBeNull();
    expect(validateSnapshot({ ...baseV1, assets: "bad" })).toBeNull();
    expect(validateSnapshot({ ...baseV1, recipes: null })).toBeNull();
  });

  test("parseWorkspaceFile reports corrupt JSON and foreign files clearly", () => {
    expect(() => parseWorkspaceFile("{not json")).toThrow(/not valid JSON/);
    expect(() => parseWorkspaceFile("{}")).toThrow(/not an OmniVision/);
    expect(() => parseWorkspaceFile(JSON.stringify({ ...baseV1, version: 9 }))).toThrow(/not an OmniVision/);
  });

  test("parseWorkspaceFile round-trips a serialized v2 workspace", async () => {
    const snapshot = await serializeWorkspaceWithAssets({
      segment: "seg-01-pixelglyph",
      activeAssetId: "asset-1",
      recipes: [],
      undoDepth: 0,
      redoDepth: 0,
      segmentState: { settings: { mode: "blocks" } },
      assets: [
        {
          id: "asset-1",
          name: "pixel.png",
          kind: "image",
          mime: "image/png",
          blob: new Blob([new Uint8Array([1, 2, 3])]),
          source: "upload",
          width: 2,
          height: 2,
        },
      ],
    });
    expect(snapshot.version).toBe(2);
    expect(snapshot.assets[0].dataB64).toBe("AQID");
    expect(snapshot.segmentState).toEqual({ settings: { mode: "blocks" } });
    const parsed = parseWorkspaceFile(JSON.stringify(snapshot));
    expect(parsed.version).toBe(2);
    expect(parsed.segmentState).toEqual({ settings: { mode: "blocks" } });
    expect(parsed.assets).toEqual(snapshot.assets);
  });
});

describe("PixelGlyph persisted state sanitization", () => {
  test("sanitizeSettings fills defaults and clamps ranges", () => {
    const settings = sanitizeSettings({
      source: { rotation: 45, flipH: true, borderTolerance: 999 },
      filters: { smoothMode: "bogus", edgeMode: "canny", brightness: "x" },
      glyph: { mode: "hex", dither: "stucki", font: "fira", charWidth: 1, threshold: 999, aspectFineTune: 99 },
    });
    expect(settings.source.rotation).toBe(0);
    expect(settings.source.flipH).toBe(true);
    expect(settings.source.borderTolerance).toBe(255);
    expect(settings.filters.smoothMode).toBe("off");
    expect(settings.filters.edgeMode).toBe("canny");
    expect(settings.filters.brightness).toBe(0);
    expect(settings.glyph.mode).toBe("braille");
    expect(settings.glyph.dither).toBe("stucki");
    expect(settings.glyph.font).toBe("fira");
    expect(settings.glyph.charWidth).toBe(30);
    expect(settings.glyph.threshold).toBe(255);
    expect(settings.glyph.aspectFineTune).toBe(2);
  });

  test("sanitizePixelGlyphState rejects unusable payloads and repairs invalid fields", () => {
    expect(sanitizePixelGlyphState(null)).toBeNull();
    expect(sanitizePixelGlyphState({})).toBeNull();
    const state = sanitizePixelGlyphState({
      settings: { source: {}, filters: {}, glyph: {} },
      background: "red;background:url(x)",
      foreground: "#00F5D4",
      tool: "teleport",
      brushSize: 99,
      stampChar: "█extra",
      fillMatchColor: "yes",
      paintFgEnabled: true,
      cellFg: "#123",
      gridLines: true,
      mirrorX: "no",
    });
    expect(state).not.toBeNull();
    if (!state) return;
    expect(state.background).toBe("#09090B");
    expect(state.foreground).toBe("#00F5D4");
    expect(state.tool).toBe("pan");
    expect(state.brushSize).toBe(12);
    expect(state.stampChar).toBe("█");
    expect(state.fillMatchColor).toBe(false);
    expect(state.paintFgEnabled).toBe(true);
    expect(state.cellFg).toBe("#123");
    expect(state.gridLines).toBe(true);
    expect(state.mirrorX).toBe(false);
    expect(state.snapshot).toBeNull();
  });

  test("sanitizeSnapshot rebuilds valid documents, repairs grids and color maps", () => {
    expect(sanitizeSnapshot(null)).toBeNull();
    expect(sanitizeSnapshot({ doc: { cols: 2, rows: 2, layers: [] } })).toBeNull();
    const snapshot = sanitizeSnapshot({
      doc: {
        cols: 2,
        rows: 2,
        activeLayerId: "missing",
        layers: [
          {
            id: "layer-1",
            name: "Base",
            grid: ["A", "BC"],
            colorMap: { "0": { fg: "#fff" }, "1": { fg: "url(x)" }, bad: { fg: "#fff" } },
          },
        ],
      },
      selection: { x: 1, y: 1, w: 9, h: 9 },
    });
    expect(snapshot).not.toBeNull();
    if (!snapshot) return;
    expect(snapshot.doc.activeLayerId).toBe("layer-1");
    expect(snapshot.doc.layers[0].grid).toEqual(["A ", "BC"]);
    expect(snapshot.doc.layers[0].colorMap).toEqual({ "0": { fg: "#fff" } });
    expect(snapshot.doc.layers[0].visible).toBe(true);
    expect(snapshot.doc.layers[0].locked).toBe(false);
    expect(snapshot.selection).toEqual({ x: 1, y: 1, w: 1, h: 1 });
  });

  test("sanitizeSnapshot normalizes duplicate layer ids", () => {
    const snapshot = sanitizeSnapshot({
      doc: {
        cols: 1,
        rows: 1,
        layers: [
          { id: "dup", name: "Lower", grid: ["A"] },
          { id: "dup", name: "Upper", grid: ["B"] },
        ],
      },
    });
    expect(snapshot).not.toBeNull();
    if (!snapshot) return;
    expect(snapshot.doc.layers.length).toBe(2);
    expect(snapshot.doc.layers[0].id).not.toBe(snapshot.doc.layers[1].id);
    expect(snapshot.doc.layers[1].name).toBe("Upper");
  });
});
