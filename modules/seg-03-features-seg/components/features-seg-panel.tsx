"use client"

import { VisionWorkbench } from "@/modules/shared-core/components/vision-workbench"
import { FEATURE_OPS } from "@/modules/seg-03-features-seg/lib/ops"

export function FeaturesSegPanel() {
  return (
    <VisionWorkbench
      segment="seg-03-features-seg"
      title="Features & Segmentation"
      subtitle="Edges, keypoints, descriptors, morphology, thresholding and segmentation"
      ops={FEATURE_OPS}
      suggested={[
        { label: "Send to Tone", segment: "seg-02-tone-frequency" },
        { label: "Send to DocScan", segment: "seg-04-docscan-ocr" },
      ]}
    />
  )
}
