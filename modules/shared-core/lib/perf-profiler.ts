"use client"

import * as React from "react"
import { COMPUTE_BASE } from "@/modules/shared-core/lib/compute-bridge"

export interface PerfSample {
  fps: number
  latencyMs: number
  tier: "Browser Worker" | "Python FastAPI"
}

let latencyMs = 0
let tier: PerfSample["tier"] = "Browser Worker"
const listeners = new Set<(sample: PerfSample) => void>()

export function reportLatency(ms: number, viaServer = false) {
  latencyMs = ms
  tier = viaServer ? "Python FastAPI" : "Browser Worker"
  for (const listener of listeners) listener({ fps: 0, latencyMs, tier })
}

export function getLatency(): { latencyMs: number; tier: PerfSample["tier"] } {
  return { latencyMs, tier }
}

export async function probeEngineTier(): Promise<PerfSample["tier"]> {
  try {
    const res = await fetch(`${COMPUTE_BASE}/health`, { signal: AbortSignal.timeout(1200) })
    if (res.ok) return "Python FastAPI"
  } catch {
    // offline
  }
  return "Browser Worker"
}

export function usePerfSample(pollMs = 500): PerfSample {
  const [sample, setSample] = React.useState<PerfSample>({ fps: 0, latencyMs: 0, tier: "Browser Worker" })

  React.useEffect(() => {
    let alive = true
    let frames = 0
    let last = performance.now()
    let raf = 0
    const tick = (now: number) => {
      if (!alive) return
      frames++
      if (now - last >= pollMs) {
        const fps = (frames * 1000) / (now - last)
        frames = 0
        last = now
        setSample({ fps, latencyMs, tier })
      }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    const unsubscribe = (next: PerfSample) => {
      if (alive) setSample((prev) => ({ ...prev, latencyMs: next.latencyMs, tier: next.tier }))
    }
    listeners.add(unsubscribe)
    void probeEngineTier().then((nextTier) => {
      if (alive && latencyMs === 0) setSample((prev) => ({ ...prev, tier: nextTier }))
    })
    return () => {
      alive = false
      cancelAnimationFrame(raf)
      listeners.delete(unsubscribe)
    }
  }, [pollMs])

  return sample
}
