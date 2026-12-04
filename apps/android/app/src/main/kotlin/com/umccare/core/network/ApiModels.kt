package com.umccare.core.network

import com.google.gson.annotations.SerializedName

data class ApiError(
    val code: String,
    val message: String
)

data class ApiMeta(
    val correlationId: String?
)

data class ApiEnvelope<T>(
    val data: T?,
    val error: ApiError?,
    val meta: ApiMeta?
)

// Models for Identity (IA-001 to IA-010)
data class RegisterRequest(
    val phone: String,
    val email: String,
    val password: String
)

data class RegisterData(
    val userId: String,
    val status: String,
    val otpExpiresAt: String
)

data class OtpVerifyRequest(
    val phone: String,
    val purpose: String,
    val otpCode: String
)

data class OtpVerifyData(
    val verified: Boolean,
    val status: String
)

data class OtpResendRequest(
    val phone: String,
    val purpose: String
)

data class OtpResendData(
    val accepted: Boolean,
    val retryAfterSeconds: Int
)

data class LoginRequest(
    val phone: String,
    val password: String
)

data class AuthData(
    val accessToken: String,
    val refreshToken: String,
    val actorType: String,
    val expiresInSeconds: Int
)

typealias AuthResponse = ApiEnvelope<AuthData>

data class RefreshRequest(
    val refreshToken: String
)

data class RefreshData(
    val accessToken: String,
    val refreshToken: String,
    val expiresInSeconds: Int
)

data class LogoutRequest(
    val refreshToken: String
)

data class LogoutData(
    val revoked: Boolean
)

data class ForgotPasswordRequest(
    val phone: String
)

data class ForgotPasswordData(
    val accepted: Boolean,
    val retryAfterSeconds: Int
)

data class ResetPasswordRequest(
    val phone: String,
    val otpCode: String,
    val newPassword: String
)

data class ResetPasswordData(
    val changed: Boolean
)

data class CapabilityAssignment(
    val capability: String,
    val scopeKey: String,
    val enabled: Boolean
)

data class SessionData(
    val userId: String,
    val actorType: String,
    val capabilities: List<CapabilityAssignment> = emptyList(),
    val expiresAt: String,
    val authorizationLease: String? = null
)

// Models cho Patient (PT-001..005)
data class PatientDto(
    val id: String,
    val ownerUserId: String = "",
    val relation: String,
    val fullName: String,
    val birthDate: String,
    val sex: String? = null,
    val bhytSelfDeclared: String? = null,
    val contactPhone: String? = null,
    val address: String? = null,
    val active: Boolean = true,
    val version: Int = 0
)

data class PatientListData(
    val items: List<PatientDto>,
    val total: Int
)

data class PatientSingleData(
    val patient: PatientDto
)

data class CreatePatientRequest(
    val relation: String,
    val fullName: String,
    val birthDate: String,
    val sex: String? = null,
    val bhytSelfDeclared: String? = null,
    val contactPhone: String? = null,
    val address: String? = null
)

data class UpdatePatientRequest(
    val expectedVersion: Int,
    val fullName: String,
    val birthDate: String,
    val sex: String? = null,
    val bhytSelfDeclared: String? = null,
    val contactPhone: String? = null,
    val address: String? = null
)

// Models cho Catalog (CA-001..003)
data class DepartmentDto(
    val id: String,
    val code: String = "",
    val name: String,
    val status: String = "ACTIVE"
)

data class DepartmentListData(
    val items: List<DepartmentDto>
)

data class DoctorDto(
    val id: String,
    val departmentId: String,
    val displayName: String,
    val status: String = "ACTIVE"
)

data class DoctorListData(
    val items: List<DoctorDto>
)

data class ServicePriceDto(
    val amountVnd: Long? = null
)

data class MedicalServiceDto(
    val id: String,
    val departmentId: String,
    val code: String = "",
    val name: String,
    val status: String = "ACTIVE",
    val price: ServicePriceDto? = null
)

data class MedicalServiceListData(
    val items: List<MedicalServiceDto>
)

// Models cho Appointment (AP-004, AP-008..012)
data class AvailableSlotDto(
    val slotId: String,
    val scheduleId: String = "",
    val doctorId: String,
    val serviceId: String,
    val startAt: String,
    val endAt: String,
    val remainingCapacity: Int = 0
)

data class AvailableSlotListData(
    val items: List<AvailableSlotDto>
)

data class CreateHoldRequest(
    val patientId: String,
    val slotId: String
)

data class HoldPriceSnapshotDto(
    val amountVnd: Long? = null,
    val currency: String? = null,
    val snapshotHash: String? = null
)

data class AppointmentHoldDto(
    val holdId: String,
    val expiresAt: String,
    val state: String,
    val slotId: String? = null,
    val priceSnapshot: HoldPriceSnapshotDto? = null
)

data class HoldReleaseData(
    val holdId: String,
    val state: String
)

data class CreateAppointmentRequest(
    val patientId: String,
    val holdId: String
)

data class ChargeSyncDto(
    val state: String? = null,
    val chargeId: String? = null
)

data class AppointmentDto(
    val id: String,
    val appointmentId: String? = null,
    val patientId: String,
    val slotId: String? = null,
    val doctorId: String? = null,
    val serviceId: String? = null,
    val state: String,
    val version: Int = 1,
    val createdAt: String? = null,
    val startAt: String? = null,
    val endAt: String? = null,
    val refundStatus: String? = null
)

data class RescheduleAppointmentRequest(
    val newSlotId: String,
    val expectedVersion: Int
)

data class AppointmentRescheduledData(
    val appointment: AppointmentDto
)

data class CancelAppointmentRequest(
    val reasonCode: String,
    val expectedVersion: Int
)

data class AppointmentCancelledData(
    val appointmentId: String,
    val state: String,
    val refundRequested: Boolean? = null
)

data class AppointmentDetailData(
    val requestId: String? = null,
    val appointmentId: String,
    val state: String,
    val statusUrl: String? = null,
    val appointment: AppointmentDto? = null,
    val chargeStatus: String? = null,
    val refundStatus: String? = null,
    val chargeSync: ChargeSyncDto? = null
)

data class AppointmentListData(
    val items: List<AppointmentDto>,
    val total: Int
)

// Models cho Billing (BI-002..006)
data class ChargeDto(
    val id: String,
    val patientId: String? = null,
    val sourceType: String? = null,
    val sourceId: String? = null,
    @SerializedName("amountVnd") val amountVnd: Long,
    val state: String,
    @SerializedName("settlementState") val settlementState: String? = null,
    @SerializedName("createdAt") val createdAt: String? = null
)

data class PaymentDto(
    val id: String,
    val receiptId: String? = null,
    val transactionId: String,
    val amountVnd: Long,
    val state: String,
    val method: String = "",
    val paidAt: String? = null
)

data class SettlementSagaDto(
    val id: String,
    val state: String,
    val fence: Int? = null
)

data class ChargeDetailData(
    val charge: ChargeDto,
    val latestPayment: PaymentDto? = null,
    val saga: SettlementSagaDto? = null,
    val refundState: String? = null,
    val receiptId: String? = null
)

data class ReceiptDto(
    val id: String,
    val receiptNo: String,
    val paymentId: String,
    val chargeId: String,
    val amountVnd: Long,
    val issuedAt: String? = null
)

data class ReceiptSingleData(
    val receipt: ReceiptDto
)

// Models cho Notification (NO-001, NO-002)
data class NotificationPayloadDto(
    val appointmentId: String? = null,
    val chargeId: String? = null,
    val paymentId: String? = null,
    val refundId: String? = null,
    val orderId: String? = null,
    val holdId: String? = null,
    val prescriptionId: String? = null,
    val state: String? = null
)

data class NotificationDto(
    val id: String,
    val kind: String,
    val title: String,
    val body: String,
    val payload: NotificationPayloadDto? = null,
    val readAt: String? = null,
    val createdAt: String
)

data class NotificationListData(
    val items: List<NotificationDto>,
    val total: Int
)

data class NotificationReadData(
    val notificationId: String,
    val readAt: String
)

data class ChargeListResponse(
    val data: ChargeListData?,
    val error: ApiError?,
    val meta: ApiMeta?
)

data class ChargeListData(
    val items: List<ChargeDto>,
    val total: Int
)

data class PaymentSimulateRequest(
    val chargeId: String,
    val transactionId: String
)

data class PaymentSimulateResponse(
    val data: PaymentSimulateData?,
    val error: ApiError?,
    val meta: ApiMeta?
)

data class PaymentSimulateData(
    val requestId: String,
    val paymentId: String,
    val state: String,
    val statusUrl: String
)

data class StripeCheckoutSessionRequest(
    val chargeId: String
)

data class StripeCheckoutSessionData(
    val sessionId: String,
    val checkoutUrl: String,
    val chargeId: String,
    val amountVnd: Long,
    val currency: String = "vnd"
)

data class StripeConfirmRequest(
    val sessionId: String
)

data class StripeConfirmData(
    val requestId: String? = null,
    val paymentId: String? = null,
    val state: String,
    val statusUrl: String? = null,
    val chargeId: String? = null,
    val sourceType: String? = null,
    val sourceId: String? = null
)

// Models cho Clinical (CL-011)
data class VisitDto(
    val id: String,
    val appointmentId: String,
    val patientId: String,
    val doctorUserId: String,
    val departmentId: String,
    val claimId: String,
    val state: String,
    val version: Int = 1,
    val returnRound: Int = 0,
    val startedAt: String,
    val signedAt: String? = null
)

data class VisitNoteDto(
    val id: String,
    val visitId: String,
    val revision: Int = 1,
    val symptoms: String = "",
    val findings: String = "",
    val assessment: String = "",
    val diagnosis: String = "",
    val authorUserId: String = "",
    val savedAt: String = ""
)

data class PrescriptionLineDto(
    val medicineCode: String,
    val nameSnapshot: String? = null,
    val doseText: String,
    val quantity: Int,
    val instruction: String? = null
)

data class PrescriptionDto(
    val id: String,
    val visitId: String,
    val patientId: String,
    val state: String,
    val version: Int = 1,
    val revision: Int = 1,
    val lines: List<PrescriptionLineDto> = emptyList(),
    val finalizedAt: String? = null
)

data class PublishedLabResultRefDto(
    val orderId: String,
    val revision: Int = 1,
    val publishedAt: String
)

data class MedicalRecordDto(
    val visit: VisitDto,
    val note: VisitNoteDto,
    val prescriptions: List<PrescriptionDto> = emptyList(),
    val publishedLabResults: List<PublishedLabResultRefDto> = emptyList()
)

data class MedicalRecordsData(
    val items: List<MedicalRecordDto> = emptyList(),
    val total: Int = 0
)

// Models cho Diagnostic (DI-013)
data class LabResultItemDto(
    val id: String,
    val testName: String? = null,
    val testCode: String,
    val valueText: String,
    val unit: String? = null,
    val referenceRange: String? = null,
    val flag: String? = null
)

data class LabResultDto(
    val id: String,
    val orderId: String,
    val specimenId: String,
    val revision: Int = 1,
    val state: String,
    val enteredBy: String = "",
    val submittedAt: String? = null,
    val publishedAt: String? = null,
    val version: Int = 1,
    val reworkReason: String? = null,
    val items: List<LabResultItemDto> = emptyList()
)

data class PublishedResultsData(
    val items: List<LabResultDto> = emptyList(),
    val total: Int = 0
)

// Models cho Pharmacy (PH-004 patient status projection)
data class PharmacyPatientStatusDto(
    val view: String,
    val prescriptionId: String,
    val revision: Int,
    val latestHoldState: String,
    val dispensedAt: String? = null
)
