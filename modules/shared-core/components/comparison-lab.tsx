"use client"

import * as React from "react"
import { Columns3, Pin, Play, Save } from "lucide-react"
import { Button } from "@/modules/shared-core/components/ui/button"
import {
  comparisonSteps,
  formatMetric,
  runComparison,
  type ComparisonCandidate,
  type ComparisonResult,
} from "@/modules/shared-core/lib/comparison"
import type { RawImage } from "@/modules/shared-core/lib/vision-ops"
import type { SegmentId } from "@/modules/shared-core/lib/types"
import { imageDataToBlob } from "@/modules/shared-core/lib/image-io"
import { addAsset, saveRecipe, showToast } from "@/modules/shared-core/state/studio-store"
import { cn } from "@/modules/shared-core/lib/utils"

export function comparisonPresets(segment: SegmentId): ComparisonCandidate[] {
  if (segment === "seg-03-features-seg") {
    return [
      { id: "sobel", label: "Sobel edge detector", op: "sobel", params: {} },
      { id: "prewitt", label: "Prewitt edge detector", op: "prewitt", params: {} },
      { id: "roberts", label: "Roberts cross edge detector", op: "roberts", params: {} },
      { id: "canny-low", label: "Canny sensitive (20 / 60)", op: "canny", params: { low: 20, high: 60 } },
      { id: "canny-std", label: "Canny standard (40 / 120)", op: "canny", params: { low: 40, high: 120 } },
      { id: "canny-strict", label: "Canny strict (90 / 200)", op: "canny", params: { low: 90, high: 200 } },
      { id: "erode-3", label: "Erosion kernel 3", op: "erode", params: { ksize: 3 } },
      { id: "dilate-5", label: "Dilation kernel 5", op: "dilate", params: { ksize: 5 } },
    ]
  }
  return [
    { id: "gamma-low", label: "Gamma 0.55 (lift midtones)", op: "gamma", params: { gamma: 0.55 } },
    { id: "gamma-high", label: "Gamma 1.8 (deepen midtones)", op: "gamma", params: { gamma: 1.8 } },
    { id: "contrast-soft", label: "Contrast 0.8, brightness +8", op: "brightness-contrast", params: { contrast: 0.8, brightness: 8 } },
    { id: "contrast-hard", label: "Contrast 1.45, brightness -6", op: "brightness-contrast", params: { contrast: 1.45, brightness: -6 } },
    { id: "unsharp-light", label: "Unsharp mask sigma 1.0, amount 0.8", op: "unsharp", params: { sigma: 1.0, amount: 0.8 } },
    { id: "bilateral-soft", label: "Bilateral sigma space 1.5", op: "bilateral", params: { sigma_space: 1.5, sigma_color: 20 } },
    { id: "fft-lowpass", label: "FFT Gaussian low-pass radius 18", op: "fft-mask", params: { mode: "gaussian", radius: 18 } },
    { id: "fft-highpass", label: "FFT high-pass radius 18", op: "fft-mask", params: { mode: "highpass", radius: 18 } },
  ]
}

interface Props {
  segment: SegmentId
  original: RawImage | null
  srcName: string
  sourceAssetId: string | null
}

function ResultCanvas({ image }: { image: RawImage }) {
  const ref = React.useRef<HTMLCanvasElement | null>(null)
  React.useEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    canvas.width = image.width
    canvas.height = image.height
    const ctx = canvas.getContext("2d")
    if (!ctx) return
    const bytes = new Uint8ClampedArray(image.data.length)
    bytes.set(image.data)
    ctx.putImageData(new ImageData(bytes, image.width, image.height), 0, 0)
  }, [image])
  return <canvas ref={ref} className="block h-auto max-h-44 w-full rounded-md border border-border bg-background object-contain" />
}

export function ComparisonLab({ segment, original, srcName, sourceAssetId }: Props) {
  const candidates = React.useMemo(() => comparisonPresets(segment), [segment])
  const [runState, setRunState] = React.useState<{ source: RawImage; result: ComparisonResult } | null>(null)
  const [selectedId, setSelectedId] = React.useState<string | null>(null)
  const [busy, setBusy] = React.useState(false)
  const result = runState && runState.source === original ? runState.result : null

  const run = async () => {
    if (!original) return
    setBusy(true)
    await new Promise((resolve) => window.setTimeout(resolve, 0))
    try {
      const next = runComparison(original, candidates)
      setRunState({ source: original, result: next })
      const firstOk = next.runs.find((item) => item.ok && item.image)
      setSelectedId(firstOk?.candidate.id ?? null)
    } catch (error) {
      showToast(error instanceof Error ? error.message : "Comparison failed")
    } finally {
      setBusy(false)
    }
  }

  const selected = result?.runs.find((item) => item.candidate.id === selectedId) ?? null

  const pinSelected = async () => {
    if (!selected?.image) {
      showToast("Select a finished variant first.")
      return
    }
    const blob = await imageDataToBlob(new ImageData(new Uint8ClampedArray(selected.image.data), selected.image.width, selected.image.height))
    addAsset({
      name: `compare-${selected.candidate.id}.png`,
      kind: "image",
      mime: "image/png",
      blob,
      width: selected.image.width,
      height: selected.image.height,
      source: segment,
      // Keep the compared source active so the lab results stay on screen.
      activate: false,
      provenance: {
        op: selected.candidate.op,
        label: `Comparison Lab: ${selected.candidate.label}`,
        params: selected.candidate.params,
        inputs: sourceAssetId ? [sourceAssetId] : [],
        inputNames: [srcName],
      },
    })
    showToast("Selected comparison result pinned to the Asset Tray.")
  }

  const saveSelectedRecipe = () => {
    if (!selected) return
    const steps = comparisonSteps(
      [selected.candidate],
      selected.candidate.id,
      segment === "seg-03-features-seg" ? "seg-03-features-seg" : "seg-02-tone-frequency",
    )
    saveRecipe({ name: `Comparison: ${selected.candidate.label}`, steps })
    showToast(`Recipe saved with ${steps.length} step.`)
  }

  if (!original) {
    return (
      <div className="flex h-full items-center justify-center p-6 text-xs text-muted-foreground">
        Load a source image or select a tray asset to compare algorithms side by side.
      </div>
    )
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-border bg-card px-3 py-2">
        <Columns3 className="size-4 text-primary" />
        <div className="min-w-0">
          <div className="truncate text-xs font-semibold">Comparison Lab</div>
          <div className="truncate text-[10px] text-muted-foreground">
            {srcName} | {original.width} x {original.height} | {candidates.length} variants on the same asset
          </div>
        </div>
        <Button type="button" size="sm" className="ml-auto h-7 gap-1.5 text-[11px]" disabled={busy} onClick={() => void run()}>
          <Play className="size-3.5" />
          {busy ? "Running..." : result ? "Run comparison again" : "Run comparison"}
        </Button>
      </div>

      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
        {result ? (
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-4" data-testid="comparison-grid">
            {result.runs.map((item) => {
              const active = item.candidate.id === selectedId
              return (
                <button
                  key={item.candidate.id}
                  type="button"
                  disabled={!item.ok || !item.image}
                  onClick={() => item.ok && item.image && setSelectedId(item.candidate.id)}
                  className={cn(
                    "flex min-w-0 flex-col gap-1.5 rounded-xl border p-2 text-left transition-colors",
                    active ? "border-primary bg-primary/10" : "border-border bg-card hover:bg-muted/40",
                    (!item.ok || !item.image) && "opacity-60",
                  )}
                  aria-pressed={active}
                >
                  <div className="flex items-center gap-1.5">
                    <span className="min-w-0 truncate text-[11px] font-semibold">{item.candidate.label}</span>
                    <span className="ml-auto shrink-0 rounded border border-border px-1 py-0.5 font-mono text-[9px] text-muted-foreground">{item.candidate.op}</span>
                  </div>
                  {item.image ? (
                    <ResultCanvas image={item.image} />
                  ) : (
                    <div className="flex h-24 items-center justify-center rounded-md border border-dashed border-border text-[10px] text-muted-foreground">
                      {item.error ?? item.note ?? "No output"}
                    </div>
                  )}
                  <div className="rounded-md border border-border bg-background px-1.5 py-1 font-mono text-[10px] text-muted-foreground break-words">
                    {Object.keys(item.candidate.params).length === 0
                      ? "parameters: {}"
                      : Object.entries(item.candidate.params)
                          .map(([key, value]) => `${key}=${String(value)}`)
                          .join(" ")}
                  </div>
                  <div className="grid grid-cols-2 gap-x-2 gap-y-0.5 font-mono text-[10px] text-muted-foreground">
                    <span>time {item.elapsedMs.toFixed(1)} ms</span>
                    <span>{item.metrics.width} x {item.metrics.height}</span>
                    <span>PSNR {formatMetric(item.metrics.psnr)} dB</span>
                    <span>SSIM {item.metrics.ssim.toFixed(4)}</span>
                    <span>changed {(item.metrics.changedRatio * 100).toFixed(1)}%</span>
                    <span>mean luma {item.metrics.meanLuma.toFixed(1)}</span>
                    <span>edges {(item.metrics.edgeDensity * 100).toFixed(2)}%</span>
                    <span>luma std {item.metrics.lumaStd.toFixed(1)}</span>
                  </div>
                  {item.note ? <div className="text-[10px] text-muted-foreground">{item.note}</div> : null}
                  {item.error ? <div className="text-[10px] text-destructive">{item.error}</div> : null}
                  {item.ok === false ? <div className="text-[10px] text-destructive">No client engine applied this variant.</div> : null}
                </button>
              )
            })}
          </div>
        ) : (
          <div className="rounded-xl border border-dashed border-border p-6 text-center text-xs text-muted-foreground">
            Run the comparison to apply {candidates.length} algorithms and parameter variations to {srcName}. Each result reports parameters, elapsed time and metrics.
          </div>
        )}
      </div>

      <div className="flex shrink-0 flex-wrap items-center gap-2 border-t border-border bg-card px-3 py-2">
        <span className="min-w-0 truncate text-[11px] text-muted-foreground">
          Selected: {selected ? selected.candidate.label : "none (run and pick a variant)"}
        </span>
        <div className="ml-auto flex gap-1.5">
          <Button type="button" size="sm" variant="outline" className="h-7 gap-1.5 text-[11px]" disabled={!selected?.image} onClick={() => void pinSelected()}>
            <Pin className="size-3.5" />
            Send selected to Asset Tray
          </Button>
          <Button type="button" size="sm" variant="outline" className="h-7 gap-1.5 text-[11px]" disabled={!selected} onClick={saveSelectedRecipe}>
            <Save className="size-3.5" />
            Save selected as Recipe
          </Button>
        </div>
      </div>
    </div>
  )
}
