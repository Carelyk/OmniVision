"use client"

import * as React from "react"
import { Crosshair, Download, Film, Plus, RefreshCw, Send, Trash2, Upload } from "lucide-react"
import { Button } from "@/modules/shared-core/components/ui/button"
import { downloadBlob } from "@/modules/shared-core/lib/image-io"
import {
  addManualBox,
  applyBoxCorrection,
  emptyProject,
  exportAnnotationsCsv,
  exportAnnotationsJson,
  removeBox,
  sanitizeAnnotationProject,
  trackBoxesAcrossFrames,
  trackIds,
  type AnnotationFrame,
  type FrameAnnotationProject,
  type TrackBox,
} from "@/modules/shared-core/lib/frame-annotations"
import { addAsset, setAnnotationProject, showToast, useStudio } from "@/modules/shared-core/state/studio-store"
import { cn } from "@/modules/shared-core/lib/utils"

const WORKING_MAX_SIDE = 480
const MAX_VIDEO_FRAMES = 24

interface ExtractedFrames {
  width: number
  height: number
  grays: Uint8Array[]
  imageDataUrls: string[]
}

function lumaFromCanvas(canvas: HTMLCanvasElement): { gray: Uint8Array; dataUrl: string } {
  const ctx = canvas.getContext("2d")
  if (!ctx) throw new Error("Canvas 2D context is unavailable.")
  const { width, height } = canvas
  const data = ctx.getImageData(0, 0, width, height).data
  const gray = new Uint8Array(width * height)
  for (let i = 0, p = 0; p < gray.length; p++, i += 4) {
    gray[p] = Math.round(0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2])
  }
  return { gray, dataUrl: canvas.toDataURL("image/jpeg", 0.75) }
}

function drawScaled(source: CanvasImageSource, sourceW: number, sourceH: number): HTMLCanvasElement {
  const scale = Math.min(1, WORKING_MAX_SIDE / Math.max(1, sourceW, sourceH))
  const canvas = document.createElement("canvas")
  canvas.width = Math.max(1, Math.round(sourceW * scale))
  canvas.height = Math.max(1, Math.round(sourceH * scale))
  const ctx = canvas.getContext("2d")
  if (!ctx) throw new Error("Canvas 2D context is unavailable.")
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height)
  return canvas
}

async function extractImageFrames(blob: Blob): Promise<ExtractedFrames> {
  const bitmap = await createImageBitmap(blob)
  try {
    const canvas = drawScaled(bitmap, bitmap.width, bitmap.height)
    const { gray, dataUrl } = lumaFromCanvas(canvas)
    return { width: canvas.width, height: canvas.height, grays: [gray], imageDataUrls: [dataUrl] }
  } finally {
    bitmap.close()
  }
}

function waitForEvent(target: HTMLVideoElement, event: string, timeoutMs = 8000): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const timer = window.setTimeout(() => {
      cleanup()
      reject(new Error(`Video did not fire "${event}" within ${timeoutMs} ms.`))
    }, timeoutMs)
    const onEvent = () => {
      cleanup()
      resolve()
    }
    const onError = () => {
      cleanup()
      reject(new Error("The browser could not decode this video format."))
    }
    const cleanup = () => {
      window.clearTimeout(timer)
      target.removeEventListener(event, onEvent)
      target.removeEventListener("error", onError)
    }
    target.addEventListener(event, onEvent)
    target.addEventListener("error", onError)
  })
}

async function extractVideoFrames(blob: Blob, fps: number): Promise<ExtractedFrames> {
  const url = URL.createObjectURL(blob)
  const video = document.createElement("video")
  video.muted = true
  video.playsInline = true
  video.preload = "auto"
  video.src = url
  try {
    if (video.readyState < 1) await waitForEvent(video, "loadedmetadata", 12000)
    const duration = video.duration
    if (!Number.isFinite(duration) || duration <= 0) {
      throw new Error("Video duration is unknown; frame extraction is not possible for this file.")
    }
    if (!video.videoWidth || !video.videoHeight) {
      throw new Error("Video reports no frame dimensions.")
    }
    const total = Math.min(MAX_VIDEO_FRAMES, Math.max(1, Math.floor(duration * fps)))
    const scale = Math.min(1, WORKING_MAX_SIDE / Math.max(video.videoWidth, video.videoHeight))
    const width = Math.max(1, Math.round(video.videoWidth * scale))
    const height = Math.max(1, Math.round(video.videoHeight * scale))
    const canvas = document.createElement("canvas")
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext("2d")
    if (!ctx) throw new Error("Canvas 2D context is unavailable.")
    const grays: Uint8Array[] = []
    const imageDataUrls: string[] = []
    for (let i = 0; i < total; i++) {
      const time = Math.min(Math.max(0, duration - 0.02), i / fps)
      video.currentTime = time
      await waitForEvent(video, "seeked")
      ctx.drawImage(video, 0, 0, width, height)
      const { gray, dataUrl } = lumaFromCanvas(canvas)
      grays.push(gray)
      imageDataUrls.push(dataUrl)
    }
    return { width, height, grays, imageDataUrls }
  } finally {
    video.removeAttribute("src")
    video.load()
    URL.revokeObjectURL(url)
  }
}

function formatTimeMs(frameIndex: number, fps: number): number {
  return fps > 0 ? Math.round((frameIndex / fps) * 1000) : 0
}

interface DraftBox {
  trackId: string
  label: string
  x: number
  y: number
  w: number
  h: number
}

function getFrame(project: FrameAnnotationProject | null, frameIndex: number): AnnotationFrame | null {
  return project?.frames.find((frame) => frame.frameIndex === frameIndex) ?? null
}

export function FrameAnnotationPanel({ className }: { className?: string }) {
  const project = useStudio((s) => s.annotationProject)
  const tray = useStudio((s) => s.tray)
  const activeAssetId = useStudio((s) => s.activeAssetId)
  const imageAssets = React.useMemo(
    () => tray.filter((asset) => asset.kind === "image" || asset.kind === "video"),
    [tray],
  )
  const [sourceAssetId, setSourceAssetId] = React.useState<string>("")
  const [fps, setFps] = React.useState(2)
  const [threshold, setThreshold] = React.useState(36)
  const [busy, setBusy] = React.useState<string | null>(null)
  const [frameIndex, setFrameIndex] = React.useState(0)
  const [selectedTrack, setSelectedTrack] = React.useState<string | null>(null)
  const [draftBox, setDraftBox] = React.useState<DraftBox | null>(null)
  const [propagate, setPropagate] = React.useState(true)
  const [relabelFuture, setRelabelFuture] = React.useState(true)
  const fileInputRef = React.useRef<HTMLInputElement | null>(null)

  const fallbackSourceId = React.useMemo(() => {
    if (sourceAssetId && imageAssets.some((asset) => asset.id === sourceAssetId)) return sourceAssetId
    if (activeAssetId && imageAssets.some((asset) => asset.id === activeAssetId)) return activeAssetId
    return imageAssets[0]?.id ?? ""
  }, [sourceAssetId, activeAssetId, imageAssets])

  const safeFrameIndex =
    project && project.frames.length > 0 ? Math.min(Math.max(0, frameIndex), project.frames.length - 1) : 0
  const frame = getFrame(project, safeFrameIndex)
  const selectedBox = frame?.boxes.find((box) => box.trackId === selectedTrack) ?? null
  const activeDraft: DraftBox | null = selectedBox
    ? draftBox && draftBox.trackId === selectedBox.trackId
      ? draftBox
      : {
          trackId: selectedBox.trackId,
          label: selectedBox.label,
          x: selectedBox.x,
          y: selectedBox.y,
          w: selectedBox.w,
          h: selectedBox.h,
        }
    : null

  const totalBoxes = React.useMemo(
    () => (project ? project.frames.reduce((sum, item) => sum + item.boxes.length, 0) : 0),
    [project],
  )

  const runTracking = async () => {
    const asset = imageAssets.find((item) => item.id === fallbackSourceId)
    if (!asset) {
      showToast("Load an image or video into the Asset Tray first, then run tracking.")
      return
    }
    setBusy(asset.kind === "video" ? "Decoding video frames..." : "Decoding image frame...")
    try {
      const safeFps = Math.max(0.5, Math.min(30, Number.isFinite(fps) ? fps : 2))
      const safeThreshold = Math.max(1, Math.min(200, Number.isFinite(threshold) ? threshold : 36))
      const extracted =
        asset.kind === "video"
          ? await extractVideoFrames(asset.blob, safeFps)
          : await extractImageFrames(asset.blob)
      setBusy(`Tracking objects across ${extracted.grays.length} frame(s)...`)
      await new Promise<void>((resolve) => window.setTimeout(resolve, 0))
      const tracked = trackBoxesAcrossFrames(extracted.grays, extracted.width, extracted.height, {
        threshold: safeThreshold,
        fps: safeFps,
      })
      if (tracked.length === 0) throw new Error("Tracking produced no frames.")
      const frames: AnnotationFrame[] = tracked.map((entry, index) => ({
        ...entry,
        imageDataUrl: extracted.imageDataUrls[index],
      }))
      const base = emptyProject(asset.name, safeFps)
      const next: FrameAnnotationProject = {
        ...base,
        width: extracted.width,
        height: extracted.height,
        frames,
        updatedAt: Date.now(),
      }
      setAnnotationProject(next)
      setFrameIndex(0)
      setSelectedTrack(null)
      const boxCount = frames.reduce((sum, item) => sum + item.boxes.length, 0)
      showToast(
        `Tracked ${boxCount} box(es) across ${frames.length} frame(s) at ${safeFps} fps (${extracted.width} x ${extracted.height}px working size).`,
      )
    } catch (error) {
      showToast(error instanceof Error ? error.message : "Frame tracking failed.")
    } finally {
      setBusy(null)
    }
  }

  const importVideoFile = async (file: File) => {
    setBusy("Registering video asset...")
    try {
      const asset = addAsset({
        name: file.name,
        kind: "video",
        mime: file.type || "video/webm",
        blob: file,
        source: "seg-05-motion-3d-domain",
        provenance: { op: "import", label: "Imported video for frame annotation" },
      })
      setSourceAssetId(asset.id)
      showToast(`Video "${file.name}" added to the Asset Tray. Click "Run tracking" to extract frames.`)
    } finally {
      setBusy(null)
      if (fileInputRef.current) fileInputRef.current.value = ""
    }
  }

  const updateDraft = (patch: Partial<DraftBox>) => {
    if (!activeDraft) return
    setDraftBox({ ...activeDraft, ...patch })
  }

  const applyCorrection = () => {
    if (!project || !frame || !activeDraft) return
    const next = applyBoxCorrection(
      project,
      frame.frameIndex,
      activeDraft.trackId,
      { x: activeDraft.x, y: activeDraft.y, w: activeDraft.w, h: activeDraft.h, label: activeDraft.label.trim() || activeDraft.trackId },
      { propagate, relabelFuture: relabelFuture },
    )
    setAnnotationProject(next)
    const parts = ["Box updated."]
    if (propagate && frame.frameIndex < project.frames.length - 1) parts.push("Delta propagated to later frames.")
    if (relabelFuture) parts.push("Label carried to later frames.")
    showToast(parts.join(" "))
  }

  const addBox = () => {
    if (!project || !frame) return
    const result = addManualBox(project, frame.frameIndex)
    if (!result.trackId) return
    setAnnotationProject(result.project)
    setSelectedTrack(result.trackId)
    showToast(`Manual box ${result.trackId} added on frame ${frame.frameIndex + 1}. Adjust it and apply the correction.`)
  }

  const deleteBox = () => {
    if (!project || !frame || !selectedBox) return
    setAnnotationProject(removeBox(project, frame.frameIndex, selectedBox.trackId))
    setSelectedTrack(null)
    showToast(`Box ${selectedBox.trackId} removed from frame ${frame.frameIndex + 1}.`)
  }

  const exportJson = () => {
    if (!project) return
    downloadBlob(
      new Blob([exportAnnotationsJson(project)], { type: "application/json" }),
      "frame-annotations.json",
    )
    showToast(`Exported ${project.frames.length} frame(s) and ${totalBoxes} box(es) to frame-annotations.json.`)
  }

  const exportCsv = () => {
    if (!project) return
    downloadBlob(
      new Blob([exportAnnotationsCsv(project)], { type: "text/csv;charset=utf-8" }),
      "frame-annotations.csv",
    )
    showToast(`Exported ${totalBoxes} box row(s) to frame-annotations.csv.`)
  }

  const sendToTray = () => {
    if (!project) return
    const json = exportAnnotationsJson(project)
    const sourceAsset = imageAssets.find((item) => item.id === fallbackSourceId)
    const asset = addAsset({
      name: `${project.sourceName.replace(/\.[^.]+$/, "")}-annotations.json`,
      kind: "json",
      mime: "application/json",
      blob: new Blob([json], { type: "application/json" }),
      text: json,
      source: "seg-05-motion-3d-domain",
      provenance: {
        op: "frame-annotations",
        label: "Tracking result with manual corrections",
        params: {
          frames: project.frames.length,
          boxes: totalBoxes,
          corrections: project.corrections.length,
          fps: project.fps,
        },
        inputs: sourceAsset ? [sourceAsset.id] : [],
        inputNames: sourceAsset ? [sourceAsset.name] : [],
        modelVersion: "median-background blob tracker",
      },
    })
    showToast(`Annotations sent to Asset Tray as "${asset.name}" (JSON with corrections).`)
  }

  const reloadFromStore = () => {
    const raw = project ? exportAnnotationsJson(project) : null
    if (!raw) return
    try {
      const parsed = sanitizeAnnotationProject(JSON.parse(raw))
      if (parsed) {
        setAnnotationProject(parsed)
        showToast("Annotation project re-validated from its exported JSON.")
      }
    } catch {
      showToast("Could not re-validate the annotation project.")
    }
  }

  const svgRef = React.useRef<SVGSVGElement | null>(null)

  const selectBoxAt = (event: React.MouseEvent<SVGElement>, box: TrackBox) => {
    event.stopPropagation()
    setSelectedTrack(box.trackId)
  }

  const backgroundClick = (event: React.MouseEvent<SVGSVGElement>) => {
    if (event.target === svgRef.current) setSelectedTrack(null)
  }

  return (
    <div className={cn("flex h-full min-h-0 flex-col bg-background", className)} data-testid="frame-annotation-panel">
      <div className="flex h-12 shrink-0 items-center gap-2 border-b border-border bg-card px-3">
        <Crosshair className="size-4 text-primary" />
        <div className="min-w-0">
          <div className="truncate text-sm font-semibold tracking-tight">Frame Annotation Timeline</div>
          <div className="truncate text-[10px] text-muted-foreground">
            Median-background blob tracker, per-frame box and identity corrections, JSON/CSV export
          </div>
        </div>
        <div className="ml-auto flex shrink-0 items-center gap-1.5">
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-7 gap-1.5 text-[11px]"
            onClick={() => fileInputRef.current?.click()}
            disabled={busy !== null}
            data-testid="anno-import-video"
          >
            <Upload className="size-3.5" />
            Add video
          </Button>
          <input
            ref={fileInputRef}
            type="file"
            accept="video/webm,video/mp4,video/*"
            className="hidden"
            onChange={(event) => {
              const file = event.target.files?.[0]
              if (file) void importVideoFile(file)
            }}
          />
        </div>
      </div>

      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-3 lg:flex-row">
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <div className="flex flex-wrap items-end gap-2 rounded-lg border border-border bg-card p-2.5">
            <label className="flex min-w-[200px] flex-1 flex-col gap-1 text-[10px] text-muted-foreground">
              Source image or video from the Asset Tray
              <select
                value={fallbackSourceId}
                onChange={(event) => setSourceAssetId(event.target.value)}
                className="h-7 rounded-md border border-border bg-background px-2 text-[11px] text-foreground"
                data-testid="anno-source"
              >
                {imageAssets.length === 0 ? <option value="">No image or video assets yet</option> : null}
                {imageAssets.map((asset) => (
                  <option key={asset.id} value={asset.id}>
                    {asset.name} ({asset.kind})
                  </option>
                ))}
              </select>
            </label>
            <label className="flex w-[84px] flex-col gap-1 text-[10px] text-muted-foreground">
              FPS
              <input
                type="number"
                min={0.5}
                max={30}
                step={0.5}
                value={fps}
                onChange={(event) => setFps(Number(event.target.value))}
                className="h-7 w-full rounded-md border border-border bg-background px-2 font-mono text-[11px] text-foreground"
                data-testid="anno-fps"
              />
            </label>
            <label className="flex w-[104px] flex-col gap-1 text-[10px] text-muted-foreground">
              Luma threshold
              <input
                type="number"
                min={1}
                max={200}
                step={1}
                value={threshold}
                onChange={(event) => setThreshold(Number(event.target.value))}
                className="h-7 w-full rounded-md border border-border bg-background px-2 font-mono text-[11px] text-foreground"
                data-testid="anno-threshold"
              />
            </label>
            <Button
              type="button"
              size="sm"
              className="h-7 gap-1.5 text-[11px]"
              onClick={() => void runTracking()}
              disabled={busy !== null || !fallbackSourceId}
              data-testid="anno-run-tracking"
            >
              <RefreshCw className={cn("size-3.5", busy !== null && "animate-spin")} />
              {project ? "Re-run tracking" : "Run tracking"}
            </Button>
          </div>

          {busy ? (
            <div className="rounded-md border border-border bg-muted/30 px-2.5 py-1.5 text-[11px] text-muted-foreground" data-testid="anno-busy">
              {busy}
            </div>
          ) : null}

          {!project ? (
            <div className="flex min-h-[240px] flex-1 flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border bg-card p-6 text-center text-[11px] text-muted-foreground">
              <Film className="size-6 text-muted-foreground/70" />
              <div className="text-xs font-medium text-foreground">No annotation project yet</div>
              <div className="max-w-md">
                Pick an image or video asset from the tray, then click &quot;Run tracking&quot;. The tracker estimates a median background and links foreground
                blobs across frames. Results and manual corrections are saved in the workspace.
              </div>
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-2 text-[10px] text-muted-foreground" data-testid="anno-summary">
                <span className="font-semibold text-foreground">{project.sourceName}</span>
                <span>{project.frames.length} frame(s)</span>
                <span>{trackIds(project).length} track(s)</span>
                <span>{totalBoxes} box(es)</span>
                <span>{project.corrections.length} correction(s)</span>
                <span className="font-mono">
                  {project.fps} fps | {project.width} x {project.height}px
                </span>
                {project.corrections.length > 0 ? (
                  <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    className="ml-auto h-6 gap-1 px-1.5 text-[10px]"
                    onClick={reloadFromStore}
                    title="Round-trip the current project through JSON validation"
                  >
                    Validate JSON
                  </Button>
                ) : null}
              </div>

              <div className="relative overflow-hidden rounded-lg border border-border bg-black">
                {frame?.imageDataUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={frame.imageDataUrl}
                    alt={`Frame ${frame.frameIndex + 1} of ${project.frames.length}`}
                    className="block max-h-[320px] w-full object-contain"
                    draggable={false}
                  />
                ) : null}
                <svg
                  ref={svgRef}
                  viewBox={`0 0 ${Math.max(1, project.width)} ${Math.max(1, project.height)}`}
                  preserveAspectRatio="none"
                  className="absolute inset-0 h-full w-full"
                  onClick={backgroundClick}
                  data-testid="anno-overlay"
                >
                  {frame?.boxes.map((box) => {
                    const selected = box.trackId === selectedTrack
                    return (
                      <g key={box.trackId}>
                        <rect
                          x={box.x * project.width}
                          y={box.y * project.height}
                          width={Math.max(1, box.w * project.width)}
                          height={Math.max(1, box.h * project.height)}
                          fill={selected ? "rgba(139,92,246,0.18)" : "rgba(245,158,11,0.10)"}
                          stroke={selected ? "#a78bfa" : "#f59e0b"}
                          strokeWidth={Math.max(1.5, project.width / 240)}
                          className="cursor-pointer"
                          onClick={(event) => selectBoxAt(event, box)}
                          data-testid={`anno-box-${box.trackId}`}
                        />
                        <text
                          x={box.x * project.width + 3}
                          y={Math.max(10, box.y * project.height - 3)}
                          fill="#ffffff"
                          fontSize={Math.max(9, project.width / 36)}
                          style={{ paintOrder: "stroke", stroke: "#000000", strokeWidth: 2 }}
                          className="pointer-events-none select-none font-mono"
                        >
                          {box.label}
                        </text>
                      </g>
                    )
                  })}
                </svg>
              </div>

              <div
                className="flex items-stretch gap-1.5 overflow-x-auto rounded-lg border border-border bg-card p-1.5"
                data-testid="anno-frame-strip"
              >
                {project.frames.map((item, index) => (
                  <button
                    key={item.frameIndex}
                    type="button"
                    onClick={() => {
                      setFrameIndex(index)
                      setSelectedTrack(null)
                    }}
                    aria-pressed={index === frameIndex}
                    aria-label={`Select frame ${index + 1}`}
                    data-testid={`anno-frame-${index}`}
                    className={cn(
                      "flex w-[104px] shrink-0 flex-col gap-1 rounded-md border p-1 text-left text-[9px] transition-colors",
                      index === frameIndex ? "border-primary bg-primary/10" : "border-border bg-background hover:bg-muted/40",
                    )}
                  >
                    {item.imageDataUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={item.imageDataUrl} alt="" className="h-[52px] w-full rounded object-cover" draggable={false} />
                    ) : (
                      <div className="flex h-[52px] items-center justify-center rounded bg-muted/30 text-muted-foreground">no image</div>
                    )}
                    <span className="truncate font-mono text-muted-foreground">
                      #{index + 1} | {formatTimeMs(item.frameIndex, project.fps)} ms | {item.boxes.length} box
                    </span>
                  </button>
                ))}
              </div>
            </>
          )}
        </div>

        <aside className="flex w-full shrink-0 flex-col gap-2 rounded-lg border border-border bg-card p-2.5 lg:w-[300px]">
          <div className="text-[11px] font-semibold uppercase tracking-wide">Box correction</div>
          {!project || !frame ? (
            <div className="text-[11px] leading-relaxed text-muted-foreground">
              Run tracking to get per-frame boxes, click a box in the preview, then adjust its position, size or label. Corrections are stored in the
              workspace and exported together with the tracking result.
            </div>
          ) : (
            <>
              <div className="text-[10px] text-muted-foreground">
                Frame {frame.frameIndex + 1} of {project.frames.length} | {frame.boxes.length} box(es)
              </div>
              <div className="max-h-[140px] space-y-1 overflow-y-auto">
                {frame.boxes.length === 0 ? (
                  <div className="rounded-md border border-dashed border-border p-2 text-[10px] text-muted-foreground">
                    No boxes on this frame. Add a manual box below.
                  </div>
                ) : (
                  frame.boxes.map((box) => (
                    <button
                      key={box.trackId}
                      type="button"
                      onClick={() => setSelectedTrack(box.trackId)}
                      className={cn(
                        "flex w-full items-center gap-2 rounded-md border px-2 py-1 text-left text-[10px]",
                        box.trackId === selectedTrack ? "border-primary bg-primary/10" : "border-border bg-background hover:bg-muted/30",
                      )}
                    >
                      <span className="truncate font-mono">{box.trackId}</span>
                      <span className="truncate text-muted-foreground">{box.label}</span>
                      <span className="ml-auto shrink-0 font-mono text-muted-foreground">{Math.round(box.confidence * 100)}%</span>
                    </button>
                  ))
                )}
              </div>
              <div className="flex gap-1.5">
                <Button type="button" size="xs" variant="outline" className="h-6 gap-1 text-[10px]" onClick={addBox} data-testid="anno-add-box">
                  <Plus className="size-3" />
                  Add box
                </Button>
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  className="h-6 gap-1 text-[10px] text-destructive"
                  disabled={!selectedBox}
                  onClick={deleteBox}
                  data-testid="anno-remove-box"
                >
                  <Trash2 className="size-3" />
                  Remove box
                </Button>
              </div>

              {activeDraft ? (
                <div className="space-y-2 rounded-md border border-border bg-background p-2">
                  <div className="font-mono text-[10px] text-muted-foreground">Editing {activeDraft.trackId}</div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {(["x", "y", "w", "h"] as const).map((key) => (
                      <label key={key} className="flex flex-col gap-0.5 text-[9px] uppercase text-muted-foreground">
                        {key}
                        <input
                          type="number"
                          min={0}
                          max={1}
                          step={0.005}
                          value={Number.isFinite(activeDraft[key]) ? Number(activeDraft[key].toFixed(4)) : 0}
                          onChange={(event) => updateDraft({ [key]: Number(event.target.value) } as Partial<DraftBox>)}
                          className="h-6 w-full rounded border border-border bg-card px-1.5 font-mono text-[10px] text-foreground"
                          data-testid={`anno-input-${key}`}
                        />
                      </label>
                    ))}
                  </div>
                  <label className="flex flex-col gap-0.5 text-[9px] uppercase text-muted-foreground">
                    Label
                    <input
                      type="text"
                      value={activeDraft.label}
                      onChange={(event) => updateDraft({ label: event.target.value })}
                      className="h-6 w-full rounded border border-border bg-card px-1.5 text-[10px] text-foreground"
                      data-testid="anno-input-label"
                    />
                  </label>
                  <label className="flex items-start gap-1.5 text-[10px] text-muted-foreground">
                    <input
                      type="checkbox"
                      className="mt-0.5"
                      checked={propagate}
                      onChange={(event) => setPropagate(event.target.checked)}
                      data-testid="anno-propagate"
                    />
                    <span>Propagate position delta to later frames (continue tracking from the correction)</span>
                  </label>
                  <label className="flex items-start gap-1.5 text-[10px] text-muted-foreground">
                    <input
                      type="checkbox"
                      className="mt-0.5"
                      checked={relabelFuture}
                      onChange={(event) => setRelabelFuture(event.target.checked)}
                      data-testid="anno-relabel"
                    />
                    <span>Apply the new label to later frames of this track</span>
                  </label>
                  <Button
                    type="button"
                    size="sm"
                    className="h-7 w-full text-[11px]"
                    onClick={applyCorrection}
                    data-testid="anno-apply-correction"
                  >
                    Apply correction
                  </Button>
                </div>
              ) : (
                <div className="rounded-md border border-dashed border-border p-2 text-[10px] text-muted-foreground">
                  Select a box in the preview or list to edit it.
                </div>
              )}

              <div className="mt-auto space-y-1.5 border-t border-border pt-2">
                <div className="flex flex-wrap gap-1.5">
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    className="h-6 gap-1 text-[10px]"
                    onClick={exportJson}
                    data-testid="anno-export-json"
                  >
                    <Download className="size-3" />
                    JSON
                  </Button>
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    className="h-6 gap-1 text-[10px]"
                    onClick={exportCsv}
                    data-testid="anno-export-csv"
                  >
                    <Download className="size-3" />
                    CSV
                  </Button>
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    className="h-6 gap-1 text-[10px]"
                    onClick={sendToTray}
                    data-testid="anno-send-tray"
                  >
                    <Send className="size-3" />
                    Send to tray
                  </Button>
                </div>
                <p className="text-[9px] leading-relaxed text-muted-foreground">
                  Exports include tracking boxes plus every correction (frame, track, delta, propagated/relabeled flags). The project is stored in the
                  workspace snapshot.
                </p>
              </div>
            </>
          )}
        </aside>
      </div>
    </div>
  )
}
