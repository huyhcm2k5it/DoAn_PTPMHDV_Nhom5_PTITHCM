"""Shared wire types for contracts/http/ai.openapi.json (chat 1.2)."""

from datetime import date as Date
from datetime import datetime
from enum import StrEnum
from typing import Annotated, Literal, Self, TypeVar
from uuid import UUID

from pydantic import (
    AwareDatetime,
    BaseModel,
    BeforeValidator,
    ConfigDict,
    Field,
    StrictBool,
    StrictInt,
    model_validator,
)
from pydantic.json_schema import SkipJsonSchema


class WireModel(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)


def _reject_null(value: object) -> object:
    if value is None:
        raise ValueError("Omit absent fields instead of sending null")
    return value


def _date_input(value: object) -> object:
    # Pydantic also accepts Unix timestamps, unlike the public JSON contract.
    if isinstance(value, Date) or (isinstance(value, str) and len(value) == 10):
        return value
    raise ValueError("Expected a calendar date")


def _timestamp_input(value: object) -> object:
    if isinstance(value, datetime) or (
        isinstance(value, str) and value[10:11].upper() == "T"
    ):
        return value
    raise ValueError("Expected a date-time with UTC offset")


# An absent field means "no constraint". Do not serialize that as an explicit null.
T = TypeVar("T")
Omittable = Annotated[
    T | SkipJsonSchema[None],
    BeforeValidator(_reject_null),
    Field(default=None, exclude_if=lambda value: value is None),
]
Text = Annotated[str, Field(pattern=r"\S", min_length=1)]
Timestamp = Annotated[AwareDatetime, BeforeValidator(_timestamp_input)]
SafeUInt = Annotated[StrictInt, Field(ge=0, le=9_007_199_254_740_991)]


class Intent(StrEnum):
    FIND_SLOT = "FIND_SLOT"
    ASK_PRICE = "ASK_PRICE"
    ASK_SERVICE = "ASK_SERVICE"
    ASK_LOCATION = "ASK_LOCATION"
    ASK_PROCEDURE = "ASK_PROCEDURE"
    UPDATE_REQUEST = "UPDATE_REQUEST"
    SELECT_OPTION = "SELECT_OPTION"
    STOP_OR_RESET = "STOP_OR_RESET"


class Action(StrEnum):
    ASK_MISSING_SLOT = "ASK_MISSING_SLOT"
    ASK_CLARIFICATION = "ASK_CLARIFICATION"
    PRESENT_OPTIONS = "PRESENT_OPTIONS"
    ASK_CONFIRMATION = "ASK_CONFIRMATION"
    HANDOFF = "HANDOFF"
    RETRIEVE_FAQ = "RETRIEVE_FAQ"
    NO_MATCH = "NO_MATCH"
    DATA_UNAVAILABLE = "DATA_UNAVAILABLE"
    OUT_OF_SCOPE = "OUT_OF_SCOPE"
    SAFETY_REDIRECT = "SAFETY_REDIRECT"
    CANCEL = "CANCEL"
    RESPOND = "RESPOND"


class Meta(WireModel):
    correlationId: str = Field(pattern=r"^[A-Za-z0-9._:-]{1,128}$")


class ErrorDetail(WireModel):
    code: str = Field(min_length=1)
    message: str = Field(min_length=1)


class Error(WireModel):
    error: ErrorDetail
    meta: Meta


class TimeAfter(WireModel):
    operator: Literal[">", ">="]
    value: str = Field(pattern=r"^([01][0-9]|2[0-3]):[0-5][0-9]$")


class MaxPrice(WireModel):
    operator: Literal["<", "<="]
    value: SafeUInt


class Slots(WireModel):
    specialty: Omittable[Text]
    date: Omittable[Annotated[Date, BeforeValidator(_date_input)]]
    time_after: Omittable[TimeAfter]
    max_price: Omittable[MaxPrice]
    priority: Omittable[Literal["earliest", "cheapest"]]
    department_id: Omittable[UUID]
    doctor_id: Omittable[UUID]
    service_id: Omittable[UUID]
    selection_index: Omittable[Annotated[StrictInt, Field(ge=1, le=3)]]


class SlotCard(WireModel):
    suggestion_id: UUID
    slot_id: UUID
    department_id: UUID
    doctor_id: UUID
    service_id: UUID
    doctor_name: Text
    facility: Text
    start_at: Timestamp
    price: SafeUInt
    reason: Text
    source: Literal["CA-003+AP-004"]


class CreateSession(WireModel):
    locale: Literal["vi-VN"]


class Session(WireModel):
    session_id: UUID
    expires_at: Timestamp
    context_version: Annotated[StrictInt, Field(ge=0, le=0)]
    meta: Meta


class Turn(WireModel):
    text: Text = Field(max_length=2000)
    locale: Literal["vi-VN"]
    request_id: UUID
    context_version: SafeUInt
    suggestion_id: Omittable[UUID]


class Reply(WireModel):
    session_id: UUID
    message_id: UUID
    context_version: SafeUInt
    intent: Intent | None
    action: Action
    message: Text
    slots: Slots
    cards: list[SlotCard] = Field(max_length=3)
    model_version: str = Field(min_length=1)
    meta: Meta

    @model_validator(mode="after")
    def check_cards(self) -> Self:
        if self.action == Action.PRESENT_OPTIONS:
            if not self.cards:
                raise ValueError("PRESENT_OPTIONS requires at least one card")
        elif self.action in (Action.ASK_CONFIRMATION, Action.HANDOFF):
            if len(self.cards) != 1:
                raise ValueError("Confirmation and handoff require exactly one card")
        elif self.cards:
            raise ValueError("This action does not accept cards")
        return self


class Feedback(WireModel):
    message_id: UUID
    rating: Literal["HELPFUL", "NOT_HELPFUL"]
    correction: Omittable[Annotated[Text, Field(max_length=500)]]
    consent_to_review: StrictBool
    consent_to_train: StrictBool = False

    @model_validator(mode="after")
    def check_consent(self) -> Self:
        if not self.consent_to_review and (
            self.correction is not None or self.consent_to_train
        ):
            raise ValueError("Corrections and training require review consent")
        return self


class Receipt(WireModel):
    status: Literal["PENDING_REVIEW", "RECORDED"]
    meta: Meta


class Health(WireModel):
    status: Literal["READY"]


class ModelInfo(WireModel):
    version: str = Field(min_length=1)
    active: StrictBool
    macro_f1: Annotated[float, Field(strict=True, ge=0, le=1)] | None
    dataset_version: str = Field(min_length=1)


class Models(WireModel):
    items: list[ModelInfo]
    meta: Meta
