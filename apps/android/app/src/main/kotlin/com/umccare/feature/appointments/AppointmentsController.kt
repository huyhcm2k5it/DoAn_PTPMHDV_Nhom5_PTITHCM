package com.umccare.feature.appointments

import com.umccare.core.network.ApiEnvelope
import com.umccare.core.network.AppointmentApi
import com.umccare.core.network.AppointmentCancelledData
import com.umccare.core.network.AppointmentDto
import com.umccare.core.network.AuthApi
import com.umccare.core.network.BillingApi
import com.umccare.core.network.CancelAppointmentRequest
import com.umccare.core.network.CatalogApi
import com.umccare.core.network.ChargeDto
import com.umccare.core.network.DepartmentDto
import com.umccare.core.network.DoctorDto
import com.umccare.core.network.MedicalServiceDto
import com.umccare.core.network.NotificationApi
import com.umccare.core.network.NotificationDto
import com.umccare.core.network.NotificationReadData
import com.umccare.core.network.RescheduleAppointmentRequest
import com.umccare.feature.account.AuthController
import com.umccare.feature.booking.BookingController
import retrofit2.Response
import java.util.UUID

sealed class ApptOutcome<out T> {
    data class Success<T>(val data: T) : ApptOutcome<T>()
    data class Failure(
        val message: String,
        val errorCode: String? = null,
        val httpStatus: Int? = null
    ) : ApptOutcome<Nothing>()
}

enum class AppointmentTab {
    UPCOMING,
    COMPLETED,
    CANCELLED
}

data class EnrichedAppointment(
    val appointment: AppointmentDto,
    val doctorName: String,
    val departmentName: String,
    val serviceName: String,
    val departmentObj: DepartmentDto?,
    val doctorObj: DoctorDto?,
    val serviceObj: MedicalServiceDto?,
    val charge: ChargeDto?
) {
    val effectiveId: String get() = appointment.appointmentId ?: appointment.id
}

class AppointmentsController(
    private val appointmentApi: AppointmentApi,
    private val catalogApi: CatalogApi,
    private val billingApi: BillingApi,
    private val authApi: AuthApi,
    private val idempotencyKeyProvider: () -> String = { UUID.randomUUID().toString() }
) {
    companion object {
        fun classifyTab(state: String): AppointmentTab = when (state.uppercase()) {
            "COMPLETED", "IN_CONSULTATION" -> AppointmentTab.COMPLETED
            "CANCELLED", "NO_SHOW", "EXPIRED" -> AppointmentTab.CANCELLED
            else -> AppointmentTab.UPCOMING
        }

        fun mapMutationError(code: String?, serverMessage: String?, httpStatus: Int?): String = when (code) {
            "RESCHEDULE_WINDOW_CLOSED" ->
                "Đã quá hạn đổi lịch (chỉ đổi trước giờ khám ít nhất 2 giờ)."
            "CANCELLATION_WINDOW_CLOSED" ->
                "Đã quá hạn hủy lịch trực tuyến."
            "ALREADY_CHECKED_IN" ->
                "Lịch đã check-in tại quầy nên không thể đổi hoặc hủy."
            "APPOINTMENT_STATE_CONFLICT", "STATE_CONFLICT" ->
                "Trạng thái lịch đã thay đổi. Vui lòng tải lại danh sách mới nhất."
            else -> BookingController.mapBookingError(code, serverMessage, httpStatus)
        }
    }

    suspend fun loadAppointments(patientId: String): ApptOutcome<List<EnrichedAppointment>> {
        return try {
            val apptRes = appointmentApi.getPatientAppointments(patientId, limit = 50)
            val items = apptRes.body()?.data?.items
            if (!apptRes.isSuccessful || items == null) {
                return failureFrom(apptRes)
            }

            val departments = runCatching { catalogApi.listDepartments().body()?.data?.items }.getOrNull().orEmpty()
            val doctors = runCatching { catalogApi.listDoctors().body()?.data?.items }.getOrNull().orEmpty()
            val services = runCatching { catalogApi.listMedicalServices().body()?.data?.items }.getOrNull().orEmpty()
            val charges = runCatching { billingApi.getPatientCharges(patientId).body()?.data?.items }.getOrNull().orEmpty()

            val deptById = departments.associateBy { it.id }
            val docById = doctors.associateBy { it.id }
            val svcById = services.associateBy { it.id }
            val chargeBySource = charges
                .filter { it.sourceType == "APPOINTMENT" && !it.sourceId.isNullOrBlank() }
                .associateBy { it.sourceId!! }

            val enriched = items.map { appt ->
                val apptId = appt.appointmentId ?: appt.id
                val doc = appt.doctorId?.let { docById[it] }
                val svc = appt.serviceId?.let { svcById[it] }
                val dept = (doc?.departmentId ?: svc?.departmentId)?.let { deptById[it] }
                val matchedCharge = chargeBySource[apptId]

                EnrichedAppointment(
                    appointment = appt,
                    doctorName = doc?.displayName ?: "Bác sĩ chuyên khoa",
                    departmentName = dept?.name ?: "Khám ngoại trú",
                    serviceName = svc?.name ?: "Khám bệnh",
                    departmentObj = dept,
                    doctorObj = doc,
                    serviceObj = svc,
                    charge = matchedCharge
                )
            }
            ApptOutcome.Success(enriched)
        } catch (e: Exception) {
            ApptOutcome.Failure("Không tải được lịch khám: ${e.localizedMessage ?: "Lỗi mạng"}")
        }
    }

    suspend fun reschedule(
        appointmentId: String,
        newSlotId: String,
        expectedVersion: Int
    ): ApptOutcome<AppointmentDto> {
        val lease = when (val leaseRes = fetchLease("AP-013")) {
            is ApptOutcome.Success -> leaseRes.data
            is ApptOutcome.Failure -> return leaseRes
        }
        return try {
            val res = appointmentApi.rescheduleAppointment(
                appointmentId = appointmentId,
                idempotencyKey = idempotencyKeyProvider(),
                authorizationLease = lease,
                req = RescheduleAppointmentRequest(newSlotId, expectedVersion)
            )
            val updated = res.body()?.data?.appointment
            if (res.isSuccessful && updated != null) {
                ApptOutcome.Success(updated)
            } else {
                failureFrom(res)
            }
        } catch (e: Exception) {
            ApptOutcome.Failure("Không đổi được lịch khám: ${e.localizedMessage ?: "Lỗi mạng"}")
        }
    }

    suspend fun cancel(
        appointmentId: String,
        reasonCode: String,
        expectedVersion: Int
    ): ApptOutcome<AppointmentCancelledData> {
        val cleanReason = reasonCode.trim()
        if (cleanReason.isEmpty() || cleanReason.length > 100) {
            return ApptOutcome.Failure("Vui lòng nhập lý do hủy lịch (1–100 ký tự).")
        }
        val lease = when (val leaseRes = fetchLease("AP-014")) {
            is ApptOutcome.Success -> leaseRes.data
            is ApptOutcome.Failure -> return leaseRes
        }
        return try {
            val res = appointmentApi.cancelAppointment(
                appointmentId = appointmentId,
                idempotencyKey = idempotencyKeyProvider(),
                authorizationLease = lease,
                req = CancelAppointmentRequest(cleanReason, expectedVersion)
            )
            val cancelled = res.body()?.data
            if (res.isSuccessful && cancelled != null) {
                ApptOutcome.Success(cancelled)
            } else {
                failureFrom(res)
            }
        } catch (e: Exception) {
            ApptOutcome.Failure("Không hủy được lịch khám: ${e.localizedMessage ?: "Lỗi mạng"}")
        }
    }

    private suspend fun fetchLease(action: String): ApptOutcome<String> = try {
        val res = authApi.getSession(action)
        val lease = res.body()?.data?.authorizationLease
        if (res.isSuccessful && !lease.isNullOrBlank()) {
            ApptOutcome.Success(lease)
        } else {
            val err = AuthController.extractApiError(res) ?: res.body()?.error
            ApptOutcome.Failure(
                message = mapMutationError(
                    err?.code,
                    err?.message ?: "Không lấy được quyền thao tác ($action).",
                    res.code()
                ),
                errorCode = err?.code,
                httpStatus = res.code()
            )
        }
    } catch (e: Exception) {
        ApptOutcome.Failure("Không xin được quyền thao tác: ${e.localizedMessage ?: "Lỗi mạng"}")
    }

    private fun <T> failureFrom(res: Response<ApiEnvelope<T>>): ApptOutcome.Failure {
        val err = AuthController.extractApiError(res) ?: res.body()?.error
        return ApptOutcome.Failure(
            message = mapMutationError(err?.code, err?.message, res.code()),
            errorCode = err?.code,
            httpStatus = res.code()
        )
    }
}

class NotificationController(
    private val notificationApi: NotificationApi,
    private val idempotencyKeyProvider: () -> String = { UUID.randomUUID().toString() }
) {
    suspend fun countUnreadNotifications(): ApptOutcome<Int> = try {
        val res = notificationApi.listNotifications(page = 1, limit = 1, unreadOnly = true)
        val data = res.body()?.data
        if (res.isSuccessful && data != null) {
            ApptOutcome.Success(data.total ?: data.items.size)
        } else {
            val err = AuthController.extractApiError(res) ?: res.body()?.error
            ApptOutcome.Failure(
                message = AuthController.mapErrorMessage(err?.code, err?.message, res.code()),
                errorCode = err?.code,
                httpStatus = res.code()
            )
        }
    } catch (e: Exception) {
        ApptOutcome.Failure("Chưa tải được số thông báo: ${e.localizedMessage ?: "Lỗi mạng"}")
    }

    suspend fun listNotifications(unreadOnly: Boolean? = null): ApptOutcome<List<NotificationDto>> = try {
        val res = notificationApi.listNotifications(page = 1, limit = 50, unreadOnly = unreadOnly)
        val items = res.body()?.data?.items
        if (res.isSuccessful && items != null) {
            ApptOutcome.Success(items)
        } else {
            val err = AuthController.extractApiError(res) ?: res.body()?.error
            ApptOutcome.Failure(
                message = AuthController.mapErrorMessage(err?.code, err?.message, res.code()),
                errorCode = err?.code,
                httpStatus = res.code()
            )
        }
    } catch (e: Exception) {
        ApptOutcome.Failure("Chưa tải được thông báo: ${e.localizedMessage ?: "Lỗi mạng"}")
    }

    suspend fun markAsRead(notificationId: String): ApptOutcome<NotificationReadData> = try {
        val res = notificationApi.markNotificationRead(
            notificationId = notificationId,
            idempotencyKey = idempotencyKeyProvider()
        )
        val data = res.body()?.data
        if (res.isSuccessful && data != null) {
            ApptOutcome.Success(data)
        } else {
            val err = AuthController.extractApiError(res) ?: res.body()?.error
            ApptOutcome.Failure(
                message = AuthController.mapErrorMessage(err?.code, err?.message, res.code()),
                errorCode = err?.code,
                httpStatus = res.code()
            )
        }
    } catch (e: Exception) {
        ApptOutcome.Failure("Không cập nhật được trạng thái đã đọc: ${e.localizedMessage ?: "Lỗi mạng"}")
    }
}
