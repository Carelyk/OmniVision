"use client"

import * as React from "react"
import { BookOpen, Database, Search } from "lucide-react"
import { Button } from "@/modules/shared-core/components/ui/button"
import { Input } from "@/modules/shared-core/components/ui/input"
import { computePost } from "@/modules/shared-core/lib/compute-bridge"
import { showToast } from "@/modules/shared-core/state/studio-store"
import type { PdfToolProps } from "@/modules/seg-07-pdf-suite/components/pdf-suite-panel"
import { renderPdfPage } from "@/modules/seg-07-pdf-suite/lib/pdf-engine"

interface Citation {
  index: number
  source: string
  kind: string
  title: string
  page: number | null
  path: string | null
  snippet: string
  score: number
}

interface RagStats {
  chunks: number
  documents: number
  kinds: Record<string, number>
}

function bytesToB64(bytes: Uint8Array): string {
  let binary = ""
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  }
  return btoa(binary)
}

export function VaultQa({ file }: { file: PdfToolProps["file"] }) {
  const [question, setQuestion] = React.useState("")
  const [answer, setAnswer] = React.useState<string | null>(null)
  const [citations, setCitations] = React.useState<Citation[]>([])
  const [stats, setStats] = React.useState<RagStats | null>(null)
  const [busy, setBusy] = React.useState<string | null>(null)
  const [active, setActive] = React.useState<Citation | null>(null)
  const [pageImage, setPageImage] = React.useState<string | null>(null)

  const refreshStats = React.useCallback(async () => {
    try {
      const res = await fetch("http://127.0.0.1:23005/api/rag/stats", { signal: AbortSignal.timeout(6000) })
      if (res.ok) setStats((await res.json()) as RagStats)
    } catch {
      // engine offline, keep state
    }
  }, [])

  React.useEffect(() => {
    const id = window.setTimeout(() => void refreshStats(), 0)
    return () => window.clearTimeout(id)
  }, [refreshStats])

  const indexVault = async () => {
    setBusy("Indexing vault")
    try {
      const res = await computePost<RagStats & { notes_indexed: number; chunks_added: number }>("/api/rag/index/vault", {})
      if (!res.ok) {
        showToast(res.error)
        return
      }
      setStats(res.data)
      showToast(`Indexed ${res.data.notes_indexed} notes (${res.data.chunks_added} chunks).`)
    } finally {
      setBusy(null)
    }
  }

  const indexPdf = async () => {
    if (!file) return
    setBusy("Indexing PDF")
    try {
      const res = await computePost<RagStats & { chunks_added: number }>("/api/rag/index/pdf", {
        filename: file.name,
        pdf_b64: bytesToB64(file.bytes),
      })
      if (!res.ok) {
        showToast(res.error)
        return
      }
      setStats(res.data)
      showToast(`Indexed ${file.name} (${res.data.chunks_added} chunks).`)
    } finally {
      setBusy(null)
    }
  }

  const ask = async () => {
    if (!question.trim()) return
    setBusy("Searching")
    setPageImage(null)
    try {
      const res = await computePost<{ answer: string; citations: Citation[] }>("/api/rag/ask", { question: question.trim(), limit: 8 })
      if (!res.ok) {
        showToast(res.error)
        return
      }
      setAnswer(res.data.answer)
      setCitations(res.data.citations ?? [])
      setActive(null)
    } finally {
      setBusy(null)
    }
  }

  const openCitation = async (citation: Citation) => {
    setActive(citation)
    setPageImage(null)
    if (citation.kind === "pdf" && citation.page && file) {
      try {
        const out = await renderPdfPage(file.bytes, citation.page, 0.9)
        setPageImage(out.dataUrl)
      } catch {
        setPageImage(null)
      }
    }
  }

  return (
    <div className="rounded-lg border border-border bg-muted/20 p-2">
      <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold">
        <Search className="size-3.5" />
        Ask Your Vault &amp; PDFs
        {stats ? (
          <span className="ml-auto font-mono text-[10px] font-normal text-muted-foreground">
            {stats.documents} docs / {stats.chunks} chunks
          </span>
        ) : null}
      </div>
      <div className="flex gap-1.5">
        <Input
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") void ask()
          }}
          placeholder="Ask about your notes and PDFs"
          className="h-8 text-xs"
        />
        <Button type="button" size="sm" className="h-7 shrink-0 text-[11px]" disabled={!question.trim() || !!busy} onClick={() => void ask()}>
          {busy === "Searching" ? "..." : "Ask"}
        </Button>
      </div>
      <div className="mt-1.5 flex flex-wrap gap-1.5">
        <Button type="button" size="sm" variant="outline" className="h-7 gap-1 text-[11px]" disabled={!!busy} onClick={() => void indexVault()}>
          <Database className="size-3.5" />
          {busy === "Indexing vault" ? "Indexing..." : "Index Obsidian Vault"}
        </Button>
        <Button type="button" size="sm" variant="outline" className="h-7 gap-1 text-[11px]" disabled={!file || !!busy} onClick={() => void indexPdf()}>
          <BookOpen className="size-3.5" />
          {busy === "Indexing PDF" ? "Indexing..." : "Index current PDF"}
        </Button>
      </div>

      {answer ? (
        <pre className="mt-2 max-h-36 overflow-auto whitespace-pre-wrap rounded-md border border-border bg-background p-1.5 text-[10px]">{answer}</pre>
      ) : null}

      {citations.length ? (
        <div className="mt-2 space-y-1">
          <div className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Citations</div>
          {citations.map((c) => (
            <button
              key={`${c.source}-${c.index}`}
              type="button"
              onClick={() => void openCitation(c)}
              className="block w-full rounded-md border border-border bg-background px-1.5 py-1 text-left text-[10px] transition-colors hover:border-primary"
            >
              <span className="font-semibold">[{c.index}] {c.kind === "pdf" ? "PDF" : c.kind === "note" ? "Note" : c.kind === "image" ? "Image" : "Text"} · {c.title}</span>
              {c.page ? <span className="ml-1 font-mono text-muted-foreground">p.{c.page}</span> : null}
              <span className="ml-1 font-mono text-muted-foreground">score {c.score.toFixed(3)}</span>
              {c.path ? <span className="block truncate font-mono text-muted-foreground">{c.path}</span> : null}
            </button>
          ))}
        </div>
      ) : null}

      {active ? (
        <div className="mt-2 rounded-md border border-border bg-background p-1.5 text-[10px]">
          <div className="font-semibold">{active.title}{active.page ? ` · page ${active.page}` : ""}</div>
          <p className="mt-1 whitespace-pre-wrap text-muted-foreground">{active.snippet}</p>
          {pageImage ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={pageImage} alt={`Citation page ${active.page}`} className="mt-1.5 w-full rounded border border-border" />
          ) : null}
        </div>
      ) : null}
    </div>
  )
}
