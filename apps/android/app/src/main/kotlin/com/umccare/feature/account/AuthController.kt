package com.umccare.feature.account

import com.google.gson.Gson
import com.umccare.core.network.ApiError
import com.umccare.core.network.AuthApi
import com.umccare.core.network.ForgotPasswordData
import com.umccare.core.network.ForgotPasswordRequest
import com.umccare.core.network.LoginRequest
import com.umccare.core.network.LogoutRequest
import com.umccare.core.network.OtpResendData
import com.umccare.core.network.OtpResendRequest
import com.umccare.core.network.OtpVerifyData
import com.umccare.core.network.OtpVerifyRequest
import com.umccare.core.network.RegisterData
import com.umccare.core.network.RegisterRequest
import com.umccare.core.network.ResetPasswordData
import com.umccare.core.network.ResetPasswordRequest
import com.umccare.core.network.SessionData
import com.umccare.core.session.SessionManager
import retrofit2.Response
import java.util.UUID

sealed class AuthOutcome<out T> {
    data class Success<T>(val data: T) : AuthOutcome<T>()
    data class Failure(
        val message: String,
        val errorCode: String? = null,
        val httpStatus: Int? = null
    ) : AuthOutcome<Nothing>()
}

private data class ErrorEnvelope(val error: ApiError?)

class AuthController(
    private val authApi: AuthApi,
    private val sessionManager: SessionManager,
    private val idempotencyKeyProvider: () -> String = { UUID.randomUUID().toString() }
) {
    companion object {
        private val PHONE_REGEX = Regex("^\\d{9,11}$")
        private val EMAIL_REGEX = Regex("^[A-Za-z0-9+_.-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,}$")
        private val OTP_REGEX = Regex("^\\d{6}$")
        private val gson = Gson()

        fun normalizePhone(raw: String): String = raw.replace(Regex("\\s+"), "")
        fun isValidPhone(raw: String): Boolean = PHONE_REGEX.matches(normalizePhone(raw))
        fun isValidEmail(raw: String): Boolean = EMAIL_REGEX.matches(raw.trim())
        fun isValidPassword(pw: String): Boolean =
            pw.codePointCount(0, pw.length) in 8..128
        fun isValidOtp(raw: String): Boolean = OTP_REGEX.matches(raw.trim())

        fun extractApiError(response: Response<*>): ApiError? {
            val raw = try {
                response.errorBody()?.string()
            } catch (_: Exception) {
                null
            }
            if (raw.isNullOrBlank()) return null
            return try {
                gson.fromJson(raw, ErrorEnvelope::class.java)?.error
            } catch (_: Exception) {
                null
            }
        }

        fun mapErrorMessage(
            code: String?,
            serverMessage: String?,
            httpStatus: Int?,
            isLogin: Boolean = false
        ): String = when {
            code == "PHONE_ALREADY_REGISTERED" ->
                "Số điện thoại này đã được đăng ký tài khoản."
            code == "OTP_EXPIRED" ->
                "Mã OTP đã hết hạn. Vui lòng yêu cầu mã mới."
            code == "OTP_ALREADY_USED" ->
                "Mã OTP đã được sử dụng. Vui lòng yêu cầu mã mới."
            code == "OTP_NOT_RESENDABLE_YET" ->
                "Vui lòng chờ hết thời gian đếm ngược trước khi gửi lại mã."
            code == "ACCOUNT_NOT_ACTIVATABLE" ->
                "Tài khoản không ở trạng thái có thể kích hoạt."
            code == "RATE_LIMITED" || httpStatus == 429 ->
                "Vượt quá giới hạn thao tác. Vui lòng thử lại sau."
            code == "SERVICE_UNAVAILABLE" || httpStatus == 503 ->
                "Hệ thống tạm thời gián đoạn. Vui lòng thử lại sau."
            code == "UNAUTHENTICATED" || httpStatus == 401 ->
                if (isLogin) "Số điện thoại hoặc mật khẩu không đúng."
                else "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại."
            code == "FORBIDDEN" || httpStatus == 403 ->
                "Tài khoản không có quyền truy cập chức năng này."
            !serverMessage.isNullOrBlank() -> serverMessage
            httpStatus == 400 || code == "VALIDATION_ERROR" ->
                "Thông tin nhập vào chưa hợp lệ."
            else -> "Yêu cầu không thành công (${httpStatus ?: "lỗi mạng"})."
        }
    }

    suspend fun login(phone: String, password: String): AuthOutcome<SessionData> {
        val cleanPhone = normalizePhone(phone)
        if (!isValidPhone(cleanPhone)) {
            return AuthOutcome.Failure("Số điện thoại cần gồm 9–11 chữ số.")
        }
        if (password.isEmpty()) {
            return AuthOutcome.Failure("Vui lòng nhập mật khẩu.")
        }

        return try {
            val loginRes = authApi.login(
                idempotencyKey = idempotencyKeyProvider(),
                req = LoginRequest(cleanPhone, password)
            )
            val authData = loginRes.body()?.data
            if (!loginRes.isSuccessful || authData == null) {
                val err = extractApiError(loginRes) ?: loginRes.body()?.error
                return AuthOutcome.Failure(
                    message = mapErrorMessage(err?.code, err?.message, loginRes.code(), isLogin = true),
                    errorCode = err?.code,
                    httpStatus = loginRes.code()
                )
            }

            if (authData.actorType != "PATIENT") {
                sessionManager.clearSession()
                return AuthOutcome.Failure(
                    message = "Ứng dụng Android chỉ dành cho tài khoản Bệnh nhân. Vui lòng đăng nhập trên cổng Web.",
                    errorCode = "FORBIDDEN_ACTOR"
                )
            }

            sessionManager.saveTokens(
                accessToken = authData.accessToken,
                refreshToken = authData.refreshToken,
                userId = "",
                actorType = authData.actorType,
                phone = cleanPhone
            )

            val sessionRes = authApi.getSession()
            val session = sessionRes.body()?.data
            if (!sessionRes.isSuccessful || session == null) {
                sessionManager.clearSession()
                val err = extractApiError(sessionRes) ?: sessionRes.body()?.error
                return AuthOutcome.Failure(
                    message = mapErrorMessage(err?.code, err?.message, sessionRes.code()),
                    errorCode = err?.code,
                    httpStatus = sessionRes.code()
                )
            }

            if (session.actorType != "PATIENT") {
                sessionManager.clearSession()
                return AuthOutcome.Failure(
                    message = "Ứng dụng Android chỉ dành cho tài khoản Bệnh nhân. Vui lòng đăng nhập trên cổng Web.",
                    errorCode = "FORBIDDEN_ACTOR"
                )
            }

            sessionManager.updateUserId(session.userId)
            AuthOutcome.Success(session)
        } catch (e: Exception) {
            sessionManager.clearSession()
            AuthOutcome.Failure("Lỗi kết nối Gateway: ${e.localizedMessage ?: "Không thể kết nối"}")
        }
    }

    suspend fun verifySession(): AuthOutcome<SessionData> {
        if (!sessionManager.isPatientSession()) {
            sessionManager.clearSession()
            return AuthOutcome.Failure("Chưa có phiên đăng nhập bệnh nhân.")
        }
        return try {
            val res = authApi.getSession()
            val session = res.body()?.data
            if (res.isSuccessful && session != null && session.actorType == "PATIENT") {
                sessionManager.updateUserId(session.userId)
                AuthOutcome.Success(session)
            } else {
                sessionManager.clearSession()
                val err = extractApiError(res) ?: res.body()?.error
                AuthOutcome.Failure(
                    message = if (session != null && session.actorType != "PATIENT") {
                        "Ứng dụng Android chỉ dành cho tài khoản Bệnh nhân."
                    } else {
                        mapErrorMessage(err?.code, err?.message, res.code())
                    },
                    errorCode = err?.code,
                    httpStatus = res.code()
                )
            }
        } catch (e: Exception) {
            // Keep existing local tokens only if offline; caller decides whether to enter or retry
            AuthOutcome.Failure("Không kiểm tra được phiên: ${e.localizedMessage ?: "Lỗi mạng"}")
        }
    }

    suspend fun register(phone: String, email: String, password: String): AuthOutcome<RegisterData> {
        val cleanPhone = normalizePhone(phone)
        val cleanEmail = email.trim()
        if (!isValidPhone(cleanPhone)) {
            return AuthOutcome.Failure("Số điện thoại cần gồm 9–11 chữ số.")
        }
        if (!isValidEmail(cleanEmail)) {
            return AuthOutcome.Failure("Địa chỉ email không hợp lệ.")
        }
        if (!isValidPassword(password)) {
            return AuthOutcome.Failure("Mật khẩu phải có từ 8 đến 128 ký tự.")
        }
        return executeCall {
            authApi.register(
                idempotencyKey = idempotencyKeyProvider(),
                req = RegisterRequest(cleanPhone, cleanEmail, password)
            )
        }
    }

    suspend fun verifyOtp(phone: String, purpose: String, otpCode: String): AuthOutcome<OtpVerifyData> {
        val cleanOtp = otpCode.trim()
        if (!isValidOtp(cleanOtp)) {
            return AuthOutcome.Failure("Vui lòng nhập mã xác thực gồm 6 chữ số.")
        }
        return executeCall {
            authApi.verifyOtp(
                idempotencyKey = idempotencyKeyProvider(),
                req = OtpVerifyRequest(normalizePhone(phone), purpose, cleanOtp)
            )
        }
    }

    suspend fun resendOtp(phone: String, purpose: String): AuthOutcome<OtpResendData> = executeCall {
        authApi.resendOtp(
            idempotencyKey = idempotencyKeyProvider(),
            req = OtpResendRequest(normalizePhone(phone), purpose)
        )
    }

    suspend fun forgotPassword(phone: String): AuthOutcome<ForgotPasswordData> {
        val cleanPhone = normalizePhone(phone)
        if (!isValidPhone(cleanPhone)) {
            return AuthOutcome.Failure("Số điện thoại cần gồm 9–11 chữ số.")
        }
        return executeCall {
            authApi.forgotPassword(
                idempotencyKey = idempotencyKeyProvider(),
                req = ForgotPasswordRequest(cleanPhone)
            )
        }
    }

    suspend fun resetPassword(
        phone: String,
        otpCode: String,
        newPassword: String
    ): AuthOutcome<ResetPasswordData> {
        val cleanOtp = otpCode.trim()
        if (!isValidOtp(cleanOtp)) {
            return AuthOutcome.Failure("Mã OTP không hợp lệ.")
        }
        if (!isValidPassword(newPassword)) {
            return AuthOutcome.Failure("Mật khẩu mới phải có từ 8 đến 128 ký tự.")
        }
        return executeCall {
            authApi.resetPassword(
                idempotencyKey = idempotencyKeyProvider(),
                req = ResetPasswordRequest(normalizePhone(phone), cleanOtp, newPassword)
            )
        }
    }

    suspend fun logout() {
        val refreshToken = sessionManager.getRefreshToken()
        try {
            if (!refreshToken.isNullOrBlank()) {
                authApi.logout(
                    idempotencyKey = idempotencyKeyProvider(),
                    req = LogoutRequest(refreshToken)
                )
            }
        } catch (_: Exception) {
            // Always clear local session even if server revoke fails
        } finally {
            sessionManager.clearSession()
        }
    }

    private suspend fun <T> executeCall(
        block: suspend () -> Response<com.umccare.core.network.ApiEnvelope<T>>
    ): AuthOutcome<T> {
        return try {
            val res = block()
            val data = res.body()?.data
            if (res.isSuccessful && data != null) {
                AuthOutcome.Success(data)
            } else {
                val err = extractApiError(res) ?: res.body()?.error
                AuthOutcome.Failure(
                    message = mapErrorMessage(err?.code, err?.message, res.code()),
                    errorCode = err?.code,
                    httpStatus = res.code()
                )
            }
        } catch (e: Exception) {
            AuthOutcome.Failure("Lỗi kết nối Gateway: ${e.localizedMessage ?: "Không thể kết nối"}")
        }
    }
}
