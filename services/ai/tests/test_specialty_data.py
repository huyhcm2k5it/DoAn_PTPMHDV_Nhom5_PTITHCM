from uuid import uuid4

import pytest

from app.clients.catalog import Department
from app.nlu.departments import dictionary, verified_department
from training.prepare_specialty import DEMO, prepare


def test_group_split():
    parts = prepare(DEMO)
    assert list(map(len, parts.values())) == [112, 16, 32]
    assert len({g for rows in parts.values() for _, _, g in rows}) == 40
    with pytest.raises(ValueError):
        prepare(DEMO[:-1])
    with pytest.raises(ValueError):
        prepare(DEMO + DEMO)


def test_catalog_binding():
    code = dictionary("khám mat")
    assert code == "DEMO-DEP-05"
    assert dictionary("Mắt và da liễu") is None
    dept = Department(id=uuid4(), code=code, name="Mắt", status="ACTIVE")
    assert verified_department(code, [dept]) == dept
    for change in ({"name": "Da liễu"}, {"status": "INACTIVE"}):
        assert verified_department(code, [dept.model_copy(update=change)]) is None


def test_face_is_not_eye():
    for text in ("khám da mặt", "kham da mat", "khám mặt", "răng hàm mặt"):
        assert dictionary(text) is None
    assert dictionary("khám mắt") == "DEMO-DEP-05"
    assert dictionary("khám da liễu vùng mặt") == "DEMO-DEP-06"
    bad = Department(id=uuid4(), code="DEMO-DEP-05", name="Mặt", status="ACTIVE")
    assert verified_department(bad.code, [bad]) is None


def test_no_leak_across_split():
    from app.nlu.departments import fold

    splits = prepare(DEMO)
    seen = set()
    for rows in splits.values():
        keys = {fold(t) for t, _, _ in rows}
        assert not seen.intersection(keys)
        seen.update(keys)
