package com.umccare.feature.booking

import com.umccare.core.network.ApiEnvelope
import com.umccare.core.network.ApiMeta
import com.umccare.core.network.AppointmentApi
import com.umccare.core.network.AppointmentCancelledData
import com.umccare.core.network.AppointmentDetailData
import com.umccare.core.network.AppointmentHoldDto
import com.umccare.core.network.AppointmentListData
import com.umccare.core.network.AppointmentRescheduledData
import com.umccare.core.network.AuthApi
import com.umccare.core.network.AuthData
import com.umccare.core.network.AvailableSlotDto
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
import com.umccare.core.network.RescheduleAppointmentRequest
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
import com.umccare.core.network.OtpResendData
import com.umccare.core.network.OtpResendRequest
import com.umccare.core.network.OtpVerifyData
import com.umccare.core.network.OtpVerifyRequest
import com.umccare.core.network.PaymentDto
import com.umccare.core.network.PaymentSimulateData
import com.umccare.core.network.PaymentSimulateRequest
import com.umccare.core.network.PaymentSimulateResponse
import com.umccare.core.network.ReceiptDto
import com.umccare.core.network.ReceiptSingleData
import com.umccare.core.network.RefreshData
import com.umccare.core.network.RefreshRequest
import com.umccare.core.network.RegisterData
import com.umccare.core.network.RegisterRequest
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

class BookingControllerTest {

    private class FakeLeaseAuthApi : AuthApi {
        val actions = mutableListOf<String?>()
        override suspend fun getSession(action: String?): Response<ApiEnvelope<SessionData>> {
            actions += action
            return Response.success(
                ApiEnvelope(
                    SessionData("u-1", "PATIENT", emptyList(), "2026-12-03T22:00:00Z", "lease-$action"),
                    null,
                    ApiMeta("c-lease")
                )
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
        override suspend fun listDepartments(): Response<ApiEnvelope<DepartmentListData>> =
            Response.success(
                ApiEnvelope(
                    DepartmentListData(listOf(DepartmentDto("d-1", "TIM", "Tim mạch", "ACTIVE"))),
                    null,
                    ApiMeta("c-1")
                )
            )

        override suspend fun listDoctors(departmentId: String?): Response<ApiEnvelope<DoctorListData>> =
            Response.success(
                ApiEnvelope(
                    DoctorListData(listOf(DoctorDto("doc-1", "d-1", "TS.BS Nguyễn Minh Anh", "ACTIVE"))),
                    null,
                    ApiMeta("c-2")
                )
            )

        override suspend fun listMedicalServices(departmentId: String?): Response<ApiEnvelope<MedicalServiceListData>> =
            Response.success(
                ApiEnvelope(
                    MedicalServiceListData(listOf(MedicalServiceDto("svc-1", "d-1", "KHAM_TM", "Khám Tim mạch", "ACTIVE", ServicePriceDto(150000L)))),
                    null,
                    ApiMeta("c-3")
                )
            )
    }

    private class FakeAppointmentApi : AppointmentApi {
        var holdResponse: Response<ApiEnvelope<AppointmentHoldDto>> = Response.success(
            201,
            ApiEnvelope(AppointmentHoldDto("hold-1", "2026-12-03T20:10:00Z", "HELD", "slot-1"), null, ApiMeta("c-h"))
        )
        var createApptResponse: Response<ApiEnvelope<AppointmentDetailData>> = Response.success(
            202,
            ApiEnvelope(AppointmentDetailData("req-1", "appt-1", "PENDING_PAYMENT", "/api/v1/appointments/appt-1"), null, ApiMeta("c-a"))
        )
        var capturedHoldLease: String? = null
        var capturedApptLease: String? = null

        override suspend fun listAvailableSlots(doctorId: String, serviceId: String, date: String): Response<ApiEnvelope<AvailableSlotListData>> =
            Response.success(
                ApiEnvelope(
                    AvailableSlotListData(listOf(AvailableSlotDto("slot-1", "sch-1", doctorId, serviceId, "${date}T08:00:00Z", "${date}T08:30:00Z", 2))),
                    null,
                    ApiMeta("c-s")
                )
            )

        override suspend fun createHold(idempotencyKey: String, authorizationLease: String, req: CreateHoldRequest): Response<ApiEnvelope<AppointmentHoldDto>> {
            capturedHoldLease = authorizationLease
            return holdResponse
        }

        override suspend fun releaseHold(holdId: String, idempotencyKey: String, authorizationLease: String): Response<ApiEnvelope<HoldReleaseData>> =
            Response.success(ApiEnvelope(HoldReleaseData(holdId, "RELEASED"), null, ApiMeta("c-r")))

        override suspend fun createAppointment(idempotencyKey: String, authorizationLease: String, req: CreateAppointmentRequest): Response<ApiEnvelope<AppointmentDetailData>> {
            capturedApptLease = authorizationLease
            return createApptResponse
        }

        override suspend fun getAppointment(appointmentId: String): Response<ApiEnvelope<AppointmentDetailData>> =
            Response.success(ApiEnvelope(AppointmentDetailData(appointmentId = appointmentId, state = "CONFIRMED"), null, ApiMeta("c-g")))

        override suspend fun getPatientAppointments(patientId: String, limit: Int): Response<ApiEnvelope<AppointmentListData>> =
            Response.success(ApiEnvelope(AppointmentListData(emptyList(), 0), null, ApiMeta("c-p")))

        override suspend fun rescheduleAppointment(
            appointmentId: String,
            idempotencyKey: String,
            authorizationLease: String,
            req: RescheduleAppointmentRequest
        ): Response<ApiEnvelope<AppointmentRescheduledData>> = error("unused")

        override suspend fun cancelAppointment(
            appointmentId: String,
            idempotencyKey: String,
            authorizationLease: String,
            req: CancelAppointmentRequest
        ): Response<ApiEnvelope<AppointmentCancelledData>> = error("unused")
    }

    private class FakeBillingApi : BillingApi {
        var capturedPayKey: String? = null
        var capturedPayLease: String? = null
        var capturedStripeSessionKey: String? = null
        var capturedStripeSessionLease: String? = null
        var capturedStripeConfirmLease: String? = null
        var stripeConfirmResponse: Response<ApiEnvelope<StripeConfirmData>> = Response.success(
            202,
            ApiEnvelope(
                StripeConfirmData("req-sc", "pay-sc", "PENDING", "/api/v1/charges/chg-1", "chg-1", "APPOINTMENT", "appt-1"),
                null,
                ApiMeta("c-sc")
            )
        )
        val charge = ChargeDto("chg-1", "pt-1", "APPOINTMENT", "appt-1", 150000L, "PAID")

        override suspend fun getPatientCharges(patientId: String): Response<ChargeListResponse> =
            Response.success(ChargeListResponse(ChargeListData(listOf(charge), 1), null, ApiMeta("c-bc")))

        override suspend fun getChargeDetail(chargeId: String): Response<ApiEnvelope<ChargeDetailData>> =
            Response.success(
                ApiEnvelope(
                    ChargeDetailData(
                        charge = charge,
                        latestPayment = PaymentDto("pay-1", "rec-1", "tx-1", 150000L, "SUCCEEDED", "SIMULATE"),
                        saga = null,
                        refundState = "NONE",
                        receiptId = "rec-1"
                    ),
                    null,
                    ApiMeta("c-cd")
                )
            )

        override suspend fun simulatePayment(
            idempotencyKey: String,
            authorizationLease: String,
            req: PaymentSimulateRequest
        ): Response<PaymentSimulateResponse> {
            capturedPayKey = idempotencyKey
            capturedPayLease = authorizationLease
            return Response.success(
                202,
                PaymentSimulateResponse(PaymentSimulateData("req-p", "pay-1", "PENDING", "/api/v1/charges/chg-1"), null, ApiMeta("c-ps"))
            )
        }

        override suspend fun createStripeCheckoutSession(
            idempotencyKey: String,
            authorizationLease: String,
            req: StripeCheckoutSessionRequest
        ): Response<ApiEnvelope<StripeCheckoutSessionData>> {
            capturedStripeSessionKey = idempotencyKey
            capturedStripeSessionLease = authorizationLease
            return Response.success(
                ApiEnvelope(
                    StripeCheckoutSessionData("cs_test_123", "https://checkout.stripe.com/c/pay/cs_test_123", req.chargeId, 150000L, "vnd"),
                    null,
                    ApiMeta("c-scs")
                )
            )
        }

        override suspend fun confirmStripePayment(
            authorizationLease: String,
            req: StripeConfirmRequest
        ): Response<ApiEnvelope<StripeConfirmData>> {
            capturedStripeConfirmLease = authorizationLease
            return stripeConfirmResponse
        }

        override suspend fun getReceipt(receiptId: String): Response<ApiEnvelope<ReceiptSingleData>> =
            Response.success(
                ApiEnvelope(
                    ReceiptSingleData(ReceiptDto(receiptId, "BN-20261203-01", "pay-1", "chg-1", 150000L, "2026-12-03T12:00:00Z")),
                    null,
                    ApiMeta("c-rec")
                )
            )
    }

    private fun <T> conflictError(code: String): Response<ApiEnvelope<T>> {
        val json = """{"error":{"code":"$code","message":"Conflict"},"meta":{"correlationId":"c-err"}}"""
        return Response.error(409, json.toResponseBody("application/json".toMediaType()))
    }

    @Test
    fun bookingAndPaymentFlow_usesCorrectLeasesAndMapsConflicts() = runTest {
        val authApi = FakeLeaseAuthApi()
        val catalogApi = FakeCatalogApi()
        val apptApi = FakeAppointmentApi()
        val billingApi = FakeBillingApi()
        val controller = BookingController(catalogApi, apptApi, billingApi, authApi) { "idem-bk" }

        val cat = controller.loadCatalog() as BookingOutcome.Success
        assertEquals(1, cat.data.departments.size)

        val holdOk = controller.createHold("pt-1", "slot-1")
        assertTrue(holdOk is BookingOutcome.Success)
        assertEquals("lease-AP-008", apptApi.capturedHoldLease)

        apptApi.holdResponse = conflictError("SLOT_FULL")
        val slotFull = controller.createHold("pt-1", "slot-1") as BookingOutcome.Failure
        assertEquals("SLOT_FULL", slotFull.errorCode)

        val apptOk = controller.createAppointment("pt-1", "hold-1")
        assertTrue(apptOk is BookingOutcome.Success)
        assertEquals("lease-AP-010", apptApi.capturedApptLease)

        apptApi.createApptResponse = conflictError("HOLD_EXPIRED")
        val holdExp = controller.createAppointment("pt-1", "hold-1") as BookingOutcome.Failure
        assertEquals("HOLD_EXPIRED", holdExp.errorCode)

        val payOk = controller.simulatePayment("chg-1", "idem-pay-1", "tx-1")
        assertTrue(payOk is BookingOutcome.Success)
        assertEquals("idem-pay-1", billingApi.capturedPayKey)
        assertEquals("lease-BI-004", billingApi.capturedPayLease)

        val detail = controller.getChargeDetail("chg-1") as BookingOutcome.Success
        assertEquals("SUCCEEDED", detail.data.latestPayment?.state)
        assertEquals("rec-1", detail.data.receiptId)

        val receipt = controller.getReceipt("rec-1") as BookingOutcome.Success
        assertEquals("BN-20261203-01", receipt.data.receiptNo)
    }

    @Test
    fun remainingSeconds_handlesValidExpiredAndInvalidTimestamps() {
        assertEquals(120L, BookingController.remainingSeconds("2026-12-03T10:02:00Z", 1796292000L))
        assertEquals(0L, BookingController.remainingSeconds("2026-12-03T09:59:00Z", 1796292000L))
        assertEquals(0L, BookingController.remainingSeconds("not-a-timestamp", 1796292000L))
    }

    @Test
    fun createStripeCheckoutSession_acquiresLeaseAndReturnsCheckoutUrl() = runTest {
        val authApi = FakeLeaseAuthApi()
        val billingApi = FakeBillingApi()
        val controller = BookingController(FakeCatalogApi(), FakeAppointmentApi(), billingApi, authApi) { "idem-stripe" }

        val res = controller.createStripeCheckoutSession("chg-1", "idem-stripe-1")
        assertTrue(res is BookingOutcome.Success)
        val data = (res as BookingOutcome.Success).data
        assertEquals("cs_test_123", data.sessionId)
        assertEquals("https://checkout.stripe.com/c/pay/cs_test_123", data.checkoutUrl)
        assertEquals("idem-stripe-1", billingApi.capturedStripeSessionKey)
        assertEquals("lease-BI-004", billingApi.capturedStripeSessionLease)
    }

    @Test
    fun confirmStripePayment_accepts202AndMapsPaymentNotCompleted() = runTest {
        val authApi = FakeLeaseAuthApi()
        val billingApi = FakeBillingApi()
        val controller = BookingController(FakeCatalogApi(), FakeAppointmentApi(), billingApi, authApi)

        val ok = controller.confirmStripePayment("cs_test_123")
        assertTrue(ok is BookingOutcome.Success)
        assertEquals("PENDING", (ok as BookingOutcome.Success).data.state)
        assertEquals("lease-BI-004", billingApi.capturedStripeConfirmLease)

        billingApi.stripeConfirmResponse = conflictError("PAYMENT_NOT_COMPLETED")
        val unpaid = controller.confirmStripePayment("cs_test_123")
        assertTrue(unpaid is BookingOutcome.Failure)
        val fail = unpaid as BookingOutcome.Failure
        assertEquals("PAYMENT_NOT_COMPLETED", fail.errorCode)
        assertEquals("Giao dịch Stripe chưa hoàn tất thanh toán.", fail.message)
    }
}
