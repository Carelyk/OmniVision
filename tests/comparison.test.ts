import { describe, expect, test } from "bun:test";
import {
  comparisonSteps,
  computeMetrics,
  formatMetric,
  MAX_COMPARISON_CANDIDATES,
  meanLuma,
  runComparison,
  sanitizeComparisonLabState,
  type ComparisonCandidate,
} from "../modules/shared-core/lib/comparison";
import { applyVisionOp, type RawImage } from "../modules/shared-core/lib/vision-ops";

function gradient(width = 16, height = 12): RawImage {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const v = Math.round((x / (width - 1)) * 180 + (y / (height - 1)) * 60 + 10);
      data[i] = v;
      data[i + 1] = Math.round(v * 0.8);
      data[i + 2] = 255 - v;
      data[i + 3] = 255;
    }
  }
  return { width, height, data };
}

const candidates: ComparisonCandidate[] = [
  { id: "gamma-low", label: "Gamma 0.55", op: "gamma", params: { gamma: 0.55 } },
  { id: "gamma-high", label: "Gamma 1.8", op: "gamma", params: { gamma: 1.8 } },
  { id: "sobel", label: "Sobel", op: "sobel", params: {} },
];

describe("Comparison Lab metrics", () => {
  test("identical images score zero change, infinite PSNR and perfect SSIM", () => {
    const img = gradient();
    const metrics = computeMetrics(img, img);
    expect(metrics.width).toBe(16);
    expect(metrics.height).toBe(12);
    expect(metrics.changedRatio).toBe(0);
    expect(metrics.psnr).toBeNull();
    expect(metrics.ssim).toBeCloseTo(1, 6);
    expect(metrics.meanLuma).toBeCloseTo(meanLuma(img), 6);
    expect(formatMetric(metrics.psnr)).toBe("inf");
  });

  test("changed images report changed ratio, finite PSNR below 100 dB and lower SSIM", () => {
    const source = gradient();
    const gammified = applyVisionOp(source, "gamma", { gamma: 0.5 }).image;
    const metrics = computeMetrics(source, gammified);
    expect(metrics.changedRatio).toBeGreaterThan(0.9);
    expect(metrics.changedRatio).toBeLessThanOrEqual(1);
    expect(metrics.psnr).not.toBeNull();
    expect(metrics.psnr as number).toBeGreaterThan(0);
    expect(metrics.psnr as number).toBeLessThan(60);
    expect(metrics.ssim).toBeLessThan(1);
    expect(metrics.lumaStd).toBeGreaterThan(0);
    expect(Number.isFinite(metrics.meanLuma)).toBe(true);
  });

  test("dimension mismatch skips pixel metrics instead of faking numbers", () => {
    const source = gradient();
    const other = gradient(8, 8);
    const metrics = computeMetrics(source, other);
    expect(metrics.changedRatio).toBe(1);
    expect(metrics.psnr).toBeNull();
    expect(metrics.ssim).toBe(0);
    expect(formatMetric(1.2345)).toBe("1.23");
  });

  test("edge density rises for the edge detector output on a hard step edge", () => {
    const data = new Uint8ClampedArray(16 * 12 * 4);
    for (let y = 0; y < 12; y++) {
      for (let x = 0; x < 16; x++) {
        const i = (y * 16 + x) * 4;
        const v = x < 8 ? 20 : 235;
        data[i] = v;
        data[i + 1] = v;
        data[i + 2] = v;
        data[i + 3] = 255;
      }
    }
    const source: RawImage = { width: 16, height: 12, data };
    const edges = applyVisionOp(source, "sobel", {}).image;
    const base = computeMetrics(source, source);
    const detected = computeMetrics(source, edges);
    expect(detected.edgeDensity).toBeGreaterThan(base.edgeDensity);
  });
});

describe("Comparison Lab runs", () => {
  test("runComparison runs every candidate against the same source and keeps outputs", () => {
    const source = gradient();
    const result = runComparison(source, candidates);
    expect(result.source).toEqual({ width: 16, height: 12, meanLuma: meanLuma(source) });
    expect(result.runs).toHaveLength(3);
    expect(result.runs.map((run) => run.candidate.id)).toEqual(["gamma-low", "gamma-high", "sobel"]);
    for (const run of result.runs) {
      expect(run.ok).toBe(true);
      expect(run.applied).toBe(true);
      expect(run.image).not.toBeNull();
      expect(run.elapsedMs).toBeGreaterThanOrEqual(0);
      expect(run.metrics.width).toBe(16);
    }
    const low = result.runs[0].metrics.meanLuma;
    const high = result.runs[1].metrics.meanLuma;
    expect(low).not.toBeCloseTo(high, 1);
  });

  test("an unknown op is reported as not applied instead of silently passing", () => {
    const source = gradient();
    const result = runComparison(source, [{ id: "bogus", label: "Bogus", op: "does-not-exist", params: {} }]);
    expect(result.runs).toHaveLength(1);
    expect(result.runs[0].ok).toBe(false);
    expect(result.runs[0].applied).toBe(false);
  });

  test("candidate list is capped at the documented maximum", () => {
    const source = gradient(8, 8);
    const many = Array.from({ length: MAX_COMPARISON_CANDIDATES + 4 }, (_, i) => ({
      id: `c${i}`,
      label: `Gamma ${i}`,
      op: "gamma",
      params: { gamma: 1 + i * 0.05 },
    }));
    expect(runComparison(source, many).runs).toHaveLength(MAX_COMPARISON_CANDIDATES);
  });
});

describe("Comparison to Recipe steps", () => {
  test("selected candidate becomes one step for the requested segment", () => {
    const tone = comparisonSteps(candidates, "gamma-high");
    expect(tone).toEqual([{ segment: "seg-02-tone-frequency", op: "gamma", params: { gamma: 1.8 } }]);
    const features = comparisonSteps(candidates, "sobel", "seg-03-features-seg");
    expect(features).toEqual([{ segment: "seg-03-features-seg", op: "sobel", params: {} }]);
    expect(comparisonSteps(candidates, null, "seg-02-tone-frequency")).toHaveLength(3);
    expect(comparisonSteps(candidates, "missing")).toEqual([]);
  });

  test("step params are copies, not shared references", () => {
    const steps = comparisonSteps(candidates, "gamma-high");
    steps[0].params.gamma = 99;
    expect(candidates[1].params.gamma).toBe(1.8);
  });
});

describe("Comparison Lab state sanitization", () => {
  test("valid candidates survive, bad payloads are dropped", () => {
    const state = sanitizeComparisonLabState({
      sourceAssetId: "asset-1",
      sourceName: "photo.png",
      candidates: [
        { id: "a", label: "A", op: "gamma", params: { gamma: 1.2 } },
        { id: "b", label: "B", op: "sobel" },
        { id: "c", label: "C" },
        "junk",
      ],
      selectedId: "a",
      ranAt: 123,
      runCount: 2,
    });
    expect(state).not.toBeNull();
    expect(state?.candidates).toHaveLength(2);
    expect(state?.candidates[1].params).toEqual({});
    expect(state?.sourceAssetId).toBe("asset-1");
    expect(state?.selectedId).toBe("a");
    expect(state?.runCount).toBe(2);
    expect(sanitizeComparisonLabState(null)).toBeNull();
    expect(sanitizeComparisonLabState({ candidates: [] })?.candidates).toEqual([]);
  });
});
