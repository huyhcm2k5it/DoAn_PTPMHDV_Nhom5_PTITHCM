import copy
import uuid
from unittest.mock import patch

import jwt
from django.db import OperationalError
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from app.domain.models import BillingDeadLetter, IdentityAccessProjection, MessageInbox
from app.worker.consumer import dispatch, record_failure
from tests.test_billing import bearer


def event(user_id=None, version=1, **changes):
    user_id = user_id or str(uuid.uuid4())
    payload = dict(userId=user_id, version=version, status="ACTIVE", actorType="STAFF",
                   capabilities=["ADMIN"], tokenVersion=1, phoneVerified=True)
    payload.update(changes)
    return dict(messageId=str(uuid.uuid4()), messageKind="EVENT", messageType="IdentityAccessChanged",
                schemaVersion=1, producer="identity", aggregateId=user_id, aggregateVersion=version,
                correlationId=str(uuid.uuid4()), causationId=None, requestId=None,
                occurredAt=timezone.now().isoformat(), payload=payload)


class BillingIdentityAccessTests(TestCase):
    def test_duplicate_stale_and_equal_version_deliveries(self):
        current = event(version=2, tokenVersion=2, phone="0900000001")
        self.assertEqual(dispatch(current), "APPLIED")
        self.assertEqual(dispatch(current), "REPLAYED")
        semantic = copy.deepcopy(current)
        semantic["messageId"] = str(uuid.uuid4())
        self.assertEqual(dispatch(semantic), "REPLAYED")
        self.assertEqual(dispatch(event(current["aggregateId"], 1)), "STALE")
        row = IdentityAccessProjection.objects.get()
        self.assertEqual((row.version, row.token_version), (2, 2))
        self.assertEqual(MessageInbox.objects.count(), 3)

    def test_conflicts_are_quarantined_without_replacing_authority(self):
        first = event()
        dispatch(first)
        for same_message in (True, False):
            conflicting = copy.deepcopy(first)
            conflicting["payload"]["status"] = "BLOCKED"
            if not same_message:
                conflicting["messageId"] = str(uuid.uuid4())
            with self.assertRaises(ValueError):
                dispatch(conflicting)
            record_failure(conflicting, False)
        self.assertEqual(IdentityAccessProjection.objects.get().status, "ACTIVE")
        self.assertEqual(MessageInbox.objects.count(), 1)
        self.assertEqual(BillingDeadLetter.objects.count(), 2)

    def test_untrusted_events_and_decreasing_token_version_have_no_effect(self):
        first = event(version=2, tokenVersion=2)
        dispatch(first)
        invalid = [event(first["aggregateId"], 3, tokenVersion=1)]
        for field, value in (("producer", "patient"), ("schemaVersion", True),
                             ("aggregateVersion", True), ("occurredAt", "yesterday"),
                             ("aggregateId", str(uuid.uuid4())), ("requestId", 5)):
            item = event()
            item[field] = value
            invalid.append(item)
        for item in invalid:
            with self.subTest(item=item), self.assertRaises((ValueError, TypeError)):
                dispatch(item)
        with self.assertRaises(ValueError):
            dispatch(event(), exchange="umc.events.patient.v1", routing_key="identity.identity-access-changed.v1")
        self.assertEqual(MessageInbox.objects.count(), 1)
        self.assertEqual(IdentityAccessProjection.objects.get().token_version, 2)

    def test_projection_save_failure_rolls_back_inbox(self):
        with patch.object(IdentityAccessProjection, "save", side_effect=OperationalError("test outage")):
            with self.assertRaises(OperationalError):
                dispatch(event())
        self.assertFalse(MessageInbox.objects.exists())
        self.assertFalse(IdentityAccessProjection.objects.exists())

    def test_auth_requires_projection_and_current_account_authority(self):
        headers = bearer("STAFF", ["ADMIN"])
        claims = jwt.decode(headers["HTTP_AUTHORIZATION"].split()[1], options={"verify_signature": False})
        user_id = claims["sub"]
        url = "/api/v1/admin/reports/summary?from=2026-01-01&to=2027-01-01"
        client = APIClient()
        IdentityAccessProjection.objects.filter(pk=user_id).delete()
        self.assertEqual(client.get(url, **headers).status_code, 503)
        with patch("app.auth.jwt_auth.IdentityAccessProjection.objects.filter", side_effect=OperationalError("test outage")):
            self.assertEqual(client.get(url, **headers).status_code, 503)
        dispatch(event(user_id))
        self.assertEqual(client.get(url, **headers).status_code, 200)
        dispatch(event(user_id, 2, capabilities=[]))
        self.assertEqual(client.get(url, **headers).status_code, 403)
        dispatch(event(user_id, 3, tokenVersion=2))
        self.assertEqual(client.get(url, **headers).status_code, 401)
        for index, status in enumerate(("BLOCKED", "LOCKED", "UNVERIFIED"), 4):
            dispatch(event(user_id, index, status=status, tokenVersion=2))
            self.assertEqual(client.get(url, **headers).status_code, 403)
