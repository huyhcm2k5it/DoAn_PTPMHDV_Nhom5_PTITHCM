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


def dictionary(text: str) -> str | None:
    matches = [
        code
        for code, name in NAMES.items()
        if " " + fold(name) + " " in " " + fold(text) + " "
    ]
    return matches[0] if len(matches) == 1 else None


def verified_department(code, departments):
    found = [
        d
        for d in departments
        if d.status == "ACTIVE"
        and d.code == code
        and code in NAMES
        and fold(d.name) == fold(NAMES[code])
    ]
    return found[0] if len(found) == 1 else None
