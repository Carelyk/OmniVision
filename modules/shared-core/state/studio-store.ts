"use client"

import * as React from "react"
import type { AssetKind, PipelineAsset, Recipe, RecipeStep, SegmentId } from "@/modules/shared-core/lib/types"

const MAX_TRAY = 16

export interface StudioState {
  segment: SegmentId
  tray: PipelineAsset[]
  activeAssetId: string | null
  recipes: Recipe[]
  toast: string | null
  paletteOpen: boolean
  drawer: "recipes" | "pack" | "vault" | null
  codeExport: { segment: SegmentId; ops: RecipeStep[] } | null
  incoming: { segment: SegmentId; assetId: string; nonce: number } | null
  liveOpen: boolean
  perfOpen: boolean
  undoDepth: number
  redoDepth: number
  /** Opaque per-segment editor state persisted inside `.omnivision` workspaces. */
  segmentState: unknown | null
  /** Incremented whenever a workspace is loaded so the active segment can hydrate. */
  segmentStateNonce: number
  /** Incremented on any persisted change so autosave can debounce again. */
  workspaceRevision: number
}

type Listener = () => void

function createId(prefix: string) {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`
}

let state: StudioState = {
  segment: "seg-01-pixelglyph",
  tray: [],
  activeAssetId: null,
  recipes: [],
  toast: null,
  paletteOpen: false,
  drawer: null,
  codeExport: null,
  incoming: null,
  liveOpen: false,
  perfOpen: false,
  undoDepth: 0,
  redoDepth: 0,
  segmentState: null,
  segmentStateNonce: 0,
  workspaceRevision: 0,
}

/** Called by the active segment whenever its persisted editor state changes. */
export function updateSegmentState(segmentState: unknown) {
  state = { ...state, segmentState, workspaceRevision: state.workspaceRevision + 1 }
  emit()
}

let segmentHydrator: ((state: unknown) => void) | null = null

/** The active segment registers a callback that applies persisted editor state after a workspace load. */
export function registerSegmentHydrator(handler: ((state: unknown) => void) | null) {
  segmentHydrator = handler
  if (handler && state.segmentState) {
    const pending = state.segmentState
    queueMicrotask(() => {
      if (segmentHydrator === handler) handler(pending)
    })
  }
}

/** Called after a workspace snapshot is applied; bumps the nonce so the segment hydrates. */
export function restoreSegmentState(segmentState: unknown) {
  state = { ...state, segmentState: segmentState ?? null, segmentStateNonce: state.segmentStateNonce + 1 }
  emit()
  segmentHydrator?.(state.segmentState)
}

export interface HistoryStacks {
  past: unknown[]
  present: unknown | null
  future: unknown[]
}

export interface HistoryBridge {
  getStacks: () => HistoryStacks | null
  restore: (stacks: HistoryStacks) => void
}

let historyBridge: HistoryBridge | null = null

export function registerHistoryBridge(bridge: HistoryBridge | null) {
  historyBridge = bridge
}

export function getHistoryStacks(): HistoryStacks | null {
  return historyBridge?.getStacks() ?? null
}

export function restoreHistoryStacks(stacks: HistoryStacks) {
  historyBridge?.restore(stacks)
}

export function syncHistoryDepth(undoDepth: number, redoDepth: number) {
  if (state.undoDepth === undoDepth && state.redoDepth === redoDepth) return
  state = { ...state, undoDepth, redoDepth }
  emit()
}

export function openPerf(open: boolean) {
  setStudioState({ perfOpen: open })
}

export function replaceWorkspace(input: {
  segment: SegmentId
  activeAssetId: string | null
  assets: PipelineAsset[]
  recipes: Recipe[]
}) {
  for (const asset of state.tray) {
    if (asset.thumbUrl) URL.revokeObjectURL(asset.thumbUrl)
  }
  state = {
    ...state,
    segment: input.segment,
    activeAssetId: input.activeAssetId,
    tray: input.assets.slice(0, MAX_TRAY),
    recipes: input.recipes,
  }
  emit()
}

const listeners = new Set<Listener>()

function emit() {
  for (const listener of listeners) listener()
}

export function getStudioState(): StudioState {
  return state
}

export function subscribeStudio(listener: Listener) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function setStudioState(patch: Partial<StudioState>) {
  state = { ...state, ...patch }
  emit()
}

export function useStudio<T>(selector: (s: StudioState) => T): T {
  return React.useSyncExternalStore(
    subscribeStudio,
    () => selector(state),
    () => selector(state),
  )
}

let toastTimer: ReturnType<typeof setTimeout> | null = null

export function showToast(message: string) {
  state = { ...state, toast: message }
  emit()
  if (toastTimer) clearTimeout(toastTimer)
  toastTimer = setTimeout(() => {
    state = { ...state, toast: null }
    emit()
  }, 2800)
}

export function addAsset(input: {
  name: string
  kind: AssetKind
  mime: string
  blob: Blob
  width?: number
  height?: number
  pages?: number
  text?: string
  rows?: string[][]
  source: SegmentId | "external"
  meta?: Record<string, unknown>
}): PipelineAsset {
  const thumbUrl = URL.createObjectURL(input.blob)
  const asset: PipelineAsset = {
    id: createId("asset"),
    createdAt: Date.now(),
    thumbUrl,
    ...input,
  }
  const tray = [asset, ...state.tray].slice(0, MAX_TRAY)
  state = { ...state, tray, activeAssetId: asset.id }
  emit()
  return asset
}

export function getAsset(id: string | null): PipelineAsset | null {
  if (!id) return null
  return state.tray.find((asset) => asset.id === id) ?? null
}

export function setActiveAsset(id: string | null) {
  setStudioState({ activeAssetId: id })
}

export function clearTray() {
  for (const asset of state.tray) {
    if (asset.thumbUrl) URL.revokeObjectURL(asset.thumbUrl)
  }
  setStudioState({ tray: [], activeAssetId: null })
}

export function sendToSegment(segment: SegmentId, assetId: string | null) {
  if (!assetId) {
    showToast("No active asset to send.")
    return
  }
  const asset = getAsset(assetId)
  if (!asset) {
    showToast("Active asset is no longer in the tray.")
    return
  }
  setStudioState({
    segment,
    activeAssetId: assetId,
    incoming: { segment, assetId, nonce: Date.now() },
  })
}

export function consumeIncoming(segment: SegmentId, nonce: number | null) {
  if (state.incoming && state.incoming.segment === segment && state.incoming.nonce === nonce) {
    setStudioState({ incoming: null })
  }
}

export function saveRecipe(recipe: Omit<Recipe, "id" | "createdAt">) {
  const next: Recipe = { ...recipe, id: createId("recipe"), createdAt: Date.now() }
  setStudioState({ recipes: [...state.recipes, next] })
  return next
}

export function deleteRecipe(id: string) {
  setStudioState({ recipes: state.recipes.filter((recipe) => recipe.id !== id) })
}

export function openPalette(open: boolean) {
  setStudioState({ paletteOpen: open })
}

export function openDrawer(drawer: StudioState["drawer"]) {
  setStudioState({ drawer })
}

export function openCodeExport(payload: StudioState["codeExport"]) {
  setStudioState({ codeExport: payload })
}

export function openLive(open: boolean) {
  setStudioState({ liveOpen: open })
}

export function newAssetId() {
  return createId("asset")
}
