import re

from rapidfuzz import fuzz

# Allow near matches and normalize punctuation without shifting page offsets.
MIN_SCORE = 90
CHARACTER_MAP = str.maketrans({"\n": " ", "“": '"', "”": '"', "„": '"', "‘": "'", "’": "'", "–": "-", "—": "-"})


def locate(quote: str, page_text: str) -> str | None:
    page = normalize(page_text)
    needle = re.sub(r"\s+", " ", normalize(quote)).strip(" .…\"'")
    if not needle:
        return None
    start = page.find(needle)
    if start >= 0:
        end = start + len(needle)
    else:
        match = fuzz.partial_ratio_alignment(needle, page)
        if match.score < MIN_SCORE:
            return None
        start, end = match.dest_start, match.dest_end
    # Expand the match to whole words before returning the stored page text.
    start, end = widen_to_words(page_text, start, end)
    return page_text[start:end].strip()


def normalize(text: str) -> str:
    # Skip lowercase conversions that would change the character count.
    return "".join(ch.lower() if len(ch.lower()) == 1 else ch for ch in text.translate(CHARACTER_MAP))


def widen_to_words(text: str, start: int, end: int) -> tuple[int, int]:
    while start > 0 and not text[start - 1].isspace():
        start -= 1
    while end < len(text) and not text[end].isspace():
        end += 1
    return start, end
