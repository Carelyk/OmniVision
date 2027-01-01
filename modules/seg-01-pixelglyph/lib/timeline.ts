import { buildAnsiText } from "./export"
import { cloneDocument, composeDocument } from "./document"
import { sanitizeSnapshot } from "./segment-state"
import type { GlyphDocument, GlyphMode } from "./types"

export interface TimelineFrame {
  id: string
  doc: GlyphDocument
  durationMs: number
}

export interface GlyphTimelineState {
  frames: TimelineFrame[]
  loop: boolean
}

export const DEFAULT_FRAME_DURATION_MS = 150
export const MIN_FRAME_DURATION_MS = 40
export const MAX_FRAME_DURATION_MS = 10000
export const MAX_TIMELINE_FRAMES = 24

let frameCounter = 0

export function timelineFrameId(): string {
  frameCounter += 1
  return `frame-${Date.now().toString(36)}-${frameCounter.toString(36)}`
}

export function clampFrameDuration(value: unknown): number {
  const parsed = typeof value === "number" && Number.isFinite(value) ? value : DEFAULT_FRAME_DURATION_MS
  return Math.round(Math.min(MAX_FRAME_DURATION_MS, Math.max(MIN_FRAME_DURATION_MS, parsed)))
}

export function emptyTimeline(): GlyphTimelineState {
  return { frames: [], loop: true }
}

export function createTimelineFrame(
  doc: GlyphDocument,
  durationMs: number = DEFAULT_FRAME_DURATION_MS,
  id?: string,
): TimelineFrame {
  return {
    id: id ?? timelineFrameId(),
    doc: cloneDocument(doc),
    durationMs: clampFrameDuration(durationMs),
  }
}

/** Append a deep copy of `doc` at the end of the timeline. */
export function appendFrame(
  timeline: GlyphTimelineState,
  doc: GlyphDocument,
  durationMs: number = DEFAULT_FRAME_DURATION_MS,
): GlyphTimelineState {
  if (timeline.frames.length >= MAX_TIMELINE_FRAMES) return timeline
  return { ...timeline, frames: [...timeline.frames, createTimelineFrame(doc, durationMs)] }
}

export function insertFrameAt(
  timeline: GlyphTimelineState,
  index: number,
  doc: GlyphDocument,
  durationMs: number = DEFAULT_FRAME_DURATION_MS,
): GlyphTimelineState {
  if (timeline.frames.length >= MAX_TIMELINE_FRAMES) return timeline
  const at = Math.max(0, Math.min(timeline.frames.length, Math.round(index)))
  const frame = createTimelineFrame(doc, durationMs)
  const frames = [...timeline.frames.slice(0, at), frame, ...timeline.frames.slice(at)]
  return { ...timeline, frames }
}

/** Duplicate a frame right after itself. The copy owns its own layers, colors and timing. */
export function duplicateFrame(timeline: GlyphTimelineState, frameId: string): GlyphTimelineState {
  const index = timeline.frames.findIndex((frame) => frame.id === frameId)
  if (index < 0 || timeline.frames.length >= MAX_TIMELINE_FRAMES) return timeline
  const source = timeline.frames[index]
  const copy = createTimelineFrame(source.doc, source.durationMs)
  const frames = [...timeline.frames.slice(0, index + 1), copy, ...timeline.frames.slice(index + 1)]
  return { ...timeline, frames }
}

export function removeFrame(timeline: GlyphTimelineState, frameId: string): GlyphTimelineState {
  const frames = timeline.frames.filter((frame) => frame.id !== frameId)
  if (frames.length === timeline.frames.length) return timeline
  return { ...timeline, frames }
}

/** Move a frame to a clamped target index (drag reorder or arrow buttons). */
export function moveFrame(timeline: GlyphTimelineState, frameId: string, toIndex: number): GlyphTimelineState {
  const from = timeline.frames.findIndex((frame) => frame.id === frameId)
  if (from < 0) return timeline
  const to = Math.max(0, Math.min(timeline.frames.length - 1, Math.round(toIndex)))
  if (to === from) return timeline
  const frames = [...timeline.frames]
  const [moved] = frames.splice(from, 1)
  frames.splice(to, 0, moved)
  return { ...timeline, frames }
}

export function shiftFrame(timeline: GlyphTimelineState, frameId: string, delta: -1 | 1): GlyphTimelineState {
  const from = timeline.frames.findIndex((frame) => frame.id === frameId)
  if (from < 0) return timeline
  return moveFrame(timeline, frameId, from + delta)
}

export function setFrameDuration(timeline: GlyphTimelineState, frameId: string, durationMs: number): GlyphTimelineState {
  const value = clampFrameDuration(durationMs)
  let changed = false
  const frames = timeline.frames.map((frame) => {
    if (frame.id !== frameId || frame.durationMs === value) return frame
    changed = true
    return { ...frame, durationMs: value }
  })
  return changed ? { ...timeline, frames } : timeline
}

export function setAllFrameDurations(timeline: GlyphTimelineState, durationMs: number): GlyphTimelineState {
  const value = clampFrameDuration(durationMs)
  return { ...timeline, frames: timeline.frames.map((frame) => ({ ...frame, durationMs: value })) }
}

/** Replace the layers and colors of one frame. The stored document is cloned. */
export function setFrameDoc(timeline: GlyphTimelineState, frameId: string, doc: GlyphDocument): GlyphTimelineState {
  let changed = false
  const frames = timeline.frames.map((frame) => {
    if (frame.id !== frameId) return frame
    changed = true
    return { ...frame, doc: cloneDocument(doc) }
  })
  return changed ? { ...timeline, frames } : timeline
}

export function setTimelineLoop(timeline: GlyphTimelineState, loop: boolean): GlyphTimelineState {
  return { ...timeline, loop }
}

export function timelineDuration(timeline: GlyphTimelineState): number {
  return timeline.frames.reduce((sum, frame) => sum + frame.durationMs, 0)
}

export function frameTimings(
  timeline: GlyphTimelineState,
): Array<{ index: number; id: string; startMs: number; durationMs: number; endMs: number }> {
  const out: Array<{ index: number; id: string; startMs: number; durationMs: number; endMs: number }> = []
  let cursor = 0
  for (let index = 0; index < timeline.frames.length; index++) {
    const frame = timeline.frames[index]
    out.push({ index, id: frame.id, startMs: cursor, durationMs: frame.durationMs, endMs: cursor + frame.durationMs })
    cursor += frame.durationMs
  }
  return out
}

/**
 * Resolve which frame is visible at `elapsedMs`.
 * Looping timelines wrap around; non-looping timelines hold the last frame after the end.
 */
export function frameIndexAtTime(timeline: GlyphTimelineState, elapsedMs: number, loop: boolean = timeline.loop): number {
  const count = timeline.frames.length
  if (count === 0) return -1
  const total = timelineDuration(timeline)
  if (total <= 0) return 0
  let t = Number.isFinite(elapsedMs) ? elapsedMs : 0
  if (t < 0) t = 0
  if (loop) {
    t = ((t % total) + total) % total
  } else if (t >= total) {
    return count - 1
  }
  let cursor = 0
  for (let index = 0; index < count; index++) {
    cursor += timeline.frames[index].durationMs
    if (t < cursor) return index
  }
  return count - 1
}

export interface AnsiSequenceOptions {
  mode: GlyphMode
  foreground: string
  background: string
}

/**
 * Export every frame as an ANSI colored grid with an explicit timing header.
 * Frame separators carry start/duration so a player can reproduce the timeline timing.
 */
export function exportAnsiSequence(timeline: GlyphTimelineState, options: AnsiSequenceOptions): string {
  const blank = options.mode === "braille" ? "\u2800" : " "
  const timings = frameTimings(timeline)
  const total = timelineDuration(timeline)
  const header = [
    "# OmniVision Animated Glyph Sequence",
    "# format: ansi-frame-sequence/1",
    `# mode: ${options.mode}`,
    `# frame_count: ${timeline.frames.length}`,
    `# total_duration_ms: ${total}`,
    `# loop: ${timeline.loop ? "true" : "false"}`,
    ...timings.map(
      (timing) => `# frame ${timing.index}: start_ms=${timing.startMs} duration_ms=${timing.durationMs} end_ms=${timing.endMs}`,
    ),
  ]
  const blocks: string[] = [header.join("\n")]
  timeline.frames.forEach((frame, index) => {
    const timing = timings[index]
    const composed = composeDocument(frame.doc, blank)
    const body = buildAnsiText(composed, options.background, options.foreground)
    blocks.push(`# --- frame ${index} | start_ms=${timing.startMs} | duration_ms=${timing.durationMs} ---\n${body}`)
  })
  return `${blocks.join("\n")}\n`
}

/** Validate a persisted timeline payload from untrusted workspace files. */
export function sanitizeTimelineState(raw: unknown): GlyphTimelineState {
  if (!raw || typeof raw !== "object") return emptyTimeline()
  const obj = raw as Record<string, unknown>
  const frames: TimelineFrame[] = []
  const usedIds = new Set<string>()
  if (Array.isArray(obj.frames)) {
    for (const entry of obj.frames.slice(0, MAX_TIMELINE_FRAMES)) {
      if (!entry || typeof entry !== "object") continue
      const record = entry as Record<string, unknown>
      const snapshot = sanitizeSnapshot({ doc: record.doc })
      if (!snapshot) continue
      let id = typeof record.id === "string" && record.id ? record.id : timelineFrameId()
      if (usedIds.has(id)) id = timelineFrameId()
      usedIds.add(id)
      frames.push({ id, doc: snapshot.doc, durationMs: clampFrameDuration(record.durationMs) })
    }
  }
  return { frames, loop: typeof obj.loop === "boolean" ? obj.loop : true }
}
