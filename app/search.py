import re

from app import db


def keyword_search(query: str, limit: int = 10) -> list[dict]:
    terms = re.findall(r"\w+", query)
    if not terms:
        return []
    match = " OR ".join(f'"{term}"' for term in terms)
    with db.connect() as conn:
        rows = conn.execute(
            """
            SELECT chunks.id, chunks.document_id, documents.name AS document, chunks.page, chunks.text
            FROM chunks_fts
            JOIN chunks ON chunks.id = chunks_fts.rowid
            JOIN documents ON documents.id = chunks.document_id
            WHERE chunks_fts MATCH ?
            ORDER BY bm25(chunks_fts)
            LIMIT ?
            """,
            (match, limit),
        ).fetchall()
    return [dict(row) for row in rows]
