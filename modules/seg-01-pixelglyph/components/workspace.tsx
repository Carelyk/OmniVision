"use client"

import * as React from "react"
import { Eye, Maximize2, Minus, Plus, ScanLine } from "lucide-react"
import { Button } from "@/modules/shared-core/components/ui/button"
import { formatMessage, type Messages } from "@/modules/seg-01-pixelglyph/lib/i18n"
import { baseCellSize } from "@/modules/seg-01-pixelglyph/lib/presets"
import { drawGlyphGrid } from "@/modules/seg-01-pixelglyph/lib/render"
import type { EditTool, GlyphMode } from "@/modules/seg-01-pixelglyph/lib/types"
import { cn } from "@/modules/shared-core/lib/utils"

export interface GridData {
  lines: string[]
  cols: number
  rows: number
  glyphs: number
}

const MIN_ZOOM = 0.2;
const MAX_ZOOM = 6;
const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);

export function Workspace({
  grid,
  mode,
  background,
  foreground,
  fontFamily,
  originalImage,
  tool,
  brushSize,
  fitToken,
  onStrokeStart,
  onStrokeEnd,
  onPaint,
  containerRef,
  t,
}: {
  grid: GridData | null
  mode: GlyphMode
  background: string
  foreground: string
  fontFamily: string
  originalImage: HTMLImageElement | null
  tool: EditTool
  brushSize: number
  fitToken: number
  onStrokeStart: () => void
  onStrokeEnd: () => void
  onPaint: (cells: number[], value: string) => void
  containerRef: React.RefObject<HTMLDivElement | null>
  t: Messages
}) {
  const canvasRef = React.useRef<HTMLCanvasElement | null>(null);
  const [zoom, setZoom] = React.useState(1);
  const [pan, setPan] = React.useState({ x: 0, y: 0 });
  const [spaceDown, setSpaceDown] = React.useState(false);
  const [peeking, setPeeking] = React.useState(false);
  const dragRef = React.useRef<{
    kind: "pan" | "paint"
    startX: number
    startY: number
    startPan: { x: number; y: number }
    lastCell: number
    value: string
  } | null>(null);
  const stateRef = React.useRef({ zoom, pan, grid, tool, brushSize, mode });
  React.useEffect(() => {
    stateRef.current = { zoom, pan, grid, tool, brushSize, mode };
  }, [zoom, pan, grid, tool, brushSize, mode]);

  const fitToScreen = React.useCallback(() => {
    const el = containerRef.current;
    const current = stateRef.current.grid;
    if (!el || !current) {
      setZoom(1);
      setPan({ x: 0, y: 0 });
      return;
    }
    const cell = baseCellSize(stateRef.current.mode);
    const cw = current.cols * cell.w;
    const ch = current.rows * cell.h;
    const nextZoom = clamp(
      Math.min((el.clientWidth - 80) / Math.max(1, cw), (el.clientHeight - 120) / Math.max(1, ch), 1.5),
      MIN_ZOOM,
      MAX_ZOOM,
    );
    setZoom(nextZoom);
    setPan({ x: 0, y: 0 });
  }, [containerRef]);

  React.useEffect(() => {
    fitToScreen();
  }, [fitToken, fitToScreen]);

  React.useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target;
      const typing =
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLSelectElement ||
        (target instanceof HTMLElement && target.isContentEditable);
      if (typing) return;
      if (e.code === "Space") {
        e.preventDefault();
        setSpaceDown(true);
      }
      if (e.key.toLowerCase() === "p" && !e.repeat) setPeeking(true);
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === "Space") setSpaceDown(false);
      if (e.key.toLowerCase() === "p") setPeeking(false);
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, []);

  React.useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const { zoom: z, pan: p } = stateRef.current;
      const rect = el.getBoundingClientRect();
      const mx = e.clientX - rect.left - rect.width / 2;
      const my = e.clientY - rect.top - rect.height / 2;
      const factor = Math.exp(-e.deltaY * 0.0015);
      const next = clamp(z * factor, MIN_ZOOM, MAX_ZOOM);
      const ratio = next / z;
      setZoom(next);
      setPan({ x: mx - (mx - p.x) * ratio, y: my - (my - p.y) * ratio });
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [containerRef]);

  React.useEffect(() => {
    if (!grid || !canvasRef.current) return;
    drawGlyphGrid(canvasRef.current, grid.lines, background, foreground, mode, 1, fontFamily);
  }, [grid, background, foreground, mode, fontFamily]);

  const cellAt = (clientX: number, clientY: number): number | null => {
    const el = containerRef.current;
    const current = stateRef.current.grid;
    if (!el || !current) return null;
    const { zoom: z, pan: p } = stateRef.current;
    const rect = el.getBoundingClientRect();
    const cell = baseCellSize(stateRef.current.mode);
    const cw = current.cols * cell.w;
    const ch = current.rows * cell.h;
    const mx = clientX - rect.left - rect.width / 2;
    const my = clientY - rect.top - rect.height / 2;
    const x = (mx - p.x) / z + cw / 2;
    const y = (my - p.y) / z + ch / 2;
    const col = Math.floor(x / cell.w);
    const row = Math.floor(y / cell.h);
    if (col < 0 || col >= current.cols || row < 0 || row >= current.rows) return null;
    return row * current.cols + col;
  };

  const paintAt = (clientX: number, clientY: number, value: string, force: boolean) => {
    const current = stateRef.current.grid;
    const drag = dragRef.current;
    if (!current || !drag) return;
    const center = cellAt(clientX, clientY);
    if (center === null || (!force && center === drag.lastCell)) return;
    drag.lastCell = center;
    const centerCol = center % current.cols;
    const centerRow = (center - centerCol) / current.cols;
    const radius = Math.floor(stateRef.current.brushSize / 2);
    const cells: number[] = [];
    for (let dy = -radius; dy <= radius; dy++) {
      for (let dx = -radius; dx <= radius; dx++) {
        const col = centerCol + dx;
        const row = centerRow + dy;
        if (col >= 0 && col < current.cols && row >= 0 && row < current.rows) {
          cells.push(row * current.cols + col);
        }
      }
    }
    onPaint(cells, value);
  };

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!grid) return;
    const isPan = tool === "pan" || spaceDown || e.button === 1 || e.button === 2;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Synthetic pointer events may not have an active browser pointer.
    }
    if (isPan) {
      dragRef.current = {
        kind: "pan",
        startX: e.clientX,
        startY: e.clientY,
        startPan: { ...pan },
        lastCell: -1,
        value: "",
      };
      return;
    }
    const value = tool === "add" ? (mode === "braille" ? "\u28FF" : "#") : " ";
    onStrokeStart();
    dragRef.current = {
      kind: "paint",
      startX: e.clientX,
      startY: e.clientY,
      startPan: { ...pan },
      lastCell: -1,
      value,
    };
    paintAt(e.clientX, e.clientY, value, true);
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    if (drag.kind === "pan") {
      setPan({
        x: drag.startPan.x + (e.clientX - drag.startX),
        y: drag.startPan.y + (e.clientY - drag.startY),
      });
    } else {
      paintAt(e.clientX, e.clientY, drag.value, false);
    }
  };

  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragRef.current?.kind === "paint") onStrokeEnd();
    dragRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  };

  const changeZoom = (factor: number) => {
    setZoom((z) => clamp(z * factor, MIN_ZOOM, MAX_ZOOM));
  };

  const cell = baseCellSize(mode);
  const gridWidth = (grid?.cols ?? 1) * cell.w;
  const gridHeight = (grid?.rows ?? 1) * cell.h;

  return (
    <div
      ref={containerRef}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onContextMenu={(e) => e.preventDefault()}
      className={cn(
        "relative flex-1 overflow-hidden bg-muted/30 touch-none select-none",
        tool === "pan" || spaceDown ? "cursor-grab active:cursor-grabbing" : "cursor-crosshair",
      )}
    >
      {grid ? (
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
        {grid ? (
          <>
            <span className="h-5 w-px bg-border" />
            <span className="px-1 font-mono text-[11px] tabular-nums text-muted-foreground">
              {formatMessage(t.gridInfo, {
                cols: grid.cols,
                rows: grid.rows,
                glyphs: grid.glyphs.toLocaleString(),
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
                  e.currentTarget.setPointerCapture(e.pointerId);
                } catch {
                  // Synthetic pointer events may not have an active browser pointer.
                }
                setPeeking(true);
              }}
              onPointerUp={() => setPeeking(false)}
              onPointerCancel={() => setPeeking(false)}
              onLostPointerCapture={() => setPeeking(false)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") setPeeking(true);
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
  );
}
