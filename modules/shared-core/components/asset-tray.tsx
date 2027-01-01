"use client"

import * as React from "react"
import { Eraser, FileImage, FileText, FileVideo, History, Layers, Trash2, X } from "lucide-react"
import { Button } from "@/modules/shared-core/components/ui/button"
import { addAsset, clearTray, getAsset, openProvenance, setActiveAsset, showToast, useStudio } from "@/modules/shared-core/state/studio-store"
import { stripMetadata } from "@/modules/shared-core/lib/privacy-bridge"
import { cn } from "@/modules/shared-core/lib/utils"

function KindIcon({ kind }: { kind: string }) {
  if (kind === "video") return <FileVideo className="size-4" />
  if (kind === "pdf" || kind === "text" || kind === "table" || kind === "json") return <FileText className="size-4" />
  return <FileImage className="size-4" />
}

export function AssetTray() {
  const tray = useStudio((s) => s.tray)
  const activeId = useStudio((s) => s.activeAssetId)
  const [open, setOpen] = React.useState(true)
  const [scrubbing, setScrubbing] = React.useState(false)

  const activeAsset = React.useMemo(() => tray.find((asset) => asset.id === activeId) ?? null, [tray, activeId])

  const scrubActive = async () => {
    if (!activeAsset) return
    if (activeAsset.kind !== "image" && activeAsset.kind !== "pdf") {
      showToast("Metadata stripping supports image and PDF assets.")
      return
    }
    setScrubbing(true)
    try {
      const result = await stripMetadata({ filename: activeAsset.name, blob: activeAsset.blob })
      if (!result.ok) {
        showToast(result.error)
        return
      }
      addAsset({
        name: result.filename,
        kind: result.mime === "application/pdf" ? "pdf" : "image",
        mime: result.mime,
        blob: result.blob,
        source: activeAsset.source,
        meta: { scrubbed: true, removed: result.removed },
        provenance: {
          op: "strip-metadata",
          label: "Strip metadata",
          params: { removed: result.removed },
          inputs: [activeAsset.id],
          inputNames: [activeAsset.name],
        },
      })
      showToast(`Stripped ${result.removed.length} metadata field(s). Clean copy pinned to the tray.`)
    } finally {
      setScrubbing(false)
    }
  }

  if (tray.length === 0) return null

  return (
    <div className="shrink-0 border-t border-border bg-card">
      <div className="flex items-center justify-between px-3 py-1.5">
        <button
          type="button"
          className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground"
          onClick={() => setOpen((v) => !v)}
        >
          <Layers className="size-3.5" />
          Universal Asset Tray ({tray.length})
        </button>
        <div className="flex items-center gap-1">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-7 gap-1.5 text-[11px]"
            disabled={!activeAsset || scrubbing}
            onClick={() => void scrubActive()}
            title="Strip EXIF/GPS/device metadata from images and metadata from PDFs"
          >
            <Eraser className="size-3.5" />
            {scrubbing ? "Stripping..." : "Strip Metadata"}
          </Button>
          <Button type="button" variant="ghost" size="icon-sm" onClick={() => clearTray()} aria-label="Clear asset tray" title="Clear asset tray">
            <Trash2 className="size-4" />
          </Button>
        </div>
      </div>
      {open ? (
        <div className="flex items-stretch gap-2 overflow-x-auto px-3 pb-2">
          {tray.map((asset) => {
            const active = asset.id === activeId
            return (
              <div
                key={asset.id}
                role="button"
                tabIndex={0}
                onClick={() => setActiveAsset(asset.id)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") setActiveAsset(asset.id)
                }}
                className={cn(
                  "group flex w-28 shrink-0 cursor-pointer flex-col gap-1 rounded-lg border p-1.5 text-left transition-colors",
                  active ? "border-primary bg-primary/10" : "border-border bg-muted/30 hover:bg-muted/60",
                )}
                title={asset.name}
              >
                <div className="relative flex h-16 w-full items-center justify-center overflow-hidden rounded-md bg-background">
                  {asset.kind === "image" && asset.thumbUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={asset.thumbUrl} alt={asset.name} className="h-full w-full object-contain" />
                  ) : (
                    <KindIcon kind={asset.kind} />
                  )}
                  <button
                    type="button"
                    aria-label={`Open provenance for ${asset.name}`}
                    title="Asset provenance history"
                    onClick={(e) => {
                      e.stopPropagation()
                      openProvenance(asset.id)
                    }}
                    className="absolute top-1 right-1 flex size-5 items-center justify-center rounded-md border border-border bg-card/90 text-muted-foreground shadow-xs hover:text-foreground"
                  >
                    <History className="size-3" />
                  </button>
                </div>
                <div className="truncate text-[10px] font-medium">{asset.name}</div>
                <div className="flex items-center justify-between text-[9px] uppercase text-muted-foreground">
                  <span>{asset.kind}</span>
                  <span>{asset.source.replace("seg-", "").replace(/^(\\d\\d).*/, "$1")}</span>
                </div>
              </div>
            )
          })}
        </div>
      ) : null}
    </div>
  )
}

export function useActiveAsset() {
  const activeId = useStudio((s) => s.activeAssetId)
  return React.useMemo(() => getAsset(activeId), [activeId])
}

export function ActiveAssetBadge({ onDismiss }: { onDismiss: () => void }) {
  return (
    <Button type="button" variant="ghost" size="icon-sm" onClick={onDismiss} aria-label="Close">
      <X className="size-4" />
    </Button>
  )
}
