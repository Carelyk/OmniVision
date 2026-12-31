import type { RawImage } from "@/modules/shared-core/lib/vision-ops"

let worker: Worker | null = null
let counter = 0
const pending = new Map<
  number,
  { resolve: (value: { image: RawImage; applied: boolean; note?: string } | null) => void }
>()

function getWorker(): Worker | null {
  if (typeof window === "undefined" || typeof Worker === "undefined") return null
  if (worker) return worker
  try {
    worker = new Worker(new URL("../../../workers/vision.worker.ts", import.meta.url), { type: "module" })
    worker.onmessage = (event: MessageEvent<{ id: number; ok: boolean; applied?: boolean; note?: string; image?: { width: number; height: number; data: ArrayBuffer }; error?: string }>) => {
      const entry = pending.get(event.data.id)
      if (!entry) return
      pending.delete(event.data.id)
      if (event.data.ok && event.data.image) {
        entry.resolve({
          image: {
            width: event.data.image.width,
            height: event.data.image.height,
            data: new Uint8ClampedArray(event.data.image.data),
          },
          applied: event.data.applied ?? true,
          note: event.data.note,
        })
      } else {
        entry.resolve(null)
      }
    }
    worker.onerror = () => {
      for (const [, entry] of pending) entry.resolve(null)
      pending.clear()
      worker = null
    }
    return worker
  } catch {
    worker = null
    return null
  }
}

export function runVisionWorker(
  image: RawImage,
  op: string,
  params: Record<string, unknown>,
): Promise<{ image: RawImage; applied: boolean; note?: string } | null> {
  const w = getWorker()
  if (!w) return Promise.resolve(null)
  const id = ++counter
  const buffer = image.data.buffer.slice(image.data.byteOffset, image.data.byteOffset + image.data.byteLength) as ArrayBuffer
  return new Promise((resolve) => {
    pending.set(id, { resolve })
    try {
      w.postMessage({ id, op, params, image: { width: image.width, height: image.height, data: buffer } }, [buffer])
    } catch {
      pending.delete(id)
      resolve(null)
    }
  })
}
