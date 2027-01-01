"use client"

import * as React from "react"
import { Eye, Maximize2, Minus, Plus, ScanLine } from "lucide-react"
import { Button } from "@/modules/shared-core/components/ui/button"
import { formatMessage, type Messages } from "@/modules/seg-01-pixelglyph/lib/i18n"
import { baseCellSize } from "@/modules/seg-01-pixelglyph/lib/presets"
import { drawGlyphGrid } from "@/modules/seg-01-pixelglyph/lib/render"
import {
  expandMirrorCells,
  floodFill,
  moveSelection,
  normalizeSelection,
  rasterShape,
  setCells,
} from "@/modules/seg-01-pixelglyph/lib/document"
import type {
  CellColor,
  ComposedGrid,
  EditTool,
  GlyphDocument,
  GlyphMode,
  SelectionRect,
  ShapeTool,
} from "@/modules/seg-01-pixelglyph/lib/types"
import { cn } from "@/modules/shared-core/lib/utils"

const MIN_ZOOM = 0.2
const MAX_ZOOM = 6
const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v)

const SHAPE_TOOLS: EditTool[] = ["line", "rect", "rect-filled", "ellipse", "ellipse-filled"]

type DragState =
  | {
      kind: "pan"
      startX: number
      startY: number
      startPan: { x: number; y: number }
    }
  | {
      kind: "brush"
      value: string
      color: CellColor | "clear"
      lastCell: number
    }
  | {
      kind: "marquee"
      anchor: { x: number; y: number }
    }
  | {
      kind: "move-selection"
      baseDoc: GlyphDocument
      baseSelection: SelectionRect
      origin: { x: number; y: number }
      strokeStarted: boolean
    }
  | {
      kind: "shape"
      tool: ShapeTool
      start: { x: number; y: number }
    }

export interface WorkspaceProps {
  doc: GlyphDocument | null
  composed: ComposedGrid | null
  mode: GlyphMode
  background: string
  foreground: string
  fontFamily: string
  originalImage: HTMLImageElement | null
  tool: EditTool
  brushSize: number
  stampChar: string
  brushGlyph: string
  paintColor: CellColor | undefined
  fillMatchColor: boolean
  mirrorX: boolean
  mirrorY: boolean
  gridLines: boolean
  rulers: boolean
  selection: SelectionRect | null
  textCursor: number | null
  fitToken: number
  containerRef: React.RefObject<HTMLDivElement | null>
  onBeginStroke: () => void
  onLiveDoc: (doc: GlyphDocument, selection?: SelectionRect | null) => void
  onCommitDoc: (doc: GlyphDocument, selection?: SelectionRect | null) => void
  onSelectionChange: (selection: SelectionRect | null) => void
  onEndStroke: () => void
  onPickCell: (index: number) => void
  onTextClick: (index: number) => void
  onTextKey: (key: string) => void
  onTextBackspace: () => void
  onTextDelete: () => void
  onTextMove: (dx: number, dy: number) => void
  onTextEscape: () => void
  onCopy: () => void
  onPaste: () => void
  onDeleteSelection: () => void
  t: Messages
}

function isTypingTarget(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement ||
    (target instanceof HTMLElement && target.isContentEditable)
  )
}

export function Workspace(props: WorkspaceProps) {
  const {
    doc,
    composed,
    mode,
    background,
    foreground,
    fontFamily,
    originalImage,
    tool,
    brushSize,
    stampChar,
    brushGlyph,
    paintColor,
    fillMatchColor,
    mirrorX,
    mirrorY,
    gridLines,
    rulers,
    selection,
    textCursor,
    fitToken,
    containerRef,
    onBeginStroke,
    onLiveDoc,
    onCommitDoc,
    onSelectionChange,
    onEndStroke,
    onPickCell,
    onTextClick,
    onTextKey,
    onTextBackspace,
    onTextDelete,
    onTextMove,
    onTextEscape,
    onCopy,
    onPaste,
    onDeleteSelection,
    t,
  } = props

  const canvasRef = React.useRef<HTMLCanvasElement | null>(null)
  const [zoom, setZoom] = React.useState(1)
  const [pan, setPan] = React.useState({ x: 0, y: 0 })
  const [spaceDown, setSpaceDown] = React.useState(false)
  const [peeking, setPeeking] = React.useState(false)
  const [ghost, setGhost] = React.useState<{ cells: number[]; char: string } | null>(null)
  const [focused, setFocused] = React.useState(false)
  const dragRef = React.useRef<DragState | null>(null)
  const liveDocRef = React.useRef<GlyphDocument | null>(doc)

  const stateRef = React.useRef({
    zoom,
    pan,
    doc,
    mode,
    tool,
    brushSize,
    stampChar,
    brushGlyph,
    paintColor,
    fillMatchColor,
    mirrorX,
    mirrorY,
    selection,
    textCursor,
  })
  React.useEffect(() => {
    stateRef.current = {
      zoom,
      pan,
      doc,
      mode,
      tool,
      brushSize,
      stampChar,
      brushGlyph,
      paintColor,
      fillMatchColor,
      mirrorX,
      mirrorY,
      selection,
      textCursor,
    }
  }, [
    zoom,
    pan,
    doc,
    mode,
    tool,
    brushSize,
    stampChar,
    brushGlyph,
    paintColor,
    fillMatchColor,
    mirrorX,
    mirrorY,
    selection,
    textCursor,
  ])

  // Keep the live document reference in sync with external commits (undo/redo/layers).
  React.useEffect(() => {
    if (!dragRef.current) liveDocRef.current = doc
  }, [doc])

  const fitToScreen = React.useCallback(() => {
    const el = containerRef.current
    const current = stateRef.current.doc
    if (!el || !current) {
      setZoom(1)
      setPan({ x: 0, y: 0 })
      return
    }
    const cell = baseCellSize(stateRef.current.mode)
    const cw = current.cols * cell.w
    const ch = current.rows * cell.h
    const nextZoom = clamp(
      Math.min((el.clientWidth - 80) / Math.max(1, cw), (el.clientHeight - 120) / Math.max(1, ch), 1.5),
      MIN_ZOOM,
      MAX_ZOOM,
    )
    setZoom(nextZoom)
    setPan({ x: 0, y: 0 })
  }, [containerRef])

  React.useEffect(() => {
    fitToScreen()
  }, [fitToken, fitToScreen])

  React.useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || isTypingTarget(e.target)) return
      if (e.code === "Space") {
        e.preventDefault()
        setSpaceDown(true)
      }
      if (e.key.toLowerCase() === "p" && !e.repeat) setPeeking(true)
    }
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === "Space") setSpaceDown(false)
      if (e.key.toLowerCase() === "p") setPeeking(false)
    }
    const onBlurWindow = () => {
      setSpaceDown(false)
      setPeeking(false)
    }
    window.addEventListener("keydown", onKeyDown)
    window.addEventListener("keyup", onKeyUp)
    window.addEventListener("blur", onBlurWindow)
    return () => {
      window.removeEventListener("keydown", onKeyDown)
      window.removeEventListener("keyup", onKeyUp)
      window.removeEventListener("blur", onBlurWindow)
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
  }, [containerRef])

  const dpr = typeof window !== "undefined" ? Math.min(2, window.devicePixelRatio || 1) : 1
  React.useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || !composed) return
    drawGlyphGrid(
      canvas,
      { lines: composed.lines, cols: composed.cols, rows: composed.rows, colors: composed.colors },
      {
        background,
        foreground,
        mode,
        dpr,
        fontFamily,
        gridLines,
        rulers,
        selection,
        ghostCells: ghost?.cells ?? null,
        ghostChar: ghost?.char ?? null,
        textCursor: tool === "text" ? textCursor : null,
      },
    )
  }, [
    composed,
    background,
    foreground,
    mode,
    dpr,
    fontFamily,
    gridLines,
    rulers,
    selection,
    ghost,
    textCursor,
    tool,
  ])

  /** Convert client coordinates to a cell, honoring the current zoom and pan. */
  const cellCoord = (clientX: number, clientY: number): { col: number; row: number; index: number } | null => {
    const el = containerRef.current
    const current = stateRef.current.doc
    if (!el || !current) return null
    const { zoom: z, pan: p } = stateRef.current
    const rect = el.getBoundingClientRect()
    const cell = baseCellSize(stateRef.current.mode)
    const cw = current.cols * cell.w
    const ch = current.rows * cell.h
    const mx = clientX - rect.left - rect.width / 2
    const my = clientY - rect.top - rect.height / 2
    const x = (mx - p.x) / z + cw / 2
    const y = (my - p.y) / z + ch / 2
    const col = Math.floor(x / cell.w)
    const row = Math.floor(y / cell.h)
    if (col < 0 || col >= current.cols || row < 0 || row >= current.rows) return null
    return { col, row, index: row * current.cols + col }
  }

  const shapeCellsAt = (shapeTool: ShapeTool, start: { x: number; y: number }, end: { x: number; y: number }) => {
    const current = stateRef.current.doc
    if (!current) return [] as number[]
    const raw = rasterShape(current.cols, shapeTool, start.x, start.y, end.x, end.y)
    return expandMirrorCells(current.cols, current.rows, raw, stateRef.current.mirrorX, stateRef.current.mirrorY)
  }

  const paintBrushAt = (centerIndex: number, force: boolean) => {
    const drag = dragRef.current
    if (!drag || drag.kind !== "brush") return
    if (!force && centerIndex === drag.lastCell) return
    drag.lastCell = centerIndex
    const current = liveDocRef.current
    if (!current) return
    const { cols, rows } = current
    const centerCol = centerIndex % cols
    const centerRow = Math.floor(centerIndex / cols)
    const radius = Math.floor(Math.max(1, stateRef.current.brushSize) / 2)
    const cells: number[] = []
    for (let dy = -radius; dy <= radius; dy++) {
      for (let dx = -radius; dx <= radius; dx++) {
        const col = centerCol + dx
        const row = centerRow + dy
        if (col >= 0 && col < cols && row >= 0 && row < rows) cells.push(row * cols + col)
      }
    }
    const expanded = expandMirrorCells(cols, rows, cells, stateRef.current.mirrorX, stateRef.current.mirrorY)
    const next = setCells(current, expanded, drag.value, drag.color)
    if (next === current) return
    liveDocRef.current = next
    onLiveDoc(next)
  }

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const current = stateRef.current.doc
    if (!current || !composed) return
    const el = containerRef.current
    try {
      el?.focus({ preventScroll: true })
    } catch {
      // Focus can fail in synthetic tests; editing still works.
    }
    const isPan = tool === "pan" || spaceDown || e.button === 1 || e.button === 2
    try {
      e.currentTarget.setPointerCapture(e.pointerId)
    } catch {
      // Synthetic pointer events may not have an active browser pointer.
    }
    if (isPan) {
      dragRef.current = {
        kind: "pan",
        startX: e.clientX,
        startY: e.clientY,
        startPan: { ...stateRef.current.pan },
      }
      return
    }
    const coord = cellCoord(e.clientX, e.clientY)
    if (!coord) {
      if (tool === "marquee") onSelectionChange(null)
      return
    }
    if (e.altKey || tool === "eyedropper") {
      onPickCell(coord.index)
      return
    }
    if (tool === "text") {
      onTextClick(coord.index)
      return
    }
    if (tool === "fill") {
      const next = floodFill(current, coord.index, stateRef.current.brushGlyph, {
        matchColor: stateRef.current.fillMatchColor,
        color: stateRef.current.paintColor,
      })
      if (next !== current) {
        liveDocRef.current = next
        onCommitDoc(next)
      }
      return
    }
    if (tool === "marquee") {
      const currentSelection = stateRef.current.selection
      const inside =
        currentSelection &&
        coord.col >= currentSelection.x &&
        coord.col < currentSelection.x + currentSelection.w &&
        coord.row >= currentSelection.y &&
        coord.row < currentSelection.y + currentSelection.h
      if (inside && currentSelection) {
        dragRef.current = {
          kind: "move-selection",
          baseDoc: current,
          baseSelection: { ...currentSelection },
          origin: { x: coord.col, y: coord.row },
          strokeStarted: false,
        }
      } else {
        dragRef.current = { kind: "marquee", anchor: { x: coord.col, y: coord.row } }
        onSelectionChange(normalizeSelection({ x: coord.col, y: coord.row }, { x: coord.col, y: coord.row }))
      }
      return
    }
    if (SHAPE_TOOLS.includes(tool)) {
      const shapeTool = tool as ShapeTool
      dragRef.current = { kind: "shape", tool: shapeTool, start: { x: coord.col, y: coord.row } }
      setGhost({
        cells: shapeCellsAt(shapeTool, { x: coord.col, y: coord.row }, { x: coord.col, y: coord.row }),
        char: stateRef.current.brushGlyph,
      })
      return
    }
    if (tool === "add" || tool === "stamp" || tool === "erase") {
      const value =
        tool === "erase" ? " " : tool === "stamp" ? stampChar || brushGlyph : stateRef.current.brushGlyph
      const color: CellColor | "clear" = tool === "erase" ? "clear" : (stateRef.current.paintColor ?? {})
      onBeginStroke()
      dragRef.current = { kind: "brush", value, color, lastCell: -1 }
      liveDocRef.current = current
      paintBrushAt(coord.index, true)
    }
  }

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current
    if (!drag) return
    if (drag.kind === "pan") {
      setPan({
        x: drag.startPan.x + (e.clientX - drag.startX),
        y: drag.startPan.y + (e.clientY - drag.startY),
      })
      return
    }
    if (drag.kind === "brush") {
      const coord = cellCoord(e.clientX, e.clientY)
      if (!coord) return
      paintBrushAt(coord.index, false)
      return
    }
    if (drag.kind === "marquee") {
      const coord = cellCoord(e.clientX, e.clientY)
      if (!coord) return
      onSelectionChange(normalizeSelection(drag.anchor, { x: coord.col, y: coord.row }))
      return
    }
    if (drag.kind === "move-selection") {
      const coord = cellCoord(e.clientX, e.clientY)
      if (!coord) return
      const dx = coord.col - drag.origin.x
      const dy = coord.row - drag.origin.y
      if (dx === 0 && dy === 0) return
      if (!drag.strokeStarted) {
        onBeginStroke()
        drag.strokeStarted = true
      }
      const result = moveSelection(drag.baseDoc, drag.baseSelection, dx, dy)
      liveDocRef.current = result.doc
      onLiveDoc(result.doc, result.selection)
      return
    }
    if (drag.kind === "shape") {
      const coord = cellCoord(e.clientX, e.clientY)
      if (!coord) return
      setGhost({
        cells: shapeCellsAt(drag.tool, drag.start, { x: coord.col, y: coord.row }),
        char: stateRef.current.brushGlyph,
      })
    }
  }

  const finishPointer = (e: React.PointerEvent<HTMLDivElement>, cancelled: boolean) => {
    const drag = dragRef.current
    dragRef.current = null
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId)
    }
    if (!drag) return
    if (drag.kind === "brush") {
      onEndStroke()
      return
    }
    if (drag.kind === "move-selection") {
      if (drag.strokeStarted) onEndStroke()
      return
    }
    if (drag.kind === "shape") {
      const current = liveDocRef.current
      const coord = cancelled ? null : cellCoord(e.clientX, e.clientY)
      setGhost(null)
      if (!cancelled && current) {
        const end = coord ? { x: coord.col, y: coord.row } : drag.start
        const cells = shapeCellsAt(drag.tool, drag.start, end)
        const next = setCells(
          current,
          cells,
          stateRef.current.brushGlyph,
          stateRef.current.paintColor ?? {},
        )
        if (next !== current) {
          liveDocRef.current = next
          onCommitDoc(next)
        }
      }
    }
  }

  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => finishPointer(e, false)
  const onPointerCancel = (e: React.PointerEvent<HTMLDivElement>) => finishPointer(e, true)

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (!stateRef.current.doc) return
    if (isTypingTarget(e.target)) return
    const key = e.key
    const mod = e.ctrlKey || e.metaKey
    const activeTool = stateRef.current.tool
    if (activeTool === "text" && stateRef.current.textCursor !== null) {
      if (mod || e.altKey) return
      if (key === "Backspace") {
        e.preventDefault()
        onTextBackspace()
      } else if (key === "Delete") {
        e.preventDefault()
        onTextDelete()
      } else if (key === "Enter") {
        e.preventDefault()
        onTextKey("Enter")
      } else if (key === "Escape") {
        e.preventDefault()
        onTextEscape()
      } else if (key === "ArrowLeft") {
        e.preventDefault()
        onTextMove(-1, 0)
      } else if (key === "ArrowRight") {
        e.preventDefault()
        onTextMove(1, 0)
      } else if (key === "ArrowUp") {
        e.preventDefault()
        onTextMove(0, -1)
      } else if (key === "ArrowDown") {
        e.preventDefault()
        onTextMove(0, 1)
      } else if (key.length === 1) {
        e.preventDefault()
        onTextKey(key)
      }
      return
    }
    if (mod && key.toLowerCase() === "c") {
      e.preventDefault()
      onCopy()
    } else if (mod && key.toLowerCase() === "v") {
      e.preventDefault()
      onPaste()
    } else if (key === "Delete" || key === "Backspace") {
      e.preventDefault()
      onDeleteSelection()
    }
  }

  const changeZoom = (factor: number) => {
    setZoom((z) => clamp(z * factor, MIN_ZOOM, MAX_ZOOM))
  }

  const cell = baseCellSize(mode)
  const gridWidth = (doc?.cols ?? 1) * cell.w
  const gridHeight = (doc?.rows ?? 1) * cell.h
  const grab = tool === "pan" || spaceDown

  return (
    <div
      ref={containerRef}
      tabIndex={0}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
      onContextMenu={(e) => e.preventDefault()}
      onKeyDown={onKeyDown}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      className={cn(
        "relative flex-1 touch-none overflow-hidden bg-muted/30 outline-none select-none",
        grab ? "cursor-grab active:cursor-grabbing" : "cursor-crosshair",
        focused && "ring-1 ring-primary/30 ring-inset",
      )}
    >
      {doc && composed ? (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <div
            style={{
              transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
              transformOrigin: "center center",
            }}
          >
            <div className="relative" style={{ width: `${gridWidth}px`, height: `${gridHeight}px` }}>
              <canvas ref={canvasRef} className="block rounded-xl shadow-xs" />
              {peeking && originalImage ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={originalImage.src}
                  alt={t.peekActive}
                  className="absolute inset-0 size-full rounded-xl object-contain shadow-xs"
                  draggable={false}
                />
              ) : null}
            </div>
          </div>
        </div>
      ) : (
        <div className="flex size-full flex-col items-center justify-center gap-3 text-center">
          <div className="flex size-14 items-center justify-center rounded-xl border border-border bg-card text-primary shadow-xs">
            <ScanLine className="size-5" />
          </div>
          <div>
            <p className="text-sm font-medium text-foreground">{t.dropAnywhere}</p>
            <p className="mt-1 text-xs text-muted-foreground">PNG, JPG, WebP</p>
          </div>
        </div>
      )}

      <div
        onPointerDown={(e) => e.stopPropagation()}
        onWheel={(e) => e.stopPropagation()}
        className="absolute right-4 bottom-4 flex flex-wrap items-center gap-2 rounded-xl border border-border bg-card/90 px-2 py-1.5 shadow-xs backdrop-blur-xs"
      >
        <div className="flex items-center gap-0.5">
          <Button type="button" variant="ghost" size="icon-sm" onClick={() => changeZoom(1 / 1.25)} aria-label={t.zoomOut}>
            <Minus className="size-4" />
          </Button>
          <span className="w-12 text-center font-mono text-xs tabular-nums text-foreground">
            {Math.round(zoom * 100)}%
          </span>
          <Button type="button" variant="ghost" size="icon-sm" onClick={() => changeZoom(1.25)} aria-label={t.zoomIn}>
            <Plus className="size-4" />
          </Button>
          <Button type="button" variant="ghost" size="icon-sm" onClick={fitToScreen} aria-label={t.fitToScreen}>
            <Maximize2 className="size-4" />
          </Button>
        </div>
        {doc && composed ? (
          <>
            <span className="h-5 w-px bg-border" />
            <span className="px-1 font-mono text-[11px] tabular-nums text-muted-foreground">
              {formatMessage(t.gridInfo, {
                cols: composed.cols,
                rows: composed.rows,
                glyphs: composed.glyphs.toLocaleString(),
              })}
            </span>
            <span className="h-5 w-px bg-border" />
            <Button
              type="button"
              variant={peeking ? "default" : "ghost"}
              size="icon-sm"
              aria-label={t.peekOriginal}
              title={t.peekOriginal}
              disabled={!originalImage}
              onPointerDown={(e) => {
                try {
                  e.currentTarget.setPointerCapture(e.pointerId)
                } catch {
                  // Synthetic pointer events may not have an active browser pointer.
                }
                setPeeking(true)
              }}
              onPointerUp={() => setPeeking(false)}
              onPointerCancel={() => setPeeking(false)}
              onLostPointerCapture={() => setPeeking(false)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") setPeeking(true)
              }}
              onKeyUp={() => setPeeking(false)}
              className={cn(peeking && "text-primary-foreground")}
            >
              <Eye className="size-4" />
            </Button>
          </>
        ) : null}
      </div>
    </div>
  )
}
