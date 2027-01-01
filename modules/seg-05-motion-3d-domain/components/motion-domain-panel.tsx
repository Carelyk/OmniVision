"use client"

import * as React from "react"
import { Crosshair, Layers } from "lucide-react"
import { VisionWorkbench } from "@/modules/shared-core/components/vision-workbench"
import { FrameAnnotationPanel } from "@/modules/shared-core/components/frame-annotation-panel"
import { DOMAIN_OPS } from "@/modules/seg-05-motion-3d-domain/lib/ops"
import { cn } from "@/modules/shared-core/lib/utils"

type MotionMode = "ops" | "annotations"

export function MotionDomainPanel() {
  const [mode, setMode] = React.useState<MotionMode>("ops")
  return (
    <div className="flex h-full min-h-0 min-w-0 flex-col bg-background">
      <div className="flex h-9 shrink-0 items-center gap-1.5 border-b border-border bg-card px-3">
        <button
          type="button"
          onClick={() => setMode("ops")}
          aria-pressed={mode === "ops"}
          data-testid="motion-mode-ops"
          className={cn(
            "inline-flex h-7 items-center gap-1.5 rounded-md border px-2 text-[11px] font-medium transition-colors",
            mode === "ops" ? "border-primary bg-primary/15 text-foreground" : "border-border bg-background text-muted-foreground hover:text-foreground",
          )}
        >
          <Layers className="size-3.5" />
          Domain Ops
        </button>
        <button
          type="button"
          onClick={() => setMode("annotations")}
          aria-pressed={mode === "annotations"}
          data-testid="motion-mode-annotations"
          className={cn(
            "inline-flex h-7 items-center gap-1.5 rounded-md border px-2 text-[11px] font-medium transition-colors",
            mode === "annotations"
              ? "border-primary bg-primary/15 text-foreground"
              : "border-border bg-background text-muted-foreground hover:text-foreground",
          )}
        >
          <Crosshair className="size-3.5" />
          Frame Annotations
        </button>
        <span className="ml-auto truncate text-[10px] text-muted-foreground">
          {mode === "ops"
            ? "Honest engine routing: real backend, real ops, honest 409 for unbundled models"
            : "Per-frame tracking, manual box/identity corrections, JSON/CSV export"}
        </span>
      </div>
      <div className="min-h-0 min-w-0 flex-1">
        {mode === "ops" ? (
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
        ) : (
          <FrameAnnotationPanel />
        )}
      </div>
    </div>
  )
}
