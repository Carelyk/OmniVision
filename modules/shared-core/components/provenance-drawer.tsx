"use client"

import * as React from "react"
import { Clock3, Download, History, Play, Save, Send, X } from "lucide-react"
import { Button } from "@/modules/shared-core/components/ui/button"
import {
  addAsset,
  openDrawer,
  saveRecipe,
  sendToSegment,
  setProvenanceAsset,
  showToast,
  useStudio,
} from "@/modules/shared-core/state/studio-store"
import {
  buildLineage,
  lineageInputAssets,
  lineageRecipe,
  provenanceExport,
  segmentLabel,
} from "@/modules/shared-core/lib/provenance"
import { applyVisionOp } from "@/modules/shared-core/lib/vision-ops"
import { blobToImageData, downloadBlob, imageDataToBlob } from "@/modules/shared-core/lib/image-io"
import { SEGMENTS } from "@/modules/shared-core/registry/segments"
import type { RecipeStep, SegmentId } from "@/modules/shared-core/lib/types"
import { cn } from "@/modules/shared-core/lib/utils"

function formatTime(ms: number): string {
  const d = new Date(ms)
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}:${String(d.getSeconds()).padStart(2, "0")}`
}

function formatParams(params: Record<string, unknown>): string {
  const entries = Object.entries(params)
  if (entries.length === 0) return "no parameters"
  return entries
    .map(([key, value]) => {
      const rendered = typeof value === "string" ? value : JSON.stringify(value)
      const short = rendered.length > 70 ? `${rendered.slice(0, 70)}...` : rendered
      return `${key}=${short}`
    })
    .join(", ")
}

export function ProvenanceDrawer() {
  const drawer = useStudio((s) => s.drawer)
  const tray = useStudio((s) => s.tray)
  const provenance = useStudio((s) => s.provenance)
  const selectedId = useStudio((s) => s.provenanceAssetId)
  const activeId = useStudio((s) => s.activeAssetId)
  const [busy, setBusy] = React.useState(false)
  const [target, setTarget] = React.useState<SegmentId>("seg-02-tone-frequency")
  const [includeSensitive, setIncludeSensitive] = React.useState(false)

  const assetId = selectedId ?? activeId ?? tray[0]?.id ?? null
  const asset = tray.find((item) => item.id === assetId) ?? null
  const records = React.useMemo(() => buildLineage(provenance, assetId ?? ""), [provenance, assetId])

  if (drawer !== "provenance") return null

  const replay = lineageRecipe(provenance, assetId ?? "")
  const inputIds = lineageInputAssets(provenance, assetId ?? "")
  const sourceAsset = inputIds.map((id) => tray.find((item) => item.id === id)).find((item): item is NonNullable<typeof item> => Boolean(item)) ?? null

  const saveLineageAsRecipe = () => {
    if (!replay) {
      showToast("No replayable image operations in this asset lineage.")
      return
    }
    saveRecipe({ name: replay.name, steps: replay.steps })
    showToast(`Recipe "${replay.name}" saved with ${replay.steps.length} step(s).`)
  }

  const rerunAsRecipe = async () => {
    if (!replay) {
      showToast("No replayable image operations in this asset lineage.")
      return
    }
    if (!sourceAsset) {
      showToast("The source asset of this lineage is no longer in the tray.")
      return
    }
    setBusy(true)
    try {
      const img = await blobToImageData(sourceAsset.blob)
      let current: { width: number; height: number; data: Uint8ClampedArray } = {
        width: img.width,
        height: img.height,
        data: new Uint8ClampedArray(img.data),
      }
      const applied: RecipeStep[] = []
      const skipped: string[] = []
      for (const step of replay.steps) {
        const out = applyVisionOp(current, step.op, step.params)
        if (out.applied) {
          current = out.image
          applied.push(step)
        } else {
          skipped.push(step.op)
        }
      }
      if (applied.length === 0) {
        showToast("None of the recorded operations have a client re-run engine; no result was created.")
        return
      }
      const blob = await imageDataToBlob(current)
      addAsset({
        name: `replay-${applied[applied.length - 1].op}.png`,
        kind: "image",
        mime: "image/png",
        blob,
        width: current.width,
        height: current.height,
        source: applied[applied.length - 1].segment,
        provenance: {
          op: "recipe-rerun",
          label: replay.name,
          params: { steps: applied.map((step) => ({ op: step.op, params: step.params })) },
          inputs: [sourceAsset.id],
          inputNames: [sourceAsset.name],
        },
      })
      saveRecipe({ name: replay.name, steps: replay.steps })
      showToast(
        skipped.length
          ? `Re-ran ${applied.length} step(s) and pinned the result; ${skipped.length} step(s) need a server engine and were skipped.`
          : `Re-ran ${applied.length} step(s) and pinned the result to the tray.`,
      )
    } catch (error) {
      showToast(error instanceof Error ? error.message : "Re-run failed")
    } finally {
      setBusy(false)
    }
  }

  const exportJson = () => {
    if (!assetId) return
    const payload = provenanceExport(provenance, assetId, includeSensitive)
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" })
    downloadBlob(blob, `provenance-${assetId}.json`)
    showToast(includeSensitive ? "Provenance exported with raw parameters." : "Provenance exported without sensitive paths or fields.")
  }

  const counts = new Map<string, number>()
  for (const record of provenance) counts.set(record.assetId, (counts.get(record.assetId) ?? 0) + 1)

  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-background/60 backdrop-blur-xs" onClick={() => openDrawer(null)}>
      <aside
        className="flex h-full w-[min(460px,100vw)] flex-col border-l border-border bg-card shadow-xl"
        onClick={(e) => e.stopPropagation()}
        aria-label="Asset provenance"
      >
        <div className="flex items-center gap-2 border-b border-border px-3 py-2">
          <History className="size-4" />
          <span className="text-sm font-semibold">Asset Provenance</span>
          <Button type="button" size="icon-sm" variant="ghost" className="ml-auto" onClick={() => openDrawer(null)} aria-label="Close provenance drawer">
            <X className="size-4" />
          </Button>
        </div>

        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
          <div>
            <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
              Tray assets ({tray.length}) with history ({provenance.length} records)
            </div>
            {tray.length === 0 ? (
              <div className="rounded-lg border border-dashed border-border p-3 text-[11px] text-muted-foreground">
                No tray assets yet. Import or create an asset to start its provenance chain.
              </div>
            ) : (
              <div className="space-y-1">
                {tray.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setProvenanceAsset(item.id)}
                    className={cn(
                      "flex w-full items-center gap-2 rounded-lg border px-2 py-1.5 text-left text-[11px]",
                      item.id === assetId ? "border-primary bg-primary/10" : "border-border bg-muted/20 hover:bg-muted/40",
                    )}
                  >
                    <span className="truncate font-medium">{item.name}</span>
                    <span className="ml-auto shrink-0 rounded border border-border px-1.5 py-0.5 text-[10px] text-muted-foreground">
                      {counts.get(item.id) ?? 0} event(s)
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {asset ? (
            <>
              <div className="rounded-lg border border-border bg-muted/20 p-2.5 text-[11px]">
                <div className="font-semibold">Selected asset</div>
                <div className="mt-1 break-all font-mono text-[10px] text-muted-foreground">{asset.id}</div>
                <div className="mt-1 text-[10px] text-muted-foreground">
                  Source: {segmentLabel(asset.source)} | {asset.kind} | {asset.width && asset.height ? `${asset.width} x ${asset.height}` : "dimensions recorded on export"}
                </div>
              </div>

              {records.length === 0 ? (
                <div className="rounded-lg border border-dashed border-border p-3 text-[11px] text-muted-foreground">
                  This asset has no provenance yet. Assets recorded after OmniVision v2 include their source, operation, parameters and tool version.
                </div>
              ) : (
                <ol className="space-y-2" aria-label="Provenance lineage">
                  {records.map((record, index) => (
                    <li key={record.id} className="rounded-lg border border-border bg-muted/20 p-2.5 text-[11px]">
                      <div className="flex items-center gap-2">
                        <span className="flex size-5 shrink-0 items-center justify-center rounded-md bg-primary/15 text-[10px] font-semibold text-foreground">
                          {index + 1}
                        </span>
                        <span className="min-w-0 truncate font-semibold">{record.label}</span>
                        <span className="ml-auto shrink-0 font-mono text-[10px] text-muted-foreground">op: {record.op}</span>
                      </div>
                      <div className="mt-1.5 grid grid-cols-2 gap-1 text-[10px] text-muted-foreground">
                        <span className="truncate">Segment: {segmentLabel(record.segment)}</span>
                        <span className="truncate">Tool: {record.toolVersion}</span>
                        <span className="truncate">Asset: {record.assetName}</span>
                        <span className="flex items-center gap-1">
                          <Clock3 className="size-3" />
                          {formatTime(record.createdAt)}
                        </span>
                        {record.modelVersion ? <span className="col-span-2 truncate">Model: {record.modelVersion}</span> : null}
                        <span className="col-span-2 truncate" title={record.inputNames.join(", ")}>
                          Inputs: {record.inputNames.length ? record.inputNames.join(", ") : "none (origin asset)"}
                        </span>
                      </div>
                      <div className="mt-1.5 break-words rounded-md border border-border bg-background px-1.5 py-1 font-mono text-[10px] text-muted-foreground">
                        {formatParams(record.params)}
                      </div>
                    </li>
                  ))}
                </ol>
              )}

              <div className="space-y-2 rounded-lg border border-border bg-muted/20 p-2.5">
                <div className="text-[11px] font-semibold">Send result to another segment</div>
                <div className="flex gap-1.5">
                  <select
                    value={target}
                    onChange={(e) => setTarget(e.target.value as SegmentId)}
                    className="h-8 min-w-0 flex-1 rounded-md border border-border bg-background px-2 text-xs"
                    aria-label="Target segment"
                  >
                    {SEGMENTS.filter((s) => s.id !== "seg-06-tool-hub").map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.short}
                      </option>
                    ))}
                  </select>
                  <Button type="button" size="sm" variant="outline" className="h-8 gap-1.5 text-[11px]" disabled={!assetId} onClick={() => sendToSegment(target, assetId)}>
                    <Send className="size-3.5" />
                    Send
                  </Button>
                </div>
              </div>

              <div className="space-y-2 rounded-lg border border-border bg-muted/20 p-2.5">
                <div className="text-[11px] font-semibold">Lineage as Recipe</div>
                {replay ? (
                  <p className="text-[10px] text-muted-foreground">
                    {replay.steps.length} replayable step(s): {replay.steps.map((s) => s.op).join(" / ")}
                  </p>
                ) : (
                  <p className="text-[10px] text-muted-foreground">No replayable image operations recorded for this asset yet.</p>
                )}
                <div className="flex flex-wrap gap-1.5">
                  <Button type="button" size="sm" variant="outline" className="h-7 gap-1 text-[11px]" disabled={!replay} onClick={saveLineageAsRecipe}>
                    <Save className="size-3.5" />
                    Save as Recipe
                  </Button>
                  <Button type="button" size="sm" variant="outline" className="h-7 gap-1 text-[11px]" disabled={!replay || !sourceAsset || busy} onClick={() => void rerunAsRecipe()}>
                    <Play className="size-3.5" />
                    {busy ? "Re-running..." : "Re-run & pin result"}
                  </Button>
                </div>
                {sourceAsset ? (
                  <p className="text-[10px] text-muted-foreground">Re-run input: {sourceAsset.name}. Operations without a client engine are skipped and reported.</p>
                ) : replay ? (
                  <p className="text-[10px] text-muted-foreground">Source asset is not in the tray; re-run is unavailable.</p>
                ) : null}
              </div>

              <div className="space-y-2 rounded-lg border border-border bg-muted/20 p-2.5">
                <div className="text-[11px] font-semibold">Export provenance</div>
                <label className="flex items-start gap-2 text-[10px] text-muted-foreground">
                  <input type="checkbox" className="mt-0.5" checked={includeSensitive} onChange={(e) => setIncludeSensitive(e.target.checked)} />
                  <span>Include sensitive metadata (paths and raw parameter fields that are redacted by default). Off by default.</span>
                </label>
                <Button type="button" size="sm" variant="outline" className="h-7 gap-1 text-[11px]" disabled={!assetId} onClick={exportJson}>
                  <Download className="size-3.5" />
                  Export provenance JSON
                </Button>
              </div>
            </>
          ) : null}
        </div>
      </aside>
    </div>
  )
}
