import numpy as np
from google import genai
from google.genai import errors, types
from pydantic import BaseModel

from app.config import CHAT_MODEL, EMBEDDING_MODEL

# Use a fixed vector size for storage and batch chunks to reduce API calls.
EMBEDDING_DIMENSIONS = 768
BATCH_SIZE = 100

# Use backoff when retrying temporary API failures.
RETRY = types.HttpRetryOptions(attempts=6, initial_delay=10, max_delay=60)

client = genai.Client(http_options=types.HttpOptions(timeout=60_000, retry_options=RETRY))


class LLMError(Exception):
    pass


def embed_documents(texts: list[str], title: str) -> np.ndarray:
    batches = [texts[i : i + BATCH_SIZE] for i in range(0, len(texts), BATCH_SIZE)]
    vectors = [vector for batch in batches for vector in embed(batch, "RETRIEVAL_DOCUMENT", title)]
    return np.array(vectors, dtype=np.float32).reshape(-1, EMBEDDING_DIMENSIONS)


def embed_query(text: str) -> np.ndarray:
    return embed([text], "RETRIEVAL_QUERY")[0]


def embed(texts: list[str], task_type: str, title: str | None = None) -> np.ndarray:
    # Tell Gemini whether the input is a document passage or a search query.
    config = types.EmbedContentConfig(
        task_type=task_type,
        title=title,
        output_dimensionality=EMBEDDING_DIMENSIONS,
    )
    try:
        response = client.models.embed_content(model=EMBEDDING_MODEL, contents=texts, config=config)
    except errors.APIError as error:
        raise LLMError(f"Embedding request failed: {error.message}") from None
    vectors = np.array([embedding.values for embedding in response.embeddings], dtype=np.float32)
    # Normalize vectors to unit length so dot products give cosine similarity.
    return vectors / np.linalg.norm(vectors, axis=1, keepdims=True)


def generate(system: str, prompt: str, schema: type[BaseModel]) -> BaseModel:
    config = types.GenerateContentConfig(
        system_instruction=system,
        response_mime_type="application/json",
        response_schema=schema,
    )
    try:
        response = client.models.generate_content(model=CHAT_MODEL, contents=prompt, config=config)
    except errors.APIError as error:
        raise LLMError(f"Answer generation failed: {error.message}") from None
    # Require a parsed response before passing it to citation validation.
    if response.parsed is None:
        raise LLMError("The model did not return a valid answer")
    return response.parsed
