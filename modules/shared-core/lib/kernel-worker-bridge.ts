import type { RawImage } from "@/modules/shared-core/lib/vision-ops"

interface PendingKernel {
  resolve: (value: { image: RawImage; durationMs: number }) => void
  reject: (reason: string) => void
}

let kernelWorker: Worker | null = null
let kernelCounter = 0
const kernelPending = new Map<number, PendingKernel>()

function getKernelWorker(): Worker | null {
  if (typeof window === "undefined" || typeof Worker === "undefined") return null
  if (kernelWorker) return kernelWorker
  try {
    kernelWorker = new Worker(new URL("../../../workers/kernel.worker.ts", import.meta.url), { type: "module" })
    kernelWorker.onmessage = (
      event: MessageEvent<{ id: number; ok: boolean; error?: string; durationMs?: number; image?: { width: number; height: number; data: ArrayBuffer } }>,
    ) => {
      const entry = kernelPending.get(event.data.id)
      if (!entry) return
      kernelPending.delete(event.data.id)
      if (event.data.ok && event.data.image) {
        entry.resolve({
          image: {
            width: event.data.image.width,
            height: event.data.image.height,
            data: new Uint8ClampedArray(event.data.image.data),
          },
          durationMs: event.data.durationMs ?? 0,
        })
      } else {
        entry.reject(event.data.error ?? "Kernel failed")
      }
    }
    kernelWorker.onerror = () => {
      for (const [, entry] of kernelPending) entry.reject("Kernel worker crashed")
      kernelPending.clear()
      kernelWorker = null
    }
    return kernelWorker
  } catch {
    kernelWorker = null
    return null
  }
}

function invoke(code: string, image: RawImage, params: Record<string, unknown>): Promise<{ image: RawImage; durationMs: number }> | null {
  const worker = getKernelWorker()
  if (!worker) return null
  const id = ++kernelCounter
  const buffer = image.data.buffer.slice(image.data.byteOffset, image.data.byteOffset + image.data.byteLength) as ArrayBuffer
  return new Promise((resolve, reject) => {
    kernelPending.set(id, { resolve, reject })
    try {
      worker.postMessage({ id, code, params, width: image.width, height: image.height, data: buffer }, [buffer])
    } catch (error) {
      kernelPending.delete(id)
      reject(error instanceof Error ? error.message : String(error))
    }
  })
}

/** Run a user kernel; resolves null when the worker cannot run or the kernel throws. */
export async function runJsKernel(
  image: RawImage,
  code: string,
  params: Record<string, unknown> = {},
): Promise<{ image: RawImage; durationMs: number } | null> {
  const pending = invoke(code, image, params)
  if (!pending) return null
  try {
    const value = await pending
    return value && value.image ? value : null
  } catch {
    return null
  }
}

/** Throwing variant used by the Tool Hub script editor so errors surface to the user. */
export async function runJsKernelStrict(
  image: RawImage,
  code: string,
  params: Record<string, unknown> = {},
): Promise<{ image: RawImage; durationMs: number }> {
  const pending = invoke(code, image, params)
  if (!pending) throw new Error("Kernel Web Worker is unavailable")
  return pending
}

export const DEFAULT_KERNEL_CODE = `// ctx.width, ctx.height, ctx.src (input), ctx.data (output), ctx.params
const amount = Number(ctx.params.amount ?? 1)
for (let i = 0; i < ctx.data.length; i += 4) {
  ctx.data[i] = ctx.clamp(ctx.src[i] * amount, 0, 255)
  ctx.data[i + 1] = ctx.clamp(ctx.src[i + 1] * amount, 0, 255)
  ctx.data[i + 2] = ctx.clamp(ctx.src[i + 2] * amount, 0, 255)
  ctx.data[i + 3] = ctx.src[i + 3]
}
return { note: "Brightness x" + amount }`
