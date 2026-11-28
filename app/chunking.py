import re

CHUNK_SIZE = 1000
SENTENCE_END = re.compile(r"(?<=[.!?])\s+")


def split_page(text: str) -> list[str]:
    chunks, current = [], []
    for sentence in sentences(text):
        if current and joined_length(current + [sentence]) > CHUNK_SIZE:
            chunks.append(" ".join(current))
            # Carry the last sentence into the next chunk for context when it fits.
            overlap = current[-1:]
            current = overlap if joined_length(overlap + [sentence]) <= CHUNK_SIZE else []
        current.append(sentence)
    if current:
        chunks.append(" ".join(current))
    return chunks


def sentences(text: str):
    for paragraph in text.split("\n"):
        for sentence in SENTENCE_END.split(paragraph):
            # Split oversized sentences at a word boundary when possible.
            while len(sentence) > CHUNK_SIZE:
                cut = sentence.rfind(" ", 0, CHUNK_SIZE)
                cut = cut if cut > 0 else CHUNK_SIZE
                yield sentence[:cut]
                sentence = sentence[cut:].lstrip()
            if sentence:
                yield sentence


def joined_length(parts: list[str]) -> int:
    return sum(len(part) for part in parts) + len(parts) - 1
