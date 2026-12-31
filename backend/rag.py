"""Local retrieval store for PDFs, OCR outputs, images and Obsidian notes.

SQLite FTS5 supplies BM25 lexical ranking. A small hashed bag-of-words vector
provides a cosine rerank so results stay useful when the query wording differs.
Everything stays on disk at ``backend/.omnivision_rag.db``.
"""
from __future__ import annotations

import hashlib
import math
import re
import sqlite3
import time
from pathlib import Path

DB_PATH = Path(__file__).resolve().parent / ".omnivision_rag.db"
VECTOR_DIM = 192
TOKEN_RE = re.compile(r"[A-Za-z0-9_]+")
STOPWORDS = {
    "the", "a", "an", "and", "or", "of", "to", "in", "on", "for", "is", "are",
    "was", "were", "be", "by", "with", "as", "at", "from", "that", "this", "it",
    "yang", "dan", "di", "ke", "dari", "untuk", "dengan", "pada", "adalah",
}


def _connect() -> sqlite3.Connection:
    conn = sqlite3.connect(DB_PATH)
    conn.execute("PRAGMA journal_mode=WAL")
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS chunks (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            source TEXT NOT NULL,
            kind TEXT NOT NULL,
            title TEXT NOT NULL,
            page INTEGER,
            path TEXT,
            content TEXT NOT NULL,
            vec BLOB NOT NULL,
            created_at REAL NOT NULL
        )
        """
    )
    conn.execute(
        """
        CREATE VIRTUAL TABLE IF NOT EXISTS chunks_fts USING fts5(
            content, title, source, tokenize='porter unicode61'
        )
        """
    )
    columns = {row[1] for row in conn.execute("PRAGMA table_info(chunks_fts)").fetchall()}
    if "source" not in columns:
        conn.execute("DROP TABLE chunks_fts")
        conn.execute(
            """
            CREATE VIRTUAL TABLE chunks_fts USING fts5(
                content, title, source, tokenize='porter unicode61'
            )
            """
        )
        conn.execute(
            "INSERT INTO chunks_fts (rowid, content, title, source) SELECT id, content, title, source FROM chunks"
        )
        conn.commit()
    return conn


def _tokens(text: str) -> list[str]:
    return [t.lower() for t in TOKEN_RE.findall(text or "") if t.lower() not in STOPWORDS and len(t) > 1]


def embed(text: str) -> list[float]:
    vec = [0.0] * VECTOR_DIM
    counts: dict[str, int] = {}
    for token in _tokens(text):
        counts[token] = counts.get(token, 0) + 1
    for token, count in counts.items():
        digest = hashlib.blake2b(token.encode("utf-8"), digest_size=8).digest()
        index = int.from_bytes(digest[:4], "little") % VECTOR_DIM
        sign = 1.0 if digest[4] & 1 else -1.0
        vec[index] += sign * (1.0 + math.log(count))
    norm = math.sqrt(sum(v * v for v in vec)) or 1.0
    return [v / norm for v in vec]


def _pack(vec: list[float]) -> bytes:
    import struct

    return struct.pack(f"<{VECTOR_DIM}f", *vec)


def _unpack(raw: bytes) -> list[float]:
    import struct

    return list(struct.unpack(f"<{VECTOR_DIM}f", raw))


def cosine(a: list[float], b: list[float]) -> float:
    return sum(x * y for x, y in zip(a, b))


def chunk_text(text: str, size: int = 900, overlap: int = 120) -> list[str]:
    clean = re.sub(r"[ \t]+", " ", (text or "").strip())
    if not clean:
        return []
    paragraphs = [p.strip() for p in re.split(r"\n{2,}", clean) if p.strip()]
    chunks: list[str] = []
    current = ""
    for para in paragraphs:
        if len(current) + len(para) + 1 <= size:
            current = f"{current}\n{para}".strip()
            continue
        if current:
            chunks.append(current)
        if len(para) <= size:
            current = para
            continue
        start = 0
        while start < len(para):
            chunks.append(para[start : start + size])
            start += size - overlap
        current = ""
    if current:
        chunks.append(current)
    return chunks


def add_document(
    *,
    source: str,
    kind: str,
    title: str,
    text: str,
    path: str | None = None,
    pages: list[tuple[int, str]] | None = None,
) -> int:
    conn = _connect()
    try:
        conn.execute("DELETE FROM chunks WHERE source = ?", (source,))
        conn.execute("DELETE FROM chunks_fts WHERE source = ?", (source,))
        rows: list[tuple[int | None, str]] = []
        if pages:
            for page, page_text in pages:
                for chunk in chunk_text(page_text):
                    rows.append((page, chunk))
        else:
            for chunk in chunk_text(text):
                rows.append((None, chunk))
        if not rows:
            rows.append((None, title))
        now = time.time()
        added = 0
        for page, chunk in rows:
            vec = embed(f"{title}\n{chunk}")
            cursor = conn.execute(
                "INSERT INTO chunks (source, kind, title, page, path, content, vec, created_at) VALUES (?,?,?,?,?,?,?,?)",
                (source, kind, title, page, path, chunk, _pack(vec), now),
            )
            rowid = cursor.lastrowid
            conn.execute(
                "INSERT INTO chunks_fts (rowid, source, title, content) VALUES (?,?,?,?)",
                (rowid, source, title, chunk),
            )
            added += 1
        conn.commit()
        return added
    finally:
        conn.close()


def index_pdf_bytes(source: str, filename: str, data: bytes) -> int:
    import fitz

    doc = fitz.open(stream=data, filetype="pdf")
    pages: list[tuple[int, str]] = []
    for number, page in enumerate(doc, start=1):
        text = page.get_text("text").strip()
        if text:
            pages.append((number, text))
    doc.close()
    return add_document(source=source, kind="pdf", title=filename, text="", path=filename, pages=pages)


def index_note_file(path: Path, root: Path) -> int:
    text = path.read_text(encoding="utf-8", errors="replace")
    title = path.stem
    source = f"note:{path.as_posix()}"
    return add_document(source=source, kind="note", title=title, text=text, path=str(path.relative_to(root)))


def index_vault(vault_dir: str, limit: int = 4000) -> dict:
    root = Path(vault_dir).expanduser()
    if not root.is_dir():
        raise FileNotFoundError(f"Vault directory not found: {root}")
    indexed = 0
    chunks = 0
    for path in sorted(root.rglob("*.md")):
        lowered = {part.lower() for part in path.parts}
        if ".obsidian" in lowered or ".trash" in lowered or "node_modules" in lowered:
            continue
        if indexed >= limit:
            break
        try:
            chunks += index_note_file(path, root)
            indexed += 1
        except Exception:
            continue
    return {"notes_indexed": indexed, "chunks_added": chunks, "vault": str(root)}


def stats() -> dict:
    conn = _connect()
    try:
        total = conn.execute("SELECT COUNT(*) FROM chunks").fetchone()[0]
        docs = conn.execute("SELECT COUNT(DISTINCT source) FROM chunks").fetchone()[0]
        kinds = conn.execute("SELECT kind, COUNT(*) FROM chunks GROUP BY kind").fetchall()
        return {
            "chunks": total,
            "documents": docs,
            "kinds": {kind: count for kind, count in kinds},
            "db_path": str(DB_PATH),
        }
    finally:
        conn.close()


def _snippet(text: str, terms: list[str], width: int = 180) -> str:
    lower = text.lower()
    position = -1
    for term in terms:
        idx = lower.find(term)
        if idx >= 0 and (position < 0 or idx < position):
            position = idx
    if position < 0:
        return text[:width].strip()
    start = max(0, position - width // 3)
    end = min(len(text), start + width)
    prefix = "..." if start > 0 else ""
    suffix = "..." if end < len(text) else ""
    return (prefix + text[start:end].strip() + suffix).replace("\n", " ")


def search(query: str, limit: int = 8, kinds: list[str] | None = None) -> list[dict]:
    terms = _tokens(query)
    if not terms:
        return []
    conn = _connect()
    try:
        fts_query = " OR ".join(f'"{t}"' for t in terms[:12])
        rows: list[tuple] = []
        try:
            rows = conn.execute(
                """
                SELECT c.id, c.source, c.kind, c.title, c.page, c.path, c.content, c.vec,
                       bm25(chunks_fts) AS rank
                FROM chunks_fts
                JOIN chunks c ON c.id = chunks_fts.rowid
                WHERE chunks_fts MATCH ?
                ORDER BY rank
                LIMIT ?
                """,
                (fts_query, limit * 4),
            ).fetchall()
        except sqlite3.OperationalError:
            rows = []
        if not rows:
            like = f"%{terms[0]}%"
            rows = conn.execute(
                """
                SELECT id, source, kind, title, page, path, content, vec, 0 AS rank
                FROM chunks WHERE content LIKE ? OR title LIKE ? LIMIT ?
                """,
                (like, like, limit * 4),
            ).fetchall()
        query_vec = embed(query)
        scored: list[dict] = []
        for row in rows:
            cid, source, kind, title, page, path, content, vec_blob, rank = row
            if kinds and kind not in kinds:
                continue
            sem = cosine(query_vec, _unpack(vec_blob))
            lexical = 1.0 / (1.0 + abs(float(rank or 0)))
            score = 0.65 * lexical + 0.35 * max(0.0, sem)
            scored.append(
                {
                    "id": cid,
                    "source": source,
                    "kind": kind,
                    "title": title,
                    "page": page,
                    "path": path,
                    "snippet": _snippet(content, terms),
                    "score": round(score, 4),
                    "lexical": round(lexical, 4),
                    "semantic": round(sem, 4),
                }
            )
        scored.sort(key=lambda item: item["score"], reverse=True)
        return scored[:limit]
    finally:
        conn.close()


def clear(source: str | None = None) -> int:
    conn = _connect()
    try:
        if source:
            count = conn.execute("SELECT COUNT(*) FROM chunks WHERE source = ?", (source,)).fetchone()[0]
            conn.execute("DELETE FROM chunks WHERE source = ?", (source,))
            conn.execute("DELETE FROM chunks_fts WHERE source = ?", (source,))
        else:
            count = conn.execute("SELECT COUNT(*) FROM chunks").fetchone()[0]
            conn.execute("DELETE FROM chunks")
            conn.execute("DELETE FROM chunks_fts")
        conn.commit()
        return count
    finally:
        conn.close()
