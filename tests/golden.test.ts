import { describe, expect, test } from "bun:test";
import { applyVisionOp, type RawImage } from "../modules/shared-core/lib/vision-ops";
import { comparisonSteps, computeMetrics, runComparison } from "../modules/shared-core/lib/comparison";
import { buildLineage, createProvenanceRecord, lineageRecipe, provenanceExport } from "../modules/shared-core/lib/provenance";
import { buildReviewItems, reviewCorrectedText, reviewRagDocuments } from "../modules/shared-core/lib/ocr-review";
import { applyBoxCorrection, exportAnnotationsJson, sanitizeAnnotationProject, trackBoxesAcrossFrames } from "../modules/shared-core/lib/frame-annotations";
import { catalogStats, parseCatalog, parseInstallJob } from "../modules/shared-core/lib/tool-catalog";
import { appendFrame, duplicateFrame, emptyTimeline, exportAnsiSequence, frameIndexAtTime, setFrameDuration, timelineDuration } from "../modules/seg-01-pixelglyph/lib/timeline";
import { createDocument, setCells } from "../modules/seg-01-pixelglyph/lib/document";
import { encodeGif } from "../modules/shared-core/lib/gif-encoder";

/** Synthetic 12x8 test image: dark left half, bright right half, one mid-gray block. */
function fixture(): RawImage {
  const width = 12;
  const height = 8;
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      let v = x < 6 ? 24 : 216;
      if (x >= 4 && x < 8 && y >= 2 && y < 6) v = 128;
      data[i] = v;
      data[i + 1] = v;
      data[i + 2] = v;
      data[i + 3] = 255;
    }
  }
  return { width, height, data };
}

function luma(img: RawImage, x: number, y: number): number {
  const i = (y * img.width + x) * 4;
  return 0.2126 * img.data[i] + 0.7152 * img.data[i + 1] + 0.0722 * img.data[i + 2];
}

describe("Golden project: each segment main path with controlled fixtures", () => {
  test("seg-01 PixelGlyph timeline: add, duplicate, duration, GIF timing and ANSI sequence", () => {
    let doc = createDocument(["....", "...."], 4, 2);
    doc = setCells(doc, [0], "#", { fg: "#ff0000" });
    const doc2 = setCells(doc, [1], "@", { fg: "#00ff00" });
    let timeline = appendFrame(emptyTimeline(), doc, 120);
    timeline = appendFrame(timeline, doc2, 240);
    timeline = duplicateFrame(timeline, timeline.frames[0].id);
    timeline = setFrameDuration(timeline, timeline.frames[2].id, 60);
    expect(timeline.frames.map((f) => f.durationMs)).toEqual([120, 120, 60]);
    expect(timelineDuration(timeline)).toBe(300);
    expect(frameIndexAtTime(timeline, 130, false)).toBe(1);
    expect(frameIndexAtTime(timeline, 260, false)).toBe(2);
    const ansi = exportAnsiSequence(timeline, { mode: "symbols", foreground: "#fafafa", background: "#09090b" });
    expect(ansi).toContain("# frame_count: 3");
    expect(ansi).toContain("# total_duration_ms: 300");
    expect(ansi).toContain("start_ms=240 | duration_ms=60");
    const gif = encodeGif(
      timeline.frames.map(() => ({ width: 2, height: 2, data: new Uint8ClampedArray(2 * 2 * 4).fill(180) })),
      { delaysMs: timeline.frames.map((f) => f.durationMs), loop: timeline.loop },
    );
    const delays: number[] = [];
    for (let i = 0; i + 5 < gif.length; i++) if (gif[i] === 0x21 && gif[i + 1] === 0xf9) delays.push(gif[i + 4] | (gif[i + 5] << 8));
    expect(delays).toEqual([12, 12, 6]);
  });

  test("seg-02 Tone & Frequency: gamma darkens, brightness lifts, PSNR finite, comparison recipe captured", () => {
    const source = fixture();
    const dark = applyVisionOp(source, "gamma", { gamma: 1.8 });
    const bright = applyVisionOp(source, "brightness-contrast", { brightness: 40, contrast: 1.2 });
    expect(dark.applied).toBe(true);
    expect(bright.applied).toBe(true);
    const darkLuma = luma(dark.image, 0, 0);
    const origLuma = luma(source, 0, 0);
    expect(darkLuma).toBeLessThan(origLuma);
    expect(luma(bright.image, 0, 0)).toBeGreaterThan(origLuma);
    const metrics = computeMetrics(source, dark.image);
    expect(metrics.psnr).not.toBeNull();
    expect(metrics.changedRatio).toBeGreaterThan(0.9);
    const candidates = [
      { id: "g", label: "Gamma 1.8", op: "gamma", params: { gamma: 1.8 } },
      { id: "b", label: "Brighten", op: "brightness-contrast", params: { brightness: 40, contrast: 1.2 } },
    ];
    const result = runComparison(source, candidates);
    expect(result.runs.every((r) => r.ok && r.image && r.elapsedMs >= 0)).toBe(true);
    expect(comparisonSteps(candidates, "g")).toEqual([{ segment: "seg-02-tone-frequency", op: "gamma", params: { gamma: 1.8 } }]);
  });

  test("seg-03 Features & Seg: edge detector finds the step boundary, canny is binary, recipe step is seg-03", () => {
    const source = fixture();
    const sobel = applyVisionOp(source, "sobel", {});
    expect(sobel.applied).toBe(true);
    // No vertical edge inside the flat left region, a strong edge at x=6 boundary.
    expect(luma(sobel.image, 1, 1)).toBeLessThan(10);
    expect(luma(sobel.image, 6, 1)).toBeGreaterThan(60);
    const canny = applyVisionOp(source, "canny", { low: 20, high: 60 });
    expect(canny.applied).toBe(true);
    const values = new Set<number>();
    for (let p = 0; p < canny.image.data.length; p += 4) values.add(canny.image.data[p]);
    expect(values.has(0)).toBe(true);
    expect(values.has(255)).toBe(true);
    const recipe = comparisonSteps([{ id: "canny", label: "Canny", op: "canny", params: { low: 20, high: 60 } }], "canny", "seg-03-features-seg");
    expect(recipe[0].segment).toBe("seg-03-features-seg");
  });

  test("seg-04 DocScan & OCR: low-confidence lines queued, corrected then exported for RAG", () => {
    const items = buildReviewItems({
      lines: [
        { text: "ACME Invoice", confidence: 95, bbox: { x0: 10, y0: 10, x1: 200, y1: 40 } },
        { text: "T0ta1: 1O0.00", confidence: 38, bbox: { x0: 10, y0: 80, x1: 180, y1: 110 } },
      ],
      sourceAssetId: "asset-scan",
      sourceName: "invoice.png",
      page: null,
      width: 300,
      height: 400,
      threshold: 80,
    });
    expect(items).toHaveLength(1);
    expect(items[0].originalText).toBe("T0ta1: 1O0.00");
    const corrected = { ...items[0], text: "Total: 100.00", status: "approved" as const };
    expect(reviewCorrectedText([corrected])).toBe("Total: 100.00");
    const docs = reviewRagDocuments([corrected]);
    expect(docs[0].markdown).toContain("Total: 100.00 [corrected]");
    expect(docs[0].title).toBe("OCR review: invoice.png");
  });

  test("seg-05 Motion & 3D: tracking keeps identity over a moving square and correction exports", () => {
    const w = 32;
    const h = 24;
    const frames: Uint8Array[] = [];
    for (let f = 0; f < 4; f++) {
      const gray = new Uint8Array(w * h).fill(8);
      const cx = 3 + f * 5;
      for (let y = 5; y < 11; y++) for (let x = cx; x < cx + 6; x++) gray[y * w + x] = 250;
      frames.push(gray);
    }
    const tracked = trackBoxesAcrossFrames(frames, w, h, { threshold: 60, minArea: 8 });
    expect(tracked.map((f) => f.boxes.map((b) => b.trackId))).toEqual([["obj-1"], ["obj-1"], ["obj-1"], ["obj-1"]]);
    const project = {
      id: "golden",
      sourceName: "clip.mp4",
      fps: 4,
      width: w,
      height: h,
      frames: tracked,
      corrections: [],
      updatedAt: 0,
    };
    const corrected = applyBoxCorrection(project, 1, "obj-1", { x: tracked[1].boxes[0].x + 0.1, label: "target" }, { propagate: true });
    const parsed = sanitizeAnnotationProject(JSON.parse(exportAnnotationsJson(corrected)));
    expect(parsed?.corrections).toHaveLength(1);
    expect(parsed?.corrections[0]).toMatchObject({ frameIndex: 1, trackId: "obj-1", label: "target", propagated: true });
    expect(parsed?.frames[3].boxes[0].label).toBe("target");
    expect(parsed?.frames[3].boxes[0].x).toBeCloseTo(tracked[3].boxes[0].x + 0.1, 4);
  });

  test("seg-06 Tool Hub: catalog payload, install job failure reporting and stats", () => {
    const catalog = parseCatalog({
      ok: true,
      tools: [
        { id: "numpy", name: "NumPy", kind: "library", installed: true, status: "installed", version: "2.3.5", sizeBytes: 4096, install: { method: "pip", command: "pip install numpy", auto: true } },
        { id: "torch", name: "PyTorch", kind: "library", installed: false, status: "not_installed", version: null, sizeBytes: null, install: { method: "pip", command: "pip install torch", auto: true, requiresNetwork: true, large: true } },
        { id: "raft", name: "RAFT", kind: "model", installed: false, status: "manual", install: { method: "manual", command: "manual download", auto: false } },
      ],
    });
    expect(catalog?.total).toBe(3);
    expect(catalogStats(catalog?.tools ?? [])).toEqual({ installed: 1, notInstalled: 1, manual: 1, total: 3 });
    const failed = parseInstallJob({ job: { id: "j1", toolId: "torch", status: "failed", error: "pip exited with code 1: No matching distribution", exitCode: 1, progress: 1, log: ["Collecting torch", "ERROR: No matching distribution"] } });
    expect(failed?.status).toBe("failed");
    expect(failed?.error).toContain("No matching distribution");
    expect(failed?.log).toContain("ERROR: No matching distribution");
  });

  test("seg-07 PDF Suite: corrected OCR page documents keep page link and provenance recipe replays", () => {
    const docs = reviewRagDocuments(
      [
        { id: "p1", sourceAssetId: "pdf-1", sourceName: "contract.pdf", page: 1, crop: { x: 0.1, y: 0.2, w: 0.4, h: 0.05 }, text: "Party A", originalText: "Party A", confidence: 70, status: "approved", createdAt: 1 },
        { id: "p2", sourceAssetId: "pdf-1", sourceName: "contract.pdf", page: 2, crop: null, text: "Party B", originalText: "Party B", confidence: 70, status: "approved", createdAt: 2 },
      ],
      "contract.pdf",
    );
    expect(docs.map((d) => d.page)).toEqual([1, 2]);
    expect(docs[1].markdown).toContain("Source: contract.pdf page 2");

    const records = [
      createProvenanceRecord({ assetId: "a0", assetName: "source.png", segment: "external", op: "import", createdAt: 1 }),
      createProvenanceRecord({ assetId: "a1", assetName: "gamma.png", segment: "seg-02-tone-frequency", op: "gamma", label: "Gamma 1.4", params: { gamma: 1.4 }, inputs: ["a0"], inputNames: ["source.png"], modelVersion: "client-vision-worker", createdAt: 2 }),
      createProvenanceRecord({ assetId: "a2", assetName: "edges.png", segment: "seg-03-features-seg", op: "sobel", label: "Sobel edges", inputs: ["a1"], inputNames: ["gamma.png"], createdAt: 3 }),
    ];
    expect(buildLineage(records, "a2").map((r) => r.assetId)).toEqual(["a0", "a1", "a2"]);
    const recipe = lineageRecipe(records, "a2");
    expect(recipe?.steps).toEqual([
      { segment: "seg-02-tone-frequency", op: "gamma", params: { gamma: 1.4 } },
      { segment: "seg-03-features-seg", op: "sobel", params: {} },
    ]);
    const exported = provenanceExport(records, "a2", false);
    expect(exported.records).toHaveLength(3);
    expect(exported.records[2].inputs).toEqual(["a1"]);
  });
});
