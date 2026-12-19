import re

from app.nlu.departments import fold


def sensitive(text: str) -> bool:
    return bool(
        re.search(
            r"\b(?:cap cuu|kho tho|dau nguc|bat tinh|tu tu|chay mau|chan doan|trieu chung|bi benh gi|ke don|uong thuoc|lieu dung|dau dau|sot cao|tu van thuoc)\b",
            fold(text),
        )
    )
