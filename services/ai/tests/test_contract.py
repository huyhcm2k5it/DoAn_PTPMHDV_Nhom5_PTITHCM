import json
from pathlib import Path
from uuid import UUID

import pytest
from jsonschema import Draft202012Validator, FormatChecker
from openapi_spec_validator import validate
from pydantic import ValidationError

from app import schemas

HTTP = Path(__file__).resolve().parents[3] / "contracts" / "http"
SPEC = json.loads((HTTP / "ai.openapi.json").read_text(encoding="utf-8"))
COMPONENTS = SPEC["components"]
DEFINITIONS = COMPONENTS["schemas"]
EXAMPLES = {
    case["name"]: case
    for path in (HTTP / "ai-examples").glob("*.json")
    for case in json.loads(path.read_text(encoding="utf-8"))
}


def validator(name):
    return Draft202012Validator(
        {"$ref": f"#/components/schemas/{name}", "components": COMPONENTS},
        format_checker=FormatChecker(),
    )


def test_openapi_operations_and_access():
    validate(SPEC)
    assert SPEC["servers"] == [{"url": "/api/v1"}]
    assert SPEC["security"] == [{"bearerAuth": []}]
    assert set(SPEC["paths"]) == {
        "/chat/sessions",
        "/chat/sessions/{id}/messages",
        "/chat/feedback",
        "/ai/health",
        "/admin/models",
    }
    for path, methods in SPEC["paths"].items():
        internal = not path.startswith("/chat/")
        assert set(methods) == ({"get"} if internal else {"post"})
        op = next(iter(methods.values()))
        if internal:
            assert op["servers"][0]["url"] == "/"
        else:
            assert "servers" not in op
        if path == "/ai/health":
            assert op["security"] == []
        else:
            assert op.get("security", SPEC["security"]) == [{"bearerAuth": []}]
            assert {"401", "403"} <= op["responses"].keys()


@pytest.mark.parametrize("name", DEFINITIONS)
def test_python_matches_public_fields(name):
    model = getattr(schemas, name)
    schema = DEFINITIONS[name]
    if "enum" in schema:
        assert {item.value for item in model} == set(schema["enum"])
        return
    assert set(model.model_fields) == set(schema["properties"])
    required = {k for k, field in model.model_fields.items() if field.is_required()}
    assert required == set(schema.get("required", []))


def check_payload(media, data):
    name = media["content"]["application/json"]["schema"]["$ref"].split("/")[-1]
    contract = validator(name)
    contract.validate(data)
    parsed = getattr(schemas, name).model_validate(data)
    contract.validate(parsed.model_dump(mode="json"))


@pytest.mark.parametrize("name", EXAMPLES)
def test_example_matches_request_and_response(name):
    case = EXAMPLES[name]
    path = case["path"]
    if path.endswith("/messages"):
        UUID(path.split("/")[3])
        path = "/chat/sessions/{id}/messages"
    op = SPEC["paths"][path][case["method"].lower()]
    if "requestBody" in op:
        check_payload(op["requestBody"], case["body"])
    response = op["responses"][str(case["status"])]
    if "$ref" in response:
        response = COMPONENTS["responses"][response["$ref"].split("/")[-1]]
    check_payload(response, case["response"])


def test_conversation_preserves_session_and_card():
    session = EXAMPLES["create-session"]["response"]
    find, select = EXAMPLES["find"], EXAMPLES["select"]
    result, handoff = find["response"], select["response"]
    assert (
        find["path"]
        == select["path"]
        == f"/chat/sessions/{session['session_id']}/messages"
    )
    assert session["session_id"] == result["session_id"] == handoff["session_id"]
    assert session["context_version"] == find["body"]["context_version"] == 0
    assert select["body"]["context_version"] == result["context_version"]
    assert select["body"]["request_id"] != find["body"]["request_id"]
    assert handoff["action"] == "HANDOFF"
    assert result["cards"] == handoff["cards"]
    card = handoff["cards"][0]
    assert select["body"]["suggestion_id"] == card["suggestion_id"] != card["slot_id"]
    assert EXAMPLES["review-only"]["body"]["message_id"] == result["message_id"]


FIND = EXAMPLES["find"]["response"]
CARD = FIND["cards"][0]
TURN = EXAMPLES["find"]["body"]
FEEDBACK = EXAMPLES["review-only"]["body"]


@pytest.mark.parametrize(
    "model, data",
    [
        (schemas.CreateSession, {"locale": "vi-VN", "userId": "forged"}),
        (
            schemas.Session,
            {**EXAMPLES["create-session"]["response"], "context_version": 1},
        ),
        (schemas.Turn, {**TURN, "request_id": "bad-id"}),
        (schemas.Turn, {**TURN, "text": "  "}),
        (schemas.Turn, {**TURN, "text": "a" * 2001}),
        (schemas.Turn, {**TURN, "context_version": -1}),
        (schemas.Turn, {**TURN, "context_version": True}),
        (schemas.Turn, {**TURN, "suggestion_id": None}),
        (schemas.Turn, {k: v for k, v in TURN.items() if k != "context_version"}),
        (schemas.Slots, {"selection_index": 4}),
        (schemas.Slots, {"date": 0}),
        (schemas.Slots, {"date": "2027-02-29"}),
        (schemas.Slots, {"priority": "unknown"}),
        (schemas.Slots, {"time_after": {"operator": ">", "value": "24:00"}}),
        (schemas.Slots, {"time_after": {"operator": "<", "value": "17:00"}}),
        (schemas.Slots, {"max_price": {"operator": ">", "value": 1}}),
        (schemas.Slots, {"max_price": {"operator": "<", "value": -1}}),
        (schemas.SlotCard, {**CARD, "price": None}),
        (schemas.SlotCard, {**CARD, "start_at": 0}),
        (schemas.SlotCard, {**CARD, "price": 2**53}),
        (schemas.SlotCard, {**CARD, "start_at": "2027-05-21T17:30:00"}),
        (schemas.Reply, {**FIND, "intent": "SEARCH_SLOT"}),
        (schemas.Reply, {**FIND, "cards": []}),
        (schemas.Reply, {**FIND, "cards": [CARD] * 4}),
        (schemas.Reply, {**FIND, "action": "HANDOFF", "cards": []}),
        (schemas.Reply, {**FIND, "action": "ASK_CONFIRMATION", "cards": [CARD] * 2}),
        (schemas.Reply, {**FIND, "action": "DATA_UNAVAILABLE"}),
        (schemas.Reply, {**FIND, "action": "NO_MATCH"}),
        (schemas.Feedback, {**FEEDBACK, "consent_to_review": False}),
        (schemas.Feedback, {**FEEDBACK, "correction": " "}),
        (
            schemas.Feedback,
            {
                "message_id": FIND["message_id"],
                "rating": "HELPFUL",
                "consent_to_review": False,
                "consent_to_train": True,
            },
        ),
    ],
)
def test_both_validators_reject_invalid_input(model, data):
    assert not validator(model.__name__).is_valid(data)
    with pytest.raises(ValidationError):
        model.model_validate(data)


def test_review_permission_does_not_imply_training_permission():
    data = {k: v for k, v in FEEDBACK.items() if k != "consent_to_train"}
    validator("Feedback").validate(data)
    assert schemas.Feedback(**data).consent_to_train is False
    with_training = {**data, "consent_to_train": True}
    validator("Feedback").validate(with_training)
    assert schemas.Feedback(**with_training).consent_to_train is True


def test_null_intent_and_empty_constraints_round_trip():
    data = {**FIND, "intent": None, "action": "OUT_OF_SCOPE", "cards": [], "slots": {}}
    validator("Reply").validate(data)
    assert schemas.Reply(**data).model_dump(mode="json") == data
