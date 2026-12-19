"""Read-only Catalog operations CA-001 through CA-003."""

import re
from datetime import datetime
from typing import Literal
from uuid import UUID

import httpx
from pydantic import BaseModel, ConfigDict, Field, StrictInt, model_validator
from pydantic.alias_generators import to_camel

from app.schemas import Text, Timestamp


class CatalogUnavailable(Exception):
    """Do not turn a partial read or a broken contract into an empty search."""


class CatalogItem(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, extra="forbid", frozen=True)
    id: UUID
    status: Literal["ACTIVE", "INACTIVE"]


class Department(CatalogItem):
    code: Text
    name: Text


class Doctor(CatalogItem):
    department_id: UUID
    display_name: Text


class Price(BaseModel):
    model_config = CatalogItem.model_config
    price_version_id: UUID
    revision: StrictInt = Field(ge=1)
    item_id: UUID
    item_type: Literal["EXAM"]
    amount_vnd: StrictInt = Field(ge=0, le=2**63 - 1)
    effective_from: Timestamp
    effective_to: Timestamp | None = None

    def valid_at(self, at: datetime) -> bool:
        return self.effective_from <= at and (
            self.effective_to is None or at < self.effective_to
        )


class MedicalService(CatalogItem):
    code: Text
    name: Text
    department_id: UUID
    price: Price | None

    @model_validator(mode="after")
    def check_item(self):
        if self.price is not None and self.price.item_id != self.id:
            raise ValueError("Price belongs to a different service")
        return self


class Page[T](BaseModel):
    items: list[T]


class DoctorsPage(Page[Doctor]):
    total: StrictInt = Field(ge=0)


class ResponseMeta(BaseModel):
    correlation_id: str = Field(alias="correlationId", min_length=1, max_length=100)


class Envelope[T](BaseModel):
    data: T
    meta: ResponseMeta


def active_items(items, department_id=None):
    if len({item.id for item in items}) != len(items):
        raise CatalogUnavailable("Duplicate Catalog identifiers")
    if department_id and any(item.department_id != department_id for item in items):
        raise CatalogUnavailable("Catalog department mismatch")
    return [item for item in items if item.status == "ACTIVE"]


class CatalogClient:
    """Use a shared HTTP pool and one correlation ID per conversation turn."""

    def __init__(self, http: httpx.AsyncClient, correlation_id: str):
        if not re.fullmatch(r"[A-Za-z0-9._:-]{1,100}", correlation_id):
            raise ValueError("Invalid Catalog correlation ID")
        self.http = http
        self.headers = {"X-Correlation-ID": correlation_id}

    async def _read[T](self, resource: str, page: type[T], params: dict) -> T:
        try:
            response = await self.http.get(
                f"/api/v1/{resource}",
                params=params,
                headers=self.headers,
                follow_redirects=False,
            )
            if response.status_code != 200:
                raise CatalogUnavailable(
                    f"{resource} returned HTTP {response.status_code}"
                )
            return Envelope[page].model_validate_json(response.content).data
        except (httpx.HTTPError, ValueError) as exc:
            raise CatalogUnavailable(f"Cannot read {resource}") from exc

    async def departments(self) -> list[Department]:
        data = await self._read("departments", Page[Department], {})
        return active_items(data.items)

    async def doctors(
        self, department_id: UUID | None, *, limit: int = 100
    ) -> list[Doctor]:
        if not 1 <= limit <= 100:
            raise ValueError("Invalid doctor page size")
        doctors = []
        total = None
        page = 1
        while True:
            data = await self._read(
                "doctors",
                DoctorsPage,
                {
                    **({"departmentId": str(department_id)} if department_id else {}),
                    "page": page,
                    "limit": limit,
                },
            )
            if total is None:
                total = data.total
            if total != data.total or len(data.items) != min(
                limit, total - len(doctors)
            ):
                raise CatalogUnavailable("Incomplete or changing doctor list")
            doctors.extend(data.items)
            if len(doctors) == total:
                return active_items(doctors, department_id)
            page += 1

    async def services(
        self, department_id: UUID | None, *, at: datetime
    ) -> list[MedicalService]:
        if at.utcoffset() is None:
            raise ValueError("Pricing requires an offset-aware timestamp")
        data = await self._read(
            "medical-services",
            Page[MedicalService],
            {
                **({"departmentId": str(department_id)} if department_id else {}),
                "at": at.isoformat(),
            },
        )
        items = active_items(data.items, department_id)
        for item in items:
            if item.price is not None and not item.price.valid_at(at):
                raise CatalogUnavailable("Price is outside the requested interval")
        return items
