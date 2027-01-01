/// <reference lib="webworker" />

import type {
  GlyphMode,
  GlyphSettings,
  PrepareRequest,
  ProcessRequest,
  ProcessResult,
  WorkerRequest,
  WorkerResponse,
} from "../modules/seg-01-pixelglyph/lib/types";
import { cellAspect, GLYPH_RAMPS, normalizeCustomRamp, subPixelGrid } from "../modules/seg-01-pixelglyph/lib/presets";
import {
  blocksGridFromBits,
  blocksManualChar,
  connectBoxLines,
  sobelGradients,
} from "../modules/seg-01-pixelglyph/lib/glyph-engines";

type Gray = Float32Array<ArrayBufferLike>;

interface Size {
  w: number;
  h: number;
}

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
const clamp255 = (v: number) => clamp(v, 0, 255);

function resampleLanczosChannel(
  channel: Float32Array,
  sw: number,
  sh: number,
  dw: number,
  dh: number,
): Float32Array {
  const out = new Float32Array(dw * dh);
  const a = 3;
  const scaleX = sw / dw;
  const scaleY = sh / dh;
  const kernel = (x: number) => {
    const ax = Math.abs(x);
    if (ax < 1e-6) return 1;
    if (ax >= a) return 0;
    const pix = Math.PI * ax;
    return (a * Math.sin(pix) * Math.sin(pix / a)) / (pix * pix);
  };
  const weightsX: Array<Array<[number, number]>> = new Array(dw);
  for (let x = 0; x < dw; x++) {
    const center = (x + 0.5) * scaleX - 0.5;
    const lo = Math.max(0, Math.floor(center - a + 1));
    const hi = Math.min(sw - 1, Math.ceil(center + a - 1));
    const list: Array<[number, number]> = [];
    let sum = 0;
    for (let sx = lo; sx <= hi; sx++) {
      const w = kernel(center - sx);
      if (w !== 0) {
        list.push([sx, w]);
        sum += w;
      }
    }
    weightsX[x] = list.map(([sx, w]) => [sx, w / (sum || 1)]);
  }
  const weightsY: Array<Array<[number, number]>> = new Array(dh);
  for (let y = 0; y < dh; y++) {
    const center = (y + 0.5) * scaleY - 0.5;
    const lo = Math.max(0, Math.floor(center - a + 1));
    const hi = Math.min(sh - 1, Math.ceil(center + a - 1));
    const list: Array<[number, number]> = [];
    let sum = 0;
    for (let sy = lo; sy <= hi; sy++) {
      const w = kernel(center - sy);
      if (w !== 0) {
        list.push([sy, w]);
        sum += w;
      }
    }
    weightsY[y] = list.map(([sy, w]) => [sy, w / (sum || 1)]);
  }
  for (let y = 0; y < dh; y++) {
    const wy = weightsY[y];
    for (let x = 0; x < dw; x++) {
      const wx = weightsX[x];
      let value = 0;
      for (const [sy, ky] of wy) {
        const row = sy * sw;
        let acc = 0;
        for (const [sx, kx] of wx) acc += channel[row + sx] * kx;
        value += acc * ky;
      }
      out[y * dw + x] = value;
    }
  }
  return out;
}

function resampleLanczos(
  r: Float32Array,
  g: Float32Array,
  b: Float32Array,
  a: Float32Array,
  sw: number,
  sh: number,
  dw: number,
  dh: number,
): { r: Float32Array; g: Float32Array; b: Float32Array; a: Float32Array } {
  return {
    r: resampleLanczosChannel(r, sw, sh, dw, dh),
    g: resampleLanczosChannel(g, sw, sh, dw, dh),
    b: resampleLanczosChannel(b, sw, sh, dw, dh),
    a: resampleLanczosChannel(a, sw, sh, dw, dh),
  };
}

function splitRgba(rgba: Uint8ClampedArray, len: number) {
  const r = new Float32Array(len);
  const g = new Float32Array(len);
  const b = new Float32Array(len);
  const a = new Float32Array(len);
  for (let i = 0, p = 0; i < len; i++, p += 4) {
    r[i] = rgba[p];
    g[i] = rgba[p + 1];
    b[i] = rgba[p + 2];
    a[i] = rgba[p + 3];
  }
  return { r, g, b, a };
}

function transformOrientation(src: Uint8ClampedArray, size: Size, rotation: number, flipH: boolean, flipV: boolean) {
  const swap = rotation === 90 || rotation === 270;
  const w = swap ? size.h : size.w;
  const h = swap ? size.w : size.h;
  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < size.h; y++) {
    for (let x = 0; x < size.w; x++) {
      let nx = x;
      let ny = y;
      if (rotation === 90) {
        nx = size.h - 1 - y;
        ny = x;
      } else if (rotation === 180) {
        nx = size.w - 1 - x;
        ny = size.h - 1 - y;
      } else if (rotation === 270) {
        nx = y;
        ny = size.w - 1 - x;
      }
      if (flipH) nx = w - 1 - nx;
      if (flipV) ny = h - 1 - ny;
      const sp = (y * size.w + x) * 4;
      const dp = (ny * w + nx) * 4;
      out[dp] = src[sp];
      out[dp + 1] = src[sp + 1];
      out[dp + 2] = src[sp + 2];
      out[dp + 3] = src[sp + 3];
    }
  }
  return { data: out, w, h };
}

function borderFloodFill(
  rgba: Uint8ClampedArray,
  w: number,
  h: number,
  tolerance: number,
): Uint8Array {
  const len = w * h;
  const removed = new Uint8Array(len);
  if (tolerance <= 0) return removed;
  const seed = new Uint8ClampedArray(4);
  const sp = 0;
  seed[0] = rgba[sp];
  seed[1] = rgba[sp + 1];
  seed[2] = rgba[sp + 2];
  seed[3] = rgba[sp + 3];
  const tol2 = tolerance * tolerance * 3;
  const queue = new Int32Array(len);
  let head = 0;
  let tail = 0;
  const tryPush = (idx: number) => {
    if (removed[idx]) return;
    const p = idx * 4;
    if (rgba[p + 3] < 16) {
      removed[idx] = 1;
      queue[tail++] = idx;
      return;
    }
    const dr = rgba[p] - seed[0];
    const dg = rgba[p + 1] - seed[1];
    const db = rgba[p + 2] - seed[2];
    if (dr * dr + dg * dg + db * db <= tol2) {
      removed[idx] = 1;
      queue[tail++] = idx;
    }
  };
  for (let x = 0; x < w; x++) {
    tryPush(x);
    tryPush((h - 1) * w + x);
  }
  for (let y = 1; y < h - 1; y++) {
    tryPush(y * w);
    tryPush(y * w + w - 1);
  }
  while (head < tail) {
    const idx = queue[head++];
    const x = idx % w;
    const y = (idx - x) / w;
    if (x > 0) tryPush(idx - 1);
    if (x < w - 1) tryPush(idx + 1);
    if (y > 0) tryPush(idx - w);
    if (y < h - 1) tryPush(idx + w);
  }
  return removed;
}

function gaussianBlur(src: Gray, w: number, h: number, sigma: number): Gray {
  if (sigma <= 0) return src;
  const radius = Math.max(1, Math.ceil(sigma * 2.5));
  const kernel = new Float32Array(radius * 2 + 1);
  let sum = 0;
  for (let i = -radius; i <= radius; i++) {
    const v = Math.exp(-(i * i) / (2 * sigma * sigma));
    kernel[i + radius] = v;
    sum += v;
  }
  for (let i = 0; i < kernel.length; i++) kernel[i] /= sum;
  const tmp = new Float32Array(w * h);
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      let acc = 0;
      for (let k = -radius; k <= radius; k++) {
        acc += src[row + clamp(x + k, 0, w - 1)] * kernel[k + radius];
      }
      tmp[row + x] = acc;
    }
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let acc = 0;
      for (let k = -radius; k <= radius; k++) {
        acc += tmp[clamp(y + k, 0, h - 1) * w + x] * kernel[k + radius];
      }
      out[y * w + x] = acc;
    }
  }
  return out;
}

function medianFilter(src: Gray, w: number, h: number, radius: number): Gray {
  if (radius <= 0) return src;
  const r = Math.round(radius);
  const out = new Float32Array(w * h);
  const winSize = (2 * r + 1) * (2 * r + 1);
  const buf = new Float32Array(winSize);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let n = 0;
      for (let dy = -r; dy <= r; dy++) {
        const yy = clamp(y + dy, 0, h - 1) * w;
        for (let dx = -r; dx <= r; dx++) {
          buf[n++] = src[yy + clamp(x + dx, 0, w - 1)];
        }
      }
      const slice = buf.subarray(0, n);
      slice.sort();
      out[y * w + x] = slice[n >> 1];
    }
  }
  return out;
}

function bilateralFilter(src: Gray, w: number, h: number, sigmaColor: number, radius = 2): Gray {
  const sigmaS = Math.max(0.8, radius * 0.65);
  const rangeInv = 1 / (2 * sigmaColor * sigmaColor);
  const spatialInv = 1 / (2 * sigmaS * sigmaS);
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const center = src[y * w + x];
      let sum = 0;
      let wsum = 0;
      for (let dy = -radius; dy <= radius; dy++) {
        const yy = clamp(y + dy, 0, h - 1) * w;
        for (let dx = -radius; dx <= radius; dx++) {
          const value = src[yy + clamp(x + dx, 0, w - 1)];
          const dr = value - center;
          const weight = Math.exp(-(dx * dx + dy * dy) * spatialInv - dr * dr * rangeInv);
          sum += value * weight;
          wsum += weight;
        }
      }
      out[y * w + x] = wsum > 0 ? sum / wsum : center;
    }
  }
  return out;
}

function kuwaharaFilter(src: Gray, w: number, h: number, radius = 2): Gray {
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let bestMean = 0;
      let bestVar = Infinity;
      const quadrants = [
        [-radius, 0, -radius, 0],
        [0, radius, -radius, 0],
        [-radius, 0, 0, radius],
        [0, radius, 0, radius],
      ];
      for (const [x0, x1, y0, y1] of quadrants) {
        let sum = 0;
        let sum2 = 0;
        let n = 0;
        for (let dy = y0; dy <= y1; dy++) {
          const yy = clamp(y + dy, 0, h - 1) * w;
          for (let dx = x0; dx <= x1; dx++) {
            const v = src[yy + clamp(x + dx, 0, w - 1)];
            sum += v;
            sum2 += v * v;
            n++;
          }
        }
        const mean = sum / n;
        const variance = Math.max(0, sum2 / n - mean * mean);
        if (variance < bestVar) {
          bestVar = variance;
          bestMean = mean;
        }
      }
      out[y * w + x] = bestMean;
    }
  }
  return out;
}

function unsharpMask(src: Gray, w: number, h: number, amount: number): Gray {
  if (amount <= 0) return src;
  const blurred = gaussianBlur(src, w, h, 1.1);
  const out = new Float32Array(w * h);
  for (let i = 0; i < out.length; i++) {
    out[i] = clamp255(src[i] + amount * (src[i] - blurred[i]));
  }
  return out;
}

function clahe(src: Gray, w: number, h: number, tile = 8, clipLimit = 2.5): Gray {
  const tilesX = Math.max(1, Math.round(w / tile));
  const tilesY = Math.max(1, Math.round(h / tile));
  const tw = Math.ceil(w / tilesX);
  const th = Math.ceil(h / tilesY);
  const cdfs = new Float32Array(tilesX * tilesY * 256);
  for (let ty = 0; ty < tilesY; ty++) {
    for (let tx = 0; tx < tilesX; tx++) {
      const hist = new Float32Array(256);
      const x0 = tx * tw;
      const y0 = ty * th;
      const x1 = Math.min(w, x0 + tw);
      const y1 = Math.min(h, y0 + th);
      let total = 0;
      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
          hist[clamp255(src[y * w + x]) | 0]++;
          total++;
        }
      }
      if (total === 0) continue;
      const limit = Math.max(1, (total / 256) * clipLimit);
      let excess = 0;
      for (let i = 0; i < 256; i++) {
        if (hist[i] > limit) {
          excess += hist[i] - limit;
          hist[i] = limit;
        }
      }
      const redistrib = excess / 256;
      let acc = 0;
      const base = (ty * tilesX + tx) * 256;
      for (let i = 0; i < 256; i++) {
        acc += hist[i] + redistrib;
        cdfs[base + i] = clamp((acc / total) * 255, 0, 255);
      }
    }
  }
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const v = clamp255(src[y * w + x]) | 0;
      const fx = clamp((x - tw / 2) / tw, 0, tilesX - 1);
      const fy = clamp((y - th / 2) / th, 0, tilesY - 1);
      const x0 = Math.floor(fx);
      const y0 = Math.floor(fy);
      const x1 = Math.min(tilesX - 1, x0 + 1);
      const y1 = Math.min(tilesY - 1, y0 + 1);
      const dx = fx - x0;
      const dy = fy - y0;
      const sample = (tx: number, ty: number) => cdfs[(ty * tilesX + tx) * 256 + v];
      const top = sample(x0, y0) * (1 - dx) + sample(x1, y0) * dx;
      const bottom = sample(x0, y1) * (1 - dx) + sample(x1, y1) * dx;
      out[y * w + x] = top * (1 - dy) + bottom * dy;
    }
  }
  return out;
}

function sobelMagnitude(src: Gray, w: number, h: number): Gray {
  const out = new Float32Array(w * h);
  const at = (x: number, y: number) => src[clamp(y, 0, h - 1) * w + clamp(x, 0, w - 1)];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const gx =
        -at(x - 1, y - 1) + at(x + 1, y - 1) -
        2 * at(x - 1, y) + 2 * at(x + 1, y) -
        at(x - 1, y + 1) + at(x + 1, y + 1);
      const gy =
        -at(x - 1, y - 1) - 2 * at(x, y - 1) - at(x + 1, y - 1) +
        at(x - 1, y + 1) + 2 * at(x, y + 1) + at(x + 1, y + 1);
      out[y * w + x] = clamp255(Math.hypot(gx, gy) * 0.35);
    }
  }
  return out;
}

function cannyEdges(src: Gray, w: number, h: number, low: number, high: number): Gray {
  const smooth = gaussianBlur(src, w, h, 1.2);
  const at = (arr: Gray, x: number, y: number) => arr[clamp(y, 0, h - 1) * w + clamp(x, 0, w - 1)];
  const mag = new Float32Array(w * h);
  const dir = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const gx = -at(smooth, x - 1, y - 1) + at(smooth, x + 1, y - 1) -
        2 * at(smooth, x - 1, y) + 2 * at(smooth, x + 1, y) -
        at(smooth, x - 1, y + 1) + at(smooth, x + 1, y + 1);
      const gy = -at(smooth, x - 1, y - 1) - 2 * at(smooth, x, y - 1) - at(smooth, x + 1, y - 1) +
        at(smooth, x - 1, y + 1) + 2 * at(smooth, x, y + 1) + at(smooth, x + 1, y + 1);
      mag[y * w + x] = Math.hypot(gx, gy) * 0.35;
      let angle = (Math.atan2(gy, gx) * 180) / Math.PI;
      if (angle < 0) angle += 180;
      dir[y * w + x] = angle;
    }
  }
  const thin = new Float32Array(w * h);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const idx = y * w + x;
      const m = mag[idx];
      if (m <= 0) continue;
      const angle = dir[idx];
      let a = 0;
      let b = 0;
      if (angle < 22.5 || angle >= 157.5) {
        a = mag[idx - 1];
        b = mag[idx + 1];
      } else if (angle < 67.5) {
        a = mag[idx - w + 1];
        b = mag[idx + w - 1];
      } else if (angle < 112.5) {
        a = mag[idx - w];
        b = mag[idx + w];
      } else {
        a = mag[idx - w - 1];
        b = mag[idx + w + 1];
      }
      thin[idx] = m >= a && m >= b ? m : 0;
    }
  }
  const strong = new Uint8Array(w * h);
  const weak = new Uint8Array(w * h);
  for (let i = 0; i < thin.length; i++) {
    if (thin[i] >= high) strong[i] = 1;
    else if (thin[i] >= low) weak[i] = 1;
  }
  const queue = new Int32Array(w * h);
  let head = 0;
  let tail = 0;
  for (let i = 0; i < strong.length; i++) {
    if (strong[i]) queue[tail++] = i;
  }
  while (head < tail) {
    const idx = queue[head++];
    const x = idx % w;
    const y = (idx - x) / w;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dy === 0) continue;
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || nx >= w || ny < 0 || ny >= h) continue;
        const n = ny * w + nx;
        if (weak[n] && !strong[n]) {
          strong[n] = 1;
          queue[tail++] = n;
        }
      }
    }
  }
  const out = new Float32Array(w * h);
  for (let i = 0; i < out.length; i++) out[i] = strong[i] ? 255 : 0;
  return out;
}

function differenceOfGaussians(src: Gray, w: number, h: number): Gray {
  const a = gaussianBlur(src, w, h, 1);
  const b = gaussianBlur(src, w, h, 2.4);
  const out = new Float32Array(w * h);
  for (let i = 0; i < out.length; i++) out[i] = clamp255(Math.abs(a[i] - b[i]) * 3.2);
  return out;
}

function morph(src: Gray, w: number, h: number, radius: number, mode: "dilate" | "erode"): Gray {
  if (radius <= 0) return src;
  const r = Math.round(radius);
  const isDilate = mode === "dilate";
  const tmp = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let best = isDilate ? -Infinity : Infinity;
      for (let dy = -r; dy <= r; dy++) {
        const yy = clamp(y + dy, 0, h - 1) * w;
        for (let dx = -r; dx <= r; dx++) {
          const v = src[yy + clamp(x + dx, 0, w - 1)];
          if (isDilate ? v > best : v < best) best = v;
        }
      }
      tmp[y * w + x] = best;
    }
  }
  return tmp;
}

function otsuThreshold(src: Gray): number {
  const hist = new Int32Array(256);
  for (let i = 0; i < src.length; i++) hist[clamp255(src[i]) | 0]++;
  const total = src.length;
  let sum = 0;
  for (let i = 0; i < 256; i++) sum += i * hist[i];
  let sumB = 0;
  let wB = 0;
  let maxVariance = -1;
  let best = 128;
  for (let t = 0; t < 256; t++) {
    wB += hist[t];
    if (wB === 0) continue;
    const wF = total - wB;
    if (wF === 0) break;
    sumB += t * hist[t];
    const mB = sumB / wB;
    const mF = (sum - sumB) / wF;
    const variance = wB * wF * (mB - mF) * (mB - mF);
    if (variance > maxVariance) {
      maxVariance = variance;
      best = t;
    }
  }
  return best;
}

const BAYER4 = [
  [0, 8, 2, 10],
  [12, 4, 14, 6],
  [3, 11, 1, 9],
  [15, 7, 13, 5],
];

const BAYER8 = [
  [0, 32, 8, 40, 2, 34, 10, 42],
  [48, 16, 56, 24, 50, 18, 58, 26],
  [12, 44, 4, 36, 14, 46, 6, 38],
  [60, 28, 52, 20, 62, 30, 54, 22],
  [3, 35, 11, 43, 1, 33, 9, 41],
  [51, 19, 59, 27, 49, 17, 57, 25],
  [15, 47, 7, 39, 13, 45, 5, 37],
  [63, 31, 55, 23, 61, 29, 53, 21],
];

function quantize(
  gray: Gray,
  w: number,
  h: number,
  dither: string,
  threshold: number,
  opaque: Uint8Array,
): Uint8Array {
  const bits = new Uint8Array(w * h);
  if (dither === "otsu") {
    const t = otsuThreshold(gray);
    for (let i = 0; i < bits.length; i++) bits[i] = opaque[i] && gray[i] >= t ? 1 : 0;
    return bits;
  }
  if (dither === "manual") {
    for (let i = 0; i < bits.length; i++) bits[i] = opaque[i] && gray[i] >= threshold ? 1 : 0;
    return bits;
  }
  if (dither === "bayer4" || dither === "bayer8") {
    const matrix = dither === "bayer4" ? BAYER4 : BAYER8;
    const size = matrix.length;
    const scale = 255 / (size * size);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        const bias = (matrix[y % size][x % size] + 0.5) * scale - 128;
        bits[i] = opaque[i] && gray[i] + bias >= threshold ? 1 : 0;
      }
    }
    return bits;
  }
  const errors = new Float32Array(w * h);
  const spread: Record<string, Array<[number, number, number]>> = {
    "floyd-steinberg": [[1, 0, 7 / 16], [-1, 1, 3 / 16], [0, 1, 5 / 16], [1, 1, 1 / 16]],
    atkinson: [
      [1, 0, 1 / 8], [2, 0, 1 / 8],
      [-1, 1, 1 / 8], [0, 1, 1 / 8], [1, 1, 1 / 8],
      [0, 2, 1 / 8],
    ],
    stucki: [
      [1, 0, 8 / 42], [2, 0, 4 / 42],
      [-2, 1, 2 / 42], [-1, 1, 4 / 42], [0, 1, 8 / 42], [1, 1, 4 / 42], [2, 1, 2 / 42],
      [-2, 2, 1 / 42], [-1, 2, 2 / 42], [0, 2, 4 / 42], [1, 2, 2 / 42], [2, 2, 1 / 42],
    ],
  };
  const kernel = spread[dither] ?? spread["floyd-steinberg"];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const value = clamp255(gray[i] + errors[i]);
      const bit = opaque[i] && value >= threshold ? 1 : 0;
      bits[i] = bit;
      if (!opaque[i]) continue;
      const err = value - (bit ? 255 : 0);
      for (const [dx, dy, factor] of kernel) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || nx >= w || ny < 0 || ny >= h || !opaque[ny * w + nx]) continue;
        errors[ny * w + nx] += err * factor;
      }
    }
  }
  return bits;
}

const BRAILLE_DOTS: ReadonlyArray<readonly [number, number]> = [
  [0, 0], [0, 1], [0, 2],
  [1, 0], [1, 1], [1, 2],
  [0, 3], [1, 3],
];

function directionalGlyph(gx: number, gy: number): string {
  const angle = Math.atan2(gy, gx);
  const deg = ((angle * 180) / Math.PI + 360) % 180;
  if (deg < 22.5 || deg >= 157.5) return "-";
  if (deg < 67.5) return "\\";
  if (deg < 112.5) return "|";
  return "/";
}

/** Braille engine: 2x4 sub-pixel binary quantization with optional dithering. */
function renderBraille(
  bits: Uint8Array,
  w: number,
  cols: number,
  rows: number,
  id: number,
): ProcessResult {
  const lines: string[] = new Array(rows);
  let glyphCount = 0;
  for (let r = 0; r < rows; r++) {
    let line = "";
    for (let c = 0; c < cols; c++) {
      let code = 0;
      for (let d = 0; d < 8; d++) {
        const [dx, dy] = BRAILLE_DOTS[d];
        const idx = (r * 4 + dy) * w + (c * 2 + dx);
        if (bits[idx]) code |= 1 << d;
      }
      line += String.fromCharCode(0x2800 + code);
      if (code !== 0) glyphCount++;
    }
    lines[r] = line;
  }
  return { type: "result", id, cols, rows, text: lines.join("\n"), glyphs: glyphCount };
}

/** ASCII engine: 1x1 cell luminance ramp, no binary dithering, clean empty spaces. */
function renderAscii(
  gray: Gray,
  edgeSource: Gray | null,
  w: number,
  cols: number,
  rows: number,
  glyph: GlyphSettings,
  opaque: Uint8Array,
  id: number,
): ProcessResult {
  const rampMode = glyph.mode === "letters" || glyph.mode === "numbers" || glyph.mode === "symbols" ? glyph.mode : "symbols";
  const rampRaw = glyph.mode === "symbols" && glyph.customRamp
    ? normalizeCustomRamp(glyph.customRamp)
    : GLYPH_RAMPS[rampMode];
  const ramp = Array.from(rampRaw.length >= 2 ? rampRaw : " .:-=+*#%@");
  const cutoff = clamp(glyph.asciiCutoff, 0, 240);
  const denom = Math.max(1, 255 - cutoff);
  const lines: string[] = new Array(rows);
  let glyphCount = 0;

  for (let r = 0; r < rows; r++) {
    let line = "";
    for (let c = 0; c < cols; c++) {
      const idx = r * w + c;
      let ch = " ";
      if (opaque[idx] && gray[idx] >= cutoff) {
        if (glyph.directionalFlow && edgeSource) {
          const x0 = Math.max(0, c - 1);
          const x1 = Math.min(w - 1, c + 1);
          const y0 = Math.max(0, r - 1);
          const y1 = Math.min(rows - 1, r + 1);
          const gx = edgeSource[r * w + x1] - edgeSource[r * w + x0];
          const gy = edgeSource[y1 * w + c] - edgeSource[y0 * w + c];
          if (Math.hypot(gx, gy) > 14) {
            ch = directionalGlyph(gx, gy);
          }
        }
        if (ch === " ") {
          const normalized = clamp((gray[idx] - cutoff) / denom, 0, 1);
          ch = ramp[Math.round(normalized * (ramp.length - 1))] ?? " ";
        }
      }
      line += ch;
      if (ch !== " " && ch !== "\u2800") glyphCount++;
    }
    lines[r] = line;
  }
  return { type: "result", id, cols, rows, text: lines.join("\n"), glyphs: glyphCount };
}

/**
 * Blocks engine: 1x2 vertical sub-pixels.
 * Manual dithering maps luminance to half blocks and shade characters (see blocksManualChar).
 * Every other dither method quantizes the 2x sub-pixels to bits and maps them to ▀ ▄ █ or space.
 */
function renderBlocks(
  gray: Gray,
  w: number,
  cols: number,
  rows: number,
  glyph: GlyphSettings,
  opaque: Uint8Array,
  id: number,
): ProcessResult {
  const lines: string[] = new Array(rows);
  if (glyph.dither === "manual") {
    const cutoff = clamp(glyph.asciiCutoff, 0, 240);
    let glyphCount = 0;
    for (let r = 0; r < rows; r++) {
      let line = "";
      for (let c = 0; c < cols; c++) {
        const topIdx = r * 2 * w + c;
        const bottomIdx = (r * 2 + 1) * w + c;
        const topOpaque = Boolean(opaque[topIdx]);
        const bottomOpaque = Boolean(opaque[bottomIdx]);
        const ch = blocksManualChar(
          topOpaque ? gray[topIdx] : 0,
          bottomOpaque ? gray[bottomIdx] : 0,
          cutoff,
          topOpaque,
          bottomOpaque,
        );
        line += ch;
        if (ch !== " ") glyphCount++;
      }
      lines[r] = line;
    }
    return { type: "result", id, cols, rows, text: lines.join("\n"), glyphs: glyphCount };
  }
  const bits = quantize(gray, w, rows * 2, glyph.dither, glyph.threshold, opaque);
  const out = blocksGridFromBits(bits, cols, rows, opaque);
  let glyphCount = 0;
  for (const line of out) {
    for (const ch of line) if (ch !== " ") glyphCount++;
  }
  return { type: "result", id, cols, rows, text: out.join("\n"), glyphs: glyphCount };
}

/**
 * Box Line engine: Sobel gradients on the cell grid. A cell becomes a line junction when its
 * gradient magnitude passes the adaptive cut derived from the threshold slider. Junction
 * characters come from 4-neighbour connectivity (see connectBoxLines).
 */
function renderBoxLine(
  gray: Gray,
  cols: number,
  rows: number,
  glyph: GlyphSettings,
  opaque: Uint8Array,
  id: number,
): ProcessResult {
  const { mag, gx, gy } = sobelGradients(gray, cols, rows);
  const cut = Math.max(4, (255 - clamp(glyph.threshold, 0, 255)) * 0.4);
  const lines = connectBoxLines(mag, gx, gy, cols, rows, cut, opaque);
  let glyphCount = 0;
  for (const line of lines) {
    for (const ch of line) if (ch !== " ") glyphCount++;
  }
  return { type: "result", id, cols, rows, text: lines.join("\n"), glyphs: glyphCount };
}

interface PreparedBase {
  gray: Gray;
  edgeMap: Gray | null;
  opaque: Uint8Array;
  w: number;
  h: number;
  cols: number;
  rows: number;
  mode: GlyphMode;
}

const baseCache = new Map<string, PreparedBase>();
const MAX_CACHED_BASES = 3;
let pendingProcess: ProcessRequest | null = null;
let processScheduled = false;

function post(response: WorkerResponse) {
  self.postMessage(response);
}

/** Expensive stage: orientation, border cleanup, Lanczos resize, tone, spatial, edge, morphology. */
function prepareBase(req: PrepareRequest): PreparedBase {
  const { width: srcW, height: srcH, settings } = req;
  const { source, filters, glyph } = settings;
  let rgba = new Uint8ClampedArray(req.rgba);
  let size: Size = { w: srcW, h: srcH };

  if (source.rotation !== 0 || source.flipH || source.flipV) {
    const rotated = transformOrientation(rgba, size, source.rotation, source.flipH, source.flipV);
    rgba = rotated.data;
    size = { w: rotated.w, h: rotated.h };
  }

  const srcLen = size.w * size.h;
  const borderMask = borderFloodFill(rgba, size.w, size.h, source.borderTolerance);
  const srcChannels = splitRgba(rgba, srcLen);

  let r: Gray = srcChannels.r;
  let g: Gray = srcChannels.g;
  let b: Gray = srcChannels.b;
  let a: Gray = srcChannels.a;
  let w = size.w;
  let h = size.h;

  if (source.borderTolerance > 0) {
    for (let i = 0; i < srcLen; i++) {
      if (borderMask[i]) {
        r[i] = 0;
        g[i] = 0;
        b[i] = 0;
        a[i] = 0;
      }
    }
  }

  const charW = clamp(Math.round(glyph.charWidth), 30, 260);
  const cols = charW;
  const rows = Math.max(1, Math.round((cols * (h / w) * cellAspect(glyph.mode)) / glyph.aspectFineTune));
  const sub = subPixelGrid(glyph.mode);
  const dw = cols * sub.x;
  const dh = rows * sub.y;

  // Downscale high-resolution source to the target grid using Lanczos3 when shrinking.
  const downscaled = resampleLanczos(r, g, b, a, w, h, dw, dh);
  r = downscaled.r;
  g = downscaled.g;
  b = downscaled.b;
  a = downscaled.a;
  w = dw;
  h = dh;

  let gray: Gray = new Float32Array(w * h);
  const weightSum = filters.mixR + filters.mixG + filters.mixB || 1;
  const wr = filters.mixR / weightSum;
  const wg = filters.mixG / weightSum;
  const wb = filters.mixB / weightSum;
  for (let i = 0; i < gray.length; i++) {
    const alpha = a[i] / 255;
    gray[i] = (r[i] * wr + g[i] * wg + b[i] * wb) * alpha;
  }

  for (let i = 0; i < gray.length; i++) {
    let v = gray[i];
    if (filters.brightness !== 0) v += filters.brightness * 2.55;
    if (filters.contrast !== 0) {
      const factor = (259 * (filters.contrast * 2.55 + 255)) / (255 * (259 - filters.contrast * 2.55));
      v = factor * (v - 128) + 128;
    }
    if (filters.gamma !== 1) v = 255 * Math.pow(clamp(v / 255, 0, 1), 1 / filters.gamma);
    gray[i] = clamp255(v);
  }
  if (filters.clahe) gray = clahe(gray, w, h);
  if (filters.posterize > 0) {
    const step = 255 / (filters.posterize - 1);
    for (let i = 0; i < gray.length; i++) gray[i] = Math.round(gray[i] / step) * step;
  }

  if (filters.gaussian > 0) gray = gaussianBlur(gray, w, h, filters.gaussian);
  if (filters.median > 0) gray = medianFilter(gray, w, h, filters.median);
  if (filters.smoothMode === "bilateral") {
    gray = bilateralFilter(gray, w, h, Math.max(4, filters.smoothStrength * 3));
  } else if (filters.smoothMode === "kuwahara") {
    gray = kuwaharaFilter(gray, w, h, clamp(Math.round(filters.smoothStrength / 2), 1, 3));
  }
  if (filters.sharpen > 0) gray = unsharpMask(gray, w, h, filters.sharpen);

  let edgeMap: Gray | null = null;
  if (filters.edgeMode === "sobel") edgeMap = sobelMagnitude(gray, w, h);
  else if (filters.edgeMode === "canny") edgeMap = cannyEdges(gray, w, h, filters.cannyLow, filters.cannyHigh);
  else if (filters.edgeMode === "dog") edgeMap = differenceOfGaussians(gray, w, h);
  if (edgeMap) {
    if (filters.overlayEdges) {
      for (let i = 0; i < gray.length; i++) gray[i] = clamp255(gray[i] * 0.55 + edgeMap[i] * 0.9);
    } else {
      gray = edgeMap;
    }
  }

  if (filters.dilate > 0) gray = morph(gray, w, h, filters.dilate, "dilate");
  if (filters.erode > 0) gray = morph(gray, w, h, filters.erode, "erode");
  if (filters.open > 0) {
    gray = morph(gray, w, h, filters.open, "erode");
    gray = morph(gray, w, h, filters.open, "dilate");
  }
  if (filters.close > 0) {
    gray = morph(gray, w, h, filters.close, "dilate");
    gray = morph(gray, w, h, filters.close, "erode");
  }

  const opaque = new Uint8Array(w * h);
  for (let i = 0; i < opaque.length; i++) {
    opaque[i] = source.transparentAsEmpty ? (a[i] >= 96 ? 1 : 0) : 1;
  }

  return { gray, edgeMap, opaque, w, h, cols, rows, mode: glyph.mode };
}

/** Cheap stage: quantization and glyph rendering from the cached base. */
function processFromBase(base: PreparedBase, req: ProcessRequest): ProcessResult {
  const { glyph } = req.settings;
  let gray = base.gray;
  if (glyph.invert) {
    const inverted = new Float32Array(gray.length);
    for (let i = 0; i < gray.length; i++) inverted[i] = 255 - gray[i];
    gray = inverted;
  }
  if (base.mode === "braille") {
    const bits = quantize(gray, base.w, base.h, glyph.dither, glyph.threshold, base.opaque);
    return renderBraille(bits, base.w, base.cols, base.rows, req.id);
  }
  if (base.mode === "blocks") {
    return renderBlocks(gray, base.w, base.cols, base.rows, glyph, base.opaque, req.id);
  }
  if (base.mode === "boxline") {
    return renderBoxLine(gray, base.cols, base.rows, glyph, base.opaque, req.id);
  }
  return renderAscii(gray, base.edgeMap, base.w, base.cols, base.rows, glyph, base.opaque, req.id);
}

function runPendingProcess() {
  processScheduled = false;
  const req = pendingProcess;
  pendingProcess = null;
  if (!req) return;
  try {
    const base = baseCache.get(req.cacheKey);
    if (!base) {
      post({ type: "cache-miss", id: req.id, cacheKey: req.cacheKey });
      return;
    }
    post(processFromBase(base, req));
  } catch (error) {
    post({ type: "error", id: req.id, error: error instanceof Error ? error.message : String(error) });
  }
}

self.onmessage = (event: MessageEvent<WorkerRequest>) => {
  const req = event.data;
  if (req.type === "prepare") {
    try {
      const base = prepareBase(req);
      baseCache.delete(req.cacheKey);
      baseCache.set(req.cacheKey, base);
      while (baseCache.size > MAX_CACHED_BASES) {
        const oldest = baseCache.keys().next().value;
        if (oldest === undefined) break;
        baseCache.delete(oldest);
      }
      post({ type: "prepared", id: req.id, cacheKey: req.cacheKey });
    } catch (error) {
      post({ type: "error", id: req.id, error: error instanceof Error ? error.message : String(error) });
    }
    return;
  }
  pendingProcess = req;
  if (!processScheduled) {
    processScheduled = true;
    setTimeout(runPendingProcess, 0);
  }
};
