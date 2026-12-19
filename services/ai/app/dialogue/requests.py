"""Context-sensitive interpretations layered over the shared extractor."""

import re

from app.nlu.departments import fold
from app.nlu.slots import WEEK, SlotPatch, extract_slots
from app.schemas import Intent


def interpret(text, intent, now):
    words = fold(text)
    patch = extract_slots(text, now=now, intent=intent)
    if intent == Intent.SELECT_OPTION:
        return patch, None
    if "can bang" in words:
        return None, "Bạn ưu tiên giờ sớm nhất hay phí thấp nhất?"
    changes = patch.values.model_dump()
    clear = set(patch.clear)
    clarify = set(patch.clarify)
    question = None
    if re.search(r"\bkhong can duoi \d+.* nua\b", words):
        changes.pop("max_price", None)
        clear.add("max_price")
        clarify.discard("max_price")
    if "kinh phi sinh vien" in words:
        changes["priority"] = "cheapest"
        if "max_price" not in changes:
            question = "Bạn có mức phí tối đa không?"
    if any(not match[2] for match in WEEK.finditer(words)):
        changes.pop("date", None)
        question = "Bạn muốn khám vào ngày cụ thể nào?"
    if changes or clear:
        clarify.discard("request")
    return SlotPatch(
        type(patch.values)(**changes), frozenset(clear), frozenset(clarify)
    ), question


def requested_doctors(text, doctors, confirmed):
    if confirmed:
        return [d for d in doctors if d.id == confirmed]
    words = " " + fold(text) + " "

    def match(d):
        name = re.sub(r"^(bac si|bs) ", "", fold(d.display_name))
        return " bac si " + name + " " in words

    return [d for d in doctors if d.status == "ACTIVE" and match(d)]
