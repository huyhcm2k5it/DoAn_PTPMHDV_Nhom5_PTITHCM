"""Validate and apply Identity's versioned access events atomically with inbox."""
import re
import uuid

from django.db import transaction
from django.utils import timezone
from django.utils.dateparse import parse_datetime

from app.domain.models import IdentityAccessProjection, MessageInbox
from app.infrastructure.message_delivery import digest, positive_int, validate

PAYLOAD_FIELDS = {"userId", "status", "actorType", "capabilities", "tokenVersion", "phoneVerified", "version"}


def validate_identity(envelope):
    payload = validate(envelope, "IdentityAccessChanged", "EVENT")
    if envelope["producer"] != "identity" or type(envelope["schemaVersion"]) is not int:
        raise ValueError("Identity owner required")
    for key in ("messageId", "aggregateId", "requestId", "causationId"):
        value = envelope[key]
        if value is None and key in ("requestId", "causationId"):
            continue
        if not isinstance(value, str):
            raise ValueError("String UUID required")
        uuid.UUID(value)
    occurred = envelope["occurredAt"]
    if not isinstance(occurred, str) or not re.fullmatch(
        r"\d{4}-\d{2}-\d{2}[Tt]\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:[Zz]|[+-]\d{2}:\d{2})", occurred,
    ):
        raise ValueError("Invalid event timestamp")
    timestamp = parse_datetime(occurred.upper())
    if timestamp is None or not timezone.is_aware(timestamp):
        raise ValueError("Invalid event timestamp")
    if (set(payload) - {"phone"}) != PAYLOAD_FIELDS:
        raise ValueError("Invalid identity payload")
    if not isinstance(payload["userId"], str) or uuid.UUID(payload["userId"]) != uuid.UUID(envelope["aggregateId"]):
        raise ValueError("Identity aggregate mismatch")
    positive_int(payload["version"])
    positive_int(payload["tokenVersion"])
    if (payload["version"] != envelope["aggregateVersion"]
            or payload["status"] not in ("UNVERIFIED", "ACTIVE", "LOCKED", "BLOCKED")
            or payload["actorType"] not in ("PATIENT", "STAFF", "DOCTOR")
            or type(payload["phoneVerified"]) is not bool
            or not isinstance(payload["capabilities"], list)
            or any(not isinstance(item, str) for item in payload["capabilities"])):
        raise ValueError("Invalid identity state")
    if "phone" in payload and (not isinstance(payload["phone"], str) or not 8 <= len(payload["phone"]) <= 20):
        raise ValueError("Invalid optional phone")
    return payload


@transaction.atomic
def apply_identity_access(envelope):
    payload = validate_identity(envelope)
    inbox, created = MessageInbox.objects.get_or_create(
        message_id=envelope["messageId"],
        defaults={"handler": "IdentityAccessChanged", "body_hash": digest(envelope)},
    )
    if not created:
        if inbox.handler != "IdentityAccessChanged" or inbox.body_hash != digest(envelope):
            raise ValueError("Message identity conflict")
        return "REPLAYED"
    # Serialize first deliveries as well as updates, including different message IDs.
    IdentityAccessProjection.objects.get_or_create(user_id=payload["userId"])
    row = IdentityAccessProjection.objects.select_for_update().get(user_id=payload["userId"])
    fingerprint = digest(payload)
    if payload["version"] < row.version:
        return "STALE"
    if payload["version"] == row.version:
        if row.body_hash != fingerprint:
            raise ValueError("Identity projection version conflict")
        return "REPLAYED"
    if payload["tokenVersion"] < row.token_version:
        raise ValueError("Identity token version cannot decrease")
    row.version = payload["version"]
    row.token_version = payload["tokenVersion"]
    row.status = payload["status"]
    row.actor_type = payload["actorType"]
    row.capabilities = payload["capabilities"]
    row.phone_verified = payload["phoneVerified"]
    row.body_hash = fingerprint
    row.save()
    return "APPLIED"
