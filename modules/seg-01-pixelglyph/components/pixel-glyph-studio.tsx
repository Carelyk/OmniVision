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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/modules/shared-core/components/ui/tabs"
import { TooltipProvider } from "@/modules/shared-core/components/ui/tooltip"
import { CropDialog, type CropRect } from "./crop-dialog"
import { EditPanel } from "./edit-panel"
import { FiltersPanel } from "./filters-panel"
import { GlyphPanel } from "./glyph-panel"
import { SourcePanel } from "./source-panel"
import { useAccent, useI18n } from "./studio-context"
import { Workspace, type GridData } from "./workspace"
import { formatMessage, type Messages } from "@/modules/seg-01-pixelglyph/lib/i18n"
import { exportSvgBlob, buildHtmlSnippet } from "@/modules/seg-01-pixelglyph/lib/export"
import { blankSnapshot, useGridHistory } from "@/modules/seg-01-pixelglyph/lib/grid-history"
import {
  DEFAULT_GLYPH,
  DEFAULT_SETTINGS,
  FILTER_PRESETS,
  PALETTE_PRESETS,
} from "@/modules/seg-01-pixelglyph/lib/presets"
import { exportPngBlob } from "@/modules/seg-01-pixelglyph/lib/render"
import { fontFamilyForCanvas } from "@/modules/seg-01-pixelglyph/lib/export"
import type {
  Accent,
  EditTool,
  FilterPresetId,
  GlyphMode,
  GlyphSettings,
  ProcessorSettings,
  WorkerResponse,
} from "@/modules/seg-01-pixelglyph/lib/types"
import { cn } from "@/modules/shared-core/lib/utils"
import { SegmentBadge } from "@/modules/shared-core/components/segment-icon"
import { openObsidianUri, saveNoteToVault } from "@/modules/shared-core/lib/obsidian-bridge"
import { openLive, registerHistoryBridge, syncHistoryDepth } from "@/modules/shared-core/state/studio-store"

interface SourceData {
  width: number
  height: number
  rgba: Uint8ClampedArray
  image: HTMLImageElement
  fileName: string
  blob: Blob
}

const ACCENTS: Array<{ value: Accent; color: string; labelKey: "accentViolet" | "accentAmber" | "accentRose" }> = [
  { value: "violet", color: "#8B5CF6", labelKey: "accentViolet" },
  { value: "amber", color: "#F59E0B", labelKey: "accentAmber" },
  { value: "rose", color: "#F43F5E", labelKey: "accentRose" },
];

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function buildPrepareKey(token: number, settings: ProcessorSettings): string {
  return JSON.stringify([
    token,
    settings.source,
    settings.filters,
    settings.glyph.mode,
    settings.glyph.charWidth,
    settings.glyph.aspectFineTune,
  ]);
}

function isTypingTarget(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement ||
    (target instanceof HTMLElement && target.isContentEditable)
  );
}

export function PixelGlyphStudio() {
  const { resolvedTheme, setTheme } = useTheme();
  const { t, locale, setLocale } = useI18n();
  const { accent, setAccent } = useAccent();
  const [activeTab, setActiveTab] = React.useState("source");
  const [source, setSource] = React.useState<SourceData | null>(null);
  const [sourceToken, setSourceToken] = React.useState(0);
  const [settings, setSettings] = React.useState<ProcessorSettings>(DEFAULT_SETTINGS);
  const [rawResult, setRawResult] = React.useState<GridData | null>(null);
  const [activeFilterPreset, setActiveFilterPreset] = React.useState<FilterPresetId | null>("default");
  const [tool, setTool] = React.useState<EditTool>("pan");
  const [brushSize, setBrushSize] = React.useState(3);
  const [background, setBackground] = React.useState(PALETTE_PRESETS[0].background);
  const [foreground, setForeground] = React.useState(PALETTE_PRESETS[0].foreground);
  const [activePreset, setActivePreset] = React.useState<string | null>(PALETTE_PRESETS[0].name);
  const [fitToken, setFitToken] = React.useState(0);
  const [dropActive, setDropActive] = React.useState(false);
  const [bgProgress, setBgProgress] = React.useState<string | null>(null);
  const [cropOpen, setCropOpen] = React.useState(false);
  const [toast, setToast] = React.useState<string | null>(null);

  const { state: history, dispatch } = useGridHistory();

  const historyRef = React.useRef(history);
  React.useEffect(() => {
    historyRef.current = history;
  }, [history]);

  React.useEffect(() => {
    registerHistoryBridge({
      getStacks: () => {
        const current = historyRef.current;
        return { past: current.past, present: current.present, future: current.future };
      },
      restore: (stacks) =>
        dispatch({
          type: "restoreStacks",
          past: (stacks.past as typeof history.past) ?? [],
          present: (stacks.present as typeof history.present) ?? null,
          future: (stacks.future as typeof history.future) ?? [],
        }),
    });
    return () => registerHistoryBridge(null);
  }, [dispatch, history]);

  React.useEffect(() => {
    syncHistoryDepth(history.past.length, history.future.length);
  }, [history.past.length, history.future.length]);

  const workerRef = React.useRef<Worker | null>(null);
  const requestIdRef = React.useRef(0);
  const latestIdRef = React.useRef(0);
  const desiredRef = React.useRef<{ prepareKey: string; settings: ProcessorSettings } | null>(null);
  const inFlightPrepareRef = React.useRef<string | null>(null);
  const preparedKeyRef = React.useRef<string | null>(null);
  const sourceRef = React.useRef<SourceData | null>(null);
  const containerRef = React.useRef<HTMLDivElement | null>(null);
  const sourceUrlRef = React.useRef<string | null>(null);
  const baseSnapshotRef = React.useRef<{ lines: string[]; cols: number; rows: number; glyphs: number } | null>(null);
  const gridTextRef = React.useRef("");
  const tRef = React.useRef<Messages>(t);
  React.useEffect(() => {
    tRef.current = t;
  }, [t]);

  const notify = React.useCallback((message: string) => {
    setToast(message);
    window.setTimeout(() => setToast((current) => (current === message ? null : current)), 2600);
  }, []);

  // Global zoom lock: Ctrl+wheel and pinch gestures outside the canvas.
  React.useEffect(() => {
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey) e.preventDefault();
    };
    const onGesture = (e: Event) => e.preventDefault();
    const onTouchMove = (e: TouchEvent) => {
      if (e.touches.length > 1 && !containerRef.current?.contains(e.target as Node)) {
        e.preventDefault();
      }
    };
    window.addEventListener("wheel", onWheel, { passive: false });
    document.addEventListener("gesturestart", onGesture);
    window.addEventListener("touchmove", onTouchMove, { passive: false });
    return () => {
      window.removeEventListener("wheel", onWheel);
      document.removeEventListener("gesturestart", onGesture);
      window.removeEventListener("touchmove", onTouchMove);
    };
  }, []);

  /** One prepare in flight, one process in flight; stale intermediate frames are dropped. */
  const pump = React.useCallback(() => {
    const worker = workerRef.current;
    const desired = desiredRef.current;
    const currentSource = sourceRef.current;
    if (!worker || !desired || !currentSource || inFlightPrepareRef.current !== null) return;
    if (preparedKeyRef.current !== desired.prepareKey) {
      const copy = currentSource.rgba.slice();
      const id = ++requestIdRef.current;
      inFlightPrepareRef.current = desired.prepareKey;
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
      );
      return;
    }
    const id = ++requestIdRef.current;
    latestIdRef.current = id;
    worker.postMessage({
      type: "process",
      id,
      cacheKey: desired.prepareKey,
      settings: desired.settings,
    });
  }, []);

  React.useEffect(() => {
    const worker = new Worker(new URL("../../../workers/glyph.worker.ts", import.meta.url));
    worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
      const data = event.data;
      if (data.type === "prepared") {
        if (inFlightPrepareRef.current === data.cacheKey) inFlightPrepareRef.current = null;
        preparedKeyRef.current = data.cacheKey;
        pump();
        return;
      }
      if (data.type === "cache-miss") {
        preparedKeyRef.current = null;
        pump();
        return;
      }
      if (data.type === "error") {
        if (inFlightPrepareRef.current !== null) inFlightPrepareRef.current = null;
        notify(formatMessage(tRef.current.processingFailed, { error: data.error }));
        pump();
        return;
      }
      if (data.id !== latestIdRef.current) return;
      const snapshot = {
        lines: data.text.split("\n"),
        cols: data.cols,
        rows: data.rows,
        glyphs: data.glyphs,
      };
      baseSnapshotRef.current = snapshot;
      setRawResult(snapshot);
    };
    workerRef.current = worker;
    return () => {
      worker.terminate();
      workerRef.current = null;
    };
  }, [notify, pump]);

  React.useEffect(() => {
    if (!source) return;
    sourceRef.current = source;
    const prepareKey = buildPrepareKey(sourceToken, settings);
    desiredRef.current = { prepareKey, settings };
    pump();
  }, [source, sourceToken, settings, pump]);

  React.useEffect(() => {
    if (!rawResult) return;
    dispatch({
      type: "setBase",
      snapshot: { lines: rawResult.lines.slice(), cols: rawResult.cols, rows: rawResult.rows, glyphs: rawResult.glyphs },
    });
  }, [rawResult, dispatch]);

  const loadSourceFromBlob = React.useCallback(
    (blob: Blob, fileName: string) => {
      const url = URL.createObjectURL(blob);
      const img = new Image();
      img.onload = () => {
        if (sourceUrlRef.current) URL.revokeObjectURL(sourceUrlRef.current);
        sourceUrlRef.current = url;
        const canvas = document.createElement("canvas");
        canvas.width = img.naturalWidth;
        canvas.height = img.naturalHeight;
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        if (!ctx) return;
        ctx.drawImage(img, 0, 0);
        const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const next: SourceData = {
          width: canvas.width,
          height: canvas.height,
          rgba: data.data,
          image: img,
          fileName,
          blob,
        };
        sourceRef.current = next;
        preparedKeyRef.current = null;
        inFlightPrepareRef.current = null;
        baseSnapshotRef.current = null;
        setSource(next);
        setSourceToken((token) => token + 1);
        setRawResult(null);
        setBgProgress(null);
        setFitToken((token) => token + 1);
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        notify(tRef.current.decodeFailed);
      };
      img.src = url;
    },
    [notify],
  );

  const handleFile = React.useCallback(
    (file: File) => {
      if (!file.type.startsWith("image/")) {
        notify(tRef.current.invalidFile);
        return;
      }
      loadSourceFromBlob(file, file.name);
    },
    [loadSourceFromBlob, notify],
  );

  const handleCrop = React.useCallback(
    (rect: CropRect) => {
      if (!source) return;
      const sx = Math.round(rect.x * source.image.naturalWidth);
      const sy = Math.round(rect.y * source.image.naturalHeight);
      const sw = Math.max(1, Math.round(rect.w * source.image.naturalWidth));
      const sh = Math.max(1, Math.round(rect.h * source.image.naturalHeight));
      const canvas = document.createElement("canvas");
      canvas.width = sw;
      canvas.height = sh;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.drawImage(source.image, sx, sy, sw, sh, 0, 0, sw, sh);
      canvas.toBlob((blob) => {
        if (blob) loadSourceFromBlob(blob, `${source.fileName} (cropped)`);
      }, "image/png");
    },
    [loadSourceFromBlob, source],
  );

  const handleRemoveBackground = React.useCallback(async () => {
    if (!source) return;
    setBgProgress(tRef.current.loadingModel);
    try {
      const { removeBackground } = await import("@imgly/background-removal");
      const blob = await removeBackground(source.blob, {
        progress: (key: string, current: number, total: number) => {
          const percent = Math.round((current / Math.max(1, total)) * 100);
          const label = key.startsWith("fetch:") ? tRef.current.downloadingModel : tRef.current.removingBackground;
          setBgProgress(`${label} ${percent}%`);
        },
        output: { format: "image/png" },
      });
      setBgProgress(tRef.current.decodingResult);
      loadSourceFromBlob(blob, `${source.fileName} (no background)`);
    } catch (error) {
      setBgProgress(null);
      notify(formatMessage(tRef.current.backgroundRemovalFailed, {
        error: error instanceof Error ? error.message : String(error),
      }));
    }
  }, [loadSourceFromBlob, notify, source]);

  const grid = React.useMemo<GridData | null>(() => {
    if (!history.present) return null;
    return {
      lines: history.present.lines,
      cols: history.present.cols,
      rows: history.present.rows,
      glyphs: history.present.glyphs,
    };
  }, [history.present]);

  const gridText = React.useMemo(() => (grid ? grid.lines.join("\n") : ""), [grid]);
  React.useEffect(() => {
    gridTextRef.current = gridText;
  }, [gridText]);

  const fontFamily = fontFamilyForCanvas(settings.glyph.font);
  const hasEdits = React.useMemo(() => {
    if (!history.present || !rawResult) return false;
    return history.present.lines.some((line, index) => line !== rawResult.lines[index]);
  }, [history.present, rawResult]);

  // Immutable undo/redo shortcuts with input-focus guard.
  React.useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || isTypingTarget(e.target)) return;
      const key = e.key.toLowerCase();
      if (key === "z" && !e.shiftKey) {
        e.preventDefault();
        dispatch({ type: "undo" });
      } else if ((key === "z" && e.shiftKey) || key === "y") {
        e.preventDefault();
        dispatch({ type: "redo" });
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [dispatch]);

  const handleStrokeStart = React.useCallback(() => {
    dispatch({ type: "beginStroke" });
  }, [dispatch]);

  const handlePaint = React.useCallback(
    (cells: number[], value: string) => {
      dispatch({ type: "paint", cells, value });
    },
    [dispatch],
  );

  const handleStrokeEnd = React.useCallback(() => {
    dispatch({ type: "endStroke" });
  }, [dispatch]);

  const handleResetEdits = React.useCallback(() => {
    if (!baseSnapshotRef.current) return;
    dispatch({
      type: "resetEdits",
      base: {
        lines: baseSnapshotRef.current.lines.slice(),
        cols: baseSnapshotRef.current.cols,
        rows: baseSnapshotRef.current.rows,
        glyphs: baseSnapshotRef.current.glyphs,
      },
    });
  }, [dispatch]);

  const handleClearCanvas = React.useCallback(() => {
    const current = history.present ?? baseSnapshotRef.current;
    if (!current) return;
    dispatch({
      type: "clearCanvas",
      blank: blankSnapshot(current.cols, current.rows, settings.glyph.mode),
    });
    notify(t.clearCanvas);
  }, [dispatch, history.present, notify, settings.glyph.mode, t.clearCanvas]);

  const copyText = async (text: string, successMessage: string) => {
    try {
      await navigator.clipboard.writeText(text);
      notify(successMessage);
    } catch {
      notify(t.clipboardDenied);
    }
  };

  const handleCopy = () => {
    if (!grid) return;
    void copyText(gridTextRef.current, t.copiedText);
  };

  const handleCopyHtml = () => {
    if (!grid) return;
    const snippet = buildHtmlSnippet(grid.lines, background, foreground, settings.glyph.mode, settings.glyph.font);
    void copyText(snippet, t.copiedHtml);
  };

  const handleExportTxt = () => {
    if (!grid) return;
    downloadBlob(new Blob([gridTextRef.current], { type: "text/plain;charset=utf-8" }), "pixelglyph.txt");
  };

  const handleExportPng = async () => {
    if (!grid) return;
    try {
      const blob = await exportPngBlob(grid.lines, background, foreground, settings.glyph.mode, fontFamily, 3);
      downloadBlob(blob, "pixelglyph.png");
    } catch {
      notify(t.pngFailed);
    }
  };

  const handleExportSvg = () => {
    if (!grid) return;
    try {
      const blob = exportSvgBlob(grid.lines, background, foreground, settings.glyph.mode, settings.glyph.font);
      downloadBlob(blob, "pixelglyph.svg");
    } catch {
      notify(t.svgFailed);
    }
  };

  const handleSaveObsidian = async () => {
    if (!grid) return;
    try {
      const png = await exportPngBlob(grid.lines, background, foreground, settings.glyph.mode, fontFamily, 3);
      const ascii = gridTextRef.current.trim();
      const fence = "```";
      const markdown = [
        `Mode: ${settings.glyph.mode} (${grid.cols}x${grid.rows}, ${grid.glyphs} glyphs)`,
        `Palette: ${foreground} on ${background}`,
        "",
        `${fence}text`,
        ascii.slice(0, 6000),
        `${fence}`,
        "",
        "Rendered glyph sheet attached below.",
      ].join("\n");
      const note = await saveNoteToVault({
        title: `PixelGlyph ${new Date().toISOString().slice(0, 10)}`,
        markdown,
        attachments: [{ filename: "pixelglyph.png", blob: png }],
        tags: ["omnivision", "pixelglyph"],
      });
      if (!note.ok) {
        notify(note.error);
        return;
      }
      notify(`Saved to vault: ${note.result.note_path}`);
      openObsidianUri(note.result.uri);
    } catch {
      notify(t.pngFailed);
    }
  };

  const setGlyphMode = (mode: GlyphMode) => {
    setSettings((prev) => ({ ...prev, glyph: { ...prev.glyph, mode } }));
    setActiveFilterPreset(null);
  };

  const updateGlyph = (next: GlyphSettings) => {
    setSettings((prev) => ({ ...prev, glyph: next }));
    setActiveFilterPreset(null);
  };

  const applyFilterPreset = (id: FilterPresetId) => {
    const preset = FILTER_PRESETS.find((item) => item.id === id);
    if (!preset) return;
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
    }));
    setActiveFilterPreset(id);
  };

  const applyPreset = (bg: string, fg: string, name: string) => {
    setBackground(bg);
    setForeground(fg);
    setActivePreset(name);
  };

  const quickModes: Array<{ mode: GlyphMode; label: string }> = [
    { mode: "braille", label: t.modeBraille },
    { mode: "letters", label: t.modeLetters },
    { mode: "numbers", label: t.modeNumbers },
    { mode: "symbols", label: t.modeSymbols },
  ];

  return (
    <TooltipProvider delay={200}>
      <div
        className="flex h-full w-full flex-col overflow-hidden bg-background text-foreground"
        onDragOver={(e) => {
          if (e.dataTransfer.types.includes("Files")) {
            e.preventDefault();
            setDropActive(true);
          }
        }}
        onDragLeave={(e) => {
          if (e.currentTarget === e.target) setDropActive(false);
        }}
        onDrop={(e) => {
          e.preventDefault();
          setDropActive(false);
          const file = e.dataTransfer.files?.[0];
          if (file) handleFile(file);
        }}
      >
        <header className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-border bg-card px-3">
          <div className="flex shrink-0 items-center gap-2">
            <SegmentBadge segment="seg-01-pixelglyph" />
            <span className="text-sm font-semibold tracking-tight">{t.brand}</span>
          </div>

          <nav className="flex shrink-0 items-center gap-1 rounded-xl border border-border bg-muted/40 p-1.5" aria-label={t.glyphMode}>
            {quickModes.map(({ mode, label }) => (
              <button
                key={mode}
                type="button"
                onClick={() => setGlyphMode(mode)}
                className={cn(
                  "rounded-lg px-2.5 py-1 text-xs font-medium transition-colors",
                  settings.glyph.mode === mode
                    ? "bg-background text-foreground shadow-xs"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {label}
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

            <div className="flex items-center gap-1 rounded-lg border border-border bg-muted/40 p-1" aria-label={t.accentLabel}>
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
              <Sun className="size-4 hidden dark:block" />
              <Moon className="size-4 block dark:hidden" />
            </Button>
            <span className="mx-0.5 h-5 w-px bg-border" />
            <Button type="button" variant="outline" size="sm" disabled={!grid} onClick={handleCopy} className="gap-1.5">
              {toast === t.copiedText ? <Check className="size-4" /> : <Copy className="size-4" />}
              {t.copyText}
            </Button>
            <Button type="button" variant="outline" size="sm" disabled={!grid} onClick={handleCopyHtml} className="gap-1.5">
              {toast === t.copiedHtml ? <Check className="size-4" /> : <Code2 className="size-4" />}
              {t.copyHtml}
            </Button>
            <Button type="button" variant="outline" size="sm" disabled={!grid} onClick={handleExportTxt} className="gap-1.5">
              <FileText className="size-4" />
              {t.exportTxt}
            </Button>
            <Button type="button" variant="outline" size="sm" disabled={!grid} onClick={handleExportSvg} className="gap-1.5">
              <FileCode2 className="size-4" />
              {t.exportSvg}
            </Button>
            <Button type="button" variant="default" size="sm" disabled={!grid} onClick={handleExportPng} className="gap-1.5">
              <Download className="size-4" />
              {t.exportPng}
            </Button>
            <Button type="button" variant="outline" size="sm" disabled={!grid} onClick={() => void handleSaveObsidian()} className="gap-1.5" title="Save glyph sheet and ASCII to the Obsidian vault">
              <BookmarkPlus className="size-4" />
              Save to Obsidian
            </Button>
            <Button type="button" variant="outline" size="sm" onClick={() => openLive(true)} className="gap-1.5" title="Webcam or screen capture into live Braille / ASCII">
              <Radio className="size-4" />
              Live Glyph
            </Button>
          </div>
        </header>

        <div className="flex min-h-0 flex-1">
          <aside className="flex w-[340px] shrink-0 flex-col border-r border-border bg-card">
            <Tabs value={activeTab} onValueChange={(value) => setActiveTab(value ?? "source")} className="flex min-h-0 flex-1 flex-col gap-0 px-3 pt-3">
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
                      setSettings((prev) => ({ ...prev, filters: next }));
                      setActiveFilterPreset(null);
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
                    onReset={() => setSettings((prev) => ({ ...prev, glyph: { ...DEFAULT_GLYPH, mode: prev.glyph.mode, font: prev.glyph.font } }))}
                    t={t}
                  />
                </TabsContent>
                <TabsContent value="edit" className="m-0">
                  <EditPanel
                    tool={tool}
                    onToolChange={setTool}
                    brushSize={brushSize}
                    onBrushSizeChange={setBrushSize}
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
                      setBackground(value);
                      setActivePreset(null);
                    }}
                    onForegroundChange={(value) => {
                      setForeground(value);
                      setActivePreset(null);
                    }}
                    activePreset={activePreset}
                    onPreset={applyPreset}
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

          <Workspace
            grid={grid}
            mode={settings.glyph.mode}
            background={background}
            foreground={foreground}
            fontFamily={fontFamily}
            originalImage={source?.image ?? null}
            tool={tool}
            brushSize={brushSize}
            fitToken={fitToken}
            onStrokeStart={handleStrokeStart}
            onStrokeEnd={handleStrokeEnd}
            onPaint={handlePaint}
            containerRef={containerRef}
            t={t}
          />
        </div>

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
  );
}
