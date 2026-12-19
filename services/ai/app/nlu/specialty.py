"""Optional SVM 2. Only approved service phrases are eligible for suggestions."""

from collections.abc import Callable, Iterable
from dataclasses import dataclass
from uuid import UUID

from app.clients.catalog import Department
from app.nlu.departments import canonical, dictionary, fold, verified_department
from app.schemas import Slots


@dataclass(frozen=True)
class Specialty:
    phrases: frozenset[str] = frozenset()
    classifier: Callable[[str], str] | None = None

    def suggest(
        self, text: str, slots: Slots, departments: Iterable[Department]
    ) -> Department | None:
        if (
            slots.department_id
            or slots.specialty
            or text.strip().casefold() not in self.phrases
        ):
            return None
        code = dictionary(text)
        if code:
            return verified_department(code, departments)
        if not self.classifier:
            return None
        try:
            return verified_department(self.classifier(text), departments)
        except (ValueError, RuntimeError, ImportError, OSError, KeyError, TypeError):
            return None

    @classmethod
    def from_model(cls, model, encode, version, phrases):
        from training.train_specialty import predict

        return cls(
            frozenset(s.strip().casefold() for s in phrases),
            lambda s: predict(model, encode, [s], version)[0],
        )


def affirmative(text: str) -> bool:
    words = fold(text)
    if words in {"dung", "dung roi"}:
        return canonical(text).split()[0] == "đúng"
    return words in {"co", "dong y", "vang", "ok", "xac nhan"}


def confirm(
    text: str, pending: UUID, departments: Iterable[Department]
) -> Department | None:
    if not affirmative(text):
        return None
    items = list(departments)
    for d in items:
        if d.id == pending:
            return verified_department(d.code, items)
    return None
