import json
import os
import shutil
import tempfile
from pathlib import Path

EVAL_DIR = Path(__file__).parent
# Set the temporary data directory before the app reads its configuration.
DATA_DIR = tempfile.mkdtemp(prefix="document-chat-eval-")
os.environ["DATA_DIR"] = DATA_DIR

from app import db, documents, projects, qa, search  # noqa: E402

LIMIT = 8
CUTOFFS = (1, 3, 8)


def main() -> None:
    db.init()
    project_id = projects.create("Evaluation")["id"]
    for path in sorted((EVAL_DIR / "documents").glob("*.pdf")):
        documents.ingest(project_id, path.name, path.read_bytes())

    cases = json.loads((EVAL_DIR / "questions.json").read_text(encoding="utf-8"))
    answerable = [case for case in cases if case["document"]]
    ranks = {"keyword": [], "semantic": [], "hybrid": []}
    correct_answers = correct_pages = refusals = 0

    print("hybrid  answer  page    question")
    for case in cases:
        result = qa.answer(project_id, case["question"])
        if not case["document"]:
            refused = not result["citations"]
            refusals += refused
            print(f"{'':8}{mark(refused):8}{'':8}{case['question']}  (should refuse)")
            continue

        target = (case["document"], case["page"])
        results = {
            "keyword": search.keyword_search(project_id, case["question"], LIMIT),
            "semantic": search.semantic_search(project_id, case["question"], LIMIT),
            "hybrid": search.hybrid_search(project_id, case["question"], LIMIT),
        }
        for method, hits in results.items():
            pages = [(hit["document"], hit["page"]) for hit in hits]
            # Record the zero-based rank of the first matching page. LIMIT marks a miss.
            ranks[method].append(pages.index(target) if target in pages else LIMIT)

        answer = result["answer"].lower()
        # Accept any listed answer variant using case-insensitive substring matching.
        correct = any(expected.lower() in answer for expected in case["expected"])
        on_page = any((citation["document"], citation["page"]) == target for citation in result["citations"])
        correct_answers += correct
        correct_pages += on_page
        print(f"{mark(ranks['hybrid'][-1] < LIMIT):8}{mark(correct):8}{mark(on_page):8}{case['question']}")
        if not correct:
            print(f"{'':24}answer: {result['answer']}")

    total = len(answerable)
    print(f"\nRetrieval: correct page among the top k passages ({total} answerable questions)")
    print(f"  {'':10}" + "".join(f"top {k:<6}" for k in CUTOFFS))
    for method, positions in ranks.items():
        print(f"  {method:10}" + "".join(f"{sum(rank < k for rank in positions):>2}/{total:<7}" for k in CUTOFFS))
    print(f"Correct answer:                {correct_answers}/{total}")
    print(f"Citation on the expected page: {correct_pages}/{total}")
    print(f"Correct refusal:               {refusals}/{len(cases) - total}")


def mark(ok: bool) -> str:
    return "ok" if ok else "MISS"


if __name__ == "__main__":
    try:
        main()
    finally:
        shutil.rmtree(DATA_DIR, ignore_errors=True)
