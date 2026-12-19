from uuid import uuid4

from app.clients.catalog import Department
from app.nlu.specialty import Specialty, confirm
from app.schemas import Slots


def test_opt_in_service_only_and_refusal():
    d = Department(id=uuid4(), code="DEMO-DEP-05", name="Mắt", status="ACTIVE")
    phrase = "đo thị lực"
    assert Specialty().suggest(phrase, Slots(), [d]) is None
    svc = Specialty(frozenset([phrase]), lambda _: d.code)
    slots = Slots()
    assert svc.suggest(phrase, slots, [d]) == d and slots.department_id is None
    assert svc.suggest("đau mắt", slots, [d]) is None
    assert svc.suggest(phrase, Slots(department_id=uuid4()), [d]) is None
    assert confirm("đúng rồi", d.id, [d]) == d
    assert confirm("không", d.id, [d]) is None
    assert confirm("đồng ý", d.id, []) is None

    def missing(_):
        raise OSError

    assert Specialty(svc.phrases, missing).suggest(phrase, slots, [d]) is None
