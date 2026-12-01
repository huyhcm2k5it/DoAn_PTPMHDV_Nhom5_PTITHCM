"""Tests for Notification HTTP validation, 3NF mark-read with real JWT, and health readiness."""

import os
import tempfile
import uuid
from datetime import datetime, timedelta, timezone as dt_tz
from pathlib import Path
from unittest.mock import patch

import jwt
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from django.db import OperationalError
from django.test import TestCase
from rest_framework.test import APIClient

from app.domain.models import IdentityAccessProjection, Notification, ReceivedMessage


class NotificationApiAndHealthTests(TestCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
        cls.private_pem = key.private_bytes(
            serialization.Encoding.PEM,
            serialization.PrivateFormat.PKCS8,
            serialization.NoEncryption(),
        )
        public_pem = key.public_key().public_bytes(
            serialization.Encoding.PEM,
            serialization.PublicFormat.SubjectPublicKeyInfo,
        )
        cls.pub_path = Path(tempfile.gettempdir()) / f"umc-notification-test-jwt-{os.getpid()}.pem"
        cls.pub_path.write_bytes(public_pem)
        os.environ["JWT_PUBLIC_KEY_PATH"] = str(cls.pub_path)

    def _bearer_for(self, user_id):
        IdentityAccessProjection.objects.update_or_create(
            user_id=user_id,
            defaults={
                "status": "ACTIVE",
                "actor_type": "PATIENT",
                "capabilities": [],
                "token_version": 1,
                "phone_verified": True,
                "version": 1,
                "body_hash": f"hash-{user_id}",
            },
        )
        now = datetime.now(dt_tz.utc)
        token = jwt.encode(
            {
                "iss": "umc-care-identity",
                "aud": "umc-care-services",
                "sub": str(user_id),
                "actorType": "PATIENT",
                "tokenType": "ACCESS",
                "capabilities": [],
                "tokenVersion": 1,
                "iat": int(now.timestamp()),
                "exp": int((now + timedelta(minutes=15)).timestamp()),
            },
            self.private_pem,
            algorithm="RS256",
        )
        return {"HTTP_AUTHORIZATION": f"Bearer {token}"}

    def test_no_001_query_validation(self):
        user_id = uuid.uuid4()
        headers = self._bearer_for(user_id)
        client = APIClient()

        self.assertEqual(client.get("/api/v1/notifications?page=0", **headers).status_code, 400)
        self.assertEqual(client.get("/api/v1/notifications?limit=101", **headers).status_code, 400)
        self.assertEqual(client.get("/api/v1/notifications?unreadOnly=maybe", **headers).status_code, 400)

    def test_no_002_missing_idempotency_and_mark_read_3nf_with_real_jwt(self):
        user_id = uuid.uuid4()
        headers = self._bearer_for(user_id)
        received = ReceivedMessage.objects.create(
            message_id=uuid.uuid4(),
            payload_hash="test-hash",
            source_aggregate_id=uuid.uuid4(),
            source_version=1,
        )
        notif = Notification.objects.create(
            recipient_user_id=user_id,
            event=received,
            kind="BILLING",
            subject_ref=uuid.uuid4(),
            message_code="BILLING_STATUS_CHANGED",
        )
        client = APIClient()
        url = f"/api/v1/notifications/{notif.id}/read"

        missing = client.patch(url, {}, format="json", **headers)
        self.assertEqual(missing.status_code, 400)

        first = client.patch(url, {}, format="json", HTTP_IDEMPOTENCY_KEY=str(uuid.uuid4()), **headers)
        self.assertEqual(first.status_code, 200)
        read_at_1 = first.json()["data"]["readAt"]
        self.assertIsNotNone(read_at_1)

        repeat = client.patch(url, {}, format="json", HTTP_IDEMPOTENCY_KEY=str(uuid.uuid4()), **headers)
        self.assertEqual(repeat.status_code, 200)
        self.assertEqual(repeat.json()["data"]["readAt"], read_at_1)

    def test_health_ready_checks_database(self):
        client = APIClient()
        self.assertEqual(client.get("/health/ready").status_code, 200)
        with patch("app.api.view_health.connection.cursor", side_effect=OperationalError("db down")):
            down = client.get("/health/ready")
        self.assertEqual(down.status_code, 503)
        self.assertEqual(down.json()["database"], "UNAVAILABLE")
