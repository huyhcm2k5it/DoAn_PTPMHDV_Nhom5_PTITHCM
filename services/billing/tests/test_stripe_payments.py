import json
import uuid
from datetime import timedelta
from unittest.mock import patch

import stripe
from django.test import override_settings
from django.utils import timezone
from rest_framework import status
from rest_framework.test import APITestCase

from app.domain.models import BillingEventOutbox, IdempotencyRecord, Payment, SettlementSaga
from tests.fixtures import create_charge, create_saga
from tests.test_billing import bearer, patient, with_lease


@override_settings(
    STRIPE_SECRET_KEY="sk_test_mock_secret",
    STRIPE_WEBHOOK_SECRET="whsec_mock_secret",
    STRIPE_SUCCESS_URL="http://localhost:5173/billing/return?status=success",
    STRIPE_CANCEL_URL="http://localhost:5173/billing/return?status=cancel",
)
class StripePaymentTests(APITestCase):
    def setUp(self):
        self.patient_id = uuid.uuid4()
        self.appointment_id = uuid.uuid4()
        self.charge = create_charge(
            patient_id=self.patient_id,
            source_type="APPOINTMENT",
            source_id=self.appointment_id,
            source_revision=1,
            amount_vnd=175000,
            state="OPEN",
        )

    def test_checkout_session_requires_patient_lease_and_creates_vnd_session(self):
        # Thiếu lease BI-004 -> 403
        no_lease = bearer("PATIENT", [])
        res_no_lease = self.client.post(
            "/api/v1/payments/stripe/checkout-session",
            data={"chargeId": str(self.charge.id)},
            format="json",
            HTTP_IDEMPOTENCY_KEY="idem-no-lease",
            **no_lease,
        )
        self.assertEqual(res_no_lease.status_code, status.HTTP_403_FORBIDDEN)

        # Sai actor -> 403
        cashier_headers = with_lease(bearer("STAFF", ["CASHIER"]), "BI-004")
        res_staff = self.client.post(
            "/api/v1/payments/stripe/checkout-session",
            data={"chargeId": str(self.charge.id)},
            format="json",
            HTTP_IDEMPOTENCY_KEY="idem-staff",
            **cashier_headers,
        )
        self.assertEqual(res_staff.status_code, status.HTTP_403_FORBIDDEN)

        # Đúng PATIENT + lease + Idempotency-Key -> tạo session VND zero-decimal
        headers = patient(self.patient_id)
        with patch("app.api.view_stripe.stripe.checkout.Session.create") as mock_create:
            mock_create.return_value = {
                "id": "cs_test_123",
                "url": "https://checkout.stripe.com/c/pay/cs_test_123",
            }
            res = self.client.post(
                "/api/v1/payments/stripe/checkout-session",
                data={"chargeId": str(self.charge.id)},
                format="json",
                HTTP_IDEMPOTENCY_KEY="idem-ok-1",
                **headers,
            )

        self.assertEqual(res.status_code, status.HTTP_200_OK)
        body = res.json()["data"]
        self.assertEqual(body["sessionId"], "cs_test_123")
        self.assertEqual(body["checkoutUrl"], "https://checkout.stripe.com/c/pay/cs_test_123")
        self.assertEqual(body["amountVnd"], 175000)
        self.assertEqual(body["currency"], "vnd")

        kwargs = mock_create.call_args.kwargs
        self.assertEqual(kwargs["line_items"][0]["price_data"]["currency"], "vnd")
        self.assertEqual(kwargs["line_items"][0]["price_data"]["unit_amount"], 175000)
        self.assertEqual(kwargs["metadata"]["chargeId"], str(self.charge.id))
        self.assertIn("session_id={CHECKOUT_SESSION_ID}", kwargs["success_url"])
        self.assertIn(f"chargeId={self.charge.id}", kwargs["success_url"])
        self.assertIn(f"chargeId={self.charge.id}", kwargs["cancel_url"])

    def test_checkout_session_blocks_non_payable_charge(self):
        create_saga(self.charge, state="REQUESTED", version=1)
        headers = patient(self.patient_id)
        res = self.client.post(
            "/api/v1/payments/stripe/checkout-session",
            data={"chargeId": str(self.charge.id)},
            format="json",
            HTTP_IDEMPOTENCY_KEY="idem-locked",
            **headers,
        )
        self.assertEqual(res.status_code, status.HTTP_409_CONFLICT)
        self.assertEqual(res.json()["error"]["code"], "CHARGE_NOT_PAYABLE")

    def test_confirm_and_webhook_are_mutually_idempotent(self):
        headers = patient(self.patient_id)
        stripe_session = {
            "id": "cs_test_paid_1",
            "payment_status": "paid",
            "payment_intent": "pi_test_999",
            "client_reference_id": str(self.charge.id),
            "metadata": {"chargeId": str(self.charge.id)},
        }

        with patch("app.api.view_stripe.stripe.checkout.Session.retrieve", return_value=stripe_session):
            res_confirm = self.client.post(
                "/api/v1/payments/stripe/confirm",
                data={"sessionId": "cs_test_paid_1"},
                format="json",
                **headers,
            )
            res_confirm_repeat = self.client.post(
                "/api/v1/payments/stripe/confirm",
                data={"sessionId": "cs_test_paid_1"},
                format="json",
                **headers,
            )

        self.assertEqual(res_confirm.status_code, status.HTTP_202_ACCEPTED)
        self.assertEqual(res_confirm_repeat.status_code, status.HTTP_202_ACCEPTED)
        self.assertEqual(
            res_confirm.json()["data"]["paymentId"],
            res_confirm_repeat.json()["data"]["paymentId"],
        )
        self.assertEqual(Payment.objects.filter(charge=self.charge).count(), 1)
        self.assertEqual(SettlementSaga.objects.filter(charge=self.charge).count(), 1)

        payment = Payment.objects.get(charge=self.charge)
        self.assertEqual(payment.method, "STRIPE")
        self.assertEqual(payment.state, "PENDING")
        self.assertEqual(payment.transaction_id, "stripe:pi_test_999")
        self.assertLessEqual(len(payment.transaction_id), 100)
        idem_rec = IdempotencyRecord.objects.get(scope=f"STRIPE:{self.charge.id.hex}")
        self.assertLessEqual(len(idem_rec.scope), 40)
        self.assertLessEqual(len(idem_rec.key), 100)
        self.assertTrue(
            BillingEventOutbox.objects.filter(event_type="ReserveSettlement").exists()
        )

        # Webhook bắn trùng sau khi đã confirm -> không tạo Payment/Saga mới
        event = {"type": "checkout.session.completed", "data": {"object": stripe_session}}
        with patch("app.api.view_stripe.stripe.Webhook.construct_event", return_value=event):
            res_hook = self.client.post(
                "/api/v1/payments/stripe/webhook",
                data=json.dumps(event),
                content_type="application/json",
                HTTP_STRIPE_SIGNATURE="t=1,v1=sig",
            )
        self.assertEqual(res_hook.status_code, status.HTTP_200_OK)
        self.assertEqual(Payment.objects.filter(charge=self.charge).count(), 1)
        self.assertEqual(SettlementSaga.objects.filter(charge=self.charge).count(), 1)

    def test_confirm_rejects_unpaid_session(self):
        headers = patient(self.patient_id)
        stripe_session = {
            "id": "cs_test_unpaid",
            "payment_status": "unpaid",
            "metadata": {"chargeId": str(self.charge.id)},
        }
        with patch("app.api.view_stripe.stripe.checkout.Session.retrieve", return_value=stripe_session):
            res = self.client.post(
                "/api/v1/payments/stripe/confirm",
                data={"sessionId": "cs_test_unpaid"},
                format="json",
                **headers,
            )
        self.assertEqual(res.status_code, status.HTTP_409_CONFLICT)
        self.assertEqual(res.json()["error"]["code"], "PAYMENT_NOT_COMPLETED")

    def test_webhook_first_then_confirm_replays_same_payment(self):
        stripe_session = {
            "id": "cs_test_hook_first",
            "payment_status": "paid",
            "payment_intent": "pi_hook_first",
            "metadata": {"chargeId": str(self.charge.id)},
        }
        event = {"type": "checkout.session.completed", "data": {"object": stripe_session}}
        with patch("app.api.view_stripe.stripe.Webhook.construct_event", return_value=event):
            res_hook = self.client.post(
                "/api/v1/payments/stripe/webhook",
                data=json.dumps(event),
                content_type="application/json",
                HTTP_STRIPE_SIGNATURE="t=1,v1=sig",
            )
        self.assertEqual(res_hook.status_code, status.HTTP_200_OK)
        self.assertEqual(Payment.objects.filter(charge=self.charge).count(), 1)

        headers = patient(self.patient_id)
        with patch("app.api.view_stripe.stripe.checkout.Session.retrieve", return_value=stripe_session):
            res_confirm = self.client.post(
                "/api/v1/payments/stripe/confirm",
                data={"sessionId": "cs_test_hook_first"},
                format="json",
                **headers,
            )
        self.assertEqual(res_confirm.status_code, status.HTTP_202_ACCEPTED)
        self.assertEqual(
            res_confirm.json()["data"]["paymentId"],
            res_hook.json()["data"]["paymentId"],
        )
        self.assertEqual(Payment.objects.filter(charge=self.charge).count(), 1)

    def test_webhook_validation_and_missing_secret(self):
        with override_settings(STRIPE_WEBHOOK_SECRET=""):
            res_missing = self.client.post(
                "/api/v1/payments/stripe/webhook",
                data="{}",
                content_type="application/json",
            )
        self.assertEqual(res_missing.status_code, status.HTTP_503_SERVICE_UNAVAILABLE)

        with patch(
            "app.api.view_stripe.stripe.Webhook.construct_event",
            side_effect=stripe.SignatureVerificationError("bad sig", "sig"),
        ):
            res_bad_sig = self.client.post(
                "/api/v1/payments/stripe/webhook",
                data="{}",
                content_type="application/json",
                HTTP_STRIPE_SIGNATURE="bad",
            )
        self.assertEqual(res_bad_sig.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(res_bad_sig.json()["error"]["code"], "INVALID_WEBHOOK_SIGNATURE")

    def test_checkout_session_rejects_expired_charge(self):
        self.charge.expires_at = timezone.now() - timedelta(minutes=1)
        self.charge.save(update_fields=["expires_at"])
        headers = patient(self.patient_id)
        res = self.client.post(
            "/api/v1/payments/stripe/checkout-session",
            data={"chargeId": str(self.charge.id)},
            format="json",
            HTTP_IDEMPOTENCY_KEY="idem-expired",
            **headers,
        )
        self.assertEqual(res.status_code, status.HTTP_409_CONFLICT)

    def test_checkout_session_adapts_local_origin_and_blocks_external_origin(self):
        headers = patient(self.patient_id)
        with override_settings(
            STRIPE_SUCCESS_URL="http://127.0.0.1:5173/billing/return?status=success",
            STRIPE_CANCEL_URL="http://127.0.0.1:5173/billing/return?status=cancel",
        ):
            with patch("app.api.view_stripe.stripe.checkout.Session.create") as mock_create:
                mock_create.return_value = {"id": "cs_origin", "url": "https://checkout.stripe.com/c/pay/cs_origin"}
                res_local = self.client.post(
                    "/api/v1/payments/stripe/checkout-session",
                    data={"chargeId": str(self.charge.id)},
                    format="json",
                    HTTP_IDEMPOTENCY_KEY="idem-local-origin",
                    HTTP_ORIGIN="http://localhost:5173",
                    **headers,
                )
                self.assertEqual(res_local.status_code, status.HTTP_200_OK)
                local_kwargs = mock_create.call_args.kwargs
                self.assertTrue(local_kwargs["success_url"].startswith("http://localhost:5173/billing/return?"))
                self.assertTrue(local_kwargs["cancel_url"].startswith("http://localhost:5173/billing/return?"))

                res_evil = self.client.post(
                    "/api/v1/payments/stripe/checkout-session",
                    data={"chargeId": str(self.charge.id)},
                    format="json",
                    HTTP_IDEMPOTENCY_KEY="idem-evil-origin",
                    HTTP_ORIGIN="https://evil.example",
                    **headers,
                )
                self.assertEqual(res_evil.status_code, status.HTTP_200_OK)
                evil_kwargs = mock_create.call_args.kwargs
                self.assertTrue(evil_kwargs["success_url"].startswith("http://127.0.0.1:5173/billing/return?"))
                self.assertTrue(evil_kwargs["cancel_url"].startswith("http://127.0.0.1:5173/billing/return?"))
