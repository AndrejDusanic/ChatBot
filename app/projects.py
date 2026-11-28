from app import db, documents

COLUMNS = """
    projects.id, projects.name, projects.starred, projects.created_at,
    (SELECT COUNT(*) FROM documents WHERE documents.project_id = projects.id) AS document_count
"""


def create(name: str) -> dict:
    with db.connect() as conn:
        project_id = conn.execute("INSERT INTO projects (name) VALUES (?)", (name,)).lastrowid
    return get(project_id)


def get(project_id: int) -> dict | None:
    with db.connect() as conn:
        row = conn.execute(f"SELECT {COLUMNS} FROM projects WHERE id = ?", (project_id,)).fetchone()
    return dict(row) if row else None


def list_all() -> list[dict]:
    with db.connect() as conn:
        return [dict(row) for row in conn.execute(f"SELECT {COLUMNS} FROM projects ORDER BY id")]


def set_starred(project_id: int, starred: bool) -> dict | None:
    with db.connect() as conn:
        conn.execute("UPDATE projects SET starred = ? WHERE id = ?", (starred, project_id))
    return get(project_id)


def delete(project_id: int) -> bool:
    # Reuse document cleanup to remove stored PDFs and search index entries.
    for document in documents.list_for_project(project_id):
        documents.delete(document["id"])
    with db.connect() as conn:
        return bool(conn.execute("DELETE FROM projects WHERE id = ?", (project_id,)).rowcount)
