"use client";

import * as React from "react";
import { cloneSnapshot, sameSnapshot } from "./document";
import type { GlyphSnapshot } from "./types";

const MAX_HISTORY = 60;

export interface HistoryState {
  past: GlyphSnapshot[];
  present: GlyphSnapshot | null;
  future: GlyphSnapshot[];
  /** Snapshot captured at the start of the current drag stroke or gesture. */
  strokeBase: GlyphSnapshot | null;
}

export type HistoryAction =
  | { type: "setBase"; snapshot: GlyphSnapshot }
  | { type: "beginStroke" }
  /** During a stroke: replaces the present without creating history entries. */
  | { type: "update"; snapshot: GlyphSnapshot }
  /** Ends a stroke: pushes the pre-stroke snapshot as one undo step if anything changed. */
  | { type: "endStroke" }
  /** One-shot mutation: pushes present into the past and replaces it. */
  | { type: "commit"; snapshot: GlyphSnapshot }
  | { type: "undo" }
  | { type: "redo" }
  | { type: "restoreStacks"; past: GlyphSnapshot[]; present: GlyphSnapshot | null; future: GlyphSnapshot[] };

const INITIAL_STATE: HistoryState = {
  past: [],
  present: null,
  future: [],
  strokeBase: null,
};

function pushPast(past: GlyphSnapshot[], snapshot: GlyphSnapshot): GlyphSnapshot[] {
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
    case "update": {
      if (!state.present) return { ...state, present: cloneSnapshot(action.snapshot) };
      if (sameSnapshot(state.present, action.snapshot)) return state;
      return { ...state, present: cloneSnapshot(action.snapshot) };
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
    case "commit": {
      if (!state.present) {
        return { past: [], present: cloneSnapshot(action.snapshot), future: [], strokeBase: null };
      }
      if (sameSnapshot(state.present, action.snapshot)) return state;
      return {
        past: pushPast(state.past, state.present),
        present: cloneSnapshot(action.snapshot),
        future: [],
        strokeBase: state.strokeBase,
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
    case "restoreStacks": {
      return {
        past: action.past.slice(-MAX_HISTORY).map(cloneSnapshot),
        present: action.present ? cloneSnapshot(action.present) : null,
        future: action.future.slice(0, MAX_HISTORY).map(cloneSnapshot),
        strokeBase: null,
      };
    }
    default:
      return state;
  }
}

export function useGlyphHistory() {
  const [state, dispatch] = React.useReducer(historyReducer, INITIAL_STATE);
  return { state, dispatch };
}
