import { describe, expect, test } from "bun:test";
import {
  buildReviewItems,
  groupWordsIntoLines,
  mergeReviewItems,
  newReviewId,
  normalizeCrop,
  pendingReviewCount,
  removeReviewItem,
  reviewCorrectedText,
  reviewExport,
  reviewRagDocuments,
  sanitizeOcrReview,
  setReviewItemStatus,
  updateReviewItemText,
  type OcrLineLike,
  type OcrReviewItem,
  type OcrWordLike,
} from "../modules/shared-core/lib/ocr-review";

const words: OcrWordLike[] = [
  { text: "Hello", confidence: 96, bbox: { x0: 10, y0: 20, x1: 60, y1: 40 } },
  { text: "world", confidence: 92, bbox: { x0: 70, y0: 22, x1: 120, y1: 42 } },
  { text: "rnist", confidence: 48, bbox: { x0: 10, y0: 70, x1: 55, y1: 90 } },
  { text: "ae", confidence: 55, bbox: { x0: 65, y0: 72, x1: 95, y1: 92 } },
  { text: " ", confidence: 10, bbox: { x0: 0, y0: 0, x1: 1, y1: 1 } },
];

const lines: OcrLineLike[] = [
  { text: "Invoice 2026", confidence: 88, bbox: { x0: 20, y0: 10, x1: 220, y1: 40 } },
  { text: "Tota1: 1O0.00", confidence: 42, bbox: { x0: 20, y0: 100, x1: 180, y1: 130 } },
];

function item(partial: Partial<OcrReviewItem> & { id: string }): OcrReviewItem {
  return {
    sourceAssetId: "asset-1",
    sourceName: "scan.png",
    page: null,
    crop: { x: 0.1, y: 0.2, w: 0.3, h: 0.05 },
    text: "Tota1: 1O0.00",
    originalText: "Tota1: 1O0.00",
    confidence: 42,
    status: "pending",
    createdAt: 1000,
    ...partial,
  };
}

describe("OCR line grouping", () => {
  test("words on the same baseline merge in x order and ignore blank tokens", () => {
    const grouped = groupWordsIntoLines(words);
    expect(grouped).toHaveLength(2);
    expect(grouped[0].text).toBe("Hello world");
    expect(grouped[0].confidence).toBeCloseTo(94, 5);
    expect(grouped[0].bbox).toEqual({ x0: 10, y0: 20, x1: 120, y1: 42 });
    expect(grouped[1].text).toBe("rnist ae");
    expect(grouped[1].confidence).toBeCloseTo(51.5, 5);
    expect(grouped[1].bbox).toEqual({ x0: 10, y0: 70, x1: 95, y1: 92 });
  });

  test("empty input and missing boxes degrade safely", () => {
    expect(groupWordsIntoLines([])).toEqual([]);
    expect(groupWordsIntoLines([{ text: "  ", confidence: 10 }])).toEqual([]);
    const noBox = groupWordsIntoLines([{ text: "solo", confidence: 77 }]);
    expect(noBox[0].bbox).toEqual({ x0: 0, y0: 0, x1: 0, y1: 0 });
  });
});

describe("OCR review item building", () => {
  test("only lines below the threshold are queued, with normalized crops", () => {
    const items = buildReviewItems({
      lines,
      sourceAssetId: "asset-1",
      sourceName: "invoice.pdf",
      page: 2,
      width: 400,
      height: 500,
      threshold: 80,
      imageDataUrl: "data:image/jpeg;base64,AAAA",
    });
    expect(items).toHaveLength(1);
    expect(items[0].text).toBe("Tota1: 1O0.00");
    expect(items[0].page).toBe(2);
    expect(items[0].confidence).toBe(42);
    expect(items[0].status).toBe("pending");
    expect(items[0].sourceName).toBe("invoice.pdf");
    expect(items[0].crop).toEqual({ x: 0.05, y: 0.2, w: 0.4, h: 0.06 });
    expect(items[0].imageDataUrl).toBe("data:image/jpeg;base64,AAAA");
    expect(items[0].originalText).toBe("Tota1: 1O0.00");
  });

  test("words fallback works when lines are absent and maxItems caps the output", () => {
    const items = buildReviewItems({
      words,
      sourceAssetId: null,
      sourceName: "photo.png",
      page: null,
      width: 200,
      height: 100,
      threshold: 80,
      maxItems: 1,
    });
    expect(items).toHaveLength(1);
    expect(items[0].text).toBe("rnist ae");
    expect(items[0].crop?.x).toBeCloseTo(0.05, 6);
    expect(items[0].crop?.y).toBeCloseTo(0.7, 6);
    expect(items[0].crop?.w).toBeCloseTo(0.425, 6);
    expect(items[0].crop?.h).toBeCloseTo(0.22, 6);
  });

  test("normalizeCrop clamps out-of-range boxes into 0..1", () => {
    expect(normalizeCrop({ x0: -20, y0: -10, x1: 50, y1: 40 }, 100, 100)).toEqual({ x: 0, y: 0, w: 0.5, h: 0.4 });
    const clamped = normalizeCrop({ x0: 150, y0: 10, x1: 200, y1: 40 }, 100, 100);
    expect(clamped?.x).toBe(1);
    expect(clamped?.y).toBeCloseTo(0.1, 6);
    expect(clamped?.w).toBe(0);
    expect(clamped?.h).toBeCloseTo(0.3, 6);
    expect(normalizeCrop({ x0: 0, y0: 0, x1: 10, y1: 10 }, 0, 100)).toBeNull();
  });

  test("a second scan of the same page does not duplicate identical lines", () => {
    const first = buildReviewItems({ lines, sourceAssetId: "a", sourceName: "invoice.pdf", page: 2, width: 400, height: 500, threshold: 80 });
    const second = buildReviewItems({ lines, sourceAssetId: "a", sourceName: "invoice.pdf", page: 2, width: 400, height: 500, threshold: 80 });
    expect(first[0].id).not.toBe(second[0].id);
    const merged = mergeReviewItems(first, second);
    expect(merged).toHaveLength(1);
    const otherPage = mergeReviewItems(first, buildReviewItems({ lines, sourceAssetId: "a", sourceName: "invoice.pdf", page: 3, width: 400, height: 500, threshold: 80 }));
    expect(otherPage).toHaveLength(2);
    expect(newReviewId()).not.toBe(newReviewId());
  });
});

describe("OCR review corrections and status", () => {
  test("editing text resets the item to pending; approving trims; reject keeps text", () => {
    const start = [item({ id: "i1" }), item({ id: "i2", page: 2 })];
    const edited = updateReviewItemText(start, "i1", "  Total: 100.00  ");
    expect(edited[0].text).toBe("  Total: 100.00  ");
    expect(edited[0].status).toBe("pending");
    const approved = setReviewItemStatus(edited, "i1", "approved");
    expect(approved[0].text).toBe("Total: 100.00");
    expect(approved[0].status).toBe("approved");
    expect(approved[0].originalText).toBe("Tota1: 1O0.00");
    expect(pendingReviewCount(approved)).toBe(1);
    const rejected = setReviewItemStatus(approved, "i2", "rejected");
    expect(rejected[1].status).toBe("rejected");
    expect(removeReviewItem(rejected, "i1")).toHaveLength(1);
  });

  test("corrected text exports grouped by page while excluding rejected items", () => {
    const items = [
      item({ id: "p2a", page: 2, text: "Second page line A", status: "approved" }),
      item({ id: "p1a", page: 1, text: "First page line", status: "approved" }),
      item({ id: "none", page: null, text: "Single page line", status: "pending" }),
      item({ id: "bad", page: 1, text: "Rejected garbage", status: "rejected" }),
    ];
    const text = reviewCorrectedText(items);
    expect(text).toContain("--- Page 1 ---\nFirst page line");
    expect(text).toContain("--- Page 2 ---\nSecond page line A");
    expect(text).toContain("Single page line");
    expect(text).not.toContain("Rejected garbage");
    expect(text.indexOf("Page 1")).toBeLessThan(text.indexOf("Page 2"));
  });

  test("reviewRagDocuments keeps source page links and marks corrected lines", () => {
    const items = [
      item({ id: "a", sourceName: "report.pdf", page: 1, text: "Corrected line", originalText: "C0rrected line", status: "approved" }),
      item({ id: "b", sourceName: "report.pdf", page: 1, text: "Second line", originalText: "Second line", status: "approved" }),
      item({ id: "c", sourceName: "report.pdf", page: 2, text: "Page two", originalText: "Page two", status: "approved" }),
      item({ id: "d", sourceName: "report.pdf", page: 2, text: "Dropped", status: "rejected" }),
    ];
    const docs = reviewRagDocuments(items);
    expect(docs).toHaveLength(2);
    expect(docs[0].title).toBe("OCR review: report.pdf page 1");
    expect(docs[0].path).toBe("ocr-review/report.pdf/page-1");
    expect(docs[0].page).toBe(1);
    expect(docs[0].chunkCount).toBe(2);
    expect(docs[0].markdown).toContain("Source: report.pdf page 1");
    expect(docs[0].markdown).toContain("Corrected line [corrected] (region y 20.0% h 5.0%)");
    expect(docs[0].markdown).toContain("Second line (region");
    expect(docs[1].markdown).not.toContain("Dropped");
    expect(docs[1].path).toBe("ocr-review/report.pdf/page-2");
    const single = reviewRagDocuments([item({ id: "s", page: null, crop: null, text: "No crop line", status: "approved" })]);
    expect(single[0].title).toBe("OCR review: scan.png");
    expect(single[0].path).toBe("ocr-review/scan.png/page-single");
    expect(single[0].markdown).not.toContain("region");
  });

  test("reviewExport carries original and corrected text plus confidence", () => {
    const payload = reviewExport([
      item({ id: "x", text: "Total: 100.00", status: "approved", confidence: 41.5 }),
    ]);
    expect(payload.format).toBe("omnivision-ocr-review");
    expect(payload.version).toBe(1);
    expect(payload.items).toHaveLength(1);
    expect(payload.items[0].originalText).toBe("Tota1: 1O0.00");
    expect(payload.items[0].correctedText).toBe("Total: 100.00");
    expect(payload.items[0].confidence).toBe(41.5);
    expect(payload.correctedText).toContain("Total: 100.00");
  });
});

describe("OCR review queue sanitization", () => {
  test("untrusted payloads are repaired, bad entries dropped and capped", () => {
    expect(sanitizeOcrReview(null)).toEqual([]);
    expect(sanitizeOcrReview("x")).toEqual([]);
    const sanitized = sanitizeOcrReview([
      { text: "ok", id: "k1", status: "bogus", crop: { x: 2, y: -1, w: 0.5, h: 0.1 }, imageDataUrl: "data:image/png;base64,AAA" },
      { text: "no-crop", status: "approved" },
      { id: "missing-text" },
      { text: "bad-url", imageDataUrl: "javascript:alert(1)", crop: { x: 0, y: 0, w: "x", h: 1 } },
      "junk",
    ]);
    expect(sanitized).toHaveLength(3);
    expect(sanitized[0].status).toBe("pending");
    expect(sanitized[0].crop).toEqual({ x: 1, y: 0, w: 0.5, h: 0.1 });
    expect(sanitized[0].imageDataUrl).toBe("data:image/png;base64,AAA");
    expect(sanitized[1].status).toBe("approved");
    expect(sanitized[1].sourceName).toBe("unknown");
    expect(sanitized[1].originalText).toBe("no-crop");
    expect(sanitized[2].imageDataUrl).toBeUndefined();
    expect(sanitized[2].crop).toBeNull();
    const many = sanitizeOcrReview(Array.from({ length: 260 }, (_, i) => ({ text: `line ${i}` })));
    expect(many).toHaveLength(200);
  });
});
