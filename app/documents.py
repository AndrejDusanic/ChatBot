import hashlib
from pathlib import Path

from app import chunking, db, llm, parsing
from app.config import FILES_DIR

SUPPORTED_TYPES = {".pdf", ".docx"}
COLUMNS = "id, name, page_count, empty_pages, created_at"


def ingest(project_id: int, filename: str, data: bytes) -> dict:
    name = Path(filename).name
    suffix = Path(name).suffix.lower()
    if suffix not in SUPPORTED_TYPES:
        raise parsing.ParsingError("Only PDF and DOCX files are supported")

    sha256 = hashlib.sha256(data).hexdigest()
    with db.connect() as conn:
        existing = conn.execute(
            f"SELECT {COLUMNS} FROM documents WHERE project_id = ? AND sha256 = ?", (project_id, sha256)
        ).fetchone()
    if existing:
        return dict(existing)

    pdf = parsing.docx_to_pdf(data) if suffix == ".docx" else data
    pages = parsing.extract_pages(pdf)
    chunks = [
        (number, chunk)
        for number, text in enumerate(pages, start=1)
        for chunk in chunking.split_page(text)
    ]
    # Generate embeddings before the write transaction so it stays open only for local work.
    vectors = llm.embed_documents([text for _, text in chunks], title=name)

    with db.connect() as conn:
        doc_id = conn.execute(
            "INSERT INTO documents (project_id, name, sha256, page_count, empty_pages) VALUES (?, ?, ?, ?, ?)",
            (project_id, name, sha256, len(pages), sum(1 for text in pages if not text)),
        ).lastrowid
        conn.executemany(
            "INSERT INTO pages (document_id, number, text) VALUES (?, ?, ?)",
            [(doc_id, number, text) for number, text in enumerate(pages, start=1)],
        )
        conn.executemany(
            "INSERT INTO chunks (document_id, page, text, embedding) VALUES (?, ?, ?, ?)",
            [(doc_id, page, text, vector.tobytes()) for (page, text), vector in zip(chunks, vectors)],
        )
        conn.execute(
            "INSERT INTO chunks_fts (rowid, text) SELECT id, text FROM chunks WHERE document_id = ?",
            (doc_id,),
        )
        # Keep the exact PDF used for extraction so citation page numbers can be verified.
        (FILES_DIR / f"{doc_id}.pdf").write_bytes(pdf)

    return get(doc_id)


def get(doc_id: int) -> dict | None:
    with db.connect() as conn:
        row = conn.execute(f"SELECT {COLUMNS} FROM documents WHERE id = ?", (doc_id,)).fetchone()
    return dict(row) if row else None


def list_for_project(project_id: int) -> list[dict]:
    with db.connect() as conn:
        rows = conn.execute(f"SELECT {COLUMNS} FROM documents WHERE project_id = ? ORDER BY id", (project_id,))
        return [dict(row) for row in rows]


def delete(doc_id: int) -> bool:
    with db.connect() as conn:
        conn.execute(
            "DELETE FROM chunks_fts WHERE rowid IN (SELECT id FROM chunks WHERE document_id = ?)",
            (doc_id,),
        )
        deleted = conn.execute("DELETE FROM documents WHERE id = ?", (doc_id,)).rowcount
    (FILES_DIR / f"{doc_id}.pdf").unlink(missing_ok=True)
    return bool(deleted)
