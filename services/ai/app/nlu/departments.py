import re
import unicodedata

NAMES = {
    "DEMO-DEP-04": "Tai Mũi Họng",
    "DEMO-DEP-05": "Mắt",
    "DEMO-DEP-06": "Da liễu",
    "DEMO-DEP-07": "Tim mạch",
}


def fold(text: str) -> str:
    value = unicodedata.normalize("NFD", text.casefold().replace("đ", "d"))
    return " ".join(
        re.findall(
            "[a-z0-9]+", "".join(c for c in value if not unicodedata.combining(c))
        )
    )


def canonical(text: str) -> str:
    return " ".join(re.findall(r"\w+", unicodedata.normalize("NFC", text.casefold())))


def eye_ambiguity(text: str) -> bool:
    raw = canonical(text)
    return bool(
        re.search(r"\bmặt\b", raw)
        or re.search(r"\b(?:da|khuon|rang ham|rua) mat\b", fold(raw))
    )


def dictionary(text: str) -> str | None:
    words = " " + canonical(text) + " "
    matches = []
    for code, name in NAMES.items():
        if name == "Mắt" and eye_ambiguity(text):
            continue
        if (
            " " + canonical(name) + " " in words
            or " " + fold(name) + " " in " " + fold(words) + " "
        ):
            matches.append(code)
    return matches[0] if len(matches) == 1 else None


def verified_department(code, departments):
    found = [
        d
        for d in departments
        if d.status == "ACTIVE"
        and d.code == code
        and code in NAMES
        and canonical(d.name) == canonical(NAMES[code])
    ]
    return found[0] if len(found) == 1 else None
