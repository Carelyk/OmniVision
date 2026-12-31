"use client"

import { Cpu, FileStack, Grid2X2, Orbit, ScanSearch, ScanText, Waves, type LucideIcon } from "lucide-react"
import type { SegmentId } from "@/modules/shared-core/lib/types"

export const SEGMENT_ICONS: Record<SegmentId, LucideIcon> = {
  "seg-01-pixelglyph": Grid2X2,
  "seg-02-tone-frequency": Waves,
  "seg-03-features-seg": ScanSearch,
  "seg-04-docscan-ocr": ScanText,
  "seg-05-motion-3d-domain": Orbit,
  "seg-06-tool-hub": Cpu,
  "seg-07-pdf-suite": FileStack,
}

export function SegmentIcon({ segment, className }: { segment: SegmentId; className?: string }) {
  const Icon = SEGMENT_ICONS[segment] ?? Grid2X2
  return <Icon className={className} />
}

/** Uniform sub-header badge, identical to the PixelGlyph header mark. */
export function SegmentBadge({ segment }: { segment: SegmentId }) {
  const Icon = SEGMENT_ICONS[segment] ?? Grid2X2
  return (
    <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground shadow-xs">
      <Icon className="size-5" />
    </div>
  )
}
