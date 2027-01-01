import { describe, expect, test } from "bun:test";
import {
  addManualBox,
  applyBoxCorrection,
  backgroundEstimate,
  connectedBlobs,
  emptyProject,
  exportAnnotationsCsv,
  exportAnnotationsJson,
  findBox,
  normalizeBox,
  removeBox,
  sanitizeAnnotationProject,
  trackBoxesAcrossFrames,
  trackIds,
  type FrameAnnotationProject,
} from "../modules/shared-core/lib/frame-annotations";

const W = 40;
const H = 30;

function frameWithSquare(cx: number, cy: number, size = 6): Uint8Array {
  const gray = new Uint8Array(W * H).fill(10);
  for (let y = cy; y < cy + size; y++) {
    for (let x = cx; x < cx + size; x++) gray[y * W + x] = 240;
  }
  return gray;
}

function movingFrames(): Uint8Array[] {
  return [
    frameWithSquare(4, 6),
    frameWithSquare(8, 7),
    frameWithSquare(12, 8),
    frameWithSquare(16, 9),
    frameWithSquare(20, 10),
  ];
}

function projectFrom(grays: Uint8Array[]): FrameAnnotationProject {
  const frames = trackBoxesAcrossFrames(grays, W, H, { threshold: 60, minArea: 8, fps: 4 });
  return { ...emptyProject("clip.mp4", 4), width: W, height: H, frames };
}

describe("Connected blobs and background estimate", () => {
  test("connectedBlobs returns separate components with pixel boxes", () => {
    const mask = new Uint8Array(W * H);
    for (let y = 2; y < 6; y++) for (let x = 2; x < 7; x++) mask[y * W + x] = 1;
    for (let y = 10; y < 14; y++) for (let x = 20; x < 24; x++) mask[y * W + x] = 1;
    const blobs = connectedBlobs(mask, W, H, 4);
    expect(blobs).toHaveLength(2);
    const first = blobs.find((b) => b.x === 2);
    const second = blobs.find((b) => b.x === 20);
    expect(first).toMatchObject({ x: 2, y: 2, w: 5, h: 4, area: 20 });
    expect(second).toMatchObject({ x: 20, y: 10, w: 4, h: 4, area: 16 });
    expect(connectedBlobs(mask, W, H, 50)).toEqual([]);
  });

  test("backgroundEstimate returns the per-pixel median across sampled frames", () => {
    const a = new Uint8Array([10, 20, 30, 200]);
    const b = new Uint8Array([50, 30, 30, 220]);
    const c = new Uint8Array([90, 40, 30, 240]);
    const bg = backgroundEstimate([a, b, c], 4);
    expect(Array.from(bg)).toEqual([50, 30, 30, 220]);
  });
});

describe("Multi-frame tracking", () => {
  test("moving square keeps one track id across all frames", () => {
    const frames = trackBoxesAcrossFrames(movingFrames(), W, H, { threshold: 60, minArea: 8 });
    expect(frames).toHaveLength(5);
    for (const frame of frames) {
      expect(frame.boxes).toHaveLength(1);
      expect(frame.boxes[0].trackId).toBe("obj-1");
      expect(frame.boxes[0].label).toBe("obj-1");
      expect(frame.boxes[0].confidence).toBeGreaterThan(0.4);
    }
    expect(frames[0].boxes[0].x).toBeCloseTo(4 / W, 5);
    expect(frames[0].boxes[0].y).toBeCloseTo(6 / H, 5);
    expect(frames[0].boxes[0].w).toBeCloseTo(6 / W, 5);
    expect(frames[4].boxes[0].x).toBeCloseTo(20 / W, 5);
    expect(frames[4].boxes[0].y).toBeCloseTo(10 / H, 5);
  });

  test("a static bright square produces no foreground track against the median background", () => {
    const staticFrame = frameWithSquare(10, 10);
    const frames = trackBoxesAcrossFrames([staticFrame, staticFrame, staticFrame], W, H, { threshold: 60, minArea: 8 });
    expect(frames).toHaveLength(3);
    for (const frame of frames) expect(frame.boxes).toHaveLength(0);
  });

  test("empty input, degenerate sizes and single-frame fallback behave honestly", () => {
    expect(trackBoxesAcrossFrames([], W, H)).toEqual([]);
    expect(trackBoxesAcrossFrames([movingFrames()[0]], 0, H)).toEqual([]);
    const single = trackBoxesAcrossFrames([movingFrames()[0]], W, H, { threshold: 60, minArea: 8 });
    expect(single).toHaveLength(1);
    expect(single[0].boxes).toHaveLength(1);
    expect(single[0].boxes[0].x).toBeCloseTo(4 / W, 5);
  });
});

describe("Frame corrections", () => {
  test("position correction propagates the same delta to later frames of that track", () => {
    const project = projectFrom(movingFrames());
    const before = findBox(project, 1, "obj-1");
    expect(before).not.toBeNull();
    const targetX = (before as { x: number }).x + 0.05;
    const targetY = (before as { y: number }).y - 0.02;
    const corrected = applyBoxCorrection(project, 1, "obj-1", { x: targetX, y: targetY }, { propagate: true });
    expect(corrected.frames[1].boxes[0].x).toBeCloseTo(targetX, 6);
    expect(corrected.frames[1].boxes[0].y).toBeCloseTo(targetY, 6);
    // Earlier frame is untouched; later frames shift by the same delta.
    expect(findBox(corrected, 0, "obj-1")?.x).toBeCloseTo(findBox(project, 0, "obj-1")?.x as number, 6);
    for (let fi = 2; fi < 5; fi++) {
      const expectedX = (findBox(project, fi, "obj-1")?.x as number) + 0.05;
      const expectedY = (findBox(project, fi, "obj-1")?.y as number) - 0.02;
      expect(findBox(corrected, fi, "obj-1")?.x).toBeCloseTo(expectedX, 4);
      expect(findBox(corrected, fi, "obj-1")?.y).toBeCloseTo(expectedY, 4);
    }
    expect(corrected.corrections).toHaveLength(1);
    expect(corrected.corrections[0]).toMatchObject({ frameIndex: 1, trackId: "obj-1", propagated: true, relabeled: false });
    expect(corrected.corrections[0].dx).toBeCloseTo(0.05, 6);
    expect(corrected.corrections[0].dy).toBeCloseTo(-0.02, 6);
    // The source project stays immutable.
    expect(findBox(project, 1, "obj-1")?.x).toBeCloseTo(before?.x as number, 6);
  });

  test("without propagate only the edited frame changes position", () => {
    const project = projectFrom(movingFrames());
    const target = findBox(project, 2, "obj-1");
    const edited = applyBoxCorrection(project, 2, "obj-1", { x: (target?.x as number) + 0.1 }, { propagate: false });
    expect(edited.frames[2].boxes[0].x).toBeCloseTo((target?.x as number) + 0.1, 6);
    expect(findBox(edited, 3, "obj-1")?.x).toBeCloseTo(findBox(project, 3, "obj-1")?.x as number, 6);
    expect(edited.corrections[0].propagated).toBe(false);
  });

  test("identity relabel updates this and later frames, and the updated tracking continues", () => {
    const project = projectFrom(movingFrames());
    const relabeled = applyBoxCorrection(project, 1, "obj-1", { label: "person" }, { relabelFuture: true });
    expect(relabeled.frames.map((f) => f.boxes[0].label)).toEqual(["obj-1", "person", "person", "person", "person"]);
    expect(relabeled.frames[1].boxes[0].trackId).toBe("obj-1");
    expect(relabeled.corrections[0]).toMatchObject({ trackId: "obj-1", label: "person", relabeled: true, propagated: false });

    const single = applyBoxCorrection(project, 2, "obj-1", { label: "car" }, { relabelFuture: false });
    expect(single.frames.map((f) => f.boxes[0].label)).toEqual(["obj-1", "obj-1", "car", "obj-1", "obj-1"]);
    expect(single.corrections[0].relabeled).toBe(false);

    const both = applyBoxCorrection(project, 0, "obj-1", { x: 0.2, label: "track-A" }, { propagate: true, relabelFuture: true });
    for (const frame of both.frames) expect(frame.boxes[0].label).toBe("track-A");
    expect(findBox(both, 4, "obj-1")?.x).toBeCloseTo((findBox(project, 4, "obj-1")?.x as number) + (0.2 - (findBox(project, 0, "obj-1")?.x as number)), 4);
  });

  test("missing frames or tracks are no-ops and boxes are clamped into 0..1", () => {
    const project = projectFrom(movingFrames());
    expect(applyBoxCorrection(project, 99, "obj-1", { x: 0.3 })).toBe(project);
    expect(applyBoxCorrection(project, 0, "missing", { x: 0.3 })).toBe(project);
    const clamped = applyBoxCorrection(project, 0, "obj-1", { x: 5, y: -3, w: 0.9, h: 0.0001 });
    const box = clamped.frames[0].boxes[0];
    expect(box.x).toBeCloseTo(0.1, 6);
    expect(box.y).toBe(0);
    expect(box.w).toBeCloseTo(0.9, 6);
    expect(box.h).toBeCloseTo(0.005, 6);
    expect(normalizeBox({ ...box, x: 0.95, w: 0.2 }).x).toBeCloseTo(0.8, 6);
  });

  test("manual boxes can be added, found and removed per frame", () => {
    const project = projectFrom(movingFrames());
    const added = addManualBox(project, 0);
    expect(added.trackId).toBe("manual-1");
    expect(added.project.frames[0].boxes).toHaveLength(2);
    expect(findBox(added.project, 0, "manual-1")).toMatchObject({ label: "manual-1", confidence: 1, w: 0.2, h: 0.2 });
    const second = addManualBox(added.project, 0);
    expect(second.trackId).toBe("manual-2");
    expect(addManualBox(project, 42).trackId).toBeNull();
    const removed = removeBox(second.project, 0, "manual-1");
    expect(findBox(removed, 0, "manual-1")).toBeNull();
    expect(trackIds(removed)).toContain("manual-2");
    expect(trackIds(removed)).toContain("obj-1");
  });
});

describe("Frame annotation exports and persistence", () => {
  test("JSON export includes timing, boxes and corrections; CSV has one row per box", () => {
    const project = applyBoxCorrection(projectFrom(movingFrames()), 1, "obj-1", { x: 0.5, label: "ball" }, { propagate: true });
    const json = JSON.parse(exportAnnotationsJson(project));
    expect(json.format).toBe("omnivision-frame-annotations");
    expect(json.version).toBe(1);
    expect(json.fps).toBe(4);
    expect(json.width).toBe(W);
    expect(json.height).toBe(H);
    expect(json.frames).toHaveLength(5);
    expect(json.frames[1].timeMs).toBe(250);
    expect(json.frames[1].boxes[0].label).toBe("ball");
    expect(json.frames[1].boxes[0].x).toBeCloseTo(0.5, 3);
    expect(json.corrections).toHaveLength(1);
    expect(json.corrections[0]).toMatchObject({ frameIndex: 1, trackId: "obj-1", label: "ball", propagated: true });

    const csv = exportAnnotationsCsv(project).split("\n");
    expect(csv[0]).toBe("frame,time_ms,track_id,label,x,y,w,h,confidence");
    expect(csv).toHaveLength(6);
    expect(csv[2]).toContain('1,250,obj-1,"ball",0.5000');
    expect(csv[5]).toContain('4,1000,obj-1,"ball"');
  });

  test("sanitizeAnnotationProject repairs persisted JSON and round-trips exports", () => {
    const project = applyBoxCorrection(projectFrom(movingFrames()), 0, "obj-1", { label: "ball" });
    const parsed = sanitizeAnnotationProject(JSON.parse(exportAnnotationsJson(project)));
    expect(parsed).not.toBeNull();
    expect(parsed?.frames).toHaveLength(5);
    expect(parsed?.corrections).toHaveLength(1);
    expect(parsed?.fps).toBe(4);
    expect(parsed?.frames[0].boxes[0].label).toBe("ball");
    expect(parsed?.sourceName).toBe("clip.mp4");

    const messy = sanitizeAnnotationProject({
      id: "p1",
      sourceName: "x",
      fps: -3,
      frames: [
        { frameIndex: 0, imageDataUrl: "data:image/jpeg;base64,AA", boxes: [{ trackId: "t", x: 2, y: -1, w: 5, h: 0.5, label: 5 }, { trackId: 1 }] },
        { frameIndex: 1, imageDataUrl: "javascript:x", boxes: [] },
        "bad",
      ],
      corrections: [{ frameIndex: 0, trackId: "t", dx: "no" }, { frameIndex: 1 }],
    });
    expect(messy).not.toBeNull();
    expect(messy?.fps).toBe(2);
    expect(messy?.frames).toHaveLength(2);
    expect(messy?.frames[0].boxes).toHaveLength(1);
    expect(messy?.frames[0].boxes[0]).toMatchObject({ trackId: "t", label: "t", x: 0, y: 0, w: 1, h: 0.5, confidence: 0 });
    expect(messy?.frames[1].imageDataUrl).toBeUndefined();
    expect(messy?.corrections).toHaveLength(1);
    expect(messy?.corrections[0].dx).toBe(0);
    expect(sanitizeAnnotationProject(null)).toBeNull();
    expect(sanitizeAnnotationProject({ frames: [] })).toBeNull();
    expect(sanitizeAnnotationProject({ frames: "nope" })).toBeNull();
  });
});
