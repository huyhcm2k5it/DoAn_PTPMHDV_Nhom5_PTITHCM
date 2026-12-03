package com.umccare.feature.appointments

import com.umccare.core.network.ApiEnvelope
import com.umccare.core.network.ApiMeta
import com.umccare.core.network.AppointmentApi
import com.umccare.core.network.AppointmentCancelledData
import com.umccare.core.network.AppointmentDetailData
import com.umccare.core.network.AppointmentDto
import com.umccare.core.network.AppointmentHoldDto
import com.umccare.core.network.AppointmentListData
import com.umccare.core.network.AppointmentRescheduledData
import com.umccare.core.network.AuthApi
import com.umccare.core.network.AuthData
import com.umccare.core.network.AvailableSlotListData
import com.umccare.core.network.BillingApi
import com.umccare.core.network.CancelAppointmentRequest
import com.umccare.core.network.CatalogApi
import com.umccare.core.network.ChargeDetailData
import com.umccare.core.network.ChargeDto
import com.umccare.core.network.ChargeListData
import com.umccare.core.network.ChargeListResponse
import com.umccare.core.network.CreateAppointmentRequest
import com.umccare.core.network.CreateHoldRequest
import com.umccare.core.network.DepartmentDto
import com.umccare.core.network.DepartmentListData
import com.umccare.core.network.DoctorDto
import com.umccare.core.network.DoctorListData
import com.umccare.core.network.ForgotPasswordData
import com.umccare.core.network.ForgotPasswordRequest
import com.umccare.core.network.HoldReleaseData
import com.umccare.core.network.LoginRequest
import com.umccare.core.network.LogoutData
import com.umccare.core.network.LogoutRequest
import com.umccare.core.network.MedicalServiceDto
import com.umccare.core.network.MedicalServiceListData
import com.umccare.core.network.NotificationApi
import com.umccare.core.network.NotificationDto
import com.umccare.core.network.NotificationListData
import com.umccare.core.network.NotificationPayloadDto
import com.umccare.core.network.NotificationReadData
import com.umccare.core.network.OtpResendData
import com.umccare.core.network.OtpResendRequest
import com.umccare.core.network.OtpVerifyData
import com.umccare.core.network.OtpVerifyRequest
import com.umccare.core.network.PaymentSimulateRequest
import com.umccare.core.network.PaymentSimulateResponse
import com.umccare.core.network.ReceiptSingleData
import com.umccare.core.network.RefreshData
import com.umccare.core.network.RefreshRequest
import com.umccare.core.network.RegisterData
import com.umccare.core.network.RegisterRequest
import com.umccare.core.network.RescheduleAppointmentRequest
import com.umccare.core.network.ResetPasswordData
import com.umccare.core.network.ResetPasswordRequest
import com.umccare.core.network.ServicePriceDto
import com.umccare.core.network.SessionData
import com.umccare.core.network.StripeCheckoutSessionData
import com.umccare.core.network.StripeCheckoutSessionRequest
import com.umccare.core.network.StripeConfirmData
import com.umccare.core.network.StripeConfirmRequest
import kotlinx.coroutines.test.runTest
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.ResponseBody.Companion.toResponseBody
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import retrofit2.Call
import retrofit2.Response

class AppointmentsAndNotificationControllerTest {

    private class FakeLeaseAuthApi : AuthApi {
        val actions = mutableListOf<String?>()
        override suspend fun getSession(action: String?): Response<ApiEnvelope<SessionData>> {
            actions += action
            return Response.success(
                ApiEnvelope(SessionData("u-1", "PATIENT", emptyList(), "2026-12-03T23:00:00Z", "lease-$action"), null, ApiMeta("c"))
            )
        }
        override suspend fun register(idempotencyKey: String, req: RegisterRequest): Response<ApiEnvelope<RegisterData>> = error("unused")
        override suspend fun verifyOtp(idempotencyKey: String, req: OtpVerifyRequest): Response<ApiEnvelope<OtpVerifyData>> = error("unused")
        override suspend fun resendOtp(idempotencyKey: String, req: OtpResendRequest): Response<ApiEnvelope<OtpResendData>> = error("unused")
        override suspend fun login(idempotencyKey: String, req: LoginRequest): Response<ApiEnvelope<AuthData>> = error("unused")
        override fun refreshSync(idempotencyKey: String, req: RefreshRequest): Call<ApiEnvelope<RefreshData>> = error("unused")
        override suspend fun logout(idempotencyKey: String, req: LogoutRequest): Response<ApiEnvelope<LogoutData>> = error("unused")
        override suspend fun forgotPassword(idempotencyKey: String, req: ForgotPasswordRequest): Response<ApiEnvelope<ForgotPasswordData>> = error("unused")
        override suspend fun resetPassword(idempotencyKey: String, req: ResetPasswordRequest): Response<ApiEnvelope<ResetPasswordData>> = error("unused")
    }

    private class FakeCatalogApi : CatalogApi {
        override suspend fun listDepartments() = Response.success(
            ApiEnvelope(DepartmentListData(listOf(DepartmentDto("d-1", "TIM", "Tim mạch", "ACTIVE"))), null, ApiMeta("c"))
        )
        override suspend fun listDoctors(departmentId: String?) = Response.success(
            ApiEnvelope(DoctorListData(listOf(DoctorDto("doc-1", "d-1", "TS.BS Nguyễn Minh Anh", "ACTIVE"))), null, ApiMeta("c"))
        )
        override suspend fun listMedicalServices(departmentId: String?) = Response.success(
            ApiEnvelope(MedicalServiceListData(listOf(MedicalServiceDto("svc-1", "d-1", "TM", "Khám Tim mạch", "ACTIVE", ServicePriceDto(150000L)))), null, ApiMeta("c"))
        )
    }

    private class FakeBillingApi : BillingApi {
        override suspend fun getPatientCharges(patientId: String) = Response.success(
            ChargeListResponse(
                ChargeListData(listOf(ChargeDto("chg-1", patientId, "APPOINTMENT", "appt-1", 150000L, "PAID")), 1),
                null,
                ApiMeta("c")
            )
        )
        override suspend fun getChargeDetail(chargeId: String): Response<ApiEnvelope<ChargeDetailData>> = error("unused")
        override suspend fun simulatePayment(idempotencyKey: String, authorizationLease: String, req: PaymentSimulateRequest): Response<PaymentSimulateResponse> = error("unused")
        override suspend fun createStripeCheckoutSession(idempotencyKey: String, authorizationLease: String, req: StripeCheckoutSessionRequest): Response<ApiEnvelope<StripeCheckoutSessionData>> = error("unused")
        override suspend fun confirmStripePayment(authorizationLease: String, req: StripeConfirmRequest): Response<ApiEnvelope<StripeConfirmData>> = error("unused")
        override suspend fun getReceipt(receiptId: String): Response<ApiEnvelope<ReceiptSingleData>> = error("unused")
    }

    private class FakeAppointmentApi : AppointmentApi {
        var rescheduleLease: String? = null
        var cancelLease: String? = null
        var capturedReschedule: RescheduleAppointmentRequest? = null
        var capturedCancel: CancelAppointmentRequest? = null
        var rescheduleResponse: Response<ApiEnvelope<AppointmentRescheduledData>> = Response.success(
            ApiEnvelope(
                AppointmentRescheduledData(AppointmentDto("appt-1", "appt-1", "pt-1", "slot-2", "doc-1", "svc-1", "CONFIRMED", 2)),
                null,
                ApiMeta("c")
            )
        )
        var cancelResponse: Response<ApiEnvelope<AppointmentCancelledData>> = Response.success(
            ApiEnvelope(AppointmentCancelledData("appt-1", "CANCELLED", true), null, ApiMeta("c"))
        )

        override suspend fun getPatientAppointments(patientId: String, limit: Int) = Response.success(
            ApiEnvelope(
                AppointmentListData(
                    listOf(AppointmentDto("appt-1", "appt-1", patientId, "slot-1", "doc-1", "svc-1", "CONFIRMED", 1)),
                    1
                ),
                null,
                ApiMeta("c")
            )
        )

        override suspend fun rescheduleAppointment(
            appointmentId: String,
            idempotencyKey: String,
            authorizationLease: String,
            req: RescheduleAppointmentRequest
        ): Response<ApiEnvelope<AppointmentRescheduledData>> {
            rescheduleLease = authorizationLease
            capturedReschedule = req
            return rescheduleResponse
        }

        override suspend fun cancelAppointment(
            appointmentId: String,
            idempotencyKey: String,
            authorizationLease: String,
            req: CancelAppointmentRequest
        ): Response<ApiEnvelope<AppointmentCancelledData>> {
            cancelLease = authorizationLease
            capturedCancel = req
            return cancelResponse
        }

        override suspend fun listAvailableSlots(doctorId: String, serviceId: String, date: String): Response<ApiEnvelope<AvailableSlotListData>> = error("unused")
        override suspend fun createHold(idempotencyKey: String, authorizationLease: String, req: CreateHoldRequest): Response<ApiEnvelope<AppointmentHoldDto>> = error("unused")
        override suspend fun releaseHold(holdId: String, idempotencyKey: String, authorizationLease: String): Response<ApiEnvelope<HoldReleaseData>> = error("unused")
        override suspend fun createAppointment(idempotencyKey: String, authorizationLease: String, req: CreateAppointmentRequest): Response<ApiEnvelope<AppointmentDetailData>> = error("unused")
        override suspend fun getAppointment(appointmentId: String): Response<ApiEnvelope<AppointmentDetailData>> = error("unused")
    }

    private class FakeNotificationApi : NotificationApi {
        var capturedReadKey: String? = null
        override suspend fun listNotifications(page: Int, limit: Int, unreadOnly: Boolean?) = Response.success(
            ApiEnvelope(
                NotificationListData(
                    listOf(
                        NotificationDto(
                            id = "noti-1",
                            kind = "BILLING",
                            title = "Cập nhật viện phí",
                            body = "Đã thu 150.000đ",
                            payload = NotificationPayloadDto(chargeId = "chg-1"),
                            readAt = null,
                            createdAt = "2026-12-03T12:00:00Z"
                        )
                    ),
                    1
                ),
                null,
                ApiMeta("c")
            )
        )

        override suspend fun markNotificationRead(notificationId: String, idempotencyKey: String): Response<ApiEnvelope<NotificationReadData>> {
            capturedReadKey = idempotencyKey
            return Response.success(ApiEnvelope(NotificationReadData(notificationId, "2026-12-03T12:05:00Z"), null, ApiMeta("c")))
        }
    }

    private fun <T> conflict409(code: String): Response<ApiEnvelope<T>> {
        val json = """{"error":{"code":"$code","message":"Conflict"},"meta":{"correlationId":"c"}}"""
        return Response.error(409, json.toResponseBody("application/json".toMediaType()))
    }

    @Test
    fun classifyTab_mapsAllStates() {
        assertEquals(AppointmentTab.UPCOMING, AppointmentsController.classifyTab("CONFIRMED"))
        assertEquals(AppointmentTab.UPCOMING, AppointmentsController.classifyTab("PENDING_PAYMENT"))
        assertEquals(AppointmentTab.COMPLETED, AppointmentsController.classifyTab("COMPLETED"))
        assertEquals(AppointmentTab.CANCELLED, AppointmentsController.classifyTab("CANCELLED"))
        assertEquals(AppointmentTab.CANCELLED, AppointmentsController.classifyTab("NO_SHOW"))
    }

    @Test
    fun rescheduleAndCancel_useCorrectLeasesAndMapWindowConflicts() = runTest {
        val auth = FakeLeaseAuthApi()
        val apptApi = FakeAppointmentApi()
        val controller = AppointmentsController(apptApi, FakeCatalogApi(), FakeBillingApi(), auth) { "idem-a4" }

        val list = controller.loadAppointments("pt-1") as ApptOutcome.Success
        assertEquals(1, list.data.size)
        assertEquals("TS.BS Nguyễn Minh Anh", list.data.first().doctorName)
        assertEquals("PAID", list.data.first().charge?.state)

        val reschOk = controller.reschedule("appt-1", "slot-2", 1)
        assertTrue(reschOk is ApptOutcome.Success)
        assertEquals("lease-AP-013", apptApi.rescheduleLease)
        assertEquals("slot-2", apptApi.capturedReschedule?.newSlotId)
        assertEquals(1, apptApi.capturedReschedule?.expectedVersion)

        apptApi.rescheduleResponse = conflict409("RESCHEDULE_WINDOW_CLOSED")
        val reschFail = controller.reschedule("appt-1", "slot-3", 2) as ApptOutcome.Failure
        assertEquals("RESCHEDULE_WINDOW_CLOSED", reschFail.errorCode)

        val blankReason = controller.cancel("appt-1", "   ", 1)
        assertTrue(blankReason is ApptOutcome.Failure)

        val cancelOk = controller.cancel("appt-1", "Thay đổi kế hoạch", 1)
        assertTrue(cancelOk is ApptOutcome.Success)
        assertEquals("lease-AP-014", apptApi.cancelLease)
        assertEquals("Thay đổi kế hoạch", apptApi.capturedCancel?.reasonCode)

        apptApi.cancelResponse = conflict409("CANCELLATION_WINDOW_CLOSED")
        val cancelFail = controller.cancel("appt-1", "Thay đổi kế hoạch", 1) as ApptOutcome.Failure
        assertEquals("CANCELLATION_WINDOW_CLOSED", cancelFail.errorCode)
    }

    @Test
    fun notificationController_listsAndMarksReadWithIdempotencyKey() = runTest {
        val api = FakeNotificationApi()
        val controller = NotificationController(api) { "idem-noti-1" }

        val list = controller.listNotifications() as ApptOutcome.Success
        assertEquals(1, list.data.size)

        val read = controller.markAsRead("noti-1") as ApptOutcome.Success
        assertEquals("noti-1", read.data.notificationId)
        assertEquals("idem-noti-1", api.capturedReadKey)
    }
}
