export interface ImageDataResult {
  width: number
  height: number
  data: Uint8ClampedArray
}

export async function blobToImageData(blob: Blob): Promise<ImageDataResult> {
  const bitmap = await createImageBitmap(blob)
  const canvas = document.createElement("canvas")
  canvas.width = bitmap.width
  canvas.height = bitmap.height
  const ctx = canvas.getContext("2d", { willReadFrequently: true })
  if (!ctx) throw new Error("Canvas 2D context unavailable")
  ctx.drawImage(bitmap, 0, 0)
  bitmap.close()
  const image = ctx.getImageData(0, 0, canvas.width, canvas.height)
  return { width: image.width, height: image.height, data: image.data }
}

export function imageDataToCanvas(image: ImageDataResult): HTMLCanvasElement {
  const canvas = document.createElement("canvas")
  canvas.width = image.width
  canvas.height = image.height
  const ctx = canvas.getContext("2d")
  if (ctx) {
    const data = new ImageData(new Uint8ClampedArray(image.data), image.width, image.height)
    ctx.putImageData(data, 0, 0)
  }
  return canvas
}

export async function imageDataToBlob(image: ImageDataResult, type = "image/png", quality?: number): Promise<Blob> {
  const canvas = imageDataToCanvas(image)
  return await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob)
        else reject(new Error("Failed to encode image blob"))
      },
      type,
      quality,
    )
  })
}

export async function blobToBitmap(blob: Blob): Promise<ImageBitmap> {
  return await createImageBitmap(blob)
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement("a")
  a.href = url
  a.download = filename
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function makeCanvas(width: number, height: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement("canvas")
  canvas.width = Math.max(1, Math.round(width))
  canvas.height = Math.max(1, Math.round(height))
  const ctx = canvas.getContext("2d", { willReadFrequently: true })
  if (!ctx) throw new Error("Canvas 2D context unavailable")
  return { canvas, ctx }
}

export function toImageData(image: ImageDataResult): ImageData {
  return new ImageData(new Uint8ClampedArray(image.data), image.width, image.height)
}
