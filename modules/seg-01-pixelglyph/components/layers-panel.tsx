"use client"

import * as React from "react"
import {
  ChevronDown,
  ChevronUp,
  Copy,
  Eye,
  EyeOff,
  Layers,
  Lock,
  LockOpen,
  Merge,
  Pencil,
  Plus,
  Trash2,
} from "lucide-react"
import { Button } from "@/modules/shared-core/components/ui/button"
import { SectionTitle } from "./controls"
import type { Messages } from "@/modules/seg-01-pixelglyph/lib/i18n"
import {
  activeLayer,
  addLayer,
  deleteLayer,
  duplicateLayer,
  isLayerEditable,
  mergeLayerDown,
  moveLayer,
  renameLayer,
  setActiveLayer,
  toggleLayerLock,
  toggleLayerVisibility,
} from "@/modules/seg-01-pixelglyph/lib/document"
import type { GlyphDocument } from "@/modules/seg-01-pixelglyph/lib/types"
import { cn } from "@/modules/shared-core/lib/utils"

export function LayersPanel({
  doc,
  onDocChange,
  onNotice,
  t,
}: {
  doc: GlyphDocument | null
  onDocChange: (next: GlyphDocument) => void
  onNotice: (message: string) => void
  t: Messages
}) {
  const [renamingId, setRenamingId] = React.useState<string | null>(null)
  const [renameValue, setRenameValue] = React.useState("")

  if (!doc) {
    return (
      <div className="space-y-2 rounded-xl border border-border bg-muted/30 p-3">
        <SectionTitle title={t.layers} />
        <p className="text-[11px] text-muted-foreground">{t.exportRequiresImage}</p>
      </div>
    )
  }

  const active = activeLayer(doc);
  const editable = isLayerEditable(active);
  const ordered = doc.layers
    .map((layer, index) => ({ layer, index }))
    .slice()
    .reverse();

  const beginRename = (id: string, name: string) => {
    setRenamingId(id);
    setRenameValue(name);
  };

  const commitRename = () => {
    if (renamingId === null) return;
    if (!renameValue.trim()) {
      onNotice(t.layerEmptyName);
      return;
    }
    onDocChange(renameLayer(doc, renamingId, renameValue));
    setRenamingId(null);
  };

  const handleDelete = () => {
    if (!active) return;
    const next = deleteLayer(doc, active.id);
    if (next === doc) {
      onNotice(t.layerCannotDelete);
      return;
    }
    onDocChange(next);
  };

  const handleMerge = () => {
    const next = mergeLayerDown(doc);
    if (next === doc) {
      onNotice(t.layerCannotMerge);
      return;
    }
    onDocChange(next);
  };

  return (
    <div className="space-y-2.5 rounded-xl border border-border bg-muted/30 p-3">
      <SectionTitle
        title={t.layers}
        action={
          <div className="flex items-center gap-1">
            <Button type="button" variant="ghost" size="xs" onClick={() => onDocChange(addLayer(doc))} className="gap-1">
              <Plus className="size-3.5" />
              {t.layerAdd}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="xs"
              onClick={() => onDocChange(duplicateLayer(doc))}
              className="gap-1"
              title={t.layerDuplicate}
            >
              <Copy className="size-3.5" />
              {t.layerDuplicate}
            </Button>
          </div>
        }
      />

      <ul className="space-y-1.5">
        {ordered.map(({ layer, index }) => {
          const isActive = layer.id === doc.activeLayerId;
          const isTop = index === doc.layers.length - 1;
          const isBottom = index === 0;
          return (
            <li
              key={layer.id}
              className={cn(
                "rounded-lg border bg-background px-2 py-1.5 text-xs transition-colors",
                isActive ? "border-primary" : "border-border",
              )}
            >
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => onDocChange(toggleLayerVisibility(doc, layer.id))}
                  aria-label={layer.visible ? t.layerHide : t.layerShow}
                  title={layer.visible ? t.layerHide : t.layerShow}
                  className="rounded p-1 text-muted-foreground hover:text-foreground"
                >
                  {layer.visible ? <Eye className="size-3.5" /> : <EyeOff className="size-3.5" />}
                </button>
                <button
                  type="button"
                  onClick={() => onDocChange(toggleLayerLock(doc, layer.id))}
                  aria-label={layer.locked ? t.layerUnlock : t.layerLock}
                  title={layer.locked ? t.layerUnlock : t.layerLock}
                  className="rounded p-1 text-muted-foreground hover:text-foreground"
                >
                  {layer.locked ? <Lock className="size-3.5" /> : <LockOpen className="size-3.5" />}
                </button>
                {renamingId === layer.id ? (
                  <input
                    autoFocus
                    value={renameValue}
                    onChange={(e) => setRenameValue(e.target.value)}
                    onBlur={commitRename}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") commitRename();
                      if (e.key === "Escape") setRenamingId(null);
                    }}
                    placeholder={t.layerNamePlaceholder}
                    aria-label={t.layerRename}
                    className="h-6 min-w-0 flex-1 rounded border border-primary bg-background px-1.5 text-xs text-foreground outline-none"
                  />
                ) : (
                  <button
                    type="button"
                    onClick={() => onDocChange(setActiveLayer(doc, layer.id))}
                    onDoubleClick={() => beginRename(layer.id, layer.name)}
                    className={cn(
                      "flex min-w-0 flex-1 items-center gap-1.5 truncate rounded px-1 py-0.5 text-left",
                      isActive ? "font-medium text-foreground" : "text-muted-foreground hover:text-foreground",
                    )}
                    title={`${layer.name} (${t.layerRename}: double-click)`}
                  >
                    <Layers className="size-3.5 shrink-0" />
                    <span className="truncate">{layer.name}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => beginRename(layer.id, layer.name)}
                  aria-label={t.layerRename}
                  title={t.layerRename}
                  className="rounded p-1 text-muted-foreground hover:text-foreground"
                >
                  <Pencil className="size-3.5" />
                </button>
                <button
                  type="button"
                  disabled={isTop}
                  onClick={() => onDocChange(moveLayer(doc, layer.id, 1))}
                  aria-label={t.layerMoveUp}
                  title={t.layerMoveUp}
                  className="rounded p-1 text-muted-foreground hover:text-foreground disabled:opacity-30"
                >
                  <ChevronUp className="size-3.5" />
                </button>
                <button
                  type="button"
                  disabled={isBottom}
                  onClick={() => onDocChange(moveLayer(doc, layer.id, -1))}
                  aria-label={t.layerMoveDown}
                  title={t.layerMoveDown}
                  className="rounded p-1 text-muted-foreground hover:text-foreground disabled:opacity-30"
                >
                  <ChevronDown className="size-3.5" />
                </button>
              </div>
            </li>
          );
        })}
      </ul>

      <div className="flex flex-wrap items-center gap-1.5">
        <Button type="button" variant="outline" size="xs" onClick={handleMerge} className="gap-1">
          <Merge className="size-3.5" />
          {t.layerMergeDown}
        </Button>
        <Button type="button" variant="outline" size="xs" onClick={handleDelete} className="gap-1 text-destructive">
          <Trash2 className="size-3.5" />
          {t.layerDelete}
        </Button>
      </div>

      {!editable ? (
        <p className="rounded-lg border border-destructive/40 bg-destructive/10 p-2 text-[11px] text-destructive">
          {t.layerLockedNotice}
        </p>
      ) : null}
      <p className="text-[11px] leading-relaxed text-muted-foreground">{t.layerCompositionHint}</p>
    </div>
  );
}
