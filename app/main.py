from pathlib import Path
from typing import Literal

from fastapi import FastAPI, HTTPException, UploadFile
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from app import db, documents, projects, qa, search
from app.config import FILES_DIR
from app.llm import LLMError
from app.parsing import ParsingError

db.init()
app = FastAPI(title="Document Chat")


class NewProject(BaseModel):
    name: str = Field(min_length=1, max_length=100)


class ProjectUpdate(BaseModel):
    starred: bool


class Message(BaseModel):
    role: Literal["user", "assistant"]
    content: str


class Question(BaseModel):
    question: str
    history: list[Message] = []


def require_project(project_id: int) -> None:
    if not projects.get(project_id):
        raise HTTPException(404, "Project not found")


@app.get("/api/projects")
def list_projects() -> list[dict]:
    return projects.list_all()


@app.post("/api/projects")
def create_project(project: NewProject) -> dict:
    return projects.create(project.name.strip())


@app.patch("/api/projects/{project_id}")
def update_project(project_id: int, update: ProjectUpdate) -> dict:
    project = projects.set_starred(project_id, update.starred)
    if not project:
        raise HTTPException(404, "Project not found")
    return project


@app.delete("/api/projects/{project_id}", status_code=204)
def delete_project(project_id: int) -> None:
    if not projects.delete(project_id):
        raise HTTPException(404, "Project not found")


@app.get("/api/projects/{project_id}/documents")
def list_documents(project_id: int) -> list[dict]:
    require_project(project_id)
    return documents.list_for_project(project_id)


# Handle parsing errors per file so the rest of the batch can still be processed.
@app.post("/api/projects/{project_id}/documents")
def upload_documents(project_id: int, files: list[UploadFile]) -> list[dict]:
    require_project(project_id)
    results = []
    for file in files:
        try:
            results.append(documents.ingest(project_id, file.filename, file.file.read()))
        except (ParsingError, LLMError) as error:
            results.append({"name": file.filename, "error": str(error)})
    return results


@app.delete("/api/documents/{doc_id}", status_code=204)
def delete_document(doc_id: int) -> None:
    if not documents.delete(doc_id):
        raise HTTPException(404, "Document not found")


@app.get("/api/documents/{doc_id}/file")
def document_file(doc_id: int) -> FileResponse:
    document = documents.get(doc_id)
    if not document:
        raise HTTPException(404, "Document not found")
    return FileResponse(
        FILES_DIR / f"{doc_id}.pdf",
        media_type="application/pdf",
        filename=f"{Path(document['name']).stem}.pdf",
        # Serve the PDF inline so citation links can open it at a specific page.
        content_disposition_type="inline",
    )


@app.get("/api/projects/{project_id}/search")
def search_chunks(project_id: int, q: str, limit: int = 8) -> list[dict]:
    require_project(project_id)
    try:
        return search.hybrid_search(project_id, q, limit)
    except LLMError as error:
        raise HTTPException(502, str(error))


@app.post("/api/projects/{project_id}/chat")
def chat(project_id: int, request: Question) -> dict:
    require_project(project_id)
    try:
        return qa.chat(project_id, request.question, [message.model_dump() for message in request.history])
    except LLMError as error:
        raise HTTPException(502, str(error))


# Mount the frontend last so API routes are matched before the static root.
app.mount("/", StaticFiles(directory=Path(__file__).parent / "static", html=True), name="static")
