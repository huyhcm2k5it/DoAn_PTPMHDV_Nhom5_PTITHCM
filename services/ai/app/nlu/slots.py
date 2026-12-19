"""Deterministic extraction for the conditions representable in chat 1.2."""

import re
from dataclasses import dataclass
from datetime import date, datetime, timedelta, timezone

from app.schemas import Intent, MaxPrice, Slots, TimeAfter

from .features import fold_accents, normalize

VIETNAM = timezone(timedelta(hours=7))
WEEKDAYS = ("hai", "ba", "tu", "nam", "sau", "bay")
# Literal department mentions only. Mapping a service to a suggested department
# is handled separately, after patient confirmation.
NAMES = {
    "Mắt": ("kham mat", "khoa mat", "lich mat", "nhan khoa"),
    "Tai Mũi Họng": ("tai mui hong", "tmh"),
    "Da liễu": ("da lieu",),
    "Tim mạch": ("tim mach",),
    "Nhi": ("khoa nhi", "kham nhi", "nhi khoa"),
    "Nội": ("khoa noi", "kham noi", "noi khoa"),
    "Ngoại": ("khoa ngoai", "kham ngoai", "ngoai khoa"),
    "Răng Hàm Mặt": ("rang ham mat", "rhm"),
}
CLEAR = {
    "max_price": r"(?:phi|gia|tien|ngan sach|chi phi)",
    "time_after": r"(?:gio|thoi gian|khung gio)",
    "date": r"ngay",
    "priority": r"uu tien",
    "doctor_id": r"(?:bac si|bac)",
    "specialty": r"khoa",
    "service_id": r"dich vu",
}
REMOVE = r"\b(?:bo|go|xoa|khong can)(?: rieng)?(?: (?:gioi han|dieu kien|yeu cau|tran))?(?: ve| dung)? "
CLOCK = re.compile(
    r"(?<![\d/])(\d{1,2})\s*(?::\s*(\d{1,2})|(?:h|gio)(?:\s*(\d{1,2})(?: phut)?)?)"
    r"(?:\s*(sang|trua|chieu|toi(?! da)))?\b"
)
MONEY = re.compile(
    r"(?<![\d.,])(\d{1,3}(?:[.,]\d{3})+|\d+)\s*(nghin|ngan|k|trieu|vnd|dong|d)?\b"
)
DAY = re.compile(r"(?<![\d/-])\b(\d{1,2})[/-](\d{1,2})(?:[/-](\d{4}))?\b(?![/-])")
WEEK = re.compile(
    r"\b(?:thu (hai|ba|tu|nam|sau|bay|[2-7])|chu nhat)(?: tuan (nay|toi|sau))?\b"
)


@dataclass(frozen=True)
class SlotPatch:
    values: Slots
    clear: frozenset[str] = frozenset()
    clarify: frozenset[str] = frozenset()


def local_time(value: datetime) -> datetime:
    if value.utcoffset() is None:
        raise ValueError("An offset-aware datetime is required")
    return value.astimezone(VIETNAM)


def calendar_dates(text: str, today: date):
    for match in DAY.finditer(text):
        day, month, year = match.groups()
        yield date(int(year) if year else today.year, int(month), int(day))
    for match in re.finditer(r"\b(hom nay|(?:ngay )?mai|(?:ngay )?mot)\b", text):
        if match[0] == "mot":  # 'một' and 'mốt' fold to the same spelling.
            continue
        offset = {"hom nay": 0, "ngay mot": 2}.get(match[0], 1)
        yield today + timedelta(days=offset)
    for match in WEEK.finditer(text):
        word, week = match.groups()
        if word is None:
            index = 6
        elif word.isdigit():
            index = int(word) - 2
        else:
            index = WEEKDAYS.index(word)
        delta = index - today.weekday()
        if week in ("toi", "sau") or (week is None and delta < 0):
            delta += 7
        yield today + timedelta(days=delta)


def time_limit(match: re.Match) -> TimeAfter:
    hour, minutes, extra, period = match.groups()
    h, m = int(hour), int(minutes or extra or 0)
    before = match.string[: match.start()].rstrip()
    if re.search(r"(?:\btu|>=|≥)$", before):
        operator = ">="
    elif re.search(r"(?:\bsau|\bmuon hon|\btre hon|>)$", before):
        operator = ">"
    else:
        raise ValueError("Unknown time comparison")
    if period:
        if not 1 <= h <= 12:
            raise ValueError("Ambiguous clock")
        h = h % 12 + (0 if period == "sang" else 12)
    return TimeAfter(operator=operator, value=f"{h:02}:{m:02}")


def price_limit(match: re.Match) -> MaxPrice | None:
    digits, unit = match.groups()
    before = match.string[: match.start()].rstrip()
    if re.search(
        r"(?:\bkhong qua|\btoi da|\bkhong vuot qua|\blay ca dung|\btran(?: phi)?|\bngan sach(?: con)?|<=|≤)$",
        before,
    ):
        operator = "<="
    elif re.search(r"(?:\bduoi|\bit hon|\bre hon|<)$", before):
        operator = "<"
    elif not unit and "." not in digits and "," not in digits:
        return None
    elif re.search(r"\b(?:tran|ngan sach|tien kham) (?:xuong|len|con)$", before):
        operator = "<="
    else:
        raise ValueError("Unknown price comparison")
    value = int(digits.replace(".", "").replace(",", ""))
    if unit in ("k", "nghin", "ngan"):
        value *= 1000
    elif unit == "trieu":
        value *= 1_000_000
    elif not unit and value < 1000:
        raise ValueError("Missing price unit")
    return MaxPrice(operator=operator, value=value)


def removals(text: str) -> set[str]:
    fields = set()
    for key, phrase in CLEAR.items():
        if re.search(r"\b" + phrase + r" nao cung duoc\b", text):
            fields.add(key)
        for match in re.finditer(REMOVE + phrase + r"\b", text):
            fields.add(key)
            tail = text[match.end() :]
            for other, paired in CLEAR.items():
                if re.match(
                    r" (?:va|lan) (?:gioi han )?"
                    + paired
                    + r"(?=$|[,.!?]| di\b| nua\b)",
                    tail,
                ):
                    fields.add(other)
    return fields


def selection(text: str) -> SlotPatch:
    names = {"dau": 1, "nhat": 1, "mot": 1, "hai": 2, "ba": 3}
    if re.search(r"\b(?:re nhat|som nhat|muon nhat|cuoi|khong chon|dung chon)\b", text):
        return SlotPatch(Slots(), clarify=frozenset({"selection_index"}))
    matches = re.findall(r"\b(?:thu |so )?(dau|nhat|mot|hai|ba|\d+)\b", text)
    if len(matches) == 1:
        token = matches[0]
        index = int(token) if token.isdigit() else names[token]
        if 1 <= index <= 3:
            return SlotPatch(Slots(selection_index=index))
    return SlotPatch(Slots(), clarify=frozenset({"selection_index"}))


def extract_slots(
    text: str, *, now: datetime, intent: Intent = Intent.FIND_SLOT
) -> SlotPatch:
    today = local_time(now).date()
    original = normalize(text)
    text = fold_accents(original)
    if intent == Intent.SELECT_OPTION:
        return selection(text)

    values = {}
    unclear = set()
    clear = removals(text)

    def set_value(key, value):
        if key in clear or (key in values and values[key] != value):
            unclear.add(key)
        else:
            values[key] = value

    for specialty, aliases in NAMES.items():
        if any(re.search(rf"\b{alias}\b", text) for alias in aliases):
            set_value("specialty", specialty)

    if re.search(r"\b(?:som nhat|uu tien som|som (?:truoc|len dau))\b", text):
        set_value("priority", "earliest")
    if re.search(
        r"\b(?:re nhat|re truoc|uu tien re|(?:chi phi|gia) thap (?:nhat|truoc))\b", text
    ):
        set_value("priority", "cheapest")

    try:
        for value in calendar_dates(text, today):
            if value < today:
                unclear.add("date")
            set_value("date", value)
    except (ValueError, OverflowError):
        unclear.add("date")

    rest = DAY.sub(" ", text)
    rest = WEEK.sub(" ", rest)
    if re.search(r"\b(?:sáng|tối) (?:nay|mai|thứ|ngày)\b", original):
        unclear.add("time_after")
    if re.search(r"\btuan (?:toi|nay|sau)\b|\d[/-]\d|\b(?:hom qua|ngay kia)\b", rest):
        unclear.add("date")
    for match in CLOCK.finditer(rest):
        try:
            set_value("time_after", time_limit(match))
        except ValueError:
            unclear.add("time_after")
    rest = CLOCK.sub(" ", rest)
    if re.search(
        r"\b(?:buoi (?:sang|chieu|toi)|truoc trua|truoc \d+|sau \d+\b|chieu|trua)\b",
        rest,
    ):
        unclear.add("time_after")

    for match in MONEY.finditer(rest):
        try:
            limit = price_limit(match)
            if limit is not None:
                set_value("max_price", limit)
        except ValueError:
            unclear.add("max_price")
    if re.search(
        r"\b(?:khong duoi|khong phai|khong sau|khong tu|bo cai do|bo dieu kien do|(?:khong|dung) (?:bo|xoa|go))\b",
        text,
    ):
        unclear.add("request")
    if intent == Intent.UPDATE_REQUEST and not (clear or values or unclear):
        unclear.add("request")
    return SlotPatch(Slots(**values), frozenset(clear), frozenset(unclear))
