import io
import json
import time
import uuid
from unittest.mock import patch

import jwt
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from django.core.management import call_command
from django.test import TestCase
from rest_framework.test import APIClient

from app.application.token_service import generate_access_token
from app.domain.models import IdentityOutbox, StaffCapability, User


class LeaseAndServiceCommandsTests(TestCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
        cls.private = key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption())
        cls.public = key.public_key().public_bytes(serialization.Encoding.PEM, serialization.PublicFormat.SubjectPublicKeyInfo)
        for name, value in (("get_private_key", cls.private), ("get_public_key", cls.public)):
            key_patch = patch("app.application.token_service." + name, return_value=value)
            key_patch.start()
            cls.addClassCleanup(key_patch.stop)

    def setUp(self):
        self.admin = User.objects.create(phone="0990011001", actor_type="STAFF", status="ACTIVE")
        StaffCapability.objects.create(user=self.admin, capability="ADMIN", enabled=True)
        self.staff = User.objects.create(phone="0990011002", actor_type="STAFF", status="ACTIVE")
        self.access = generate_access_token(str(self.admin.id), "STAFF", ["ADMIN"], 1)
        now = int(time.time())
        self.claims = dict(iss="umc-care-identity", aud="umc-care-services", sub=str(self.admin.id),
                           tokenType="LEASE", action="IA-012", tokenVersion=1, iat=now, exp=now + 30)

    def change_roles(self, claims):
        return APIClient().put(
            f"/api/v1/admin/staff/{self.staff.id}/roles",
            {"expectedVersion": 1, "capabilities": [{"capability": "CASHIER", "scopeKey": "GLOBAL", "enabled": True}]},
            format="json", HTTP_AUTHORIZATION="Bearer " + self.access,
            HTTP_X_AUTHORIZATION_LEASE=jwt.encode(claims, self.private, algorithm="RS256"),
            HTTP_IDEMPOTENCY_KEY=str(uuid.uuid4()),
        )

    def test_maximum_30_second_lease_is_accepted(self):
        self.assertEqual(self.change_roles(self.claims).status_code, 200)

    def test_overlong_missing_and_malformed_claims_are_rejected(self):
        invalid = [{**self.claims, "exp": self.claims["iat"] + seconds} for seconds in (31, 900)]
        invalid.extend({key: value for key, value in self.claims.items() if key != missing}
                       for missing in ("iat", "exp", "sub", "action", "tokenType", "tokenVersion"))
        invalid.extend({**self.claims, key: value} for key, value in (
            ("iat", True), ("iat", {}), ("iat", str(self.claims["iat"])), ("iat", self.claims["iat"] + 60),
            ("exp", True), ("exp", self.claims["iat"]), ("exp", self.claims["exp"] + 0.5),
            ("tokenVersion", True), ("tokenVersion", "1"), ("tokenVersion", 0),
            ("tokenVersion", 2), ("sub", str(uuid.uuid4())), ("action", "BI-007"), ("tokenType", "ACCESS"),
        ))
        for claims in invalid:
            with self.subTest(claims=claims):
                self.assertIn(self.change_roles(claims).status_code, (401, 403))
        self.assertFalse(StaffCapability.objects.filter(user=self.staff).exists())

    def test_expired_lease_preserves_canonical_error(self):
        claims = {**self.claims, "iat": self.claims["iat"] - 40, "exp": self.claims["iat"] - 10}
        response = self.change_roles(claims)
        self.assertEqual(response.status_code, 401)
        self.assertEqual(response.data["error"]["code"], "AUTHZ_LEASE_EXPIRED")

    def test_service_command_issues_separate_scoped_credentials_without_user(self):
        user_count = User.objects.count()
        for owner in ("appointment", "diagnostic", "pharmacy"):
            output = io.StringIO()
            call_command("issue_refund_service_token", owner, stdout=output)
            credentials = json.loads(output.getvalue())
            decode = lambda token: jwt.decode(token, self.public, algorithms=["RS256"],
                                              issuer="umc-care-identity", audience="umc-care-services")
            service = decode(credentials["serviceToken"])
            lease = decode(credentials["authorizationLease"])
            self.assertEqual(service["sub"], str(uuid.uuid5(uuid.NAMESPACE_URL, "umc-care:service:" + owner)))
            self.assertEqual((service["tokenType"], service["actorType"], service["serviceName"], service["scope"]),
                             ("SERVICE", "SERVICE", owner, ["BI-007"]))
            self.assertEqual(service["exp"] - service["iat"], 300)
            self.assertEqual((lease["tokenType"], lease["action"], lease["sub"], lease["tokenVersion"]),
                             ("LEASE", "BI-007", service["sub"], service["tokenVersion"]))
            self.assertEqual(lease["exp"] - lease["iat"], 30)
        self.assertEqual(User.objects.count(), user_count)

    def test_bootstrap_versions_current_users_and_queues_minimal_events(self):
        before = {user.id: (user.access_version, user.token_version) for user in User.objects.all()}
        initial = IdentityOutbox.objects.count()
        call_command("republish_identity_access", stdout=io.StringIO())
        self.assertEqual(IdentityOutbox.objects.count(), initial + len(before))
        for user in User.objects.all():
            self.assertEqual((user.access_version, user.token_version), (before[user.id][0] + 1, before[user.id][1]))
            event = IdentityOutbox.objects.get(aggregate_id=user.id, version=user.access_version).envelope
            self.assertEqual(event["aggregateVersion"], event["payload"]["version"])
            self.assertFalse({"password", "password_hash", "otpCode"} & set(event["payload"]))

    def test_bootstrap_outbox_failure_rolls_back_user_version(self):
        before = list(User.objects.order_by("id").values_list("id", "access_version"))
        with patch("app.application.access_events.IdentityOutbox.objects.get_or_create", side_effect=RuntimeError("outbox failure")):
            with self.assertRaises(RuntimeError):
                call_command("republish_identity_access", stdout=io.StringIO())
        self.assertEqual(list(User.objects.order_by("id").values_list("id", "access_version")), before)
