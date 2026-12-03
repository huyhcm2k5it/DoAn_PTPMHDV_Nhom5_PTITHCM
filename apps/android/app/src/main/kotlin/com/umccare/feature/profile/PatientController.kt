package com.umccare.feature.profile

import com.umccare.core.network.ApiEnvelope
import com.umccare.core.network.AuthApi
import com.umccare.core.network.CreatePatientRequest
import com.umccare.core.network.PatientApi
import com.umccare.core.network.PatientDto
import com.umccare.core.network.UpdatePatientRequest
import com.umccare.feature.account.AuthController
import retrofit2.Response
import java.time.LocalDate
import java.util.UUID

sealed class PatientOutcome<out T> {
    data class Success<T>(val data: T) : PatientOutcome<T>()
    data class Failure(
        val message: String,
        val errorCode: String? = null,
        val httpStatus: Int? = null
    ) : PatientOutcome<Nothing>()
}

class PatientController(
    private val patientApi: PatientApi,
    private val authApi: AuthApi,
    private val idempotencyKeyProvider: () -> String = { UUID.randomUUID().toString() }
) {
    companion object {
        private val BIRTH_DATE_REGEX = Regex("^\\d{4}-\\d{2}-\\d{2}$")

        fun isValidFullName(name: String): Boolean = name.trim().length >= 2

        fun isValidBirthDate(raw: String, today: LocalDate = LocalDate.now()): Boolean {
            val clean = raw.trim()
            if (!BIRTH_DATE_REGEX.matches(clean)) return false
            return try {
                !LocalDate.parse(clean).isAfter(today)
            } catch (_: Exception) {
                false
            }
        }

        fun isValidOptionalPhone(raw: String?): Boolean =
            raw.isNullOrBlank() || AuthController.isValidPhone(raw)

        fun mapPatientError(code: String?, serverMessage: String?, httpStatus: Int?): String = when {
            code == "DUPLICATE_PATIENT_PROFILE" ->
                "Hồ sơ bệnh nhân này đã tồn tại trong tài khoản."
            code == "STATE_CONFLICT" || httpStatus == 409 ->
                "Hồ sơ đã được cập nhật ở nơi khác. Hãy tải bản mới nhất trước khi lưu lại."
            code == "AUTHZ_LEASE_EXPIRED" ->
                "Phiên xác nhận thao tác đã hết hạn. Vui lòng thử lưu lại."
            else -> AuthController.mapErrorMessage(code, serverMessage, httpStatus)
        }
    }

    suspend fun listProfiles(): PatientOutcome<List<PatientDto>> = try {
        val res = patientApi.listPatients()
        val items = res.body()?.data?.items
        if (res.isSuccessful && items != null) {
            PatientOutcome.Success(items)
        } else {
            failureFrom(res)
        }
    } catch (e: Exception) {
        PatientOutcome.Failure("Không tải được danh sách hồ sơ: ${e.localizedMessage ?: "Lỗi mạng"}")
    }

    suspend fun createProfile(
        relation: String,
        fullName: String,
        birthDate: String,
        sex: String?,
        bhytSelfDeclared: String?,
        contactPhone: String?,
        address: String?
    ): PatientOutcome<PatientDto> {
        validateFields(fullName, birthDate, contactPhone)?.let { return it }

        val lease = when (val leaseRes = fetchLease("PT-003")) {
            is PatientOutcome.Success -> leaseRes.data
            is PatientOutcome.Failure -> return leaseRes
        }

        val req = CreatePatientRequest(
            relation = relation,
            fullName = fullName.trim(),
            birthDate = birthDate.trim(),
            sex = sex?.takeIf { it.isNotBlank() },
            bhytSelfDeclared = bhytSelfDeclared?.trim()?.takeIf { it.isNotEmpty() },
            contactPhone = contactPhone?.let { AuthController.normalizePhone(it) }?.takeIf { it.isNotEmpty() },
            address = address?.trim()?.takeIf { it.isNotEmpty() }
        )

        return try {
            val res = patientApi.createPatient(
                idempotencyKey = idempotencyKeyProvider(),
                authorizationLease = lease,
                req = req
            )
            val created = res.body()?.data?.patient
            if (res.isSuccessful && created != null) {
                PatientOutcome.Success(created)
            } else {
                failureFrom(res)
            }
        } catch (e: Exception) {
            PatientOutcome.Failure("Lỗi tạo hồ sơ: ${e.localizedMessage ?: "Không thể kết nối"}")
        }
    }

    suspend fun updateProfile(
        patientId: String,
        expectedVersion: Int,
        fullName: String,
        birthDate: String,
        sex: String?,
        bhytSelfDeclared: String?,
        contactPhone: String?,
        address: String?
    ): PatientOutcome<PatientDto> {
        validateFields(fullName, birthDate, contactPhone)?.let { return it }

        val lease = when (val leaseRes = fetchLease("PT-005")) {
            is PatientOutcome.Success -> leaseRes.data
            is PatientOutcome.Failure -> return leaseRes
        }

        val req = UpdatePatientRequest(
            expectedVersion = expectedVersion,
            fullName = fullName.trim(),
            birthDate = birthDate.trim(),
            sex = sex?.takeIf { it.isNotBlank() },
            bhytSelfDeclared = bhytSelfDeclared?.trim()?.takeIf { it.isNotEmpty() },
            contactPhone = contactPhone?.let { AuthController.normalizePhone(it) }?.takeIf { it.isNotEmpty() },
            address = address?.trim()?.takeIf { it.isNotEmpty() }
        )

        return try {
            val res = patientApi.updatePatient(
                patientId = patientId,
                idempotencyKey = idempotencyKeyProvider(),
                authorizationLease = lease,
                req = req
            )
            val updated = res.body()?.data?.patient
            if (res.isSuccessful && updated != null) {
                PatientOutcome.Success(updated)
            } else {
                failureFrom(res)
            }
        } catch (e: Exception) {
            PatientOutcome.Failure("Lỗi cập nhật hồ sơ: ${e.localizedMessage ?: "Không thể kết nối"}")
        }
    }

    private fun validateFields(
        fullName: String,
        birthDate: String,
        contactPhone: String?
    ): PatientOutcome.Failure? {
        if (!isValidFullName(fullName)) {
            return PatientOutcome.Failure("Họ và tên cần có ít nhất 2 ký tự.")
        }
        if (!isValidBirthDate(birthDate)) {
            return PatientOutcome.Failure("Ngày sinh cần đúng định dạng YYYY-MM-DD và không vượt quá hôm nay.")
        }
        if (!isValidOptionalPhone(contactPhone)) {
            return PatientOutcome.Failure("Số điện thoại liên hệ cần gồm 9–11 chữ số.")
        }
        return null
    }

    private suspend fun fetchLease(action: String): PatientOutcome<String> = try {
        val res = authApi.getSession(action)
        val lease = res.body()?.data?.authorizationLease
        if (res.isSuccessful && !lease.isNullOrBlank()) {
            PatientOutcome.Success(lease)
        } else {
            val err = AuthController.extractApiError(res) ?: res.body()?.error
            PatientOutcome.Failure(
                message = AuthController.mapErrorMessage(
                    err?.code,
                    err?.message ?: "Không lấy được quyền xác thực thao tác ($action).",
                    res.code()
                ),
                errorCode = err?.code,
                httpStatus = res.code()
            )
        }
    } catch (e: Exception) {
        PatientOutcome.Failure("Không xin được quyền thao tác: ${e.localizedMessage ?: "Lỗi mạng"}")
    }

    private fun <T> failureFrom(res: Response<ApiEnvelope<T>>): PatientOutcome.Failure {
        val err = AuthController.extractApiError(res) ?: res.body()?.error
        val code = err?.code ?: if (res.code() == 409) "STATE_CONFLICT" else null
        return PatientOutcome.Failure(
            message = mapPatientError(code, err?.message, res.code()),
            errorCode = code,
            httpStatus = res.code()
        )
    }
}
