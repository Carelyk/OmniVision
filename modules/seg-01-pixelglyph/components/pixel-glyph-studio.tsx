"use client"

import * as React from "react"
import { useTheme } from "next-themes"
import {
  BookmarkPlus,
  Check,
  Code2,
  Copy,
  Download,
  FileCode2,
  FileText,
  Image as ImageIcon,
  Moon,
  Radio,
  Sun,
} from "lucide-react"
import { Button } from "@/modules/shared-core/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/modules/shared-core/components/ui/dialog"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/modules/shared-core/components/ui/select"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/modules/shared-core/components/ui/tabs"
import { TooltipProvider } from "@/modules/shared-core/components/ui/tooltip"
import { CropDialog, type CropRect } from "./crop-dialog"
import { EditPanel } from "./edit-panel"
import { FiltersPanel } from "./filters-panel"
import { GlyphPanel } from "./glyph-panel"
import { GlyphTimeline } from "./glyph-timeline"
import { SourcePanel } from "./source-panel"
import { useAccent, useI18n } from "./studio-context"
import { Workspace } from "./workspace"
import { emptyTimeline, type GlyphTimelineState } from "@/modules/seg-01-pixelglyph/lib/timeline"
import { formatMessage } from "@/modules/seg-01-pixelglyph/lib/i18n"
import {
  buildAnsiText,
  buildCodeSnippet,
  buildHtmlSnippet,
  buildPlainText,
  exportSvgBlob,
  fontFamilyForCanvas,
} from "@/modules/seg-01-pixelglyph/lib/export"
import { useGlyphHistory } from "@/modules/seg-01-pixelglyph/lib/grid-history"
import {
  activeLayer,
  clampSelection,
  clearActiveLayer,
  clearSelection,
  cloneDocument,
  composeCell,
  composeDocument,
  copySelection,
  createDocument,
  isBlankGlyph,
  isLayerEditable,
  mirrorLayer,
  nudgeLayer,
  pasteSelection,
  resizeDocument,
  sameDocument,
  sameSnapshot,
  setCells,
  typeCharAt,
  wrapInTuiFrame,
} from "@/modules/seg-01-pixelglyph/lib/document"
import {
  ADD_GLYPH,
  DEFAULT_GLYPH,
  DEFAULT_SETTINGS,
  FILTER_PRESETS,
  GLYPH_LABELS,
  GLYPH_MODES,
  PALETTE_PRESETS,
} from "@/modules/seg-01-pixelglyph/lib/presets"
import { exportPngBlob } from "@/modules/seg-01-pixelglyph/lib/render"
import { sanitizePixelGlyphState } from "@/modules/seg-01-pixelglyph/lib/segment-state"
import type {
  Accent,
  CellColor,
  ClipboardCells,
  CodeLanguage,
  EditTool,
  FilterPresetId,
  FrameStyle,
  GlyphDocument,
  GlyphMode,
  GlyphSettings,
  GlyphSnapshot,
  MirrorAxis,
  PixelGlyphWorkspaceState,
  ProcessorSettings,
  ResizeAnchor,
  SelectionRect,
  WorkerResponse,
} from "@/modules/seg-01-pixelglyph/lib/types"
import { cn } from "@/modules/shared-core/lib/utils"
import { SegmentBadge } from "@/modules/shared-core/components/segment-icon"
import { openObsidianUri, saveNoteToVault } from "@/modules/shared-core/lib/obsidian-bridge"
import {
  openLive,
  registerHistoryBridge,
  registerSegmentHydrator,
  syncHistoryDepth,
  updateSegmentState,
} from "@/modules/shared-core/state/studio-store"

interface SourceData {
  width: number
  height: number
  rgba: Uint8ClampedArray
  image: HTMLImageElement
  fileName: string
  blob: Blob
}

interface EngineGrid {
  lines: string[]
  cols: number
  rows: number
  glyphs: number
}

interface PendingBase {
  lines: string[]
  cols: number
  rows: number
}

const ACCENTS: Array<{ value: Accent; color: string; labelKey: "accentViolet" | "accentAmber" | "accentRose" }> = [
  { value: "violet", color: "#8B5CF6", labelKey: "accentViolet" },
  { value: "amber", color: "#F59E0B", labelKey: "accentAmber" },
  { value: "rose", color: "#F43F5E", labelKey: "accentRose" },
]

const CODE_LANGUAGES: Array<{ value: CodeLanguage; labelKey: "languagePython" | "languageTypescript" | "languageJavascript" | "languageBash" }> = [
  { value: "python", labelKey: "languagePython" },
  { value: "typescript", labelKey: "languageTypescript" },
  { value: "javascript", labelKey: "languageJavascript" },
  { value: "bash", labelKey: "languageBash" },
]

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement("a")
  a.href = url
  a.download = filename
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function buildPrepareKey(token: number, settings: ProcessorSettings): string {
  return JSON.stringify([
    token,
    settings.source,
    settings.filters,
    settings.glyph.mode,
    settings.glyph.charWidth,
    settings.glyph.aspectFineTune,
  ])
}

function isTypingTarget(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement ||
    (target instanceof HTMLElement && target.isContentEditable)
  )
}

export function PixelGlyphStudio() {
  const { resolvedTheme, setTheme } = useTheme()
  const { t, locale, setLocale } = useI18n()
  const { accent, setAccent } = useAccent()
  const [activeTab, setActiveTab] = React.useState("source")
  const [source, setSource] = React.useState<SourceData | null>(null)
  const [sourceToken, setSourceToken] = React.useState(0)
  const [settings, setSettings] = React.useState<ProcessorSettings>(DEFAULT_SETTINGS)
  const [rawResult, setRawResult] = React.useState<EngineGrid | null>(null)
  const [activeFilterPreset, setActiveFilterPreset] = React.useState<FilterPresetId | null>("default")
  const [tool, setTool] = React.useState<EditTool>("pan")
  const [brushSize, setBrushSize] = React.useState(3)
  const [stampChar, setStampChar] = React.useState<string>(ADD_GLYPH.braille)
  const [fillMatchColor, setFillMatchColor] = React.useState(false)
  const [background, setBackground] = React.useState(PALETTE_PRESETS[0].background)
  const [foreground, setForeground] = React.useState(PALETTE_PRESETS[0].foreground)
  const [activePreset, setActivePreset] = React.useState<string | null>(PALETTE_PRESETS[0].name)
  const [paintFgEnabled, setPaintFgEnabled] = React.useState(false)
  const [paintBgEnabled, setPaintBgEnabled] = React.useState(false)
  const [cellFg, setCellFg] = React.useState(PALETTE_PRESETS[0].foreground)
  const [cellBg, setCellBg] = React.useState(PALETTE_PRESETS[0].background)
  const [gridLines, setGridLines] = React.useState(false)
  const [rulers, setRulers] = React.useState(false)
  const [mirrorX, setMirrorX] = React.useState(false)
  const [mirrorY, setMirrorY] = React.useState(false)
  const [textCursor, setTextCursor] = React.useState<number | null>(null)
  const [fitToken, setFitToken] = React.useState(0)
  const [dropActive, setDropActive] = React.useState(false)
  const [bgProgress, setBgProgress] = React.useState<string | null>(null)
  const [cropOpen, setCropOpen] = React.useState(false)
  const [exportOpen, setExportOpen] = React.useState(false)
  const [codeLang, setCodeLang] = React.useState<CodeLanguage>("python")
  const [toast, setToast] = React.useState<string | null>(null)
  const [baseDoc, setBaseDoc] = React.useState<GlyphDocument | null>(null)
  const [pendingBase, setPendingBase] = React.useState<PendingBase | null>(null)
  const [timeline, setTimeline] = React.useState<GlyphTimelineState>(() => emptyTimeline())

  const { state: history, dispatch } = useGlyphHistory()
  const historyRef = React.useRef(history)
  React.useEffect(() => {
    historyRef.current = history
  }, [history])
  const baseDocRef = React.useRef<GlyphDocument | null>(null)
  React.useEffect(() => {
    baseDocRef.current = baseDoc
  }, [baseDoc])
  const clipboardRef = React.useRef<ClipboardCells | null>(null)

  const present = history.present
  const doc = present?.doc ?? null
  const selection = present?.selection ?? null
  const textCursorRef = React.useRef(textCursor)
  React.useEffect(() => {
    textCursorRef.current = textCursor
  }, [textCursor])

  React.useEffect(() => {
    registerHistoryBridge({
      getStacks: () => {
        const current = historyRef.current
        return { past: current.past, present: current.present, future: current.future }
      },
      restore: (stacks) =>
        dispatch({
          type: "restoreStacks",
          past: (stacks.past as GlyphSnapshot[]) ?? [],
          present: (stacks.present as GlyphSnapshot | null) ?? null,
          future: (stacks.future as GlyphSnapshot[]) ?? [],
        }),
    })
    return () => registerHistoryBridge(null)
  }, [dispatch])

  React.useEffect(() => {
    syncHistoryDepth(history.past.length, history.future.length)
  }, [history.past.length, history.future.length])

  const workerRef = React.useRef<Worker | null>(null)
  const requestIdRef = React.useRef(0)
  const latestIdRef = React.useRef(0)
  const desiredRef = React.useRef<{ prepareKey: string; settings: ProcessorSettings } | null>(null)
  const inFlightPrepareRef = React.useRef<string | null>(null)
  const preparedKeyRef = React.useRef<string | null>(null)
  const sourceRef = React.useRef<SourceData | null>(null)
  const containerRef = React.useRef<HTMLDivElement | null>(null)
  const sourceUrlRef = React.useRef<string | null>(null)
  const tRef = React.useRef(t)
  React.useEffect(() => {
    tRef.current = t
  }, [t])

  const notify = React.useCallback((message: string) => {
    setToast(message)
    window.setTimeout(() => setToast((current) => (current === message ? null : current)), 2600)
  }, [])

  // Global zoom lock: Ctrl+wheel and pinch gestures outside the canvas.
  React.useEffect(() => {
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey) e.preventDefault()
    }
    const onGesture = (e: Event) => e.preventDefault()
    const onTouchMove = (e: TouchEvent) => {
      if (e.touches.length > 1 && !containerRef.current?.contains(e.target as Node)) {
        e.preventDefault()
      }
    }
    window.addEventListener("wheel", onWheel, { passive: false })
    document.addEventListener("gesturestart", onGesture)
    window.addEventListener("touchmove", onTouchMove, { passive: false })
    return () => {
      window.removeEventListener("wheel", onWheel)
      document.removeEventListener("gesturestart", onGesture)
      window.removeEventListener("touchmove", onTouchMove)
    }
  }, [])

  /** One prepare in flight, one process in flight; stale intermediate frames are dropped. */
  const pump = React.useCallback(() => {
    const worker = workerRef.current
    const desired = desiredRef.current
    const currentSource = sourceRef.current
    if (!worker || !desired || !currentSource || inFlightPrepareRef.current !== null) return
    if (preparedKeyRef.current !== desired.prepareKey) {
      const copy = currentSource.rgba.slice()
      const id = ++requestIdRef.current
      inFlightPrepareRef.current = desired.prepareKey
      worker.postMessage(
        {
          type: "prepare",
          id,
          cacheKey: desired.prepareKey,
          width: currentSource.width,
          height: currentSource.height,
          rgba: copy.buffer,
          settings: desired.settings,
        },
        [copy.buffer],
      )
      return
    }
    const id = ++requestIdRef.current
    latestIdRef.current = id
    worker.postMessage({
      type: "process",
      id,
      cacheKey: desired.prepareKey,
      settings: desired.settings,
    })
  }, [])

  React.useEffect(() => {
    const worker = new Worker(new URL("../../../workers/glyph.worker.ts", import.meta.url))
    worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
      const data = event.data
      if (data.type === "prepared") {
        if (inFlightPrepareRef.current === data.cacheKey) inFlightPrepareRef.current = null
        preparedKeyRef.current = data.cacheKey
        pump()
        return
      }
      if (data.type === "cache-miss") {
        preparedKeyRef.current = null
        pump()
        return
      }
      if (data.type === "error") {
        if (inFlightPrepareRef.current !== null) inFlightPrepareRef.current = null
        notify(formatMessage(tRef.current.processingFailed, { error: data.error }))
        pump()
        return
      }
      if (data.id !== latestIdRef.current) return
      setRawResult({
        lines: data.text.split("\n"),
        cols: data.cols,
        rows: data.rows,
        glyphs: data.glyphs,
      })
    }
    workerRef.current = worker
    return () => {
      worker.terminate()
      workerRef.current = null
    }
  }, [notify, pump])

  React.useEffect(() => {
    if (!source) return
    sourceRef.current = source
    const prepareKey = buildPrepareKey(sourceToken, settings)
    desiredRef.current = { prepareKey, settings }
    pump()
  }, [source, sourceToken, settings, pump])

  /**
   * Engine output handling.
   * - No document yet: initialize the base layer.
   * - Document matches the previous engine base: replace it without history noise.
   * - User edits exist: keep them and stage the new base behind an explicit Regenerate action.
   */
  React.useEffect(() => {
    if (!rawResult) return
    const current = historyRef.current.present
    if (!current) {
      const nextDoc = createDocument(rawResult.lines, rawResult.cols, rawResult.rows, { name: "Base" })
      baseDocRef.current = nextDoc
      setBaseDoc(nextDoc)
      setPendingBase(null)
      dispatch({ type: "setBase", snapshot: { doc: nextDoc, selection: null } })
      setTextCursor(null)
      setFitToken((token) => token + 1)
      return
    }
    const base = baseDocRef.current
    if (base && sameDocument(current.doc, base)) {
      const name = current.doc.layers[0]?.name ?? "Base"
      const id = current.doc.layers[0]?.id
      const nextDoc = createDocument(rawResult.lines, rawResult.cols, rawResult.rows, { name, id })
      baseDocRef.current = nextDoc
      setBaseDoc(nextDoc)
      setPendingBase(null)
      dispatch({ type: "setBase", snapshot: { doc: nextDoc, selection: null } })
      return
    }
    setPendingBase({ lines: rawResult.lines.slice(), cols: rawResult.cols, rows: rawResult.rows })
    notify(tRef.current.regeneratePending)
  }, [rawResult, dispatch, notify])

  const loadSourceFromBlob = React.useCallback(
    (blob: Blob, fileName: string) => {
      const url = URL.createObjectURL(blob)
      const img = new Image()
      img.onload = () => {
        if (sourceUrlRef.current) URL.revokeObjectURL(sourceUrlRef.current)
        sourceUrlRef.current = url
        const canvas = document.createElement("canvas")
        canvas.width = img.naturalWidth
        canvas.height = img.naturalHeight
        const ctx = canvas.getContext("2d", { willReadFrequently: true })
        if (!ctx) return
        ctx.drawImage(img, 0, 0)
        const data = ctx.getImageData(0, 0, canvas.width, canvas.height)
        const next: SourceData = {
          width: canvas.width,
          height: canvas.height,
          rgba: data.data,
          image: img,
          fileName,
          blob,
        }
        sourceRef.current = next
        preparedKeyRef.current = null
        inFlightPrepareRef.current = null
        setSource(next)
        setSourceToken((token) => token + 1)
        setRawResult(null)
        setBgProgress(null)
        setFitToken((token) => token + 1)
      }
      img.onerror = () => {
        URL.revokeObjectURL(url)
        notify(tRef.current.decodeFailed)
      }
      img.src = url
    },
    [notify],
  )

  const handleFile = React.useCallback(
    (file: File) => {
      if (!file.type.startsWith("image/")) {
        notify(tRef.current.invalidFile)
        return
      }
      loadSourceFromBlob(file, file.name)
    },
    [loadSourceFromBlob, notify],
  )

  const handleCrop = React.useCallback(
    (rect: CropRect) => {
      if (!source) return
      const sx = Math.round(rect.x * source.image.naturalWidth)
      const sy = Math.round(rect.y * source.image.naturalHeight)
      const sw = Math.max(1, Math.round(rect.w * source.image.naturalWidth))
      const sh = Math.max(1, Math.round(rect.h * source.image.naturalHeight))
      const canvas = document.createElement("canvas")
      canvas.width = sw
      canvas.height = sh
      const ctx = canvas.getContext("2d")
      if (!ctx) return
      ctx.drawImage(source.image, sx, sy, sw, sh, 0, 0, sw, sh)
      canvas.toBlob((blob) => {
        if (blob) loadSourceFromBlob(blob, `${source.fileName} (cropped)`)
      }, "image/png")
    },
    [loadSourceFromBlob, source],
  )

  const handleRemoveBackground = React.useCallback(async () => {
    if (!source) return
    setBgProgress(tRef.current.loadingModel)
    try {
      const { removeBackground } = await import("@imgly/background-removal")
      const blob = await removeBackground(source.blob, {
        progress: (key: string, current: number, total: number) => {
          const percent = Math.round((current / Math.max(1, total)) * 100)
          const label = key.startsWith("fetch:") ? tRef.current.downloadingModel : tRef.current.removingBackground
          setBgProgress(`${label} ${percent}%`)
        },
        output: { format: "image/png" },
      })
      setBgProgress(tRef.current.decodingResult)
      loadSourceFromBlob(blob, `${source.fileName} (no background)`)
    } catch (error) {
      setBgProgress(null)
      notify(
        formatMessage(tRef.current.backgroundRemovalFailed, {
          error: error instanceof Error ? error.message : String(error),
        }),
      )
    }
  }, [loadSourceFromBlob, notify, source])

  const composed = React.useMemo(() => {
    if (!doc) return null
    const blank = settings.glyph.mode === "braille" ? "\u2800" : " "
    return composeDocument(doc, blank)
  }, [doc, settings.glyph.mode])

  const gridText = React.useMemo(() => (composed ? buildPlainText(composed) : ""), [composed])
  const gridTextRef = React.useRef("")
  React.useEffect(() => {
    gridTextRef.current = gridText
  }, [gridText])

  const paintColor = React.useMemo<CellColor | undefined>(() => {
    if (!paintFgEnabled && !paintBgEnabled) return undefined
    const color: CellColor = {}
    if (paintFgEnabled) color.fg = cellFg
    if (paintBgEnabled) color.bg = cellBg
    return color
  }, [paintFgEnabled, paintBgEnabled, cellFg, cellBg])

  const brushGlyph = ADD_GLYPH[settings.glyph.mode]
  const fontFamily = fontFamilyForCanvas(settings.glyph.font)
  const hasEdits = React.useMemo(() => {
    if (!present || !baseDoc) return false
    return !sameDocument(present.doc, baseDoc)
  }, [present, baseDoc])

  // Persist editor state into the shared workspace store (debounced).
  React.useEffect(() => {
    const timer = window.setTimeout(() => {
      const stateToPersist: PixelGlyphWorkspaceState = {
        settings,
        background,
        foreground,
        activePreset,
        tool,
        brushSize,
        stampChar,
        fillMatchColor,
        paintFgEnabled,
        paintBgEnabled,
        cellFg,
        cellBg,
        gridLines,
        rulers,
        mirrorX,
        mirrorY,
        snapshot: historyRef.current.present,
        timeline,
      }
      updateSegmentState(stateToPersist)
    }, 200)
    return () => window.clearTimeout(timer)
  }, [
    settings,
    background,
    foreground,
    activePreset,
    tool,
    brushSize,
    stampChar,
    fillMatchColor,
    paintFgEnabled,
    paintBgEnabled,
    cellFg,
    cellBg,
    gridLines,
    rulers,
    mirrorX,
    mirrorY,
    history.present,
    timeline,
  ])

  // Hydrate from a loaded workspace snapshot (`.omnivision` v2 or migrated v1).
  // The shared store calls this hydrator whenever a workspace is applied.
  const applyHydratedState = React.useCallback(
    (raw: unknown) => {
      const restored = sanitizePixelGlyphState(raw)
      if (!restored) return
      setSettings(restored.settings)
      setBackground(restored.background)
      setForeground(restored.foreground)
      setActivePreset(restored.activePreset)
      setTool(restored.tool)
      setBrushSize(restored.brushSize)
      setStampChar(restored.stampChar)
      setFillMatchColor(restored.fillMatchColor)
      setPaintFgEnabled(restored.paintFgEnabled)
      setPaintBgEnabled(restored.paintBgEnabled)
      setCellFg(restored.cellFg)
      setCellBg(restored.cellBg)
      setGridLines(restored.gridLines)
      setRulers(restored.rulers)
      setMirrorX(restored.mirrorX)
      setMirrorY(restored.mirrorY)
      setTimeline(restored.timeline ?? emptyTimeline())
      setTextCursor(null)
      setPendingBase(null)
      setRawResult(null)
      setBaseDoc(null)
      baseDocRef.current = null
      if (restored.snapshot) {
        const existing = historyRef.current.present
        if (!existing || !sameSnapshot(existing, restored.snapshot)) {
          dispatch({ type: "setBase", snapshot: restored.snapshot })
        }
      }
      setFitToken((token) => token + 1)
    },
    [dispatch],
  )

  React.useEffect(() => {
    registerSegmentHydrator((raw) => applyHydratedState(raw))
    return () => registerSegmentHydrator(null)
  }, [applyHydratedState])

  const commitDoc = React.useCallback(
    (nextDoc: GlyphDocument, nextSelection?: SelectionRect | null) => {
      const current = historyRef.current.present
      const sel = nextSelection === undefined ? (current?.selection ?? null) : nextSelection
      const clampedSel = sel ? clampSelection(sel, nextDoc.cols, nextDoc.rows) : null
      dispatch({ type: "commit", snapshot: { doc: nextDoc, selection: clampedSel } })
    },
    [dispatch],
  )

  const handleLiveDoc = React.useCallback(
    (nextDoc: GlyphDocument, nextSelection?: SelectionRect | null) => {
      const sel = nextSelection === undefined ? (historyRef.current.present?.selection ?? null) : nextSelection
      dispatch({ type: "update", snapshot: { doc: nextDoc, selection: sel } })
    },
    [dispatch],
  )

  const handleSelectionChange = React.useCallback(
    (nextSelection: SelectionRect | null) => {
      const current = historyRef.current.present
      if (!current) return
      if (!nextSelection && current.selection === null) return
      dispatch({ type: "update", snapshot: { doc: current.doc, selection: nextSelection } })
    },
    [dispatch],
  )

  // Immutable undo/redo shortcuts with input-focus guard.
  React.useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || isTypingTarget(e.target)) return
      const key = e.key.toLowerCase()
      if (key === "z" && !e.shiftKey) {
        e.preventDefault()
        dispatch({ type: "undo" })
      } else if ((key === "z" && e.shiftKey) || key === "y") {
        e.preventDefault()
        dispatch({ type: "redo" })
      }
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [dispatch])

  const handleBeginStroke = React.useCallback(() => {
    dispatch({ type: "beginStroke" })
  }, [dispatch])

  const handleEndStroke = React.useCallback(() => {
    dispatch({ type: "endStroke" })
  }, [dispatch])

  const handleResetEdits = React.useCallback(() => {
    if (!baseDocRef.current) return
    dispatch({ type: "commit", snapshot: { doc: cloneDocument(baseDocRef.current), selection: null } })
  }, [dispatch])

  const handleClearCanvas = React.useCallback(() => {
    const current = historyRef.current.present
    if (!current) return
    if (!isLayerEditable(activeLayer(current.doc))) {
      notify(tRef.current.layerLockedNotice)
      return
    }
    const next = clearActiveLayer(current.doc)
    if (next === current.doc) return
    dispatch({ type: "commit", snapshot: { doc: next, selection: current.selection } })
    notify(tRef.current.clearCanvas)
  }, [dispatch, notify])

  const applyPendingBase = React.useCallback(() => {
    if (!pendingBase) return
    const nextDoc = createDocument(pendingBase.lines, pendingBase.cols, pendingBase.rows, { name: "Base" })
    baseDocRef.current = nextDoc
    setBaseDoc(nextDoc)
    dispatch({ type: "commit", snapshot: { doc: nextDoc, selection: null } })
    setPendingBase(null)
    setTextCursor(null)
    setFitToken((token) => token + 1)
    notify(tRef.current.regenerateDone)
  }, [dispatch, notify, pendingBase])

  const keepEdits = React.useCallback(() => {
    setPendingBase(null)
    notify(tRef.current.regenerateDiscard)
  }, [notify])

  const handlePickCell = (index: number) => {
    const current = historyRef.current.present
    if (!current) return
    const cell = composeCell(current.doc, index)
    if (!isBlankGlyph(cell.ch)) setStampChar(cell.ch)
    if (cell.color?.fg) {
      setCellFg(cell.color.fg)
      setPaintFgEnabled(true)
    }
    if (cell.color?.bg) {
      setCellBg(cell.color.bg)
      setPaintBgEnabled(true)
    }
    notify(t.pickedCell)
  }

  const handleTextClick = (index: number) => {
    const current = historyRef.current.present
    if (!current) return
    if (!isLayerEditable(activeLayer(current.doc))) {
      notify(t.layerLockedNotice)
      return
    }
    setTextCursor(index)
  }

  const handleTextKey = (key: string) => {
    const current = historyRef.current.present
    const cursor = textCursorRef.current
    if (!current || cursor === null) return
    if (!isLayerEditable(activeLayer(current.doc))) {
      notify(t.layerLockedNotice)
      return
    }
    if (key === "Enter") {
      const res = typeCharAt(current.doc, cursor, "Enter")
      setTextCursor(res.nextIndex)
      return
    }
    const result = typeCharAt(current.doc, cursor, key, paintColor)
    if (result.doc !== current.doc) commitDoc(result.doc)
    setTextCursor(result.nextIndex)
  }

  const handleTextBackspace = () => {
    const current = historyRef.current.present
    const cursor = textCursorRef.current
    if (!current || cursor === null) return
    if (!isLayerEditable(activeLayer(current.doc))) {
      notify(t.layerLockedNotice)
      return
    }
    const col = cursor % current.doc.cols
    if (col === 0) return
    const target = cursor - 1
    const next = setCells(current.doc, [target], " ", "clear")
    if (next !== current.doc) commitDoc(next)
    setTextCursor(target)
  }

  const handleTextDelete = () => {
    const current = historyRef.current.present
    const cursor = textCursorRef.current
    if (!current || cursor === null) return
    if (!isLayerEditable(activeLayer(current.doc))) {
      notify(t.layerLockedNotice)
      return
    }
    const next = setCells(current.doc, [cursor], " ", "clear")
    if (next !== current.doc) commitDoc(next)
  }

  const handleTextMove = (dx: number, dy: number) => {
    const current = historyRef.current.present
    const cursor = textCursorRef.current
    if (!current || cursor === null) return
    const cols = current.doc.cols
    const rows = current.doc.rows
    const col = Math.min(cols - 1, Math.max(0, (cursor % cols) + dx))
    const row = Math.min(rows - 1, Math.max(0, Math.floor(cursor / cols) + dy))
    setTextCursor(row * cols + col)
  }

  const handleCopy = () => {
    const current = historyRef.current.present
    if (!current?.selection) {
      notify(t.selectionEmpty)
      return
    }
    const clip = copySelection(current.doc, current.selection)
    if (!clip) return
    clipboardRef.current = clip
    notify(t.copiedSelection)
  }

  const handlePaste = () => {
    const current = historyRef.current.present
    const clip = clipboardRef.current
    if (!current) return
    if (!clip) {
      notify(t.nothingToPaste)
      return
    }
    if (!isLayerEditable(activeLayer(current.doc))) {
      notify(t.layerLockedNotice)
      return
    }
    const targetX = current.selection ? current.selection.x : 0
    const targetY = current.selection ? current.selection.y : 0
    const next = pasteSelection(current.doc, clip, targetX, targetY)
    if (next === current.doc) return
    commitDoc(next)
    notify(t.pastedSelection)
  }

  const handleDeleteSelection = () => {
    const current = historyRef.current.present
    if (!current?.selection) return
    if (!isLayerEditable(activeLayer(current.doc))) {
      notify(t.layerLockedNotice)
      return
    }
    const next = clearSelection(current.doc, current.selection)
    if (next === current.doc) return
    commitDoc(next)
    notify(t.selectionCleared)
  }

  const handleMirror = (axis: MirrorAxis) => {
    const current = historyRef.current.present
    if (!current) return
    if (!isLayerEditable(activeLayer(current.doc))) {
      notify(t.layerLockedNotice)
      return
    }
    const next = mirrorLayer(current.doc, axis, current.selection)
    if (next === current.doc) return
    commitDoc(next)
  }

  const handleNudge = (dx: number, dy: number) => {
    const current = historyRef.current.present
    if (!current) return
    if (!isLayerEditable(activeLayer(current.doc))) {
      notify(t.layerLockedNotice)
      return
    }
    const result = nudgeLayer(current.doc, dx, dy, current.selection)
    if (result.doc === current.doc) return
    commitDoc(result.doc, result.selection)
  }

  const handleResize = (cols: number, rows: number, anchorX: ResizeAnchor, anchorY: ResizeAnchor) => {
    const current = historyRef.current.present
    if (!current) return
    const next = resizeDocument(current.doc, cols, rows, anchorX, anchorY)
    if (next === current.doc) return
    commitDoc(next)
    notify(`${t.canvasWidth} ${next.cols} x ${t.canvasHeight} ${next.rows}`)
  }

  const handleWrapFrame = (style: FrameStyle, title: string, label: string) => {
    const current = historyRef.current.present
    if (!current) return
    if (!isLayerEditable(activeLayer(current.doc))) {
      notify(t.layerLockedNotice)
      return
    }
    const next = wrapInTuiFrame(current.doc, style, title, label)
    if (next === current.doc) return
    commitDoc(next, null)
  }

  const handleLayerDocChange = (next: GlyphDocument) => {
    const current = historyRef.current.present
    if (!current || next === current.doc) return
    const onlyActiveChanged = sameDocument(
      { ...next, activeLayerId: current.doc.activeLayerId },
      current.doc,
    )
    if (onlyActiveChanged) {
      dispatch({ type: "update", snapshot: { doc: next, selection: current.selection } })
      return
    }
    commitDoc(next)
  }

  const copyText = async (text: string, successMessage: string) => {
    try {
      await navigator.clipboard.writeText(text)
      notify(successMessage)
    } catch {
      notify(t.clipboardDenied)
    }
  }

  const handleCopyPlain = () => {
    if (!composed) return
    void copyText(gridTextRef.current, t.copiedText)
  }

  const handleCopyAnsi = () => {
    if (!composed) return
    void copyText(buildAnsiText(composed, background, foreground), t.copiedAnsi)
  }

  const handleCopyHtml = () => {
    if (!composed) return
    const snippet = buildHtmlSnippet(composed, background, foreground, settings.glyph.mode, settings.glyph.font)
    void copyText(snippet, t.copiedHtml)
  }

  const handleCopyCode = () => {
    if (!composed) return
    void copyText(buildCodeSnippet(composed, codeLang), t.copiedCode)
  }

  const handleExportTxt = () => {
    if (!composed) return
    downloadBlob(new Blob([gridTextRef.current], { type: "text/plain;charset=utf-8" }), "pixelglyph.txt")
  }

  const handleExportPng = async () => {
    if (!composed) return
    try {
      const blob = await exportPngBlob(
        composed,
        {
          background,
          foreground,
          mode: settings.glyph.mode,
          fontFamily,
          paintBackground: true,
        },
        3,
      )
      downloadBlob(blob, "pixelglyph.png")
    } catch {
      notify(t.pngFailed)
    }
  }

  const handleExportSvg = () => {
    if (!composed) return
    try {
      const blob = exportSvgBlob(composed, background, foreground, settings.glyph.mode, settings.glyph.font)
      downloadBlob(blob, "pixelglyph.svg")
    } catch {
      notify(t.svgFailed)
    }
  }

  const handleSaveObsidian = async () => {
    if (!composed) return
    try {
      const png = await exportPngBlob(
        composed,
        {
          background,
          foreground,
          mode: settings.glyph.mode,
          fontFamily,
          paintBackground: true,
        },
        3,
      )
      const ascii = gridTextRef.current.trim()
      const fence = "```"
      const markdown = [
        `Mode: ${settings.glyph.mode} (${composed.cols}x${composed.rows}, ${composed.glyphs} glyphs)`,
        `Palette: ${foreground} on ${background}`,
        `Layers: ${doc?.layers.length ?? 0}`,
        "",
        "Plain text below keeps characters and layout only. Colors and layers live in the attached PNG.",
        "",
        `${fence}text`,
        ascii.slice(0, 6000),
        `${fence}`,
        "",
        "Rendered glyph sheet attached below.",
      ].join("\n")
      const note = await saveNoteToVault({
        title: `PixelGlyph ${new Date().toISOString().slice(0, 10)}`,
        markdown,
        attachments: [{ filename: "pixelglyph.png", blob: png }],
        tags: ["omnivision", "pixelglyph"],
      })
      if (!note.ok) {
        notify(note.error)
        return
      }
      notify(`Saved to vault: ${note.result.note_path}`)
      openObsidianUri(note.result.uri)
    } catch {
      notify(t.pngFailed)
    }
  }

  const setGlyphMode = (mode: GlyphMode) => {
    setSettings((prev) => ({ ...prev, glyph: { ...prev.glyph, mode } }))
    setActiveFilterPreset(null)
    setTextCursor(null)
  }

  const updateGlyph = (next: GlyphSettings) => {
    setSettings((prev) => ({ ...prev, glyph: next }))
    setActiveFilterPreset(null)
  }

  const applyFilterPreset = (id: FilterPresetId) => {
    const preset = FILTER_PRESETS.find((item) => item.id === id)
    if (!preset) return
    setSettings((prev) => ({
      ...prev,
      filters: { ...DEFAULT_SETTINGS.filters, ...preset.filters },
      glyph: {
        ...prev.glyph,
        ...preset.glyph,
        font: prev.glyph.font,
        customRamp: prev.glyph.customRamp,
        charWidth: prev.glyph.charWidth,
        aspectFineTune: prev.glyph.aspectFineTune,
      },
    }))
    setActiveFilterPreset(id)
  }

  const applyPreset = (bg: string, fg: string, name: string) => {
    setBackground(bg)
    setForeground(fg)
    setActivePreset(name)
  }

  const handleToolChange = (next: EditTool) => {
    setTool(next)
    if (next !== "text") setTextCursor(null)
  }

  const codeSnippet = React.useMemo(
    () => (composed ? buildCodeSnippet(composed, codeLang) : ""),
    [composed, codeLang],
  )

  return (
    <TooltipProvider delay={200}>
      <div
        className="flex h-full w-full flex-col overflow-hidden bg-background text-foreground"
        onDragOver={(e) => {
          if (e.dataTransfer.types.includes("Files")) {
            e.preventDefault()
            setDropActive(true)
          }
        }}
        onDragLeave={(e) => {
          if (e.currentTarget === e.target) setDropActive(false)
        }}
        onDrop={(e) => {
          e.preventDefault()
          setDropActive(false)
          const file = e.dataTransfer.files?.[0]
          if (file) handleFile(file)
        }}
      >
        <header className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-border bg-card px-3">
          <div className="flex shrink-0 items-center gap-2">
            <SegmentBadge segment="seg-01-pixelglyph" />
            <span className="text-sm font-semibold tracking-tight">{t.brand}</span>
          </div>

          <nav
            className="flex shrink-0 items-center gap-0.5 rounded-xl border border-border bg-muted/40 p-1"
            aria-label={t.glyphMode}
          >
            {GLYPH_MODES.map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => setGlyphMode(mode)}
                aria-pressed={settings.glyph.mode === mode}
                className={cn(
                  "rounded-lg px-2 py-1 text-xs font-medium whitespace-nowrap transition-colors",
                  settings.glyph.mode === mode
                    ? "bg-background text-foreground shadow-xs"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {GLYPH_LABELS[mode]}
              </button>
            ))}
          </nav>

          <div className="flex shrink-0 items-center gap-1.5">
            <div
              className="flex items-center gap-0.5 rounded-lg border border-border bg-muted/40 p-0.5"
              aria-label={t.languageLabel}
            >
              {(["en", "id"] as const).map((value) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => setLocale(value)}
                  className={cn(
                    "rounded-md px-1.5 py-1 text-[11px] font-semibold uppercase transition-colors",
                    locale === value
                      ? "bg-background text-foreground shadow-xs"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {value}
                </button>
              ))}
            </div>

            <div
              className="flex items-center gap-1 rounded-lg border border-border bg-muted/40 p-1"
              aria-label={t.accentLabel}
            >
              {ACCENTS.map((item) => (
                <button
                  key={item.value}
                  type="button"
                  onClick={() => setAccent(item.value)}
                  aria-label={t[item.labelKey]}
                  title={t[item.labelKey]}
                  className={cn(
                    "flex size-5 items-center justify-center rounded-md transition-colors",
                    accent === item.value && "bg-background ring-1 ring-primary",
                  )}
                >
                  <span className="size-3 rounded-full" style={{ backgroundColor: item.color }} />
                </button>
              ))}
            </div>

            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}
              aria-label={t.themeLabel}
              title={t.themeLabel}
            >
              <Sun className="hidden size-4 dark:block" />
              <Moon className="block size-4 dark:hidden" />
            </Button>
            <span className="mx-0.5 h-5 w-px bg-border" />
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={!composed}
              onClick={() => setExportOpen(true)}
              className="gap-1.5"
            >
              <Download className="size-4" />
              {t.exportTitle}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => openLive(true)}
              className="gap-1.5"
              title="Webcam or screen capture into live Braille / ASCII"
            >
              <Radio className="size-4" />
              Live Glyph
            </Button>
          </div>
        </header>

        <div className="flex min-h-0 flex-1">
          <aside className="flex w-[340px] shrink-0 flex-col border-r border-border bg-card">
            <Tabs
              value={activeTab}
              onValueChange={(value) => setActiveTab(value ?? "source")}
              className="flex min-h-0 flex-1 flex-col gap-0 px-3 pt-3"
            >
              <TabsList className="grid w-full grid-cols-4 rounded-xl border border-border bg-muted/40 p-1.5">
                <TabsTrigger value="source" className="rounded-lg text-xs">{t.tabSource}</TabsTrigger>
                <TabsTrigger value="filters" className="rounded-lg text-xs">{t.tabFilters}</TabsTrigger>
                <TabsTrigger value="glyph" className="rounded-lg text-xs">{t.tabGlyph}</TabsTrigger>
                <TabsTrigger value="edit" className="rounded-lg text-xs">{t.tabEdit}</TabsTrigger>
              </TabsList>

              <div className="mt-3 min-h-0 flex-1 overflow-y-auto pr-1 pb-6">
                <TabsContent value="source" className="m-0">
                  <SourcePanel
                    settings={settings.source}
                    onChange={(next) => setSettings((prev) => ({ ...prev, source: next }))}
                    hasImage={Boolean(source)}
                    fileName={source?.fileName ?? null}
                    isDragging={dropActive}
                    bgProgress={bgProgress}
                    onFile={handleFile}
                    onDropZoneDrag={setDropActive}
                    onCrop={() => setCropOpen(true)}
                    onRemoveBackground={handleRemoveBackground}
                    t={t}
                  />
                </TabsContent>
                <TabsContent value="filters" className="m-0">
                  <FiltersPanel
                    settings={settings.filters}
                    onChange={(next) => {
                      setSettings((prev) => ({ ...prev, filters: next }))
                      setActiveFilterPreset(null)
                    }}
                    activePreset={activeFilterPreset}
                    onApplyPreset={applyFilterPreset}
                    t={t}
                  />
                </TabsContent>
                <TabsContent value="glyph" className="m-0">
                  <GlyphPanel
                    settings={settings.glyph}
                    onChange={updateGlyph}
                    onReset={() =>
                      setSettings((prev) => ({
                        ...prev,
                        glyph: { ...DEFAULT_GLYPH, mode: prev.glyph.mode, font: prev.glyph.font },
                      }))
                    }
                    t={t}
                  />
                </TabsContent>
                <TabsContent value="edit" className="m-0">
                  <EditPanel
                    tool={tool}
                    onToolChange={handleToolChange}
                    brushSize={brushSize}
                    onBrushSizeChange={setBrushSize}
                    stampChar={stampChar}
                    onStampCharChange={setStampChar}
                    mode={settings.glyph.mode}
                    fillMatchColor={fillMatchColor}
                    onFillMatchColorChange={setFillMatchColor}
                    canUndo={history.past.length > 0}
                    canRedo={history.future.length > 0}
                    hasEdits={hasEdits}
                    onUndo={() => dispatch({ type: "undo" })}
                    onRedo={() => dispatch({ type: "redo" })}
                    onResetEdits={handleResetEdits}
                    onClearCanvas={handleClearCanvas}
                    background={background}
                    foreground={foreground}
                    onBackgroundChange={(value) => {
                      setBackground(value)
                      setActivePreset(null)
                    }}
                    onForegroundChange={(value) => {
                      setForeground(value)
                      setActivePreset(null)
                    }}
                    activePreset={activePreset}
                    onPreset={applyPreset}
                    paintFgEnabled={paintFgEnabled}
                    paintBgEnabled={paintBgEnabled}
                    cellFg={cellFg}
                    cellBg={cellBg}
                    onPaintFgEnabledChange={setPaintFgEnabled}
                    onPaintBgEnabledChange={setPaintBgEnabled}
                    onCellFgChange={setCellFg}
                    onCellBgChange={setCellBg}
                    gridLines={gridLines}
                    rulers={rulers}
                    onGridLinesChange={setGridLines}
                    onRulersChange={setRulers}
                    mirrorX={mirrorX}
                    mirrorY={mirrorY}
                    onMirrorXChange={setMirrorX}
                    onMirrorYChange={setMirrorY}
                    doc={doc}
                    onLayerDocChange={handleLayerDocChange}
                    onMirror={handleMirror}
                    onNudge={handleNudge}
                    onResize={handleResize}
                    onWrapFrame={handleWrapFrame}
                    onNotice={notify}
                    t={t}
                  />
                </TabsContent>
              </div>

              <div className="flex items-center gap-2 border-t border-border py-2.5 text-[11px] text-muted-foreground">
                <ImageIcon className="size-4" />
                <span className="truncate">
                  {source
                    ? formatMessage(t.sourceSize, { w: source.width, h: source.height })
                    : t.noImageLoaded}
                </span>
              </div>
            </Tabs>
          </aside>

          <div className="flex min-w-0 flex-1 flex-col">
            <div className="relative flex min-h-0 min-w-0 flex-1">
            <Workspace
              doc={doc}
              composed={composed}
              mode={settings.glyph.mode}
              background={background}
              foreground={foreground}
              fontFamily={fontFamily}
              originalImage={source?.image ?? null}
              tool={tool}
              brushSize={brushSize}
              stampChar={stampChar}
              brushGlyph={brushGlyph}
              paintColor={paintColor}
              fillMatchColor={fillMatchColor}
              mirrorX={mirrorX}
              mirrorY={mirrorY}
              gridLines={gridLines}
              rulers={rulers}
              selection={selection}
              textCursor={textCursor}
              fitToken={fitToken}
              containerRef={containerRef}
              onBeginStroke={handleBeginStroke}
              onLiveDoc={handleLiveDoc}
              onCommitDoc={commitDoc}
              onSelectionChange={handleSelectionChange}
              onEndStroke={handleEndStroke}
              onPickCell={handlePickCell}
              onTextClick={handleTextClick}
              onTextKey={handleTextKey}
              onTextBackspace={handleTextBackspace}
              onTextDelete={handleTextDelete}
              onTextMove={handleTextMove}
              onTextEscape={() => setTextCursor(null)}
              onCopy={handleCopy}
              onPaste={handlePaste}
              onDeleteSelection={handleDeleteSelection}
              t={t}
            />

            {pendingBase ? (
              <div className="absolute top-3 left-1/2 z-10 flex max-w-[min(680px,calc(100%-2rem))] -translate-x-1/2 flex-wrap items-center justify-center gap-2 rounded-xl border border-primary/40 bg-card/95 px-3 py-2 text-xs text-foreground shadow-md backdrop-blur-xs">
                <span className="text-[11px] leading-snug">{t.regeneratePending}</span>
                <Button type="button" size="xs" onClick={applyPendingBase} className="gap-1">
                  <Check className="size-3.5" />
                  {t.regenerateApply}
                </Button>
                <Button type="button" size="xs" variant="outline" onClick={keepEdits}>
                  {t.regenerateKeep}
                </Button>
              </div>
            ) : null}
            </div>
            <GlyphTimeline
              timeline={timeline}
              onChange={setTimeline}
              currentDoc={doc}
              mode={settings.glyph.mode}
              background={background}
              foreground={foreground}
              fontFamily={fontFamily}
              onOpenFrame={(nextDoc) => {
                commitDoc(nextDoc, null)
                setTextCursor(null)
                setFitToken((token) => token + 1)
              }}
              notify={notify}
            />
          </div>
        </div>

        <Dialog open={exportOpen} onOpenChange={setExportOpen}>
          <DialogContent className="max-h-[88vh] grid-cols-1 overflow-x-hidden overflow-y-auto sm:max-w-2xl">
            <DialogHeader>
              <DialogTitle>{t.exportTitle}</DialogTitle>
              <DialogDescription>{t.exportHint}</DialogDescription>
            </DialogHeader>
            <div className="space-y-4">
              <p className="rounded-lg border border-border bg-muted/40 p-2.5 text-[11px] leading-relaxed text-muted-foreground">
                {t.plainTextLimitation}
              </p>
              <div className="space-y-2">
                <p className="text-xs font-semibold tracking-wide text-foreground uppercase">{t.exportCopyGroup}</p>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={!composed}
                    onClick={handleCopyPlain}
                    title={t.plainTextLimitation}
                    className="justify-start gap-1.5"
                  >
                    {toast === t.copiedText ? <Check className="size-4" /> : <Copy className="size-4" />}
                    {t.copyText}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={!composed}
                    onClick={handleCopyHtml}
                    className="justify-start gap-1.5"
                  >
                    {toast === t.copiedHtml ? <Check className="size-4" /> : <Code2 className="size-4" />}
                    {t.copyHtml}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={!composed}
                    onClick={handleCopyAnsi}
                    className="justify-start gap-1.5"
                  >
                    {toast === t.copiedAnsi ? <Check className="size-4" /> : <Code2 className="size-4" />}
                    {t.copyAnsi}
                  </Button>
                </div>
              </div>

              <div className="space-y-2 rounded-xl border border-border bg-muted/30 p-3">
                <p className="text-xs font-semibold tracking-wide text-foreground uppercase">{t.copyCode}</p>
                <div className="flex flex-wrap items-center gap-2">
                  <Select
                    value={codeLang}
                    onValueChange={(value) => {
                      if (value) setCodeLang(value as CodeLanguage)
                    }}
                  >
                    <SelectTrigger className="w-44">
                      <SelectValue>
                        {(value: string) => {
                          const option = CODE_LANGUAGES.find((item) => item.value === value)
                          return option ? t[option.labelKey] : ""
                        }}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      {CODE_LANGUAGES.map((option) => (
                        <SelectItem key={option.value} value={option.value}>
                          {t[option.labelKey]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={!composed}
                    onClick={handleCopyCode}
                    className="gap-1.5"
                  >
                    {toast === t.copiedCode ? <Check className="size-4" /> : <Copy className="size-4" />}
                    {t.copyCode}
                  </Button>
                </div>
                <p className="text-[11px] text-muted-foreground">{t.codeDialogHint}</p>
                <pre
                  aria-label={t.exportLivePreview}
                  className="max-h-40 w-full min-w-0 overflow-auto rounded-lg border border-border bg-background p-2.5 font-mono text-[11px] leading-relaxed text-foreground whitespace-pre"
                >
                  {codeSnippet}
                </pre>
              </div>

              <div className="space-y-2">
                <p className="text-xs font-semibold tracking-wide text-foreground uppercase">{t.exportFileGroup}</p>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={!composed}
                    onClick={handleExportTxt}
                    title={t.plainTextLimitation}
                    className="justify-start gap-1.5"
                  >
                    <FileText className="size-4" />
                    {t.exportTxt}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={!composed}
                    onClick={handleExportSvg}
                    className="justify-start gap-1.5"
                  >
                    <FileCode2 className="size-4" />
                    {t.exportSvg}
                  </Button>
                  <Button
                    type="button"
                    variant="default"
                    size="sm"
                    disabled={!composed}
                    onClick={() => void handleExportPng()}
                    className="justify-start gap-1.5"
                  >
                    <Download className="size-4" />
                    {t.exportPng}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={!composed}
                    onClick={() => void handleSaveObsidian()}
                    className="justify-start gap-1.5"
                    title="Save glyph sheet and ASCII to the Obsidian vault"
                  >
                    <BookmarkPlus className="size-4" />
                    Save to Obsidian
                  </Button>
                </div>
              </div>
            </div>
            <DialogFooter showCloseButton={false}>
              <Button type="button" variant="outline" size="sm" onClick={() => setExportOpen(false)}>
                {t.exportClose}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        <CropDialog open={cropOpen} onOpenChange={setCropOpen} image={source?.image ?? null} onApply={handleCrop} t={t} />

        {toast ? (
          <div className="pointer-events-none fixed bottom-5 left-1/2 z-50 -translate-x-1/2 rounded-xl border border-border bg-card px-4 py-2 text-xs text-foreground shadow-xs">
            {toast}
          </div>
        ) : null}
        {dropActive ? (
          <div className="pointer-events-none fixed inset-0 z-40 flex items-center justify-center bg-background/70 backdrop-blur-xs">
            <div className="rounded-xl border-2 border-dashed border-primary bg-card px-8 py-6 text-sm font-medium text-foreground">
              {t.dropAnywhere}
            </div>
          </div>
        ) : null}
      </div>
    </TooltipProvider>
  )
}
