import asyncio
from unittest.mock import AsyncMock, Mock
from uuid import UUID

from app.clients.catalog import Department, MedicalService
from app.dialogue.resolution import resolve
from app.nlu.specialty import Specialty
from app.schemas import Slots
from training.eval_conversations import NOW


def test_precedence(service_item):
    dept = Department(id=UUID(int=5), code="DEMO-DEP-05", name="Mắt", status="ACTIVE")
    catalog = AsyncMock()
    catalog.services.return_value = [MedicalService.model_validate(service_item())]
    predict = Mock(return_value=dept.code)
    svc = Specialty(frozenset(["khám mắt", "đo mắt", "đo thị lực"]), predict)

    def query(text):
        return asyncio.run(resolve(text, Slots(), catalog, [dept], svc, NOW))

    assert query("Tìm lịch khám mắt").service.id == UUID(int=7)
    assert query("Tìm lịch đo mắt ngày mai").proposal == dept
    predict.assert_not_called()
    assert query("Đo thị lực").proposal == dept
    predict.assert_called_once_with("đo thị lực")
    assert query("sau 17h").department is None
    assert query("khoa mắt").department == dept
