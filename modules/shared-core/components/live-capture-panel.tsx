"use client"

import * as React from "react"
import { Camera, Circle, Download, MonitorUp, Square, X } from "lucide-react"
import { Button } from "@/modules/shared-core/components/ui/button"
import { addAsset, openLive, showToast, useStudio } from "@/modules/shared-core/state/studio-store"
import {
  createWebmRecorder,
  frameToCanvas,
  grabFrame,
  startScreenCapture,
  startWebcamCapture,
  type CaptureKind,
  type CaptureSession,
  type RawFrame,
} from "@/modules/shared-core/lib/live-capture"
import { drawMotionOverlay, estimateMotionField, gridToAscii, gridToBraille, luminanceGrid, type MotionField } from "@/modules/shared-core/lib/live-glyph"
import { encodeGif, type GifFrame } from "@/modules/shared-core/lib/gif-encoder"
import { downloadBlob } from "@/modules/shared-core/lib/image-io"
import { cn } from "@/modules/shared-core/lib/utils"

type LiveMode = "glyph" | "motion"

const COLS = 72
const ROWS = 30
const CELL_W = 8
const CELL_H = 12
const TARGET_FPS = 12
const MAX_GIF_FRAMES = 48

export function LiveCapturePanel() {
  const open = useStudio((s) => s.liveOpen)
  const [kind, setKind] = React.useState<CaptureKind>("webcam")
  const [mode, setMode] = React.useState<LiveMode>("glyph")
  const [glyphStyle, setGlyphStyle] = React.useState<"braille" | "ascii">("ascii")
  const [threshold, setThreshold] = React.useState(120)
  const [running, setRunning] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const [fps, setFps] = React.useState(0)
  const [frames, setFrames] = React.useState(0)
  const [recording, setRecording] = React.useState(false)
  const [gifFrames, setGifFrames] = React.useState(0)

  const videoRef = React.useRef<HTMLVideoElement | null>(null)
  const canvasRef = React.useRef<HTMLCanvasElement | null>(null)
  const sessionRef = React.useRef<CaptureSession | null>(null)
  const gifRef = React.useRef<GifFrame[]>([])
  const recorderRef = React.useRef<{ record: () => void; stop: () => Promise<Blob> } | null>(null)
  const rafRef = React.useRef<number | null>(null)
  const prevFrameRef = React.useRef<RawFrame | null>(null)
  const trackRef = React.useRef<{ x: number; y: number } | null>(null)
  const recordingRef = React.useRef(false)
  const lastRef = React.useRef(0)
  const samplesRef = React.useRef<number[]>([])

  const stopSession = React.useCallback(() => {
    if (rafRef.current !== null) cancelAnimationFrame(rafRef.current)
    rafRef.current = null
    sessionRef.current?.stop()
    sessionRef.current = null
    if (videoRef.current) videoRef.current.srcObject = null
    setRunning(false)
    prevFrameRef.current = null
    trackRef.current = null
  }, [])

  React.useEffect(() => {
    if (!open) {
      const id = window.setTimeout(() => stopSession(), 0)
      return () => window.clearTimeout(id)
    }
    return undefined
  }, [open, stopSession])

  React.useEffect(() => () => stopSession(), [stopSession])

  const drawGlyphFrame = React.useCallback(
    (canvas: HTMLCanvasElement, frame: RawFrame) => {
      const grid = luminanceGrid(frame, COLS, ROWS)
      const lines = glyphStyle === "braille" ? gridToBraille(grid, COLS, ROWS, threshold) : gridToAscii(grid, COLS, ROWS)
      const charW = glyphStyle === "braille" ? 10 : CELL_W
      const width = Math.max(1, Math.round(COLS * charW))
      const height = ROWS * CELL_H
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width
        canvas.height = height
      }
      const ctx = canvas.getContext("2d")
      if (!ctx) return
      ctx.fillStyle = "#09090B"
      ctx.fillRect(0, 0, width, height)
      ctx.fillStyle = "#F8FAFC"
      ctx.font = `10px "Courier New", monospace`
      ctx.textBaseline = "top"
      lines.forEach((line, index) => {
        ctx.fillText(line, 0, index * CELL_H)
      })
    },
    [glyphStyle, threshold],
  )

  const drawMotionFrame = React.useCallback((canvas: HTMLCanvasElement, previous: RawFrame | null, current: RawFrame) => {
    if (!previous) {
      frameToCanvas(current, canvas)
      return
    }
    const field: MotionField = estimateMotionField(previous, current, 16)
    trackRef.current = drawMotionOverlay(canvas, field, current, 1, 0.5, trackRef.current)
  }, [])

  const loop = React.useCallback(() => {
    const video = videoRef.current
    const canvas = canvasRef.current
    if (!video || !canvas) return
    const step = () => {
      rafRef.current = requestAnimationFrame(step)
      const now = performance.now()
      const interval = 1000 / TARGET_FPS
      if (now - lastRef.current < interval) return
      const delta = now - lastRef.current
      lastRef.current = now
      samplesRef.current.push(delta > 0 ? 1000 / delta : 0)
      if (samplesRef.current.length > 20) samplesRef.current.shift()
      setFps(samplesRef.current.reduce((a, b) => a + b, 0) / samplesRef.current.length)
      const frame = grabFrame(video, 320)
      if (!frame) return
      if (mode === "glyph") drawGlyphFrame(canvas, frame)
      else drawMotionFrame(canvas, prevFrameRef.current, frame)
      prevFrameRef.current = frame
      setFrames((v) => v + 1)
      if (recordingRef.current && gifRef.current.length < MAX_GIF_FRAMES) {
        const w = 240
        const h = Math.max(2, Math.round((canvas.height / canvas.width) * w))
        const capture = document.createElement("canvas")
        capture.width = w
        capture.height = h
        const ctx = capture.getContext("2d")
        if (ctx) {
          ctx.drawImage(canvas, 0, 0, w, h)
          const img = ctx.getImageData(0, 0, w, h)
          gifRef.current.push({ width: w, height: h, data: img.data })
          setGifFrames(gifRef.current.length)
          if (gifRef.current.length >= MAX_GIF_FRAMES) {
            recordingRef.current = false
            setRecording(false)
            showToast("GIF buffer full. Export GIF to save the loop.")
          }
        }
      }
    }
    rafRef.current = requestAnimationFrame(step)
  }, [drawGlyphFrame, drawMotionFrame, mode])

  const start = async () => {
    setError(null)
    stopSession()
    try {
      const session = kind === "webcam" ? await startWebcamCapture() : await startScreenCapture()
      sessionRef.current = session
      const video = videoRef.current
      if (!video) return
      video.srcObject = session.stream
      await video.play()
      setRunning(true)
      lastRef.current = 0
      samplesRef.current = []
      loop()
      showToast(`${kind === "webcam" ? "Webcam" : "Screen"} capture live.`)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
      stopSession()
    }
  }

  const toggleRecord = () => {
    if (recording) {
      recordingRef.current = false
      setRecording(false)
      return
    }
    gifRef.current = []
    setGifFrames(0)
    recordingRef.current = true
    setRecording(true)
    if (mode === "motion" && canvasRef.current) {
      recorderRef.current = createWebmRecorder(canvasRef.current, TARGET_FPS)
      recorderRef.current?.record()
    } else {
      recorderRef.current = null
    }
    showToast("Recording loop...")
  }

  const exportGif = () => {
    if (gifRef.current.length === 0) {
      showToast("Record a loop first.")
      return
    }
    try {
      const bytes = encodeGif(gifRef.current, { delayMs: 1000 / TARGET_FPS })
      const copy = new Uint8Array(bytes.length)
      copy.set(bytes)
      downloadBlob(new Blob([copy.buffer], { type: "image/gif" }), `omnivision-${mode}-${Date.now()}.gif`)
      showToast("Animated GIF exported.")
    } catch (cause) {
      showToast(cause instanceof Error ? cause.message : "GIF export failed")
    }
  }

  const exportWebm = async () => {
    const recorder = recorderRef.current
    if (!recorder) {
      showToast("WebM loop recording is available in Motion mode.")
      return
    }
    const blob = await recorder.stop()
    recorderRef.current = null
    downloadBlob(blob, `omnivision-motion-${Date.now()}.webm`)
    showToast("WebM loop exported.")
  }

  const pinSnapshot = async () => {
    const canvas = canvasRef.current
    if (!canvas) return
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob((b) => resolve(b), "image/png"))
    if (!blob) return
    addAsset({
      name: `live-${mode}-${Date.now()}.png`,
      kind: "image",
      mime: "image/png",
      blob,
      width: canvas.width,
      height: canvas.height,
      source: "external",
    })
    showToast("Live snapshot pinned to the tray.")
  }

  if (!open) return null

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-background/80 p-4 backdrop-blur-xs" onClick={() => openLive(false)}>
      <div className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-border bg-card shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-2 border-b border-border px-3 py-2">
          <Camera className="size-4" />
          <span className="text-sm font-semibold">Live Capture</span>
          <span className="ml-2 text-[11px] text-muted-foreground">Webcam getUserMedia / Screen getDisplayMedia routed to glyph or motion analysis</span>
          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            className="ml-auto"
            onClick={() => {
              stopSession()
              openLive(false)
            }}
            aria-label="Close live capture"
          >
            <X className="size-4" />
          </Button>
        </div>

        <div className="flex flex-wrap items-center gap-2 border-b border-border bg-muted/30 px-3 py-2 text-[11px]">
          <div className="flex items-center gap-1 rounded-lg border border-border bg-background p-0.5">
            {(["webcam", "screen"] as CaptureKind[]).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => setKind(k)}
                disabled={running}
                className={cn("rounded-md px-2 py-1 font-medium capitalize", kind === k ? "bg-primary text-primary-foreground" : "text-muted-foreground")}
              >
                {k === "webcam" ? "Webcam" : "Screen / Region"}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-1 rounded-lg border border-border bg-background p-0.5">
            {(["glyph", "motion"] as LiveMode[]).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setMode(m)}
                className={cn("rounded-md px-2 py-1 font-medium capitalize", mode === m ? "bg-primary text-primary-foreground" : "text-muted-foreground")}
              >
                {m === "glyph" ? "Live Glyph" : "Live Motion"}
              </button>
            ))}
          </div>
          {mode === "glyph" ? (
            <div className="flex items-center gap-1 rounded-lg border border-border bg-background p-0.5">
              {(["ascii", "braille"] as const).map((style) => (
                <button
                  key={style}
                  type="button"
                  onClick={() => setGlyphStyle(style)}
                  className={cn("rounded-md px-2 py-1 font-medium capitalize", glyphStyle === style ? "bg-primary text-primary-foreground" : "text-muted-foreground")}
                >
                  {style === "ascii" ? "ASCII" : "Braille"}
                </button>
              ))}
              {glyphStyle === "braille" ? (
                <label className="ml-1 flex items-center gap-1 text-[10px] text-muted-foreground">
                  Threshold
                  <input type="range" min={20} max={235} value={threshold} onChange={(e) => setThreshold(Number(e.target.value))} className="w-20 accent-primary" />
                </label>
              ) : null}
            </div>
          ) : (
            <span className="text-[10px] text-muted-foreground">Block-matching optical flow with centroid tracking</span>
          )}
          <div className="ml-auto flex items-center gap-1.5 font-mono text-[10px] text-muted-foreground">
            <span>{fps.toFixed(1)} fps</span>
            <span>{frames} frames</span>
          </div>
        </div>

        <div className="flex min-h-0 flex-1 items-center justify-center overflow-auto bg-background p-3">
          {error ? (
            <div className="max-w-md rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">{error}</div>
          ) : (
            <canvas ref={canvasRef} className={cn("max-h-[52vh] max-w-full rounded-lg border border-border", !running && "hidden")} />
          )}
          {!running && !error ? (
            <div className="flex flex-col items-center gap-2 text-xs text-muted-foreground">
              <MonitorUp className="size-8" />
              Choose a source and press Start capture.
            </div>
          ) : null}
          <video ref={videoRef} className="hidden" muted playsInline />
        </div>

        <div className="flex flex-wrap items-center gap-2 border-t border-border bg-card px-3 py-2 text-[11px]">
          <Button type="button" size="sm" className="h-7 gap-1.5 text-[11px]" onClick={() => void start()} disabled={running}>
            <Camera className="size-3.5" />
            {running ? "Capturing..." : "Start capture"}
          </Button>
          <Button type="button" size="sm" variant="outline" className="h-7 gap-1.5 text-[11px]" onClick={stopSession} disabled={!running}>
            <Square className="size-3.5" />
            Stop
          </Button>
          <Button type="button" size="sm" variant={recording ? "default" : "outline"} className="h-7 gap-1.5 text-[11px]" onClick={toggleRecord} disabled={!running}>
            <Circle className={cn("size-3.5", recording && "fill-current")} />
            {recording ? `Stop loop (${gifFrames}/${MAX_GIF_FRAMES})` : "Record loop"}
          </Button>
          <Button type="button" size="sm" variant="outline" className="h-7 gap-1.5 text-[11px]" onClick={exportGif} disabled={gifFrames === 0}>
            <Download className="size-3.5" />
            Export GIF
          </Button>
          <Button type="button" size="sm" variant="outline" className="h-7 gap-1.5 text-[11px]" onClick={() => void exportWebm()} disabled={mode !== "motion"}>
            <Download className="size-3.5" />
            Export WebM
          </Button>
          <Button type="button" size="sm" variant="outline" className="h-7 gap-1.5 text-[11px]" onClick={() => void pinSnapshot()} disabled={!running}>
            Pin Snapshot
          </Button>
        </div>
      </div>
    </div>
  )
}
