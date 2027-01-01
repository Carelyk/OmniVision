"use client"

import * as React from "react"
import {
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  FileCode2,
  Film,
  Pencil,
  Play,
  Plus,
  Repeat,
  Square,
  Trash2,
  Upload,
} from "lucide-react"
import { Button } from "@/modules/shared-core/components/ui/button"
import { downloadBlob } from "@/modules/shared-core/lib/image-io"
import { encodeGif } from "@/modules/shared-core/lib/gif-encoder"
import { cn } from "@/modules/shared-core/lib/utils"
import { composeDocument } from "@/modules/seg-01-pixelglyph/lib/document"
import { drawGlyphGrid } from "@/modules/seg-01-pixelglyph/lib/render"
import {
  appendFrame,
  clampFrameDuration,
  DEFAULT_FRAME_DURATION_MS,
  duplicateFrame,
  exportAnsiSequence,
  frameIndexAtTime,
  MAX_TIMELINE_FRAMES,
  removeFrame,
  setAllFrameDurations,
  setFrameDoc,
  setFrameDuration,
  setTimelineLoop,
  shiftFrame,
  timelineDuration,
  type GlyphTimelineState,
  type TimelineFrame,
} from "@/modules/seg-01-pixelglyph/lib/timeline"
import type { GlyphDocument, GlyphMode } from "@/modules/seg-01-pixelglyph/lib/types"

interface FrameStyle {
  mode: GlyphMode
  background: string
  foreground: string
  fontFamily: string
}

interface GlyphTimelineProps {
  timeline: GlyphTimelineState
  onChange: (next: GlyphTimelineState) => void
  currentDoc: GlyphDocument | null
  mode: GlyphMode
  background: string
  foreground: string
  fontFamily: string
  onOpenFrame: (doc: GlyphDocument) => void
  notify: (message: string) => void
}

function renderFrameOffscreen(doc: GlyphDocument, style: FrameStyle, scale = 1): HTMLCanvasElement {
  const blank = style.mode === "braille" ? "\u2800" : " "
  const grid = composeDocument(doc, blank)
  const canvas = document.createElement("canvas")
  drawGlyphGrid(canvas, grid, {
    mode: style.mode,
    background: style.background,
    foreground: style.foreground,
    fontFamily: style.fontFamily,
    scale,
    dpr: 1,
    gridLines: false,
    rulers: false,
  })
  return canvas
}

function composeOnCanvas(target: HTMLCanvasElement, doc: GlyphDocument, style: FrameStyle, scale = 2): void {
  const off = renderFrameOffscreen(doc, style, scale)
  const ctx = target.getContext("2d")
  if (!ctx) return
  if (target.width !== off.width || target.height !== off.height) {
    target.width = off.width
    target.height = off.height
  }
  ctx.clearRect(0, 0, target.width, target.height)
  ctx.drawImage(off, 0, 0)
}

function FrameThumb({ frame, style }: { frame: TimelineFrame; style: FrameStyle }) {
  const ref = React.useRef<HTMLCanvasElement | null>(null)
  const { mode, background, foreground, fontFamily } = style
  React.useEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    const off = renderFrameOffscreen(frame.doc, { mode, background, foreground, fontFamily }, 1)
    const boxW = 72
    const boxH = 46
    canvas.width = boxW
    canvas.height = boxH
    const ctx = canvas.getContext("2d")
    if (!ctx) return
    ctx.clearRect(0, 0, boxW, boxH)
    const ratio = Math.min(boxW / Math.max(1, off.width), boxH / Math.max(1, off.height))
    const w = Math.max(1, Math.round(off.width * ratio))
    const h = Math.max(1, Math.round(off.height * ratio))
    ctx.imageSmoothingEnabled = true
    ctx.drawImage(off, Math.floor((boxW - w) / 2), Math.floor((boxH - h) / 2), w, h)
  }, [frame.doc, mode, background, foreground, fontFamily])
  return <canvas ref={ref} className="rounded border border-border bg-background" aria-hidden="true" />
}

export function GlyphTimeline({
  timeline,
  onChange,
  currentDoc,
  mode,
  background,
  foreground,
  fontFamily,
  onOpenFrame,
  notify,
}: GlyphTimelineProps) {
  const frames = timeline.frames
  const [selectedId, setSelectedId] = React.useState<string | null>(null)
  const [playing, setPlaying] = React.useState(false)
  const [playIndex, setPlayIndex] = React.useState(0)
  const [busy, setBusy] = React.useState<"gif" | "webm" | null>(null)
  const previewRef = React.useRef<HTMLCanvasElement | null>(null)
  const rafRef = React.useRef<number | null>(null)

  const style = React.useMemo<FrameStyle>(() => ({ mode, background, foreground, fontFamily }), [mode, background, foreground, fontFamily])
  const selected = frames.find((frame) => frame.id === selectedId) ?? frames[0] ?? null
  const selectedIndex = selected ? frames.findIndex((frame) => frame.id === selected.id) : -1
  const total = timelineDuration(timeline)
  const previewFrame = playing && frames[playIndex] ? frames[playIndex] : selected

  const stopPlayback = React.useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current)
      rafRef.current = null
    }
    setPlaying(false)
  }, [])

  React.useEffect(() => stopPlayback, [stopPlayback])

  React.useEffect(() => {
    const canvas = previewRef.current
    if (!canvas) return
    if (!previewFrame) {
      const ctx = canvas.getContext("2d")
      if (ctx) ctx.clearRect(0, 0, canvas.width, canvas.height)
      return
    }
    composeOnCanvas(canvas, previewFrame.doc, style, 2)
  }, [previewFrame, style])

  const addFrame = () => {
    if (!currentDoc) {
      notify("Load an image or draw something before adding a timeline frame.")
      return
    }
    if (frames.length >= MAX_TIMELINE_FRAMES) {
      notify(`Timeline is limited to ${MAX_TIMELINE_FRAMES} frames.`)
      return
    }
    const next = appendFrame(timeline, currentDoc, DEFAULT_FRAME_DURATION_MS)
    onChange(next)
    setSelectedId(next.frames[next.frames.length - 1]?.id ?? null)
    notify(`Frame ${next.frames.length} added from the current document (layers and colors preserved).`)
  }

  const duplicateSelected = () => {
    if (!selected) return
    const next = duplicateFrame(timeline, selected.id)
    if (next === timeline) {
      notify(`Timeline is limited to ${MAX_TIMELINE_FRAMES} frames.`)
      return
    }
    onChange(next)
    const index = next.frames.findIndex((frame) => frame.id === selected.id)
    const copy = next.frames[index + 1]
    setSelectedId(copy?.id ?? selected.id)
    notify(`Frame ${selectedIndex + 1} duplicated with its layers, colors and duration.`)
  }

  const deleteSelected = () => {
    if (!selected) return
    stopPlayback()
    const index = selectedIndex
    const next = removeFrame(timeline, selected.id)
    onChange(next)
    const fallback = next.frames[Math.min(index, next.frames.length - 1)] ?? null
    setSelectedId(fallback?.id ?? null)
    notify(`Frame ${index + 1} removed.`)
  }

  const moveSelected = (delta: -1 | 1) => {
    if (!selected) return
    const next = timeline.frames.length > 1 ? shiftFrame(timeline, selected.id, delta) : timeline
    if (next === timeline) return
    onChange(next)
    notify(delta < 0 ? "Frame moved earlier." : "Frame moved later.")
  }

  const updateDuration = (value: number) => {
    if (!selected) return
    onChange(setFrameDuration(timeline, selected.id, value))
  }

  const applyDurationToAll = () => {
    if (!selected) return
    onChange(setAllFrameDurations(timeline, clampFrameDuration(selected.durationMs)))
    notify(`All ${frames.length} frame(s) set to ${clampFrameDuration(selected.durationMs)} ms.`)
  }

  const updateSelectedFromEditor = () => {
    if (!selected || !currentDoc) {
      notify("Nothing to update: no frame selected or no editor document.")
      return
    }
    onChange(setFrameDoc(timeline, selected.id, currentDoc))
    notify(`Frame ${selectedIndex + 1} updated from the editor (layers, colors and glyphs replaced; timing kept).`)
  }

  const loadSelectedIntoEditor = () => {
    if (!selected) return
    stopPlayback()
    onOpenFrame(selected.doc)
    notify(`Frame ${selectedIndex + 1} loaded into the editor. Use "Update frame from editor" to save edits back.`)
  }

  const startPlayback = () => {
    if (frames.length === 0) return
    const timelineTotal = timelineDuration(timeline)
    if (timelineTotal <= 0) return
    if (rafRef.current !== null) cancelAnimationFrame(rafRef.current)
    setPlaying(true)
    const startedAt = performance.now()
    let lastIndex = -1
    const tick = () => {
      const elapsed = performance.now() - startedAt
      if (!timeline.loop && elapsed >= timelineTotal) {
        setPlayIndex(frames.length - 1)
        setPlaying(false)
        rafRef.current = null
        return
      }
      const index = frameIndexAtTime(timeline, elapsed, timeline.loop)
      if (index !== lastIndex) {
        lastIndex = index
        setPlayIndex(index)
      }
      rafRef.current = requestAnimationFrame(tick)
    }
    rafRef.current = requestAnimationFrame(tick)
  }

  const exportGif = async () => {
    if (frames.length === 0) return
    setBusy("gif")
    try {
      const rendered = frames.map((frame) => renderFrameOffscreen(frame.doc, style, 2))
      const maxW = Math.max(...rendered.map((canvas) => canvas.width))
      const maxH = Math.max(...rendered.map((canvas) => canvas.height))
      const gifFrames = rendered.map((canvas) => {
        if (canvas.width === maxW && canvas.height === maxH) {
          const ctx = canvas.getContext("2d")
          if (!ctx) throw new Error("Canvas 2D context is unavailable for GIF export.")
          return { width: maxW, height: maxH, data: ctx.getImageData(0, 0, maxW, maxH).data }
        }
        const padded = document.createElement("canvas")
        padded.width = maxW
        padded.height = maxH
        const ctx = padded.getContext("2d")
        if (!ctx) throw new Error("Canvas 2D context is unavailable for GIF export.")
        ctx.fillStyle = background
        ctx.fillRect(0, 0, maxW, maxH)
        ctx.drawImage(canvas, Math.floor((maxW - canvas.width) / 2), Math.floor((maxH - canvas.height) / 2))
        return { width: maxW, height: maxH, data: ctx.getImageData(0, 0, maxW, maxH).data }
      })
      const bytes = encodeGif(gifFrames, { delaysMs: frames.map((frame) => frame.durationMs), loop: timeline.loop })
      const blob = new Blob([new Uint8Array(bytes).buffer as ArrayBuffer], { type: "image/gif" })
      downloadBlob(blob, "glyph-timeline.gif")
      notify(
        `GIF exported: ${frames.length} frame(s), ${total} ms total, ${maxW} x ${maxH}px, ${(blob.size / 1024).toFixed(1)} KB. Delays follow each frame's duration.`,
      )
    } catch (error) {
      notify(error instanceof Error ? error.message : "GIF export failed.")
    } finally {
      setBusy(null)
    }
  }

  const exportWebm = async () => {
    if (frames.length === 0) return
    if (typeof MediaRecorder === "undefined") {
      notify("WebM export is unavailable: this browser does not provide MediaRecorder.")
      return
    }
    const probe = document.createElement("canvas")
    if (typeof probe.captureStream !== "function") {
      notify("WebM export is unavailable: canvas.captureStream is not supported in this browser.")
      return
    }
    const mimeType = ["video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"].find(
      (type) => typeof MediaRecorder.isTypeSupported === "function" && MediaRecorder.isTypeSupported(type),
    )
    if (!mimeType) {
      notify("WebM export is unavailable: no WebM recording codec is supported in this browser.")
      return
    }
    setBusy("webm")
    stopPlayback()
    try {
      const rendered = frames.map((frame) => renderFrameOffscreen(frame.doc, style, 2))
      const maxW = Math.max(...rendered.map((canvas) => canvas.width))
      const maxH = Math.max(...rendered.map((canvas) => canvas.height))
      const canvas = document.createElement("canvas")
      canvas.width = maxW
      canvas.height = maxH
      canvas.style.position = "fixed"
      canvas.style.left = "-10000px"
      canvas.style.top = "0"
      canvas.style.width = "1px"
      canvas.style.height = "1px"
      document.body.appendChild(canvas)
      const ctx = canvas.getContext("2d")
      if (!ctx) throw new Error("Canvas 2D context is unavailable for WebM export.")
      const paint = (index: number) => {
        ctx.fillStyle = background
        ctx.fillRect(0, 0, maxW, maxH)
        const frameCanvas = rendered[index]
        ctx.drawImage(
          frameCanvas,
          Math.floor((maxW - frameCanvas.width) / 2),
          Math.floor((maxH - frameCanvas.height) / 2),
        )
      }
      paint(0)
      const stream = canvas.captureStream(30)
      const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 4_000_000 })
      const chunks: BlobPart[] = []
      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) chunks.push(event.data)
      }
      const stopped = new Promise<void>((resolve) => {
        recorder.onstop = () => resolve()
      })
      recorder.start()
      const cycleMs = Math.max(40, total)
      await new Promise<void>((resolve) => {
        const startedAt = performance.now()
        let lastIndex = 0
        const tick = () => {
          const elapsed = performance.now() - startedAt
          const clamped = Math.min(elapsed, Math.max(0, cycleMs - 1))
          const index = Math.max(0, Math.min(frames.length - 1, frameIndexAtTime(timeline, clamped, false)))
          if (index !== lastIndex) {
            lastIndex = index
            paint(index)
          }
          if (elapsed >= cycleMs) {
            resolve()
            return
          }
          requestAnimationFrame(tick)
        }
        requestAnimationFrame(tick)
      })
      recorder.stop()
      await stopped
      stream.getTracks().forEach((track) => track.stop())
      canvas.remove()
      const blob = new Blob(chunks, { type: mimeType.split(";")[0] })
      if (blob.size === 0) throw new Error("The browser recorder produced an empty WebM file.")
      downloadBlob(blob, "glyph-timeline.webm")
      notify(
        `WebM exported: one cycle of ${frames.length} frame(s), ${total} ms at ${maxW} x ${maxH}px (${mimeType}), ${(blob.size / 1024).toFixed(1)} KB.`,
      )
    } catch (error) {
      document.querySelectorAll("canvas[style*='-10000px']").forEach((node) => node.remove())
      notify(error instanceof Error ? error.message : "WebM export failed.")
    } finally {
      setBusy(null)
    }
  }

  const exportAnsi = () => {
    if (frames.length === 0) return
    const text = exportAnsiSequence(timeline, { mode, foreground, background })
    const blob = new Blob([text], { type: "text/plain;charset=utf-8" })
    downloadBlob(blob, "glyph-timeline.ans")
    notify(`ANSI sequence exported: ${frames.length} frame(s), ${total} ms total, per-frame timing header included.`)
  }

  return (
    <section
      aria-label="Animated Glyph Timeline"
      data-testid="glyph-timeline"
      className="shrink-0 border-t border-border bg-card"
    >
      <div className="flex h-9 items-center gap-2 border-b border-border px-3">
        <Film className="size-3.5 text-primary" />
        <span className="text-[11px] font-semibold uppercase tracking-wide">Animated Glyph Timeline</span>
        <span className="font-mono text-[10px] text-muted-foreground" data-testid="timeline-summary">
          {frames.length}/{MAX_TIMELINE_FRAMES} frames | {total} ms total
        </span>
        <Button
          type="button"
          size="xs"
          variant="outline"
          className="ml-auto h-6 gap-1 text-[10px]"
          disabled={!currentDoc || frames.length >= MAX_TIMELINE_FRAMES}
          onClick={addFrame}
          data-testid="timeline-add-frame"
        >
          <Plus className="size-3" />
          Add current frame
        </Button>
      </div>

      <div className="flex h-[184px] items-stretch gap-3 p-3">
        <div className="flex w-[260px] shrink-0 flex-col gap-1.5">
          <div className="flex items-center justify-between text-[10px] text-muted-foreground">
            <span className="truncate">
              {playing
                ? `Playing frame ${Math.min(frames.length, playIndex + 1)} / ${frames.length}`
                : selected
                  ? `Preview frame ${selectedIndex + 1} / ${frames.length}`
                  : "Preview: no frames"}
            </span>
            <span className="shrink-0 font-mono">{previewFrame ? `${previewFrame.durationMs} ms` : ""}</span>
          </div>
          <div className="flex h-[126px] items-center justify-center overflow-hidden rounded-lg border border-border bg-background">
            <canvas ref={previewRef} width={240} height={120} className="max-h-full max-w-full" data-testid="timeline-preview" />
          </div>
          <div className="flex items-center gap-1.5">
            <Button
              type="button"
              size="xs"
              variant="outline"
              className="h-6 gap-1 text-[10px]"
              disabled={frames.length === 0}
              onClick={() => (playing ? stopPlayback() : startPlayback())}
              data-testid="timeline-play"
            >
              {playing ? <Square className="size-3" /> : <Play className="size-3" />}
              {playing ? "Stop" : "Play"}
            </Button>
            <label className="flex items-center gap-1 text-[10px] text-muted-foreground">
              <input
                type="checkbox"
                checked={timeline.loop}
                onChange={(event) => onChange(setTimelineLoop(timeline, event.target.checked))}
              />
              <Repeat className="size-3" />
              Loop
            </label>
          </div>
        </div>

        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <div
            className="flex min-h-0 flex-1 items-stretch gap-1.5 overflow-x-auto rounded-lg border border-border bg-muted/20 p-1.5"
            data-testid="timeline-frames"
          >
            {frames.length === 0 ? (
              <div className="flex flex-1 items-center justify-center px-3 text-center text-[11px] text-muted-foreground">
                No frames yet. Click &quot;Add current frame&quot; to capture the current glyph document with its layers and colors.
              </div>
            ) : (
              frames.map((frame, index) => (
                <button
                  key={frame.id}
                  type="button"
                  onClick={() => {
                    stopPlayback()
                    setSelectedId(frame.id)
                  }}
                  aria-pressed={selected?.id === frame.id}
                  aria-label={`Select frame ${index + 1}`}
                  data-testid={`timeline-frame-${index}`}
                  className={cn(
                    "flex w-[80px] shrink-0 flex-col items-center gap-1 rounded-lg border p-1 text-[10px] transition-colors",
                    selected?.id === frame.id
                      ? "border-primary bg-primary/10"
                      : "border-border bg-card hover:bg-muted/40",
                  )}
                >
                  <FrameThumb frame={frame} style={style} />
                  <span className="w-full truncate text-center font-mono text-[9px] text-muted-foreground">
                    {index + 1} | {frame.durationMs}ms
                  </span>
                </button>
              ))
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <Button
              type="button"
              size="xs"
              variant="outline"
              className="h-6 gap-1 text-[10px]"
              disabled={!selected}
              onClick={duplicateSelected}
              data-testid="timeline-duplicate"
            >
              <Copy className="size-3" />
              Duplicate
            </Button>
            <Button
              type="button"
              size="xs"
              variant="outline"
              className="h-6 gap-1 px-1.5 text-[10px]"
              disabled={!selected || selectedIndex <= 0}
              onClick={() => moveSelected(-1)}
              aria-label="Move frame earlier"
              data-testid="timeline-move-left"
            >
              <ChevronLeft className="size-3" />
            </Button>
            <Button
              type="button"
              size="xs"
              variant="outline"
              className="h-6 gap-1 px-1.5 text-[10px]"
              disabled={!selected || selectedIndex < 0 || selectedIndex >= frames.length - 1}
              onClick={() => moveSelected(1)}
              aria-label="Move frame later"
              data-testid="timeline-move-right"
            >
              <ChevronRight className="size-3" />
            </Button>
            <Button
              type="button"
              size="xs"
              variant="outline"
              className="h-6 gap-1 text-[10px] text-destructive"
              disabled={!selected}
              onClick={deleteSelected}
              data-testid="timeline-delete"
            >
              <Trash2 className="size-3" />
              Remove
            </Button>
            <label className="flex items-center gap-1 text-[10px] text-muted-foreground">
              Duration
              <input
                type="number"
                min={40}
                max={10000}
                step={10}
                value={selected?.durationMs ?? DEFAULT_FRAME_DURATION_MS}
                disabled={!selected}
                onChange={(event) => updateDuration(Number(event.target.value))}
                className="h-6 w-[68px] rounded-md border border-border bg-background px-1.5 font-mono text-[10px] text-foreground"
                aria-label="Selected frame duration in milliseconds"
                data-testid="timeline-duration"
              />
              ms
            </label>
            <Button
              type="button"
              size="xs"
              variant="outline"
              className="h-6 gap-1 text-[10px]"
              disabled={!selected || frames.length < 2}
              onClick={applyDurationToAll}
            >
              <Repeat className="size-3" />
              Apply to all
            </Button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <Button
              type="button"
              size="xs"
              variant="outline"
              className="h-6 gap-1 text-[10px]"
              disabled={!selected}
              onClick={loadSelectedIntoEditor}
              data-testid="timeline-load-frame"
            >
              <Upload className="size-3" />
              Load frame to editor
            </Button>
            <Button
              type="button"
              size="xs"
              variant="outline"
              className="h-6 gap-1 text-[10px]"
              disabled={!selected || !currentDoc}
              onClick={updateSelectedFromEditor}
              data-testid="timeline-update-frame"
            >
              <Pencil className="size-3" />
              Update frame from editor
            </Button>
            <span className="mx-0.5 h-4 w-px bg-border" />
            <Button
              type="button"
              size="xs"
              variant="outline"
              className="h-6 gap-1 text-[10px]"
              disabled={frames.length === 0 || busy !== null}
              onClick={() => void exportGif()}
              data-testid="timeline-export-gif"
            >
              <Download className="size-3" />
              {busy === "gif" ? "Encoding GIF..." : "Export GIF"}
            </Button>
            <Button
              type="button"
              size="xs"
              variant="outline"
              className="h-6 gap-1 text-[10px]"
              disabled={frames.length === 0 || busy !== null}
              onClick={() => void exportWebm()}
              data-testid="timeline-export-webm"
            >
              <Film className="size-3" />
              {busy === "webm" ? "Recording WebM..." : "Export WebM"}
            </Button>
            <Button
              type="button"
              size="xs"
              variant="outline"
              className="h-6 gap-1 text-[10px]"
              disabled={frames.length === 0 || busy !== null}
              onClick={exportAnsi}
              data-testid="timeline-export-ansi"
            >
              <FileCode2 className="size-3" />
              Export ANSI sequence
            </Button>
          </div>
        </div>
      </div>
    </section>
  )
}
