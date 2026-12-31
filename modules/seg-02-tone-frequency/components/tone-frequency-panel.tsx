"use client"

import { VisionWorkbench, type OpSpec } from "@/modules/shared-core/components/vision-workbench"
import { SEQUENCE } from "@/modules/seg-02-tone-frequency/lib/ops"

const OPS: OpSpec[] = SEQUENCE

export function ToneFrequencyPanel() {
  return (
    <VisionWorkbench
      segment="seg-02-tone-frequency"
      title="Tone & Frequency"
      subtitle="Acquisition, color spaces, point ops, spatial filters, restoration and FFT"
      ops={OPS}
      suggested={[
        { label: "Send to Features", segment: "seg-03-features-seg" },
        { label: "Send to DocScan", segment: "seg-04-docscan-ocr" },
      ]}
    />
  )
}
