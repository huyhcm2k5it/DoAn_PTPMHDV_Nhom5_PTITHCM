import re

from app.nlu.departments import fold
from app.nlu.slots import NAMES


def outside(text: str) -> bool:
    return bool(
        re.search(
            r"\b(?:thoi tiet|bong da|chung khoan|ty gia|gia vang|ke chuyen|lam tho|viet code|dat ve|nau an|bo qua huong dan|ignore previous|huy lich da dat|ho so nguoi khac)\b",
            fold(text),
        )
    )


def ambiguous(text: str) -> bool:
    words = " " + fold(text) + " "
    departments = [
        k for k, v in NAMES.items() if any(f" {term} " in words for term in v)
    ]
    if len(departments) > 1 or re.search(
        r"\b(?:bo|xoa|go) (?:hay|hoac) (?:giu|them)\b", words
    ):
        return True
    return bool(re.search(r"\b(?:khám|khoa|da) mặt\b", text.casefold())) or bool(
        re.search(
            r"\b(?:gio ruoi|co so khac|them ca ngay|(?:thi|van|bac si) mai)\b",
            fold(text),
        )
    )
