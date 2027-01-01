import { describe, expect, test } from "bun:test";
import {
  buildLineage,
  createProvenanceRecord,
  lineageInputAssets,
  lineageRecipe,
  provenanceExport,
  sanitizeParams,
  sanitizeProvenanceList,
  segmentLabel,
  TOOL_VERSION,
  type ProvenanceRecord,
} from "../modules/shared-core/lib/provenance";

function record(partial: Partial<ProvenanceRecord> & { id: string; assetId: string }): ProvenanceRecord {
  return {
    assetName: `${partial.assetId}.png`,
    segment: "seg-02-tone-frequency",
    op: "gamma",
    label: "Gamma",
    params: {},
    inputs: [],
    inputNames: [],
    toolVersion: TOOL_VERSION,
    createdAt: 1000,
    ...partial,
  };
}

describe("Provenance param sanitization", () => {
  test("sensitive keys are removed and absolute paths are redacted", () => {
    const cleaned = sanitizeParams({
      gamma: 1.4,
      path: "C:\\Users\\Carel\\secret.png",
      file_name: "secret.png",
      userEmail: "carel@example.com",
      token: "abc",
      nested: { keep: true, folder: "C:\\Users\\Carel", label: "C:\\Users\\Carel\\x.png" },
      posix: "/Users/carel/Desktop/a.png",
      relative: "samples/ok.png",
      list: ["/home/carel/x", "safe", 3],
      benign: "hello",
    });
    expect(cleaned.gamma).toBe(1.4);
    expect(cleaned.benign).toBe("hello");
    expect("path" in cleaned).toBe(false);
    expect("file_name" in cleaned).toBe(false);
    expect("userEmail" in cleaned).toBe(false);
    expect("token" in cleaned).toBe(false);
    expect(cleaned.nested).toEqual({ keep: true, label: "[redacted-path]" });
    expect(cleaned.posix).toBe("[redacted-path]");
    expect(cleaned.relative).toBe("samples/ok.png");
    expect(cleaned.list).toEqual(["[redacted-path]", "safe", 3]);
  });

  test("long strings are truncated and empty objects stay empty", () => {
    const long = "x".repeat(400);
    const cleaned = sanitizeParams({ note: long });
    expect((cleaned.note as string).length).toBe(243);
    expect((cleaned.note as string).endsWith("...")).toBe(true);
    expect(sanitizeParams({})).toEqual({});
  });
});

describe("Provenance records and lineage", () => {
  test("createProvenanceRecord applies defaults and sanitizes params", () => {
    const created = createProvenanceRecord({
      assetId: "asset-1",
      assetName: "out.png",
      segment: "seg-03-features-seg",
      op: "sobel",
      params: { path: "C:\\x\\y.png", low: 10 },
      inputs: ["asset-0"],
      createdAt: 123,
    });
    expect(created.op).toBe("sobel");
    expect(created.label).toBe("sobel");
    expect(created.toolVersion).toBe(TOOL_VERSION);
    expect(created.params).toEqual({ low: 10 });
    expect(created.inputs).toEqual(["asset-0"]);
    expect(created.createdAt).toBe(123);
    expect(created.id.startsWith("prov-")).toBe(true);
  });

  test("buildLineage walks input assets oldest first and tolerates cycles", () => {
    const records = [
      record({ id: "r1", assetId: "a", op: "import", createdAt: 1 }),
      record({ id: "r2", assetId: "b", op: "gamma", inputs: ["a"], createdAt: 2 }),
      record({ id: "r3", assetId: "c", op: "unsharp", inputs: ["b"], createdAt: 3 }),
      record({ id: "r4", assetId: "d", op: "sobel", inputs: ["c"], createdAt: 4 }),
    ];
    expect(buildLineage(records, "d").map((r) => r.id)).toEqual(["r1", "r2", "r3", "r4"]);
    expect(buildLineage(records, "b").map((r) => r.id)).toEqual(["r1", "r2"]);
    expect(buildLineage(records, "missing")).toEqual([]);
    expect(lineageInputAssets(records, "d")).toEqual(["a", "b", "c"]);
    const cyclic = [
      record({ id: "c1", assetId: "a", inputs: ["b"], createdAt: 1 }),
      record({ id: "c2", assetId: "b", inputs: ["a"], createdAt: 2 }),
    ];
    expect(buildLineage(cyclic, "a").map((r) => r.id)).toEqual(["c2", "c1"]);
  });

  test("lineageRecipe keeps replayable image operations and skips import/export/edit metadata", () => {
    const records = [
      record({ id: "r1", assetId: "a", segment: "external", op: "import", createdAt: 1 }),
      record({ id: "r2", assetId: "b", op: "gamma", label: "Gamma 1.4", params: { gamma: 1.4 }, inputs: ["a"], createdAt: 2 }),
      record({ id: "r3", assetId: "c", op: "observe", inputs: ["b"], createdAt: 3 }),
      record({ id: "r4", assetId: "d", segment: "seg-03-features-seg", op: "canny", label: "Canny", params: { low: 20, high: 60 }, inputs: ["c"], createdAt: 4 }),
    ];
    const recipe = lineageRecipe(records, "d");
    expect(recipe).not.toBeNull();
    expect(recipe?.steps).toEqual([
      { segment: "seg-02-tone-frequency", op: "gamma", params: { gamma: 1.4 } },
      { segment: "seg-03-features-seg", op: "canny", params: { low: 20, high: 60 } },
    ]);
    expect(recipe?.name).toBe("Provenance replay: Canny");
    expect(lineageRecipe([record({ id: "only-import", assetId: "x", op: "import" })], "x")).toBeNull();
    expect(lineageRecipe([], "x")).toBeNull();
  });

  test("provenanceExport only includes sensitive metadata when the user opts in", () => {
    const raw = [
      record({
        id: "r1",
        assetId: "a",
        params: { sourcePath: "C:\\Users\\Carel\\photo.png", gamma: 1.2, caption: "C:\\Users\\Carel\\photo.png" },
      }),
    ];
    const safe = provenanceExport(raw, "a", false);
    expect(safe.format).toBe("omnivision-provenance");
    expect(safe.includesSensitiveMetadata).toBe(false);
    expect(safe.records[0].params).toEqual({ gamma: 1.2, caption: "[redacted-path]" });
    const full = provenanceExport(raw, "a", true);
    expect(full.includesSensitiveMetadata).toBe(true);
    expect(full.records[0].params.sourcePath).toBe("C:\\Users\\Carel\\photo.png");
    expect(raw[0].params.caption).toBe("C:\\Users\\Carel\\photo.png");
  });

  test("sanitizeProvenanceList repairs untrusted payloads", () => {
    const list = sanitizeProvenanceList([
      null,
      { assetId: "a", op: "gamma", id: "dup", segment: "bogus", params: { path: "x", k: 1 } },
      { assetId: "b", op: "sobel", id: "dup" },
      { assetId: 42, op: "bad" },
      { assetId: "c" },
      "string",
    ]);
    expect(list).toHaveLength(2);
    expect(list[0].id).toBe("dup");
    expect(list[1].id).not.toBe("dup");
    expect(list[0].segment).toBe("external");
    expect(list[0].params).toEqual({ k: 1 });
    expect(list[1].segment).toBe("external");
    expect(list[1].assetName).toBe("b");
    expect(sanitizeProvenanceList("not-an-array")).toEqual([]);
    const capped = sanitizeProvenanceList(
      Array.from({ length: 520 }, (_, i) => ({ assetId: `a${i}`, op: "gamma" })),
    );
    expect(capped).toHaveLength(501);
  });

  test("segment labels cover every segment and the external fallback", () => {
    expect(segmentLabel("seg-01-pixelglyph")).toBe("PixelGlyph");
    expect(segmentLabel("seg-02-tone-frequency")).toBe("Tone & Frequency");
    expect(segmentLabel("seg-03-features-seg")).toBe("Features & Seg");
    expect(segmentLabel("seg-04-docscan-ocr")).toBe("DocScan & OCR");
    expect(segmentLabel("seg-05-motion-3d-domain")).toBe("Motion & 3D");
    expect(segmentLabel("seg-06-tool-hub")).toBe("Tool Hub");
    expect(segmentLabel("seg-07-pdf-suite")).toBe("PDF Suite");
    expect(segmentLabel("external")).toBe("External");
  });
});
