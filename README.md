# Document Chat

Ask questions about PDF and DOCX files, then use the citation to open the page and read the quote for yourself. You can group related documents into projects and ask questions about one project at a time.

## Run locally

You'll need a Gemini API key. A free-tier key is enough to try the app within your quota. Get one at <https://aistudio.google.com/apikey>.

From the repository root, copy `.env.example` to `.env` and fill in `GEMINI_API_KEY`. Use `cp .env.example .env` on macOS or Linux, or `Copy-Item .env.example .env` in PowerShell.

### Docker

Start Docker Desktop and run this from the repository root.

```sh
docker compose up --build
```

Open <http://localhost:8000>. The image already includes LibreOffice and fonts for DOCX files. Leave `SOFFICE_PATH=soffice` in `.env` when using Docker.

### Python

Use Python 3.11 or later. Create a virtual environment from the repository root.

```sh
python -m venv .venv
```

Activate it with `source .venv/bin/activate` on macOS or Linux, or `.\.venv\Scripts\Activate.ps1` in PowerShell.

```sh
python -m pip install -r requirements.txt
python -m uvicorn app.main:app
```

Open <http://localhost:8000>. Install LibreOffice if you want to upload DOCX files. If `soffice` is outside your PATH, set `SOFFICE_PATH` to the full executable path in `.env`. On Windows it may look like this.

```dotenv
SOFFICE_PATH="C:/Program Files/LibreOffice/program/soffice.exe"
```

You can also set `CHAT_MODEL` or `EMBEDDING_MODEL` in `.env`. The defaults are `gemini-3.5-flash-lite` and `gemini-embedding-001`. If you change the embedding model, choose one that supports retrieval task types and returns one 768-dimensional vector per passage, then reindex the documents.

The SQLite database and PDFs are stored in `data/` by default. An older database needs a migration if its schema differs.

## How it works

LibreOffice converts DOCX files to PDF so there are pages to cite. PyMuPDF reads and normalizes the text page by page. The app keeps the PDF so the citation opens the same page it read. It splits each page into passages of up to 1,000 characters, with a sentence of overlap when it fits.

For search, SQLite FTS5 ranks keyword matches with BM25. NumPy ranks the same project's passages by cosine similarity using 768-dimensional Gemini embeddings. The app takes up to eight unique passages by alternating between the two lists, starting with the semantic results. Gemini rewrites follow-up questions so they make sense on their own before searching.

Gemini gets the question and the numbered passages and returns JSON with an answer and proposed citations. The app looks for each quote on the cited page. It tries an exact match after normalization and then a fuzzy match with a minimum score of 90. The app drops unmatched citations and shows the matching text from the stored page, with the document name, page number, and a link. If none pass, the app says it couldn't find an answer.

## Evaluation

With the Python environment active and the API key set, run this from the repository root.

```sh
python -m eval.run
```

`eval/run.py` uses a temporary database and loads two synthetic PDFs. The 22 English and Serbian questions in `eval/questions.json` include 19 with an expected source page and three the app should decline to answer. The script reports page hits in the top 1, 3, and 8 passages, plus checks for answers, citation pages, and refusals.

| Retrieval method | Expected page in the top 8 passages |
| --- | ---: |
| SQLite FTS5 (BM25) | 12/19 |
| Gemini embeddings | 19/19 |
| Hybrid interleaving | 19/19 |

Embeddings found the expected page for seven more questions than BM25. Hybrid search tied the embedding results and kept keyword matches in the mix. It's a small test. I'd run it again on real documents and check the answers and quotes by hand. The script currently checks answers against text fragments and counts replies without citations as refusals.

## Decisions and limitations

- **Pages and scans.** DOCX page numbers refer to the converted PDF. Page breaks can differ in Word depending on fonts and rendering settings. Pages without text are flagged as possibly scanned. Image-only pages need OCR, and tables are read as text.
- **Search ranking.** I tried reciprocal rank fusion (RRF) and switched to interleaving after evaluating retrieval. It's easy to follow and lets strong keyword matches appear early without another parameter to tune.
- **Storage.** SQLite and NumPy keep local setup simple. Semantic search loads and scores every vector in the selected project. I'd look at PostgreSQL with pgvector if retrieval latency at the 95th percentile or peak memory exceeds the budget at the expected project size. I'd compare recall before switching to an approximate index. <https://github.com/pgvector/pgvector>
- **Model choice.** I picked Flash-Lite because the larger Gemini 3 models were slower on the free tier during development. Access to Gemini 2.5 Flash is restricted, and Google lists Flash-Lite as its replacement. <https://aistudio.google.com/docs/deprecations#gemini-2.5-flash-models>
- **Upload time.** The app generates embeddings during upload and sends up to 100 passages per request. With a quota of 100 embeddings per minute, a large file can take several minutes. Check the actual limits on your AI Studio project. <https://aistudio.google.com/docs/rate-limits>
- **Client data.** Gemini receives extracted text and filenames during indexing, questions and relevant passages when answering, and recent messages for follow-ups. Google's unpaid terms allow it to use inputs and outputs for product improvement, subject to regional terms. I'd stick to demo files on the free tier and confirm the client's data requirements before using a billing-enabled project. Under the paid terms, Google excludes prompts and responses from product improvement and may keep them temporarily for abuse prevention. <https://aistudio.google.com/docs/terms>
- **Citation checks.** The check confirms that the quote appears on the page. A sentence can remain in the answer after its citation is dropped if another citation passes.
- **Docker and licensing.** The development image was about 1.26 GB with LibreOffice and fonts included. PyMuPDF is available under the AGPL or a commercial license. Check the license before distributing or deploying for a client. <https://pymupdf.readthedocs.io/en/latest/about.html#license-and-copyright>

## Next steps

- Add OCR and read tables as rows and columns.
- Show an image of the cited page with the quote highlighted.
- Process uploads in the background and show progress.
- Check that each citation supports its claim and drop unsupported claims.
- Run a larger evaluation with real documents.
