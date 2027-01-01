import { describe, expect, test } from "bun:test";
import {
  appendFrame,
  clampFrameDuration,
  createTimelineFrame,
  duplicateFrame,
  emptyTimeline,
  exportAnsiSequence,
  frameIndexAtTime,
  frameTimings,
  insertFrameAt,
  MAX_FRAME_DURATION_MS,
  MAX_TIMELINE_FRAMES,
  MIN_FRAME_DURATION_MS,
  moveFrame,
  removeFrame,
  sanitizeTimelineState,
  setAllFrameDurations,
  setFrameDoc,
  setFrameDuration,
  setTimelineLoop,
  shiftFrame,
  timelineDuration,
} from "../modules/seg-01-pixelglyph/lib/timeline";
import { addLayer, createDocument, setCells } from "../modules/seg-01-pixelglyph/lib/document";
import { encodeGif } from "../modules/shared-core/lib/gif-encoder";
import type { GlyphDocument } from "../modules/seg-01-pixelglyph/lib/types";

function baseDoc(): GlyphDocument {
  let doc = createDocument(["..", ".."], 2, 2);
  doc = setCells(doc, [0], "A", { fg: "#ff0000" });
  doc = setCells(doc, [3], "B", { fg: "#00ff00", bg: "#111111" });
  return doc;
}

function docWithExtraLayer(): GlyphDocument {
  let doc = baseDoc();
  doc = addLayer(doc, "Overlay");
  doc = setCells(doc, [1], "X", { fg: "#0000ff" });
  return doc;
}

function gifDelaysCentiseconds(bytes: Uint8Array): number[] {
  const delays: number[] = [];
  for (let i = 0; i + 7 < bytes.length; i++) {
    if (bytes[i] === 0x21 && bytes[i + 1] === 0xf9 && bytes[i + 2] === 0x04) {
      delays.push(bytes[i + 4] | (bytes[i + 5] << 8));
    }
  }
  return delays;
}

describe("Animated glyph timeline frames", () => {
  test("append creates deep copies that keep layers, colors and duration", () => {
    const doc = docWithExtraLayer();
    const timeline = appendFrame(emptyTimeline(), doc, 150);
    expect(timeline.frames).toHaveLength(1);
    const frame = timeline.frames[0];
    expect(frame.durationMs).toBe(150);
    expect(frame.doc.layers).toHaveLength(2);
    expect(frame.doc.layers[0].colorMap["0"]).toEqual({ fg: "#ff0000" });
    expect(frame.doc.layers[1].grid[0][1]).toBe("X");
    // Mutating an editor document afterwards must not change the stored frame.
    const edited = setCells(baseDoc(), [0], "Z", { fg: "#ffffff" });
    expect(edited.layers[0].grid[0][0]).toBe("Z");
    expect(frame.doc.layers[0].grid[0][0]).toBe("A");
    expect(frame.doc.layers[0].colorMap["0"]).toEqual({ fg: "#ff0000" });
  });

  test("duplicate inserts a copy after the source with a new id and independent contents", () => {
    const doc = baseDoc();
    let timeline = appendFrame(emptyTimeline(), doc, 150);
    const firstId = timeline.frames[0].id;
    timeline = duplicateFrame(timeline, firstId);
    expect(timeline.frames).toHaveLength(2);
    expect(timeline.frames[0].id).toBe(firstId);
    expect(timeline.frames[1].id).not.toBe(firstId);
    expect(timeline.frames[1].durationMs).toBe(150);
    expect(timeline.frames[1].doc).toEqual(timeline.frames[0].doc);
    const changed = setFrameDoc(timeline, timeline.frames[1].id, docWithExtraLayer());
    expect(changed.frames[1].doc.layers).toHaveLength(2);
    expect(changed.frames[0].doc.layers).toHaveLength(1);
    expect(duplicateFrame(timeline, "missing").frames).toHaveLength(2);
  });

  test("insert, remove, move and shift reorder frames without losing documents", () => {
    const doc = baseDoc();
    let timeline = appendFrame(emptyTimeline(), doc, 100);
    timeline = appendFrame(timeline, setCells(doc, [0], "C", { fg: "#abcdef" }), 200);
    const secondId = timeline.frames[1].id;
    timeline = insertFrameAt(timeline, 0, setCells(doc, [0], "D", { fg: "#123456" }), 300);
    expect(timeline.frames.map((f) => f.doc.layers[0].grid[0][0])).toEqual(["D", "A", "C"]);
    expect(timeline.frames[0].doc.layers[0].colorMap["0"]).toEqual({ fg: "#123456" });

    const moved = moveFrame(timeline, secondId, 0);
    expect(moved.frames.map((f) => f.doc.layers[0].grid[0][0])).toEqual(["C", "D", "A"]);
    expect(moved.frames[0].doc.layers[0].colorMap["0"]).toEqual({ fg: "#abcdef" });

    const shifted = shiftFrame(moved, moved.frames[0].id, 1);
    expect(shifted.frames.map((f) => f.doc.layers[0].grid[0][0])).toEqual(["D", "C", "A"]);
    expect(shiftFrame(moved, moved.frames[2].id, 1).frames.map((f) => f.id)).toEqual(moved.frames.map((f) => f.id));

    const removed = removeFrame(shifted, secondId);
    expect(removed.frames).toHaveLength(2);
    expect(removed.frames.map((f) => f.doc.layers[0].grid[0][0])).toEqual(["D", "A"]);
    expect(removeFrame(removed, "nope")).toBe(removed);
  });

  test("timeline is capped at the documented maximum frame count", () => {
    let timeline = emptyTimeline();
    for (let i = 0; i < MAX_TIMELINE_FRAMES + 5; i++) timeline = appendFrame(timeline, baseDoc());
    expect(timeline.frames).toHaveLength(MAX_TIMELINE_FRAMES);
    expect(appendFrame(timeline, baseDoc())).toBe(timeline);
    expect(duplicateFrame(timeline, timeline.frames[0].id)).toBe(timeline);
  });

  test("per-frame durations are clamped and can be applied to every frame", () => {
    expect(clampFrameDuration(5)).toBe(MIN_FRAME_DURATION_MS);
    expect(clampFrameDuration(999999)).toBe(MAX_FRAME_DURATION_MS);
    expect(clampFrameDuration(Number.NaN)).toBe(150);
    let timeline = appendFrame(emptyTimeline(), baseDoc(), 150);
    timeline = appendFrame(timeline, baseDoc(), 500);
    timeline = setFrameDuration(timeline, timeline.frames[0].id, 20);
    expect(timeline.frames[0].durationMs).toBe(MIN_FRAME_DURATION_MS);
    expect(timeline.frames[1].durationMs).toBe(500);
    expect(setFrameDuration(timeline, timeline.frames[0].id, 20)).toBe(timeline);
    const uniform = setAllFrameDurations(timeline, 320);
    expect(uniform.frames.map((f) => f.durationMs)).toEqual([320, 320]);
    expect(timelineDuration(uniform)).toBe(640);
  });

  test("setFrameDoc replaces layers and colors but keeps the frame timing", () => {
    let timeline = appendFrame(emptyTimeline(), baseDoc(), 420);
    const id = timeline.frames[0].id;
    timeline = setFrameDoc(timeline, id, docWithExtraLayer());
    expect(timeline.frames[0].doc.layers).toHaveLength(2);
    expect(timeline.frames[0].durationMs).toBe(420);
    expect(timeline.frames[0].id).toBe(id);
  });
});

describe("Timeline playback timing", () => {
  test("frameTimings and frameIndexAtTime follow per-frame durations", () => {
    let timeline = appendFrame(emptyTimeline(), baseDoc(), 100);
    timeline = appendFrame(timeline, baseDoc(), 200);
    timeline = appendFrame(timeline, baseDoc(), 300);
    expect(timelineDuration(timeline)).toBe(600);
    expect(frameTimings(timeline).map((t) => [t.startMs, t.durationMs, t.endMs])).toEqual([
      [0, 100, 100],
      [100, 200, 300],
      [300, 300, 600],
    ]);
    expect(frameIndexAtTime(timeline, 0)).toBe(0);
    expect(frameIndexAtTime(timeline, 99)).toBe(0);
    expect(frameIndexAtTime(timeline, 100)).toBe(1);
    expect(frameIndexAtTime(timeline, 299)).toBe(1);
    expect(frameIndexAtTime(timeline, 300)).toBe(2);
    expect(frameIndexAtTime(timeline, 599)).toBe(2);
    // Loop wraps around the full duration.
    expect(frameIndexAtTime(timeline, 600, true)).toBe(0);
    expect(frameIndexAtTime(timeline, 725, true)).toBe(1);
    // Non-loop holds the final frame past the end.
    expect(frameIndexAtTime(timeline, 600, false)).toBe(2);
    expect(frameIndexAtTime(timeline, 99999, false)).toBe(2);
    expect(frameIndexAtTime(timeline, -50, true)).toBe(0);
    expect(frameIndexAtTime(emptyTimeline(), 10)).toBe(-1);
  });

  test("loop flag is stored on the timeline", () => {
    const timeline = setTimelineLoop(emptyTimeline(), false);
    expect(timeline.loop).toBe(false);
  });
});

describe("Animated glyph exports", () => {
  test("ANSI frame sequence carries format, timing header and separators for every frame", () => {
    let timeline = appendFrame(emptyTimeline(), baseDoc(), 120);
    timeline = setFrameDoc(timeline, timeline.frames[0].id, docWithExtraLayer());
    timeline = appendFrame(timeline, setCells(baseDoc(), [0], "Q", { fg: "#00ff00" }), 380);
    timeline = setTimelineLoop(timeline, false);
    const text = exportAnsiSequence(timeline, { mode: "letters", foreground: "#fafafa", background: "#09090b" });
    expect(text).toContain("# format: ansi-frame-sequence/1");
    expect(text).toContain("# frame_count: 2");
    expect(text).toContain("# total_duration_ms: 500");
    expect(text).toContain("# loop: false");
    expect(text).toContain("# frame 0: start_ms=0 duration_ms=120 end_ms=120");
    expect(text).toContain("# frame 1: start_ms=120 duration_ms=380 end_ms=500");
    expect(text).toContain("# --- frame 0 | start_ms=0 | duration_ms=120 ---");
    expect(text).toContain("# --- frame 1 | start_ms=120 | duration_ms=380 ---");
    expect(text).toContain("\x1b[");
    expect(text).toContain("Q");
  });

  test("GIF encoder applies per-frame delays in centiseconds and honors the loop flag", () => {
    const data = new Uint8ClampedArray(4 * 2 * 4).fill(200);
    const frames = [
      { width: 2, height: 2, data },
      { width: 2, height: 2, data: new Uint8ClampedArray(4 * 2 * 4).fill(40) },
      { width: 2, height: 2, data: new Uint8ClampedArray(4 * 2 * 4).fill(120) },
    ];
    const gif = encodeGif(frames, { delaysMs: [50, 250, 1000], loop: false });
    const ascii = new TextDecoder("latin1").decode(gif);
    expect(ascii.startsWith("GIF89a")).toBe(true);
    expect(ascii).not.toContain("NETSCAPE2.0");
    expect(gifDelaysCentiseconds(gif)).toEqual([5, 25, 100]);
    const looped = encodeGif(frames, { delaysMs: [40, 40], loop: true });
    expect(new TextDecoder("latin1").decode(looped)).toContain("NETSCAPE2.0");
    expect(gifDelaysCentiseconds(looped)).toEqual([4, 4, 10]);
  });
});

describe("Timeline sanitization", () => {
  test("invalid payloads produce an empty timeline and bad frames are dropped", () => {
    expect(sanitizeTimelineState(null)).toEqual({ frames: [], loop: true });
    expect(sanitizeTimelineState({ frames: "nope" })).toEqual({ frames: [], loop: true });
    const good = baseDoc();
    const sanitized = sanitizeTimelineState({
      loop: false,
      frames: [
        { id: "f1", doc: good, durationMs: 5 },
        { id: "f1", doc: good, durationMs: 999999 },
        { id: "f3", doc: { cols: 2, rows: 2, layers: [] }, durationMs: 100 },
        "garbage",
        { id: "f4", doc: good, durationMs: "bad" },
      ],
    });
    expect(sanitized.loop).toBe(false);
    expect(sanitized.frames).toHaveLength(3);
    expect(sanitized.frames[0].id).toBe("f1");
    expect(sanitized.frames[1].id).not.toBe("f1");
    expect(sanitized.frames[0].durationMs).toBe(MIN_FRAME_DURATION_MS);
    expect(sanitized.frames[1].durationMs).toBe(MAX_FRAME_DURATION_MS);
    expect(sanitized.frames[2].durationMs).toBe(150);
    const capped = sanitizeTimelineState({
      frames: Array.from({ length: 40 }, (_, i) => ({ id: `x${i}`, doc: good, durationMs: 100 })),
    });
    expect(capped.frames).toHaveLength(MAX_TIMELINE_FRAMES);
    expect(capped.loop).toBe(true);
  });

  test("createTimelineFrame clamps duration and clones the document", () => {
    const doc = baseDoc();
    const frame = createTimelineFrame(doc, 10000, "fixed");
    expect(frame.id).toBe("fixed");
    expect(frame.durationMs).toBe(MAX_FRAME_DURATION_MS);
    expect(frame.doc).not.toBe(doc);
  });
});
