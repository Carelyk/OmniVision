"use client"

import * as React from "react"
import { TopNavbar } from "@/modules/shared-core/components/top-navbar"
import { CommandPalette } from "@/modules/shared-core/components/command-palette"
import { AssetTray } from "@/modules/shared-core/components/asset-tray"
import { StudioDrawer } from "@/modules/shared-core/components/studio-drawer"
import { ProvenanceDrawer } from "@/modules/shared-core/components/provenance-drawer"
import { CodeExporterHost } from "@/modules/shared-core/components/code-exporter"
import { LiveCapturePanel } from "@/modules/shared-core/components/live-capture-panel"
import { PerfHud } from "@/modules/shared-core/components/perf-hud"
import { useWorkspacePersistence } from "@/modules/shared-core/lib/workspace-io"
import { addAsset, getAsset, setStudioState, showToast, useStudio } from "@/modules/shared-core/state/studio-store"
import { PixelGlyphStudio } from "@/modules/seg-01-pixelglyph/components/pixel-glyph-studio"
import { ToneFrequencyPanel } from "@/modules/seg-02-tone-frequency/components/tone-frequency-panel"
import { FeaturesSegPanel } from "@/modules/seg-03-features-seg/components/features-seg-panel"
import { DocScanPanel } from "@/modules/seg-04-docscan-ocr/components/docscan-panel"
import { MotionDomainPanel } from "@/modules/seg-05-motion-3d-domain/components/motion-domain-panel"
import { ToolHubPanel } from "@/modules/seg-06-tool-hub/components/tool-hub-panel"
import { PdfSuitePanel } from "@/modules/seg-07-pdf-suite/components/pdf-suite-panel"

function SegmentHost({ segment }: { segment: string }) {
  switch (segment) {
    case "seg-01-pixelglyph":
      return <PixelGlyphStudio />
    case "seg-02-tone-frequency":
      return <ToneFrequencyPanel />
    case "seg-03-features-seg":
      return <FeaturesSegPanel />
    case "seg-04-docscan-ocr":
      return <DocScanPanel />
    case "seg-05-motion-3d-domain":
      return <MotionDomainPanel />
    case "seg-06-tool-hub":
      return <ToolHubPanel />
    case "seg-07-pdf-suite":
      return <PdfSuitePanel />
    default:
      return <PixelGlyphStudio />
  }
}

export function AppShell() {
  const segment = useStudio((s) => s.segment)
  const incoming = useStudio((s) => s.incoming)
  useWorkspacePersistence()

  React.useEffect(() => {
    if (!incoming) return
    const asset = getAsset(incoming.assetId)
    if (asset) showToast(`Received "${asset.name}" from the asset tray.`)
  }, [incoming])

  React.useEffect(() => {
    const onPaste = async (e: ClipboardEvent) => {
      const items = e.clipboardData?.items
      if (!items) return
      for (const item of Array.from(items)) {
        if (item.type.startsWith("image/")) {
          const file = item.getAsFile()
          if (!file) continue
          e.preventDefault()
          addAsset({
            name: `paste-${Date.now()}.png`,
            kind: "image",
            mime: file.type,
            blob: file,
            source: "external",
          })
          showToast("Pasted image routed to the Universal Asset Tray.")
          return
        }
        if (item.type === "text/plain") {
          const text = e.clipboardData?.getData("text/plain") ?? ""
          if (text.trim().length > 40 && text.includes("\n")) {
            addAsset({
              name: `paste-${Date.now()}.txt`,
              kind: "text",
              mime: "text/plain",
              blob: new Blob([text], { type: "text/plain" }),
              text,
              source: "external",
            })
            showToast("Pasted text table routed to the asset tray.")
            return
          }
        }
      }
    }
    window.addEventListener("paste", onPaste)
    return () => window.removeEventListener("paste", onPaste)
  }, [])

  React.useEffect(() => {
    const onDrop = (e: DragEvent) => {
      if (!e.dataTransfer?.files?.length) return
      const file = e.dataTransfer.files[0]
      e.preventDefault()
      const isPdf = file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf")
      const isImage = file.type.startsWith("image/")
      addAsset({
        name: file.name,
        kind: isPdf ? "pdf" : isImage ? "image" : "text",
        mime: file.type || "application/octet-stream",
        blob: file,
        source: "external",
      })
      showToast(`Added "${file.name}" to the asset tray.`)
      if (isPdf) setStudioState({ segment: "seg-07-pdf-suite" })
      else if (isImage && segment !== "seg-02-tone-frequency") setStudioState({ segment: "seg-01-pixelglyph" })
    }
    window.addEventListener("drop", onDrop)
    return () => window.removeEventListener("drop", onDrop)
  }, [segment])

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-background text-foreground">
      <TopNavbar />
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="min-h-0 flex-1 overflow-hidden">
          <SegmentHost segment={segment} />
        </div>
        <AssetTray />
      </div>
      <CommandPalette />
      <StudioDrawer />
      <ProvenanceDrawer />
      <CodeExporterHost />
      <LiveCapturePanel />
      <PerfHud />
    </div>
  )
}
