import { describe, expect, test } from "bun:test";
import { historyReducer, type HistoryState } from "../modules/seg-01-pixelglyph/lib/grid-history";
import { activeLayer, createDocument, setCells } from "../modules/seg-01-pixelglyph/lib/document";
import type { GlyphSnapshot } from "../modules/seg-01-pixelglyph/lib/types";

const initial: HistoryState = { past: [], present: null, future: [], strokeBase: null };

const baseDoc = createDocument([" "], 1, 1);

function snapWith(mark: string): GlyphSnapshot {
  // Reuse the same layer id so snapshot equality compares content, not freshly generated ids.
  return { doc: setCells(baseDoc, [0], mark), selection: null };
}

function markOf(snapshot: GlyphSnapshot | null): string {
  return snapshot ? (activeLayer(snapshot.doc)?.grid[0] ?? "") : "";
}

describe("history reducer", () => {
  test("setBase replaces the present and clears stacks", () => {
    const state = historyReducer(initial, { type: "setBase", snapshot: snapWith("A") });
    expect(markOf(state.present)).toBe("A");
    expect(state.past).toEqual([]);
    expect(state.future).toEqual([]);
    expect(state.strokeBase).toBeNull();
  });

  test("commit pushes the previous snapshot and clears redo", () => {
    let state = historyReducer(initial, { type: "setBase", snapshot: snapWith("A") });
    state = historyReducer(state, { type: "commit", snapshot: snapWith("B") });
    expect(state.past.length).toBe(1);
    expect(markOf(state.present)).toBe("B");
    expect(state.future).toEqual([]);
  });

  test("commit with an identical snapshot is a no-op", () => {
    let state = historyReducer(initial, { type: "setBase", snapshot: snapWith("A") });
    const again = historyReducer(state, { type: "commit", snapshot: snapWith("A") });
    expect(again).toBe(state);
    state = historyReducer(state, { type: "commit", snapshot: snapWith("B") });
    const same = historyReducer(state, { type: "commit", snapshot: snapWith("B") });
    expect(same).toBe(state);
  });

  test("undo and redo walk the stack", () => {
    let state = historyReducer(initial, { type: "setBase", snapshot: snapWith("A") });
    state = historyReducer(state, { type: "commit", snapshot: snapWith("B") });
    state = historyReducer(state, { type: "commit", snapshot: snapWith("C") });
    expect(state.past.length).toBe(2);

    state = historyReducer(state, { type: "undo" });
    expect(markOf(state.present)).toBe("B");
    expect(state.future.length).toBe(1);

    state = historyReducer(state, { type: "redo" });
    expect(markOf(state.present)).toBe("C");
    expect(state.future.length).toBe(0);

    state = historyReducer(state, { type: "undo" });
    state = historyReducer(state, { type: "undo" });
    expect(markOf(state.present)).toBe("A");
    expect(state.past.length).toBe(0);
    expect(historyReducer(state, { type: "undo" })).toBe(state);
  });

  test("a new commit after undo drops the redo stack", () => {
    let state = historyReducer(initial, { type: "setBase", snapshot: snapWith("A") });
    state = historyReducer(state, { type: "commit", snapshot: snapWith("B") });
    state = historyReducer(state, { type: "undo" });
    expect(state.future.length).toBe(1);
    state = historyReducer(state, { type: "commit", snapshot: snapWith("C") });
    expect(markOf(state.present)).toBe("C");
    expect(state.future).toEqual([]);
  });

  test("a multi-step stroke collapses into a single undo step", () => {
    let state = historyReducer(initial, { type: "setBase", snapshot: snapWith("A") });
    state = historyReducer(state, { type: "beginStroke" });
    state = historyReducer(state, { type: "update", snapshot: snapWith("B") });
    state = historyReducer(state, { type: "update", snapshot: snapWith("C") });
    state = historyReducer(state, { type: "update", snapshot: snapWith("D") });
    expect(state.past.length).toBe(0);
    expect(markOf(state.present)).toBe("D");
    state = historyReducer(state, { type: "endStroke" });
    expect(state.past.length).toBe(1);
    expect(state.strokeBase).toBeNull();
    expect(markOf(state.present)).toBe("D");

    state = historyReducer(state, { type: "undo" });
    expect(markOf(state.present)).toBe("A");
    state = historyReducer(state, { type: "redo" });
    expect(markOf(state.present)).toBe("D");
  });

  test("a stroke that changes nothing adds no history entry", () => {
    let state = historyReducer(initial, { type: "setBase", snapshot: snapWith("A") });
    state = historyReducer(state, { type: "beginStroke" });
    const updated = historyReducer(state, { type: "update", snapshot: snapWith("A") });
    expect(updated).toBe(state);
    const ended = historyReducer(updated, { type: "endStroke" });
    expect(ended.past.length).toBe(0);
    expect(ended.strokeBase).toBeNull();
  });

  test("update outside a stroke replaces present without touching history", () => {
    let state = historyReducer(initial, { type: "setBase", snapshot: snapWith("A") });
    state = historyReducer(state, { type: "update", snapshot: snapWith("B") });
    expect(markOf(state.present)).toBe("B");
    expect(state.past.length).toBe(0);
  });

  test("snapshots are cloned so later mutation cannot corrupt history", () => {
    const original = createDocument(["A"], 2, 1);
    const state = historyReducer(initial, { type: "setBase", snapshot: { doc: original, selection: null } });
    const edited = setCells(original, [1], "B");
    expect(activeLayer(edited)?.grid[0]).toBe("AB");
    expect(activeLayer(state.present?.doc ?? original)?.grid[0]).toBe("A ");
  });

  test("history stack is capped and keeps the most recent entries", () => {
    const mark = (i: number) => String.fromCharCode(0x4e00 + i);
    let state = historyReducer(initial, { type: "setBase", snapshot: snapWith(mark(0)) });
    for (let i = 1; i <= 70; i++) {
      state = historyReducer(state, { type: "commit", snapshot: snapWith(mark(i)) });
    }
    expect(state.past.length).toBe(60);
    expect(markOf(state.present)).toBe(mark(70));
    let undoCount = 0;
    while (state.past.length > 0) {
      state = historyReducer(state, { type: "undo" });
      undoCount += 1;
    }
    expect(undoCount).toBe(60);
    expect(markOf(state.present)).toBe(mark(10));
  });

  test("restoreStacks rebuilds past, present and future", () => {
    const past = [snapWith("p"), snapWith("q")];
    const present = snapWith("N");
    const future = [snapWith("F")];
    const state = historyReducer(initial, { type: "restoreStacks", past, present, future });
    expect(state.past.length).toBe(2);
    expect(markOf(state.present)).toBe("N");
    expect(state.future.length).toBe(1);
    expect(state.strokeBase).toBeNull();
    expect(markOf(historyReducer(state, { type: "undo" }).present)).toBe("q");
    expect(markOf(historyReducer(state, { type: "redo" }).present)).toBe("F");
  });
});
