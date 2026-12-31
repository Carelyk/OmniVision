export type SegmentId =
  | "seg-01-pixelglyph"
  | "seg-02-tone-frequency"
  | "seg-03-features-seg"
  | "seg-04-docscan-ocr"
  | "seg-05-motion-3d-domain"
  | "seg-06-tool-hub"
  | "seg-07-pdf-suite";

export type AssetKind = "image" | "pdf" | "text" | "table" | "video" | "pointcloud" | "json";

export interface PipelineAsset {
  id: string;
  name: string;
  kind: AssetKind;
  mime: string;
  blob: Blob;
  width?: number;
  height?: number;
  pages?: number;
  text?: string;
  rows?: string[][];
  thumbUrl?: string;
  source: SegmentId | "external";
  createdAt: number;
  meta?: Record<string, unknown>;
}

export interface RecipeStep {
  segment: SegmentId;
  op: string;
  params: Record<string, unknown>;
}

export interface Recipe {
  id: string;
  name: string;
  steps: RecipeStep[];
  createdAt: number;
}

export type SegmentGroup = "vision-glyph" | "docs-vault";

export interface SegmentMeta {
  id: SegmentId;
  index: number;
  label: string;
  short: string;
  blurb: string;
  group?: SegmentGroup;
}

export interface TopicEntry {
  id: string;
  topic: string;
  segment: SegmentId;
  op?: string;
  keywords?: string;
}

export interface ToolCheck {
  name: string;
  available: boolean;
  detail: string;
}

export interface BackendHealth {
  online: boolean;
  python?: string;
  platform?: string;
  binaries?: ToolCheck[];
  modules?: ToolCheck[];
  error?: string;
}
