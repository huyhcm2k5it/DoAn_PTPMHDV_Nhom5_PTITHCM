import re

from app.nlu.slots import extract_slots, local_time
from app.schemas import Intent


def explain(text, cards, now):
    times = re.findall(
        r"\b([01]?\d|2[0-3])\s*(?::|h|giờ)\s*([0-5]\d)?\b", text.casefold()
    )
    if times:
        if len(times) != 1:
            return None
        hour, minute = times[0]
        wanted = f"{int(hour):02}:{minute or '00'}"
        ids = [
            i
            for i, c in enumerate(cards, 1)
            if local_time(c.start_at).strftime("%H:%M") == wanted
        ]
        if len(ids) != 1:
            return None
        index = ids[0]
    else:
        index = extract_slots(
            text, now=now, intent=Intent.SELECT_OPTION
        ).values.selection_index
        if not index and len(cards) == 1 and not re.search(r"\d", text):
            index = 1
    if not index or index > len(cards):
        return None
    card = cards[index - 1]
    return f"Thẻ {index} lúc {local_time(card.start_at):%H:%M} của {card.doctor_name}. {card.reason} Chưa giữ chỗ."
