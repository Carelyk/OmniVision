"use client"

import { VisionWorkbench } from "@/modules/shared-core/components/vision-workbench"
import { DOMAIN_OPS } from "@/modules/seg-05-motion-3d-domain/lib/ops"

export function MotionDomainPanel() {
  return (
    <VisionWorkbench
      segment="seg-05-motion-3d-domain"
      title="Motion, 3D & Domains"
      subtitle="Video, camera geometry, medical, remote sensing, industrial, biometrics, GenAI, compression, metrics"
      ops={DOMAIN_OPS}
      suggested={[
        { label: "Send to Tone", segment: "seg-02-tone-frequency" },
        { label: "Send to PDF Suite", segment: "seg-07-pdf-suite" },
      ]}
    />
  )
}
