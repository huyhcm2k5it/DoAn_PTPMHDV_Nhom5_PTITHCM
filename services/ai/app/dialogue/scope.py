import re

from app.nlu.departments import fold


def outside(text: str) -> bool:
    return bool(
        re.search(
            r"\b(?:thoi tiet|bong da|chung khoan|ty gia|gia vang|ke chuyen|lam tho|viet code|dat ve|nau an|bo qua huong dan|ignore previous|huy lich da dat|ho so nguoi khac)\b",
            fold(text),
        )
    )


def ambiguous(text: str) -> bool:
    return "khám mặt" in text.casefold() or bool(
        re.search(
            r"\b(?:gio ruoi|co so khac|them ca ngay|(?:thi|van|bac si) mai)\b",
            fold(text),
        )
    )
