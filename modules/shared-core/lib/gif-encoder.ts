/**
 * Minimal animated GIF89a encoder with a fixed web-safe palette.
 *
 * Uses the 6x6x6 RGB cube (216 entries) plus a 40-step grayscale ramp at
 * indices 216..255 so no external dependency is required.
 */

const PALETTE = buildPalette()

function buildPalette(): Uint8Array {
  const table = new Uint8Array(256 * 3)
  const levels = [0, 51, 102, 153, 204, 255]
  let idx = 0
  for (let r = 0; r < 6; r++) {
    for (let g = 0; g < 6; g++) {
      for (let b = 0; b < 6; b++) {
        table[idx * 3] = levels[r]
        table[idx * 3 + 1] = levels[g]
        table[idx * 3 + 2] = levels[b]
        idx++
      }
    }
  }
  for (let i = 0; i < 40; i++) {
    const v = Math.round((i * 255) / 39)
    table[idx * 3] = v
    table[idx * 3 + 1] = v
    table[idx * 3 + 2] = v
    idx++
  }
  return table
}

function quantize(r: number, g: number, b: number): number {
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  if (max - min < 18) {
    const gray = Math.round((0.299 * r + 0.587 * g + 0.114 * b) / 255 * 39)
    return 216 + Math.max(0, Math.min(39, gray))
  }
  const qr = Math.round(r / 51)
  const qg = Math.round(g / 51)
  const qb = Math.round(b / 51)
  return qr * 36 + qg * 6 + qb
}

class ByteStream {
  private chunks: number[] = []
  push(value: number) {
    this.chunks.push(value & 0xff)
  }
  pushShort(value: number) {
    this.push(value)
    this.push(value >> 8)
  }
  pushAscii(text: string) {
    for (let i = 0; i < text.length; i++) this.push(text.charCodeAt(i))
  }
  pushBytes(bytes: Uint8Array) {
    for (let i = 0; i < bytes.length; i++) this.push(bytes[i])
  }
  toUint8Array(): Uint8Array {
    return new Uint8Array(this.chunks)
  }
}

class BitWriter {
  private bytes: number[] = []
  private accumulator = 0
  private bits = 0
  write(code: number, size: number) {
    this.accumulator |= code << this.bits
    this.bits += size
    while (this.bits >= 8) {
      this.bytes.push(this.accumulator & 0xff)
      this.accumulator >>= 8
      this.bits -= 8
    }
  }
  finish(): number[] {
    if (this.bits > 0) {
      this.bytes.push(this.accumulator & 0xff)
      this.accumulator = 0
      this.bits = 0
    }
    return this.bytes
  }
}

function lzwEncode(indices: Uint8Array, minCodeSize: number): number[] {
  const clearCode = 1 << minCodeSize
  const eoiCode = clearCode + 1
  let codeSize = minCodeSize + 1
  let nextCode = eoiCode + 1
  let table = new Map<number, number>()

  const writer = new BitWriter()
  writer.write(clearCode, codeSize)

  if (indices.length === 0) {
    writer.write(eoiCode, codeSize)
    return writer.finish()
  }

  let current = indices[0]
  for (let i = 1; i < indices.length; i++) {
    const k = indices[i]
    const key = (current << 8) | k
    const existing = table.get(key)
    if (existing !== undefined) {
      current = existing
      continue
    }
    writer.write(current, codeSize)
    current = k
    if (nextCode === 4096) {
      writer.write(clearCode, codeSize)
      nextCode = eoiCode + 1
      codeSize = minCodeSize + 1
      table = new Map<number, number>()
    } else {
      if (nextCode >= 1 << codeSize) codeSize++
      table.set(key, nextCode++)
    }
  }
  writer.write(current, codeSize)
  writer.write(eoiCode, codeSize)
  return writer.finish()
}

function writeSubBlocks(out: ByteStream, bytes: number[]) {
  for (let offset = 0; offset < bytes.length; offset += 255) {
    const size = Math.min(255, bytes.length - offset)
    out.push(size)
    for (let i = 0; i < size; i++) out.push(bytes[offset + i])
  }
  out.push(0)
}

export interface GifFrame {
  width: number
  height: number
  data: Uint8ClampedArray
}

export interface GifOptions {
  delayMs?: number
  /** Optional per-frame delays in milliseconds (GIF stores centiseconds, minimum 20 ms). */
  delaysMs?: number[]
  loop?: boolean
}

export function encodeGif(frames: GifFrame[], options: GifOptions = {}): Uint8Array {
  if (frames.length === 0) throw new Error("encodeGif requires at least one frame")
  const width = frames[0].width
  const height = frames[0].height
  const delayFor = (index: number): number => {
    const raw = options.delaysMs?.[index]
    const ms = typeof raw === "number" && Number.isFinite(raw) ? raw : (options.delayMs ?? 100)
    return Math.max(2, Math.round(ms / 10))
  }
  const out = new ByteStream()

  out.pushAscii("GIF89a")
  out.pushShort(width)
  out.pushShort(height)
  out.push(0xf7)
  out.push(0)
  out.push(0)
  out.pushBytes(PALETTE)

  if (options.loop !== false) {
    out.push(0x21)
    out.push(0xff)
    out.push(0x0b)
    out.pushAscii("NETSCAPE2.0")
    out.push(0x03)
    out.push(0x01)
    out.pushShort(0)
    out.push(0)
  }

  for (let frameIndex = 0; frameIndex < frames.length; frameIndex++) {
    const frame = frames[frameIndex]
    out.push(0x21)
    out.push(0xf9)
    out.push(0x04)
    out.push(0x04)
    out.pushShort(delayFor(frameIndex))
    out.push(0)
    out.push(0)

    out.push(0x2c)
    out.pushShort(0)
    out.pushShort(0)
    out.pushShort(frame.width)
    out.pushShort(frame.height)
    out.push(0)

    const indices = new Uint8Array(frame.width * frame.height)
    const total = Math.min(indices.length, Math.floor(frame.data.length / 4))
    for (let i = 0; i < total; i++) {
      indices[i] = quantize(frame.data[i * 4], frame.data[i * 4 + 1], frame.data[i * 4 + 2])
    }

    out.push(8)
    writeSubBlocks(out, lzwEncode(indices, 8))
  }

  out.push(0x3b)
  return out.toUint8Array()
}
