"""Replay synthetic cases with fixed dependencies. No real patient inputs."""

import asyncio
import json
from collections import Counter
from datetime import datetime, timedelta
from math import log2
from pathlib import Path
from types import SimpleNamespace
from uuid import UUID, uuid4

from app.clients.appointment import AppointmentUnavailable
from app.clients.catalog import Department, Doctor, MedicalService
from app.db.sessions import Snapshot
from app.dialogue.fsm import Dialogue
from app.nlu.intent import load_intent, predict_intent
from app.reco.filters import AvailableSlot
from app.reco.handoff import recheck
from app.reco.rank import rank
from app.reco.search import search
from app.schemas import Action, Meta, Turn
from training.conversation_cases import BASE, cases
from training.rules import predict_rule

NOW = datetime.fromisoformat("2027-05-20T12:00:00+07:00")
START = NOW + timedelta(days=1, hours=5)
TIMES = [START + timedelta(minutes=m) for m in (0, 15, 30, 60)]


class Source:
    def __init__(self, mode):
        self.mode = mode

    async def departments(self):
        return [
            Department(
                id=BASE.department_id, code="DEMO-DEP-05", name="Mắt", status="ACTIVE"
            )
        ]

    async def doctors(self, dept):
        return [
            Doctor(
                id=UUID(int=6),
                departmentId=dept or BASE.department_id,
                displayName="A",
                status="ACTIVE",
            )
        ]

    async def services(self, dept, at):
        return [
            MedicalService(
                id=BASE.service_id,
                departmentId=dept or BASE.department_id,
                name="Khám mắt",
                code="EYE",
                status="ACTIVE",
                price={
                    "priceVersionId": UUID(int=8),
                    "revision": 1,
                    "itemId": BASE.service_id,
                    "itemType": "EXAM",
                    "amountVnd": 280000,
                    "effectiveFrom": NOW,
                },
            )
        ]

    async def available(self, doctor, service, day):
        if self.mode == "down":
            raise AppointmentUnavailable
        if self.mode == "full" or day != BASE.date:
            return []
        return [
            AvailableSlot(
                slotId=UUID(int=i),
                doctorId=doctor,
                serviceId=service,
                startAt=t,
                endAt=t + timedelta(minutes=15),
                available=1,
            )
            for i, t in enumerate(TIMES, 1)
        ]

    async def options(self, slots, cid, now):
        return rank(await search(slots, self, self, now), slots, "demo")

    async def handoff(self, slots, card, cid, now):
        return await recheck(slots, card, self, self, now, "demo")

    async def faq(self, *args):
        return "FAQ fixture"


def ranking_metrics(ids, grades):
    """Linear gain at three positions. Do not count a repeated ID twice."""
    if any(g not in {0, 1, 2} for g in grades.values()):
        raise ValueError("Invalid relevance")

    def dcg(values):
        return sum(v / log2(i + 2) for i, v in enumerate(values[:3]))

    ideal = dcg(sorted(grades.values(), reverse=True))
    if ideal == 0:
        raise ValueError("Use NO_MATCH evaluation for empty relevance")
    gains = [grades.get(k, 0) if k not in ids[:i] else 0 for i, k in enumerate(ids[:3])]
    return int(any(gains)), dcg(gains) / ideal


def fields(slots):
    return {
        (k, json.dumps(v, sort_keys=True))
        for k, v in slots.model_dump(mode="json").items()
        if k in {"department_id", "date", "time_after", "max_price", "priority"}
    }


async def evaluate(predict):
    counts = Counter()
    rows = []
    groups = Counter()
    passed = []
    for case, (group, mode, steps) in enumerate(cases(), 1):
        source = Source(mode)
        fsm = Dialogue(
            predict,
            "demo",
            lambda _, s=source: s,
            source.options,
            source.handoff,
            faq=source.faq,
            now=lambda: NOW,
        )
        state = Snapshot(BASE)
        sid = uuid4()
        first = None
        for i, step in enumerate(steps):
            if mode == "expired" and i:
                state = Snapshot(state.slots)
            turn = Turn(
                text=step.text, locale="vi-VN", request_id=uuid4(), context_version=i
            )
            try:
                decision = await asyncio.wait_for(
                    fsm(state, sid, turn, Meta(correlationId="eval")), timeout=5
                )
                reply = decision.reply
                state = Snapshot(
                    reply.slots,
                    tuple(reply.cards)
                    or (
                        ()
                        if decision.invalidate or reply.action == Action.HANDOFF
                        else state.cards
                    ),
                    decision.pending_department,
                    decision.pending_suggestion,
                    decision.context,
                )
            except TimeoutError:
                reply = SimpleNamespace(action="timeout", slots=state.slots, cards=[])
            actual = fields(reply.slots)
            expected = fields(step.slots)
            ids = tuple(c.slot_id.int for c in reply.cards)
            counts.update(
                turns=1,
                joint=int(actual == expected),
                tp=len(actual & expected),
                actual=len(actual),
                expected=len(expected),
            )
            if step.action == Action.PRESENT_OPTIONS:
                counts["searches"] += 1
                # Explicit synthetic grades, never derived from model output.
                grades = {key: 2 if i == 0 else 1 for i, key in enumerate(step.ids)}
                hit, ndcg = ranking_metrics(ids, grades)
                counts["hits"] += hit
                counts["ndcg"] += ndcg
                counts["top"] += int(ids[:1] == step.ids[:1])
                counts["missed"] += int(not ids)
            bad = sum(
                c.slot_id.int not in step.ids
                or c.price != 280000
                or c.start_at != TIMES[c.slot_id.int - 1]
                or c.service_id != BASE.service_id
                or c.department_id != BASE.department_id
                or c.doctor_id != UUID(int=6)
                for c in reply.cards
            )
            counts["invalid_cards"] += bad
            if (
                reply.action != step.action
                or actual != expected
                or reply.slots != step.slots
                or ids != step.ids
                or bad
            ):
                first = first or i + 1
            rows.append(
                {
                    "case": case,
                    "group": group,
                    "turn": i + 1,
                    "text": step.text,
                    "action": reply.action,
                    "expected": step.action,
                    "slots": reply.slots.model_dump(mode="json"),
                    "goal": step.slots.model_dump(mode="json"),
                    "ids": ids,
                    "target": step.ids,
                    "first_error": first == i + 1,
                }
            )
        if first is None:
            passed.append(case)
            groups[group] += 1
    return {
        "completed": len(passed),
        "passed": passed,
        "by_group": dict(groups),
        "jga": counts["joint"] / counts["turns"],
        "slot_f1": 2 * counts["tp"] / (counts["actual"] + counts["expected"]),
        "hit_at_3": counts["hits"] / counts["searches"],
        "ndcg_at_3": counts["ndcg"] / counts["searches"],
        "top_1": counts["top"] / counts["searches"],
        "invalid_cards": counts["invalid_cards"],
        "missed": counts["missed"],
        "turns": rows,
    }


if __name__ == "__main__":
    import argparse

    parser = argparse.ArgumentParser()
    parser.add_argument("--model-dir", type=Path, default=Path("artifacts/demo"))
    args = parser.parse_args()
    model = load_intent(args.model_dir, candidate="M2", demo=True)
    results = {
        "M0": asyncio.run(evaluate(predict_rule)),
        "M2": asyncio.run(evaluate(lambda t: predict_intent(t, model).intent)),
    }
    for name, data in results.items():
        print(name, {k: v for k, v in data.items() if k not in {"passed", "turns"}})
    a, b = (set(data["passed"]) for data in results.values())
    results["only"] = {"M0": sorted(a - b), "M2": sorted(b - a)}
    out = Path("artifacts/demo/conversations.json")
    out.parent.mkdir(exist_ok=True, parents=True)
    out.write_text(json.dumps(results, ensure_ascii=False, indent=2), encoding="utf8")
