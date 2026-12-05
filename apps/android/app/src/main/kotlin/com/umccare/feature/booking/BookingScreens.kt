package com.umccare.feature.booking

import android.annotation.SuppressLint
import android.graphics.Bitmap
import android.net.Uri
import android.webkit.CookieManager
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.ArrowForward
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowLeft
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.material.icons.automirrored.filled.ReceiptLong
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.ErrorOutline
import androidx.compose.material.icons.filled.LocalHospital
import androidx.compose.material.icons.filled.QrCode2
import androidx.compose.material.icons.filled.Schedule
import androidx.compose.material.icons.outlined.AccountBalanceWallet
import androidx.compose.material.icons.outlined.CalendarMonth
import androidx.compose.material.icons.outlined.CheckCircle
import androidx.compose.material.icons.outlined.CreditCard
import androidx.compose.material.icons.outlined.Info
import androidx.compose.material.icons.outlined.Payments
import androidx.compose.material.icons.outlined.Person
import androidx.compose.material.icons.outlined.VerifiedUser
import androidx.compose.material.icons.outlined.WbSunny
import androidx.compose.material.icons.outlined.WbTwilight
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import com.umccare.core.network.AppointmentHoldDto
import com.umccare.core.network.AvailableSlotDto
import com.umccare.core.network.ChargeDetailData
import com.umccare.core.network.DepartmentDto
import com.umccare.core.network.DoctorDto
import com.umccare.core.network.MedicalServiceDto
import com.umccare.core.network.PatientDto
import com.umccare.core.network.ReceiptDto
import com.umccare.core.network.StripeCheckoutSessionData
import com.umccare.feature.account.AuthBanner
import com.umccare.feature.account.AuthBorderStroke
import com.umccare.feature.account.AuthBrandBlue
import com.umccare.feature.account.AuthTextDark
import com.umccare.feature.account.AuthTextMuted
import com.umccare.feature.profile.relationLabel
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import java.text.NumberFormat
import java.time.DayOfWeek
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale
import java.util.UUID

sealed interface BookingRoute {
    data object SlotPicker : BookingRoute
    data class Confirm(
        val patient: PatientDto,
        val department: DepartmentDto,
        val doctor: DoctorDto,
        val service: MedicalServiceDto,
        val slot: AvailableSlotDto,
        val hold: AppointmentHoldDto
    ) : BookingRoute

    data class Payment(
        val patient: PatientDto,
        val department: DepartmentDto,
        val doctor: DoctorDto,
        val service: MedicalServiceDto,
        val slot: AvailableSlotDto,
        val appointmentId: String,
        val initialChargeId: String? = null
    ) : BookingRoute

    data class Success(
        val patient: PatientDto,
        val doctor: DoctorDto,
        val service: MedicalServiceDto,
        val slot: AvailableSlotDto,
        val appointmentId: String,
        val receiptId: String?
    ) : BookingRoute

    data class Receipt(
        val receiptId: String,
        val patientName: String
    ) : BookingRoute
}

private val ScreenBg = Color(0xFFF6F8FC)
private val SoftBlueBg = Color(0xFFEFF6FF)
private val SoftGreenBg = Color(0xFFE8F7EE)
private val GreenSuccess = Color(0xFF15803D)
private val TealCount = Color(0xFF16877F)
private val DisabledChipBg = Color(0xFFEDF0F5)
private val DisabledChipText = Color(0xFF9BA7B8)
private val DoctorBackdrop = Color(0xFFD8E7FF)
private val ProfileIconBg = Color(0xFFEBF3FF)

internal fun formatVnd(amount: Long?): String {
    if (amount == null) return "Chưa có giá"
    return NumberFormat.getCurrencyInstance(Locale("vi", "VN")).format(amount)
}

internal fun extractStartTime(startIso: String): String = try {
    Instant.parse(startIso).atZone(ZoneId.systemDefault())
        .format(DateTimeFormatter.ofPattern("HH:mm"))
} catch (_: Exception) {
    startIso.substringAfter('T', startIso).take(5)
}

internal fun slotHour(startIso: String): Int = try {
    Instant.parse(startIso).atZone(ZoneId.systemDefault()).hour
} catch (_: Exception) {
    extractStartTime(startIso).take(2).toIntOrNull() ?: 8
}

internal fun weekdayShortVi(day: DayOfWeek): String = when (day) {
    DayOfWeek.MONDAY -> "T2"
    DayOfWeek.TUESDAY -> "T3"
    DayOfWeek.WEDNESDAY -> "T4"
    DayOfWeek.THURSDAY -> "T5"
    DayOfWeek.FRIDAY -> "T6"
    DayOfWeek.SATURDAY -> "T7"
    DayOfWeek.SUNDAY -> "CN"
}

internal fun formatTimeRange(startIso: String, endIso: String): String = try {
    val zone = ZoneId.systemDefault()
    val fmt = DateTimeFormatter.ofPattern("HH:mm")
    val start = Instant.parse(startIso).atZone(zone).format(fmt)
    val end = Instant.parse(endIso).atZone(zone).format(fmt)
    "$start – $end"
} catch (_: Exception) {
    "$startIso – $endIso"
}

internal fun formatDateVi(isoDate: String): String = try {
    val d = LocalDate.parse(isoDate)
    d.format(DateTimeFormatter.ofPattern("dd/MM/yyyy"))
} catch (_: Exception) {
    isoDate
}

internal fun formatInstantDateTime(iso: String?): String {
    if (iso.isNullOrBlank()) return "Vừa phát hành"
    return try {
        Instant.parse(iso).atZone(ZoneId.systemDefault())
            .format(DateTimeFormatter.ofPattern("HH:mm · dd/MM/yyyy"))
    } catch (_: Exception) {
        iso
    }
}

@Composable
fun SlotPickerScreen(
    profiles: List<PatientDto>,
    initialPatientId: String?,
    bookingController: BookingController,
    onBack: () -> Unit,
    onCreateProfile: () -> Unit,
    onUnauthorized: () -> Unit,
    onHoldCreated: (BookingRoute.Confirm) -> Unit
) {
    val scope = rememberCoroutineScope()
    var selectedPatientId by remember(profiles, initialPatientId) {
        mutableStateOf(
            profiles.firstOrNull { it.id == initialPatientId }?.id ?: profiles.firstOrNull()?.id
        )
    }

    var catalogLoading by remember { mutableStateOf(true) }
    var catalogError by remember { mutableStateOf<String?>(null) }
    var catalog by remember { mutableStateOf<CatalogBundle?>(null) }
    var reloadTick by remember { mutableIntStateOf(0) }

    var selectedDeptId by remember { mutableStateOf<String?>(null) }
    var selectedDoctorId by remember { mutableStateOf<String?>(null) }
    var selectedServiceId by remember { mutableStateOf<String?>(null) }

    var weekOffset by remember { mutableIntStateOf(0) }
    val today = remember { LocalDate.now() }
    val weekDates = remember(weekOffset, today) {
        val start = today.plusWeeks(weekOffset.toLong())
        (0L..6L).map { start.plusDays(it) }
    }
    var selectedDate by remember { mutableStateOf(today.toString()) }

    var slotsLoading by remember { mutableStateOf(false) }
    var slotsError by remember { mutableStateOf<String?>(null) }
    var slots by remember { mutableStateOf<List<AvailableSlotDto>>(emptyList()) }
    var selectedSlotId by remember { mutableStateOf<String?>(null) }

    var holding by remember { mutableStateOf(false) }
    var holdError by remember { mutableStateOf<String?>(null) }
    var showCatalogPicker by remember { mutableStateOf(false) }
    var showProfilePicker by remember { mutableStateOf(false) }

    BackHandler(enabled = !holding, onBack = onBack)

    LaunchedEffect(reloadTick) {
        catalogLoading = true
        catalogError = null
        when (val res = bookingController.loadCatalog()) {
            is BookingOutcome.Success -> {
                catalog = res.data
                if (selectedDeptId == null || res.data.departments.none { it.id == selectedDeptId }) {
                    selectedDeptId = res.data.departments.firstOrNull()?.id
                }
            }
            is BookingOutcome.Failure -> {
                if (res.httpStatus == 401) {
                    onUnauthorized()
                    return@LaunchedEffect
                }
                catalogError = res.message
            }
        }
        catalogLoading = false
    }

    val filteredDoctors = remember(catalog, selectedDeptId) {
        catalog?.doctors?.filter { selectedDeptId == null || it.departmentId == selectedDeptId }.orEmpty()
    }
    val filteredServices = remember(catalog, selectedDeptId) {
        catalog?.services?.filter { selectedDeptId == null || it.departmentId == selectedDeptId }.orEmpty()
    }

    LaunchedEffect(filteredDoctors) {
        if (filteredDoctors.none { it.id == selectedDoctorId }) {
            selectedDoctorId = filteredDoctors.firstOrNull()?.id
        }
    }
    LaunchedEffect(filteredServices) {
        if (filteredServices.none { it.id == selectedServiceId }) {
            selectedServiceId = filteredServices.firstOrNull()?.id
        }
    }

    LaunchedEffect(selectedDoctorId, selectedServiceId, selectedDate) {
        slots = emptyList()
        selectedSlotId = null
        slotsError = null
        val docId = selectedDoctorId ?: return@LaunchedEffect
        val svcId = selectedServiceId ?: return@LaunchedEffect
        slotsLoading = true
        when (val res = bookingController.loadAvailableSlots(docId, svcId, selectedDate)) {
            is BookingOutcome.Success -> {
                slots = res.data
                selectedSlotId = res.data.firstOrNull { it.remainingCapacity > 0 }?.slotId
            }
            is BookingOutcome.Failure -> {
                if (res.httpStatus == 401) {
                    onUnauthorized()
                    return@LaunchedEffect
                }
                slotsError = res.message
            }
        }
        slotsLoading = false
    }

    val selectedPatient = profiles.firstOrNull { it.id == selectedPatientId }
    val selectedDept = catalog?.departments?.firstOrNull { it.id == selectedDeptId }
    val selectedDoctor = filteredDoctors.firstOrNull { it.id == selectedDoctorId }
    val selectedService = filteredServices.firstOrNull { it.id == selectedServiceId }
    val selectedSlot = slots.firstOrNull { it.slotId == selectedSlotId }

    val morningSlots = remember(slots) { slots.filter { slotHour(it.startAt) < 12 } }
    val afternoonSlots = remember(slots) { slots.filter { slotHour(it.startAt) >= 12 } }
    val availableSlotCount = remember(slots) { slots.count { it.remainingCapacity > 0 } }

    if (showCatalogPicker && catalog != null) {
        AlertDialog(
            onDismissRequest = { showCatalogPicker = false },
            title = { Text("Chọn khoa, bác sĩ & dịch vụ", fontSize = 17.sp, fontWeight = FontWeight.Bold) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    Text("Chuyên khoa", fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = AuthTextMuted)
                    Row(
                        modifier = Modifier.horizontalScroll(rememberScrollState()),
                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        catalog!!.departments.forEach { dept ->
                            FilterChip(
                                selected = dept.id == selectedDeptId,
                                onClick = { selectedDeptId = dept.id },
                                label = { Text(dept.name) }
                            )
                        }
                    }

                    Text("Bác sĩ", fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = AuthTextMuted)
                    Row(
                        modifier = Modifier.horizontalScroll(rememberScrollState()),
                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        filteredDoctors.forEach { doc ->
                            FilterChip(
                                selected = doc.id == selectedDoctorId,
                                onClick = { selectedDoctorId = doc.id },
                                label = { Text(doc.displayName) }
                            )
                        }
                    }

                    Text("Dịch vụ", fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = AuthTextMuted)
                    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        filteredServices.forEach { svc ->
                            val chosen = svc.id == selectedServiceId
                            Surface(
                                shape = RoundedCornerShape(10.dp),
                                color = if (chosen) SoftBlueBg else Color.White,
                                border = BorderStroke(1.dp, if (chosen) AuthBrandBlue else AuthBorderStroke),
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .clickable { selectedServiceId = svc.id }
                            ) {
                                Row(
                                    modifier = Modifier.padding(10.dp),
                                    horizontalArrangement = Arrangement.SpaceBetween
                                ) {
                                    Text(svc.name, fontSize = 13.sp, color = AuthTextDark, modifier = Modifier.weight(1f))
                                    Text(formatVnd(svc.price?.amountVnd), fontSize = 12.sp, fontWeight = FontWeight.Bold, color = AuthBrandBlue)
                                }
                            }
                        }
                    }
                }
            },
            confirmButton = {
                TextButton(onClick = { showCatalogPicker = false }) { Text("Xong") }
            }
        )
    }

    if (showProfilePicker) {
        AlertDialog(
            onDismissRequest = { showProfilePicker = false },
            title = { Text("Chọn hồ sơ người khám", fontSize = 17.sp, fontWeight = FontWeight.Bold) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    profiles.forEach { p ->
                        val chosen = p.id == selectedPatientId
                        Surface(
                            shape = RoundedCornerShape(12.dp),
                            color = if (chosen) SoftBlueBg else Color.White,
                            border = BorderStroke(1.dp, if (chosen) AuthBrandBlue else AuthBorderStroke),
                            modifier = Modifier
                                .fillMaxWidth()
                                .clickable {
                                    selectedPatientId = p.id
                                    showProfilePicker = false
                                }
                        ) {
                            Column(modifier = Modifier.padding(12.dp)) {
                                Text(p.fullName, fontSize = 14.sp, fontWeight = FontWeight.Bold, color = AuthTextDark)
                                Text(
                                    "${formatDateVi(p.birthDate)} · ${relationLabel(p.relation)}",
                                    fontSize = 12.sp,
                                    color = AuthTextMuted
                                )
                            }
                        }
                    }
                }
            },
            confirmButton = {
                TextButton(onClick = {
                    showProfilePicker = false
                    onCreateProfile()
                }) { Text("+ Tạo hồ sơ mới") }
            },
            dismissButton = {
                TextButton(onClick = { showProfilePicker = false }) { Text("Đóng") }
            }
        )
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(ScreenBg)
            .statusBarsPadding()
            .navigationBarsPadding()
    ) {
        // Top bar hòa nền #F6F8FC như Figma
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 8.dp, vertical = 10.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            IconButton(onClick = { if (!holding) onBack() }) {
                Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Quay lại", tint = AuthTextDark)
            }
            Text(
                text = "Chọn ngày & giờ khám",
                fontSize = 19.sp,
                fontWeight = FontWeight.Bold,
                color = AuthTextDark
            )
        }

        LazyColumn(
            modifier = Modifier.weight(1f),
            contentPadding = PaddingValues(horizontal = 16.dp, vertical = 6.dp),
            verticalArrangement = Arrangement.spacedBy(18.dp)
        ) {
            holdError?.let { err ->
                item { AuthBanner(err, isError = true) }
            }

            if (catalogLoading) {
                item {
                    Box(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(vertical = 40.dp),
                        contentAlignment = Alignment.Center
                    ) {
                        CircularProgressIndicator(color = AuthBrandBlue)
                    }
                }
            } else if (catalogError != null) {
                item {
                    AuthBanner(catalogError!!, isError = true)
                    OutlinedButton(onClick = { reloadTick += 1 }, modifier = Modifier.fillMaxWidth()) {
                        Text("Thử tải lại danh mục")
                    }
                }
            } else {
                // 1. Thẻ tóm tắt Bác sĩ / Khoa / Phí khám (nhấn Đổi để chọn lại khoa/bác sĩ/dịch vụ)
                item {
                    Card(
                        shape = RoundedCornerShape(16.dp),
                        colors = CardDefaults.cardColors(containerColor = Color.White),
                        border = BorderStroke(1.dp, AuthBorderStroke),
                        modifier = Modifier
                            .fillMaxWidth()
                            .clickable { showCatalogPicker = true }
                    ) {
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(14.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Box(
                                modifier = Modifier
                                    .size(60.dp)
                                    .clip(RoundedCornerShape(14.dp))
                                    .background(DoctorBackdrop),
                                contentAlignment = Alignment.Center
                            ) {
                                Icon(
                                    imageVector = Icons.Default.LocalHospital,
                                    contentDescription = null,
                                    tint = AuthBrandBlue,
                                    modifier = Modifier.size(28.dp)
                                )
                            }
                            Spacer(modifier = Modifier.width(12.dp))
                            Column(modifier = Modifier.weight(1f)) {
                                Text(
                                    text = selectedDoctor?.displayName ?: "Chưa có bác sĩ",
                                    fontSize = 15.sp,
                                    fontWeight = FontWeight.Bold,
                                    color = AuthTextDark,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis
                                )
                                Text(
                                    text = listOfNotNull(selectedDept?.name, selectedService?.name).joinToString(" · "),
                                    fontSize = 12.sp,
                                    color = AuthTextMuted,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis
                                )
                                Spacer(modifier = Modifier.height(3.dp))
                                Text(
                                    text = "${formatVnd(selectedService?.price?.amountVnd)} / lượt khám",
                                    fontSize = 13.sp,
                                    fontWeight = FontWeight.SemiBold,
                                    color = AuthBrandBlue
                                )
                            }
                            Text(
                                text = "Đổi",
                                fontSize = 13.sp,
                                fontWeight = FontWeight.SemiBold,
                                color = AuthBrandBlue,
                                modifier = Modifier.padding(start = 8.dp)
                            )
                        }
                    }
                }

                // 2. Chọn ngày khám + stepper tháng + dải 7 ngày dọc
                item {
                    val headerDate = LocalDate.parse(selectedDate)
                    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Text(
                                text = "Chọn ngày khám",
                                fontSize = 15.sp,
                                fontWeight = FontWeight.Bold,
                                color = AuthTextDark
                            )
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                IconButton(
                                    onClick = {
                                        if (weekOffset > 0) {
                                            weekOffset -= 1
                                            selectedDate = today.plusWeeks(weekOffset.toLong()).toString()
                                        }
                                    },
                                    enabled = weekOffset > 0,
                                    modifier = Modifier.size(28.dp)
                                ) {
                                    Icon(
                                        Icons.AutoMirrored.Filled.KeyboardArrowLeft,
                                        contentDescription = "Tuần trước",
                                        tint = if (weekOffset > 0) AuthTextDark else DisabledChipText
                                    )
                                }
                                Text(
                                    text = "Tháng ${headerDate.monthValue}, ${headerDate.year}",
                                    fontSize = 13.sp,
                                    fontWeight = FontWeight.SemiBold,
                                    color = AuthTextDark
                                )
                                IconButton(
                                    onClick = {
                                        weekOffset += 1
                                        selectedDate = today.plusWeeks(weekOffset.toLong()).toString()
                                    },
                                    modifier = Modifier.size(28.dp)
                                ) {
                                    Icon(
                                        Icons.AutoMirrored.Filled.KeyboardArrowRight,
                                        contentDescription = "Tuần sau",
                                        tint = AuthTextDark
                                    )
                                }
                            }
                        }

                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.spacedBy(6.dp)
                        ) {
                            weekDates.forEach { d ->
                                val iso = d.toString()
                                val selected = iso == selectedDate
                                Surface(
                                    shape = RoundedCornerShape(12.dp),
                                    color = if (selected) AuthBrandBlue else Color.White,
                                    border = if (selected) null else BorderStroke(1.dp, AuthBorderStroke),
                                    modifier = Modifier
                                        .weight(1f)
                                        .clickable { selectedDate = iso }
                                ) {
                                    Column(
                                        modifier = Modifier.padding(vertical = 10.dp),
                                        horizontalAlignment = Alignment.CenterHorizontally
                                    ) {
                                        Text(
                                            text = weekdayShortVi(d.dayOfWeek),
                                            fontSize = 11.sp,
                                            color = if (selected) Color.White.copy(alpha = 0.9f) else AuthTextMuted
                                        )
                                        Spacer(modifier = Modifier.height(4.dp))
                                        Text(
                                            text = String.format(Locale.US, "%02d", d.dayOfMonth),
                                            fontSize = 15.sp,
                                            fontWeight = FontWeight.Bold,
                                            color = if (selected) Color.White else AuthTextDark
                                        )
                                    }
                                }
                            }
                        }
                    }
                }

                // 3. Khung giờ khám (header + chú thích 3 màu + Buổi sáng / Buổi chiều lưới 4 cột)
                item {
                    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Text(
                                text = "Khung giờ khám",
                                fontSize = 15.sp,
                                fontWeight = FontWeight.Bold,
                                color = AuthTextDark
                            )
                            Text(
                                text = "$availableSlotCount khung giờ còn trống",
                                fontSize = 12.sp,
                                fontWeight = FontWeight.SemiBold,
                                color = TealCount
                            )
                        }

                        Row(horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                            SlotLegendItem(Color.White, AuthBorderStroke, "Còn trống")
                            SlotLegendItem(AuthBrandBlue, AuthBrandBlue, "Đang chọn")
                            SlotLegendItem(DisabledChipBg, DisabledChipBg, "Đã hết")
                        }

                        when {
                            slotsLoading -> Box(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(vertical = 20.dp),
                                contentAlignment = Alignment.Center
                            ) {
                                CircularProgressIndicator(modifier = Modifier.size(24.dp), color = AuthBrandBlue)
                            }

                            slotsError != null -> AuthBanner(slotsError!!, isError = true)

                            slots.isEmpty() -> Surface(
                                shape = RoundedCornerShape(12.dp),
                                color = Color.White,
                                border = BorderStroke(1.dp, AuthBorderStroke),
                                modifier = Modifier.fillMaxWidth()
                            ) {
                                Text(
                                    text = "Chưa có lịch trống trong ngày ${formatDateVi(selectedDate)}.",
                                    fontSize = 13.sp,
                                    color = AuthTextMuted,
                                    modifier = Modifier.padding(14.dp)
                                )
                            }

                            else -> {
                                if (morningSlots.isNotEmpty()) {
                                    SlotSessionGrid(
                                        icon = Icons.Outlined.WbSunny,
                                        label = "Buổi sáng",
                                        slots = morningSlots,
                                        selectedSlotId = selectedSlotId,
                                        onSelect = { selectedSlotId = it }
                                    )
                                }
                                if (afternoonSlots.isNotEmpty()) {
                                    SlotSessionGrid(
                                        icon = Icons.Outlined.WbTwilight,
                                        label = "Buổi chiều",
                                        slots = afternoonSlots,
                                        selectedSlotId = selectedSlotId,
                                        onSelect = { selectedSlotId = it }
                                    )
                                }
                            }
                        }
                    }
                }

                // 4. Người khám (nằm dưới khung giờ + nút Thay đổi)
                item {
                    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Text(
                                text = "Người khám",
                                fontSize = 15.sp,
                                fontWeight = FontWeight.Bold,
                                color = AuthTextDark
                            )
                            Text(
                                text = if (profiles.isEmpty()) "Tạo hồ sơ" else "Thay đổi",
                                fontSize = 13.sp,
                                fontWeight = FontWeight.SemiBold,
                                color = AuthBrandBlue,
                                modifier = Modifier.clickable {
                                    if (profiles.isEmpty()) onCreateProfile() else showProfilePicker = true
                                }
                            )
                        }

                        if (selectedPatient == null) {
                            OutlinedButton(onClick = onCreateProfile, modifier = Modifier.fillMaxWidth()) {
                                Text("Tạo hồ sơ bệnh nhân")
                            }
                        } else {
                            Card(
                                shape = RoundedCornerShape(16.dp),
                                colors = CardDefaults.cardColors(containerColor = Color.White),
                                border = BorderStroke(1.dp, AuthBorderStroke),
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .clickable { showProfilePicker = true }
                            ) {
                                Row(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .padding(14.dp),
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    Box(
                                        modifier = Modifier
                                            .size(40.dp)
                                            .clip(CircleShape)
                                            .background(ProfileIconBg),
                                        contentAlignment = Alignment.Center
                                    ) {
                                        Icon(
                                            imageVector = Icons.Outlined.Person,
                                            contentDescription = null,
                                            tint = AuthBrandBlue,
                                            modifier = Modifier.size(20.dp)
                                        )
                                    }
                                    Spacer(modifier = Modifier.width(12.dp))
                                    Column(modifier = Modifier.weight(1f)) {
                                        Text(
                                            text = selectedPatient.fullName,
                                            fontSize = 14.sp,
                                            fontWeight = FontWeight.Bold,
                                            color = AuthTextDark
                                        )
                                        Text(
                                            text = "${formatDateVi(selectedPatient.birthDate)} · ${relationLabel(selectedPatient.relation)}",
                                            fontSize = 12.sp,
                                            color = AuthTextMuted
                                        )
                                    }
                                    Icon(
                                        imageVector = Icons.Outlined.CheckCircle,
                                        contentDescription = null,
                                        tint = AuthBrandBlue,
                                        modifier = Modifier.size(22.dp)
                                    )
                                }
                            }
                        }
                    }
                }
            }
        }

        // 5. Sticky bottom summary & CTA bar
        Surface(color = Color.White, shadowElevation = 6.dp) {
            Column {
                HorizontalDivider(color = AuthBorderStroke)
                Column(modifier = Modifier.padding(horizontal = 16.dp, vertical = 12.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column {
                            Text(
                                text = "${selectedSlot?.let { extractStartTime(it.startAt) } ?: "--:--"} · ${formatDateVi(selectedDate)}",
                                fontSize = 13.sp,
                                fontWeight = FontWeight.SemiBold,
                                color = AuthTextDark
                            )
                            Text(
                                text = "Phí khám dự kiến",
                                fontSize = 11.sp,
                                color = AuthTextMuted
                            )
                        }
                        Text(
                            text = formatVnd(selectedService?.price?.amountVnd),
                            fontSize = 17.sp,
                            fontWeight = FontWeight.Bold,
                            color = AuthBrandBlue
                        )
                    }
                    Spacer(modifier = Modifier.height(10.dp))
                    Button(
                        onClick = {
                            val p = selectedPatient ?: return@Button
                            val dept = selectedDept ?: return@Button
                            val doc = selectedDoctor ?: return@Button
                            val svc = selectedService ?: return@Button
                            val slot = selectedSlot ?: return@Button
                            holding = true
                            holdError = null
                            scope.launch {
                                when (val res = bookingController.createHold(p.id, slot.slotId)) {
                                    is BookingOutcome.Success -> onHoldCreated(
                                        BookingRoute.Confirm(p, dept, doc, svc, slot, res.data)
                                    )
                                    is BookingOutcome.Failure -> {
                                        if (res.httpStatus == 401) {
                                            onUnauthorized()
                                        } else {
                                            holdError = res.message
                                        }
                                    }
                                }
                                holding = false
                            }
                        },
                        enabled = !holding && selectedPatient != null && selectedDept != null &&
                            selectedDoctor != null && selectedService != null && selectedSlot != null,
                        shape = RoundedCornerShape(12.dp),
                        colors = ButtonDefaults.buttonColors(containerColor = AuthBrandBlue),
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(50.dp)
                    ) {
                        if (holding) {
                            CircularProgressIndicator(color = Color.White, modifier = Modifier.size(22.dp), strokeWidth = 2.dp)
                        } else {
                            Text("Tiếp tục đặt khám", fontWeight = FontWeight.SemiBold, color = Color.White)
                            Spacer(modifier = Modifier.width(6.dp))
                            Icon(Icons.AutoMirrored.Filled.ArrowForward, contentDescription = null, tint = Color.White)
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun SlotLegendItem(fill: Color, border: Color, label: String) {
    Row(verticalAlignment = Alignment.CenterVertically) {
        Box(
            modifier = Modifier
                .size(12.dp)
                .clip(RoundedCornerShape(3.dp))
                .background(fill)
                .border(1.dp, border, RoundedCornerShape(3.dp))
        )
        Spacer(modifier = Modifier.width(6.dp))
        Text(label, fontSize = 11.sp, color = AuthTextMuted)
    }
}

@Composable
private fun SlotSessionGrid(
    icon: ImageVector,
    label: String,
    slots: List<AvailableSlotDto>,
    selectedSlotId: String?,
    onSelect: (String) -> Unit
) {
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Icon(icon, contentDescription = null, tint = AuthTextMuted, modifier = Modifier.size(15.dp))
            Spacer(modifier = Modifier.width(6.dp))
            Text(label, fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = AuthTextMuted)
        }
        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            slots.chunked(4).forEach { rowSlots ->
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    rowSlots.forEach { slot ->
                        val available = slot.remainingCapacity > 0
                        val selected = slot.slotId == selectedSlotId && available
                        Surface(
                            shape = RoundedCornerShape(10.dp),
                            color = when {
                                !available -> DisabledChipBg
                                selected -> AuthBrandBlue
                                else -> Color.White
                            },
                            border = if (!available || selected) null else BorderStroke(1.dp, AuthBorderStroke),
                            modifier = Modifier
                                .weight(1f)
                                .height(42.dp)
                                .clickable(enabled = available) { onSelect(slot.slotId) }
                        ) {
                            Box(contentAlignment = Alignment.Center) {
                                Text(
                                    text = extractStartTime(slot.startAt),
                                    fontSize = 13.sp,
                                    fontWeight = if (selected) FontWeight.Bold else FontWeight.SemiBold,
                                    color = when {
                                        !available -> DisabledChipText
                                        selected -> Color.White
                                        else -> AuthTextDark
                                    },
                                    textDecoration = if (!available) TextDecoration.LineThrough else null
                                )
                            }
                        }
                    }
                    repeat(4 - rowSlots.size) {
                        Spacer(modifier = Modifier.weight(1f))
                    }
                }
            }
        }
    }
}

@Composable
fun BookingConfirmScreen(
    route: BookingRoute.Confirm,
    bookingController: BookingController,
    onBackAndRelease: () -> Unit,
    onUnauthorized: () -> Unit,
    onProceedPayment: (BookingRoute.Payment) -> Unit
) {
    val scope = rememberCoroutineScope()
    var remainingSec by remember(route.hold.holdId) {
        mutableLongStateOf(BookingController.remainingSeconds(route.hold.expiresAt))
    }
    var submitting by remember { mutableStateOf(false) }
    var errorMessage by remember { mutableStateOf<String?>(null) }

    val handleBack: () -> Unit = {
        if (!submitting) {
            scope.launch {
                bookingController.releaseHold(route.hold.holdId)
                onBackAndRelease()
            }
        }
    }

    BackHandler(onBack = handleBack)

    LaunchedEffect(route.hold.holdId, route.hold.expiresAt) {
        while (remainingSec > 0) {
            delay(1000L)
            remainingSec = BookingController.remainingSeconds(route.hold.expiresAt)
        }
    }

    val expired = remainingSec <= 0L
    val feeVnd = route.hold.priceSnapshot?.amountVnd ?: route.service.price?.amountVnd
    val mm = remainingSec / 60
    val ss = remainingSec % 60
    val patientInitial = route.patient.fullName.trim().split(Regex("\\s+")).lastOrNull()?.firstOrNull()?.uppercaseChar()?.toString() ?: "B"

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(ScreenBg)
            .statusBarsPadding()
            .navigationBarsPadding()
    ) {
        BookingTopBar(title = "Xác nhận đặt khám", onBack = handleBack)

        LazyColumn(
            modifier = Modifier.weight(1f),
            contentPadding = PaddingValues(horizontal = 16.dp, vertical = 8.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp)
        ) {
            // 1. Banner giữ chỗ 10 phút
            item {
                Surface(
                    color = if (expired) Color(0xFFFFEBEE) else ProfileIconBg,
                    shape = RoundedCornerShape(14.dp),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Row(
                        modifier = Modifier.padding(14.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Icon(
                            imageVector = if (expired) Icons.Default.ErrorOutline else Icons.Default.Schedule,
                            contentDescription = null,
                            tint = if (expired) Color(0xFFC62828) else AuthBrandBlue
                        )
                        Spacer(modifier = Modifier.width(10.dp))
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = if (expired) "Hết hạn giữ chỗ" else "Chỗ khám đang được giữ",
                                fontSize = 13.sp,
                                fontWeight = FontWeight.Bold,
                                color = if (expired) Color(0xFFC62828) else AuthTextDark
                            )
                            Text(
                                text = if (expired) "Vui lòng quay lại chọn khung giờ khác." else "Hoàn tất trong 10 phút để giữ lịch.",
                                fontSize = 12.sp,
                                color = if (expired) Color(0xFFC62828) else AuthTextMuted
                            )
                        }
                        if (!expired) {
                            Text(
                                text = String.format(Locale.US, "%02d:%02d", mm, ss),
                                fontSize = 14.sp,
                                fontWeight = FontWeight.Bold,
                                color = AuthBrandBlue
                            )
                        }
                    }
                }
            }

            errorMessage?.let { err ->
                item { AuthBanner(err, isError = true) }
            }

            // 2. Hồ sơ người khám
            item {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("Hồ sơ người khám", fontSize = 15.sp, fontWeight = FontWeight.Bold, color = AuthTextDark)
                    Card(
                        shape = RoundedCornerShape(16.dp),
                        colors = CardDefaults.cardColors(containerColor = Color.White),
                        border = BorderStroke(1.5.dp, AuthBrandBlue),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(14.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Box(
                                modifier = Modifier
                                    .size(40.dp)
                                    .clip(CircleShape)
                                    .background(ProfileIconBg),
                                contentAlignment = Alignment.Center
                            ) {
                                Text(patientInitial, fontWeight = FontWeight.Bold, color = AuthBrandBlue)
                            }
                            Spacer(modifier = Modifier.width(12.dp))
                            Column(modifier = Modifier.weight(1f)) {
                                Text(route.patient.fullName, fontSize = 14.sp, fontWeight = FontWeight.Bold, color = AuthTextDark)
                                Text(
                                    "${formatDateVi(route.patient.birthDate)} · ${relationLabel(route.patient.relation)}",
                                    fontSize = 12.sp,
                                    color = AuthTextMuted
                                )
                            }
                            Icon(Icons.Default.CheckCircle, contentDescription = null, tint = AuthBrandBlue, modifier = Modifier.size(22.dp))
                        }
                    }
                }
            }

            // 3. Thông tin khám
            item {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("Thông tin khám", fontSize = 15.sp, fontWeight = FontWeight.Bold, color = AuthTextDark)
                    Card(
                        shape = RoundedCornerShape(16.dp),
                        colors = CardDefaults.cardColors(containerColor = Color.White),
                        border = BorderStroke(1.dp, AuthBorderStroke),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Column(modifier = Modifier.padding(16.dp)) {
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                Box(
                                    modifier = Modifier
                                        .size(48.dp)
                                        .clip(RoundedCornerShape(12.dp))
                                        .background(DoctorBackdrop),
                                    contentAlignment = Alignment.Center
                                ) {
                                    Icon(Icons.Default.LocalHospital, contentDescription = null, tint = AuthBrandBlue)
                                }
                                Spacer(modifier = Modifier.width(12.dp))
                                Column {
                                    Text(route.doctor.displayName, fontSize = 15.sp, fontWeight = FontWeight.Bold, color = AuthTextDark)
                                    Text(route.department.name, fontSize = 12.sp, color = AuthTextMuted)
                                }
                            }
                            HorizontalDivider(color = AuthBorderStroke, modifier = Modifier.padding(vertical = 12.dp))
                            IconTextRow(
                                icon = Icons.Outlined.CalendarMonth,
                                text = "${extractStartTime(route.slot.startAt)} · ${formatDateVi(route.slot.startAt.take(10))}",
                                tint = AuthBrandBlue,
                                bold = true
                            )
                            Spacer(modifier = Modifier.height(6.dp))
                            IconTextRow(
                                icon = Icons.Outlined.Person,
                                text = "${route.patient.fullName} · ${relationLabel(route.patient.relation)}",
                                tint = AuthTextMuted,
                                bold = false
                            )
                            HorizontalDivider(color = AuthBorderStroke, modifier = Modifier.padding(vertical = 12.dp))
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Text("Viện phí · ${route.service.name}", fontSize = 13.sp, color = AuthTextMuted, modifier = Modifier.weight(1f))
                                Text(formatVnd(feeVnd), fontSize = 14.sp, fontWeight = FontWeight.Bold, color = AuthTextDark)
                            }
                        }
                    }
                }
            }

            // 4. Info banner
            item {
                FigmaInfoBanner(
                    icon = Icons.Outlined.Info,
                    text = "Giữ chỗ 10 phút. Chỉ xác nhận lịch khi hệ thống xác nhận đã thu phí."
                )
            }
        }

        // 5. Sticky bottom dock
        Surface(color = Color.White, shadowElevation = 6.dp) {
            Column {
                HorizontalDivider(color = AuthBorderStroke)
                Column(modifier = Modifier.padding(horizontal = 16.dp, vertical = 12.dp)) {
                    if (expired) {
                        Button(
                            onClick = onBackAndRelease,
                            shape = RoundedCornerShape(12.dp),
                            colors = ButtonDefaults.buttonColors(containerColor = AuthBrandBlue),
                            modifier = Modifier
                                .fillMaxWidth()
                                .height(50.dp)
                        ) {
                            Text("Chọn lại khung giờ", color = Color.White, fontWeight = FontWeight.SemiBold)
                        }
                    } else {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Text("Tổng phí khám", fontSize = 13.sp, color = AuthTextMuted)
                            Text(formatVnd(feeVnd), fontSize = 18.sp, fontWeight = FontWeight.Bold, color = AuthBrandBlue)
                        }
                        Spacer(modifier = Modifier.height(10.dp))
                        Button(
                            onClick = {
                                submitting = true
                                errorMessage = null
                                scope.launch {
                                    when (val res = bookingController.createAppointment(route.patient.id, route.hold.holdId)) {
                                        is BookingOutcome.Success -> onProceedPayment(
                                            BookingRoute.Payment(
                                                patient = route.patient,
                                                department = route.department,
                                                doctor = route.doctor,
                                                service = route.service,
                                                slot = route.slot,
                                                appointmentId = res.data.appointmentId,
                                                initialChargeId = res.data.chargeSync?.chargeId
                                            )
                                        )
                                        is BookingOutcome.Failure -> {
                                            if (res.httpStatus == 401) {
                                                onUnauthorized()
                                            } else {
                                                if (res.errorCode == "HOLD_EXPIRED") remainingSec = 0L
                                                errorMessage = res.message
                                            }
                                        }
                                    }
                                    submitting = false
                                }
                            },
                            enabled = !submitting,
                            shape = RoundedCornerShape(12.dp),
                            colors = ButtonDefaults.buttonColors(containerColor = AuthBrandBlue),
                            modifier = Modifier
                                .fillMaxWidth()
                                .height(50.dp)
                        ) {
                            if (submitting) {
                                CircularProgressIndicator(color = Color.White, modifier = Modifier.size(22.dp), strokeWidth = 2.dp)
                            } else {
                                Text("Tiếp tục thanh toán", color = Color.White, fontWeight = FontWeight.SemiBold)
                                Spacer(modifier = Modifier.width(6.dp))
                                Icon(Icons.AutoMirrored.Filled.ArrowForward, contentDescription = null, tint = Color.White)
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
fun PaymentScreen(
    route: BookingRoute.Payment,
    bookingController: BookingController,
    onDoneToHome: () -> Unit,
    onUnauthorized: () -> Unit,
    onConfirmed: (BookingRoute.Success) -> Unit
) {
    val scope = rememberCoroutineScope()
    var chargeDetail by remember { mutableStateOf<ChargeDetailData?>(null) }
    var appointmentState by remember { mutableStateOf("PENDING_PAYMENT") }
    var preparingCharge by remember { mutableStateOf(true) }
    var selectedMethod by remember { mutableStateOf("STRIPE") } // STRIPE | SIMULATE | COUNTER
    var processingPayment by remember { mutableStateOf(false) }
    var errorMessage by remember { mutableStateOf<String?>(null) }
    var statusMessage by remember { mutableStateOf<String?>(null) }
    var reloadTick by remember { mutableIntStateOf(0) }

    var attemptKey by remember(route.appointmentId) { mutableStateOf<Pair<String, String>?>(null) }
    var stripeIdemKey by remember(route.appointmentId) { mutableStateOf<String?>(null) }
    var activeStripeSession by remember { mutableStateOf<StripeCheckoutSessionData?>(null) }
    var pendingStripeSessionId by remember(route.appointmentId) { mutableStateOf<String?>(null) }

    BackHandler(enabled = !processingPayment, onBack = onDoneToHome)

    suspend fun syncOnce(): Boolean {
        val apptRes = bookingController.getAppointmentDetail(route.appointmentId)
        var hintChargeId = route.initialChargeId
        if (apptRes is BookingOutcome.Success) {
            appointmentState = apptRes.data.state
            hintChargeId = apptRes.data.chargeSync?.chargeId ?: hintChargeId
        } else if (apptRes is BookingOutcome.Failure && apptRes.httpStatus == 401) {
            onUnauthorized()
            return true
        }

        val chargeRes = bookingController.findChargeForAppointment(
            patientId = route.patient.id,
            appointmentId = route.appointmentId,
            hintChargeId = hintChargeId
        )
        if (chargeRes is BookingOutcome.Failure && chargeRes.httpStatus == 401) {
            onUnauthorized()
            return true
        }
        val foundCharge = (chargeRes as? BookingOutcome.Success)?.data
        if (foundCharge != null) {
            val detailRes = bookingController.getChargeDetail(foundCharge.id)
            if (detailRes is BookingOutcome.Success) {
                chargeDetail = detailRes.data
                val paymentState = detailRes.data.latestPayment?.state
                if ((detailRes.data.charge.state == "PAID" || paymentState == "SUCCEEDED") &&
                    appointmentState == "CONFIRMED"
                ) {
                    onConfirmed(
                        BookingRoute.Success(
                            patient = route.patient,
                            doctor = route.doctor,
                            service = route.service,
                            slot = route.slot,
                            appointmentId = route.appointmentId,
                            receiptId = detailRes.data.receiptId ?: detailRes.data.latestPayment?.receiptId
                        )
                    )
                    return true
                }
            }
        }
        return false
    }

    LaunchedEffect(route.appointmentId, reloadTick) {
        preparingCharge = true
        for (i in 1..10) {
            if (syncOnce()) return@LaunchedEffect
            if (chargeDetail != null) break
            delay(1000L)
        }
        preparingCharge = false
        if (chargeDetail == null) {
            statusMessage = "Khoản thu đang được đồng bộ từ hệ thống. Bạn có thể bấm kiểm tra lại."
        } else {
            statusMessage = null
        }
    }

    val charge = chargeDetail?.charge
    val latestPaymentState = chargeDetail?.latestPayment?.state
    val displayAmount = charge?.amountVnd ?: route.service.price?.amountVnd

    suspend fun pollAfterPaymentAccepted() {
        statusMessage = "Đã tiếp nhận thanh toán. Đang đối soát kết quả..."
        var finished = false
        for (attempt in 1..12) {
            delay(1500L)
            if (syncOnce()) {
                finished = true
                break
            }
            val pState = chargeDetail?.latestPayment?.state
            if (pState == "FAILED") {
                errorMessage = "Thanh toán thất bại. Vui lòng thử lại."
                statusMessage = null
                attemptKey = null
                finished = true
                break
            }
            if (pState == "IN_DOUBT") {
                statusMessage = "Giao dịch đang chờ đối soát (IN_DOUBT). Không gửi lại giao dịch trùng; hãy bấm Kiểm tra lại."
            }
        }
        val finalPaymentState = chargeDetail?.latestPayment?.state
        if (!finished && finalPaymentState != "FAILED" && finalPaymentState != "IN_DOUBT") {
            statusMessage = "Đang chờ xác nhận lịch từ hệ thống. Bấm Kiểm tra lại trạng thái."
        }
    }

    fun confirmStripeSession(sessionId: String) {
        processingPayment = true
        errorMessage = null
        statusMessage = "Đang xác minh giao dịch với Stripe..."
        scope.launch {
            when (val res = bookingController.confirmStripePayment(sessionId)) {
                is BookingOutcome.Success -> {
                    pendingStripeSessionId = null
                    stripeIdemKey = null
                    if (res.data.state.equals("FAILED", ignoreCase = true)) {
                        errorMessage = "Giao dịch không thể chốt khoản thu. Vui lòng thử lại."
                        statusMessage = null
                    } else {
                        pollAfterPaymentAccepted()
                    }
                }
                is BookingOutcome.Failure -> {
                    if (res.httpStatus == 401 && res.errorCode != "AUTHZ_LEASE_EXPIRED") {
                        onUnauthorized()
                    } else {
                        errorMessage = res.message
                        statusMessage = null
                        if (res.errorCode == "CHARGE_NOT_PAYABLE") {
                            pendingStripeSessionId = null
                            stripeIdemKey = null
                            syncOnce()
                        }
                    }
                }
            }
            processingPayment = false
        }
    }

    activeStripeSession?.let { session ->
        StripeCheckoutDialog(
            checkoutUrl = session.checkoutUrl,
            fallbackSessionId = session.sessionId,
            onCompleted = { resolvedSessionId ->
                activeStripeSession = null
                confirmStripeSession(resolvedSessionId)
            },
            onCancelled = {
                activeStripeSession = null
                stripeIdemKey = null
                pendingStripeSessionId = null
                statusMessage = "Bạn đã hủy giao dịch trên Stripe. Khoản thu vẫn chưa được thanh toán."
            },
            onDismissed = {
                activeStripeSession = null
            }
        )
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(ScreenBg)
            .statusBarsPadding()
            .navigationBarsPadding()
    ) {
        BookingTopBar(title = "Thanh toán viện phí", onBack = { if (!processingPayment) onDoneToHome() })

        LazyColumn(
            modifier = Modifier.weight(1f),
            contentPadding = PaddingValues(horizontal = 16.dp, vertical = 8.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp)
        ) {
            // 1. Amount Hero Banner
            item {
                Surface(
                    color = ProfileIconBg,
                    shape = RoundedCornerShape(18.dp),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Column(
                        modifier = Modifier.padding(18.dp),
                        horizontalAlignment = Alignment.CenterHorizontally
                    ) {
                        Text("Tổng viện phí cần thanh toán", fontSize = 13.sp, color = AuthTextMuted)
                        Spacer(modifier = Modifier.height(6.dp))
                        Text(
                            text = formatVnd(displayAmount),
                            fontSize = 26.sp,
                            fontWeight = FontWeight.Bold,
                            color = AuthBrandBlue
                        )
                        Spacer(modifier = Modifier.height(4.dp))
                        Text(
                            text = "Mã lịch ${route.appointmentId.take(8).uppercase()} · Giữ chỗ 10 phút",
                            fontSize = 12.sp,
                            color = AuthTextMuted
                        )
                    }
                }
            }

            errorMessage?.let { item { AuthBanner(it, isError = true) } }
            statusMessage?.let { item { AuthBanner(it, isError = false) } }

            // 2. Booking Summary Card
            item {
                Card(
                    shape = RoundedCornerShape(16.dp),
                    colors = CardDefaults.cardColors(containerColor = Color.White),
                    border = BorderStroke(1.dp, AuthBorderStroke),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Column(modifier = Modifier.padding(16.dp)) {
                        InfoRow("Người khám", route.patient.fullName)
                        InfoRow(
                            "Lịch khám",
                            "${extractStartTime(route.slot.startAt)} · ${formatDateVi(route.slot.startAt.take(10))}"
                        )
                        HorizontalDivider(color = AuthBorderStroke, modifier = Modifier.padding(vertical = 8.dp))
                        InfoRow("Phí khám ${route.department.name}", formatVnd(displayAmount))
                    }
                }
            }

            if (preparingCharge && charge == null) {
                item {
                    Box(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(vertical = 20.dp),
                        contentAlignment = Alignment.Center
                    ) {
                        CircularProgressIndicator(color = AuthBrandBlue)
                    }
                }
            } else if (charge == null) {
                item {
                    OutlinedButton(onClick = { reloadTick += 1 }, modifier = Modifier.fillMaxWidth()) {
                        Text("Kiểm tra lại khoản thu")
                    }
                }
            } else {
                // 3. Payment Method Selector (Stripe + Mô phỏng + Tại quầy)
                item {
                    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        Text("Hình thức thanh toán", fontSize = 15.sp, fontWeight = FontWeight.Bold, color = AuthTextDark)

                        PaymentMethodCard(
                            icon = Icons.Outlined.CreditCard,
                            title = "Thanh toán qua Stripe",
                            subtitle = "Thẻ Visa / Mastercard qua cổng Stripe",
                            selected = selectedMethod == "STRIPE",
                            enabled = !processingPayment,
                            onClick = { selectedMethod = "STRIPE" }
                        )
                        PaymentMethodCard(
                            icon = Icons.Outlined.AccountBalanceWallet,
                            title = "Thanh toán mô phỏng",
                            subtitle = "Mô phỏng thu phí, không dùng tiền thật",
                            selected = selectedMethod == "SIMULATE",
                            enabled = !processingPayment,
                            onClick = { selectedMethod = "SIMULATE" }
                        )
                        PaymentMethodCard(
                            icon = Icons.Outlined.Payments,
                            title = "Thanh toán tại quầy",
                            subtitle = "Lịch chờ thanh toán đến khi thu thành công",
                            selected = selectedMethod == "COUNTER",
                            enabled = !processingPayment,
                            onClick = { selectedMethod = "COUNTER" }
                        )
                    }
                }

                // 4. Centered Pending / Transaction Status Card
                item {
                    val (statusHeading, statusBody) = when {
                        latestPaymentState == "FAILED" ->
                            "Thanh toán thất bại" to "Giao dịch chưa thành công. Bạn có thể thử thanh toán lại."
                        latestPaymentState == "IN_DOUBT" ->
                            "Chưa rõ kết quả (IN_DOUBT)" to "Đang chờ đối soát. Hãy kiểm tra lại trạng thái trước khi thử lại."
                        charge.state == "PAID" ->
                            "Đã thu phí" to "Đang chờ xác nhận hoàn tất lịch khám từ hệ thống."
                        selectedMethod == "COUNTER" ->
                            "Chờ thanh toán tại quầy" to "Vui lòng xuất trình mã lịch tại quầy thu ngân để hoàn tất."
                        else ->
                            "Chờ thanh toán" to "Chưa thu phí. Lịch chỉ được xác nhận sau khi hệ thống ghi nhận thanh toán thành công."
                    }
                    Card(
                        shape = RoundedCornerShape(16.dp),
                        colors = CardDefaults.cardColors(containerColor = Color.White),
                        border = BorderStroke(1.dp, AuthBorderStroke),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Column(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(16.dp),
                            horizontalAlignment = Alignment.CenterHorizontally
                        ) {
                            Text(statusHeading, fontSize = 15.sp, fontWeight = FontWeight.Bold, color = AuthTextDark)
                            Spacer(modifier = Modifier.height(6.dp))
                            Text(
                                text = statusBody,
                                fontSize = 12.sp,
                                color = AuthTextMuted,
                                textAlign = TextAlign.Center,
                                lineHeight = 18.sp
                            )
                            Spacer(modifier = Modifier.height(8.dp))
                            Text(
                                text = "Khoản thu: ${charge.id.take(8).uppercase()} · ${formatVnd(charge.amountVnd)}",
                                fontSize = 12.sp,
                                fontWeight = FontWeight.SemiBold,
                                color = AuthBrandBlue
                            )
                        }
                    }
                }

                // 5. Hold Policy Banner
                item {
                    FigmaInfoBanner(
                        icon = Icons.Outlined.VerifiedUser,
                        text = "Giữ chỗ 10 phút. Hết hạn, chọn lại khung giờ; không tự tạo lịch đã xác nhận."
                    )
                }
            }
        }

        if (charge != null) {
            Surface(color = Color.White, shadowElevation = 6.dp) {
                Column {
                    HorizontalDivider(color = AuthBorderStroke)
                    Column(
                        modifier = Modifier.padding(16.dp),
                        verticalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        if (selectedMethod == "STRIPE") {
                            Button(
                                onClick = {
                                    processingPayment = true
                                    errorMessage = null
                                    statusMessage = "Đang khởi tạo phiên thanh toán Stripe..."
                                    val idemKey = stripeIdemKey ?: UUID.randomUUID().toString().also {
                                        stripeIdemKey = it
                                    }
                                    scope.launch {
                                        when (val res = bookingController.createStripeCheckoutSession(charge.id, idemKey)) {
                                            is BookingOutcome.Success -> {
                                                pendingStripeSessionId = res.data.sessionId
                                                activeStripeSession = res.data
                                                statusMessage = "Vui lòng hoàn tất thanh toán trên cửa sổ Stripe."
                                            }
                                            is BookingOutcome.Failure -> {
                                                if (res.httpStatus == 401 && res.errorCode != "AUTHZ_LEASE_EXPIRED") {
                                                    onUnauthorized()
                                                } else {
                                                    errorMessage = res.message
                                                    statusMessage = null
                                                    if (res.errorCode == "CHARGE_NOT_PAYABLE") {
                                                        stripeIdemKey = null
                                                    }
                                                }
                                            }
                                        }
                                        processingPayment = false
                                    }
                                },
                                enabled = !processingPayment && isChargePayable(charge.state, charge.settlementState, latestPaymentState),
                                shape = RoundedCornerShape(12.dp),
                                colors = ButtonDefaults.buttonColors(containerColor = AuthBrandBlue),
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .height(50.dp)
                            ) {
                                if (processingPayment) {
                                    CircularProgressIndicator(color = Color.White, modifier = Modifier.size(22.dp), strokeWidth = 2.dp)
                                } else {
                                    Text(
                                        text = if (charge.state == "PAID") "Đã thu — Chờ xác nhận lịch"
                                        else "Thanh toán Stripe ${formatVnd(charge.amountVnd)}",
                                        color = Color.White,
                                        fontWeight = FontWeight.SemiBold
                                    )
                                }
                            }

                            val pendingSession = pendingStripeSessionId
                            if (!processingPayment && pendingSession != null && charge.state != "PAID") {
                                OutlinedButton(
                                    onClick = { confirmStripeSession(pendingSession) },
                                    modifier = Modifier.fillMaxWidth()
                                ) {
                                    Text("Kiểm tra xác nhận Stripe")
                                }
                            } else if (!processingPayment && (charge.state == "PAID" || latestPaymentState == "PENDING" || latestPaymentState == "IN_DOUBT")) {
                                OutlinedButton(
                                    onClick = {
                                        scope.launch {
                                            processingPayment = true
                                            syncOnce()
                                            processingPayment = false
                                        }
                                    },
                                    modifier = Modifier.fillMaxWidth()
                                ) {
                                    Text("Kiểm tra lại trạng thái")
                                }
                            }
                        } else if (selectedMethod == "SIMULATE") {
                            Button(
                                onClick = {
                                    processingPayment = true
                                    errorMessage = null
                                    statusMessage = "Đang gửi yêu cầu thanh toán..."
                                    val (idemKey, txId) = attemptKey ?: (
                                        UUID.randomUUID().toString() to "SIM-APP-${System.currentTimeMillis()}"
                                        ).also { attemptKey = it }

                                    scope.launch {
                                        when (val res = bookingController.simulatePayment(charge.id, idemKey, txId)) {
                                            is BookingOutcome.Success -> {
                                                pollAfterPaymentAccepted()
                                            }
                                            is BookingOutcome.Failure -> {
                                                if (res.httpStatus == 401 && res.errorCode != "AUTHZ_LEASE_EXPIRED") {
                                                    onUnauthorized()
                                                } else {
                                                    errorMessage = res.message
                                                    statusMessage = null
                                                    if (res.errorCode == "CHARGE_NOT_PAYABLE") {
                                                        attemptKey = null
                                                    }
                                                }
                                            }
                                        }
                                        processingPayment = false
                                    }
                                },
                                enabled = !processingPayment && isChargePayable(charge.state, charge.settlementState, latestPaymentState),
                                shape = RoundedCornerShape(12.dp),
                                colors = ButtonDefaults.buttonColors(containerColor = AuthBrandBlue),
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .height(50.dp)
                            ) {
                                if (processingPayment) {
                                    CircularProgressIndicator(color = Color.White, modifier = Modifier.size(22.dp), strokeWidth = 2.dp)
                                } else {
                                    Text(
                                        text = if (charge.state == "PAID") "Đã thu — Chờ xác nhận lịch"
                                        else "Thanh toán ${formatVnd(charge.amountVnd)}",
                                        color = Color.White,
                                        fontWeight = FontWeight.SemiBold
                                    )
                                }
                            }

                            if (!processingPayment && (charge.state == "PAID" || latestPaymentState == "PENDING" || latestPaymentState == "IN_DOUBT")) {
                                OutlinedButton(
                                    onClick = {
                                        scope.launch {
                                            processingPayment = true
                                            syncOnce()
                                            processingPayment = false
                                        }
                                    },
                                    modifier = Modifier.fillMaxWidth()
                                ) {
                                    Text("Kiểm tra lại trạng thái")
                                }
                            }
                        } else {
                            Button(
                                onClick = onDoneToHome,
                                shape = RoundedCornerShape(12.dp),
                                colors = ButtonDefaults.buttonColors(containerColor = AuthBrandBlue),
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .height(50.dp)
                            ) {
                                Text("Về trang chủ", color = Color.White, fontWeight = FontWeight.SemiBold)
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
fun BookingSuccessScreen(
    route: BookingRoute.Success,
    onViewReceipt: (String) -> Unit,
    onDoneToHome: () -> Unit
) {
    BackHandler(onBack = onDoneToHome)

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(ScreenBg)
            .statusBarsPadding()
            .navigationBarsPadding()
    ) {
        Text(
            text = "Kết quả đặt khám",
            fontSize = 19.sp,
            fontWeight = FontWeight.Bold,
            color = AuthTextDark,
            modifier = Modifier.padding(horizontal = 20.dp, vertical = 14.dp)
        )

        LazyColumn(
            modifier = Modifier.weight(1f),
            contentPadding = PaddingValues(horizontal = 16.dp, vertical = 6.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp),
            horizontalAlignment = Alignment.CenterHorizontally
        ) {
            item {
                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                    Box(
                        modifier = Modifier
                            .size(64.dp)
                            .clip(CircleShape)
                            .background(SoftGreenBg),
                        contentAlignment = Alignment.Center
                    ) {
                        Icon(Icons.Default.CheckCircle, contentDescription = null, tint = GreenSuccess, modifier = Modifier.size(36.dp))
                    }
                    Spacer(modifier = Modifier.height(10.dp))
                    Text("Lịch đã xác nhận", fontSize = 21.sp, fontWeight = FontWeight.Bold, color = AuthTextDark)
                    Spacer(modifier = Modifier.height(4.dp))
                    Text(
                        text = "Đã thu ${formatVnd(route.service.price?.amountVnd)} · Hệ thống đã xác nhận",
                        fontSize = 13.sp,
                        color = GreenSuccess,
                        fontWeight = FontWeight.SemiBold
                    )
                }
            }

            // Check-in QR Card
            item {
                Card(
                    shape = RoundedCornerShape(18.dp),
                    colors = CardDefaults.cardColors(containerColor = Color.White),
                    border = BorderStroke(1.dp, AuthBorderStroke),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Column(
                        modifier = Modifier.padding(18.dp),
                        horizontalAlignment = Alignment.CenterHorizontally
                    ) {
                        Text(
                            text = "MÃ CHECK-IN TẠI BỆNH VIỆN",
                            fontSize = 11.sp,
                            color = AuthTextMuted,
                            fontWeight = FontWeight.Bold
                        )
                        Spacer(modifier = Modifier.height(12.dp))
                        Surface(
                            shape = RoundedCornerShape(14.dp),
                            color = Color.White,
                            border = BorderStroke(1.dp, AuthBorderStroke)
                        ) {
                            Icon(
                                imageVector = Icons.Default.QrCode2,
                                contentDescription = null,
                                tint = AuthTextDark,
                                modifier = Modifier
                                    .padding(12.dp)
                                    .size(72.dp)
                            )
                        }
                        Spacer(modifier = Modifier.height(10.dp))
                        Text(
                            text = "Mã lịch: ${route.appointmentId}",
                            fontSize = 12.sp,
                            fontFamily = FontFamily.Monospace,
                            fontWeight = FontWeight.Bold,
                            color = AuthBrandBlue,
                            textAlign = TextAlign.Center
                        )
                        HorizontalDivider(color = AuthBorderStroke, modifier = Modifier.padding(vertical = 12.dp))
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Column {
                                Text("Số thứ tự khám", fontSize = 13.sp, fontWeight = FontWeight.Bold, color = AuthTextDark)
                                Text("Nhận số sau khi lễ tân check-in", fontSize = 11.sp, color = AuthTextMuted)
                            }
                            Text("Chưa cấp", fontSize = 14.sp, fontWeight = FontWeight.Bold, color = AuthBrandBlue)
                        }
                    }
                }
            }

            // Appointment Summary Card
            item {
                Card(
                    shape = RoundedCornerShape(18.dp),
                    colors = CardDefaults.cardColors(containerColor = Color.White),
                    border = BorderStroke(1.dp, AuthBorderStroke),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Column(modifier = Modifier.padding(16.dp)) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Box(
                                modifier = Modifier
                                    .size(46.dp)
                                    .clip(RoundedCornerShape(12.dp))
                                    .background(DoctorBackdrop),
                                contentAlignment = Alignment.Center
                            ) {
                                Icon(Icons.Default.LocalHospital, contentDescription = null, tint = AuthBrandBlue)
                            }
                            Spacer(modifier = Modifier.width(12.dp))
                            Column {
                                Text(route.doctor.displayName, fontSize = 15.sp, fontWeight = FontWeight.Bold, color = AuthTextDark)
                                Text(route.service.name, fontSize = 12.sp, color = AuthTextMuted)
                            }
                        }
                        Spacer(modifier = Modifier.height(10.dp))
                        IconTextRow(
                            icon = Icons.Outlined.CalendarMonth,
                            text = "${extractStartTime(route.slot.startAt)} · ${formatDateVi(route.slot.startAt.take(10))}",
                            tint = AuthBrandBlue,
                            bold = true
                        )
                        Spacer(modifier = Modifier.height(6.dp))
                        IconTextRow(
                            icon = Icons.Outlined.Person,
                            text = "${route.patient.fullName} · ${relationLabel(route.patient.relation)}",
                            tint = AuthTextMuted,
                            bold = false
                        )
                    }
                }
            }

            // Note Banner
            item {
                FigmaInfoBanner(
                    icon = Icons.Default.Schedule,
                    text = "Đã xác nhận trong hạn giữ chỗ 10 phút. Mã check-in chỉ dùng tại quầy; chưa phải số khám."
                )
            }
        }

        // Bottom dock (2 stacked buttons)
        Surface(color = Color.White, shadowElevation = 6.dp) {
            Column {
                HorizontalDivider(color = AuthBorderStroke)
                Column(
                    modifier = Modifier.padding(16.dp),
                    verticalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    Button(
                        onClick = onDoneToHome,
                        shape = RoundedCornerShape(12.dp),
                        colors = ButtonDefaults.buttonColors(containerColor = AuthBrandBlue),
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(50.dp)
                    ) {
                        Text("Về trang chủ", color = Color.White, fontWeight = FontWeight.SemiBold)
                    }
                    route.receiptId?.let { recId ->
                        Surface(
                            color = ProfileIconBg,
                            shape = RoundedCornerShape(12.dp),
                            modifier = Modifier
                                .fillMaxWidth()
                                .height(48.dp)
                                .clickable { onViewReceipt(recId) }
                        ) {
                            Row(
                                modifier = Modifier.fillMaxSize(),
                                horizontalArrangement = Arrangement.Center,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Icon(Icons.AutoMirrored.Filled.ReceiptLong, contentDescription = null, tint = AuthBrandBlue, modifier = Modifier.size(18.dp))
                                Spacer(modifier = Modifier.width(6.dp))
                                Text("Xem biên nhận", color = AuthBrandBlue, fontWeight = FontWeight.SemiBold)
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
fun ReceiptScreen(
    receiptId: String,
    patientName: String,
    bookingController: BookingController,
    onBack: () -> Unit,
    onUnauthorized: () -> Unit
) {
    var loading by remember { mutableStateOf(true) }
    var errorMessage by remember { mutableStateOf<String?>(null) }
    var receipt by remember { mutableStateOf<ReceiptDto?>(null) }
    var reloadTick by remember { mutableIntStateOf(0) }

    BackHandler(onBack = onBack)

    LaunchedEffect(receiptId, reloadTick) {
        loading = true
        errorMessage = null
        when (val res = bookingController.getReceipt(receiptId)) {
            is BookingOutcome.Success -> receipt = res.data
            is BookingOutcome.Failure -> {
                if (res.httpStatus == 401) onUnauthorized() else errorMessage = res.message
            }
        }
        loading = false
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(ScreenBg)
            .statusBarsPadding()
            .navigationBarsPadding()
    ) {
        BookingTopBar(title = "Biên nhận viện phí", onBack = onBack)

        Column(
            modifier = Modifier
                .weight(1f)
                .padding(horizontal = 16.dp, vertical = 8.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp)
        ) {
            when {
                loading -> Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                    CircularProgressIndicator(color = AuthBrandBlue)
                }
                errorMessage != null -> {
                    AuthBanner(errorMessage!!, isError = true)
                    OutlinedButton(onClick = { reloadTick += 1 }, modifier = Modifier.fillMaxWidth()) {
                        Text("Thử lại")
                    }
                }
                receipt != null -> {
                    val r = receipt!!
                    // 1. Collected Amount Banner
                    Surface(
                        color = ProfileIconBg,
                        shape = RoundedCornerShape(18.dp),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Column(
                            modifier = Modifier.padding(18.dp),
                            horizontalAlignment = Alignment.CenterHorizontally
                        ) {
                            Text("Tổng viện phí đã thu", fontSize = 13.sp, color = AuthTextMuted)
                            Spacer(modifier = Modifier.height(6.dp))
                            Text(formatVnd(r.amountVnd), fontSize = 26.sp, fontWeight = FontWeight.Bold, color = AuthBrandBlue)
                            Spacer(modifier = Modifier.height(4.dp))
                            Text("Biên nhận: ${r.receiptNo}", fontSize = 12.sp, color = AuthTextMuted)
                        }
                    }

                    // 2. Receipt Detail Card
                    Card(
                        shape = RoundedCornerShape(16.dp),
                        colors = CardDefaults.cardColors(containerColor = Color.White),
                        border = BorderStroke(1.dp, AuthBorderStroke),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Column(modifier = Modifier.padding(16.dp)) {
                            InfoRow("Người khám", patientName)
                            InfoRow("Số tiền đã thu", formatVnd(r.amountVnd))
                            HorizontalDivider(color = AuthBorderStroke, modifier = Modifier.padding(vertical = 8.dp))
                            InfoRow("Mã giao dịch", r.paymentId.take(12))
                            InfoRow("Mã khoản thu", r.chargeId.take(12))
                            InfoRow("Thời gian phát hành", formatInstantDateTime(r.issuedAt))
                        }
                    }

                    // 3. Collection Status Card
                    Card(
                        shape = RoundedCornerShape(16.dp),
                        colors = CardDefaults.cardColors(containerColor = Color.White),
                        border = BorderStroke(1.dp, AuthBorderStroke),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Column(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(16.dp),
                            horizontalAlignment = Alignment.CenterHorizontally
                        ) {
                            Text("Thu thành công", fontSize = 15.sp, fontWeight = FontWeight.Bold, color = AuthTextDark)
                            Spacer(modifier = Modifier.height(6.dp))
                            Text(
                                text = "Hệ thống đã xác nhận thu ${formatVnd(r.amountVnd)}. Biên nhận này chỉ xuất hiện sau khi thu thành công.",
                                fontSize = 12.sp,
                                color = AuthTextMuted,
                                textAlign = TextAlign.Center,
                                lineHeight = 18.sp
                            )
                            Spacer(modifier = Modifier.height(6.dp))
                            Text(
                                text = "Ngày ghi nhận: ${formatInstantDateTime(r.issuedAt)}",
                                fontSize = 12.sp,
                                fontWeight = FontWeight.SemiBold,
                                color = AuthBrandBlue
                            )
                        }
                    }

                    // 4. VAT Disclaimer Banner
                    FigmaInfoBanner(
                        icon = Icons.Outlined.VerifiedUser,
                        text = "Biên nhận viện phí trong hệ thống mô phỏng HQH Care, không phải hóa đơn VAT."
                    )
                }
            }
        }

        // Bottom button directly on ScreenBg like Figma
        Column(modifier = Modifier.padding(16.dp)) {
            Button(
                onClick = onBack,
                shape = RoundedCornerShape(12.dp),
                colors = ButtonDefaults.buttonColors(containerColor = AuthBrandBlue),
                modifier = Modifier
                    .fillMaxWidth()
                    .height(50.dp)
            ) {
                Text("Quay lại", color = Color.White, fontWeight = FontWeight.SemiBold)
            }
        }
    }
}

@Composable
private fun PaymentMethodCard(
    icon: ImageVector,
    title: String,
    subtitle: String,
    selected: Boolean,
    enabled: Boolean,
    onClick: () -> Unit
) {
    Card(
        shape = RoundedCornerShape(16.dp),
        colors = CardDefaults.cardColors(containerColor = Color.White),
        border = BorderStroke(if (selected) 1.5.dp else 1.dp, if (selected) AuthBrandBlue else AuthBorderStroke),
        modifier = Modifier
            .fillMaxWidth()
            .clickable(enabled = enabled, onClick = onClick)
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(14.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            Box(
                modifier = Modifier
                    .size(40.dp)
                    .clip(RoundedCornerShape(12.dp))
                    .background(ProfileIconBg),
                contentAlignment = Alignment.Center
            ) {
                Icon(icon, contentDescription = null, tint = AuthBrandBlue, modifier = Modifier.size(20.dp))
            }
            Spacer(modifier = Modifier.width(12.dp))
            Column(modifier = Modifier.weight(1f)) {
                Text(title, fontSize = 14.sp, fontWeight = FontWeight.Bold, color = AuthTextDark)
                Text(subtitle, fontSize = 12.sp, color = AuthTextMuted)
            }
            if (selected) {
                Icon(Icons.Default.CheckCircle, contentDescription = null, tint = AuthBrandBlue, modifier = Modifier.size(22.dp))
            } else {
                Box(
                    modifier = Modifier
                        .size(20.dp)
                        .border(1.5.dp, Color(0xFFCBD5E1), CircleShape)
                )
            }
        }
    }
}

@Composable
private fun FigmaInfoBanner(icon: ImageVector, text: String) {
    Surface(
        color = ProfileIconBg,
        shape = RoundedCornerShape(14.dp),
        modifier = Modifier.fillMaxWidth()
    ) {
        Row(
            modifier = Modifier.padding(14.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            Icon(icon, contentDescription = null, tint = AuthBrandBlue, modifier = Modifier.size(18.dp))
            Spacer(modifier = Modifier.width(10.dp))
            Text(text, fontSize = 12.sp, color = AuthTextDark, lineHeight = 18.sp)
        }
    }
}

@Composable
private fun IconTextRow(icon: ImageVector, text: String, tint: Color, bold: Boolean) {
    Row(verticalAlignment = Alignment.CenterVertically) {
        Icon(icon, contentDescription = null, tint = tint, modifier = Modifier.size(16.dp))
        Spacer(modifier = Modifier.width(8.dp))
        Text(
            text = text,
            fontSize = 13.sp,
            fontWeight = if (bold) FontWeight.SemiBold else FontWeight.Normal,
            color = if (bold) tint else AuthTextDark
        )
    }
}

@Composable
private fun BookingTopBar(title: String, onBack: () -> Unit) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 8.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        IconButton(onClick = onBack) {
            Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Quay lại", tint = AuthTextDark)
        }
        Text(title, fontSize = 19.sp, fontWeight = FontWeight.Bold, color = AuthTextDark)
    }
}

@Composable
private fun InfoRow(label: String, value: String) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(vertical = 4.dp),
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

@SuppressLint("SetJavaScriptEnabled")
@Composable
internal fun StripeCheckoutDialog(
    checkoutUrl: String,
    fallbackSessionId: String,
    onCompleted: (sessionId: String) -> Unit,
    onCancelled: () -> Unit,
    onDismissed: () -> Unit
) {
    var pageLoading by remember { mutableStateOf(true) }
    var handled by remember { mutableStateOf(false) }

    fun handleReturnUriIfMatched(uri: Uri?): Boolean {
        if (uri == null || handled) return false
        val path = uri.path.orEmpty()
        val statusParam = uri.getQueryParameter("status")?.lowercase()
        val sessionParam = uri.getQueryParameter("session_id")?.takeIf { it.isNotBlank() }
        val isReturnUrl = isStripeReturnUri(path, statusParam, sessionParam)
        if (!isReturnUrl) return false

        handled = true
        if (statusParam == "cancel") {
            onCancelled()
        } else {
            onCompleted(sessionParam ?: fallbackSessionId)
        }
        return true
    }

    Dialog(
        onDismissRequest = onDismissed,
        properties = DialogProperties(usePlatformDefaultWidth = false)
    ) {
        Surface(
            color = Color.White,
            modifier = Modifier
                .fillMaxSize()
                .statusBarsPadding()
                .navigationBarsPadding()
        ) {
            Column(modifier = Modifier.fillMaxSize()) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 8.dp, vertical = 6.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    Text(
                        text = "Thanh toán Stripe",
                        fontSize = 17.sp,
                        fontWeight = FontWeight.Bold,
                        color = AuthTextDark,
                        modifier = Modifier.padding(start = 10.dp)
                    )
                    IconButton(onClick = onDismissed) {
                        Icon(
                            imageVector = Icons.Default.Close,
                            contentDescription = "Đóng",
                            tint = AuthTextDark
                        )
                    }
                }
                if (pageLoading) {
                    LinearProgressIndicator(
                        color = AuthBrandBlue,
                        modifier = Modifier.fillMaxWidth()
                    )
                } else {
                    HorizontalDivider(color = AuthBorderStroke)
                }

                AndroidView(
                    factory = { context ->
                        WebView(context).apply {
                            settings.javaScriptEnabled = true
                            settings.domStorageEnabled = true
                            CookieManager.getInstance().setAcceptCookie(true)
                            CookieManager.getInstance().setAcceptThirdPartyCookies(this, true)
                            webViewClient = object : WebViewClient() {
                                override fun shouldOverrideUrlLoading(
                                    view: WebView?,
                                    request: WebResourceRequest?
                                ): Boolean = handleReturnUriIfMatched(request?.url)

                                override fun onPageStarted(
                                    view: WebView?,
                                    url: String?,
                                    favicon: Bitmap?
                                ) {
                                    pageLoading = true
                                    url?.let { handleReturnUriIfMatched(Uri.parse(it)) }
                                }

                                override fun onPageFinished(view: WebView?, url: String?) {
                                    pageLoading = false
                                }
                            }
                            loadUrl(checkoutUrl)
                        }
                    },
                    onRelease = { webView ->
                        webView.stopLoading()
                        webView.destroy()
                    },
                    modifier = Modifier
                        .fillMaxWidth()
                        .weight(1f)
                )
            }
        }
    }
}
