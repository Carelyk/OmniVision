export interface TrackBox {
  trackId: string
  label: string
  /** Normalized coordinates in the 0..1 range relative to the frame. */
  x: number
  y: number
  w: number
  h: number
  confidence: number
}

export interface AnnotationFrame {
  frameIndex: number
  imageDataUrl?: string
  boxes: TrackBox[]
}

export interface FrameCorrection {
  frameIndex: number
  trackId: string
  label: string
  dx: number
  dy: number
  propagated: boolean
  relabeled: boolean
  at: number
}

export interface FrameAnnotationProject {
  id: string
  sourceName: string
  fps: number
  width: number
  height: number
  frames: AnnotationFrame[]
  corrections: FrameCorrection[]
  updatedAt: number
}

export interface DetectedBlob {
  x: number
  y: number
  w: number
  h: number
  cx: number
  cy: number
  area: number
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0
  return Math.min(1, Math.max(0, value))
}

/** Connected components over a foreground mask; returns bounding boxes in pixel coordinates. */
export function connectedBlobs(mask: Uint8Array, width: number, height: number, minArea: number): DetectedBlob[] {
  const visited = new Uint8Array(width * height)
  const blobs: DetectedBlob[] = []
  const stack: number[] = []
  for (let start = 0; start < mask.length; start++) {
    if (!mask[start] || visited[start]) continue
    visited[start] = 1
    stack.push(start)
    let minX = width
    let minY = height
    let maxX = 0
    let maxY = 0
    let area = 0
    let sumX = 0
    let sumY = 0
    while (stack.length > 0) {
      const idx = stack.pop() as number
      const x = idx % width
      const y = Math.floor(idx / width)
      area++
      sumX += x
      sumY += y
      if (x < minX) minX = x
      if (x > maxX) maxX = x
      if (y < minY) minY = y
      if (y > maxY) maxY = y
      if (x > 0 && mask[idx - 1] && !visited[idx - 1]) {
        visited[idx - 1] = 1
        stack.push(idx - 1)
      }
      if (x < width - 1 && mask[idx + 1] && !visited[idx + 1]) {
        visited[idx + 1] = 1
        stack.push(idx + 1)
      }
      if (y > 0 && mask[idx - width] && !visited[idx - width]) {
        visited[idx - width] = 1
        stack.push(idx - width)
      }
      if (y < height - 1 && mask[idx + width] && !visited[idx + width]) {
        visited[idx + width] = 1
        stack.push(idx + width)
      }
    }
    if (area < minArea) continue
    blobs.push({
      x: minX,
      y: minY,
      w: maxX - minX + 1,
      h: maxY - minY + 1,
      cx: sumX / area,
      cy: sumY / area,
      area,
    })
  }
  return blobs
}

function medianOf(values: number[]): number {
  if (values.length === 0) return 0
  const sorted = values.slice().sort((a, b) => a - b)
  return sorted[Math.floor(sorted.length / 2)]
}

/** Build a static background estimate (per-pixel median) from evenly sampled frames. */
export function backgroundEstimate(frames: Uint8Array[], pixelCount: number): Float32Array {
  const sampleCount = Math.min(frames.length, 9)
  const sampleIndexes: number[] = []
  for (let i = 0; i < sampleCount; i++) {
    sampleIndexes.push(Math.round((i * (frames.length - 1)) / Math.max(1, sampleCount - 1)))
  }
  const bg = new Float32Array(pixelCount)
  const buffer: number[] = []
  for (let p = 0; p < pixelCount; p++) {
    buffer.length = 0
    for (const fi of sampleIndexes) buffer.push(frames[fi][p] ?? 0)
    bg[p] = medianOf(buffer)
  }
  return bg
}

function iou(a: DetectedBlob, b: DetectedBlob): number {
  const x0 = Math.max(a.x, b.x)
  const y0 = Math.max(a.y, b.y)
  const x1 = Math.min(a.x + a.w, b.x + b.w)
  const y1 = Math.min(a.y + a.h, b.y + b.h)
  const inter = Math.max(0, x1 - x0) * Math.max(0, y1 - y0)
  if (inter === 0) return 0
  return inter / (a.w * a.h + b.w * b.h - inter)
}

export interface TrackOptions {
  /** Luma difference from the background estimate that marks a foreground pixel. */
  threshold?: number
  /** Minimum blob area in pixels. */
  minArea?: number
  fps?: number
}

export function emptyProject(sourceName: string, fps = 2): FrameAnnotationProject {
  return {
    id: `anno-${Date.now().toString(36)}`,
    sourceName,
    fps,
    width: 0,
    height: 0,
    frames: [],
    corrections: [],
    updatedAt: Date.now(),
  }
}

/**
 * Track foreground objects across grayscale frames.
 * Foreground is measured against a per-pixel median background so moving objects survive frame differencing.
 */
export function trackBoxesAcrossFrames(
  grays: Uint8Array[],
  width: number,
  height: number,
  options: TrackOptions = {},
): AnnotationFrame[] {
  const threshold = options.threshold ?? 36
  const fps = options.fps ?? 2
  void fps
  if (grays.length === 0 || width <= 0 || height <= 0) return []
  const pixelCount = width * height
  const minArea = Math.max(4, options.minArea ?? Math.round(pixelCount * 0.0006))
  const background = backgroundEstimate(grays, pixelCount)
  const results: AnnotationFrame[] = []
  let nextTrack = 1
  let previousBoxes: TrackBox[] = []
  let previousPixels: DetectedBlob[] = []

  for (let fi = 0; fi < grays.length; fi++) {
    const gray = grays[fi]
    const mask = new Uint8Array(pixelCount)
    if (grays.length < 3) {
      // Single or double frame fallback: use global median luma as the background reference.
      const median = medianOf(Array.from(gray))
      for (let p = 0; p < pixelCount; p++) mask[p] = Math.abs(gray[p] - median) > threshold ? 1 : 0
    } else {
      for (let p = 0; p < pixelCount; p++) mask[p] = Math.abs(gray[p] - background[p]) > threshold ? 1 : 0
    }
    const blobs = connectedBlobs(mask, width, height, minArea).map((blob) => ({
      ...blob,
      // Keep only compact foreground regions; very large masks are usually lighting shifts.
      confidence: Math.min(1, 0.4 + blob.area / Math.max(1, blob.w * blob.h) / 2),
    }))
    const usedPrev = new Set<number>()
    const boxes: TrackBox[] = []
    const matchedPixels: DetectedBlob[] = []
    for (const blob of blobs) {
      let bestIdx = -1
      let bestScore = 0
      for (let pi = 0; pi < previousPixels.length; pi++) {
        if (usedPrev.has(pi)) continue
        const prev = previousPixels[pi]
        const overlap = iou(blob, prev)
        const distance = Math.hypot((blob.cx - prev.cx) / width, (blob.cy - prev.cy) / height)
        const score = overlap * 2 + Math.max(0, 1 - distance / 0.3)
        if (score > bestScore && (overlap > 0.05 || distance < 0.25)) {
          bestScore = score
          bestIdx = pi
        }
      }
      let track: TrackBox | undefined
      if (bestIdx >= 0) {
        usedPrev.add(bestIdx)
        const prevBox = previousBoxes[bestIdx]
        track = {
          trackId: prevBox.trackId,
          label: prevBox.label,
          x: blob.x / width,
          y: blob.y / height,
          w: blob.w / width,
          h: blob.h / height,
          confidence: Math.round(blob.confidence * 100) / 100,
        }
      } else {
        const id = `obj-${nextTrack++}`
        track = {
          trackId: id,
          label: id,
          x: blob.x / width,
          y: blob.y / height,
          w: blob.w / width,
          h: blob.h / height,
          confidence: Math.round(blob.confidence * 100) / 100,
        }
      }
      boxes.push(track)
      matchedPixels.push(blob)
    }
    results.push({ frameIndex: fi, boxes })
    previousBoxes = boxes
    previousPixels = matchedPixels
  }
  return results
}

export function findBox(project: FrameAnnotationProject, frameIndex: number, trackId: string): TrackBox | null {
  const frame = project.frames.find((item) => item.frameIndex === frameIndex)
  return frame?.boxes.find((box) => box.trackId === trackId) ?? null
}

export function normalizeBox(box: TrackBox): TrackBox {
  const w = Math.min(1, Math.max(0.005, clamp01(box.w)))
  const h = Math.min(1, Math.max(0.005, clamp01(box.h)))
  return {
    ...box,
    x: Math.min(1 - w, Math.max(0, clamp01(box.x))),
    y: Math.min(1 - h, Math.max(0, clamp01(box.y))),
    w,
    h,
  }
}

/**
 * Edit a track box on one frame. When `propagate` is true the same delta is applied to later frames of
 * that track so tracking continues from the corrected position. `relabelFuture` renames the track from
 * this frame onward (identity correction).
 */
export function applyBoxCorrection(
  project: FrameAnnotationProject,
  frameIndex: number,
  trackId: string,
  patch: Partial<Pick<TrackBox, "x" | "y" | "w" | "h" | "label">>,
  options: { propagate?: boolean; relabelFuture?: boolean } = {},
): FrameAnnotationProject {
  const target = findBox(project, frameIndex, trackId)
  if (!target) return project
  const nextBox = normalizeBox({ ...target, ...patch })
  const dx = patch.x !== undefined ? nextBox.x - target.x : 0
  const dy = patch.y !== undefined ? nextBox.y - target.y : 0
  const relabel = patch.label !== undefined && options.relabelFuture !== false
  const propagate = options.propagate === true && (Math.abs(dx) > 1e-9 || Math.abs(dy) > 1e-9)
  const frames = project.frames.map((frame) => {
    if (frame.frameIndex === frameIndex) {
      return {
        ...frame,
        boxes: frame.boxes.map((box) => (box.trackId === trackId ? nextBox : box)),
      }
    }
    if (frame.frameIndex > frameIndex) {
      if (propagate) {
        return {
          ...frame,
          boxes: frame.boxes.map((box) => {
            if (box.trackId !== trackId) return box
            const shifted = normalizeBox({ ...box, x: box.x + dx, y: box.y + dy })
            return relabel && patch.label !== undefined ? { ...shifted, label: patch.label } : shifted
          }),
        }
      }
      if (relabel && patch.label !== undefined) {
        return {
          ...frame,
          boxes: frame.boxes.map((box) => (box.trackId === trackId ? { ...box, label: patch.label as string } : box)),
        }
      }
    }
    return frame
  })
  const correction: FrameCorrection = {
    frameIndex,
    trackId,
    label: nextBox.label,
    dx,
    dy,
    propagated: propagate,
    relabeled: relabel,
    at: Date.now(),
  }
  return { ...project, frames, corrections: [...project.corrections, correction].slice(-200), updatedAt: Date.now() }
}

/** Add a manual box on a frame (new identity when no selection is supplied). */
export function addManualBox(project: FrameAnnotationProject, frameIndex: number): { project: FrameAnnotationProject; trackId: string | null } {
  const frame = project.frames.find((item) => item.frameIndex === frameIndex)
  if (!frame) return { project, trackId: null }
  const existing = new Set(frame.boxes.map((box) => box.trackId))
  let n = 1
  while (existing.has(`manual-${n}`)) n++
  const trackId = `manual-${n}`
  const box: TrackBox = { trackId, label: trackId, x: 0.4, y: 0.4, w: 0.2, h: 0.2, confidence: 1 }
  return {
    project: {
      ...project,
      frames: project.frames.map((item) => (item.frameIndex === frameIndex ? { ...item, boxes: [...item.boxes, box] } : item)),
      updatedAt: Date.now(),
    },
    trackId,
  }
}

export function removeBox(project: FrameAnnotationProject, frameIndex: number, trackId: string): FrameAnnotationProject {
  return {
    ...project,
    frames: project.frames.map((frame) =>
      frame.frameIndex === frameIndex ? { ...frame, boxes: frame.boxes.filter((box) => box.trackId !== trackId) } : frame,
    ),
    updatedAt: Date.now(),
  }
}

export function trackIds(project: FrameAnnotationProject): string[] {
  const ids: string[] = []
  for (const frame of project.frames) {
    for (const box of frame.boxes) if (!ids.includes(box.trackId)) ids.push(box.trackId)
  }
  return ids
}

export function exportAnnotationsJson(project: FrameAnnotationProject): string {
  return JSON.stringify(
    {
      format: "omnivision-frame-annotations",
      version: 1,
      sourceName: project.sourceName,
      fps: project.fps,
      width: project.width,
      height: project.height,
      exportedAt: new Date().toISOString(),
      frames: project.frames.map((frame) => ({
        frameIndex: frame.frameIndex,
        timeMs: project.fps > 0 ? Math.round((frame.frameIndex / project.fps) * 1000) : 0,
        boxes: frame.boxes.map((box) => ({
          trackId: box.trackId,
          label: box.label,
          x: Math.round(box.x * 10000) / 10000,
          y: Math.round(box.y * 10000) / 10000,
          w: Math.round(box.w * 10000) / 10000,
          h: Math.round(box.h * 10000) / 10000,
          confidence: box.confidence,
        })),
      })),
      corrections: project.corrections,
    },
    null,
    2,
  )
}

export function exportAnnotationsCsv(project: FrameAnnotationProject): string {
  const rows = ["frame,time_ms,track_id,label,x,y,w,h,confidence"]
  for (const frame of project.frames) {
    const timeMs = project.fps > 0 ? Math.round((frame.frameIndex / project.fps) * 1000) : 0
    for (const box of frame.boxes) {
      rows.push(
        [frame.frameIndex, timeMs, box.trackId, JSON.stringify(box.label), box.x.toFixed(4), box.y.toFixed(4), box.w.toFixed(4), box.h.toFixed(4), box.confidence].join(","),
      )
    }
  }
  return rows.join("\n")
}

export function sanitizeAnnotationProject(raw: unknown): FrameAnnotationProject | null {
  if (!raw || typeof raw !== "object") return null
  const obj = raw as Record<string, unknown>
  if (!Array.isArray(obj.frames)) return null
  const frames: AnnotationFrame[] = []
  for (const entry of obj.frames) {
    if (!entry || typeof entry !== "object") continue
    const f = entry as Record<string, unknown>
    if (typeof f.frameIndex !== "number") continue
    const boxes: TrackBox[] = []
    if (Array.isArray(f.boxes)) {
      for (const b of f.boxes) {
        if (!b || typeof b !== "object") continue
        const box = b as Record<string, unknown>
        if (typeof box.trackId !== "string") continue
        if (typeof box.x !== "number" || typeof box.y !== "number" || typeof box.w !== "number" || typeof box.h !== "number") continue
        boxes.push(
          normalizeBox({
            trackId: box.trackId,
            label: typeof box.label === "string" ? box.label : box.trackId,
            x: box.x,
            y: box.y,
            w: box.w,
            h: box.h,
            confidence: typeof box.confidence === "number" ? box.confidence : 0,
          }),
        )
      }
    }
    frames.push({
      frameIndex: f.frameIndex,
      imageDataUrl: typeof f.imageDataUrl === "string" && f.imageDataUrl.startsWith("data:image/") ? f.imageDataUrl : undefined,
      boxes,
    })
  }
  if (frames.length === 0) return null
  const corrections: FrameCorrection[] = []
  if (Array.isArray(obj.corrections)) {
    for (const c of obj.corrections.slice(-200)) {
      if (!c || typeof c !== "object") continue
      const item = c as Record<string, unknown>
      if (typeof item.frameIndex !== "number" || typeof item.trackId !== "string") continue
      corrections.push({
        frameIndex: item.frameIndex,
        trackId: item.trackId,
        label: typeof item.label === "string" ? item.label : item.trackId,
        dx: typeof item.dx === "number" ? item.dx : 0,
        dy: typeof item.dy === "number" ? item.dy : 0,
        propagated: item.propagated === true,
        relabeled: item.relabeled === true,
        at: typeof item.at === "number" ? item.at : Date.now(),
      })
    }
  }
  return {
    id: typeof obj.id === "string" && obj.id ? obj.id : `anno-${Date.now().toString(36)}`,
    sourceName: typeof obj.sourceName === "string" ? obj.sourceName : "frames",
    fps: typeof obj.fps === "number" && obj.fps > 0 ? obj.fps : 2,
    width: typeof obj.width === "number" ? obj.width : 0,
    height: typeof obj.height === "number" ? obj.height : 0,
    frames,
    corrections,
    updatedAt: typeof obj.updatedAt === "number" ? obj.updatedAt : Date.now(),
  }
}
