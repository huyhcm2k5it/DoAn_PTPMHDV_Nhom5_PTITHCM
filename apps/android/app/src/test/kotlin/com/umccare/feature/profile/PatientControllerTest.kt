package com.umccare.feature.profile

import com.umccare.core.network.ApiEnvelope
import com.umccare.core.network.ApiMeta
import com.umccare.core.network.AuthApi
import com.umccare.core.network.AuthData
import com.umccare.core.network.CreatePatientRequest
import com.umccare.core.network.ForgotPasswordData
import com.umccare.core.network.ForgotPasswordRequest
import com.umccare.core.network.LoginRequest
import com.umccare.core.network.LogoutData
import com.umccare.core.network.LogoutRequest
import com.umccare.core.network.OtpResendData
import com.umccare.core.network.OtpResendRequest
import com.umccare.core.network.OtpVerifyData
import com.umccare.core.network.OtpVerifyRequest
import com.umccare.core.network.PatientApi
import com.umccare.core.network.PatientDto
import com.umccare.core.network.PatientListData
import com.umccare.core.network.PatientSingleData
import com.umccare.core.network.RefreshData
import com.umccare.core.network.RefreshRequest
import com.umccare.core.network.RegisterData
import com.umccare.core.network.RegisterRequest
import com.umccare.core.network.ResetPasswordData
import com.umccare.core.network.ResetPasswordRequest
import com.umccare.core.network.SessionData
import com.umccare.core.network.UpdatePatientRequest
import kotlinx.coroutines.test.runTest
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.ResponseBody.Companion.toResponseBody
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import retrofit2.Call
import retrofit2.Response
import java.time.LocalDate

class PatientControllerTest {

    private val samplePatient = PatientDto(
        id = "patient-1",
        ownerUserId = "user-1",
        relation = "SELF",
        fullName = "Nguyễn Hoàng Nam",
        birthDate = "1995-08-20",
        sex = "MALE",
        bhytSelfDeclared = "DN4790123456789",
        contactPhone = "0912345678",
        address = "TP.HCM",
        active = true,
        version = 2
    )

    private class FakeLeaseAuthApi : AuthApi {
        val requestedActions = mutableListOf<String?>()
        var leaseValue: String? = "signed-lease-token"

        override suspend fun getSession(action: String?): Response<ApiEnvelope<SessionData>> {
            requestedActions += action
            return Response.success(
                ApiEnvelope(
                    data = SessionData("user-1", "PATIENT", emptyList(), "2026-12-03T18:00:00Z", leaseValue),
                    error = null,
                    meta = ApiMeta("corr-lease")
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

    private inner class FakePatientApi : PatientApi {
        var capturedKey: String? = null
        var capturedLease: String? = null
        var capturedUpdateReq: UpdatePatientRequest? = null
        var updateResponse: Response<ApiEnvelope<PatientSingleData>> = Response.success(
            ApiEnvelope(PatientSingleData(samplePatient.copy(version = 3)), null, ApiMeta("corr-upd"))
        )

        override suspend fun listPatients(page: Int, limit: Int): Response<ApiEnvelope<PatientListData>> =
            Response.success(
                ApiEnvelope(PatientListData(listOf(samplePatient), 1), null, ApiMeta("corr-list"))
            )

        override suspend fun createPatient(
            idempotencyKey: String,
            authorizationLease: String,
            req: CreatePatientRequest
        ): Response<ApiEnvelope<PatientSingleData>> {
            capturedKey = idempotencyKey
            capturedLease = authorizationLease
            return Response.success(
                201,
                ApiEnvelope(PatientSingleData(samplePatient), null, ApiMeta("corr-create"))
            )
        }

        override suspend fun updatePatient(
            patientId: String,
            idempotencyKey: String,
            authorizationLease: String,
            req: UpdatePatientRequest
        ): Response<ApiEnvelope<PatientSingleData>> {
            capturedKey = idempotencyKey
            capturedLease = authorizationLease
            capturedUpdateReq = req
            return updateResponse
        }
    }

    @Test
    fun validationHelpers_checkNameBirthDateAndPhone() {
        val today = LocalDate.of(2026, 12, 3)
        assertFalse(PatientController.isValidFullName("A"))
        assertTrue(PatientController.isValidFullName("An"))

        assertTrue(PatientController.isValidBirthDate("1995-08-20", today))
        assertFalse(PatientController.isValidBirthDate("2026-02-30", today))
        assertFalse(PatientController.isValidBirthDate("2026-12-04", today))
        assertFalse(PatientController.isValidBirthDate("20-08-1995", today))

        assertTrue(PatientController.isValidOptionalPhone(null))
        assertTrue(PatientController.isValidOptionalPhone(""))
        assertTrue(PatientController.isValidOptionalPhone("0912 345 678"))
        assertFalse(PatientController.isValidOptionalPhone("12345"))
    }

    @Test
    fun listCreateAndUpdate_sendLeaseAndHandle409Conflict() = runTest {
        val authApi = FakeLeaseAuthApi()
        val patientApi = FakePatientApi()
        val controller = PatientController(patientApi, authApi) { "idem-pt-1" }

        val listRes = controller.listProfiles() as PatientOutcome.Success
        assertEquals(1, listRes.data.size)

        val createRes = controller.createProfile(
            relation = "SELF",
            fullName = "Nguyễn Hoàng Nam",
            birthDate = "1995-08-20",
            sex = "MALE",
            bhytSelfDeclared = "DN479",
            contactPhone = "0912 345 678",
            address = "TP.HCM"
        )
        assertTrue(createRes is PatientOutcome.Success)
        assertEquals(listOf("PT-003"), authApi.requestedActions)
        assertEquals("idem-pt-1", patientApi.capturedKey)
        assertEquals("signed-lease-token", patientApi.capturedLease)

        val errJson = """{"error":{"code":"STATE_CONFLICT","message":"Version mismatch"},"meta":{"correlationId":"c1"}}"""
        patientApi.updateResponse = Response.error(409, errJson.toResponseBody("application/json".toMediaType()))

        val conflictRes = controller.updateProfile(
            patientId = "patient-1",
            expectedVersion = 2,
            fullName = "Nguyễn Hoàng Nam",
            birthDate = "1995-08-20",
            sex = "MALE",
            bhytSelfDeclared = null,
            contactPhone = null,
            address = null
        ) as PatientOutcome.Failure

        assertEquals(listOf("PT-003", "PT-005"), authApi.requestedActions)
        assertEquals(2, patientApi.capturedUpdateReq?.expectedVersion)
        assertEquals("STATE_CONFLICT", conflictRes.errorCode)
        assertEquals(409, conflictRes.httpStatus)
    }
}
