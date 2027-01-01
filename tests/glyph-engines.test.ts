import { describe, expect, test } from "bun:test";
import {
  BLOCKS,
  blocksBinaryChar,
  blocksGridFromBits,
  blocksManualChar,
  BOX_DOWN,
  BOX_LEFT,
  BOX_RIGHT,
  BOX_UP,
  boxCharForMask,
  connectBoxLines,
  sobelGradients,
} from "../modules/seg-01-pixelglyph/lib/glyph-engines";

describe("Blocks engine", () => {
  test("binary 1x2 mapping covers all four sub-pixel combinations", () => {
    expect(blocksBinaryChar(true, true)).toBe("\u2588"); // █
    expect(blocksBinaryChar(true, false)).toBe("\u2580"); // ▀
    expect(blocksBinaryChar(false, true)).toBe("\u2584"); // ▄
    expect(blocksBinaryChar(false, false)).toBe(" ");
  });

  test("manual quantization maps contrast to half blocks", () => {
    expect(blocksManualChar(250, 0, 16)).toBe(BLOCKS.top);
    expect(blocksManualChar(0, 250, 16)).toBe(BLOCKS.bottom);
    // Transparent half is treated as dark, so a bright bottom half becomes ▄.
    expect(blocksManualChar(250, 250, 16, false, true)).toBe(BLOCKS.bottom);
    expect(blocksManualChar(250, 250, 16, true, false)).toBe(BLOCKS.top);
  });

  test("manual quantization maps flat luminance to shades and respects cutoff", () => {
    expect(blocksManualChar(128, 128, 16)).toBe(BLOCKS.medium);
    expect(blocksManualChar(250, 250, 16)).toBe(BLOCKS.full);
    expect(blocksManualChar(0, 0, 16)).toBe(BLOCKS.empty);
    expect(blocksManualChar(10, 6, 16, true, true)).toBe(BLOCKS.empty);
    expect(blocksManualChar(128, 128, 16, false, false)).toBe(BLOCKS.empty);
  });

  test("grid-from-bits assembles cells in row-major order", () => {
    // Top row: [1, 0], bottom row: [1, 1] for a 2x1 grid.
    const bits = new Uint8Array([1, 0, 1, 1]);
    expect(blocksGridFromBits(bits, 2, 1)).toEqual(["\u2588\u2584"]);
    const opaque = new Uint8Array([0, 1, 1, 1]);
    expect(blocksGridFromBits(bits, 2, 1, opaque)).toEqual(["\u2584\u2584"]);
  });
});

describe("Box Line engine", () => {
  test("mask to character table covers every 4-neighbour combination", () => {
    const expected: Record<number, string> = {
      0: "",
      1: "\u2502", // │
      2: "\u2500", // ─
      3: "\u2514", // └
      4: "\u2502", // │
      5: "\u2502", // │
      6: "\u250c", // ┌
      7: "\u251c", // ├
      8: "\u2500", // ─
      9: "\u2518", // ┘
      10: "\u2500", // ─
      11: "\u2534", // ┴
      12: "\u2510", // ┐
      13: "\u2524", // ┤
      14: "\u252c", // ┬
      15: "\u253c", // ┼
    };
    for (let mask = 0; mask < 16; mask++) {
      expect(boxCharForMask(mask)).toBe(expected[mask]);
    }
    expect(boxCharForMask(BOX_UP | BOX_RIGHT | BOX_DOWN | BOX_LEFT)).toBe("\u253c");
  });

  test("connectivity builds junctions from orthogonal neighbours", () => {
    const cols = 3;
    const rows = 3;
    const mag = new Float32Array(cols * rows).fill(0);
    const gx = new Float32Array(cols * rows);
    const gy = new Float32Array(cols * rows);
    // Plus shape: centre, top, left, right, bottom.
    for (const idx of [1, 3, 4, 5, 7]) mag[idx] = 100;
    const lines = connectBoxLines(mag, gx, gy, cols, rows, 50);
    expect(lines).toEqual([" \u2502 ", "\u2500\u253c\u2500", " \u2502 "]);
  });

  test("corners and single arms follow the mask table", () => {
    const cols = 2;
    const rows = 2;
    const mag = new Float32Array([100, 100, 100, 0]);
    const zeros = new Float32Array(4);
    const lines = connectBoxLines(mag, zeros, zeros, cols, rows, 50);
    // (0,0) right + down = ┌, (1,0) left = ─, (0,1) up = │, (1,1) empty.
    expect(lines).toEqual(["\u250c\u2500", "\u2502 "]);
  });

  test("isolated pixels fall back to diagonal neighbours, then gradient tangent", () => {
    const cols = 3;
    const rows = 3;
    const mag = new Float32Array(cols * rows);
    mag[4] = 100; // (1,1)
    mag[0] = 100; // (0,0) diagonal neighbour
    const zeros = new Float32Array(cols * rows);
    const diagonal = connectBoxLines(mag, zeros, zeros, cols, rows, 50);
    expect(diagonal[0][0]).toBe("\u2572"); // ╲
    expect(diagonal[1][1]).toBe("\u2572");

    const single = new Float32Array(cols * rows);
    single[4] = 100;
    const gxS = new Float32Array(cols * rows);
    const gyS = new Float32Array(cols * rows);
    gxS[4] = 10; // gy = 0 -> tangent (0, 10) is vertical
    expect(connectBoxLines(single, gxS, gyS, cols, rows, 50)[1][1]).toBe("\u2502");
    gxS[4] = 0;
    gyS[4] = 10; // tangent (-10, 0) is horizontal
    expect(connectBoxLines(single, gxS, gyS, cols, rows, 50)[1][1]).toBe("\u2500");
    gxS[4] = 10;
    gyS[4] = 10; // tangent (-10, 10) is ╱
    expect(connectBoxLines(single, gxS, gyS, cols, rows, 50)[1][1]).toBe("\u2571");
    gyS[4] = -10; // tangent (10, 10) is ╲
    expect(connectBoxLines(single, gxS, gyS, cols, rows, 50)[1][1]).toBe("\u2572");
  });

  test("opaque mask hides edge cells", () => {
    const mag = new Float32Array([100, 100, 100, 100]);
    const zeros = new Float32Array(4);
    const opaque = new Uint8Array([1, 1, 0, 0]);
    const lines = connectBoxLines(mag, zeros, zeros, 2, 2, 50, opaque);
    expect(lines).toEqual(["\u2500\u2500", "  "]);
  });

  test("sobel gradients respond to a luminance step", () => {
    const gray = [0, 0, 255, 255];
    const { gx, gy, mag } = sobelGradients(gray, 4, 1);
    expect(gx[1]).toBeGreaterThan(100);
    expect(mag[1]).toBeGreaterThan(25);
    expect(gy[1]).toBe(0);
  });
});
