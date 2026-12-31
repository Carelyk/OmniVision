/// <reference lib="webworker" />

import { applyVisionOp, type RawImage } from "../modules/shared-core/lib/vision-ops"

export interface VisionWorkerRequest {
  id: number
  op: string
  image: { width: number; height: number; data: ArrayBuffer }
  params: Record<string, unknown>
}

export interface VisionWorkerResponse {
  id: number
  ok: boolean
  image?: { width: number; height: number; data: ArrayBuffer }
  applied?: boolean
  note?: string
  error?: string
}

const ctx = self as unknown as DedicatedWorkerGlobalScope

ctx.onmessage = (event: MessageEvent<VisionWorkerRequest>) => {
  const { id, op, image, params } = event.data
  try {
    const input: RawImage = {
      width: image.width,
      height: image.height,
      data: new Uint8ClampedArray(image.data),
    }
    const out = applyVisionOp(input, op, params)
    const buffer = out.image.data.buffer.slice(
      out.image.data.byteOffset,
      out.image.data.byteOffset + out.image.data.byteLength,
    ) as ArrayBuffer
    const response: VisionWorkerResponse = {
      id,
      ok: true,
      applied: out.applied,
      note: out.note,
      image: { width: out.image.width, height: out.image.height, data: buffer },
    }
    ctx.postMessage(response, [buffer])
  } catch (error) {
    const response: VisionWorkerResponse = {
      id,
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    }
    ctx.postMessage(response)
  }
}

export {}
