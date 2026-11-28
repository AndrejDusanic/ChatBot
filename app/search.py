import re
from itertools import chain, zip_longest

import numpy as np

from app import db, llm

HIT_COLUMNS = "chunks.id, chunks.document_id, documents.name AS document, chunks.page, chunks.text"


def hybrid_search(query: str, limit: int = 8) -> list[dict]:
    # Alternate semantic and keyword hits and keep the first occurrence of each chunk.
    hits = {}
    ranked = chain.from_iterable(zip_longest(semantic_search(query, limit), keyword_search(query, limit)))
    for hit in ranked:
        if hit and len(hits) < limit:
            hits.setdefault(hit["id"], hit)
    return list(hits.values())


def keyword_search(query: str, limit: int) -> list[dict]:
    terms = re.findall(r"\w+", query)
    if not terms:
        return []
    # Quote each term for FTS5 and allow a match on any term.
    match = " OR ".join(f'"{term}"' for term in terms)
    with db.connect() as conn:
        rows = conn.execute(
            f"""
            SELECT {HIT_COLUMNS}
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


def semantic_search(query: str, limit: int) -> list[dict]:
    # Load stored vectors for an in-memory cosine similarity search.
    with db.connect() as conn:
        rows = conn.execute(
            f"SELECT {HIT_COLUMNS}, chunks.embedding FROM chunks JOIN documents ON documents.id = chunks.document_id"
        ).fetchall()
    if not rows:
        return []
    matrix = np.stack([np.frombuffer(row["embedding"], dtype=np.float32) for row in rows])
    similarities = matrix @ llm.embed_query(query)
    best = np.argsort(-similarities)[:limit]
    return [{key: rows[i][key] for key in rows[i].keys() if key != "embedding"} for i in best]
