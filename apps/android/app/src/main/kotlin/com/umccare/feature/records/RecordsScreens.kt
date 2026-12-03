package com.umccare.feature.records

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.Download
import androidx.compose.material.icons.filled.Medication
import androidx.compose.material.icons.outlined.Description
import androidx.compose.material.icons.outlined.VerifiedUser
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.umccare.core.network.LabResultItemDto
import com.umccare.core.network.PatientDto
import com.umccare.core.network.PrescriptionLineDto
import com.umccare.feature.account.AuthBanner
import com.umccare.feature.account.AuthBorderStroke
import com.umccare.feature.account.AuthBrandBlue
import com.umccare.feature.account.AuthTextDark
import com.umccare.feature.account.AuthTextMuted
import com.umccare.feature.booking.formatDateVi
import com.umccare.feature.booking.formatInstantDateTime

sealed interface RecordsRoute {
    data class LabResults(val initialOrderId: String? = null) : RecordsRoute
    data class Prescriptions(
        val initialPrescriptionId: String? = null,
        val initialAppointmentId: String? = null
    ) : RecordsRoute
}

private val ScreenBg = Color(0xFFF6F8FC)
private val SoftBlueBg = Color(0xFFEBF3FF)
private val MintBadgeBg = Color(0xFFE8F6F2)
private val MintBadgeFg = Color(0xFF16877F)
private val AbnormalRowBg = Color(0xFFFFF0F0)
private val AbnormalRed = Color(0xFFD05151)
private val MutedChipText = Color(0xFF9BA7B8)

@Composable
fun LabResultScreen(
    selectedPatient: PatientDto?,
    initialOrderId: String? = null,
    recordsController: RecordsController,
    onBack: () -> Unit,
    onCreateProfile: () -> Unit,
    onUnauthorized: () -> Unit
) {
    var loading by remember { mutableStateOf(false) }
    var errorMessage by remember { mutableStateOf<String?>(null) }
    var results by remember { mutableStateOf<List<EnrichedLabResult>>(emptyList()) }
    var selectedIndex by remember { mutableIntStateOf(0) }
    var reloadTick by remember { mutableIntStateOf(0) }

    BackHandler(onBack = onBack)

    LaunchedEffect(selectedPatient?.id, reloadTick) {
        results = emptyList()
        selectedIndex = 0
        errorMessage = null
        val patientId = selectedPatient?.id ?: return@LaunchedEffect
        loading = true
        when (val res = recordsController.loadPublishedLabResults(patientId)) {
            is RecordsOutcome.Success -> {
                results = res.data
                val matchIdx = if (!initialOrderId.isNullOrBlank()) {
                    res.data.indexOfFirst { it.result.orderId == initialOrderId }.takeIf { it >= 0 } ?: 0
                } else 0
                selectedIndex = matchIdx
            }
            is RecordsOutcome.Failure -> {
                if (res.httpStatus == 401 && res.errorCode != "AUTHZ_LEASE_EXPIRED") {
                    onUnauthorized()
                    return@LaunchedEffect
                }
                errorMessage = res.message
            }
        }
        loading = false
    }

    val current = results.getOrNull(selectedIndex)

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(ScreenBg)
            .statusBarsPadding()
            .navigationBarsPadding()
    ) {
        RecordsTopBar(title = "Kết quả xét nghiệm", onBack = onBack)

        LazyColumn(
            modifier = Modifier.weight(1f),
            contentPadding = PaddingValues(horizontal = 16.dp, vertical = 8.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp)
        ) {
            when {
                selectedPatient == null -> item {
                    NoProfileRecordsCard(
                        subtitle = "Tạo hoặc chọn hồ sơ để xem kết quả xét nghiệm đã công bố.",
                        onCreateProfile = onCreateProfile
                    )
                }

                loading -> item {
                    RecordsLoadingBox("Đang tải kết quả xét nghiệm...")
                }

                errorMessage != null -> item {
                    AuthBanner(errorMessage!!, isError = true)
                    Spacer(modifier = Modifier.height(8.dp))
                    OutlinedButton(onClick = { reloadTick += 1 }, modifier = Modifier.fillMaxWidth()) {
                        Text("Thử lại")
                    }
                }

                results.isEmpty() -> item {
                    EmptyRecordsCard(
                        title = "Chưa có kết quả xét nghiệm công bố",
                        subtitle = "Kết quả chỉ hiển thị sau khi phòng xét nghiệm hoàn tất kiểm duyệt và công bố."
                    )
                }

                current != null -> {
                    if (results.size > 1) {
                        item {
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .horizontalScroll(rememberScrollState()),
                                horizontalArrangement = Arrangement.spacedBy(8.dp)
                            ) {
                                results.forEachIndexed { idx, item ->
                                    val label = "XN-${item.result.orderId.take(6).uppercase()}"
                                    RecordSelectorChip(
                                        label = label,
                                        selected = idx == selectedIndex,
                                        onClick = { selectedIndex = idx }
                                    )
                                }
                            }
                        }
                    }

                    val r = current.result
                    val publishedDate = r.publishedAt?.take(10)?.let { formatDateVi(it) } ?: "Đã công bố"
                    val hasAbnormal = r.items.any { classifyFlag(it.flag) != FlagKind.NORMAL }

                    // 1. Header / Metadata Card
                    item {
                        Card(
                            shape = RoundedCornerShape(16.dp),
                            colors = CardDefaults.cardColors(containerColor = Color.White),
                            border = BorderStroke(1.dp, AuthBorderStroke),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Column(
                                modifier = Modifier.padding(16.dp),
                                verticalArrangement = Arrangement.spacedBy(8.dp)
                            ) {
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    Text(
                                        text = current.departmentName ?: "Kết quả xét nghiệm",
                                        fontSize = 17.sp,
                                        fontWeight = FontWeight.Bold,
                                        color = AuthTextDark
                                    )
                                    Surface(color = MintBadgeBg, shape = RoundedCornerShape(10.dp)) {
                                        Text(
                                            text = "Đã công bố",
                                            fontSize = 11.sp,
                                            fontWeight = FontWeight.SemiBold,
                                            color = MintBadgeFg,
                                            modifier = Modifier.padding(horizontal = 10.dp, vertical = 4.dp)
                                        )
                                    }
                                }
                                Text(
                                    text = "Mã phiếu: XN-${r.orderId.take(8).uppercase()} · Công bố $publishedDate",
                                    fontSize = 12.sp,
                                    color = AuthTextMuted
                                )
                                HorizontalDivider(color = AuthBorderStroke)
                                RecordInfoRow("Người khám", selectedPatient.fullName)
                                RecordInfoRow(
                                    "Ngày sinh",
                                    "${formatDateVi(selectedPatient.birthDate)} · ${sexLabelVi(selectedPatient.sex)}"
                                )
                            }
                        }
                    }

                    // 2. Section header + abnormal legend
                    item {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Text(
                                text = "Chỉ số xét nghiệm",
                                fontSize = 15.sp,
                                fontWeight = FontWeight.Bold,
                                color = AuthTextDark
                            )
                            if (hasAbnormal) {
                                Text(
                                    text = "↑ Cao / bất thường tham chiếu",
                                    fontSize = 12.sp,
                                    fontWeight = FontWeight.Medium,
                                    color = AbnormalRed
                                )
                            }
                        }
                    }

                    // 3. Indicator Table Card
                    item {
                        Card(
                            shape = RoundedCornerShape(16.dp),
                            colors = CardDefaults.cardColors(containerColor = Color.White),
                            border = BorderStroke(1.dp, AuthBorderStroke),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Column(modifier = Modifier.clip(RoundedCornerShape(16.dp))) {
                                Row(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .background(SoftBlueBg)
                                        .padding(horizontal = 14.dp, vertical = 10.dp),
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    Text(
                                        text = "Chỉ số / Đơn vị",
                                        fontSize = 12.sp,
                                        fontWeight = FontWeight.SemiBold,
                                        color = AuthTextDark,
                                        modifier = Modifier.weight(1.45f)
                                    )
                                    Text(
                                        text = "Kết quả",
                                        fontSize = 12.sp,
                                        fontWeight = FontWeight.SemiBold,
                                        color = AuthTextDark,
                                        textAlign = TextAlign.Center,
                                        modifier = Modifier.weight(0.85f)
                                    )
                                    Text(
                                        text = "Tham chiếu",
                                        fontSize = 12.sp,
                                        fontWeight = FontWeight.SemiBold,
                                        color = AuthTextDark,
                                        textAlign = TextAlign.End,
                                        modifier = Modifier.weight(1f)
                                    )
                                }
                                r.items.forEachIndexed { idx, rowItem ->
                                    if (idx > 0) {
                                        HorizontalDivider(color = AuthBorderStroke)
                                    }
                                    LabIndicatorRow(rowItem)
                                }
                            }
                        }
                    }

                    // 4. Doctor's conclusion card (only if signed visit data matched)
                    if (!current.diagnosis.isNullOrBlank() || !current.assessment.isNullOrBlank()) {
                        item {
                            Card(
                                shape = RoundedCornerShape(16.dp),
                                colors = CardDefaults.cardColors(containerColor = Color.White),
                                border = BorderStroke(1.dp, AuthBorderStroke),
                                modifier = Modifier.fillMaxWidth()
                            ) {
                                Column(
                                    modifier = Modifier.padding(16.dp),
                                    verticalArrangement = Arrangement.spacedBy(8.dp)
                                ) {
                                    Text(
                                        text = "Kết luận của bác sĩ",
                                        fontSize = 15.sp,
                                        fontWeight = FontWeight.Bold,
                                        color = AuthTextDark
                                    )
                                    current.diagnosis?.let {
                                        Text(
                                            text = it,
                                            fontSize = 13.sp,
                                            fontWeight = FontWeight.Medium,
                                            color = AuthTextDark,
                                            lineHeight = 19.sp
                                        )
                                    }
                                    current.assessment?.let {
                                        Text(
                                            text = it,
                                            fontSize = 13.sp,
                                            color = AuthTextMuted,
                                            lineHeight = 19.sp
                                        )
                                    }
                                    current.departmentName?.let {
                                        Text(
                                            text = it,
                                            fontSize = 12.sp,
                                            fontWeight = FontWeight.SemiBold,
                                            color = AuthBrandBlue
                                        )
                                    }
                                }
                            }
                        }
                    }

                    // 5. Official Published Badge Card
                    item {
                        Surface(
                            color = MintBadgeBg,
                            shape = RoundedCornerShape(14.dp),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Row(
                                modifier = Modifier.padding(14.dp),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Icon(
                                    imageVector = Icons.Outlined.VerifiedUser,
                                    contentDescription = null,
                                    tint = MintBadgeFg,
                                    modifier = Modifier.size(22.dp)
                                )
                                Spacer(modifier = Modifier.width(10.dp))
                                Column {
                                    Text(
                                        text = "KẾT QUẢ CHÍNH THỨC",
                                        fontSize = 12.sp,
                                        fontWeight = FontWeight.Bold,
                                        color = MintBadgeFg
                                    )
                                    Text(
                                        text = "Đã công bố · ${formatInstantDateTime(r.publishedAt)} · Phiên bản ${r.revision}",
                                        fontSize = 12.sp,
                                        color = AuthTextMuted
                                    )
                                }
                            }
                        }
                    }
                }
            }
        }

        if (current != null) {
            DisabledPdfBottomBar()
        }
    }
}

@Composable
fun PrescriptionScreen(
    selectedPatient: PatientDto?,
    initialPrescriptionId: String? = null,
    initialAppointmentId: String? = null,
    recordsController: RecordsController,
    onBack: () -> Unit,
    onCreateProfile: () -> Unit,
    onUnauthorized: () -> Unit
) {
    var loading by remember { mutableStateOf(false) }
    var errorMessage by remember { mutableStateOf<String?>(null) }
    var prescriptions by remember { mutableStateOf<List<EnrichedPrescription>>(emptyList()) }
    var selectedIndex by remember { mutableIntStateOf(0) }
    var reloadTick by remember { mutableIntStateOf(0) }

    BackHandler(onBack = onBack)

    LaunchedEffect(selectedPatient?.id, reloadTick) {
        prescriptions = emptyList()
        selectedIndex = 0
        errorMessage = null
        val patientId = selectedPatient?.id ?: return@LaunchedEffect
        loading = true
        when (val res = recordsController.loadFinalizedPrescriptions(patientId)) {
            is RecordsOutcome.Success -> {
                prescriptions = res.data
                val matchIdx = when {
                    !initialPrescriptionId.isNullOrBlank() ->
                        res.data.indexOfFirst { it.prescription.id == initialPrescriptionId }
                    !initialAppointmentId.isNullOrBlank() ->
                        res.data.indexOfFirst { it.visit.appointmentId == initialAppointmentId }
                    else -> -1
                }
                selectedIndex = if (matchIdx >= 0) matchIdx else 0
            }
            is RecordsOutcome.Failure -> {
                if (res.httpStatus == 401 && res.errorCode != "AUTHZ_LEASE_EXPIRED") {
                    onUnauthorized()
                    return@LaunchedEffect
                }
                errorMessage = res.message
            }
        }
        loading = false
    }

    val current = prescriptions.getOrNull(selectedIndex)

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(ScreenBg)
            .statusBarsPadding()
            .navigationBarsPadding()
    ) {
        RecordsTopBar(title = "Đơn thuốc điện tử", onBack = onBack)

        LazyColumn(
            modifier = Modifier.weight(1f),
            contentPadding = PaddingValues(horizontal = 16.dp, vertical = 8.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp)
        ) {
            when {
                selectedPatient == null -> item {
                    NoProfileRecordsCard(
                        subtitle = "Tạo hoặc chọn hồ sơ để xem đơn thuốc đã chốt.",
                        onCreateProfile = onCreateProfile
                    )
                }

                loading -> item {
                    RecordsLoadingBox("Đang tải đơn thuốc...")
                }

                errorMessage != null -> item {
                    AuthBanner(errorMessage!!, isError = true)
                    Spacer(modifier = Modifier.height(8.dp))
                    OutlinedButton(onClick = { reloadTick += 1 }, modifier = Modifier.fillMaxWidth()) {
                        Text("Thử lại")
                    }
                }

                prescriptions.isEmpty() -> item {
                    EmptyRecordsCard(
                        title = "Chưa có đơn thuốc hoàn tất",
                        subtitle = "Đơn thuốc chỉ hiển thị sau khi bác sĩ đã ký lượt khám và chốt toa cuối."
                    )
                }

                current != null -> {
                    if (prescriptions.size > 1) {
                        item {
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .horizontalScroll(rememberScrollState()),
                                horizontalArrangement = Arrangement.spacedBy(8.dp)
                            ) {
                                prescriptions.forEachIndexed { idx, item ->
                                    val label = "DT-${item.prescription.id.take(6).uppercase()}"
                                    RecordSelectorChip(
                                        label = label,
                                        selected = idx == selectedIndex,
                                        onClick = { selectedIndex = idx }
                                    )
                                }
                            }
                        }
                    }

                    val rx = current.prescription
                    val visit = current.visit
                    val note = current.note
                    val rxDate = (rx.finalizedAt ?: visit.signedAt ?: visit.startedAt).take(10)

                    // 1. Header & Diagnosis Card
                    item {
                        Card(
                            shape = RoundedCornerShape(16.dp),
                            colors = CardDefaults.cardColors(containerColor = Color.White),
                            border = BorderStroke(1.dp, AuthBorderStroke),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Column(modifier = Modifier.padding(16.dp)) {
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    Text(
                                        text = "Đơn số: DT-${rx.id.take(8).uppercase()}",
                                        fontSize = 12.sp,
                                        color = AuthTextMuted
                                    )
                                    Text(
                                        text = formatDateVi(rxDate),
                                        fontSize = 12.sp,
                                        color = AuthTextMuted
                                    )
                                }
                                Spacer(modifier = Modifier.height(6.dp))
                                Text(
                                    text = selectedPatient.fullName,
                                    fontSize = 16.sp,
                                    fontWeight = FontWeight.Bold,
                                    color = AuthTextDark
                                )
                                Spacer(modifier = Modifier.height(2.dp))
                                Text(
                                    text = "${sexLabelVi(selectedPatient.sex)} · ${formatDateVi(selectedPatient.birthDate)} · Đã ký · Chỉ đọc",
                                    fontSize = 12.sp,
                                    color = AuthTextMuted
                                )
                                current.pharmacyStatus?.let { status ->
                                    Spacer(modifier = Modifier.height(8.dp))
                                    PharmacyStatusBadge(
                                        holdState = status.latestHoldState,
                                        dispensedAt = status.dispensedAt
                                    )
                                }

                                HorizontalDivider(
                                    color = AuthBorderStroke,
                                    modifier = Modifier.padding(vertical = 10.dp)
                                )

                                val diagnosisText = note.diagnosis.ifBlank { "Chưa ghi nhận chẩn đoán" }
                                Text(
                                    text = buildAnnotatedString {
                                        withStyle(SpanStyle(color = AuthTextMuted)) {
                                            append("Chẩn đoán: ")
                                        }
                                        withStyle(SpanStyle(color = AuthTextDark, fontWeight = FontWeight.Medium)) {
                                            append(diagnosisText)
                                        }
                                    },
                                    fontSize = 13.sp,
                                    lineHeight = 19.sp
                                )
                                current.departmentName?.let { dept ->
                                    Spacer(modifier = Modifier.height(4.dp))
                                    Text(
                                        text = dept,
                                        fontSize = 12.sp,
                                        fontWeight = FontWeight.SemiBold,
                                        color = AuthBrandBlue
                                    )
                                }
                            }
                        }
                    }

                    // 2. Section header
                    item {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Text(
                                text = "Thuốc được kê",
                                fontSize = 15.sp,
                                fontWeight = FontWeight.Bold,
                                color = AuthTextDark
                            )
                            Text(
                                text = "${rx.lines.size} loại",
                                fontSize = 12.sp,
                                color = AuthTextMuted
                            )
                        }
                    }

                    // 3. Medication item cards
                    rx.lines.forEach { line ->
                        item {
                            MedicationLineCard(line)
                        }
                    }

                    // 4. Doctor's advice card
                    val advice = note.assessment.ifBlank { note.findings }
                    if (advice.isNotBlank()) {
                        item {
                            Card(
                                shape = RoundedCornerShape(16.dp),
                                colors = CardDefaults.cardColors(containerColor = Color.White),
                                border = BorderStroke(1.dp, AuthBorderStroke),
                                modifier = Modifier.fillMaxWidth()
                            ) {
                                Column(
                                    modifier = Modifier.padding(16.dp),
                                    verticalArrangement = Arrangement.spacedBy(6.dp)
                                ) {
                                    Text(
                                        text = "Lời dặn của bác sĩ",
                                        fontSize = 15.sp,
                                        fontWeight = FontWeight.Bold,
                                        color = AuthTextDark
                                    )
                                    Text(
                                        text = advice,
                                        fontSize = 13.sp,
                                        color = AuthTextMuted,
                                        lineHeight = 19.sp
                                    )
                                }
                            }
                        }
                    }
                }
            }
        }

        if (current != null) {
            DisabledPdfBottomBar()
        }
    }
}

private enum class FlagKind { NORMAL, HIGH, LOW, OTHER_ABNORMAL }

private fun classifyFlag(flag: String?): FlagKind = when (flag?.trim()?.uppercase()) {
    null, "", "N", "NORMAL" -> FlagKind.NORMAL
    "H", "HIGH", "HH" -> FlagKind.HIGH
    "L", "LOW", "LL" -> FlagKind.LOW
    else -> FlagKind.OTHER_ABNORMAL
}

@Composable
private fun LabIndicatorRow(item: LabResultItemDto) {
    val kind = classifyFlag(item.flag)
    val isAbnormal = kind != FlagKind.NORMAL
    val arrowSuffix = when (kind) {
        FlagKind.HIGH -> " ↑"
        FlagKind.LOW -> " ↓"
        FlagKind.OTHER_ABNORMAL -> " !"
        FlagKind.NORMAL -> ""
    }

    Row(
        modifier = Modifier
            .fillMaxWidth()
            .background(if (isAbnormal) AbnormalRowBg else Color.White)
            .padding(horizontal = 14.dp, vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        Column(modifier = Modifier.weight(1.45f)) {
            Text(
                text = item.testName?.takeIf { it.isNotBlank() } ?: item.testCode,
                fontSize = 13.sp,
                fontWeight = FontWeight.Medium,
                color = AuthTextDark
            )
            if (!item.unit.isNullOrBlank()) {
                Text(
                    text = item.unit,
                    fontSize = 11.sp,
                    color = AuthTextMuted
                )
            }
        }
        Text(
            text = "${item.valueText}$arrowSuffix",
            fontSize = 13.sp,
            fontWeight = FontWeight.Bold,
            color = if (isAbnormal) AbnormalRed else AuthTextDark,
            textAlign = TextAlign.Center,
            modifier = Modifier.weight(0.85f)
        )
        Text(
            text = item.referenceRange?.takeIf { it.isNotBlank() } ?: "—",
            fontSize = 12.sp,
            color = AuthTextMuted,
            textAlign = TextAlign.End,
            modifier = Modifier.weight(1f)
        )
    }
}

private data class DoseSlots(val morning: String?, val noon: String?, val evening: String?)

private fun parseDoseSlots(doseText: String): DoseSlots? {
    val lower = doseText.lowercase()
    val hasPeriod = lower.contains("sáng") || lower.contains("trưa") || lower.contains("tối") || lower.contains("chiều")
    if (!hasPeriod) return null

    fun extractFor(vararg keys: String): String? {
        for (key in keys) {
            val regex = Regex("""$key\s*[:\-]?\s*([^,;/]+)""", RegexOption.IGNORE_CASE)
            val m = regex.find(doseText)
            if (m != null) {
                val valStr = m.groupValues[1].trim()
                if (valStr.isNotEmpty() && valStr != "-" && valStr != "—") {
                    return valStr
                }
            }
        }
        return null
    }

    val m = extractFor("sáng")
    val n = extractFor("trưa")
    val e = extractFor("tối", "chiều")
    return if (m == null && n == null && e == null) null else DoseSlots(m, n, e)
}

@Composable
private fun MedicationLineCard(line: PrescriptionLineDto) {
    Card(
        shape = RoundedCornerShape(16.dp),
        colors = CardDefaults.cardColors(containerColor = Color.White),
        border = BorderStroke(1.dp, AuthBorderStroke),
        modifier = Modifier.fillMaxWidth()
    ) {
        Column(
            modifier = Modifier.padding(14.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically
            ) {
                Box(
                    modifier = Modifier
                        .size(38.dp)
                        .clip(RoundedCornerShape(10.dp))
                        .background(SoftBlueBg),
                    contentAlignment = Alignment.Center
                ) {
                    Icon(
                        imageVector = Icons.Default.Medication,
                        contentDescription = null,
                        tint = AuthBrandBlue,
                        modifier = Modifier.size(20.dp)
                    )
                }
                Spacer(modifier = Modifier.width(10.dp))
                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        text = line.nameSnapshot?.takeIf { it.isNotBlank() } ?: line.medicineCode,
                        fontSize = 15.sp,
                        fontWeight = FontWeight.Bold,
                        color = AuthTextDark
                    )
                    Text(
                        text = "Mã: ${line.medicineCode}",
                        fontSize = 12.sp,
                        color = AuthTextMuted
                    )
                }
                Spacer(modifier = Modifier.width(8.dp))
                Text(
                    text = "${line.quantity} đơn vị",
                    fontSize = 14.sp,
                    fontWeight = FontWeight.Bold,
                    color = AuthBrandBlue
                )
            }

            val parsed = remember(line.doseText) { parseDoseSlots(line.doseText) }
            if (parsed != null) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    DosePeriodChip("Sáng", parsed.morning, Modifier.weight(1f))
                    DosePeriodChip("Trưa", parsed.noon, Modifier.weight(1f))
                    DosePeriodChip("Tối", parsed.evening, Modifier.weight(1f))
                }
            } else {
                Surface(
                    color = SoftBlueBg,
                    shape = RoundedCornerShape(10.dp),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Text(
                        text = "Liều dùng: ${line.doseText}",
                        fontSize = 12.sp,
                        fontWeight = FontWeight.SemiBold,
                        color = AuthBrandBlue,
                        modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp)
                    )
                }
            }

            if (!line.instruction.isNullOrBlank()) {
                Text(
                    text = line.instruction,
                    fontSize = 12.sp,
                    color = AuthTextMuted,
                    lineHeight = 17.sp
                )
            }
        }
    }
}

@Composable
private fun DosePeriodChip(label: String, dose: String?, modifier: Modifier = Modifier) {
    val active = !dose.isNullOrBlank()
    Surface(
        color = if (active) SoftBlueBg else ScreenBg,
        shape = RoundedCornerShape(10.dp),
        modifier = modifier
    ) {
        Column(
            modifier = Modifier.padding(vertical = 8.dp, horizontal = 6.dp),
            horizontalAlignment = Alignment.CenterHorizontally
        ) {
            Text(
                text = label,
                fontSize = 11.sp,
                color = if (active) AuthBrandBlue else MutedChipText
            )
            Spacer(modifier = Modifier.height(2.dp))
            Text(
                text = dose ?: "—",
                fontSize = 12.sp,
                fontWeight = if (active) FontWeight.Bold else FontWeight.Normal,
                color = if (active) AuthBrandBlue else MutedChipText,
                textAlign = TextAlign.Center
            )
        }
    }
}

@Composable
private fun PharmacyStatusBadge(holdState: String, dispensedAt: String?) {
    val (label, bg, fg) = when (holdState.uppercase()) {
        "DISPENSED" -> Triple(
            if (!dispensedAt.isNullOrBlank()) "Đã cấp phát · ${formatInstantDateTime(dispensedAt)}" else "Đã cấp phát thuốc",
            MintBadgeBg,
            MintBadgeFg
        )
        "HELD", "SETTLEMENT_LOCKED", "COMMITTED" -> Triple(
            "Nhà thuốc đang xử lý cấp phát",
            SoftBlueBg,
            AuthBrandBlue
        )
        else -> Triple(
            "Chưa cấp phát tại nhà thuốc",
            ScreenBg,
            AuthTextMuted
        )
    }
    Surface(color = bg, shape = RoundedCornerShape(8.dp)) {
        Text(
            text = label,
            fontSize = 11.sp,
            fontWeight = FontWeight.SemiBold,
            color = fg,
            modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp)
        )
    }
}

@Composable
private fun RecordsTopBar(title: String, onBack: () -> Unit) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 8.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        IconButton(onClick = onBack) {
            Icon(
                imageVector = Icons.AutoMirrored.Filled.ArrowBack,
                contentDescription = "Quay lại",
                tint = AuthTextDark
            )
        }
        Text(
            text = title,
            fontSize = 19.sp,
            fontWeight = FontWeight.Bold,
            color = AuthTextDark
        )
    }
}

@Composable
private fun DisabledPdfBottomBar() {
    Surface(color = Color.White) {
        Column {
            Canvas(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(1.dp)
            ) {
                drawLine(
                    color = Color(0xFFCBD5E1),
                    start = Offset(0f, 0f),
                    end = Offset(size.width, 0f),
                    strokeWidth = 2f,
                    pathEffect = PathEffect.dashPathEffect(floatArrayOf(12f, 8f), 0f)
                )
            }
            Box(modifier = Modifier.padding(horizontal = 16.dp, vertical = 14.dp)) {
                Button(
                    onClick = {},
                    enabled = false,
                    shape = RoundedCornerShape(12.dp),
                    colors = ButtonDefaults.buttonColors(
                        disabledContainerColor = AuthBrandBlue.copy(alpha = 0.55f),
                        disabledContentColor = Color.White
                    ),
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(50.dp)
                ) {
                    Text(
                        text = "Xuất PDF · Chưa hỗ trợ",
                        fontSize = 14.sp,
                        fontWeight = FontWeight.SemiBold,
                        color = Color.White
                    )
                    Spacer(modifier = Modifier.width(8.dp))
                    Icon(
                        imageVector = Icons.Default.Download,
                        contentDescription = null,
                        tint = Color.White,
                        modifier = Modifier.size(18.dp)
                    )
                }
            }
        }
    }
}

@Composable
private fun RecordSelectorChip(label: String, selected: Boolean, onClick: () -> Unit) {
    Surface(
        shape = RoundedCornerShape(20.dp),
        color = if (selected) AuthBrandBlue else Color.White,
        border = if (selected) null else BorderStroke(1.dp, AuthBorderStroke),
        modifier = Modifier.clickable(onClick = onClick)
    ) {
        Text(
            text = label,
            fontSize = 12.sp,
            fontWeight = FontWeight.SemiBold,
            color = if (selected) Color.White else AuthTextDark,
            modifier = Modifier.padding(horizontal = 14.dp, vertical = 8.dp)
        )
    }
}

@Composable
private fun RecordInfoRow(label: String, value: String) {
    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.SpaceBetween
    ) {
        Text(label, fontSize = 13.sp, color = AuthTextMuted)
        Spacer(modifier = Modifier.width(12.dp))
        Text(
            text = value,
            fontSize = 13.sp,
            fontWeight = FontWeight.SemiBold,
            color = AuthTextDark,
            textAlign = TextAlign.End
        )
    }
}

@Composable
private fun RecordsLoadingBox(text: String) {
    Box(
        modifier = Modifier
            .fillMaxWidth()
            .padding(vertical = 48.dp),
        contentAlignment = Alignment.Center
    ) {
        Column(horizontalAlignment = Alignment.CenterHorizontally) {
            CircularProgressIndicator(color = AuthBrandBlue)
            Spacer(modifier = Modifier.height(10.dp))
            Text(text, fontSize = 13.sp, color = AuthTextMuted)
        }
    }
}

@Composable
private fun NoProfileRecordsCard(subtitle: String, onCreateProfile: () -> Unit) {
    Card(
        shape = RoundedCornerShape(16.dp),
        colors = CardDefaults.cardColors(containerColor = Color.White),
        border = BorderStroke(1.dp, AuthBorderStroke),
        modifier = Modifier.fillMaxWidth()
    ) {
        Column(
            modifier = Modifier.padding(22.dp),
            horizontalAlignment = Alignment.CenterHorizontally
        ) {
            Text("Chưa chọn hồ sơ bệnh nhân", fontWeight = FontWeight.Bold, color = AuthTextDark)
            Spacer(modifier = Modifier.height(6.dp))
            Text(subtitle, fontSize = 13.sp, color = AuthTextMuted, textAlign = TextAlign.Center)
            Spacer(modifier = Modifier.height(12.dp))
            Button(
                onClick = onCreateProfile,
                colors = ButtonDefaults.buttonColors(containerColor = AuthBrandBlue),
                shape = RoundedCornerShape(12.dp)
            ) {
                Text("Tạo hồ sơ ngay", color = Color.White, fontWeight = FontWeight.SemiBold)
            }
        }
    }
}

@Composable
private fun EmptyRecordsCard(title: String, subtitle: String) {
    Card(
        shape = RoundedCornerShape(16.dp),
        colors = CardDefaults.cardColors(containerColor = Color.White),
        border = BorderStroke(1.dp, AuthBorderStroke),
        modifier = Modifier.fillMaxWidth()
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(24.dp),
            horizontalAlignment = Alignment.CenterHorizontally
        ) {
            Box(
                modifier = Modifier
                    .size(48.dp)
                    .clip(RoundedCornerShape(14.dp))
                    .background(SoftBlueBg),
                contentAlignment = Alignment.Center
            ) {
                Icon(
                    imageVector = Icons.Outlined.Description,
                    contentDescription = null,
                    tint = AuthBrandBlue
                )
            }
            Spacer(modifier = Modifier.height(12.dp))
            Text(title, fontSize = 15.sp, fontWeight = FontWeight.Bold, color = AuthTextDark, textAlign = TextAlign.Center)
            Spacer(modifier = Modifier.height(6.dp))
            Text(subtitle, fontSize = 13.sp, color = AuthTextMuted, textAlign = TextAlign.Center, lineHeight = 19.sp)
        }
    }
}

private fun sexLabelVi(sex: String?): String = when (sex?.uppercase()) {
    "MALE", "M" -> "Nam"
    "FEMALE", "F" -> "Nữ"
    null, "" -> "Chưa rõ"
    else -> "Khác"
}
