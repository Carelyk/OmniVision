"use client";

import * as React from "react";
import type { GridSnapshot, GlyphMode } from "./types";

const MAX_HISTORY = 60;

export function countGlyphs(lines: readonly string[]): number {
  let count = 0;
  for (let r = 0; r < lines.length; r++) {
    const line = lines[r];
    for (let c = 0; c < line.length; c++) {
      const ch = line[c];
      if (ch !== " " && ch !== "\u2800") count++;
    }
  }
  return count;
}

export function cloneSnapshot(snapshot: GridSnapshot): GridSnapshot {
  return {
    lines: snapshot.lines.slice(),
    cols: snapshot.cols,
    rows: snapshot.rows,
    glyphs: snapshot.glyphs,
  };
}

export function blankSnapshot(cols: number, rows: number, mode: GlyphMode): GridSnapshot {
  const blank = mode === "braille" ? "\u2800" : " ";
  const lines = new Array<string>(rows).fill(blank.repeat(cols));
  return { lines, cols, rows, glyphs: 0 };
}

export function paintSnapshot(
  snapshot: GridSnapshot,
  cells: readonly number[],
  value: string,
): GridSnapshot {
  if (cells.length === 0) return snapshot;
  const lines = snapshot.lines.slice();
  const rowChars = new Map<number, string[]>();
  let delta = 0;
  for (const index of cells) {
    const r = Math.floor(index / snapshot.cols);
    const c = index % snapshot.cols;
    if (r < 0 || r >= snapshot.rows || c < 0 || c >= snapshot.cols) continue;
    const chars = rowChars.get(r) ?? Array.from(lines[r]);
    const before = chars[c];
    if (before === value) continue;
    if (before !== " " && before !== "\u2800") delta--;
    if (value !== " " && value !== "\u2800") delta++;
    chars[c] = value;
    rowChars.set(r, chars);
  }
  if (rowChars.size === 0) return snapshot;
  for (const [r, chars] of rowChars) lines[r] = chars.join("");
  return {
    lines,
    cols: snapshot.cols,
    rows: snapshot.rows,
    glyphs: snapshot.glyphs + delta,
  };
}

function sameSnapshot(a: GridSnapshot | null, b: GridSnapshot | null): boolean {
  if (a === b) return true;
  if (!a || !b || a.cols !== b.cols || a.rows !== b.rows || a.lines.length !== b.lines.length) {
    return false;
  }
  for (let i = 0; i < a.lines.length; i++) {
    if (a.lines[i] !== b.lines[i]) return false;
  }
  return true;
}

export interface HistoryState {
  past: GridSnapshot[];
  present: GridSnapshot | null;
  future: GridSnapshot[];
  strokeBase: GridSnapshot | null;
}

export type HistoryAction =
  | { type: "setBase"; snapshot: GridSnapshot }
  | { type: "beginStroke" }
  | { type: "paint"; cells: number[]; value: string }
  | { type: "endStroke" }
  | { type: "undo" }
  | { type: "redo" }
  | { type: "resetEdits"; base: GridSnapshot }
  | { type: "clearCanvas"; blank: GridSnapshot }
  | { type: "restoreStacks"; past: GridSnapshot[]; present: GridSnapshot | null; future: GridSnapshot[] };

const INITIAL_STATE: HistoryState = {
  past: [],
  present: null,
  future: [],
  strokeBase: null,
};

function pushPast(past: GridSnapshot[], snapshot: GridSnapshot): GridSnapshot[] {
  const next = past.concat(cloneSnapshot(snapshot));
  return next.length > MAX_HISTORY ? next.slice(next.length - MAX_HISTORY) : next;
}

export function historyReducer(state: HistoryState, action: HistoryAction): HistoryState {
  switch (action.type) {
    case "setBase":
      return {
        past: [],
        present: cloneSnapshot(action.snapshot),
        future: [],
        strokeBase: null,
      };
    case "beginStroke":
      return {
        ...state,
        strokeBase: state.present ? cloneSnapshot(state.present) : null,
      };
    case "paint": {
      if (!state.present) return state;
      const next = paintSnapshot(state.present, action.cells, action.value);
      if (next === state.present) return state;
      return { ...state, present: next };
    }
    case "endStroke": {
      const base = state.strokeBase;
      if (!base) return state;
      if (sameSnapshot(base, state.present)) {
        return { ...state, strokeBase: null };
      }
      return {
        past: pushPast(state.past, base),
        present: state.present,
        future: [],
        strokeBase: null,
      };
    }
    case "undo": {
      if (state.past.length === 0 || !state.present) return state;
      const previous = state.past[state.past.length - 1];
      return {
        past: state.past.slice(0, -1),
        present: cloneSnapshot(previous),
        future: [cloneSnapshot(state.present), ...state.future].slice(0, MAX_HISTORY),
        strokeBase: null,
      };
    }
    case "redo": {
      if (state.future.length === 0 || !state.present) return state;
      const next = state.future[0];
      return {
        past: pushPast(state.past, state.present),
        present: cloneSnapshot(next),
        future: state.future.slice(1),
        strokeBase: null,
      };
    }
    case "resetEdits": {
      if (!state.present || sameSnapshot(state.present, action.base)) return state;
      return {
        past: pushPast(state.past, state.present),
        present: cloneSnapshot(action.base),
        future: [],
        strokeBase: null,
      };
    }
    case "clearCanvas": {
      if (!state.present || sameSnapshot(state.present, action.blank)) return state;
      return {
        past: pushPast(state.past, state.present),
        present: cloneSnapshot(action.blank),
        future: [],
        strokeBase: null,
      };
    }
    case "restoreStacks": {
      return {
        past: action.past.slice(-MAX_HISTORY),
        present: action.present ? cloneSnapshot(action.present) : null,
        future: action.future.slice(0, MAX_HISTORY),
        strokeBase: null,
      };
    }
    default:
      return state;
  }
}

export function useGridHistory() {
  const [state, dispatch] = React.useReducer(historyReducer, INITIAL_STATE);
  return { state, dispatch };
}
