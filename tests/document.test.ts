import { describe, expect, test } from "bun:test";
import {
  activeLayer,
  addLayer,
  applyShape,
  blankDocument,
  clampSelection,
  clearActiveLayer,
  clearSelection,
  cloneDocument,
  composeCell,
  composeDocument,
  copySelection,
  countDocumentGlyphs,
  createDocument,
  deleteLayer,
  duplicateLayer,
  expandMirrorCells,
  floodFill,
  isBlankGlyph,
  isLayerEditable,
  mergeLayerDown,
  mirrorLayer,
  moveLayer,
  moveSelection,
  nudgeLayer,
  pasteSelection,
  renameLayer,
  resizeDocument,
  setActiveLayer,
  setCells,
  toggleLayerLock,
  toggleLayerVisibility,
  typeCharAt,
  wrapInTuiFrame,
} from "../modules/seg-01-pixelglyph/lib/document";
import type { GlyphDocument } from "../modules/seg-01-pixelglyph/lib/types";

function layerId(doc: GlyphDocument): string {
  return doc.activeLayerId;
}

function bottomId(doc: GlyphDocument): string {
  return doc.layers[0].id;
}

describe("document basics and Unicode cells", () => {
  test("stores Braille cells as single Unicode cells and pads rows", () => {
    const doc = createDocument(["\u28ff\u280b", "\u2800\u28ff"], 2, 2);
    expect(activeLayer(doc)?.grid).toEqual(["\u28ff\u280b", "\u2800\u28ff"]);
    const composed = composeDocument(doc, "\u2800");
    expect(composed.lines).toEqual(["\u28ff\u280b", "\u2800\u28ff"]);
    expect(composed.glyphs).toBe(3);
    expect(composed.cols).toBe(2);
    expect(composed.rows).toBe(2);
    expect(countDocumentGlyphs(doc)).toBe(3);
  });

  test("default compose fills blank cells with spaces and honors custom fill", () => {
    const doc = createDocument(["A"], 3, 2);
    expect(activeLayer(doc)?.grid).toEqual(["A  ", "   "]);
    expect(composeDocument(doc).lines).toEqual(["A  ", "   "]);
    expect(composeDocument(doc, "\u2800").lines).toEqual(["A\u2800\u2800", "\u2800\u2800\u2800"]);
    expect(composeDocument(doc).glyphs).toBe(1);
  });

  test("isBlankGlyph treats space and Braille blank as empty", () => {
    expect(isBlankGlyph(" ")).toBe(true);
    expect(isBlankGlyph("\u2800")).toBe(true);
    expect(isBlankGlyph("A")).toBe(false);
    expect(isBlankGlyph("")).toBe(true);
  });

  test("setCells paints only the active layer and leaves other layers untouched", () => {
    const base = createDocument(["AB", "CD"], 2, 2);
    const doc = addLayer(base, "Top");
    const next = setCells(doc, [0, 3], "X");
    expect(activeLayer(next)?.grid).toEqual(["X ", " X"]);
    expect(next.layers[0].grid).toEqual(["AB", "CD"]);
    expect(setCells(next, [0, 3], "X")).toBe(next);
  });
});

describe("per-cell colors", () => {
  test("setCells merges fg/bg and clears colors on demand", () => {
    let doc = createDocument(["A"], 1, 1);
    doc = setCells(doc, [0], "A", { fg: "#ff0000" });
    expect(activeLayer(doc)?.colorMap["0"]).toEqual({ fg: "#ff0000" });
    doc = setCells(doc, [0], "A", { bg: "#000000" });
    expect(activeLayer(doc)?.colorMap["0"]).toEqual({ fg: "#ff0000", bg: "#000000" });
    doc = setCells(doc, [0], "A", "clear");
    expect(activeLayer(doc)?.colorMap["0"]).toBeUndefined();
  });

  test("copy and paste keep per-cell colors", () => {
    const doc = setCells(createDocument(["AB", "CD"], 2, 2), [0], "A", { fg: "#ff0000" });
    const clip = copySelection(doc, { x: 0, y: 0, w: 2, h: 1 });
    expect(clip).not.toBeNull();
    expect(clip?.cells[0]).toEqual({ dx: 0, dy: 0, ch: "A", color: { fg: "#ff0000" } });
    expect(clip?.cells[1]).toEqual({ dx: 1, dy: 0, ch: "B", color: undefined });
    const target = blankDocument(4, 4);
    const pasted = pasteSelection(target, clip!, 2, 3);
    expect(activeLayer(pasted)?.grid[3]).toBe("  AB");
    expect(activeLayer(pasted)?.colorMap["14"]).toEqual({ fg: "#ff0000" });
  });

  test("paste clips cells outside the canvas", () => {
    const doc = setCells(createDocument(["AB"], 2, 1), [0], "A", { fg: "#ff0000" });
    const clip = copySelection(doc, { x: 0, y: 0, w: 2, h: 1 })!;
    const pasted = pasteSelection(blankDocument(2, 1), clip, 1, 0);
    expect(activeLayer(pasted)?.grid).toEqual([" A"]);
    expect(activeLayer(pasted)?.colorMap["1"]).toEqual({ fg: "#ff0000" });
    expect(activeLayer(pasted)?.colorMap["2"]).toBeUndefined();
  });

  test("moveSelection moves glyphs and colors together and clears the source", () => {
    let doc = createDocument(["A  ", "   ", "   "], 3, 3);
    doc = setCells(doc, [0], "A", { fg: "#00ff00" });
    const moved = moveSelection(doc, { x: 0, y: 0, w: 1, h: 1 }, 1, 1);
    expect(activeLayer(moved.doc)?.grid).toEqual(["   ", " A ", "   "]);
    expect(activeLayer(moved.doc)?.colorMap).toEqual({ "4": { fg: "#00ff00" } });
    expect(moved.selection).toEqual({ x: 1, y: 1, w: 1, h: 1 });
  });

  test("composeCell reports the top layer and its color", () => {
    let doc = createDocument(["A"], 1, 1);
    doc = setCells(doc, [0], "A", { fg: "#111111" });
    doc = addLayer(doc, "Top");
    doc = setCells(doc, [0], "B", { fg: "#222222" });
    const cell = composeCell(doc, 0);
    expect(cell.ch).toBe("B");
    expect(cell.color).toEqual({ fg: "#222222" });
    expect(cell.layerIndex).toBe(1);
    const hidden = toggleLayerVisibility(doc, layerId(doc));
    const below = composeCell(hidden, 0);
    expect(below.ch).toBe("A");
    expect(below.color).toEqual({ fg: "#111111" });
    expect(below.layerIndex).toBe(0);
  });

  test("composeDocument merges visible layers bottom-to-top and counts glyphs", () => {
    let doc = createDocument(["A   "], 4, 1);
    doc = addLayer(doc, "Top");
    doc = setCells(doc, [1], "B", { bg: "#000000" });
    doc = setCells(doc, [2], "C", { bg: "#000000" });
    const composed = composeDocument(doc);
    expect(composed.lines).toEqual(["ABC "]);
    expect(composed.glyphs).toBe(3);
    expect(composed.colors["1"]).toEqual({ bg: "#000000" });
    expect(composed.colors["2"]).toEqual({ bg: "#000000" });
  });
});

describe("flood fill", () => {
  test("respects the 4-direction boundary and does not leak diagonally", () => {
    const doc = createDocument(["...", ".#.", "..."], 3, 3);
    const filled = floodFill(doc, 0, "o");
    expect(activeLayer(filled)?.grid).toEqual(["ooo", "o#o", "ooo"]);
  });

  test("a wall stops the fill inside an enclosed region", () => {
    const doc = createDocument(["..#..", "..#..", "..#.."], 5, 3);
    const filled = floodFill(doc, 0, "o");
    expect(activeLayer(filled)?.grid).toEqual(["oo#..", "oo#..", "oo#.."]);
  });

  test("matchColor restricts the fill to cells with the same color", () => {
    const base = createDocument(["..", ".."], 2, 2);
    const doc = setCells(base, [0], ".", { fg: "#ff0000" });
    const strict = floodFill(doc, 0, "x", { matchColor: true });
    expect(activeLayer(strict)?.grid).toEqual(["x.", ".."]);
    const loose = floodFill(doc, 0, "x", { matchColor: false });
    expect(activeLayer(loose)?.grid).toEqual(["xx", "xx"]);
  });

  test("refuses locked layers and returns the same document when nothing changes", () => {
    const doc = createDocument(["..."], 3, 1);
    const locked = toggleLayerLock(doc, layerId(doc));
    expect(floodFill(locked, 0, "o")).toBe(locked);
    expect(floodFill(doc, 0, ".")).toBe(doc);
  });
});

describe("shape rasterization", () => {
  test("Bresenham line covers both ends", () => {
    const doc = createDocument([".....", ".....", ".....", ".....", "....."], 5, 5);
    const line = applyShape(doc, "line", { x: 0, y: 0 }, { x: 4, y: 4 }, "#");
    expect(activeLayer(line)?.grid).toEqual(["#....", ".#...", "..#..", "...#.", "....#"]);
    const flat = applyShape(doc, "line", { x: 0, y: 0 }, { x: 4, y: 0 }, "#");
    expect(activeLayer(flat)?.grid[0]).toBe("#####");
  });

  test("rectangle outline vs filled", () => {
    const doc = blankDocument(5, 5);
    const outline = applyShape(doc, "rect", { x: 1, y: 1 }, { x: 3, y: 3 }, "#");
    expect(activeLayer(outline)?.grid).toEqual(["     ", " ### ", " # # ", " ### ", "     "]);
    const filled = applyShape(doc, "rect-filled", { x: 1, y: 1 }, { x: 3, y: 3 }, "#");
    expect(activeLayer(filled)?.grid).toEqual(["     ", " ### ", " ### ", " ### ", "     "]);
  });

  test("ellipse filled contains the centre, outline is hollow", () => {
    const doc = blankDocument(5, 5);
    const filled = applyShape(doc, "ellipse-filled", { x: 0, y: 0 }, { x: 4, y: 4 }, "#");
    expect(activeLayer(filled)?.grid).toEqual(["  #  ", "#####", "#####", "#####", "  #  "]);
    const outline = applyShape(doc, "ellipse", { x: 0, y: 0 }, { x: 4, y: 4 }, "#");
    expect(activeLayer(outline)?.grid).toEqual(["  #  ", "## ##", "#   #", "## ##", "  #  "]);
  });

  test("applyShape refuses locked layers", () => {
    const doc = createDocument(["...", "...", "..."], 3, 3);
    const locked = toggleLayerLock(doc, layerId(doc));
    expect(applyShape(locked, "line", { x: 0, y: 0 }, { x: 2, y: 2 }, "#")).toBe(locked);
  });
});

describe("selection, mirror and nudge", () => {
  test("normalize and clamp selection", () => {
    expect(clampSelection({ x: -1, y: -1, w: 3, h: 3 }, 4, 4)).toEqual({ x: 0, y: 0, w: 2, h: 2 });
    expect(clampSelection({ x: 10, y: 10, w: 2, h: 2 }, 4, 4)).toBeNull();
  });

  test("clearSelection clears glyphs and colors on the active layer only", () => {
    let doc = createDocument(["AB"], 2, 1);
    doc = setCells(doc, [0], "A", { fg: "#ff0000" });
    doc = addLayer(doc, "Top");
    doc = setCells(doc, [0, 1], "XY");
    const next = clearSelection(doc, { x: 0, y: 0, w: 2, h: 1 });
    expect(activeLayer(next)?.grid).toEqual(["  "]);
    expect(next.layers[0].grid).toEqual(["AB"]);
    expect(next.layers[0].colorMap["0"]).toEqual({ fg: "#ff0000" });
  });

  test("mirrorLayer flips horizontally and vertically with colors", () => {
    const doc = setCells(createDocument(["AB", "CD"], 2, 2), [0], "A", { fg: "#ff0000" });
    const flippedX = mirrorLayer(doc, "x");
    expect(activeLayer(flippedX)?.grid).toEqual(["BA", "DC"]);
    expect(activeLayer(flippedX)?.colorMap["1"]).toEqual({ fg: "#ff0000" });
    expect(activeLayer(flippedX)?.colorMap["0"]).toBeUndefined();
    const flippedY = mirrorLayer(doc, "y");
    expect(activeLayer(flippedY)?.grid).toEqual(["CD", "AB"]);
    expect(activeLayer(flippedY)?.colorMap["2"]).toEqual({ fg: "#ff0000" });
  });

  test("mirrorLayer can be limited to the selection", () => {
    const doc = createDocument(["ABCD"], 4, 1);
    const mirrored = mirrorLayer(doc, "x", { x: 0, y: 0, w: 2, h: 1 });
    expect(activeLayer(mirrored)?.grid).toEqual(["BACD"]);
  });

  test("nudgeLayer shifts content and clips at edges", () => {
    const doc = createDocument(["AB", "CD"], 2, 2);
    const right = nudgeLayer(doc, 1, 0);
    expect(activeLayer(right.doc)?.grid).toEqual([" A", " C"]);
    const down = nudgeLayer(doc, 0, 1);
    expect(activeLayer(down.doc)?.grid).toEqual(["  ", "AB"]);
  });

  test("nudgeLayer moves only the selection when one exists", () => {
    const doc = createDocument(["AB", "CD"], 2, 2);
    const result = nudgeLayer(doc, 1, 0, { x: 0, y: 0, w: 1, h: 1 });
    expect(activeLayer(result.doc)?.grid).toEqual([" A", "CD"]);
    expect(result.selection).toEqual({ x: 1, y: 0, w: 1, h: 1 });
  });

  test("expandMirrorCells adds mirrored counterparts without duplicates", () => {
    expect(expandMirrorCells(4, 4, [0, 1], true, true)).toEqual([0, 3, 12, 15, 1, 2, 13, 14]);
    expect(expandMirrorCells(3, 3, [4], true, false)).toEqual([4]);
  });
});

describe("resize and TUI frame", () => {
  test("resize keeps cells in the area selected by the anchors", () => {
    const doc = setCells(createDocument(["AB", "CD"], 2, 2), [0], "A", { fg: "#ff0000" });
    const start = resizeDocument(doc, 4, 3, "start", "start");
    expect(start.cols).toBe(4);
    expect(start.rows).toBe(3);
    expect(activeLayer(start)?.grid).toEqual(["AB  ", "CD  ", "    "]);
    expect(activeLayer(start)?.colorMap["0"]).toEqual({ fg: "#ff0000" });

    const end = resizeDocument(doc, 4, 3, "end", "end");
    expect(activeLayer(end)?.grid).toEqual(["    ", "  AB", "  CD"]);
    expect(activeLayer(end)?.colorMap["6"]).toEqual({ fg: "#ff0000" });

    const center = resizeDocument(doc, 4, 2, "center", "center");
    expect(activeLayer(center)?.grid).toEqual([" AB ", " CD "]);
  });

  test("resize shrinks while preserving visible content inside the bounds", () => {
    const doc = createDocument(["ABCD", "EFGH"], 4, 2);
    const cropped = resizeDocument(doc, 2, 1, "start", "start");
    expect(activeLayer(cropped)?.grid).toEqual(["AB"]);
    const bottomRight = resizeDocument(doc, 2, 1, "end", "end");
    expect(activeLayer(bottomRight)?.grid).toEqual(["GH"]);
  });

  test("resize clamps dimensions to 1..600", () => {
    const big = resizeDocument(createDocument(["A"], 1, 1), 9999, 0, "start", "start");
    expect(big.cols).toBe(600);
    expect(big.rows).toBe(1);
  });

  test("wrapInTuiFrame supports all four border styles", () => {
    const doc = createDocument(["AB", "CD"], 2, 2);
    expect(activeLayer(wrapInTuiFrame(doc, "single"))?.grid).toEqual([
      "\u250c\u2500\u2500\u2510",
      "\u2502AB\u2502",
      "\u2502CD\u2502",
      "\u2514\u2500\u2500\u2518",
    ]);
    expect(activeLayer(wrapInTuiFrame(doc, "double"))?.grid[0]).toBe("\u2554\u2550\u2550\u2557");
    expect(activeLayer(wrapInTuiFrame(doc, "rounded"))?.grid[3]).toBe("\u2570\u2500\u2500\u256f");
    expect(activeLayer(wrapInTuiFrame(doc, "heavy"))?.grid[1]).toBe("\u2503AB\u2503");
  });

  test("wrapInTuiFrame places title and label inside the top and bottom border", () => {
    const doc = createDocument(["ABCD"], 4, 1);
    const framed = wrapInTuiFrame(doc, "double", "Hi", "End");
    const grid = activeLayer(framed)?.grid ?? [];
    expect(grid.length).toBe(3);
    expect(grid[0]).toBe("\u2554 Hi \u2557");
    expect(grid[2]).toBe("\u255a End\u255d");
    expect(grid[1]).toBe("\u2551ABCD\u2551");
  });

  test("wrapInTuiFrame refuses locked layers", () => {
    const doc = createDocument(["AB"], 2, 1);
    const locked = toggleLayerLock(doc, layerId(doc));
    expect(wrapInTuiFrame(locked, "single")).toBe(locked);
  });
});

describe("layer operations", () => {
  test("add, duplicate, rename and delete layers", () => {
    const base = setCells(createDocument(["AB"], 2, 1), [0], "A", { fg: "#ff0000" });
    const added = addLayer(base, "Overlay");
    expect(added.layers.length).toBe(2);
    expect(added.layers[1].name).toBe("Overlay");
    expect(added.activeLayerId).toBe(added.layers[1].id);

    const dup = duplicateLayer(base);
    expect(dup.layers.length).toBe(2);
    expect(dup.layers[1].name).toBe("Base copy");
    expect(dup.layers[1].grid).toEqual(["AB"]);
    expect(dup.layers[1].colorMap["0"]).toEqual({ fg: "#ff0000" });
    expect(dup.layers[1].grid).not.toBe(base.layers[0].grid);

    expect(renameLayer(base, bottomId(base), "  ")).toBe(base);
    expect(renameLayer(base, bottomId(base), "Canvas").layers[0].name).toBe("Canvas");

    const two = addLayer(base, "Top");
    const removed = deleteLayer(two, bottomId(two));
    expect(removed.layers.length).toBe(1);
    expect(removed.layers[0].name).toBe("Top");
    expect(deleteLayer(removed, removed.layers[0].id)).toBe(removed);
  });

  test("moveLayer reorders layers and refuses to leave the stack", () => {
    let doc = createDocument(["A"], 1, 1);
    const baseId = bottomId(doc);
    doc = addLayer(doc, "Mid");
    doc = addLayer(doc, "Top");
    const topId = doc.layers[2].id;
    const movedDown = moveLayer(doc, topId, -1);
    expect(movedDown.layers.map((l) => l.name)).toEqual(["Base", "Top", "Mid"]);
    const movedUp = moveLayer(doc, baseId, 1);
    expect(movedUp.layers.map((l) => l.name)).toEqual(["Mid", "Base", "Top"]);
    expect(moveLayer(doc, topId, 1)).toBe(doc);
    expect(moveLayer(doc, baseId, -1)).toBe(doc);
  });

  test("setActiveLayer switches the editing target and rejects unknown ids", () => {
    const two = addLayer(createDocument(["A"], 1, 1), "Top");
    const baseId = bottomId(two);
    const switched = setActiveLayer(two, baseId);
    expect(switched.activeLayerId).toBe(baseId);
    expect(setActiveLayer(switched, baseId)).toBe(switched);
    expect(setActiveLayer(two, "missing")).toBe(two);
  });

  test("locked and hidden layers reject edits", () => {
    const doc = createDocument(["AB"], 2, 1);
    const locked = toggleLayerLock(doc, layerId(doc));
    expect(isLayerEditable(activeLayer(locked))).toBe(false);
    expect(setCells(locked, [0], "X")).toBe(locked);
    expect(clearActiveLayer(locked)).toBe(locked);
    expect(mirrorLayer(locked, "x")).toBe(locked);
    const hidden = toggleLayerVisibility(doc, layerId(doc));
    expect(setCells(hidden, [0], "X")).toBe(hidden);
  });

  test("clearActiveLayer only clears the active layer", () => {
    let doc = createDocument(["AB"], 2, 1);
    doc = addLayer(doc, "Top");
    doc = setCells(doc, [0], "X", { fg: "#ff0000" });
    const next = clearActiveLayer(doc);
    expect(activeLayer(next)?.grid).toEqual(["  "]);
    expect(activeLayer(next)?.colorMap).toEqual({});
    expect(next.layers[0].grid).toEqual(["AB"]);
  });

  test("mergeLayerDown merges glyphs, colors and blank color-only cells", () => {
    let doc = setCells(createDocument(["A  "], 3, 1), [0], "A", { fg: "#ff0000" });
    doc = addLayer(doc, "Top");
    doc = setCells(doc, [1], "B", { fg: "#00ff00" });
    doc = setCells(doc, [2], " ", { bg: "#0000ff" });
    const merged = mergeLayerDown(doc);
    expect(merged.layers.length).toBe(1);
    expect(activeLayer(merged)?.grid).toEqual(["AB "]);
    expect(activeLayer(merged)?.colorMap["0"]).toEqual({ fg: "#ff0000" });
    expect(activeLayer(merged)?.colorMap["1"]).toEqual({ fg: "#00ff00" });
    expect(activeLayer(merged)?.colorMap["2"]).toEqual({ bg: "#0000ff" });
    expect(activeLayer(merged)?.name).toBe("Base");
  });

  test("mergeLayerDown refuses the bottom layer and locked layers", () => {
    const single = createDocument(["A"], 1, 1);
    expect(mergeLayerDown(single)).toBe(single);
    let doc = addLayer(createDocument(["A"], 1, 1), "Top");
    const topId = doc.layers[1].id;
    const topLocked = toggleLayerLock(doc, topId);
    expect(mergeLayerDown(topLocked)).toBe(topLocked);
    doc = addLayer(createDocument(["A"], 1, 1), "Top");
    const baseLocked = toggleLayerLock(doc, bottomId(doc));
    expect(mergeLayerDown(baseLocked)).toBe(baseLocked);
  });
});

describe("text typing and snapshots", () => {
  test("typeCharAt types a character, advances and clamps at the right edge", () => {
    const doc = createDocument(["...", "..."], 3, 2);
    const first = typeCharAt(doc, 0, "A");
    expect(activeLayer(first.doc)?.grid[0]).toBe("A..");
    expect(first.nextIndex).toBe(1);
    const edge = typeCharAt(doc, 2, "Z");
    expect(activeLayer(edge.doc)?.grid[0]).toBe("..Z");
    expect(edge.nextIndex).toBe(2);
  });

  test("typeCharAt applies colors and handles Enter as a newline", () => {
    const doc = createDocument(["...", "..."], 3, 2);
    const colored = typeCharAt(doc, 1, "Q", { fg: "#ff0000" });
    expect(activeLayer(colored.doc)?.colorMap["1"]).toEqual({ fg: "#ff0000" });
    const nextLine = typeCharAt(doc, 1, "Enter");
    expect(nextLine.doc).toBe(doc);
    expect(nextLine.nextIndex).toBe(4);
    const lastRow = typeCharAt(doc, 4, "Enter");
    expect(lastRow.nextIndex).toBe(4);
  });

  test("typeCharAt does nothing on an out-of-range index", () => {
    const doc = createDocument(["A"], 1, 1);
    expect(typeCharAt(doc, 5, "B").doc).toBe(doc);
    expect(typeCharAt(doc, 5, "B").nextIndex).toBe(5);
  });

  test("cloneDocument deep copies grids and color maps", () => {
    const doc = setCells(createDocument(["AB"], 2, 1), [0], "A", { fg: "#ff0000" });
    const copy = cloneDocument(doc);
    expect(copy).toEqual(doc);
    expect(copy).not.toBe(doc);
    expect(copy.layers[0].grid).not.toBe(doc.layers[0].grid);
    expect(copy.layers[0].colorMap).not.toBe(doc.layers[0].colorMap);
  });
});
