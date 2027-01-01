"use client"

import * as React from "react"
import {
  addAsset,
  getHistoryStacks,
  getStudioState,
  replaceWorkspace,
  restoreHistoryStacks,
  restoreSegmentState,
  showToast,
  useStudio,
} from "@/modules/shared-core/state/studio-store"
import type { PipelineAsset } from "@/modules/shared-core/lib/types"
import {
  clearAutosave,
  decodeAssetRecord,
  downloadWorkspace,
  loadAutosave,
  parseWorkspaceFile,
  saveAutosave,
  serializeWorkspaceWithAssets,
  type WorkspaceSnapshot,
} from "@/modules/shared-core/lib/workspace-file"

export async function buildSnapshot(): Promise<WorkspaceSnapshot> {
  const state = getStudioState()
  const stacks = getHistoryStacks()
  return serializeWorkspaceWithAssets({
    segment: state.segment,
    activeAssetId: state.activeAssetId,
    recipes: state.recipes,
    undoDepth: stacks?.past.length ?? state.undoDepth,
    redoDepth: stacks?.future.length ?? state.redoDepth,
    undoStacks: stacks ?? undefined,
    segmentState: state.segmentState ?? undefined,
    assets: state.tray.map((asset) => ({
      id: asset.id,
      name: asset.name,
      kind: asset.kind,
      mime: asset.mime,
      blob: asset.blob,
      source: asset.source,
      width: asset.width,
      height: asset.height,
      pages: asset.pages,
      text: asset.text,
    })),
  })
}

export function applySnapshot(snapshot: WorkspaceSnapshot): number {
  const assets: PipelineAsset[] = snapshot.assets.map((record) => {
    const blob = decodeAssetRecord(record)
    return {
      id: record.id,
      name: record.name,
      kind: record.kind as PipelineAsset["kind"],
      mime: record.mime,
      blob,
      width: record.width,
      height: record.height,
      pages: record.pages,
      text: record.text,
      thumbUrl: URL.createObjectURL(blob),
      source: "external",
      createdAt: Date.now(),
    }
  })
  replaceWorkspace({
    segment: snapshot.segment,
    activeAssetId: snapshot.activeAssetId,
    assets,
    recipes: snapshot.recipes,
  })
  if (snapshot.undoStacks) {
    restoreHistoryStacks(snapshot.undoStacks)
  }
  restoreSegmentState(snapshot.segmentState ?? null)
  return assets.length
}

export async function saveWorkspaceFile() {
  try {
    const snapshot = await buildSnapshot()
    downloadWorkspace(snapshot)
    await saveAutosave(snapshot)
    showToast(`Workspace saved (${snapshot.assets.length} assets, ${snapshot.recipes.length} recipes).`)
  } catch (error) {
    showToast(error instanceof Error ? error.message : "Save workspace failed")
  }
}

export async function loadWorkspaceText(text: string) {
  try {
    const snapshot = parseWorkspaceFile(text)
    const count = applySnapshot(snapshot)
    await saveAutosave(snapshot)
    showToast(`Workspace loaded (${count} assets, ${snapshot.recipes.length} recipes).`)
  } catch (error) {
    showToast(error instanceof Error ? error.message : "Load workspace failed")
  }
}

let autoSaveTimer: number | null = null

function scheduleAutosave() {
  if (autoSaveTimer !== null) window.clearTimeout(autoSaveTimer)
  autoSaveTimer = window.setTimeout(() => {
    autoSaveTimer = null
    void buildSnapshot().then((snapshot) => saveAutosave(snapshot))
  }, 1200)
}

/** Mounted once by the shell: restores the last session and keeps IndexedDB in sync. */
export function useWorkspacePersistence() {
  const tray = useStudio((s) => s.tray)
  const recipes = useStudio((s) => s.recipes)
  const segment = useStudio((s) => s.segment)
  const activeAssetId = useStudio((s) => s.activeAssetId)
  const workspaceRevision = useStudio((s) => s.workspaceRevision)

  React.useEffect(() => {
    let restored = false
    void loadAutosave().then((snapshot) => {
      if (restored) return
      if (!snapshot) return
      const empty = getStudioState().tray.length === 0 && getStudioState().recipes.length === 0
      if (!empty) return
      const count = applySnapshot(snapshot)
      showToast(`Recovered previous workspace (${count} assets, ${snapshot.recipes.length} recipes).`)
      restored = true
    })
    return () => {
      restored = true
    }
  }, [])

  React.useEffect(() => {
    scheduleAutosave()
  }, [tray, recipes, segment, activeAssetId, workspaceRevision])
}

export async function resetWorkspace() {
  await clearAutosave()
  replaceWorkspace({ segment: "seg-01-pixelglyph", activeAssetId: null, assets: [], recipes: [] })
  restoreSegmentState(null)
  showToast("Workspace cleared and autosave reset.")
}

export async function readWorkspaceFile(file: File) {
  await loadWorkspaceText(await file.text())
}

export function importAssetFile(file: File) {
  addAsset({
    name: file.name,
    kind: "image",
    mime: file.type || "image/png",
    blob: file,
    source: "external",
  })
}
