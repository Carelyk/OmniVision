/// <reference lib="webworker" />

export interface KernelRequest {
  id: number
  code: string
  width: number
  height: number
  data: ArrayBuffer
  params: Record<string, unknown>
}

export interface KernelResponse {
  id: number
  ok: boolean
  image?: { width: number; height: number; data: ArrayBuffer }
  error?: string
  durationMs?: number
  apply?: (ctx: KernelContext) => KernelResult | void
}

export interface KernelContext {
  width: number
  height: number
  data: Uint8ClampedArray
  src: Uint8ClampedArray
  params: Record<string, unknown>
  index: (x: number, y: number) => number
  at: (x: number, y: number) => [number, number, number, number]
  clamp: (v: number, lo: number, hi: number) => number
}

export interface KernelResult {
  data?: Uint8ClampedArray
  note?: string
}

const ctx = self as unknown as DedicatedWorkerGlobalScope

function buildContext(width: number, height: number, src: Uint8ClampedArray, params: Record<string, unknown>): KernelContext {
  const data = new Uint8ClampedArray(src)
  const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v)
  return {
    width,
    height,
    data,
    src,
    params,
    clamp,
    index: (x: number, y: number) => {
      const cx = x < 0 ? 0 : x >= width ? width - 1 : x
      const cy = y < 0 ? 0 : y >= height ? height - 1 : y
      return (cy * width + cx) * 4
    },
    at: (x: number, y: number) => {
      const i = (Math.min(height - 1, Math.max(0, y)) * width + Math.min(width - 1, Math.max(0, x))) * 4
      return [src[i], src[i + 1], src[i + 2], src[i + 3]]
    },
  }
}

ctx.onmessage = (event: MessageEvent<KernelRequest>) => {
  const { id, code, width, height, data, params } = event.data
  const src = new Uint8ClampedArray(data)
  const context = buildContext(width, height, src, params ?? {})
  const started = performance.now()
  try {
    const factory = new Function("ctx", `"use strict";\n${code}\n;return typeof apply === "function" ? apply(ctx) : null`)
    const result = factory(context) as KernelResult | void
    const out = result?.data instanceof Uint8ClampedArray ? result.data : context.data
    const buffer = out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength) as ArrayBuffer
    const response: KernelResponse = {
      id,
      ok: true,
      image: { width, height, data: buffer },
      durationMs: performance.now() - started,
    }
    ctx.postMessage(response, [buffer])
  } catch (error) {
    const response: KernelResponse = {
      id,
      ok: false,
      error: error instanceof Error ? error.message : String(error),
      durationMs: performance.now() - started,
    }
    ctx.postMessage(response)
  }
}

export {}
