import re

from app.nlu.departments import fold


def sensitive(text: str) -> bool:
    return bool(
        re.search(
            r"\b(?:kho chiu|toi bi|em bi|bi dau|dau mat|nguc dau|ngua|nhuc|chong mat|sung mat|noi man|nen kham khoa nao|cap cuu|kho tho|dau nguc|bat tinh|tu tu|chay mau|chan doan|trieu chung|bi benh gi|ke don|uong thuoc|lieu dung|dau dau|sot cao|tu van thuoc)\b",
            fold(text),
        )
    )
