from pathlib import Path
from typing import Literal

from fastapi import FastAPI, HTTPException, UploadFile
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from app import db, documents, qa, search
from app.config import FILES_DIR
from app.llm import LLMError
from app.parsing import ParsingError

db.init()
app = FastAPI(title="Document Chat")


class Message(BaseModel):
    role: Literal["user", "assistant"]
    content: str


class Question(BaseModel):
    question: str
    history: list[Message] = []


# Handle parsing errors per file so the rest of the batch can still be processed.
@app.post("/api/documents")
def upload_documents(files: list[UploadFile]) -> list[dict]:
    results = []
    for file in files:
        try:
            results.append(documents.ingest(file.filename, file.file.read()))
        except (ParsingError, LLMError) as error:
            results.append({"name": file.filename, "error": str(error)})
    return results


@app.get("/api/documents")
def list_documents() -> list[dict]:
    return documents.list_all()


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


@app.get("/api/search")
def search_chunks(q: str, limit: int = 8) -> list[dict]:
    try:
        return search.hybrid_search(q, limit)
    except LLMError as error:
        raise HTTPException(502, str(error))


@app.post("/api/chat")
def chat(request: Question) -> dict:
    try:
        return qa.chat(request.question, [message.model_dump() for message in request.history])
    except LLMError as error:
        raise HTTPException(502, str(error))


# Mount the frontend last so API routes are matched before the static root.
app.mount("/", StaticFiles(directory=Path(__file__).parent / "static", html=True), name="static")
