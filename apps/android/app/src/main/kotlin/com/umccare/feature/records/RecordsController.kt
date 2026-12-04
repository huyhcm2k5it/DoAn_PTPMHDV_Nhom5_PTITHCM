package com.umccare.feature.records

import com.umccare.core.network.ApiEnvelope
import com.umccare.core.network.AuthApi
import com.umccare.core.network.CatalogApi
import com.umccare.core.network.ClinicalApi
import com.umccare.core.network.DiagnosticApi
import com.umccare.core.network.LabResultDto
import com.umccare.core.network.MedicalRecordDto
import com.umccare.core.network.PharmacyApi
import com.umccare.core.network.PharmacyPatientStatusDto
import com.umccare.core.network.PrescriptionDto
import com.umccare.core.network.VisitDto
import com.umccare.core.network.VisitNoteDto
import com.umccare.feature.account.AuthController
import retrofit2.Response

sealed class RecordsOutcome<out T> {
    data class Success<T>(val data: T) : RecordsOutcome<T>()
    data class Failure(
        val message: String,
        val errorCode: String? = null,
        val httpStatus: Int? = null
    ) : RecordsOutcome<Nothing>()
}

data class EnrichedLabResult(
    val result: LabResultDto,
    val diagnosis: String? = null,
    val assessment: String? = null,
    val doctorName: String? = null,
    val departmentName: String? = null
)

data class EnrichedPrescription(
    val prescription: PrescriptionDto,
    val visit: VisitDto,
    val note: VisitNoteDto,
    val doctorName: String? = null,
    val departmentName: String? = null,
    val pharmacyStatus: PharmacyPatientStatusDto? = null
)

class RecordsController(
    private val clinicalApi: ClinicalApi,
    private val diagnosticApi: DiagnosticApi,
    private val pharmacyApi: PharmacyApi,
    private val catalogApi: CatalogApi,
    private val authApi: AuthApi
) {
    companion object {
        fun mapRecordsError(code: String?, serverMessage: String?, httpStatus: Int?): String = when {
            code == "AUTHZ_LEASE_EXPIRED" ->
                "Phiên ủy quyền xem hồ sơ đã hết hạn. Vui lòng thử lại."
            httpStatus == 401 ->
                "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại."
            httpStatus == 403 || code == "FORBIDDEN" ->
                "Bạn không có quyền xem hồ sơ này."
            httpStatus == 404 || code == "NOT_FOUND" ->
                "Không tìm thấy dữ liệu hồ sơ y khoa."
            httpStatus == 503 || code == "SERVICE_UNAVAILABLE" ->
                "Dịch vụ hồ sơ y khoa tạm thời gián đoạn. Vui lòng thử lại sau."
            else -> AuthController.mapErrorMessage(code, serverMessage, httpStatus)
        }
    }

    suspend fun loadPublishedLabResults(patientId: String): RecordsOutcome<List<EnrichedLabResult>> {
        val diagLease = when (val res = acquireLease("DI-013")) {
            is RecordsOutcome.Success -> res.data
            is RecordsOutcome.Failure -> return res
        }

        val diagRes = try {
            diagnosticApi.getPublishedResults(patientId = patientId, authorizationLease = diagLease)
        } catch (e: Exception) {
            return RecordsOutcome.Failure("Không tải được kết quả xét nghiệm: ${e.localizedMessage ?: "Lỗi mạng"}")
        }

        val items = diagRes.body()?.data?.items
        if (!diagRes.isSuccessful || items == null) {
            return failureFrom(diagRes)
        }

        val published = items
            .filter { it.state.equals("PUBLISHED", ignoreCase = true) }
            .sortedByDescending { it.publishedAt ?: it.submittedAt ?: "" }

        if (published.isEmpty()) {
            return RecordsOutcome.Success(emptyList())
        }

        // Best-effort enrich with signed medical records + department names
        val recordByOrderId = bestEffortRecordsByOrderId(patientId)
        val deptById = runCatching {
            catalogApi.listDepartments().body()?.data?.items?.associateBy { it.id }
        }.getOrNull().orEmpty()

        val enriched = published.map { result ->
            val rec = recordByOrderId[result.orderId]
            val deptName = rec?.visit?.departmentId?.let { deptById[it]?.name }
            EnrichedLabResult(
                result = result,
                diagnosis = rec?.note?.diagnosis?.takeIf { it.isNotBlank() },
                assessment = rec?.note?.assessment?.takeIf { it.isNotBlank() },
                doctorName = null,
                departmentName = deptName
            )
        }
        return RecordsOutcome.Success(enriched)
    }

    suspend fun loadFinalizedPrescriptions(patientId: String): RecordsOutcome<List<EnrichedPrescription>> {
        val clinicalLease = when (val res = acquireLease("CL-011")) {
            is RecordsOutcome.Success -> res.data
            is RecordsOutcome.Failure -> return res
        }

        val clinicalRes = try {
            clinicalApi.getMedicalRecords(patientId = patientId, authorizationLease = clinicalLease)
        } catch (e: Exception) {
            return RecordsOutcome.Failure("Không tải được đơn thuốc: ${e.localizedMessage ?: "Lỗi mạng"}")
        }

        val records = clinicalRes.body()?.data?.items
        if (!clinicalRes.isSuccessful || records == null) {
            return failureFrom(clinicalRes)
        }

        val signedRecords = records.filter { it.visit.state.equals("SIGNED", ignoreCase = true) }
        val finalizedEntries = signedRecords.flatMap { rec ->
            rec.prescriptions
                .filter { it.state.equals("FINAL", ignoreCase = true) }
                .map { prescription -> rec to prescription }
        }.sortedByDescending { (rec, rx) ->
            rx.finalizedAt ?: rec.visit.signedAt ?: rec.visit.startedAt
        }

        if (finalizedEntries.isEmpty()) {
            return RecordsOutcome.Success(emptyList())
        }

        val deptById = runCatching {
            catalogApi.listDepartments().body()?.data?.items?.associateBy { it.id }
        }.getOrNull().orEmpty()

        val pharmacyLease = when (val leaseRes = acquireLease("PH-004")) {
            is RecordsOutcome.Success -> leaseRes.data
            is RecordsOutcome.Failure -> null
        }

        val enriched = finalizedEntries.map { (rec, rx) ->
            val deptName = deptById[rec.visit.departmentId]?.name
            val phStatus = if (!pharmacyLease.isNullOrBlank()) {
                runCatching {
                    val res = pharmacyApi.getPrescriptionStatus(
                        prescriptionId = rx.id,
                        authorizationLease = pharmacyLease,
                        revision = rx.revision
                    )
                    if (res.isSuccessful) res.body()?.data else null
                }.getOrNull()
            } else {
                null
            }
            EnrichedPrescription(
                prescription = rx,
                visit = rec.visit,
                note = rec.note,
                doctorName = null,
                departmentName = deptName,
                pharmacyStatus = phStatus
            )
        }
        return RecordsOutcome.Success(enriched)
    }

    private suspend fun bestEffortRecordsByOrderId(patientId: String): Map<String, MedicalRecordDto> {
        val lease = when (val res = acquireLease("CL-011")) {
            is RecordsOutcome.Success -> res.data
            is RecordsOutcome.Failure -> return emptyMap()
        }
        return runCatching {
            val res = clinicalApi.getMedicalRecords(patientId = patientId, authorizationLease = lease)
            if (!res.isSuccessful) return emptyMap()
            val records = res.body()?.data?.items.orEmpty()
            buildMap {
                for (rec in records) {
                    if (!rec.visit.state.equals("SIGNED", ignoreCase = true)) continue
                    for (ref in rec.publishedLabResults) {
                        put(ref.orderId, rec)
                    }
                }
            }
        }.getOrDefault(emptyMap())
    }

    private suspend fun acquireLease(action: String): RecordsOutcome<String> = try {
        val res = authApi.getSession(action = action)
        val lease = res.body()?.data?.authorizationLease
        if (res.isSuccessful && !lease.isNullOrBlank()) {
            RecordsOutcome.Success(lease)
        } else {
            val err = AuthController.extractApiError(res) ?: res.body()?.error
            RecordsOutcome.Failure(
                message = mapRecordsError(
                    err?.code,
                    err?.message ?: "Không xin được quyền thao tác ($action).",
                    res.code()
                ),
                errorCode = err?.code,
                httpStatus = res.code()
            )
        }
    } catch (e: Exception) {
        RecordsOutcome.Failure("Không xin được quyền xem hồ sơ: ${e.localizedMessage ?: "Lỗi mạng"}")
    }

    private fun <T> failureFrom(res: Response<ApiEnvelope<T>>): RecordsOutcome.Failure {
        val err = AuthController.extractApiError(res) ?: res.body()?.error
        return RecordsOutcome.Failure(
            message = mapRecordsError(err?.code, err?.message, res.code()),
            errorCode = err?.code,
            httpStatus = res.code()
        )
    }
}
