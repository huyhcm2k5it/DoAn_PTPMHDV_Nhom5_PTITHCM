"""Tests for Identity security fixes, lease enforcement, and admin/auth endpoints."""

import uuid
from datetime import datetime, timedelta, timezone as dt_tz
from unittest.mock import patch

import jwt
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from django.db import OperationalError
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from app.application.token_service import generate_access_token, generate_authorization_lease
from app.domain.models import AuditEvent, OtpRequest, Session, StaffCapability, User


class IdentitySecurityAndAdminTests(TestCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
        cls.private_pem = key.private_bytes(
            serialization.Encoding.PEM,
            serialization.PrivateFormat.PKCS8,
            serialization.NoEncryption(),
        )
        cls.public_pem = key.public_key().public_bytes(
            serialization.Encoding.PEM,
            serialization.PublicFormat.SubjectPublicKeyInfo,
        )
        for name, value in [("get_private_key", cls.private_pem), ("get_public_key", cls.public_pem)]:
            key_patch = patch("app.application.token_service." + name, return_value=value)
            key_patch.start()
            cls.addClassCleanup(key_patch.stop)

    def _create_user(self, phone, actor_type="PATIENT", status="ACTIVE", password="Password123!"):
        user = User(phone=phone, email=f"{phone}@example.com", actor_type=actor_type, status=status)
        user.set_password(password)
        user.save()
        return user

    def _auth_header(self, user, capabilities=()):
        token = generate_access_token(
            str(user.id), user.actor_type, list(capabilities), user.token_version
        )
        return {"HTTP_AUTHORIZATION": f"Bearer {token}"}

    def test_reset_otp_verify_preserves_code_for_password_reset(self):
        user = self._create_user("0911000001", actor_type="PATIENT", password="OldPassword1!")
        otp = OtpRequest(
            user=user,
            phone=user.phone,
            email=user.email,
            purpose="RESET",
            expires_at=timezone.now() + timedelta(minutes=5),
        )
        otp.set_code("654321")
        otp.save()

        client = APIClient()
        verify_res = client.post(
            "/api/v1/auth/otp/verify",
            {"phone": user.phone, "purpose": "RESET", "otpCode": "654321"},
            format="json",
        )
        self.assertEqual(verify_res.status_code, 200)
        otp.refresh_from_db()
        self.assertIsNone(otp.used_at)

        reset_res = client.post(
            "/api/v1/auth/password/reset",
            {"phone": user.phone, "otpCode": "654321", "newPassword": "NewPassword1!"},
            format="json",
        )
        self.assertEqual(reset_res.status_code, 200)
        self.assertTrue(reset_res.json()["data"]["changed"])

        otp.refresh_from_db()
        self.assertIsNotNone(otp.used_at)
        user.refresh_from_db()
        self.assertEqual(user.token_version, 2)
        self.assertTrue(user.check_password("NewPassword1!"))

        reuse_res = client.post(
            "/api/v1/auth/password/reset",
            {"phone": user.phone, "otpCode": "654321", "newPassword": "AnotherPassword1!"},
            format="json",
        )
        self.assertEqual(reuse_res.status_code, 409)
        self.assertEqual(reuse_res.json()["error"]["code"], "OTP_ALREADY_USED")

    def test_refresh_token_rotates_and_rejects_replay(self):
        user = self._create_user("0911000002", password="Password123!")
        client = APIClient()
        login_res = client.post(
            "/api/v1/auth/login",
            {"phone": user.phone, "password": "Password123!"},
            format="json",
        )
        self.assertEqual(login_res.status_code, 200)
        refresh_1 = login_res.json()["data"]["refreshToken"]

        refresh_res = client.post("/api/v1/auth/refresh", {"refreshToken": refresh_1}, format="json")
        self.assertEqual(refresh_res.status_code, 200)
        refresh_2 = refresh_res.json()["data"]["refreshToken"]
        self.assertNotEqual(refresh_1, refresh_2)

        replay_res = client.post("/api/v1/auth/refresh", {"refreshToken": refresh_1}, format="json")
        self.assertEqual(replay_res.status_code, 401)

    def test_logout_validates_body_revokes_session_and_bumps_token_version(self):
        user = self._create_user("0911000003", password="Password123!")
        client = APIClient()
        login_res = client.post(
            "/api/v1/auth/login",
            {"phone": user.phone, "password": "Password123!"},
            format="json",
        )
        access_token = login_res.json()["data"]["accessToken"]
        refresh_token = login_res.json()["data"]["refreshToken"]
        headers = {"HTTP_AUTHORIZATION": f"Bearer {access_token}"}

        bad_res = client.post("/api/v1/auth/logout", {}, format="json", **headers)
        self.assertEqual(bad_res.status_code, 400)
        self.assertIn("correlationId", bad_res.json()["meta"])

        logout_res = client.post(
            "/api/v1/auth/logout", {"refreshToken": refresh_token}, format="json", **headers
        )
        self.assertEqual(logout_res.status_code, 200)
        self.assertTrue(logout_res.json()["data"]["revoked"])

        user.refresh_from_db()
        self.assertEqual(user.token_version, 2)
        self.assertTrue(AuditEvent.objects.filter(actor_user_id=user.id, action="AUTH_LOGOUT").exists())

        session_res = client.get("/api/v1/auth/session", **headers)
        self.assertEqual(session_res.status_code, 401)

    def test_change_password_bumps_token_version_and_hides_jwt_error_details(self):
        user = self._create_user("0911000004", password="OldPassword1!")
        client = APIClient()
        headers = self._auth_header(user)

        bad_jwt_res = client.put(
            "/api/v1/auth/password",
            {"currentPassword": "OldPassword1!", "newPassword": "NewPassword1!"},
            format="json",
            HTTP_AUTHORIZATION="Bearer not-a-jwt-token",
        )
        self.assertEqual(bad_jwt_res.status_code, 401)
        self.assertNotIn("segments", bad_jwt_res.json()["error"]["message"].lower())

        wrong_pw_res = client.put(
            "/api/v1/auth/password",
            {"currentPassword": "WrongPassword1!", "newPassword": "NewPassword1!"},
            format="json",
            **headers,
        )
        self.assertEqual(wrong_pw_res.status_code, 409)
        self.assertEqual(wrong_pw_res.json()["error"]["code"], "CURRENT_PASSWORD_MISMATCH")

        ok_res = client.put(
            "/api/v1/auth/password",
            {"currentPassword": "OldPassword1!", "newPassword": "NewPassword1!"},
            format="json",
            **headers,
        )
        self.assertEqual(ok_res.status_code, 200)
        user.refresh_from_db()
        self.assertEqual(user.token_version, 2)

    def test_staff_list_and_audit_list_permissions(self):
        admin = self._create_user("0911000005", actor_type="STAFF")
        StaffCapability.objects.create(user=admin, capability="ADMIN", scope_key="GLOBAL", enabled=True)
        patient = self._create_user("0911000006", actor_type="PATIENT")
        # Even if a non-STAFF row somehow had a capability row, actor_type check blocks it.
        StaffCapability.objects.create(user=patient, capability="ADMIN", scope_key="GLOBAL", enabled=True)

        client = APIClient()
        self.assertEqual(client.get("/api/v1/admin/staff", **self._auth_header(patient)).status_code, 403)
        self.assertEqual(client.get("/api/v1/admin/audit", **self._auth_header(patient)).status_code, 403)

        staff_res = client.get("/api/v1/admin/staff", **self._auth_header(admin, ["ADMIN"]))
        self.assertEqual(staff_res.status_code, 200)
        self.assertGreaterEqual(staff_res.json()["data"]["total"], 1)

        audit_res = client.get("/api/v1/admin/audit", **self._auth_header(admin, ["ADMIN"]))
        self.assertEqual(audit_res.status_code, 200)
        self.assertIn("items", audit_res.json()["data"])

    def test_ia_012_requires_lease_validates_enum_checks_active_admin_and_bumps_token_version(self):
        # Remove seeded admins so LAST_ADMIN_REQUIRED test is deterministic.
        StaffCapability.objects.filter(capability="ADMIN").update(enabled=False)

        admin = self._create_user("0911000007", actor_type="STAFF")
        StaffCapability.objects.create(user=admin, capability="ADMIN", scope_key="GLOBAL", enabled=True)
        blocked_admin = self._create_user("0911000008", actor_type="STAFF", status="BLOCKED")
        StaffCapability.objects.create(user=blocked_admin, capability="ADMIN", scope_key="GLOBAL", enabled=True)
        target_staff = self._create_user("0911000009", actor_type="STAFF")

        client = APIClient()
        admin_headers = self._auth_header(admin, ["ADMIN"])
        url = f"/api/v1/admin/staff/{target_staff.id}/roles"
        body = {
            "expectedVersion": 1,
            "capabilities": [{"capability": "CASHIER", "scopeKey": "GLOBAL", "enabled": True}],
        }

        # Missing lease -> 403 AUTHZ_LEASE_REQUIRED
        missing_lease = client.put(url, body, format="json", HTTP_IDEMPOTENCY_KEY=str(uuid.uuid4()), **admin_headers)
        self.assertEqual(missing_lease.status_code, 403)
        self.assertEqual(missing_lease.json()["error"]["code"], "AUTHZ_LEASE_REQUIRED")

        # Expired lease -> 401 AUTHZ_LEASE_EXPIRED
        now = int(datetime.now(dt_tz.utc).timestamp())
        expired_lease = jwt.encode(
            {
                "iss": "umc-care-identity",
                "aud": "umc-care-services",
                "sub": str(admin.id),
                "action": "IA-012",
                "tokenType": "LEASE",
                "tokenVersion": admin.token_version,
                "iat": now - 60,
                "exp": now - 5,
            },
            self.private_pem,
            algorithm="RS256",
        )
        expired_res = client.put(
            url,
            body,
            format="json",
            HTTP_IDEMPOTENCY_KEY=str(uuid.uuid4()),
            HTTP_X_AUTHORIZATION_LEASE=expired_lease,
            **admin_headers,
        )
        self.assertEqual(expired_res.status_code, 401)
        self.assertEqual(expired_res.json()["error"]["code"], "AUTHZ_LEASE_EXPIRED")

        # Wrong action lease -> 403 AUTHZ_LEASE_INVALID
        wrong_lease = generate_authorization_lease(str(admin.id), "CA-004", admin.token_version)
        wrong_res = client.put(
            url,
            body,
            format="json",
            HTTP_IDEMPOTENCY_KEY=str(uuid.uuid4()),
            HTTP_X_AUTHORIZATION_LEASE=wrong_lease,
            **admin_headers,
        )
        self.assertEqual(wrong_res.status_code, 403)
        self.assertEqual(wrong_res.json()["error"]["code"], "AUTHZ_LEASE_INVALID")

        valid_lease = generate_authorization_lease(str(admin.id), "IA-012", admin.token_version)

        # Unknown capability enum -> 400 VALIDATION_ERROR
        bad_cap_res = client.put(
            url,
            {"expectedVersion": 1, "capabilities": [{"capability": "SUPERUSER", "scopeKey": "GLOBAL", "enabled": True}]},
            format="json",
            HTTP_IDEMPOTENCY_KEY=str(uuid.uuid4()),
            HTTP_X_AUTHORIZATION_LEASE=valid_lease,
            **admin_headers,
        )
        self.assertEqual(bad_cap_res.status_code, 400)

        # Revoking last ACTIVE admin must be rejected even when a BLOCKED admin has ADMIN cap
        last_admin_res = client.put(
            f"/api/v1/admin/staff/{admin.id}/roles",
            {"expectedVersion": 1, "capabilities": [{"capability": "ADMIN", "scopeKey": "GLOBAL", "enabled": False}]},
            format="json",
            HTTP_IDEMPOTENCY_KEY=str(uuid.uuid4()),
            HTTP_X_AUTHORIZATION_LEASE=valid_lease,
            **admin_headers,
        )
        self.assertEqual(last_admin_res.status_code, 409)
        self.assertEqual(last_admin_res.json()["error"]["code"], "LAST_ADMIN_REQUIRED")

        # Valid update bumps version + token_version, sets assigned_by, and replays idempotently
        idem_key = str(uuid.uuid4())
        ok_res = client.put(
            url,
            body,
            format="json",
            HTTP_IDEMPOTENCY_KEY=idem_key,
            HTTP_X_AUTHORIZATION_LEASE=valid_lease,
            **admin_headers,
        )
        self.assertEqual(ok_res.status_code, 200)
        self.assertEqual(ok_res.json()["data"]["version"], 2)
        target_staff.refresh_from_db()
        self.assertEqual(target_staff.token_version, 2)
        cap_row = StaffCapability.objects.get(user=target_staff, capability="CASHIER")
        self.assertEqual(cap_row.assigned_by_id, admin.id)

        replay_res = client.put(
            url,
            body,
            format="json",
            HTTP_IDEMPOTENCY_KEY=idem_key,
            HTTP_X_AUTHORIZATION_LEASE=valid_lease,
            **admin_headers,
        )
        self.assertEqual(replay_res.status_code, 200)

        conflict_res = client.put(
            url,
            {"expectedVersion": 2, "capabilities": [{"capability": "RECEPTION", "scopeKey": "GLOBAL", "enabled": True}]},
            format="json",
            HTTP_IDEMPOTENCY_KEY=idem_key,
            HTTP_X_AUTHORIZATION_LEASE=valid_lease,
            **admin_headers,
        )
        self.assertEqual(conflict_res.status_code, 409)
        self.assertEqual(conflict_res.json()["error"]["code"], "IDEMPOTENCY_KEY_REUSED")

    def test_ap_017_lease_allowed_for_doctor(self):
        doctor = self._create_user("0911000010", actor_type="DOCTOR")
        res = APIClient().get("/api/v1/auth/session", {"action": "AP-017"}, **self._auth_header(doctor))
        self.assertEqual(res.status_code, 200)
        self.assertIsNotNone(res.json()["data"]["authorizationLease"])

    def test_health_ready_checks_database(self):
        client = APIClient()
        ok = client.get("/health/ready")
        self.assertEqual(ok.status_code, 200)
        with patch("app.api.view_health.connection.cursor", side_effect=OperationalError("db down")):
            down = client.get("/health/ready")
        self.assertEqual(down.status_code, 503)
        self.assertEqual(down.json()["database"], "UNAVAILABLE")
