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
