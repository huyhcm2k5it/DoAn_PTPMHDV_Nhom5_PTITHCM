"""Tests for Billing fixes and previously untested endpoints (BI-003/005/006/009/010/014)."""

import uuid
from datetime import datetime, timedelta, timezone as dt_tz
from unittest.mock import patch

import jwt
from django.db import OperationalError
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from app.application.settlement_service import apply_settlement_reserved, mark_in_doubt
from app.domain.models import Charge, IdentityAccessProjection, PatientAccessProjection, Payment, Receipt, Refund
from tests.fixtures import create_charge, create_saga
from tests.test_billing import _private_key, bearer, cashier, patient, with_lease


class BillingEndpointsAndFixesTests(TestCase):
    def setUp(self):
        self.patient_id = uuid.uuid4()
        self.charge = create_charge(
            patient_id=self.patient_id,
            source_type="APPOINTMENT",
            source_id=uuid.uuid4(),
            source_revision=1,
            amount_vnd=200000,
            state="OPEN",
            price_snapshot=[{"code": "EXAM", "name": "Khám", "amountVnd": 200000}],
        )

    def test_bi_003_patient_charges_scope_and_success(self):
        client = APIClient()
        ok = client.get(f"/api/v1/patients/{self.patient_id}/charges", **patient(self.patient_id))
        self.assertEqual(ok.status_code, 200)
        self.assertEqual(ok.json()["data"]["total"], 1)

        other_user_id = str(uuid.uuid4())
        IdentityAccessProjection.objects.create(user_id=other_user_id, status="ACTIVE", actor_type="PATIENT")
        now = datetime.now(dt_tz.utc)
        other_token = jwt.encode(
            {
                "iss": "umc-care-identity",
                "aud": "umc-care-services",
                "sub": other_user_id,
                "actorType": "PATIENT",
                "capabilities": [],
                "tokenVersion": 1,
                "iat": int(now.timestamp()),
                "exp": int((now + timedelta(minutes=15)).timestamp()),
            },
            _private_key(),
            algorithm="RS256",
        )
        other = client.get(
            f"/api/v1/patients/{self.patient_id}/charges",
            HTTP_AUTHORIZATION=f"Bearer {other_token}",
        )
        self.assertEqual(other.status_code, 403)

    def test_bi_005_counter_payment_and_bi_006_receipt_detail(self):
        client = APIClient()
        tx_id = f"CTR-{uuid.uuid4().hex[:8]}"
        res = client.post(
            "/api/v1/payments/counter",
            {
                "chargeId": str(self.charge.id),
                "transactionId": tx_id,
                "counterReference": "QUAY-01",
            },
            format="json",
            HTTP_IDEMPOTENCY_KEY=str(uuid.uuid4()),
            **cashier("BI-005"),
        )
        self.assertEqual(res.status_code, 202)
        payment = Payment.objects.get(transaction_id=tx_id)
        self.assertEqual(payment.method, "COUNTER")

        receipt = Receipt.objects.create(
            payment=payment,
            charge=self.charge,
            receipt_no="REC-CTR-1",
            amount_vnd=self.charge.amount_vnd,
        )
        rec_res = client.get(f"/api/v1/receipts/{receipt.id}", **patient(self.patient_id))
        self.assertEqual(rec_res.status_code, 200)
        self.assertEqual(rec_res.json()["data"]["receipt"]["receiptNo"], "REC-CTR-1")

    def test_bi_009_bi_014_refund_detail_and_queue_and_bi_010_report(self):
        refund = Refund.objects.create(
            charge=self.charge,
            cancellation_id=uuid.uuid4(),
            reason_code="PATIENT_CANCELLED",
            amount_vnd=200000,
            state="REQUESTED",
            version=1,
        )
        client = APIClient()
        queue_res = client.get("/api/v1/refunds", **cashier("BI-014"))
        self.assertEqual(queue_res.status_code, 200)
        self.assertEqual(queue_res.json()["data"]["total"], 1)

        detail_res = client.get(f"/api/v1/refunds/{refund.id}", **patient(self.patient_id))
        self.assertEqual(detail_res.status_code, 200)
        self.assertEqual(detail_res.json()["data"]["refund"]["id"], str(refund.id))

        today = timezone.now().date().isoformat()
        forbidden_report = client.get(
            f"/api/v1/admin/reports/summary?from={today}&to={today}",
            **cashier("BI-010"),
        )
        self.assertEqual(forbidden_report.status_code, 403)

        admin_report = client.get(
            f"/api/v1/admin/reports/summary?from={today}&to={today}",
            **bearer("STAFF", ["ADMIN"]),
        )
        self.assertEqual(admin_report.status_code, 200)
        self.assertIn("receivedVnd", admin_report.json()["data"])
        self.assertIn("refundedVnd", admin_report.json()["data"])

    def test_bi_008_rejects_bool_version_and_replays_idempotently(self):
        saga = create_saga(self.charge, state="SUCCEEDED", fence=1)
        Payment.objects.create(
            charge=self.charge,
            saga=saga,
            transaction_id=f"TX-{uuid.uuid4().hex[:8]}",
            state="SUCCEEDED",
            fence=1,
            paid_at=timezone.now(),
        )
        self.charge.state = "PAID"
        self.charge.save(update_fields=["state"])
        refund = Refund.objects.create(
            charge=self.charge,
            cancellation_id=uuid.uuid4(),
            reason_code="PATIENT_CANCELLED",
            amount_vnd=200000,
            state="REQUESTED",
            version=1,
        )
        client = APIClient()
        headers = with_lease(bearer("STAFF", ["CASHIER"]), "BI-008")
        url = f"/api/v1/refunds/{refund.id}/execute"

        bool_res = client.post(
            url,
            {"transactionId": "RF-1", "scenario": "SUCCESS", "expectedVersion": True},
            format="json",
            HTTP_IDEMPOTENCY_KEY=str(uuid.uuid4()),
            **headers,
        )
        self.assertEqual(bool_res.status_code, 400)

        idem_key = str(uuid.uuid4())
        payload = {"transactionId": "RF-FAIL-1", "scenario": "FAIL", "expectedVersion": 1}
        first = client.post(url, payload, format="json", HTTP_IDEMPOTENCY_KEY=idem_key, **headers)
        self.assertEqual(first.status_code, 200)
        self.assertEqual(first.json()["data"]["refund"]["state"], "FAILED")

        replay = client.post(url, payload, format="json", HTTP_IDEMPOTENCY_KEY=idem_key, **headers)
        self.assertEqual(replay.status_code, 200)
        self.assertEqual(replay.json()["data"]["refund"]["version"], 2)

        stale = client.post(
            url,
            payload,
            format="json",
            HTTP_IDEMPOTENCY_KEY=str(uuid.uuid4()),
            **headers,
        )
        self.assertEqual(stale.status_code, 409)
        self.assertEqual(stale.json()["error"]["code"], "CONCURRENT_MODIFICATION")

    def test_mark_in_doubt_updates_payment_and_allows_late_settlement_reserved(self):
        saga = create_saga(self.charge, state="REQUESTED")
        payment = Payment.objects.create(
            charge=self.charge,
            saga=saga,
            transaction_id=f"TX-{uuid.uuid4().hex[:8]}",
            state="PENDING",
            fence=0,
        )
        updated = mark_in_doubt(saga.deadline_at + timedelta(seconds=1))
        self.assertEqual(updated, 1)
        payment.refresh_from_db()
        saga.refresh_from_db()
        self.assertEqual(saga.state, "IN_DOUBT")
        self.assertEqual(payment.state, "IN_DOUBT")

        envelope = {
            "messageId": str(uuid.uuid4()),
            "messageKind": "EVENT",
            "messageType": "SettlementReserved",
            "schemaVersion": 1,
            "producer": "appointment",
            "aggregateId": str(saga.id),
            "aggregateVersion": 1,
            "correlationId": str(uuid.uuid4()),
            "causationId": None,
            "requestId": None,
            "occurredAt": timezone.now().isoformat(),
            "payload": {
                "settlementId": str(saga.id),
                "chargeId": str(self.charge.id),
                "sourceType": "APPOINTMENT",
                "sourceId": str(self.charge.source_id),
                "sourceRevision": 1,
                "state": "ACCEPTED",
                "fence": 1,
            },
        }
        self.assertEqual(apply_settlement_reserved(envelope), "APPLIED")
        payment.refresh_from_db()
        self.charge.refresh_from_db()
        self.assertEqual(payment.state, "SUCCEEDED")
        self.assertEqual(self.charge.state, "PAID")

    def test_bi_002_latest_payment_receipt_id_matches_payment(self):
        saga1 = create_saga(self.charge, state="SUCCEEDED", version=1, fence=1)
        p1 = Payment.objects.create(
            charge=self.charge, saga=saga1, transaction_id="TX-P1", state="SUCCEEDED", fence=1
        )
        Receipt.objects.create(payment=p1, charge=self.charge, receipt_no="REC-P1", amount_vnd=200000)

        saga2 = create_saga(self.charge, state="FAILED", version=2, fence=None)
        Payment.objects.create(
            charge=self.charge, saga=saga2, transaction_id="TX-P2", state="FAILED", fence=0
        )

        res = APIClient().get(f"/api/v1/charges/{self.charge.id}", **patient(self.patient_id))
        self.assertEqual(res.status_code, 200)
        data = res.json()["data"]
        self.assertIsNotNone(data["receiptId"])
        if data["latestPayment"]["transactionId"] == "TX-P2":
            self.assertIsNone(data["latestPayment"]["receiptId"])

    def test_health_ready_checks_database(self):
        client = APIClient()
        self.assertEqual(client.get("/health/ready").status_code, 200)
        with patch("app.api.view_health.connection.cursor", side_effect=OperationalError("db down")):
            down = client.get("/health/ready")
        self.assertEqual(down.status_code, 503)
        self.assertEqual(down.json()["database"], "UNAVAILABLE")
