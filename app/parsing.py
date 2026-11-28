import re
import subprocess
import tempfile
import unicodedata
from pathlib import Path

import pymupdf

from app.config import DATA_DIR, SOFFICE_PATH

TEXT_FLAGS = pymupdf.TEXT_DEHYPHENATE | pymupdf.TEXT_MEDIABOX_CLIP


class ParsingError(Exception):
    pass


def docx_to_pdf(data: bytes) -> bytes:
    # Use a dedicated LibreOffice profile to isolate conversion from desktop sessions.
    profile = (DATA_DIR / "libreoffice-profile").as_uri()
    with tempfile.TemporaryDirectory() as tmp:
        source = Path(tmp) / "source.docx"
        source.write_bytes(data)
        command = [
            SOFFICE_PATH,
            f"-env:UserInstallation={profile}",
            "--headless",
            "--convert-to",
            "pdf",
            "--outdir",
            tmp,
            str(source),
        ]
        try:
            subprocess.run(command, check=True, capture_output=True, timeout=180)
        except FileNotFoundError:
            raise ParsingError("LibreOffice is required for DOCX files but was not found") from None
        except (subprocess.CalledProcessError, subprocess.TimeoutExpired):
            raise ParsingError("DOCX to PDF conversion failed") from None
        pdf_path = source.with_suffix(".pdf")
        # The conversion command can succeed without producing the expected PDF.
        if not pdf_path.exists():
            raise ParsingError("DOCX to PDF conversion failed")
        return pdf_path.read_bytes()


def extract_pages(pdf: bytes) -> list[str]:
    try:
        # Open PDF bytes from memory after either an upload or a DOCX conversion.
        doc = pymupdf.open(stream=pdf, filetype="pdf")
    except pymupdf.FileDataError:
        raise ParsingError("The file is damaged or not a valid PDF") from None
    with doc:
        if doc.needs_pass:
            raise ParsingError("Password protected PDFs are not supported")
        return [page_text(page) for page in doc]


def page_text(page: pymupdf.Page) -> str:
    # Preserve text block boundaries in the page text used for citations.
    blocks = page.get_text("blocks", flags=TEXT_FLAGS)
    paragraphs = (clean(block[4]) for block in blocks if block[6] == 0)
    return "\n".join(p for p in paragraphs if p)


def clean(text: str) -> str:
    # Remove soft hyphens and normalize Unicode and whitespace for consistent text matching.
    text = text.replace("\u00ad\n", "").replace("\u00ad", "")
    text = unicodedata.normalize("NFKC", text)
    return re.sub(r"\s+", " ", text).strip()
