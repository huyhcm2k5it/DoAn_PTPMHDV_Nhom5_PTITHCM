package com.umccare.feature.booking

import com.umccare.core.network.ApiEnvelope
import com.umccare.core.network.AppointmentApi
import com.umccare.core.network.AppointmentDetailData
import com.umccare.core.network.AppointmentHoldDto
import com.umccare.core.network.AuthApi
import com.umccare.core.network.AvailableSlotDto
import com.umccare.core.network.BillingApi
import com.umccare.core.network.CatalogApi
import com.umccare.core.network.ChargeDetailData
import com.umccare.core.network.ChargeDto
import com.umccare.core.network.CreateAppointmentRequest
import com.umccare.core.network.CreateHoldRequest
import com.umccare.core.network.DepartmentDto
import com.umccare.core.network.DoctorDto
import com.umccare.core.network.MedicalServiceDto
import com.umccare.core.network.PaymentSimulateData
import com.umccare.core.network.PaymentSimulateRequest
import com.umccare.core.network.ReceiptDto
import com.umccare.core.network.StripeCheckoutSessionData
import com.umccare.core.network.StripeCheckoutSessionRequest
import com.umccare.core.network.StripeConfirmData
import com.umccare.core.network.StripeConfirmRequest
import com.umccare.feature.account.AuthController
import retrofit2.Response
import java.time.Instant
import java.util.UUID

sealed class BookingOutcome<out T> {
    data class Success<T>(val data: T) : BookingOutcome<T>()
    data class Failure(
        val message: String,
        val errorCode: String? = null,
        val httpStatus: Int? = null
    ) : BookingOutcome<Nothing>()
}

data class CatalogBundle(
    val departments: List<DepartmentDto>,
    val doctors: List<DoctorDto>,
    val services: List<MedicalServiceDto>
)

class BookingController(
    private val catalogApi: CatalogApi,
    private val appointmentApi: AppointmentApi,
    private val billingApi: BillingApi,
    private val authApi: AuthApi,
    private val idempotencyKeyProvider: () -> String = { UUID.randomUUID().toString() }
) {
    companion object {
        fun remainingSeconds(
            expiresAtIso: String,
            nowEpochSec: Long = Instant.now().epochSecond
        ): Long = try {
            val exp = Instant.parse(expiresAtIso).epochSecond
            (exp - nowEpochSec).coerceAtLeast(0L)
        } catch (_: Exception) {
            0L
        }

        fun mapBookingError(code: String?, serverMessage: String?, httpStatus: Int?): String = when (code) {
            "SLOT_FULL", "BOOKED_CAPACITY_CONFLICT" ->
                "Khung giờ này đã đủ chỗ. Vui lòng chọn khung giờ khác."
            "PATIENT_TIME_CONFLICT" ->
                "Hồ sơ bệnh nhân đã có lịch trùng vào khung giờ này."
            "HOLD_EXPIRED" ->
                "Thời gian giữ chỗ (10 phút) đã hết hạn. Vui lòng chọn lại khung giờ."
            "HOLD_ALREADY_CONSUMED" ->
                "Phiếu giữ chỗ này đã được sử dụng."
            "CHARGE_NOT_PAYABLE" ->
                "Khoản thu không còn ở trạng thái chờ thanh toán."
            "DUPLICATE_TRANSACTION" ->
                "Mã giao dịch đã được ghi nhận trước đó."
            "AUTHZ_LEASE_EXPIRED" ->
                "Phiên xác nhận thao tác đã hết hạn. Vui lòng thử lại."
            "STRIPE_NOT_CONFIGURED" ->
                "Máy chủ Billing chưa cấu hình khóa Stripe."
            "STRIPE_ERROR" ->
                "Không thể kết nối tới cổng thanh toán Stripe. Vui lòng thử lại."
            "PAYMENT_NOT_COMPLETED" ->
                "Giao dịch Stripe chưa hoàn tất thanh toán."
            else -> AuthController.mapErrorMessage(code, serverMessage, httpStatus)
        }
    }

    suspend fun loadCatalog(): BookingOutcome<CatalogBundle> = try {
        val depRes = catalogApi.listDepartments()
        val docRes = catalogApi.listDoctors()
        val svcRes = catalogApi.listMedicalServices()

        val deps = depRes.body()?.data?.items?.filter { it.status == "ACTIVE" }
        val docs = docRes.body()?.data?.items?.filter { it.status == "ACTIVE" }
        val svcs = svcRes.body()?.data?.items?.filter { it.status == "ACTIVE" }

        when {
            !depRes.isSuccessful || deps == null -> failureFrom(depRes)
            !docRes.isSuccessful || docs == null -> failureFrom(docRes)
            !svcRes.isSuccessful || svcs == null -> failureFrom(svcRes)
            else -> BookingOutcome.Success(CatalogBundle(deps, docs, svcs))
        }
    } catch (e: Exception) {
        BookingOutcome.Failure("Không tải được danh mục khám: ${e.localizedMessage ?: "Lỗi mạng"}")
    }

    suspend fun loadAvailableSlots(
        doctorId: String,
        serviceId: String,
        date: String
    ): BookingOutcome<List<AvailableSlotDto>> = try {
        val res = appointmentApi.listAvailableSlots(doctorId, serviceId, date)
        val items = res.body()?.data?.items
        if (res.isSuccessful && items != null) {
            BookingOutcome.Success(items)
        } else {
            failureFrom(res)
        }
    } catch (e: Exception) {
        BookingOutcome.Failure("Không tải được lịch trống: ${e.localizedMessage ?: "Lỗi mạng"}")
    }

    suspend fun createHold(patientId: String, slotId: String): BookingOutcome<AppointmentHoldDto> {
        val lease = when (val leaseRes = fetchLease("AP-008")) {
            is BookingOutcome.Success -> leaseRes.data
            is BookingOutcome.Failure -> return leaseRes
        }
        return try {
            val res = appointmentApi.createHold(
                idempotencyKey = idempotencyKeyProvider(),
                authorizationLease = lease,
                req = CreateHoldRequest(patientId, slotId)
            )
            val data = res.body()?.data
            if (res.isSuccessful && data != null) {
                BookingOutcome.Success(data)
            } else {
                failureFrom(res)
            }
        } catch (e: Exception) {
            BookingOutcome.Failure("Không giữ được chỗ khám: ${e.localizedMessage ?: "Lỗi mạng"}")
        }
    }

    suspend fun releaseHold(holdId: String) {
        val lease = (fetchLease("AP-009") as? BookingOutcome.Success)?.data ?: return
        try {
            appointmentApi.releaseHold(
                holdId = holdId,
                idempotencyKey = idempotencyKeyProvider(),
                authorizationLease = lease
            )
        } catch (_: Exception) {
            // Best-effort release when user backs out
        }
    }

    suspend fun createAppointment(
        patientId: String,
        holdId: String
    ): BookingOutcome<AppointmentDetailData> {
        val lease = when (val leaseRes = fetchLease("AP-010")) {
            is BookingOutcome.Success -> leaseRes.data
            is BookingOutcome.Failure -> return leaseRes
        }
        return try {
            val res = appointmentApi.createAppointment(
                idempotencyKey = idempotencyKeyProvider(),
                authorizationLease = lease,
                req = CreateAppointmentRequest(patientId, holdId)
            )
            val data = res.body()?.data
            if (res.isSuccessful && data != null) {
                BookingOutcome.Success(data)
            } else {
                failureFrom(res)
            }
        } catch (e: Exception) {
            BookingOutcome.Failure("Không tạo được lịch hẹn: ${e.localizedMessage ?: "Lỗi mạng"}")
        }
    }

    suspend fun getAppointmentDetail(appointmentId: String): BookingOutcome<AppointmentDetailData> = try {
        val res = appointmentApi.getAppointment(appointmentId)
        val data = res.body()?.data
        if (res.isSuccessful && data != null) {
            BookingOutcome.Success(data)
        } else {
            failureFrom(res)
        }
    } catch (e: Exception) {
        BookingOutcome.Failure("Không đọc được chi tiết lịch: ${e.localizedMessage ?: "Lỗi mạng"}")
    }

    suspend fun findChargeForAppointment(
        patientId: String,
        appointmentId: String,
        hintChargeId: String? = null
    ): BookingOutcome<ChargeDto?> {
        if (!hintChargeId.isNullOrBlank()) {
            return when (val detail = getChargeDetail(hintChargeId)) {
                is BookingOutcome.Success -> BookingOutcome.Success(detail.data.charge)
                is BookingOutcome.Failure -> detail
            }
        }
        return try {
            val res = billingApi.getPatientCharges(patientId, page = 1, limit = 100)
            val items = res.body()?.data?.items
            if (res.isSuccessful && items != null) {
                val match = items.firstOrNull {
                    it.sourceType == "APPOINTMENT" && it.sourceId == appointmentId
                }
                BookingOutcome.Success(match)
            } else {
                val err = AuthController.extractApiError(res) ?: res.body()?.error
                BookingOutcome.Failure(
                    message = mapBookingError(err?.code, err?.message, res.code()),
                    errorCode = err?.code,
                    httpStatus = res.code()
                )
            }
        } catch (e: Exception) {
            BookingOutcome.Failure("Không tìm thấy khoản thu: ${e.localizedMessage ?: "Lỗi mạng"}")
        }
    }

    suspend fun getChargeDetail(chargeId: String): BookingOutcome<ChargeDetailData> = try {
        val res = billingApi.getChargeDetail(chargeId)
        val data = res.body()?.data
        if (res.isSuccessful && data != null) {
            BookingOutcome.Success(data)
        } else {
            failureFrom(res)
        }
    } catch (e: Exception) {
        BookingOutcome.Failure("Không đọc được khoản thu: ${e.localizedMessage ?: "Lỗi mạng"}")
    }

    suspend fun simulatePayment(
        chargeId: String,
        idempotencyKey: String,
        transactionId: String
    ): BookingOutcome<PaymentSimulateData> {
        val lease = when (val leaseRes = fetchLease("BI-004")) {
            is BookingOutcome.Success -> leaseRes.data
            is BookingOutcome.Failure -> return leaseRes
        }
        return try {
            val res = billingApi.simulatePayment(
                idempotencyKey = idempotencyKey,
                authorizationLease = lease,
                req = PaymentSimulateRequest(chargeId, transactionId)
            )
            val data = res.body()?.data
            if ((res.isSuccessful || res.code() == 202) && data != null) {
                BookingOutcome.Success(data)
            } else {
                val err = AuthController.extractApiError(res) ?: res.body()?.error
                BookingOutcome.Failure(
                    message = mapBookingError(err?.code, err?.message, res.code()),
                    errorCode = err?.code,
                    httpStatus = res.code()
                )
            }
        } catch (e: Exception) {
            BookingOutcome.Failure("Lỗi gửi thanh toán: ${e.localizedMessage ?: "Lỗi mạng"}")
        }
    }

    suspend fun createStripeCheckoutSession(
        chargeId: String,
        idempotencyKey: String = idempotencyKeyProvider()
    ): BookingOutcome<StripeCheckoutSessionData> {
        val lease = when (val leaseRes = fetchLease("BI-004")) {
            is BookingOutcome.Success -> leaseRes.data
            is BookingOutcome.Failure -> return leaseRes
        }
        return try {
            val res = billingApi.createStripeCheckoutSession(
                idempotencyKey = idempotencyKey,
                authorizationLease = lease,
                req = StripeCheckoutSessionRequest(chargeId)
            )
            val data = res.body()?.data
            if (res.isSuccessful && data != null) {
                BookingOutcome.Success(data)
            } else {
                failureFrom(res)
            }
        } catch (e: Exception) {
            BookingOutcome.Failure("Lỗi tạo phiên Stripe: ${e.localizedMessage ?: "Lỗi mạng"}")
        }
    }

    suspend fun confirmStripePayment(
        sessionId: String,
        idempotencyKey: String = idempotencyKeyProvider()
    ): BookingOutcome<StripeConfirmData> {
        val lease = when (val leaseRes = fetchLease("BI-004")) {
            is BookingOutcome.Success -> leaseRes.data
            is BookingOutcome.Failure -> return leaseRes
        }
        return try {
            val res = billingApi.confirmStripePayment(
                idempotencyKey = idempotencyKey,
                authorizationLease = lease,
                req = StripeConfirmRequest(sessionId)
            )
            val data = res.body()?.data
            if ((res.isSuccessful || res.code() == 202) && data != null) {
                BookingOutcome.Success(data)
            } else {
                failureFrom(res)
            }
        } catch (e: Exception) {
            BookingOutcome.Failure("Lỗi xác nhận giao dịch Stripe: ${e.localizedMessage ?: "Lỗi mạng"}")
        }
    }

    suspend fun getReceipt(receiptId: String): BookingOutcome<ReceiptDto> = try {
        val res = billingApi.getReceipt(receiptId)
        val receipt = res.body()?.data?.receipt
        if (res.isSuccessful && receipt != null) {
            BookingOutcome.Success(receipt)
        } else {
            failureFrom(res)
        }
    } catch (e: Exception) {
        BookingOutcome.Failure("Không tải được biên nhận: ${e.localizedMessage ?: "Lỗi mạng"}")
    }

    private suspend fun fetchLease(action: String): BookingOutcome<String> = try {
        val res = authApi.getSession(action)
        val lease = res.body()?.data?.authorizationLease
        if (res.isSuccessful && !lease.isNullOrBlank()) {
            BookingOutcome.Success(lease)
        } else {
            val err = AuthController.extractApiError(res) ?: res.body()?.error
            BookingOutcome.Failure(
                message = mapBookingError(
                    err?.code,
                    err?.message ?: "Không lấy được quyền thao tác ($action).",
                    res.code()
                ),
                errorCode = err?.code,
                httpStatus = res.code()
            )
        }
    } catch (e: Exception) {
        BookingOutcome.Failure("Không xin được quyền thao tác: ${e.localizedMessage ?: "Lỗi mạng"}")
    }

    private fun <T> failureFrom(res: Response<ApiEnvelope<T>>): BookingOutcome.Failure {
        val err = AuthController.extractApiError(res) ?: res.body()?.error
        return BookingOutcome.Failure(
            message = mapBookingError(err?.code, err?.message, res.code()),
            errorCode = err?.code,
            httpStatus = res.code()
        )
    }
}
