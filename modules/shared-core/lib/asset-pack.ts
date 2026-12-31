import JSZip from "jszip"
import { makeCanvas } from "@/modules/shared-core/lib/image-io"

export interface AssetPackInput {
  title: string
  accent: string
  background: string
  source?: ImageData | null
}

function pngBlob(canvas: HTMLCanvasElement, type = "image/png", quality?: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("encode failed"))), type, quality)
  })
}

function drawIcon(canvas: HTMLCanvasElement, size: number, background: string, accent: string, title: string) {
  const ctx = canvas.getContext("2d")
  if (!ctx) return
  canvas.width = size
  canvas.height = size
  ctx.clearRect(0, 0, size, size)
  const unit = size / 64
  const r = 14 * unit
  ctx.fillStyle = background
  ctx.beginPath()
  ctx.roundRect(0, 0, size, size, r)
  ctx.fill()
  // 2x4 Braille dot motif
  const dots: Array<[number, number]> = [
    [24, 15],
    [24, 27],
    [24, 39],
    [24, 51],
    [40, 15],
    [40, 27],
    [40, 51],
  ]
  ctx.fillStyle = accent
  for (const [dx, dy] of dots) {
    ctx.beginPath()
    ctx.arc(dx * unit, dy * unit, 4.5 * unit, 0, Math.PI * 2)
    ctx.fill()
  }
  const initial = (title || "P").trim().slice(0, 1).toUpperCase()
  ctx.font = `600 ${Math.round(size * 0.1)}px monospace`
  ctx.fillStyle = accent
  ctx.textBaseline = "bottom"
  ctx.fillText(initial, size - size * 0.16, size - size * 0.08)
}

function pngToIco(pngBytes: Uint8Array): Uint8Array {
  const header = new Uint8Array(6 + 16)
  const view = new DataView(header.buffer)
  view.setUint16(0, 0, true)
  view.setUint16(2, 1, true)
  view.setUint16(4, 1, true)
  header[6] = 0
  header[7] = 0
  header[8] = 0
  header[9] = 0
  view.setUint16(10, 1, true)
  view.setUint16(12, 32, true)
  view.setUint32(14, pngBytes.length, true)
  view.setUint32(18, header.length, true)
  const out = new Uint8Array(header.length + pngBytes.length)
  out.set(header, 0)
  out.set(pngBytes, header.length)
  return out
}

export async function buildAssetPack(input: AssetPackInput): Promise<{ blob: Blob; entries: string[] }> {
  const zip = new JSZip()
  const sizes = [16, 32, 48, 180, 192, 512]
  const icons: Record<number, HTMLCanvasElement> = {}
  for (const size of sizes) {
    const { canvas } = makeCanvas(size, size)
    drawIcon(canvas, size, input.background, input.accent, input.title)
    icons[size] = canvas
  }
  const iconSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="${input.background}"/><g fill="${input.accent}"><circle cx="24" cy="15" r="4.5"/><circle cx="24" cy="27" r="4.5"/><circle cx="24" cy="39" r="4.5"/><circle cx="24" cy="51" r="4.5"/><circle cx="40" cy="15" r="4.5"/><circle cx="40" cy="27" r="4.5"/><circle cx="40" cy="51" r="4.5"/></g></svg>`
  zip.file("icon.svg", iconSvg)
  const faviconPng = await pngBlob(icons[32])
  const faviconBytes = new Uint8Array(await faviconPng.arrayBuffer())
  zip.file("favicon.ico", pngToIco(faviconBytes))
  zip.file("apple-touch-icon.png", await pngBlob(icons[180]))
  zip.file("icon-192.png", await pngBlob(icons[192]))
  zip.file("icon-512.png", await pngBlob(icons[512]))

  const { canvas: og } = makeCanvas(1200, 630)
  const octx = og.getContext("2d")
  if (octx) {
    octx.fillStyle = input.background
    octx.fillRect(0, 0, 1200, 630)
    const gradient = octx.createLinearGradient(0, 0, 1200, 630)
    gradient.addColorStop(0, input.accent)
    gradient.addColorStop(1, input.background)
    octx.fillStyle = gradient
    octx.font = "700 96px sans-serif"
    octx.fillText(input.title || "OmniVision", 80, 330)
    octx.fillStyle = input.accent
    octx.font = "500 36px monospace"
    octx.fillText("Client-side ASCII, Braille & vision studio", 84, 410)
  }
  zip.file("og-image.png", await pngBlob(og))

  const { canvas: preview } = makeCanvas(512, 512)
  const pctx = preview.getContext("2d")
  if (pctx) {
    pctx.fillStyle = input.background
    pctx.fillRect(0, 0, 512, 512)
    if (input.source) {
      const tmp = document.createElement("canvas")
      tmp.width = input.source.width
      tmp.height = input.source.height
      tmp.getContext("2d")?.putImageData(input.source, 0, 0)
      pctx.drawImage(tmp, 0, 0, 512, 512)
    } else {
      pctx.drawImage(icons[512], 0, 0)
    }
  }
  const entries = ["icon.svg", "favicon.ico", "apple-touch-icon.png", "icon-192.png", "icon-512.png", "og-image.png"]
  try {
    zip.file("preview.webp", await pngBlob(preview, "image/webp", 0.9))
    entries.push("preview.webp")
  } catch {
    zip.file("preview.png", await pngBlob(preview))
    entries.push("preview.png")
  }
  try {
    zip.file("preview.avif", await pngBlob(preview, "image/avif", 0.8))
    entries.push("preview.avif")
  } catch {
    // Browser without AVIF encoder; skip quietly.
  }
  zip.file(
    "manifest.json",
    JSON.stringify({ name: input.title, icons: { "192": "/icon-192.png", "512": "/icon-512.png" }, theme_color: input.background }, null, 2),
  )
  entries.push("manifest.json")
  const blob = await zip.generateAsync({ type: "blob" })
  return { blob, entries }
}
