package com.umccare.feature.records

import com.umccare.core.network.ApiEnvelope
import com.umccare.core.network.ApiMeta
import com.umccare.core.network.AuthApi
import com.umccare.core.network.AuthData
import com.umccare.core.network.CatalogApi
import com.umccare.core.network.ClinicalApi
import com.umccare.core.network.DepartmentDto
import com.umccare.core.network.DepartmentListData
import com.umccare.core.network.DiagnosticApi
import com.umccare.core.network.DoctorListData
import com.umccare.core.network.ForgotPasswordData
import com.umccare.core.network.ForgotPasswordRequest
import com.umccare.core.network.LabResultDto
import com.umccare.core.network.LabResultItemDto
import com.umccare.core.network.LoginRequest
import com.umccare.core.network.LogoutData
import com.umccare.core.network.LogoutRequest
import com.umccare.core.network.MedicalRecordDto
import com.umccare.core.network.MedicalRecordsData
import com.umccare.core.network.MedicalServiceListData
import com.umccare.core.network.OtpResendData
import com.umccare.core.network.OtpResendRequest
import com.umccare.core.network.OtpVerifyData
import com.umccare.core.network.OtpVerifyRequest
import com.umccare.core.network.PharmacyApi
import com.umccare.core.network.PharmacyPatientStatusDto
import com.umccare.core.network.PrescriptionDto
import com.umccare.core.network.PrescriptionLineDto
import com.umccare.core.network.PublishedLabResultRefDto
import com.umccare.core.network.PublishedResultsData
import com.umccare.core.network.RefreshData
import com.umccare.core.network.RefreshRequest
import com.umccare.core.network.RegisterData
import com.umccare.core.network.RegisterRequest
import com.umccare.core.network.ResetPasswordData
import com.umccare.core.network.ResetPasswordRequest
import com.umccare.core.network.SessionData
import com.umccare.core.network.VisitDto
import com.umccare.core.network.VisitNoteDto
import kotlinx.coroutines.test.runTest
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.ResponseBody.Companion.toResponseBody
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import retrofit2.Call
import retrofit2.Response

class RecordsControllerTest {

    private class FakeAuthApi : AuthApi {
        val requestedActions = mutableListOf<String?>()
        var sessionOverride: ((String?) -> Response<ApiEnvelope<SessionData>>)? = null

        override suspend fun getSession(action: String?): Response<ApiEnvelope<SessionData>> {
            requestedActions += action
            sessionOverride?.let { return it(action) }
            return Response.success(
                ApiEnvelope(
                    SessionData("u-1", "PATIENT", emptyList(), "2026-12-03T23:00:00Z", "lease-$action"),
                    null,
                    ApiMeta("c")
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
        override suspend fun listDepartments() = Response.success(
            ApiEnvelope(DepartmentListData(listOf(DepartmentDto("dept-1", "TIM", "Khoa Tim mạch", "ACTIVE"))), null, ApiMeta("c"))
        )
        override suspend fun listDoctors(departmentId: String?) = Response.success(
            ApiEnvelope(DoctorListData(emptyList()), null, ApiMeta("c"))
        )
        override suspend fun listMedicalServices(departmentId: String?) = Response.success(
            ApiEnvelope(MedicalServiceListData(emptyList()), null, ApiMeta("c"))
        )
    }

    private class FakeClinicalApi : ClinicalApi {
        var lastLease: String? = null
        var response: Response<ApiEnvelope<MedicalRecordsData>> = Response.success(
            ApiEnvelope(MedicalRecordsData(emptyList(), 0), null, ApiMeta("c"))
        )

        override suspend fun getMedicalRecords(
            patientId: String,
            authorizationLease: String
        ): Response<ApiEnvelope<MedicalRecordsData>> {
            lastLease = authorizationLease
            return response
        }
    }

    private class FakeDiagnosticApi : DiagnosticApi {
        var lastLease: String? = null
        var response: Response<ApiEnvelope<PublishedResultsData>> = Response.success(
            ApiEnvelope(PublishedResultsData(emptyList(), 0), null, ApiMeta("c"))
        )

        override suspend fun getPublishedResults(
            patientId: String,
            authorizationLease: String
        ): Response<ApiEnvelope<PublishedResultsData>> {
            lastLease = authorizationLease
            return response
        }
    }

    private class FakePharmacyApi : PharmacyApi {
        var lastLease: String? = null
        var response: Response<ApiEnvelope<PharmacyPatientStatusDto>> = Response.success(
            ApiEnvelope(PharmacyPatientStatusDto("PATIENT_STATUS", "rx-1", 1, "DISPENSED", "2026-10-26T12:00:00Z"), null, ApiMeta("c"))
        )

        override suspend fun getPrescriptionStatus(
            prescriptionId: String,
            authorizationLease: String,
            revision: Int?
        ): Response<ApiEnvelope<PharmacyPatientStatusDto>> {
            lastLease = authorizationLease
            return response
        }
    }

    @Test
    fun `loadPublishedLabResults acquires DI-013 lease filters PUBLISHED and enriches from CL-011`() = runTest {
        val authApi = FakeAuthApi()
        val clinicalApi = FakeClinicalApi()
        val diagnosticApi = FakeDiagnosticApi()
        val pharmacyApi = FakePharmacyApi()

        diagnosticApi.response = Response.success(
            ApiEnvelope(
                PublishedResultsData(
                    items = listOf(
                        LabResultDto(
                            id = "res-draft",
                            orderId = "ord-draft",
                            specimenId = "spec-1",
                            state = "DRAFT"
                        ),
                        LabResultDto(
                            id = "res-pub",
                            orderId = "ord-pub",
                            specimenId = "spec-2",
                            revision = 2,
                            state = "PUBLISHED",
                            publishedAt = "2026-10-26T11:20:00Z",
                            items = listOf(
                                LabResultItemDto("i-1", "Cholesterol TP", "CHOL", "6.2", "mmol/L", "< 5.2", "H")
                            )
                        )
                    ),
                    total = 2
                ),
                null,
                ApiMeta("c")
            )
        )

        clinicalApi.response = Response.success(
            ApiEnvelope(
                MedicalRecordsData(
                    items = listOf(
                        MedicalRecordDto(
                            visit = VisitDto("v-1", "appt-1", "pt-1", "doc-u1", "dept-1", "c-1", "SIGNED", 1, 0, "2026-10-26T08:00:00Z", "2026-10-26T11:30:00Z"),
                            note = VisitNoteDto("n-1", "v-1", 1, "", "", "Theo dõi sau 2 tuần", "Rối loạn lipid máu", "doc-u1", "2026-10-26T11:30:00Z"),
                            publishedLabResults = listOf(PublishedLabResultRefDto("ord-pub", 2, "2026-10-26T11:20:00Z"))
                        )
                    ),
                    total = 1
                ),
                null,
                ApiMeta("c")
            )
        )

        val controller = RecordsController(clinicalApi, diagnosticApi, pharmacyApi, FakeCatalogApi(), authApi)
        val outcome = controller.loadPublishedLabResults("pt-1")

        assertTrue(outcome is RecordsOutcome.Success)
        val list = (outcome as RecordsOutcome.Success).data
        assertEquals(1, list.size)
        assertEquals("ord-pub", list[0].result.orderId)
        assertEquals("Rối loạn lipid máu", list[0].diagnosis)
        assertEquals("Khoa Tim mạch", list[0].departmentName)
        assertEquals("lease-DI-013", diagnosticApi.lastLease)
        assertTrue(authApi.requestedActions.contains("DI-013"))
    }

    @Test
    fun `loadFinalizedPrescriptions filters SIGNED plus FINAL and tolerates 503 from PH-004`() = runTest {
        val authApi = FakeAuthApi()
        val clinicalApi = FakeClinicalApi()
        val diagnosticApi = FakeDiagnosticApi()
        val pharmacyApi = FakePharmacyApi()

        clinicalApi.response = Response.success(
            ApiEnvelope(
                MedicalRecordsData(
                    items = listOf(
                        MedicalRecordDto(
                            visit = VisitDto("v-draft", "appt-0", "pt-1", "doc-u1", "dept-1", "c-0", "IN_PROGRESS", 1, 0, "2026-10-25T08:00:00Z"),
                            note = VisitNoteDto("n-0", "v-draft", 1, "", "", "", "Nháp", "doc-u1", "2026-10-25T08:30:00Z"),
                            prescriptions = listOf(PrescriptionDto("rx-draft-visit", "v-draft", "pt-1", "FINAL", 1, 1, emptyList()))
                        ),
                        MedicalRecordDto(
                            visit = VisitDto("v-1", "appt-1", "pt-1", "doc-u1", "dept-1", "c-1", "SIGNED", 2, 0, "2026-10-26T08:00:00Z", "2026-10-26T11:30:00Z"),
                            note = VisitNoteDto("n-1", "v-1", 1, "", "", "Kiêng mỡ động vật", "Rối loạn lipid máu (E78.5)", "doc-u1", "2026-10-26T11:30:00Z"),
                            prescriptions = listOf(
                                PrescriptionDto(
                                    id = "rx-deleted",
                                    visitId = "v-1",
                                    patientId = "pt-1",
                                    state = "DELETED"
                                ),
                                PrescriptionDto(
                                    id = "rx-1",
                                    visitId = "v-1",
                                    patientId = "pt-1",
                                    state = "FINAL",
                                    lines = listOf(
                                        PrescriptionLineDto("ATOR20", "Atorvastatin 20mg", "Tối 1 viên", 14, "Uống sau ăn tối")
                                    ),
                                    finalizedAt = "2026-10-26T11:25:00Z"
                                )
                            )
                        )
                    ),
                    total = 2
                ),
                null,
                ApiMeta("c")
            )
        )

        val errJson = """{"error":{"code":"SERVICE_UNAVAILABLE","message":"Missing projection"},"meta":{"correlationId":"c"}}"""
        pharmacyApi.response = Response.error(503, errJson.toResponseBody("application/json".toMediaType()))

        val controller = RecordsController(clinicalApi, diagnosticApi, pharmacyApi, FakeCatalogApi(), authApi)
        val outcome = controller.loadFinalizedPrescriptions("pt-1")

        assertTrue(outcome is RecordsOutcome.Success)
        val list = (outcome as RecordsOutcome.Success).data
        assertEquals(1, list.size)
        assertEquals("rx-1", list[0].prescription.id)
        assertEquals("Rối loạn lipid máu (E78.5)", list[0].note.diagnosis)
        assertNull(list[0].pharmacyStatus)
        assertEquals("lease-CL-011", clinicalApi.lastLease)
        assertEquals("lease-PH-004", pharmacyApi.lastLease)
    }

    @Test
    fun `loadPublishedLabResults maps 403 FORBIDDEN clearly`() = runTest {
        val diagnosticApi = FakeDiagnosticApi()
        val errJson = """{"error":{"code":"FORBIDDEN","message":"Not owner"},"meta":{"correlationId":"c"}}"""
        diagnosticApi.response = Response.error(403, errJson.toResponseBody("application/json".toMediaType()))

        val controller = RecordsController(FakeClinicalApi(), diagnosticApi, FakePharmacyApi(), FakeCatalogApi(), FakeAuthApi())
        val outcome = controller.loadPublishedLabResults("pt-other")

        assertTrue(outcome is RecordsOutcome.Failure)
        val fail = outcome as RecordsOutcome.Failure
        assertEquals(403, fail.httpStatus)
        assertEquals("FORBIDDEN", fail.errorCode)
        assertEquals("Bạn không có quyền xem hồ sơ này.", fail.message)
    }
}
