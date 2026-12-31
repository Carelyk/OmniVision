"use client"

import * as React from "react"
import { Activity, Gauge, X } from "lucide-react"
import { Button } from "@/modules/shared-core/components/ui/button"
import { usePerfSample } from "@/modules/shared-core/lib/perf-profiler"
import { openPerf, useStudio } from "@/modules/shared-core/state/studio-store"
import { cn } from "@/modules/shared-core/lib/utils"

const HISTORY = 40

export function PerfHud() {
  const open = useStudio((s) => s.perfOpen)
  const undoDepth = useStudio((s) => s.undoDepth)
  const redoDepth = useStudio((s) => s.redoDepth)
  const sample = usePerfSample(500)
  const [fpsHistory, setFpsHistory] = React.useState<number[]>([])
  const [latencyHistory, setLatencyHistory] = React.useState<number[]>([])

  React.useEffect(() => {
    if (!open) return
    const id = window.setInterval(() => {
      setFpsHistory((prev) => [...prev.slice(-(HISTORY - 1)), sample.fps])
      setLatencyHistory((prev) => [...prev.slice(-(HISTORY - 1)), sample.latencyMs])
    }, 500)
    return () => window.clearInterval(id)
  }, [open, sample.fps, sample.latencyMs])

  if (!open) return null

  return (
    <div
      className="fixed bottom-24 right-3 z-40 w-64 rounded-xl border border-border bg-card/95 p-2.5 shadow-lg backdrop-blur-xs"
      role="region"
      aria-label="Performance Profiler HUD"
    >
      <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold">
        <Activity className="size-3.5" />
        Performance Profiler
        <Button
          type="button"
          size="icon-sm"
          variant="ghost"
          className="ml-auto size-5"
          onClick={() => openPerf(false)}
          aria-label="Close performance profiler"
        >
          <X className="size-3" />
        </Button>
      </div>
      <div className="grid grid-cols-2 gap-1.5 text-[10px]">
        <div className="rounded-md border border-border bg-background p-1.5">
          <div className="text-muted-foreground">Canvas FPS</div>
          <div className="font-mono text-sm font-semibold">{sample.fps.toFixed(1)}</div>
        </div>
        <div className="rounded-md border border-border bg-background p-1.5">
          <div className="text-muted-foreground">Filter latency</div>
          <div className="font-mono text-sm font-semibold">{sample.latencyMs.toFixed(1)} ms</div>
        </div>
      </div>
      <div className="mt-1.5 rounded-md border border-border bg-background p-1.5 text-[10px]">
        <div className="text-muted-foreground">Active compute tier</div>
        <div
          className={cn(
            "mt-0.5 inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold",
            sample.tier === "Python FastAPI" ? "bg-primary/15 text-foreground" : "bg-muted text-muted-foreground",
          )}
        >
          <Gauge className="size-3" />
          {sample.tier}
        </div>
      </div>
      <div className="mt-1.5 text-[10px] text-muted-foreground">
        <div className="flex items-center justify-between">
          <span>FPS trend</span>
          <span className="font-mono">{fpsHistory.length ? `${Math.min(...fpsHistory).toFixed(0)}-${Math.max(...fpsHistory).toFixed(0)}` : "-"}</span>
        </div>
        <Sparkline values={fpsHistory} max={Math.max(60, ...fpsHistory)} color="currentColor" />
        <div className="mt-1 flex items-center justify-between">
          <span>Latency trend</span>
          <span className="font-mono">{latencyHistory.length ? `${Math.max(...latencyHistory).toFixed(0)} ms max` : "-"}</span>
        </div>
        <Sparkline values={latencyHistory} max={Math.max(10, ...latencyHistory)} color="#8b5cf6" />
      </div>
      <div className="mt-1.5 flex items-center justify-between border-t border-border pt-1.5 font-mono text-[10px] text-muted-foreground">
        <span>Undo stack {undoDepth}</span>
        <span>Redo stack {redoDepth}</span>
      </div>
    </div>
  )
}

function Sparkline({ values, max, color }: { values: number[]; max: number; color: string }) {
  if (values.length < 2) {
    return <svg viewBox="0 0 100 16" className="mt-0.5 h-4 w-full" aria-hidden="true" />
  }
  const points = values
    .map((value, index) => {
      const x = (index / (values.length - 1)) * 100
      const y = 15 - Math.min(1, Math.max(0, value / (max || 1))) * 14
      return `${x.toFixed(1)},${y.toFixed(1)}`
    })
    .join(" ")
  return (
    <svg viewBox="0 0 100 16" className="mt-0.5 h-4 w-full" preserveAspectRatio="none" aria-hidden="true">
      <polyline points={points} fill="none" stroke={color} strokeWidth="1.2" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  )
}
