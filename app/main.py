from fastapi import FastAPI, HTTPException, UploadFile

from app import db, documents, search
from app.parsing import ParsingError

db.init()
app = FastAPI(title="Document Chat")


# Handle parsing errors per file so the rest of the batch can still be processed.
@app.post("/api/documents")
def upload_documents(files: list[UploadFile]) -> list[dict]:
    results = []
    for file in files:
        try:
            results.append(documents.ingest(file.filename, file.file.read()))
        except ParsingError as error:
            results.append({"name": file.filename, "error": str(error)})
    return results


@app.get("/api/documents")
def list_documents() -> list[dict]:
    return documents.list_all()


@app.delete("/api/documents/{doc_id}", status_code=204)
def delete_document(doc_id: int) -> None:
    if not documents.delete(doc_id):
        raise HTTPException(404, "Document not found")


@app.get("/api/search")
def search_chunks(q: str, limit: int = 10) -> list[dict]:
    return search.keyword_search(q, limit)
