"""Return an approved service phrase only. No symptom-to-specialty mapping."""

import re
from collections.abc import Iterable

from app.nlu.departments import canonical, eye_ambiguity, fold


def service_phrases(text: str, names: Iterable[str]) -> list[str]:
    """Prefer the longest exact phrase at each location, preserving ambiguity."""
    source = canonical(text)
    words = source.split()
    matches = []
    for name in sorted(set(names)):
        key = canonical(name)
        if not key:
            continue
        size = len(key.split())
        for i in range(len(words) - size + 1):
            segment = " ".join(words[i : i + size])
            exact = segment == key
            if not exact and (segment != fold(segment) or fold(segment) != fold(key)):
                continue
            if "mắt" in key and eye_ambiguity(source):
                continue
            matches.append((i, i + size, exact, name))
    result = []
    for start, end, exact, name in matches:
        if any(
            a <= start
            and b >= end
            and (a < start or b > end or (preferred and not exact))
            for a, b, preferred, _ in matches
        ):
            continue
        if name not in result:
            result.append(name)
    return result


def wants_search(text: str) -> bool:
    return bool(
        re.search(
            r"\b(?:dat (?:lich|dich vu)|tim (?:gio|lich|suat)|con gio|gio trong|chon lich)\b",
            fold(text),
        )
    )
