import type { RawFrame } from "@/modules/shared-core/lib/live-capture"

/** Luminance downsample of a captured frame to a small grayscale grid. */
export function luminanceGrid(frame: RawFrame, cols: number, rows: number): Float32Array {
  const out = new Float32Array(cols * rows)
  const { width, height, data } = frame
  const cellW = width / cols
  const cellH = height / rows
  for (let y = 0; y < rows; y++) {
    const y0 = Math.floor(y * cellH)
    const y1 = Math.max(y0 + 1, Math.min(height, Math.floor((y + 1) * cellH)))
    for (let x = 0; x < cols; x++) {
      const x0 = Math.floor(x * cellW)
      const x1 = Math.max(x0 + 1, Math.min(width, Math.floor((x + 1) * cellW)))
      let sum = 0
      let count = 0
      for (let sy = y0; sy < y1; sy += 2) {
        for (let sx = x0; sx < x1; sx += 2) {
          const i = (sy * width + sx) * 4
          sum += 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]
          count++
        }
      }
      out[y * cols + x] = count ? sum / count : 0
    }
  }
  return out
}

const ASCII_RAMP = " .:-=+*#%@"

export function gridToAscii(grid: Float32Array, cols: number, rows: number): string[] {
  const lines: string[] = []
  const max = ASCII_RAMP.length - 1
  for (let y = 0; y < rows; y++) {
    let line = ""
    for (let x = 0; x < cols; x++) {
      const v = grid[y * cols + x]
      const level = Math.min(max, Math.max(0, Math.round((v / 255) * max)))
      line += ASCII_RAMP[level]
    }
    lines.push(line)
  }
  return lines
}

const BRAILLE_DOTS: Array<[number, number, number]> = [
  [0, 0, 0x01],
  [0, 1, 0x02],
  [0, 2, 0x04],
  [1, 0, 0x08],
  [1, 1, 0x10],
  [1, 2, 0x20],
  [0, 3, 0x40],
  [1, 3, 0x80],
]

/** Encode a luminance grid into Braille 2x4 cells using a luminance threshold. */
export function gridToBraille(grid: Float32Array, cols: number, rows: number, threshold = 128): string[] {
  const cellCols = Math.max(1, Math.floor(cols / 2))
  const cellRows = Math.max(1, Math.floor(rows / 4))
  const lines: string[] = []
  for (let cy = 0; cy < cellRows; cy++) {
    let line = ""
    for (let cx = 0; cx < cellCols; cx++) {
      let mask = 0
      for (const [dx, dy, bit] of BRAILLE_DOTS) {
        const gx = cx * 2 + dx
        const gy = cy * 4 + dy
        const v = gy < rows && gx < cols ? grid[gy * cols + gx] : 255
        if (v < threshold) mask |= bit
      }
      line += String.fromCharCode(0x2800 + mask)
    }
    lines.push(line)
  }
  return lines
}

export interface MotionField {
  blockSize: number
  cols: number
  rows: number
  vectors: Array<{ x: number; y: number; dx: number; dy: number; mag: number }>
  meanMag: number
  tracked: { x: number; y: number } | null
}

function downscaleGray(frame: RawFrame, targetWidth: number): { w: number; h: number; gray: Float32Array } {
  const scale = Math.min(1, targetWidth / frame.width)
  const w = Math.max(8, Math.round(frame.width * scale))
  const h = Math.max(8, Math.round(frame.height * scale))
  const gray = new Float32Array(w * h)
  const stepX = frame.width / w
  const stepY = frame.height / h
  for (let y = 0; y < h; y++) {
    const sy = Math.min(frame.height - 1, Math.floor(y * stepY))
    for (let x = 0; x < w; x++) {
      const sx = Math.min(frame.width - 1, Math.floor(x * stepX))
      const i = (sy * frame.width + sx) * 4
      gray[y * w + x] = 0.299 * frame.data[i] + 0.587 * frame.data[i + 1] + 0.114 * frame.data[i + 2]
    }
  }
  return { w, h, gray }
}

const SAD_SEARCH = 6

/** Block matching motion estimation between two consecutive live frames. */
export function estimateMotionField(previous: RawFrame, current: RawFrame, blockSize = 16): MotionField {
  const prev = downscaleGray(previous, 160)
  const cur = downscaleGray(current, 160)
  const w = Math.min(prev.w, cur.w)
  const h = Math.min(prev.h, cur.h)
  const cols = Math.max(1, Math.floor(w / blockSize))
  const rows = Math.max(1, Math.floor(h / blockSize))
  const vectors: MotionField["vectors"] = []
  let sumMag = 0
  let weightedX = 0
  let weightedY = 0

  for (let by = 0; by < rows; by++) {
    for (let bx = 0; bx < cols; bx++) {
      const x0 = bx * blockSize
      const y0 = by * blockSize
      let bestScore = Number.POSITIVE_INFINITY
      let bestDx = 0
      let bestDy = 0
      for (let dy = -SAD_SEARCH; dy <= SAD_SEARCH; dy++) {
        for (let dx = -SAD_SEARCH; dx <= SAD_SEARCH; dx++) {
          let score = 0
          let samples = 0
          for (let y = y0; y < y0 + blockSize; y += 2) {
            const py = y + dy
            if (py < 0 || py >= h) continue
            for (let x = x0; x < x0 + blockSize; x += 2) {
              const px = x + dx
              if (px < 0 || px >= w) continue
              score += Math.abs(cur.gray[y * w + x] - prev.gray[py * w + px])
              samples++
            }
          }
          if (samples === 0) continue
          const mean = score / samples
          if (mean < bestScore) {
            bestScore = mean
            bestDx = dx
            bestDy = dy
          }
        }
      }
      const mag = Math.hypot(bestDx, bestDy)
      if (bestScore < 24 && mag > 0) {
        vectors.push({ x: x0 + blockSize / 2, y: y0 + blockSize / 2, dx: bestDx, dy: bestDy, mag })
        sumMag += mag
        weightedX += (x0 + blockSize / 2) * mag
        weightedY += (y0 + blockSize / 2) * mag
      }
    }
  }

  const meanMag = vectors.length ? sumMag / vectors.length : 0
  const tracked = sumMag > 0 ? { x: weightedX / sumMag, y: weightedY / sumMag } : null
  return { blockSize, cols, rows, vectors, meanMag, tracked }
}

export function drawMotionOverlay(
  canvas: HTMLCanvasElement,
  field: MotionField,
  frame: RawFrame,
  scale: number,
  trackedSmoothing = 0.6,
  previousTrack: { x: number; y: number } | null = null,
): { x: number; y: number } | null {
  if (canvas.width !== frame.width || canvas.height !== frame.height) {
    canvas.width = frame.width
    canvas.height = frame.height
  }
  const ctx = canvas.getContext("2d")
  if (!ctx) return null
  ctx.putImageData(new ImageData(new Uint8ClampedArray(frame.data), frame.width, frame.height), 0, 0)
  ctx.lineWidth = 1.5
  for (const v of field.vectors) {
    const x = (v.x / field.cols) * frame.width
    const y = (v.y / field.rows) * frame.height
    const dx = v.dx * (frame.width / field.cols)
    const dy = v.dy * (frame.height / field.rows)
    ctx.strokeStyle = `rgba(139, 92, 246, ${Math.min(0.95, 0.35 + v.mag * 0.12)})`
    ctx.beginPath()
    ctx.moveTo(x, y)
    ctx.lineTo(x + dx, y + dy)
    ctx.stroke()
  }
  if (!field.tracked) return previousTrack
  const tx = (field.tracked.x / field.cols) * frame.width
  const ty = (field.tracked.y / field.rows) * frame.height
  const smoothed = previousTrack
    ? {
        x: previousTrack.x + (tx - previousTrack.x) * (1 - trackedSmoothing),
        y: previousTrack.y + (ty - previousTrack.y) * (1 - trackedSmoothing),
      }
    : { x: tx, y: ty }
  const radius = 18 * scale
  ctx.strokeStyle = "rgba(245, 158, 11, 0.95)"
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.arc(smoothed.x, smoothed.y, radius, 0, Math.PI * 2)
  ctx.stroke()
  ctx.beginPath()
  ctx.moveTo(smoothed.x - radius, smoothed.y)
  ctx.lineTo(smoothed.x + radius, smoothed.y)
  ctx.moveTo(smoothed.x, smoothed.y - radius)
  ctx.lineTo(smoothed.x, smoothed.y + radius)
  ctx.stroke()
  return smoothed
}
