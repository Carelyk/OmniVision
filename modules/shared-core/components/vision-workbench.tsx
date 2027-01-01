"use client"

import * as React from "react"
import { ArrowRight, Camera, Code2, Columns3, Download, ImageUp, Play, Pin, Radio, RotateCcw, Save, Send } from "lucide-react"
import { Button } from "@/modules/shared-core/components/ui/button"
import { Input } from "@/modules/shared-core/components/ui/input"
import { CodeExporterHost } from "@/modules/shared-core/components/code-exporter"
import { ComparisonLab } from "@/modules/shared-core/components/comparison-lab"
import { addAsset, getAsset, openCodeExport, openLive, sendToSegment, showToast, saveRecipe, useStudio } from "@/modules/shared-core/state/studio-store"
import { applyVisionOp } from "@/modules/shared-core/lib/vision-ops"
import { runVisionWorker } from "@/modules/shared-core/lib/vision-worker-bridge"
import { blobToImageData, imageDataToBlob, downloadBlob } from "@/modules/shared-core/lib/image-io"
import { computePost } from "@/modules/shared-core/lib/compute-bridge"
import { reportLatency } from "@/modules/shared-core/lib/perf-profiler"
import { colorHover } from "@/modules/shared-core/lib/color"
import { SEGMENTS } from "@/modules/shared-core/registry/segments"
import type { SegmentId } from "@/modules/shared-core/lib/types"
import { cn } from "@/modules/shared-core/lib/utils"
import { IsolatedCanvasViewport } from "@/modules/shared-core/components/isolated-canvas-viewport"
import { SegmentBadge } from "@/modules/shared-core/components/segment-icon"

export interface ParamSpec {
  key: string
  label: string
  kind: "number" | "select"
  min?: number
  max?: number
  step?: number
  options?: Array<{ value: string; label: string }>
  default: number | string
}

export interface OpSpec {
  op: string
  label: string
  group?: string
  server?: boolean
  params?: ParamSpec[]
}

interface Step {
  id: string
  op: string
  label: string
  params: Record<string, unknown>
  enabled: boolean
}

interface Props {
  segment: SegmentId
  title: string
  subtitle: string
  ops: OpSpec[]
  suggested?: Array<{ label: string; segment: SegmentId }>
}

function pngName(op: string) {
  return `${op}-result.png`
}

export function VisionWorkbench({ segment, title, subtitle, ops, suggested = [] }: Props) {
  const activeId = useStudio((s) => s.activeAssetId)
  const incoming = useStudio((s) => s.incoming)
  const [opId, setOpId] = React.useState(ops[0]?.op ?? "")
  const [params, setParams] = React.useState<Record<string, unknown>>(() => {
    const init: Record<string, unknown> = {}
    for (const p of ops[0]?.params ?? []) init[p.key] = p.default
    return init
  })
  const [original, setOriginal] = React.useState<{ width: number; height: number; data: Uint8ClampedArray } | null>(null)
  const [result, setResult] = React.useState<{ width: number; height: number; data: Uint8ClampedArray } | null>(null)
  const [split, setSplit] = React.useState(50)
  const [onion, setOnion] = React.useState(false)
  const [steps, setSteps] = React.useState<Step[]>([])
  const [note, setNote] = React.useState<string | null>(null)
  const [busy, setBusy] = React.useState(false)
  const [recipeName, setRecipeName] = React.useState("")
  const [probe, setProbe] = React.useState<{ x: number; y: number; rgba: number[]; hex: string; lab: string; hu: number; matrix: number[] } | null>(null)
  const [serverNote, setServerNote] = React.useState<string | null>(null)
  const [srcName, setSrcName] = React.useState("upload.png")
  const [sourceAssetId, setSourceAssetId] = React.useState<string | null>(null)
  const [viewMode, setViewMode] = React.useState<"workbench" | "comparison">("workbench")
  const [lastApplied, setLastApplied] = React.useState<{
    op: string
    label: string
    params: Record<string, unknown>
    modelVersion?: string
  } | null>(null)
  const canvasRef = React.useRef<HTMLCanvasElement | null>(null)
  const fileRef = React.useRef<HTMLInputElement | null>(null)

  const canCompare = segment === "seg-02-tone-frequency" || segment === "seg-03-features-seg"
  const currentOp = React.useMemo(() => ops.find((o) => o.op === opId) ?? ops[0], [ops, opId])

  React.useEffect(() => {
    let alive = true
    const asset = getAsset(activeId)
    if (!asset) return
    blobToImageData(asset.blob)
      .then((img) => {
        if (!alive) return
        setOriginal({
          width: img.width,
          height: img.height,
          data: new Uint8ClampedArray(img.data),
        })
        setResult({
          width: img.width,
          height: img.height,
          data: new Uint8ClampedArray(img.data),
        })
        setSrcName(asset.name)
        setSourceAssetId(asset.id)
        setLastApplied(null)
        setSteps([])
        setNote(null)
      })
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [activeId, incoming?.nonce])

  const pickOp = (op: OpSpec) => {
    setOpId(op.op)
    const next: Record<string, unknown> = {}
    for (const p of op.params ?? []) next[p.key] = p.default
    setParams(next)
  }

  const loadFile = React.useCallback(async (file: File) => {
    try {
      const img = await blobToImageData(file)
      const raw = { width: img.width, height: img.height, data: new Uint8ClampedArray(img.data) }
      setOriginal(raw)
      setResult(raw)
      setSrcName(file.name)
      setSteps([])
      setNote(null)
      setLastApplied(null)
      const asset = addAsset({ name: file.name, kind: "image", mime: file.type || "image/png", blob: file, width: img.width, height: img.height, source: segment })
      setSourceAssetId(asset.id)
    } catch {
      showToast("Could not decode that file as an image.")
    }
  }, [segment])

  const fetchSigned = React.useCallback(
    async (
      path: string,
      image: { width: number; height: number; data: Uint8ClampedArray },
      op: string,
      used: Record<string, unknown>,
    ) => {
      try {
        const blob = await imageDataToBlob(image)
        const b64 = await blobToBase64(blob)
        const body =
          path === "/api/domain/ops"
            ? { image_b64: b64, op, params: used }
            : { image_b64: b64, params: { op, ...used } }
        const res = await computePost<{ image_b64?: string; note?: string }>(path, body)
        if (!res.ok) {
          setServerNote(res.error)
          return null
        }
        if (!res.data.image_b64) {
          setServerNote(res.data.note ?? "Engine returned a text-only result.")
          return null
        }
        const img = await blobToImageData(await (await fetch(`data:image/png;base64,${res.data.image_b64}`)).blob())
        return { image: { width: img.width, height: img.height, data: new Uint8ClampedArray(img.data) }, note: res.data.note }
      } catch (error) {
        setServerNote(error instanceof Error ? error.message : String(error))
        return null
      }
    },
    [],
  )

  const run = React.useCallback(
    async (extra?: { op: string; params: Record<string, unknown> }) => {
      if (!result || !currentOp) return
      setBusy(true)
      setServerNote(null)
      const op = extra?.op ?? currentOp.op
      const used = extra?.params ?? params
      let next: { width: number; height: number; data: Uint8ClampedArray } | null = null
      let noteText: string | null = null
      const viaServer = currentOp.server === true
      const startedAt = performance.now()
      let usedServer = false
      if (viaServer) {
        const resp = await fetchSigned(segment === "seg-05-motion-3d-domain" ? "/api/domain/ops" : "/api/vision/ops", result, op, used)
        if (resp) {
          next = resp.image
          noteText = resp.note ?? `${op} ran on the local Python engine.`
          usedServer = true
        }
      }
      if (!next) {
        const fromWorker = await runVisionWorker(result, op, used)
        if (fromWorker) {
          next = fromWorker.image
          noteText = fromWorker.note ?? `${op} ran in the vision Web Worker.`
        }
      }
      if (!next) {
        const out = applyVisionOp(result, op, used)
        next = out.image
        noteText = out.note ?? (out.applied ? null : `No client engine for "${op}". The local Python engine is required.`)
      }
      reportLatency(performance.now() - startedAt, usedServer)
      setResult(next as { width: number; height: number; data: Uint8ClampedArray })
      setNote(noteText)
      if (!noteText?.startsWith("No client engine")) {
        setLastApplied({
          op,
          label: currentOp.label,
          params: { ...used },
          modelVersion: usedServer ? "local-python-engine" : "client-vision-worker",
        })
      }
      if (!extra && !noteText?.startsWith("No client engine")) {
        setSteps((prev) => [
          ...prev,
          { id: `${op}-${Date.now()}`, op, label: currentOp.label, params: { ...used }, enabled: true },
        ])
      }
      setBusy(false)
    },
    [currentOp, fetchSigned, params, result, segment],
  )

  const runPipeline = React.useCallback(async () => {
    if (!original || steps.length === 0) return
    setBusy(true)
    setServerNote(null)
    let current: { width: number; height: number; data: Uint8ClampedArray } = {
      width: original.width,
      height: original.height,
      data: new Uint8ClampedArray(original.data),
    }
    let lastNote: string | null = null
    for (const step of steps) {
      if (!step.enabled) continue
      const fromWorker = await runVisionWorker(current, step.op, step.params)
      if (fromWorker) {
        current = fromWorker.image
        lastNote = fromWorker.note ?? null
        continue
      }
      const out = applyVisionOp(current, step.op, step.params)
      if (out.applied) {
        current = out.image
        lastNote = out.note ?? null
      } else {
        lastNote = out.note ?? `Step "${step.label}" has no client engine and was skipped.`
      }
    }
    setResult(current)
    setNote(lastNote)
    setLastApplied({
      op: "pipeline",
      label: `Pipeline (${steps.filter((s) => s.enabled).length} steps)`,
      params: { steps: steps.filter((s) => s.enabled).map((s) => ({ op: s.op, params: s.params })) },
      modelVersion: "client-vision-worker",
    })
    setBusy(false)
  }, [original, steps])

  React.useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || !original) return
    const current = result ?? original
    const w = current.width
    const h = current.height
    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext("2d", { willReadFrequently: true })
    if (!ctx) return
    const data = current.data
    const expected = w * h * 4
    const bytes = data.length === expected ? new Uint8ClampedArray(data) : new Uint8ClampedArray(expected)
    if (data.length === expected) {
      bytes.set(data)
    } else {
      bytes.set(data.subarray(0, Math.min(data.length, expected)))
    }
    const a = new ImageData(bytes, w, h)
    ctx.putImageData(a, 0, 0)
    if (result && original && (split !== 50 || onion)) {
      const ow = original.width
      const oh = original.height
      const odata = original.data
      const oexpected = ow * oh * 4
      const obytes = odata.length === oexpected ? new Uint8ClampedArray(odata) : new Uint8ClampedArray(oexpected)
      if (odata.length === oexpected) obytes.set(odata)
      else obytes.set(odata.subarray(0, Math.min(odata.length, oexpected)))
      const b = new ImageData(obytes, ow, oh)
      if (onion) {
        ctx.globalAlpha = 0.5
        ctx.putImageData(b, 0, 0)
        ctx.globalAlpha = 1
      } else {
        ctx.putImageData(b, 0, 0, 0, 0, Math.round((w * split) / 100), h)
      }
    }
  }, [original, result, split, onion])

  const onHover = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current
    if (!canvas || !original) return
    const rect = canvas.getBoundingClientRect()
    const x = Math.min(original.width - 1, Math.max(0, Math.floor(((e.clientX - rect.left) / rect.width) * original.width)))
    const y = Math.min(original.height - 1, Math.max(0, Math.floor(((e.clientY - rect.top) / rect.height) * original.height)))
    const src = result ?? original
    const i = (y * src.width + x) * 4
    const r = src.data[i], g = src.data[i + 1], b = src.data[i + 2]
    const matrix: number[] = []
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const nx = Math.min(src.width - 1, Math.max(0, x + dx))
        const ny = Math.min(src.height - 1, Math.max(0, y + dy))
        const p = (ny * src.width + nx) * 4
        matrix.push(Math.round(0.2126 * src.data[p] + 0.7152 * src.data[p + 1] + 0.0722 * src.data[p + 2]))
      }
    }
    const c = colorHover(r, g, b)
    setProbe({ x, y, rgba: [r, g, b, src.data[i + 3]], hex: c.hex, lab: c.lab, hu: c.hu, matrix })
  }

  const pushToTray = async () => {
    if (!result) return
    const blob = await imageDataToBlob(result)
    const details = lastApplied ?? { op: currentOp?.op ?? "copy", label: currentOp?.label ?? "Pinned result", params: { ...params } }
    addAsset({
      name: pngName(lastApplied?.op ?? currentOp?.op ?? "result"),
      kind: "image",
      mime: "image/png",
      blob,
      width: result.width,
      height: result.height,
      source: segment,
      provenance: {
        op: details.op,
        label: details.label,
        params: details.params,
        inputs: sourceAssetId ? [sourceAssetId] : [],
        inputNames: [srcName],
        modelVersion: details.modelVersion,
      },
    })
    showToast("Pinned to Universal Asset Tray with provenance.")
  }

  const download = async () => {
    if (!result) return
    const blob = await imageDataToBlob(result)
    downloadBlob(blob, pngName(currentOp?.op ?? "result"))
  }

  const histogram = React.useMemo(() => {
    const src = result ?? original
    if (!src) return null
    const bins = new Array(64).fill(0)
    for (let i = 0; i < src.data.length; i += 4) {
      const lum = Math.round(0.2126 * src.data[i] + 0.7152 * src.data[i + 1] + 0.0722 * src.data[i + 2])
      bins[Math.min(63, Math.floor(lum / 4))]++
    }
    return bins
  }, [result, original])

  const metrics = React.useMemo(() => {
    if (!original || !result || original === result) return null
    const n = Math.min(original.data.length, result.data.length)
    let mse = 0
    let count = 0
    for (let i = 0; i < n; i += 4) {
      for (let c = 0; c < 3; c++) {
        const d = (original.data[i + c] - result.data[i + c]) / 255
        mse += d * d
        count++
      }
    }
    mse = count ? mse / count : 0
    const psnr = mse === 0 ? Infinity : 10 * Math.log10(1 / mse)
    let muA = 0
    let muB = 0
    let samples = 0
    for (let i = 0; i < n; i += 16) {
      muA += original.data[i] * 0.2126 + original.data[i + 1] * 0.7152 + original.data[i + 2] * 0.0722
      muB += result.data[i] * 0.2126 + result.data[i + 1] * 0.7152 + result.data[i + 2] * 0.0722
      samples++
    }
    muA = samples ? muA / samples : 0
    muB = samples ? muB / samples : 0
    let varA = 0
    let varB = 0
    let cov = 0
    for (let i = 0; i < n; i += 16) {
      const a = original.data[i] * 0.2126 + original.data[i + 1] * 0.7152 + original.data[i + 2] * 0.0722 - muA
      const b = result.data[i] * 0.2126 + result.data[i + 1] * 0.7152 + result.data[i + 2] * 0.0722 - muB
      varA += a * a
      varB += b * b
      cov += a * b
    }
    const c1 = (0.01 * 255) ** 2
    const c2 = (0.03 * 255) ** 2
    const ssim = samples
      ? ((2 * muA * muB + c1) * (2 * (cov / samples) + c2)) /
        ((muA * muA + muB * muB + c1) * (varA / samples + varB / samples + c2))
      : 0
    return { psnr, ssim }
  }, [original, result])

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col">
      <div className="flex h-12 shrink-0 items-center gap-2 border-b border-border bg-card px-3">
        <SegmentBadge segment={segment} />
        <div className="min-w-0">
          <div className="truncate text-sm font-semibold tracking-tight">{title}</div>
          <div className="truncate text-[10px] text-muted-foreground">{subtitle}</div>
        </div>
        <div className="ml-auto flex shrink-0 items-center gap-1.5">
          {canCompare ? (
            <nav className="flex items-center gap-0.5 rounded-lg border border-border bg-muted/40 p-0.5" aria-label="Studio view">
              <button
                type="button"
                aria-pressed={viewMode === "workbench"}
                onClick={() => setViewMode("workbench")}
                className={cn(
                  "rounded-md px-2 py-1 text-[11px] font-medium transition-colors",
                  viewMode === "workbench" ? "bg-background text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground",
                )}
              >
                Workbench
              </button>
              <button
                type="button"
                aria-pressed={viewMode === "comparison"}
                onClick={() => setViewMode("comparison")}
                data-testid="comparison-lab-tab"
                className={cn(
                  "flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition-colors",
                  viewMode === "comparison" ? "bg-background text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground",
                )}
              >
                <Columns3 className="size-3" />
                Comparison Lab
              </button>
            </nav>
          ) : null}
          {segment === "seg-05-motion-3d-domain" ? (
            <Button type="button" size="sm" variant="outline" onClick={() => openLive(true)} className="h-7 gap-1 text-[11px]" title="Webcam or screen capture routed to live optical flow tracking">
              <Radio className="size-3" />
              Live Motion
            </Button>
          ) : null}
          {suggested.map((s) => (
            <Button key={s.label} type="button" size="sm" variant="outline" onClick={() => sendToSegment(s.segment, activeId)} className="h-7 gap-1 text-[11px]">
              {s.label}
              <ArrowRight className="size-3" />
            </Button>
          ))}
        </div>
      </div>

      {canCompare && viewMode === "comparison" ? (
        <div className="flex min-h-0 flex-1 flex-col">
          <ComparisonLab segment={segment} original={original} srcName={srcName} sourceAssetId={sourceAssetId} />
        </div>
      ) : (
      <div className="flex min-h-0 flex-1">
        <aside className="flex w-[340px] shrink-0 flex-col gap-3 overflow-y-auto border-r border-border bg-card p-3">
          <div>
            <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Source</div>
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0]
                if (file) void loadFile(file)
                e.target.value = ""
              }}
            />
            <Button type="button" variant="outline" size="sm" className="w-full gap-1.5" onClick={() => fileRef.current?.click()}>
              <ImageUp className="size-4" />
              {original ? `Replace (${srcName})` : "Load image"}
            </Button>
            {activeId ? <div className="mt-1 truncate text-[10px] text-muted-foreground">Tray asset: {getAsset(activeId)?.name}</div> : null}
          </div>

          <div>
            <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Operation ({ops.length})</div>
            <div className="max-h-56 space-y-1 overflow-y-auto rounded-lg border border-border bg-muted/20 p-1.5">
              {ops.map((op, idx) => (
                <button
                  key={`${op.op}-${idx}`}
                  type="button"
                  onClick={() => pickOp(op)}
                  className={cn(
                    "block w-full rounded-md px-2 py-1 text-left text-[11px] transition-colors",
                    op.op === opId ? "bg-primary/15 text-foreground" : "text-muted-foreground hover:bg-muted/60 hover:text-foreground",
                  )}
                >
                  {op.label}
                </button>
              ))}
            </div>
          </div>

          {currentOp?.params?.length ? (
            <div>
              <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Parameters</div>
              <div className="space-y-2">
                {currentOp.params.map((p) => (
                  <label key={p.key} className="block space-y-1">
                    <span className="flex items-center justify-between text-[11px] text-muted-foreground">
                      {p.label}
                      {p.kind === "number" ? <span className="font-mono text-foreground">{String(params[p.key] ?? p.default)}</span> : null}
                    </span>
                    {p.kind === "number" ? (
                      <input
                        type="range"
                        min={p.min ?? 0}
                        max={p.max ?? 100}
                        step={p.step ?? 1}
                        value={Number(params[p.key] ?? p.default)}
                        onChange={(e) => setParams((prev) => ({ ...prev, [p.key]: Number(e.target.value) }))}
                        className="w-full accent-primary"
                      />
                    ) : (
                      <select
                        value={String(params[p.key] ?? p.default)}
                        onChange={(e) => setParams((prev) => ({ ...prev, [p.key]: e.target.value }))}
                        className="h-8 w-full rounded-md border border-border bg-background px-2 text-xs"
                      >
                        {(p.options ?? []).map((o) => (
                          <option key={o.value} value={o.value}>{o.label}</option>
                        ))}
                      </select>
                    )}
                  </label>
                ))}
              </div>
            </div>
          ) : null}

          <div className="flex gap-1.5">
            <Button type="button" size="sm" className="flex-1 gap-1.5" disabled={!result || busy} onClick={() => void run()}>
              <Play className="size-4" />
              {busy ? "Running..." : "Apply"}
            </Button>
            <Button type="button" size="sm" variant="outline" disabled={!original} onClick={() => { setResult(original); setSteps([]); setNote(null) }}>
              <RotateCcw className="size-4" />
            </Button>
          </div>
          {note ? <div className="rounded-md border border-border bg-muted/30 px-2 py-1.5 text-[10px] text-muted-foreground">{note}</div> : null}
          {serverNote ? <div className="rounded-md border border-destructive/40 bg-destructive/10 px-2 py-1.5 text-[10px] text-destructive">Engine note: {serverNote}</div> : null}

          <div>
            <div className="mb-1.5 flex items-center justify-between text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
              <span>Pipeline {steps.length ? `(${steps.length})` : ""}</span>
              {steps.length ? (
                <button type="button" className="rounded border border-border px-1.5 py-0.5 text-[10px] font-medium text-foreground hover:bg-muted" disabled={busy || !original} onClick={() => void runPipeline()}>
                  Run graph
                </button>
              ) : null}
            </div>
            {steps.length === 0 ? (
              <div className="text-[10px] text-muted-foreground">No steps yet. Apply an operation to build the graph.</div>
            ) : (
              <>
                <div className="mb-1.5 flex items-center gap-1 overflow-x-auto rounded-lg border border-border bg-muted/20 p-1.5">
                  <span className="shrink-0 rounded border border-primary/40 bg-primary/10 px-1.5 py-1 text-[10px] font-medium">Input</span>
                  {steps.map((s) => (
                    <React.Fragment key={s.id}>
                      <ArrowRight className="size-3 shrink-0 text-muted-foreground" />
                      <button
                        type="button"
                        title={s.enabled ? "Click to bypass" : "Click to enable"}
                        onClick={() => setSteps((prev) => prev.map((x) => (x.id === s.id ? { ...x, enabled: !x.enabled } : x)))}
                        className={cn(
                          "shrink-0 rounded border px-1.5 py-1 text-[10px] font-medium transition-colors",
                          s.enabled ? "border-border bg-card text-foreground" : "border-dashed border-border bg-muted/40 text-muted-foreground line-through",
                        )}
                      >
                        {s.label}
                      </button>
                    </React.Fragment>
                  ))}
                  <ArrowRight className="size-3 shrink-0 text-muted-foreground" />
                  <span className="shrink-0 rounded border border-primary/40 bg-primary/10 px-1.5 py-1 text-[10px] font-medium">Output</span>
                </div>
                <div className="space-y-1">
                  {steps.map((s) => (
                    <div key={s.id} className="flex items-center justify-between gap-1 rounded-md border border-border bg-muted/20 px-2 py-1 text-[11px]">
                      <span className="truncate">{s.label}</span>
                      <button
                        type="button"
                        className={cn("rounded px-1 text-[10px]", s.enabled ? "bg-primary/20 text-foreground" : "bg-muted text-muted-foreground")}
                        onClick={() => setSteps((prev) => prev.map((x) => (x.id === s.id ? { ...x, enabled: !x.enabled } : x)))}
                      >
                        {s.enabled ? "on" : "bypass"}
                      </button>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>

          <div className="space-y-1.5">
            <div className="flex gap-1.5">
              <Input value={recipeName} onChange={(e) => setRecipeName(e.target.value)} placeholder="Recipe name" className="h-8 text-xs" />
              <Button type="button" size="sm" variant="outline" disabled={!steps.length || !recipeName.trim()} onClick={() => { saveRecipe({ name: recipeName.trim(), steps: steps.map((s) => ({ segment, op: s.op, params: s.params })) }); showToast(`Recipe "${recipeName.trim()}" saved.`); setRecipeName("") }}>
                <Save className="size-4" />
              </Button>
            </div>
            <div className="flex gap-1.5">
              <Button type="button" size="sm" variant="outline" className="flex-1 gap-1.5" disabled={!result} onClick={() => void pushToTray()}>
                <Pin className="size-3.5" />
                Pin to Tray
              </Button>
              <Button type="button" size="sm" variant="outline" className="flex-1 gap-1.5" disabled={!result} onClick={() => openCodeExport({ segment, ops: steps.map((s) => ({ segment, op: s.op, params: s.params })) })}>
                <Code2 className="size-3.5" />
                Export Code
              </Button>
            </div>
            <Button type="button" size="sm" variant="outline" className="w-full gap-1.5" disabled={!result} onClick={() => void download()}>
              <Download className="size-3.5" />
              Download PNG
            </Button>
          </div>
        </aside>

        <section className="flex min-w-0 flex-1 flex-col bg-background">
          <div className="flex h-10 shrink-0 items-center gap-3 border-b border-border px-3 text-[11px] text-muted-foreground">
            <span>Split</span>
            <input type="range" min={0} max={100} value={split} onChange={(e) => setSplit(Number(e.target.value))} className="w-32 accent-primary" />
            <label className="flex items-center gap-1">
              <input type="checkbox" checked={onion} onChange={(e) => setOnion(e.target.checked)} />
              Onion skin
            </label>
            <span className="ml-auto font-mono">{original ? `${original.width} x ${original.height}` : "no image"}</span>
          </div>

          <IsolatedCanvasViewport
            contentWidth={original?.width}
            contentHeight={original?.height}
            resetKey={`${activeId ?? "none"}-${original?.width ?? 0}x${original?.height ?? 0}`}
          >
            {original ? (
              <canvas
                ref={canvasRef}
                onMouseMove={onHover}
                onMouseLeave={() => setProbe(null)}
                className="block cursor-crosshair rounded-xl border border-border shadow-xs"
                style={{ imageRendering: "pixelated" }}
              />
            ) : (
              <div className="flex flex-col items-center gap-2 px-6 text-center text-xs text-muted-foreground">
                <div className="flex size-14 items-center justify-center rounded-xl border border-border bg-card text-primary shadow-xs">
                  <Camera className="size-5" />
                </div>
                <p className="text-sm font-medium text-foreground">Load an image</p>
                <p className="text-xs text-muted-foreground">Paste with Ctrl+V, drop a file, or select a tray asset.</p>
              </div>
            )}
          </IsolatedCanvasViewport>

          <div className="grid shrink-0 grid-cols-[minmax(0,1fr)_150px_minmax(0,260px)_168px] items-stretch gap-3 border-t border-border bg-card px-3 py-2">
            <div className="min-w-0">
              <div className="mb-1 truncate text-[10px] uppercase tracking-wide text-muted-foreground">Luminance histogram</div>
              <div className="flex h-12 items-end gap-px">
                {histogram ? histogram.map((v, i) => {
                  const max = Math.max(1, ...histogram)
                  return <div key={i} className="min-w-0 flex-1 bg-primary/70" style={{ height: `${(v / max) * 100}%` }} />
                }) : <span className="text-[10px] text-muted-foreground">No data</span>}
              </div>
            </div>
            <div className="min-w-0 border-l border-border pl-3 font-mono text-[10px] leading-5">
              <div className="mb-1 truncate font-sans uppercase tracking-wide text-muted-foreground">Metrics</div>
              {metrics ? (
                <>
                  <div className="truncate">PSNR {(metrics.psnr === Infinity ? "inf" : metrics.psnr.toFixed(2))} dB</div>
                  <div className="truncate">SSIM {metrics.ssim.toFixed(4)}</div>
                </>
              ) : (
                <div className="truncate text-muted-foreground">Apply an op to compare</div>
              )}
            </div>
            <div className="min-w-0 border-l border-border pl-3 font-mono text-[10px] leading-5 text-muted-foreground">
              {probe ? (
                <>
                  <div className="truncate" title={`X ${probe.x} Y ${probe.y} | ${probe.hex}`}>X {probe.x} Y {probe.y} | {probe.hex}</div>
                  <div className="truncate">RGB {probe.rgba.slice(0, 3).join(",")} | HU {probe.hu}</div>
                  <div className="truncate" title={probe.lab}>LAB {probe.lab}</div>
                  <div className="truncate" title={probe.matrix.join(" ")}>3x3 [{probe.matrix.join(" ")}]</div>
                </>
              ) : (
                <div className="truncate">Hover the canvas to probe pixels.</div>
              )}
            </div>
            <div className="min-w-0 border-l border-border pl-3">
              <div className="mb-1 truncate text-[10px] uppercase tracking-wide text-muted-foreground">Send to segment</div>
              <div className="grid grid-cols-2 gap-1">
                {SEGMENTS.filter((s) => s.id !== segment).slice(0, 6).map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    disabled={!activeId}
                    onClick={() => sendToSegment(s.id, activeId)}
                    className="flex min-w-0 items-center gap-1 rounded-md border border-border bg-muted/30 px-1.5 py-0.5 text-[10px] text-muted-foreground hover:text-foreground disabled:opacity-40"
                  >
                    <Send className="size-2.5 shrink-0" />
                    <span className="truncate">{s.short}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </section>
      </div>
      )}

      <CodeExporterHost />
    </div>
  )
}

async function blobToBase64(blob: Blob): Promise<string> {
  const buf = await blob.arrayBuffer()
  let binary = ""
  const bytes = new Uint8Array(buf)
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  }
  return btoa(binary)
}
