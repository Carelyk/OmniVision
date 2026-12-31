import type { OpSpec } from "@/modules/shared-core/components/vision-workbench"

const num = (key: string, label: string, min: number, max: number, step: number, def: number) => ({ key, label, kind: "number" as const, min, max, step, default: def })

export const DOCSCAN_OPS: OpSpec[] = [
  { op: "page-boundary", label: "Automatic page boundary detection" },
  { op: "border-remove", label: "Border removal" },
  { op: "dewarp", label: "4-point perspective dewarp" },
  { op: "deskew", label: "Auto deskew" },
  { op: "sauvola", label: "Sauvola binarization", params: [num("radius", "Window radius", 2, 30, 1, 8), num("k", "k", 0, 1, 0.05, 0.2)] },
  { op: "niblack", label: "Niblack binarization", params: [num("radius", "Window radius", 2, 30, 1, 8), num("k", "k", -1, 0, 0.05, -0.2)] },
  { op: "threshold-adaptive", label: "Adaptive document binarization", params: [num("radius", "Local radius", 1, 40, 1, 10)] },
  { op: "doc-quality", label: "Document quality assessment" },
  { op: "table-detect", label: "Layout & table structure detection" },
  { op: "connected-components", label: "Form field processing (field regions)" },
]
