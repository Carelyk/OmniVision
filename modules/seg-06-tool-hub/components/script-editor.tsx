"use client"

import * as React from "react"
import { Code2, Play, Save, SquareCode } from "lucide-react"
import { Button } from "@/modules/shared-core/components/ui/button"
import { Input } from "@/modules/shared-core/components/ui/input"
import { COMPUTE_BASE } from "@/modules/shared-core/lib/compute-bridge"
import { blobToImageData, downloadBlob, imageDataToBlob } from "@/modules/shared-core/lib/image-io"
import { DEFAULT_KERNEL_CODE, runJsKernelStrict } from "@/modules/shared-core/lib/kernel-worker-bridge"
import { addAsset, getAsset, saveRecipe, showToast, useStudio } from "@/modules/shared-core/state/studio-store"
import { cn } from "@/modules/shared-core/lib/utils"

type Language = "js" | "python"

const DEFAULT_PYTHON_SCRIPT = `# image: PIL RGB image, cv2: OpenCV, np: numpy, pil: PIL.Image
arr = np.array(image)
gray = cv2.cvtColor(arr, cv2.COLOR_RGB2GRAY)
edges = cv2.Canny(gray, 80, 180)
image = pil.fromarray(edges).convert("RGB")
result = image`

interface RunResult {
  width: number
  height: number
  durationMs: number
  note: string
  previewUrl: string
}

function bytesPreview(blob: Blob): string {
  return URL.createObjectURL(blob)
}

export function ScriptEditor() {
  const activeId = useStudio((s) => s.activeAssetId)
  const [language, setLanguage] = React.useState<Language>("js")
  const [jsCode, setJsCode] = React.useState(DEFAULT_KERNEL_CODE)
  const [pyCode, setPyCode] = React.useState(DEFAULT_PYTHON_SCRIPT)
  const [paramsText, setParamsText] = React.useState('{\n  "amount": 1.1\n}')
  const [recipeName, setRecipeName] = React.useState("")
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const [result, setResult] = React.useState<RunResult | null>(null)

  React.useEffect(() => {
    return () => {
      if (result?.previewUrl) URL.revokeObjectURL(result.previewUrl)
    }
  }, [result])

  const code = language === "js" ? jsCode : pyCode
  const setCode = (value: string) => (language === "js" ? setJsCode(value) : setPyCode(value))

  const parseParams = (): Record<string, unknown> | null => {
    try {
      const parsed = JSON.parse(paramsText || "{}") as Record<string, unknown>
      return parsed && typeof parsed === "object" ? parsed : {}
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Params must be valid JSON")
      return null
    }
  }

  const runScript = async () => {
    const asset = getAsset(activeId)
    if (!asset) {
      showToast("Select a tray asset to run the script on.")
      return
    }
    if (!code.trim()) {
      setError("Write a kernel or script first.")
      return
    }
    const params = parseParams()
    if (!params) return
    setBusy(true)
    setError(null)
    const started = performance.now()
    try {
      if (language === "js") {
        const img = await blobToImageData(asset.blob)
        const out = await runJsKernelStrict(
          { width: img.width, height: img.height, data: new Uint8ClampedArray(img.data) },
          code,
          params,
        )
        const blob = await imageDataToBlob(out.image)
        setResult((prev) => {
          if (prev?.previewUrl) URL.revokeObjectURL(prev.previewUrl)
          return {
            width: out.image.width,
            height: out.image.height,
            durationMs: out.durationMs,
            note: "Executed in a browser Web Worker",
            previewUrl: bytesPreview(blob),
          }
        })
        showToast(`Kernel finished in ${out.durationMs.toFixed(1)} ms.`)
      } else {
        const res = await fetch(`${COMPUTE_BASE}/api/scripts/run`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ code, image_b64: await blobToBase64(asset.blob) }),
        })
        const data = (await res.json()) as { detail?: string; width?: number; height?: number; note?: string; image_b64?: string }
        if (!res.ok || !data.image_b64) {
          setError(data.detail ?? `Script failed with HTTP ${res.status}`)
          return
        }
        const binary = atob(data.image_b64)
        const bytes = new Uint8Array(binary.length)
        for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
        const blob = new Blob([bytes], { type: "image/png" })
        setResult((prev) => {
          if (prev?.previewUrl) URL.revokeObjectURL(prev.previewUrl)
          return {
            width: data.width ?? 0,
            height: data.height ?? 0,
            durationMs: performance.now() - started,
            note: "Executed on the Python FastAPI engine",
            previewUrl: bytesPreview(blob),
          }
        })
        showToast(`Python script finished in ${(performance.now() - started).toFixed(1)} ms.`)
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setBusy(false)
    }
  }

  const pinResult = async () => {
    if (!result) return
    const response = await fetch(result.previewUrl)
    const blob = await response.blob()
    addAsset({
      name: `${language}-kernel-${Date.now()}.png`,
      kind: "image",
      mime: "image/png",
      blob,
      width: result.width,
      height: result.height,
      source: "seg-06-tool-hub",
    })
    showToast("Script result pinned to the tray.")
  }

  const saveAsRecipe = () => {
    const name = recipeName.trim()
    if (!name) {
      showToast("Name the recipe first.")
      return
    }
    if (!code.trim()) {
      showToast("Write a kernel or script first.")
      return
    }
    const params = parseParams()
    if (!params) return
    const op = language === "js" ? "js-kernel" : "python-script"
    saveRecipe({
      name,
      steps: [{ segment: "seg-06-tool-hub", op, params: { code, params, language } }],
    })
    setRecipeName("")
    showToast(`Saved "${name}" as a reusable ${op} node.`)
  }

  return (
    <div className="rounded-xl border border-border bg-card p-3">
      <div className="mb-2 flex flex-wrap items-center gap-2 text-xs font-semibold">
        <Code2 className="size-4" />
        Recipe Builder Script Node
        <div className="ml-auto flex items-center gap-1 rounded-lg border border-border bg-muted/40 p-0.5">
          {(["js", "python"] as Language[]).map((lang) => (
            <button
              key={lang}
              type="button"
              onClick={() => setLanguage(lang)}
              className={cn(
                "rounded-md px-2 py-0.5 text-[11px] font-medium",
                language === lang ? "bg-background text-foreground shadow-xs" : "text-muted-foreground",
              )}
            >
              {lang === "js" ? "JavaScript kernel (Worker)" : "Python script (FastAPI)"}
            </button>
          ))}
        </div>
      </div>
      <p className="mb-2 text-[10px] text-muted-foreground">
        {language === "js"
          ? "JS runs in a dedicated Web Worker. ctx exposes width, height, src, data, params, index(x,y), at(x,y), clamp(v,lo,hi). Return { note } or { data }."
          : "Python runs on the local FastAPI engine with image (PIL RGB), cv2, np and pil. Set image or result to a PIL image."}
      </p>
      <textarea
        value={code}
        onChange={(e) => setCode(e.target.value)}
        spellCheck={false}
        rows={10}
        className="w-full resize-y rounded-lg border border-border bg-background p-2 font-mono text-[11px] leading-5 outline-none focus:border-primary"
      />
      <div className="mt-2 grid gap-2 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <label className="block space-y-1">
          <span className="text-[10px] uppercase tracking-wide text-muted-foreground">Params JSON</span>
          <textarea
            value={paramsText}
            onChange={(e) => setParamsText(e.target.value)}
            spellCheck={false}
            rows={3}
            className="w-full resize-y rounded-lg border border-border bg-background p-2 font-mono text-[11px] outline-none focus:border-primary"
          />
        </label>
        <div className="space-y-1">
          <span className="text-[10px] uppercase tracking-wide text-muted-foreground">Save as recipe node</span>
          <div className="flex gap-1.5">
            <Input value={recipeName} onChange={(e) => setRecipeName(e.target.value)} placeholder="Kernel recipe name" className="h-8 text-xs" />
            <Button type="button" size="sm" variant="outline" className="h-8 shrink-0 gap-1 text-[11px]" onClick={saveAsRecipe}>
              <Save className="size-3.5" />
              Save node
            </Button>
          </div>
          {language === "python" ? (
            <p className="text-[10px] text-muted-foreground">
              Python nodes also run headless via <code className="font-mono">POST /api/run-recipe</code>.
            </p>
          ) : (
            <p className="text-[10px] text-muted-foreground">JS nodes replay in this Script Editor on any tray image.</p>
          )}
        </div>
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        <Button type="button" size="sm" className="h-7 gap-1.5 text-[11px]" disabled={busy || !activeId} onClick={() => void runScript()}>
          <Play className="size-3.5" />
          {busy ? "Running..." : "Run on active asset"}
        </Button>
        <Button type="button" size="sm" variant="outline" className="h-7 gap-1.5 text-[11px]" disabled={!result} onClick={() => void pinResult()}>
          <SquareCode className="size-3.5" />
          Pin result to tray
        </Button>
        {result ? (
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-7 gap-1.5 text-[11px]"
            onClick={async () => downloadBlob(await (await fetch(result.previewUrl)).blob(), `kernel-${Date.now()}.png`)}
          >
            Download PNG
          </Button>
        ) : null}
        {result ? (
          <span className="ml-auto font-mono text-[10px] text-muted-foreground">
            {result.width}x{result.height} | {result.durationMs.toFixed(1)} ms | {result.note}
          </span>
        ) : null}
      </div>

      {error ? (
        <div className="mt-2 rounded-md border border-destructive/40 bg-destructive/10 px-2 py-1.5 font-mono text-[10px] text-destructive">{error}</div>
      ) : null}

      {result ? (
        <div className="mt-2 overflow-hidden rounded-lg border border-border bg-background p-2">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={result.previewUrl} alt="Script kernel result" className="mx-auto max-h-64 rounded" />
        </div>
      ) : null}
    </div>
  )
}

async function blobToBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer())
  let binary = ""
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  }
  return btoa(binary)
}
