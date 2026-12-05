package com.umccare.core.network

import retrofit2.Call
import retrofit2.Response
import retrofit2.http.Body
import retrofit2.http.DELETE
import retrofit2.http.GET
import retrofit2.http.Header
import retrofit2.http.PATCH
import retrofit2.http.POST
import retrofit2.http.Path
import retrofit2.http.Query

interface AuthApi {
    @POST("/api/v1/auth/register")
    suspend fun register(
        @Header("Idempotency-Key") idempotencyKey: String,
        @Body req: RegisterRequest
    ): Response<ApiEnvelope<RegisterData>>

    @POST("/api/v1/auth/otp/verify")
    suspend fun verifyOtp(
        @Header("Idempotency-Key") idempotencyKey: String,
        @Body req: OtpVerifyRequest
    ): Response<ApiEnvelope<OtpVerifyData>>

    @POST("/api/v1/auth/otp/resend")
    suspend fun resendOtp(
        @Header("Idempotency-Key") idempotencyKey: String,
        @Body req: OtpResendRequest
    ): Response<ApiEnvelope<OtpResendData>>

    @POST("/api/v1/auth/login")
    suspend fun login(
        @Header("Idempotency-Key") idempotencyKey: String,
        @Body req: LoginRequest
    ): Response<ApiEnvelope<AuthData>>

    @POST("/api/v1/auth/refresh")
    fun refreshSync(
        @Header("Idempotency-Key") idempotencyKey: String,
        @Body req: RefreshRequest
    ): Call<ApiEnvelope<RefreshData>>

    @POST("/api/v1/auth/logout")
    suspend fun logout(
        @Header("Idempotency-Key") idempotencyKey: String,
        @Body req: LogoutRequest
    ): Response<ApiEnvelope<LogoutData>>

    @POST("/api/v1/auth/password/forgot")
    suspend fun forgotPassword(
        @Header("Idempotency-Key") idempotencyKey: String,
        @Body req: ForgotPasswordRequest
    ): Response<ApiEnvelope<ForgotPasswordData>>

    @POST("/api/v1/auth/password/reset")
    suspend fun resetPassword(
        @Header("Idempotency-Key") idempotencyKey: String,
        @Body req: ResetPasswordRequest
    ): Response<ApiEnvelope<ResetPasswordData>>

    @GET("/api/v1/auth/session")
    suspend fun getSession(
        @Query("action") action: String? = null
    ): Response<ApiEnvelope<SessionData>>
}

interface PatientApi {
    @GET("/api/v1/patients")
    suspend fun listPatients(
        @Query("page") page: Int = 1,
        @Query("limit") limit: Int = 50
    ): Response<ApiEnvelope<PatientListData>>

    @POST("/api/v1/patients")
    suspend fun createPatient(
        @Header("Idempotency-Key") idempotencyKey: String,
        @Header("X-Authorization-Lease") authorizationLease: String,
        @Body req: CreatePatientRequest
    ): Response<ApiEnvelope<PatientSingleData>>

    @PATCH("/api/v1/patients/{patientId}")
    suspend fun updatePatient(
        @Path("patientId") patientId: String,
        @Header("Idempotency-Key") idempotencyKey: String,
        @Header("X-Authorization-Lease") authorizationLease: String,
        @Body req: UpdatePatientRequest
    ): Response<ApiEnvelope<PatientSingleData>>
}

interface CatalogApi {
    @GET("/api/v1/departments")
    suspend fun listDepartments(): Response<ApiEnvelope<DepartmentListData>>

    @GET("/api/v1/doctors")
    suspend fun listDoctors(
        @Query("departmentId") departmentId: String? = null
    ): Response<ApiEnvelope<DoctorListData>>

    @GET("/api/v1/medical-services")
    suspend fun listMedicalServices(
        @Query("departmentId") departmentId: String? = null
    ): Response<ApiEnvelope<MedicalServiceListData>>
}

interface AppointmentApi {
    @GET("/api/v1/slots/available")
    suspend fun listAvailableSlots(
        @Query("doctorId") doctorId: String,
        @Query("serviceId") serviceId: String,
        @Query("date") date: String
    ): Response<ApiEnvelope<AvailableSlotListData>>

    @POST("/api/v1/appointment-holds")
    suspend fun createHold(
        @Header("Idempotency-Key") idempotencyKey: String,
        @Header("X-Authorization-Lease") authorizationLease: String,
        @Body req: CreateHoldRequest
    ): Response<ApiEnvelope<AppointmentHoldDto>>

    @DELETE("/api/v1/appointment-holds/{holdId}")
    suspend fun releaseHold(
        @Path("holdId") holdId: String,
        @Header("Idempotency-Key") idempotencyKey: String,
        @Header("X-Authorization-Lease") authorizationLease: String
    ): Response<ApiEnvelope<HoldReleaseData>>

    @POST("/api/v1/appointments")
    suspend fun createAppointment(
        @Header("Idempotency-Key") idempotencyKey: String,
        @Header("X-Authorization-Lease") authorizationLease: String,
        @Body req: CreateAppointmentRequest
    ): Response<ApiEnvelope<AppointmentDetailData>>

    @GET("/api/v1/appointments/{appointmentId}")
    suspend fun getAppointment(
        @Path("appointmentId") appointmentId: String
    ): Response<ApiEnvelope<AppointmentDetailData>>

    @GET("/api/v1/patients/{patientId}/appointments")
    suspend fun getPatientAppointments(
        @Path("patientId") patientId: String,
        @Query("limit") limit: Int = 5
    ): Response<ApiEnvelope<AppointmentListData>>

    @POST("/api/v1/appointments/{appointmentId}/reschedule")
    suspend fun rescheduleAppointment(
        @Path("appointmentId") appointmentId: String,
        @Header("Idempotency-Key") idempotencyKey: String,
        @Header("X-Authorization-Lease") authorizationLease: String,
        @Body req: RescheduleAppointmentRequest
    ): Response<ApiEnvelope<AppointmentRescheduledData>>

    @POST("/api/v1/appointments/{appointmentId}/cancel")
    suspend fun cancelAppointment(
        @Path("appointmentId") appointmentId: String,
        @Header("Idempotency-Key") idempotencyKey: String,
        @Header("X-Authorization-Lease") authorizationLease: String,
        @Body req: CancelAppointmentRequest
    ): Response<ApiEnvelope<AppointmentCancelledData>>
}

interface NotificationApi {
    @GET("/api/v1/notifications")
    suspend fun listNotifications(
        @Query("page") page: Int = 1,
        @Query("limit") limit: Int = 50,
        @Query("unreadOnly") unreadOnly: Boolean? = null
    ): Response<ApiEnvelope<NotificationListData>>

    @PATCH("/api/v1/notifications/{notificationId}/read")
    suspend fun markNotificationRead(
        @Path("notificationId") notificationId: String,
        @Header("Idempotency-Key") idempotencyKey: String
    ): Response<ApiEnvelope<NotificationReadData>>
}

interface BillingApi {
    @GET("/api/v1/patients/{patientId}/charges")
    suspend fun getPatientCharges(
        @Path("patientId") patientId: String,
        @Query("page") page: Int = 1,
        @Query("limit") limit: Int = 100
    ): Response<ChargeListResponse>

    @GET("/api/v1/charges/{chargeId}")
    suspend fun getChargeDetail(
        @Path("chargeId") chargeId: String
    ): Response<ApiEnvelope<ChargeDetailData>>

    @POST("/api/v1/payments/simulate")
    suspend fun simulatePayment(
        @Header("Idempotency-Key") idempotencyKey: String,
        @Header("X-Authorization-Lease") authorizationLease: String,
        @Body req: PaymentSimulateRequest
    ): Response<PaymentSimulateResponse>

    @POST("/api/v1/payments/stripe/checkout-session")
    suspend fun createStripeCheckoutSession(
        @Header("Idempotency-Key") idempotencyKey: String,
        @Header("X-Authorization-Lease") authorizationLease: String,
        @Body req: StripeCheckoutSessionRequest
    ): Response<ApiEnvelope<StripeCheckoutSessionData>>

    @POST("/api/v1/payments/stripe/confirm")
    suspend fun confirmStripePayment(
        @Header("Idempotency-Key") idempotencyKey: String,
        @Header("X-Authorization-Lease") authorizationLease: String,
        @Body req: StripeConfirmRequest
    ): Response<ApiEnvelope<StripeConfirmData>>

    @GET("/api/v1/receipts/{receiptId}")
    suspend fun getReceipt(
        @Path("receiptId") receiptId: String
    ): Response<ApiEnvelope<ReceiptSingleData>>
}

interface ClinicalApi {
    @GET("/api/v1/patients/{patientId}/medical-records")
    suspend fun getMedicalRecords(
        @Path("patientId") patientId: String,
        @Header("X-Authorization-Lease") authorizationLease: String
    ): Response<ApiEnvelope<MedicalRecordsData>>
}

interface DiagnosticApi {
    @GET("/api/v1/patients/{patientId}/published-results")
    suspend fun getPublishedResults(
        @Path("patientId") patientId: String,
        @Header("X-Authorization-Lease") authorizationLease: String
    ): Response<ApiEnvelope<PublishedResultsData>>
}

interface PharmacyApi {
    @GET("/api/v1/pharmacy/prescriptions/{prescriptionId}")
    suspend fun getPrescriptionStatus(
        @Path("prescriptionId") prescriptionId: String,
        @Header("X-Authorization-Lease") authorizationLease: String,
        @Query("revision") revision: Int? = null
    ): Response<ApiEnvelope<PharmacyPatientStatusDto>>
}
