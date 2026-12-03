import uuid
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

import stripe
from django.conf import settings
from django.utils import timezone
from rest_framework.decorators import api_view
from rest_framework.response import Response

from app.api import idempotency
from app.api.view_payments import (
    accepted_data_response,
    duplicate_transaction,
    get_correlation_id,
    request_id_for,
    require_idempotency_key,
    settle_payment,
    validation_error,
)
from app.auth.jwt_auth import authenticated, can_read_patient_resource, patient_scope_error
from app.auth.lease import require_lease
from app.domain.models import Charge, Payment
from app.infrastructure.message_delivery import OWNERS


def _error_response(request, status_code, code, message):
    return Response(
        {
            "error": {"code": code, "message": message},
            "meta": {"correlationId": get_correlation_id(request)},
        },
        status=status_code,
    )


def _resolve_return_base(request, configured_url):
    configured = urlsplit(configured_url)
    candidate = (request.headers.get("Origin") or "").strip()
    if not candidate:
        referer = (request.headers.get("Referer") or "").strip()
        if referer:
            ref_parts = urlsplit(referer)
            if ref_parts.scheme in ("http", "https") and ref_parts.netloc:
                candidate = f"{ref_parts.scheme}://{ref_parts.netloc}"
    if not candidate:
        return configured_url

    parsed = urlsplit(candidate)
    if parsed.scheme not in ("http", "https") or not parsed.netloc:
        return configured_url

    is_local = (parsed.hostname or "").lower() in ("localhost", "127.0.0.1")
    same_configured = (
        parsed.scheme == configured.scheme and parsed.netloc == configured.netloc
    )
    if is_local or same_configured:
        return urlunsplit((
            parsed.scheme,
            parsed.netloc,
            configured.path,
            configured.query,
            configured.fragment,
        ))
    return configured_url


def _build_return_url(base_url, params=None, include_session_placeholder=False):
    parts = urlsplit(base_url)
    query_pairs = parse_qsl(parts.query, keep_blank_values=True)
    if include_session_placeholder:
        query_pairs = [(k, v) for k, v in query_pairs if k != "session_id"]
    for key, value in (params or {}).items():
        if value is None:
            continue
        query_pairs = [(k, v) for k, v in query_pairs if k != key]
        query_pairs.append((key, str(value)))
    query = urlencode(query_pairs)
    if include_session_placeholder:
        suffix = "session_id={CHECKOUT_SESSION_ID}"
        query = f"{query}&{suffix}" if query else suffix
    return urlunsplit((parts.scheme, parts.netloc, parts.path, query, parts.fragment))


def _extract_charge_uuid(session):
    metadata = session.get("metadata") or {}
    raw_charge_id = metadata.get("chargeId") or session.get("client_reference_id")
    if not raw_charge_id:
        return None
    try:
        return uuid.UUID(str(raw_charge_id))
    except (ValueError, TypeError):
        return None


def _extract_payment_intent_id(session):
    raw_pi = session.get("payment_intent")
    if isinstance(raw_pi, dict):
        return str(raw_pi.get("id") or "")
    return str(raw_pi or "")


def _settle_stripe_session(request, charge_uuid, session_id, payment_intent_id, check_principal=True):
    correlation_id = get_correlation_id(request)
    scope = f"STRIPE:{charge_uuid.hex}"
    idem_key = f"stripe:{session_id}"[:100]
    tx_id = f"stripe:{payment_intent_id or session_id}"[:100]
    payload = {
        "chargeId": str(charge_uuid),
        "sessionId": str(session_id),
        "transactionId": tx_id,
    }
    request_id = request_id_for("stripe", charge_uuid, idem_key)

    data, conflict = idempotency.replay(scope, idem_key, payload)
    if conflict:
        return None, idempotency.conflict_response(request, correlation_id)
    if data is not None:
        return data, None

    if Payment.objects.filter(transaction_id=tx_id).exists():
        return None, duplicate_transaction(request)

    return settle_payment(
        request,
        charge_uuid,
        tx_id,
        "STRIPE",
        idem_key,
        scope,
        payload,
        request_id,
        check_principal=check_principal,
    )


def _is_charge_payable(charge):
    return (
        charge.state == "OPEN"
        and charge.settlement_state not in ("REQUESTED", "RESERVED", "IN_DOUBT", "SUCCEEDED")
        and not (charge.expires_at and charge.expires_at <= timezone.now())
        and charge.source_type in OWNERS
    )


@api_view(["POST"])
@authenticated
@require_lease("BI-004")
def stripe_checkout_session_view(request):
    """Tạo Stripe Checkout Session cho khoản thu ở trạng thái OPEN."""
    principal = request.principal
    if principal.actor_type != "PATIENT":
        return _error_response(request, 403, "FORBIDDEN", "Chỉ PATIENT được tạo phiên thanh toán Stripe.")

    idempotency_key, error = require_idempotency_key(request)
    if error:
        return error

    secret_key = getattr(settings, "STRIPE_SECRET_KEY", "").strip()
    if not secret_key:
        return _error_response(
            request,
            503,
            "STRIPE_NOT_CONFIGURED",
            "Chưa cấu hình STRIPE_SECRET_KEY trên máy chủ Billing.",
        )

    if not isinstance(request.data, dict):
        return validation_error(request, "Dữ liệu payload phải là JSON object.")

    charge_id = request.data.get("chargeId")
    if not charge_id:
        return validation_error(request, "Trường chargeId là bắt buộc.")
    try:
        charge_uuid = uuid.UUID(str(charge_id))
    except (ValueError, TypeError):
        return validation_error(request, "Trường chargeId phải là UUID hợp lệ.")

    charge = Charge.objects.filter(id=charge_uuid).first()
    if charge is None:
        return _error_response(request, 404, "NOT_FOUND", f"Khoản thu {charge_uuid} không tồn tại.")
    if not can_read_patient_resource(principal, charge.patient_id):
        return patient_scope_error(request)
    if not _is_charge_payable(charge):
        return _error_response(
            request,
            409,
            "CHARGE_NOT_PAYABLE",
            (
                f"Khoản thu này không ở trạng thái mở để thanh toán "
                f"(trạng thái hiện tại: {charge.state}, settlement: {charge.settlement_state})."
            ),
        )

    success_url = _build_return_url(
        _resolve_return_base(request, settings.STRIPE_SUCCESS_URL),
        params={"chargeId": str(charge.id)},
        include_session_placeholder=True,
    )
    cancel_url = _build_return_url(
        _resolve_return_base(request, settings.STRIPE_CANCEL_URL),
        params={"chargeId": str(charge.id)},
    )

    try:
        session = stripe.checkout.Session.create(
            api_key=secret_key,
            mode="payment",
            line_items=[
                {
                    "price_data": {
                        "currency": "vnd",
                        "product_data": {
                            "name": f"Thanh toán viện phí HQH Care ({charge.source_type})",
                        },
                        "unit_amount": int(charge.amount_vnd),
                    },
                    "quantity": 1,
                }
            ],
            client_reference_id=str(charge.id),
            metadata={
                "chargeId": str(charge.id),
                "patientId": str(charge.patient_id),
                "sourceType": charge.source_type,
                "sourceId": str(charge.source_id),
            },
            success_url=success_url,
            cancel_url=cancel_url,
            idempotency_key=f"hqh-checkout-{charge.id}-{idempotency_key}"[:255],
        )
    except stripe.InvalidRequestError as exc:
        return validation_error(request, f"Stripe từ chối tạo phiên thanh toán: {exc.user_message or str(exc)}")
    except stripe.StripeError:
        return _error_response(request, 502, "STRIPE_ERROR", "Không thể kết nối tới cổng thanh toán Stripe.")

    return Response(
        {
            "data": {
                "sessionId": session["id"],
                "checkoutUrl": session["url"],
                "chargeId": str(charge.id),
                "amountVnd": charge.amount_vnd,
                "currency": "vnd",
            },
            "meta": {"correlationId": get_correlation_id(request)},
        },
        status=200,
    )


@api_view(["POST"])
@authenticated
@require_lease("BI-004")
def stripe_confirm_view(request):
    """Xác minh Stripe Checkout Session từ backend và kích hoạt SettlementSaga."""
    principal = request.principal
    if principal.actor_type != "PATIENT":
        return _error_response(request, 403, "FORBIDDEN", "Chỉ PATIENT được xác nhận thanh toán Stripe.")

    secret_key = getattr(settings, "STRIPE_SECRET_KEY", "").strip()
    if not secret_key:
        return _error_response(
            request,
            503,
            "STRIPE_NOT_CONFIGURED",
            "Chưa cấu hình STRIPE_SECRET_KEY trên máy chủ Billing.",
        )

    if not isinstance(request.data, dict):
        return validation_error(request, "Dữ liệu payload phải là JSON object.")

    session_id = str(request.data.get("sessionId", "")).strip()
    if not session_id:
        return validation_error(request, "Trường sessionId là bắt buộc.")

    try:
        session = stripe.checkout.Session.retrieve(session_id, api_key=secret_key)
    except stripe.InvalidRequestError as exc:
        return validation_error(request, f"Phiên Stripe không hợp lệ: {exc.user_message or str(exc)}")
    except stripe.StripeError:
        return _error_response(request, 502, "STRIPE_ERROR", "Không thể xác minh phiên thanh toán với Stripe.")

    charge_uuid = _extract_charge_uuid(session)
    if charge_uuid is None:
        return validation_error(request, "Phiên thanh toán Stripe thiếu thông tin chargeId hợp lệ.")

    charge = Charge.objects.filter(id=charge_uuid).first()
    if charge is None:
        return _error_response(request, 404, "NOT_FOUND", f"Khoản thu {charge_uuid} không tồn tại.")
    if not can_read_patient_resource(principal, charge.patient_id):
        return patient_scope_error(request)

    if session.get("payment_status") != "paid":
        return _error_response(
            request,
            409,
            "PAYMENT_NOT_COMPLETED",
            "Giao dịch Stripe chưa ở trạng thái đã thanh toán.",
        )

    payment_intent_id = _extract_payment_intent_id(session)
    data, error = _settle_stripe_session(
        request,
        charge_uuid,
        session_id,
        payment_intent_id,
        check_principal=True,
    )
    if error:
        return error

    enriched = {
        **data,
        "chargeId": str(charge.id),
        "sourceType": charge.source_type,
        "sourceId": str(charge.source_id),
    }
    return accepted_data_response(request, enriched)


@api_view(["POST"])
def stripe_webhook_view(request):
    """Nhận webhook Stripe (không JWT; xác thực bằng Stripe-Signature)."""
    webhook_secret = getattr(settings, "STRIPE_WEBHOOK_SECRET", "").strip()
    if not webhook_secret:
        return _error_response(
            request,
            503,
            "STRIPE_WEBHOOK_NOT_CONFIGURED",
            "Chưa cấu hình STRIPE_WEBHOOK_SECRET.",
        )

    sig_header = request.headers.get("Stripe-Signature", "")
    try:
        event = stripe.Webhook.construct_event(request.body, sig_header, webhook_secret)
    except (ValueError, stripe.SignatureVerificationError):
        return _error_response(request, 400, "INVALID_WEBHOOK_SIGNATURE", "Chữ ký Stripe webhook không hợp lệ.")

    if event.get("type") != "checkout.session.completed":
        return Response({"received": True, "ignored": True}, status=200)

    session = (event.get("data") or {}).get("object") or {}
    if session.get("payment_status") != "paid":
        return Response({"received": True, "ignored": "unpaid"}, status=200)

    session_id = str(session.get("id", "")).strip()
    charge_uuid = _extract_charge_uuid(session)
    if not session_id or charge_uuid is None:
        return Response({"received": True, "ignored": "missing_charge_or_session"}, status=200)

    if not Charge.objects.filter(id=charge_uuid).exists():
        return Response({"received": True, "ignored": "charge_not_found"}, status=200)

    payment_intent_id = _extract_payment_intent_id(session)
    data, error = _settle_stripe_session(
        request,
        charge_uuid,
        session_id,
        payment_intent_id,
        check_principal=False,
    )
    if error:
        if error.status_code == 409:
            return Response({"received": True, "alreadyProcessed": True}, status=200)
        return error

    return Response({"received": True, "data": data}, status=200)
