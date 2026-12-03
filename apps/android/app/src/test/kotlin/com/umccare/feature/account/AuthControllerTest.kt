package com.umccare.feature.account

import com.umccare.core.network.ApiEnvelope
import com.umccare.core.network.ApiMeta
import com.umccare.core.network.AuthApi
import com.umccare.core.network.AuthData
import com.umccare.core.network.ForgotPasswordData
import com.umccare.core.network.ForgotPasswordRequest
import com.umccare.core.network.LoginRequest
import com.umccare.core.network.LogoutData
import com.umccare.core.network.LogoutRequest
import com.umccare.core.network.OtpResendData
import com.umccare.core.network.OtpResendRequest
import com.umccare.core.network.OtpVerifyData
import com.umccare.core.network.OtpVerifyRequest
import com.umccare.core.network.RefreshData
import com.umccare.core.network.RefreshRequest
import com.umccare.core.network.RegisterData
import com.umccare.core.network.RegisterRequest
import com.umccare.core.network.ResetPasswordData
import com.umccare.core.network.ResetPasswordRequest
import com.umccare.core.network.SessionData
import com.umccare.core.session.InMemoryTokenStore
import com.umccare.core.session.SessionManager
import kotlinx.coroutines.test.runTest
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.ResponseBody.Companion.toResponseBody
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import retrofit2.Call
import retrofit2.Response
import java.io.IOException

class AuthControllerTest {

    private inner class FakeAuthApi : AuthApi {
        val capturedKeys = mutableListOf<String>()
        var loginHandler: (LoginRequest) -> Response<ApiEnvelope<AuthData>> = {
            Response.success(
                envelope(AuthData("acc-1", "ref-1", "PATIENT", 900))
            )
        }
        var sessionHandler: () -> Response<ApiEnvelope<SessionData>> = {
            Response.success(
                envelope(SessionData("user-uuid-123", "PATIENT", emptyList(), "2026-12-03T16:00:00Z", null))
            )
        }
        var registerHandler: (RegisterRequest) -> Response<ApiEnvelope<RegisterData>> = {
            Response.success(201, envelope(RegisterData("user-uuid-1", "PENDING_VERIFICATION", "2026-12-03T16:05:00Z")))
        }
        var verifyOtpHandler: (OtpVerifyRequest) -> Response<ApiEnvelope<OtpVerifyData>> = {
            Response.success(envelope(OtpVerifyData(true, "ACTIVE")))
        }
        var resendOtpHandler: (OtpResendRequest) -> Response<ApiEnvelope<OtpResendData>> = {
            Response.success(envelope(OtpResendData(true, 60)))
        }
        var forgotHandler: (ForgotPasswordRequest) -> Response<ApiEnvelope<ForgotPasswordData>> = {
            Response.success(envelope(ForgotPasswordData(true, 60)))
        }
        var resetHandler: (ResetPasswordRequest) -> Response<ApiEnvelope<ResetPasswordData>> = {
            Response.success(envelope(ResetPasswordData(true)))
        }
        var logoutHandler: (LogoutRequest) -> Response<ApiEnvelope<LogoutData>> = {
            Response.success(envelope(LogoutData(true)))
        }

        override suspend fun register(idempotencyKey: String, req: RegisterRequest): Response<ApiEnvelope<RegisterData>> {
            capturedKeys += idempotencyKey
            return registerHandler(req)
        }

        override suspend fun verifyOtp(idempotencyKey: String, req: OtpVerifyRequest): Response<ApiEnvelope<OtpVerifyData>> {
            capturedKeys += idempotencyKey
            return verifyOtpHandler(req)
        }

        override suspend fun resendOtp(idempotencyKey: String, req: OtpResendRequest): Response<ApiEnvelope<OtpResendData>> {
            capturedKeys += idempotencyKey
            return resendOtpHandler(req)
        }

        override suspend fun login(idempotencyKey: String, req: LoginRequest): Response<ApiEnvelope<AuthData>> {
            capturedKeys += idempotencyKey
            return loginHandler(req)
        }

        override fun refreshSync(idempotencyKey: String, req: RefreshRequest): Call<ApiEnvelope<RefreshData>> {
            throw UnsupportedOperationException("Not used directly by AuthController")
        }

        override suspend fun logout(idempotencyKey: String, req: LogoutRequest): Response<ApiEnvelope<LogoutData>> {
            capturedKeys += idempotencyKey
            return logoutHandler(req)
        }

        override suspend fun forgotPassword(idempotencyKey: String, req: ForgotPasswordRequest): Response<ApiEnvelope<ForgotPasswordData>> {
            capturedKeys += idempotencyKey
            return forgotHandler(req)
        }

        override suspend fun resetPassword(idempotencyKey: String, req: ResetPasswordRequest): Response<ApiEnvelope<ResetPasswordData>> {
            capturedKeys += idempotencyKey
            return resetHandler(req)
        }

        override suspend fun getSession(action: String?): Response<ApiEnvelope<SessionData>> = sessionHandler()
    }

    private fun <T> envelope(data: T) = ApiEnvelope(data = data, error = null, meta = ApiMeta("corr-1"))

    private fun <T> errorResponse(status: Int, code: String, message: String): Response<ApiEnvelope<T>> {
        val json = """{"error":{"code":"$code","message":"$message"},"meta":{"correlationId":"corr-err"}}"""
        return Response.error(status, json.toResponseBody("application/json".toMediaType()))
    }

    @Test
    fun validationHelpers_coverEdgeCases() {
        assertTrue(AuthController.isValidPhone("0912 345 678"))
        assertTrue(AuthController.isValidPhone("123456789"))
        assertFalse(AuthController.isValidPhone("12345678"))
        assertFalse(AuthController.isValidPhone("123456789012"))

        assertTrue(AuthController.isValidEmail("patient@umccare.vn"))
        assertFalse(AuthController.isValidEmail("invalid-email"))

        assertFalse(AuthController.isValidPassword("1234567"))
        assertTrue(AuthController.isValidPassword("12345678"))
        assertTrue(AuthController.isValidPassword("a".repeat(128)))
        assertFalse(AuthController.isValidPassword("a".repeat(129)))

        assertFalse(AuthController.isValidOtp("12345"))
        assertTrue(AuthController.isValidOtp("123456"))
    }

    @Test
    fun login_rejectsDoctorAndStaff_andLeavesSessionCleared() = runTest {
        val api = FakeAuthApi()
        val sessionManager = SessionManager(InMemoryTokenStore())
        val controller = AuthController(api, sessionManager) { "key-1" }

        api.loginHandler = { Response.success(envelope(AuthData("acc", "ref", "DOCTOR", 900))) }
        val doctorOutcome = controller.login("0912345678", "Password123")
        assertTrue(doctorOutcome is AuthOutcome.Failure)
        assertEquals("FORBIDDEN_ACTOR", (doctorOutcome as AuthOutcome.Failure).errorCode)
        assertFalse(sessionManager.isLoggedIn())

        api.loginHandler = { Response.success(envelope(AuthData("acc", "ref", "STAFF", 900))) }
        val staffOutcome = controller.login("0912345678", "Password123")
        assertTrue(staffOutcome is AuthOutcome.Failure)
        assertFalse(sessionManager.isLoggedIn())
    }

    @Test
    fun login_asPatient_savesTokensAndPopulatesUserIdFromSession() = runTest {
        val api = FakeAuthApi()
        val sessionManager = SessionManager(InMemoryTokenStore())
        val controller = AuthController(api, sessionManager) { "idem-login-1" }

        val outcome = controller.login("0912 345 678", "Password123")
        assertTrue(outcome is AuthOutcome.Success)
        assertEquals(listOf("idem-login-1"), api.capturedKeys)
        assertTrue(sessionManager.isPatientSession())
        assertEquals("acc-1", sessionManager.getAccessToken())
        assertEquals("ref-1", sessionManager.getRefreshToken())
        assertEquals("user-uuid-123", sessionManager.getUserId())
        assertEquals("0912345678", sessionManager.getPhone())
    }

    @Test
    fun registerAndRecoveryFlows_andOtpErrorMappings() = runTest {
        val api = FakeAuthApi()
        val sessionManager = SessionManager(InMemoryTokenStore())
        val controller = AuthController(api, sessionManager) { "idem-key" }

        assertTrue(controller.register("0912345678", "user@example.com", "Password123") is AuthOutcome.Success)
        assertTrue(controller.verifyOtp("0912345678", "REGISTER", "123456") is AuthOutcome.Success)
        assertTrue(controller.forgotPassword("0912345678") is AuthOutcome.Success)
        assertTrue(controller.verifyOtp("0912345678", "RESET", "654321") is AuthOutcome.Success)
        assertTrue(controller.resetPassword("0912345678", "654321", "NewPass123") is AuthOutcome.Success)

        api.verifyOtpHandler = { errorResponse(409, "OTP_EXPIRED", "Expired") }
        val expired = controller.verifyOtp("0912345678", "REGISTER", "111111") as AuthOutcome.Failure
        assertEquals("OTP_EXPIRED", expired.errorCode)
        assertTrue(expired.message.contains("hết hạn"))

        api.resetHandler = { errorResponse(409, "OTP_ALREADY_USED", "Used") }
        val used = controller.resetPassword("0912345678", "111111", "NewPass123") as AuthOutcome.Failure
        assertEquals("OTP_ALREADY_USED", used.errorCode)
        assertTrue(used.message.contains("được sử dụng"))

        api.resendOtpHandler = { errorResponse(429, "RATE_LIMITED", "Too many requests") }
        val rateLimited = controller.resendOtp("0912345678", "REGISTER") as AuthOutcome.Failure
        assertEquals(429, rateLimited.httpStatus)
        assertTrue(rateLimited.message.contains("giới hạn"))
    }

    @Test
    fun logout_clearsSessionEvenWhenNetworkThrows() = runTest {
        val api = FakeAuthApi()
        val store = InMemoryTokenStore()
        val sessionManager = SessionManager(store)
        sessionManager.saveTokens("acc", "ref", "uid", "PATIENT", "0912345678")
        val controller = AuthController(api, sessionManager) { "idem-logout" }

        api.logoutHandler = { throw IOException("Network down") }
        controller.logout()

        assertFalse(sessionManager.isLoggedIn())
        assertNull(sessionManager.getAccessToken())
        assertNull(sessionManager.getRefreshToken())
        assertNull(sessionManager.getUserId())
    }
}
