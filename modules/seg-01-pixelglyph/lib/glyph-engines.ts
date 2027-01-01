/**
 * Pure glyph engine helpers shared by the glyph worker (browser) and unit tests (Bun).
 * No DOM or worker globals are referenced here.
 */

export const BLOCKS = {
  top: "\u2580", // ▀
  bottom: "\u2584", // ▄
  full: "\u2588", // █
  light: "\u2591", // ░
  medium: "\u2592", // ▒
  dark: "\u2593", // ▓
  empty: " ",
} as const;

const BLOCK_SHADES = [BLOCKS.empty, BLOCKS.light, BLOCKS.medium, BLOCKS.dark, BLOCKS.full];

/** Map one 1x2 binary sub-pixel pair (top, bottom) to a half-block character. */
export function blocksBinaryChar(topOn: boolean, bottomOn: boolean): string {
  if (topOn && bottomOn) return BLOCKS.full;
  if (topOn) return BLOCKS.top;
  if (bottomOn) return BLOCKS.bottom;
  return BLOCKS.empty;
}

function levelFromLuminance(value: number, cutoff: number): number {
  const span = Math.max(1, 255 - cutoff);
  const t = Math.max(0, Math.min(1, (value - cutoff) / span));
  return Math.min(4, Math.round(t * 4));
}

/**
 * Manual Blocks quantization rule (1x2 cell):
 * - Fully transparent / below the background cutoff renders as a space.
 * - Strong top/bottom contrast (one half bright, the other dark) uses ▀ / ▄.
 * - Otherwise the mean of both halves selects one of ░ ▒ ▓ █ (or space at level 0).
 */
export function blocksManualChar(
  topLuminance: number,
  bottomLuminance: number,
  cutoff: number,
  topOpaque = true,
  bottomOpaque = true,
): string {
  if (!topOpaque && !bottomOpaque) return BLOCKS.empty;
  const top = topOpaque ? topLuminance : 0;
  const bottom = bottomOpaque ? bottomLuminance : 0;
  if (Math.max(top, bottom) < cutoff) return BLOCKS.empty;
  const topLevel = topOpaque ? levelFromLuminance(top, cutoff) : 0;
  const bottomLevel = bottomOpaque ? levelFromLuminance(bottom, cutoff) : 0;
  if (topLevel >= 3 && bottomLevel <= 1) return BLOCKS.top;
  if (bottomLevel >= 3 && topLevel <= 1) return BLOCKS.bottom;
  const meanLevel = Math.round((topLevel + bottomLevel) / 2);
  return BLOCK_SHADES[Math.max(0, Math.min(4, meanLevel))];
}

/**
 * Render a whole Blocks grid from 1x2 sub-pixel binary bits (rows * 2 by cols).
 * Bit value 1 means ink.
 */
export function blocksGridFromBits(
  bits: Uint8Array,
  cols: number,
  rows: number,
  opaque?: Uint8Array,
): string[] {
  const lines: string[] = new Array(rows);
  const subCols = cols;
  for (let r = 0; r < rows; r++) {
    let line = "";
    for (let c = 0; c < cols; c++) {
      const topIdx = r * 2 * subCols + c;
      const bottomIdx = (r * 2 + 1) * subCols + c;
      const topOn = Boolean(bits[topIdx]) && (!opaque || Boolean(opaque[topIdx]));
      const bottomOn = Boolean(bits[bottomIdx]) && (!opaque || Boolean(opaque[bottomIdx]));
      line += blocksBinaryChar(topOn, bottomOn);
    }
    lines[r] = line;
  }
  return lines;
}

/** Mask bits for Box Line connectivity. */
export const BOX_UP = 1;
export const BOX_RIGHT = 2;
export const BOX_DOWN = 4;
export const BOX_LEFT = 8;

const BOX_BY_MASK: Record<number, string> = {
  0: "",
  1: "\u2502", // │ up only
  2: "\u2500", // ─ right only
  4: "\u2502", // │ down only
  5: "\u2502", // │ vertical
  8: "\u2500", // ─ left only
  9: "\u2518", // ┘ up + left
  10: "\u2500", // ─ horizontal
  11: "\u2534", // ┴ up + left + right
  12: "\u2510", // ┐ down + left
  13: "\u2524", // ┤ up + down + left
  14: "\u252c", // ┬ down + left + right
  15: "\u253c", // ┼ all four
  3: "\u2514", // └ up + right
  6: "\u250c", // ┌ right + down
  7: "\u251c", // ├ up + right + down
};

/** Map a 4-neighbour connectivity mask (U=1, R=2, D=4, L=8) to a box drawing character. */
export function boxCharForMask(mask: number): string {
  return BOX_BY_MASK[mask & 15] ?? "";
}

function diagonalFallback(gx: number, gy: number): string {
  // Edge tangent is perpendicular to the gradient: (-gy, gx). Screen y points down.
  const tx = -gy;
  const ty = gx;
  if (Math.abs(tx) < 1e-6 && Math.abs(ty) < 1e-6) return "\u253c"; // ┼
  if (Math.abs(tx) >= Math.abs(ty)) {
    if (Math.abs(ty) < 1e-6) return "\u2500"; // ─
    const slope = ty / tx;
    return slope > 0 ? "\u2572" : "\u2571"; // ╲ : ╱
  }
  if (Math.abs(tx) < 1e-6) return "\u2502"; // │
  const slope = ty / tx;
  return slope > 0 ? "\u2572" : "\u2571"; // ╲ : ╱
}

/**
 * Box Line engine.
 * A cell is an edge pixel when its Sobel magnitude `mag` reaches `cut`.
 * Connectivity with the 4-neighbours picks the junction character:
 * U/D -> │, L/R -> ─, corners └ ┘ ┌ ┐, tees ├ ┤ ┬ ┴, cross ┼.
 * Isolated edge pixels with no orthogonal neighbour use diagonal neighbours or the gradient
 * tangent to pick ╱ or ╲ (fallback ┼), so lines never break into random dots.
 */
export function connectBoxLines(
  mag: Float32Array | number[],
  gx: Float32Array | number[],
  gy: Float32Array | number[],
  cols: number,
  rows: number,
  cut: number,
  opaque?: Uint8Array,
): string[] {
  const has = (c: number, r: number): boolean => {
    if (c < 0 || c >= cols || r < 0 || r >= rows) return false;
    const idx = r * cols + c;
    if (opaque && !opaque[idx]) return false;
    return mag[idx] >= cut;
  };
  const lines: string[] = new Array(rows);
  for (let r = 0; r < rows; r++) {
    let line = "";
    for (let c = 0; c < cols; c++) {
      const idx = r * cols + c;
      if (!has(c, r)) {
        line += " ";
        continue;
      }
      let mask = 0;
      if (has(c, r - 1)) mask |= BOX_UP;
      if (has(c + 1, r)) mask |= BOX_RIGHT;
      if (has(c, r + 1)) mask |= BOX_DOWN;
      if (has(c - 1, r)) mask |= BOX_LEFT;
      if (mask === 0) {
        if (has(c - 1, r - 1) || has(c + 1, r + 1)) {
          line += "\u2572"; // ╲
        } else if (has(c + 1, r - 1) || has(c - 1, r + 1)) {
          line += "\u2571"; // ╱
        } else {
          line += diagonalFallback(gx[idx] ?? 0, gy[idx] ?? 0);
        }
        continue;
      }
      line += boxCharForMask(mask);
    }
    lines[r] = line;
  }
  return lines;
}

/** Sobel kernels applied to a cell-resolution grayscale grid (row-major, width = cols). */
export function sobelGradients(
  gray: Float32Array | number[],
  cols: number,
  rows: number,
): { mag: Float32Array; gx: Float32Array; gy: Float32Array } {
  const gx = new Float32Array(cols * rows);
  const gy = new Float32Array(cols * rows);
  const mag = new Float32Array(cols * rows);
  const at = (x: number, y: number) =>
    gray[Math.max(0, Math.min(rows - 1, y)) * cols + Math.max(0, Math.min(cols - 1, x))];
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const dx =
        -at(x - 1, y - 1) + at(x + 1, y - 1) -
        2 * at(x - 1, y) + 2 * at(x + 1, y) -
        at(x - 1, y + 1) + at(x + 1, y + 1);
      const dy =
        -at(x - 1, y - 1) - 2 * at(x, y - 1) - at(x + 1, y - 1) +
        at(x - 1, y + 1) + 2 * at(x, y + 1) + at(x + 1, y + 1);
      const idx = y * cols + x;
      gx[idx] = dx;
      gy[idx] = dy;
      mag[idx] = Math.hypot(dx, dy) / 4;
    }
  }
  return { mag, gx, gy };
}
