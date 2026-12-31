import type { SegmentGroup, SegmentId, SegmentMeta } from "@/modules/shared-core/lib/types";

export const SEGMENT_GROUPS: Array<{ id: SegmentGroup; label: string }> = [
  { id: "vision-glyph", label: "Vision, Glyph & Media" },
  { id: "docs-vault", label: "Docs & Vault" },
];

export const SEGMENTS: SegmentMeta[] = [
  { id: "seg-01-pixelglyph", index: 1, label: "PixelGlyph", short: "PixelGlyph", blurb: "Braille 2x4 and ASCII 1x1 glyph studio.", group: "vision-glyph" },
  { id: "seg-02-tone-frequency", index: 2, label: "Tone & Frequency", short: "Tone & Frequency", blurb: "Color spaces, point ops, spatial filters, restoration, FFT.", group: "vision-glyph" },
  { id: "seg-03-features-seg", index: 3, label: "Features & Seg", short: "Features & Seg", blurb: "Edges, keypoints, descriptors, morphology, segmentation.", group: "vision-glyph" },
  { id: "seg-04-docscan-ocr", index: 4, label: "DocScan & OCR", short: "DocScan & OCR", blurb: "Dewarp, binarization, layout, OCR, snip-to-spreadsheet.", group: "docs-vault" },
  { id: "seg-05-motion-3d-domain", index: 5, label: "Motion & 3D", short: "Motion & 3D", blurb: "Video, geometry, medical, remote sensing, biometrics, GenAI.", group: "vision-glyph" },
  { id: "seg-06-tool-hub", index: 6, label: "Tool Hub", short: "Tool Hub", blurb: "Environment inspector, watch folder launcher and script kernels.", group: "vision-glyph" },
  { id: "seg-07-pdf-suite", index: 7, label: "PDF Suite", short: "PDF Suite", blurb: "30+ local PDF utilities, signatures, compare.", group: "docs-vault" },
];

export function groupSegments(segments: SegmentMeta[] = SEGMENTS): Array<{ id: SegmentGroup; label: string; segments: SegmentMeta[] }> {
  return SEGMENT_GROUPS.map((group) => ({
    id: group.id,
    label: group.label,
    segments: segments.filter((seg) => (seg.group ?? "vision-glyph") === group.id),
  }));
}

export const SEGMENT_BY_ID: Record<SegmentId, SegmentMeta> = Object.fromEntries(
  SEGMENTS.map((s) => [s.id, s]),
) as Record<SegmentId, SegmentMeta>;
