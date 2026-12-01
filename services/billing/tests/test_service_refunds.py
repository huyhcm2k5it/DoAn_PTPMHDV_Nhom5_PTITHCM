import time
import uuid

import jwt
from cryptography.hazmat.primitives.asymmetric import rsa
from django.test import TestCase
from rest_framework.test import APIClient

from app.domain.models import CancellationEvidence, Refund
from tests.fixtures import create_charge
from tests.test_billing import _private_key


def service_headers(owner="appointment", *, changes=None, lease_changes=None, lease=True, key=None):
    now = int(time.time())
    subject = str(uuid.uuid5(uuid.NAMESPACE_URL, "umc-care:service:" + owner))
    claims = dict(iss="umc-care-identity", aud="umc-care-services", sub=subject, actorType="SERVICE",
                  tokenType="SERVICE", serviceName=owner, scope=["BI-007"], tokenVersion=1, iat=now, exp=now + 300)
    claims.update(changes or {})
    headers = {"HTTP_AUTHORIZATION": "Bearer " + jwt.encode(claims, key or _private_key(), algorithm="RS256")}
    if lease:
        proof = dict(iss="umc-care-identity", aud="umc-care-services", sub=subject, tokenType="LEASE",
                     action="BI-007", tokenVersion=1, iat=now, exp=now + 30)
        proof.update(lease_changes or {})
        headers["HTTP_X_AUTHORIZATION_LEASE"] = jwt.encode(proof, _private_key(), algorithm="RS256")
    return headers


class ServiceRefundTests(TestCase):
    def setUp(self):
        self.charge = create_charge(patient_id=uuid.uuid4(), source_type="APPOINTMENT", source_id=uuid.uuid4(),
                                    amount_vnd=1000, state="PAID")
        self.evidence = CancellationEvidence.objects.create(
            cancellation_id=uuid.uuid4(), source_type="APPOINTMENT", source_id=self.charge.source_id,
            source_revision=1, source_version=2, body_hash="test",
        )
        self.body = dict(chargeId=str(self.charge.id), sourceId=str(self.evidence.cancellation_id),
                         reasonCode="CANCELLED", amountVnd=1000)
        self.client = APIClient()

    def post(self, headers, key=None):
        return self.client.post("/api/v1/refunds", self.body, format="json",
                                HTTP_IDEMPOTENCY_KEY=key or str(uuid.uuid4()), **headers)

    def test_matching_service_creates_and_replays_one_refund(self):
        key = str(uuid.uuid4())
        first = self.post(service_headers(), key)
        self.assertEqual(first.status_code, 201, first.data)
        replay = self.post(service_headers(), key)
        self.assertEqual(replay.status_code, 201)
        self.assertEqual(first.data["data"], replay.data["data"])
        self.assertEqual(Refund.objects.count(), 1)

    def test_all_three_owners_can_refund_only_their_source(self):
        for owner, source in (("diagnostic", "LAB_ORDER"), ("pharmacy", "MED_HOLD")):
            charge = create_charge(patient_id=uuid.uuid4(), source_type=source, source_id=uuid.uuid4(), amount_vnd=1000, state="PAID")
            evidence = CancellationEvidence.objects.create(cancellation_id=uuid.uuid4(), source_type=source,
                source_id=charge.source_id, source_revision=1, source_version=2, body_hash="test")
            self.body.update(chargeId=str(charge.id), sourceId=str(evidence.cancellation_id))
            self.assertEqual(self.post(service_headers(owner)).status_code, 201)
        self.assertEqual(Refund.objects.count(), 2)

    def test_other_owner_or_unverified_cancellation_is_denied(self):
        self.assertEqual(self.post(service_headers("diagnostic")).status_code, 403)
        self.body["sourceId"] = str(uuid.uuid4())
        missing = self.post(service_headers())
        self.assertEqual(missing.status_code, 409)
        self.assertEqual(missing.data["error"]["code"], "CANCELLATION_EVIDENCE_REQUIRED")
        self.body["sourceId"] = str(self.evidence.cancellation_id)
        CancellationEvidence.objects.filter(pk=self.evidence.pk).update(source_revision=2)
        self.assertEqual(self.post(service_headers()).status_code, 409)
        self.assertFalse(Refund.objects.exists())

    def test_invalid_service_claims_and_signature_are_rejected(self):
        now = int(time.time())
        for changes in ({"scope": []}, {"scope": ["BI-008"]}, {"sub": str(uuid.uuid4())},
                        {"serviceName": "identity"}, {"actorType": "STAFF"}, {"tokenType": "ACCESS"},
                        {"tokenVersion": True}, {"tokenVersion": 0}, {"iat": None}, {"iat": {}},
                        {"iat": now, "exp": now + 301}, {"exp": now - 1}, {"iat": now + 60}, {"aud": "other-service"}):
            with self.subTest(changes=changes):
                self.assertEqual(self.post(service_headers(changes=changes)).status_code, 401)
        wrong_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
        self.assertEqual(self.post(service_headers(key=wrong_key)).status_code, 401)
        self.assertFalse(Refund.objects.exists())

    def test_separate_fresh_lease_is_required(self):
        self.assertEqual(self.post(service_headers(lease=False)).status_code, 403)
        for change in ({"sub": str(uuid.uuid4())}, {"tokenVersion": 2}, {"tokenVersion": True},
                       {"action": "BI-008"}, {"exp": int(time.time()) + 900}):
            self.assertEqual(self.post(service_headers(lease_changes=change)).status_code, 403)
        now = int(time.time())
        response = self.post(service_headers(lease_changes={"iat": now - 40, "exp": now - 10}))
        self.assertEqual(response.status_code, 401)
        self.assertEqual(response.data["error"]["code"], "AUTHZ_LEASE_EXPIRED")

    def test_service_token_cannot_access_other_apis(self):
        headers = service_headers()
        for url in ("/api/v1/charges", "/api/v1/refunds", f"/api/v1/charges/{self.charge.id}",
                    "/api/v1/admin/reports/summary?from=2026-01-01&to=2027-01-01"):
            self.assertEqual(self.client.get(url, **headers).status_code, 401)
        self.assertEqual(self.client.post("/api/v1/payments/counter", {}, format="json", **headers).status_code, 401)
