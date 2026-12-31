"use client"

import * as React from "react"
import { Maximize2, Minus, Plus } from "lucide-react"
import { Button } from "@/modules/shared-core/components/ui/button"
import { cn } from "@/modules/shared-core/lib/utils"

const MIN_ZOOM = 0.2
const MAX_ZOOM = 6

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v)

interface Props {
  children: React.ReactNode
  /** Natural pixel size of the zoomable content. When omitted, Fit resets to 100%. */
  contentWidth?: number
  contentHeight?: number
  /** Changing this token re-runs Fit to Screen (new image, new page, new asset). */
  resetKey?: string | number
  className?: string
  /** Extra controls rendered after the Fit button inside the HUD pill. */
  hudExtra?: React.ReactNode
  /** Whether left-drag pans the canvas. Disable when the child handles drag itself. */
  panDrag?: boolean
}

export function IsolatedCanvasViewport({
  children,
  contentWidth,
  contentHeight,
  resetKey,
  className,
  hudExtra,
  panDrag = true,
}: Props) {
  const containerRef = React.useRef<HTMLDivElement | null>(null)
  const [zoom, setZoom] = React.useState(1)
  const [pan, setPan] = React.useState({ x: 0, y: 0 })
  const [spaceDown, setSpaceDown] = React.useState(false)
  const dragRef = React.useRef<{ startX: number; startY: number; startPan: { x: number; y: number } } | null>(null)
  const stateRef = React.useRef({ zoom, pan, contentWidth, contentHeight })
  React.useEffect(() => {
    stateRef.current = { zoom, pan, contentWidth, contentHeight }
  }, [zoom, pan, contentWidth, contentHeight])

  const fitToScreen = React.useCallback(() => {
    const el = containerRef.current
    const contentEl = el?.querySelector<HTMLElement>("[data-viewport-content]")
    const cw = stateRef.current.contentWidth ?? contentEl?.scrollWidth ?? 0
    const ch = stateRef.current.contentHeight ?? contentEl?.scrollHeight ?? 0
    if (!el || !cw || !ch) {
      setZoom(1)
      setPan({ x: 0, y: 0 })
      return
    }
    const nextZoom = clamp(
      Math.min((el.clientWidth - 48) / Math.max(1, cw), (el.clientHeight - 96) / Math.max(1, ch), 1.5),
      MIN_ZOOM,
      MAX_ZOOM,
    )
    setZoom(nextZoom)
    setPan({ x: 0, y: 0 })
  }, [])

  React.useEffect(() => {
    fitToScreen()
  }, [resetKey, fitToScreen])

  React.useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target
      const typing =
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLSelectElement ||
        (target instanceof HTMLElement && target.isContentEditable)
      if (typing) return
      if (e.code === "Space") {
        e.preventDefault()
        setSpaceDown(true)
      }
    }
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === "Space") setSpaceDown(false)
    }
    window.addEventListener("keydown", onKeyDown)
    window.addEventListener("keyup", onKeyUp)
    return () => {
      window.removeEventListener("keydown", onKeyDown)
      window.removeEventListener("keyup", onKeyUp)
    }
  }, [])

  React.useEffect(() => {
    const el = containerRef.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      const { zoom: z, pan: p } = stateRef.current
      const rect = el.getBoundingClientRect()
      const mx = e.clientX - rect.left - rect.width / 2
      const my = e.clientY - rect.top - rect.height / 2
      const factor = Math.exp(-e.deltaY * 0.0015)
      const next = clamp(z * factor, MIN_ZOOM, MAX_ZOOM)
      const ratio = next / z
      setZoom(next)
      setPan({ x: mx - (mx - p.x) * ratio, y: my - (my - p.y) * ratio })
    }
    el.addEventListener("wheel", onWheel, { passive: false })
    return () => el.removeEventListener("wheel", onWheel)
  }, [])

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const isPan = panDrag && (e.button === 1 || e.button === 2 || spaceDown || e.button === 0)
    if (!isPan) return
    try {
      e.currentTarget.setPointerCapture(e.pointerId)
    } catch {
      // Synthetic pointer events may not have an active browser pointer.
    }
    dragRef.current = { startX: e.clientX, startY: e.clientY, startPan: { ...pan } }
  }

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current
    if (!drag) return
    setPan({
      x: drag.startPan.x + (e.clientX - drag.startX),
      y: drag.startPan.y + (e.clientY - drag.startY),
    })
  }

  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    dragRef.current = null
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId)
    }
  }

  const changeZoom = (factor: number) => {
    setZoom((z) => clamp(z * factor, MIN_ZOOM, MAX_ZOOM))
  }

  const hasSize = Boolean(contentWidth && contentHeight)

  React.useEffect(() => {
    const el = containerRef.current
    const contentEl = el?.querySelector<HTMLElement>("[data-viewport-content]")
    if (!el || !contentEl) return
    const observer = new ResizeObserver(() => fitToScreen())
    observer.observe(el)
    observer.observe(contentEl)
    return () => observer.disconnect()
  }, [fitToScreen])

  return (
    <div
      ref={containerRef}
      data-zoom-viewport=""
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onDoubleClick={fitToScreen}
      onContextMenu={(e) => e.preventDefault()}
      className={cn(
        "relative min-h-0 flex-1 touch-none select-none overflow-hidden bg-muted/30",
        spaceDown ? "cursor-grab active:cursor-grabbing" : panDrag ? "cursor-grab" : "cursor-default",
        className,
      )}
      style={{
        backgroundImage: "radial-gradient(circle at 1px 1px color-mix(in oklch, var(--border), transparent 40%) 1px, transparent 0)",
        backgroundSize: "16px 16px",
      }}
    >
      <div className="absolute inset-0 flex items-center justify-center">
        <div
          style={{
            transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
            transformOrigin: "center center",
          }}
          className="shrink-0"
        >
          <div
            data-viewport-content=""
            className="relative"
            style={hasSize ? { width: `${contentWidth}px`, height: `${contentHeight}px` } : { width: "max-content" }}
          >
            {children}
          </div>
        </div>
      </div>

      <div
        data-viewport-hud=""
        onPointerDown={(e) => e.stopPropagation()}
        onWheel={(e) => e.stopPropagation()}
        onDoubleClick={(e) => e.stopPropagation()}
        className="absolute right-4 bottom-4 flex flex-wrap items-center gap-2 rounded-xl border border-border bg-card/90 px-2 py-1.5 shadow-xs backdrop-blur-xs"
      >
        <div className="flex items-center gap-0.5">
          <Button type="button" variant="ghost" size="icon-sm" onClick={() => changeZoom(1 / 1.25)} aria-label="Zoom out">
            <Minus className="size-4" />
          </Button>
          <span className="w-12 text-center font-mono text-xs tabular-nums text-foreground">
            {Math.round(zoom * 100)}%
          </span>
          <Button type="button" variant="ghost" size="icon-sm" onClick={() => changeZoom(1.25)} aria-label="Zoom in">
            <Plus className="size-4" />
          </Button>
          <Button type="button" variant="ghost" size="icon-sm" onClick={fitToScreen} aria-label="Fit to screen">
            <Maximize2 className="size-4" />
          </Button>
        </div>
        {hudExtra ? (
          <>
            <span className="h-5 w-px bg-border" />
            {hudExtra}
          </>
        ) : null}
      </div>
    </div>
  )
}
