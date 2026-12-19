"""Text transformations shared by the fitted pipelines and inference."""

import unicodedata

import numpy as np


def normalize(text: str) -> str:
    """Keep accents, price operators, negation, abbreviations and intentional typos."""
    return " ".join(unicodedata.normalize("NFC", text).casefold().split())


def fold_accents(text: str) -> str:
    return "".join(
        char
        for char in unicodedata.normalize("NFD", text)
        if not unicodedata.combining(char)
    ).replace("đ", "d")


def minilm_features(texts: list[str]) -> np.ndarray:
    """Only the shared encoder owns MiniLM. Never pickle its weights in a classifier."""
    try:
        from app.ml.encoder import encode
    except ModuleNotFoundError as exc:
        if exc.name != "app.ml.encoder":
            raise
        raise ValueError(
            "M3 requires Hưng's app/ml/encoder.py with encode(texts)"
        ) from exc

    vectors = np.asarray(encode([normalize(text) for text in texts]), dtype=np.float32)
    if vectors.shape != (len(texts), 384) or not np.isfinite(vectors).all():
        raise ValueError("Expected one finite 384-dimensional vector per utterance")
    if not np.allclose(np.linalg.norm(vectors, axis=1), 1, atol=1e-4):
        raise ValueError("Expected L2-normalized MiniLM vectors")
    return vectors
