package com.umccare.feature.appointments

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.LocalHospital
import androidx.compose.material.icons.outlined.CalendarMonth
import androidx.compose.material.icons.outlined.Notifications
import androidx.compose.material.icons.outlined.Person
import androidx.compose.material3.*
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.umccare.core.network.AvailableSlotDto
import com.umccare.core.network.PatientDto
import com.umccare.feature.account.AuthBanner
import com.umccare.feature.account.AuthBorderStroke
import com.umccare.feature.account.AuthBrandBlue
import com.umccare.feature.account.AuthTextDark
import com.umccare.feature.account.AuthTextMuted
import com.umccare.feature.account.authTextFieldColors
import com.umccare.feature.booking.BookingController
import com.umccare.feature.booking.BookingOutcome
import com.umccare.feature.booking.BookingRoute
import com.umccare.feature.booking.extractStartTime
import com.umccare.feature.booking.formatDateVi
import com.umccare.feature.booking.formatInstantDateTime
import com.umccare.feature.booking.formatVnd
import kotlinx.coroutines.launch
import java.time.LocalDate
import java.time.format.DateTimeFormatter

private val ScreenBg = Color(0xFFF6F8FC)
private val SoftBlueBg = Color(0xFFEAF2FF)
private val SoftGreenBg = Color(0xFFE8F7EE)
private val GreenSuccess = Color(0xFF15803D)
private val DoctorBackdrop = Color(0xFFD8E7FF)
private val DialogTextDark = Color(0xFF153A57)
private val UnreadDotGreen = Color(0xFF16A34A)

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun AppointmentsScreen(
    selectedPatient: PatientDto?,
    unreadCount: Int,
    appointmentsController: AppointmentsController,
    bookingController: BookingController,
    onRefreshProfiles: () -> Unit = {},
    onOpenNotifications: () -> Unit,
    onOpenPayment: (BookingRoute.Payment) -> Unit,
    onOpenReceipt: (receiptId: String, patientName: String) -> Unit,
    onOpenPrescription: (appointmentId: String) -> Unit,
    onCreateProfile: () -> Unit,
    onUnauthorized: () -> Unit
) {
    val scope = rememberCoroutineScope()
    var activeTab by remember { mutableStateOf(AppointmentTab.UPCOMING) }
    var loading by remember { mutableStateOf(false) }
    var errorMessage by remember { mutableStateOf<String?>(null) }
    var actionNotice by remember { mutableStateOf<String?>(null) }
    var items by remember { mutableStateOf<List<EnrichedAppointment>>(emptyList()) }
    var reloadTick by remember { mutableIntStateOf(0) }

    var cancelTarget by remember { mutableStateOf<EnrichedAppointment?>(null) }
    var rescheduleTarget by remember { mutableStateOf<EnrichedAppointment?>(null) }

    LaunchedEffect(selectedPatient?.id, reloadTick) {
        items = emptyList()
        errorMessage = null
        val patientId = selectedPatient?.id ?: return@LaunchedEffect
        loading = true
        when (val res = appointmentsController.loadAppointments(patientId)) {
            is ApptOutcome.Success -> items = res.data
            is ApptOutcome.Failure -> {
                if (res.httpStatus == 401) {
                    onUnauthorized()
                    return@LaunchedEffect
                }
                errorMessage = res.message
            }
        }
        loading = false
    }

    val upcoming = remember(items) {
        items.filter { AppointmentsController.classifyTab(it.appointment.state) == AppointmentTab.UPCOMING }
    }
    val completed = remember(items) {
        items.filter { AppointmentsController.classifyTab(it.appointment.state) == AppointmentTab.COMPLETED }
    }
    val cancelled = remember(items) {
        items.filter { AppointmentsController.classifyTab(it.appointment.state) == AppointmentTab.CANCELLED }
    }
    val visibleItems = when (activeTab) {
        AppointmentTab.UPCOMING -> upcoming
        AppointmentTab.COMPLETED -> completed
        AppointmentTab.CANCELLED -> cancelled
    }

    cancelTarget?.let { target ->
        CancelAppointmentDialog(
            item = target,
            patientName = selectedPatient?.fullName.orEmpty(),
            appointmentsController = appointmentsController,
            onDismiss = { cancelTarget = null },
            onUnauthorized = onUnauthorized,
            onCancelled = { cancelledData ->
                cancelTarget = null
                actionNotice = if (cancelledData.refundRequested == true) {
                    "Đã hủy lịch ${target.effectiveId.take(8).uppercase()} và tạo yêu cầu hoàn tiền (REQUESTED)."
                } else {
                    "Đã hủy lịch ${target.effectiveId.take(8).uppercase()}."
                }
                reloadTick += 1
            }
        )
    }

    rescheduleTarget?.let { target ->
        RescheduleAppointmentDialog(
            item = target,
            appointmentsController = appointmentsController,
            bookingController = bookingController,
            onDismiss = { rescheduleTarget = null },
            onUnauthorized = onUnauthorized,
            onRescheduled = {
                rescheduleTarget = null
                actionNotice = "Đã đổi lịch ${target.effectiveId.take(8).uppercase()} sang khung giờ mới."
                reloadTick += 1
            }
        )
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(ScreenBg)
            .statusBarsPadding()
    ) {
        // Transparent Top Bar matching Figma
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 20.dp, vertical = 14.dp),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Text(
                text = "Lịch khám của tôi",
                fontSize = 20.sp,
                fontWeight = FontWeight.Bold,
                color = AuthTextDark
            )
            Box(
                modifier = Modifier
                    .size(40.dp)
                    .clickable(onClick = onOpenNotifications),
                contentAlignment = Alignment.Center
            ) {
                Box(
                    modifier = Modifier
                        .size(40.dp)
                        .clip(CircleShape)
                        .background(Color.White)
                        .border(1.dp, AuthBorderStroke, CircleShape),
                    contentAlignment = Alignment.Center
                ) {
                    Icon(
                        imageVector = Icons.Outlined.Notifications,
                        contentDescription = "Thông báo",
                        tint = AuthTextDark,
                        modifier = Modifier.size(20.dp)
                    )
                }
                if (unreadCount > 0) {
                    Box(
                        modifier = Modifier
                            .size(9.dp)
                            .align(Alignment.TopEnd)
                            .offset(x = (-2).dp, y = 2.dp)
                            .clip(CircleShape)
                            .background(UnreadDotGreen)
                    )
                }
            }
        }

        // 3 Filter Pills: Sắp tới (N), Đã khám (N), Đã hủy (N)
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .horizontalScroll(rememberScrollState())
                .padding(horizontal = 20.dp),
            horizontalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            ApptFilterPill(
                label = "Sắp tới (${upcoming.size})",
                selected = activeTab == AppointmentTab.UPCOMING,
                onClick = { activeTab = AppointmentTab.UPCOMING }
            )
            ApptFilterPill(
                label = "Đã khám (${completed.size})",
                selected = activeTab == AppointmentTab.COMPLETED,
                onClick = { activeTab = AppointmentTab.COMPLETED }
            )
            ApptFilterPill(
                label = "Đã hủy (${cancelled.size})",
                selected = activeTab == AppointmentTab.CANCELLED,
                onClick = { activeTab = AppointmentTab.CANCELLED }
            )
        }

        Spacer(modifier = Modifier.height(12.dp))

        PullToRefreshBox(
            isRefreshing = loading,
            onRefresh = {
                onRefreshProfiles()
                reloadTick += 1
            },
            modifier = Modifier
                .weight(1f)
                .fillMaxWidth()
        ) {
            LazyColumn(
                modifier = Modifier.fillMaxSize(),
                contentPadding = PaddingValues(horizontal = 20.dp, vertical = 6.dp),
                verticalArrangement = Arrangement.spacedBy(14.dp)
            ) {
            actionNotice?.let { msg ->
                item { AuthBanner(msg, isError = false) }
            }
            errorMessage?.let { err ->
                item {
                    AuthBanner(err, isError = true)
                    OutlinedButton(onClick = { reloadTick += 1 }, modifier = Modifier.fillMaxWidth()) {
                        Text("Thử tải lại")
                    }
                }
            }

            if (selectedPatient == null) {
                item {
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
                            Text(
                                "Tạo hoặc chọn hồ sơ để xem danh sách lịch khám.",
                                fontSize = 13.sp,
                                color = AuthTextMuted,
                                textAlign = TextAlign.Center
                            )
                            Spacer(modifier = Modifier.height(12.dp))
                            Button(
                                onClick = onCreateProfile,
                                colors = ButtonDefaults.buttonColors(containerColor = AuthBrandBlue)
                            ) {
                                Text("Tạo hồ sơ ngay", color = Color.White)
                            }
                        }
                    }
                }
            } else if (loading) {
                item {
                    Box(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(vertical = 36.dp),
                        contentAlignment = Alignment.Center
                    ) {
                        CircularProgressIndicator(color = AuthBrandBlue)
                    }
                }
            } else if (visibleItems.isEmpty() && errorMessage == null) {
                item {
                    Card(
                        shape = RoundedCornerShape(16.dp),
                        colors = CardDefaults.cardColors(containerColor = Color.White),
                        border = BorderStroke(1.dp, AuthBorderStroke),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Text(
                            text = "Không có lịch khám nào trong mục này.",
                            fontSize = 13.sp,
                            color = AuthTextMuted,
                            modifier = Modifier.padding(20.dp)
                        )
                    }
                }
            } else {
                items(visibleItems, key = { it.effectiveId }) { item ->
                    AppointmentCard(
                        item = item,
                        patient = selectedPatient,
                        onReschedule = { rescheduleTarget = item },
                        onCancel = { cancelTarget = item },
                        onPayNow = {
                            val dept = item.departmentObj
                            val doc = item.doctorObj
                            val svc = item.serviceObj
                            if (dept != null && doc != null && svc != null) {
                                onOpenPayment(
                                    BookingRoute.Payment(
                                        patient = selectedPatient,
                                        department = dept,
                                        doctor = doc,
                                        service = svc,
                                        slot = AvailableSlotDto(
                                            slotId = item.appointment.slotId.orEmpty(),
                                            doctorId = doc.id,
                                            serviceId = svc.id,
                                            startAt = item.appointment.startAt ?: item.appointment.createdAt.orEmpty(),
                                            endAt = item.appointment.endAt ?: item.appointment.createdAt.orEmpty(),
                                            remainingCapacity = 1
                                        ),
                                        appointmentId = item.effectiveId,
                                        initialChargeId = item.charge?.id
                                    )
                                )
                            } else {
                                actionNotice = "Không đủ thông tin dịch vụ để mở màn thanh toán."
                            }
                        },
                        onViewReceipt = {
                            val chargeId = item.charge?.id
                            if (chargeId == null) {
                                actionNotice = "Chưa có khoản thu cho lịch này."
                                return@AppointmentCard
                            }
                            scope.launch {
                                when (val detail = bookingController.getChargeDetail(chargeId)) {
                                    is BookingOutcome.Success -> {
                                        val recId = detail.data.receiptId ?: detail.data.latestPayment?.receiptId
                                        if (!recId.isNullOrBlank()) {
                                            onOpenReceipt(recId, selectedPatient.fullName)
                                        } else {
                                            actionNotice = "Khoản thu này chưa phát hành biên nhận."
                                        }
                                    }
                                    is BookingOutcome.Failure -> {
                                        if (detail.httpStatus == 401) onUnauthorized()
                                        else actionNotice = detail.message
                                    }
                                }
                            }
                        },
                        onViewPrescription = {
                            onOpenPrescription(item.effectiveId)
                        }
                    )
                }
            }
            }
        }
    }
}

@Composable
private fun ApptFilterPill(label: String, selected: Boolean, onClick: () -> Unit) {
    Surface(
        shape = RoundedCornerShape(20.dp),
        color = if (selected) AuthBrandBlue else Color.White,
        border = if (selected) null else BorderStroke(1.dp, AuthBorderStroke),
        modifier = Modifier.clickable(onClick = onClick)
    ) {
        Text(
            text = label,
            fontSize = 13.sp,
            fontWeight = FontWeight.SemiBold,
            color = if (selected) Color.White else AuthTextDark,
            modifier = Modifier.padding(horizontal = 14.dp, vertical = 8.dp)
        )
    }
}

@Composable
private fun AppointmentCard(
    item: EnrichedAppointment,
    patient: PatientDto,
    onReschedule: () -> Unit,
    onCancel: () -> Unit,
    onPayNow: () -> Unit,
    onViewReceipt: () -> Unit,
    onViewPrescription: () -> Unit
) {
    val state = item.appointment.state.uppercase()
    val (badgeLabel, badgeBg, badgeFg) = when (state) {
        "CONFIRMED" -> Triple("Đã xác nhận", SoftGreenBg, GreenSuccess)
        "PENDING_PAYMENT" -> Triple("Chờ thanh toán", Color(0xFFFFF3E0), Color(0xFFE65100))
        "CHECKED_IN" -> Triple("Đã check-in", SoftBlueBg, AuthBrandBlue)
        "COMPLETED" -> Triple("Đã khám", SoftGreenBg, GreenSuccess)
        "CANCELLED" -> Triple("Đã hủy", Color(0xFFEDF0F5), AuthTextMuted)
        else -> Triple(state, SoftBlueBg, AuthBrandBlue)
    }

    val amount = item.charge?.amountVnd ?: item.serviceObj?.price?.amountVnd
    val feeStatusText = when {
        item.charge?.state == "PAID" -> "Đã thu ${formatVnd(item.charge.amountVnd)}"
        item.charge?.state == "OPEN" -> "Chờ thanh toán ${formatVnd(item.charge.amountVnd)}"
        item.charge?.state == "VOID" -> "Khoản thu đã hủy"
        else -> "Chưa thu phí"
    }
    val timeText = item.appointment.startAt?.let {
        "${extractStartTime(it)} · ${formatDateVi(it.take(10))}"
    } ?: formatInstantDateTime(item.appointment.createdAt)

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
                    text = "Mã lịch: ${item.effectiveId.take(8).uppercase()}",
                    fontSize = 12.sp,
                    color = AuthTextMuted
                )
                Surface(color = badgeBg, shape = RoundedCornerShape(12.dp)) {
                    Text(
                        text = badgeLabel,
                        fontSize = 11.sp,
                        fontWeight = FontWeight.SemiBold,
                        color = badgeFg,
                        modifier = Modifier.padding(horizontal = 10.dp, vertical = 4.dp)
                    )
                }
            }

            Spacer(modifier = Modifier.height(10.dp))

            Row(verticalAlignment = Alignment.CenterVertically) {
                Box(
                    modifier = Modifier
                        .size(44.dp)
                        .clip(RoundedCornerShape(12.dp))
                        .background(DoctorBackdrop),
                    contentAlignment = Alignment.Center
                ) {
                    Icon(Icons.Default.LocalHospital, contentDescription = null, tint = AuthBrandBlue, modifier = Modifier.size(22.dp))
                }
                Spacer(modifier = Modifier.width(12.dp))
                Column {
                    Text(item.doctorName, fontSize = 15.sp, fontWeight = FontWeight.Bold, color = AuthTextDark)
                    Text("${item.departmentName} · ${item.serviceName}", fontSize = 12.sp, color = AuthTextMuted)
                }
            }

            Spacer(modifier = Modifier.height(10.dp))

            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(Icons.Outlined.CalendarMonth, contentDescription = null, tint = AuthBrandBlue, modifier = Modifier.size(16.dp))
                Spacer(modifier = Modifier.width(6.dp))
                Text(
                    text = if (amount != null) "$timeText · ${formatVnd(amount)}" else timeText,
                    fontSize = 13.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = AuthBrandBlue
                )
            }
            Spacer(modifier = Modifier.height(4.dp))
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(Icons.Outlined.Person, contentDescription = null, tint = AuthTextMuted, modifier = Modifier.size(16.dp))
                Spacer(modifier = Modifier.width(6.dp))
                Text("${patient.fullName} · Phí: $feeStatusText", fontSize = 12.sp, color = AuthTextMuted)
            }

            item.appointment.refundStatus?.takeIf { state == "CANCELLED" && it != "NONE" }?.let { refState ->
                Spacer(modifier = Modifier.height(6.dp))
                Text("Trạng thái hoàn tiền: $refState", fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = AuthBrandBlue)
            }

            when (state) {
                "CONFIRMED" -> {
                    Spacer(modifier = Modifier.height(14.dp))
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(10.dp)
                    ) {
                        Surface(
                            color = SoftBlueBg,
                            shape = RoundedCornerShape(10.dp),
                            modifier = Modifier
                                .weight(1f)
                                .height(42.dp)
                                .clickable(onClick = onReschedule)
                        ) {
                            Box(contentAlignment = Alignment.Center) {
                                Text("Đổi lịch", fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = AuthBrandBlue)
                            }
                        }
                        Surface(
                            color = Color.White,
                            shape = RoundedCornerShape(10.dp),
                            border = BorderStroke(1.dp, AuthBorderStroke),
                            modifier = Modifier
                                .weight(1f)
                                .height(42.dp)
                                .clickable(onClick = onCancel)
                        ) {
                            Box(contentAlignment = Alignment.Center) {
                                Text("Hủy lịch", fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = Color(0xFFD32F2F))
                            }
                        }
                    }
                    if (item.charge?.state == "PAID") {
                        Spacer(modifier = Modifier.height(10.dp))
                        Button(
                            onClick = onViewReceipt,
                            shape = RoundedCornerShape(10.dp),
                            colors = ButtonDefaults.buttonColors(containerColor = AuthBrandBlue),
                            modifier = Modifier
                                .fillMaxWidth()
                                .height(44.dp)
                        ) {
                            Text("Xem biên nhận", color = Color.White, fontWeight = FontWeight.SemiBold)
                        }
                    }
                }

                "PENDING_PAYMENT" -> {
                    Spacer(modifier = Modifier.height(14.dp))
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(10.dp)
                    ) {
                        Button(
                            onClick = onPayNow,
                            shape = RoundedCornerShape(10.dp),
                            colors = ButtonDefaults.buttonColors(containerColor = AuthBrandBlue),
                            modifier = Modifier
                                .weight(1f)
                                .height(42.dp)
                        ) {
                            Text("Thanh toán ngay", fontSize = 13.sp, color = Color.White, fontWeight = FontWeight.SemiBold)
                        }
                        Surface(
                            color = Color.White,
                            shape = RoundedCornerShape(10.dp),
                            border = BorderStroke(1.dp, AuthBorderStroke),
                            modifier = Modifier
                                .weight(1f)
                                .height(42.dp)
                                .clickable(onClick = onCancel)
                        ) {
                            Box(contentAlignment = Alignment.Center) {
                                Text("Hủy lịch", fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = Color(0xFFD32F2F))
                            }
                        }
                    }
                }

                "COMPLETED" -> {
                    Spacer(modifier = Modifier.height(12.dp))
                    Surface(
                        color = SoftBlueBg,
                        shape = RoundedCornerShape(10.dp),
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(42.dp)
                            .clickable(onClick = onViewPrescription)
                    ) {
                        Box(contentAlignment = Alignment.Center) {
                            Text("Xem đơn thuốc", fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = AuthBrandBlue)
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun CancelAppointmentDialog(
    item: EnrichedAppointment,
    patientName: String,
    appointmentsController: AppointmentsController,
    onDismiss: () -> Unit,
    onUnauthorized: () -> Unit,
    onCancelled: (com.umccare.core.network.AppointmentCancelledData) -> Unit
) {
    val scope = rememberCoroutineScope()
    val isPaid = item.charge?.state == "PAID"
    var reason by remember { mutableStateOf("Thay đổi kế hoạch cá nhân") }
    var submitting by remember { mutableStateOf(false) }
    var errorMessage by remember { mutableStateOf<String?>(null) }

    AlertDialog(
        onDismissRequest = { if (!submitting) onDismiss() },
        containerColor = Color.White,
        title = {
            Text("Xác nhận hủy lịch?", fontSize = 18.sp, fontWeight = FontWeight.Bold, color = DialogTextDark)
        },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(
                    text = "${item.effectiveId.take(8).uppercase()} · $patientName",
                    fontSize = 14.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = DialogTextDark
                )
                Text(
                    text = if (isPaid) {
                        "version ${item.appointment.version} · Phí khám đã PAID: ${formatVnd(item.charge?.amountVnd)}\nSau hủy chỉ REQUESTED, chưa phải đã hoàn."
                    } else {
                        "version ${item.appointment.version} · Chưa thu phí, không phát sinh hoàn tiền."
                    },
                    fontSize = 13.sp,
                    color = AuthTextMuted,
                    lineHeight = 19.sp
                )

                errorMessage?.let { AuthBanner(it, isError = true) }

                OutlinedTextField(
                    value = reason,
                    onValueChange = { reason = it.take(100) },
                    label = { Text("Lý do hủy lịch *") },
                    singleLine = true,
                    colors = authTextFieldColors(),
                    shape = RoundedCornerShape(10.dp),
                    modifier = Modifier.fillMaxWidth()
                )
                Row(
                    modifier = Modifier.horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    listOf("Thay đổi kế hoạch cá nhân", "Bận việc đột xuất", "Đặt nhầm giờ").forEach { preset ->
                        FilterChip(
                            selected = reason == preset,
                            onClick = { reason = preset },
                            label = { Text(preset, fontSize = 11.sp) }
                        )
                    }
                }
            }
        },
        confirmButton = {
            Column(
                modifier = Modifier.fillMaxWidth(),
                verticalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                Surface(
                    color = SoftBlueBg,
                    shape = RoundedCornerShape(10.dp),
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(46.dp)
                        .clickable(enabled = !submitting) { onDismiss() }
                ) {
                    Box(contentAlignment = Alignment.CenterStart, modifier = Modifier.padding(horizontal = 16.dp)) {
                        Text("Giữ lịch hẹn", fontWeight = FontWeight.SemiBold, color = DialogTextDark)
                    }
                }
                Surface(
                    color = Color(0xFFFFEBEE),
                    shape = RoundedCornerShape(10.dp),
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(46.dp)
                        .clickable(enabled = !submitting) {
                            submitting = true
                            errorMessage = null
                            scope.launch {
                                when (
                                    val res = appointmentsController.cancel(
                                        appointmentId = item.effectiveId,
                                        reasonCode = reason,
                                        expectedVersion = item.appointment.version
                                    )
                                ) {
                                    is ApptOutcome.Success -> onCancelled(res.data)
                                    is ApptOutcome.Failure -> {
                                        if (res.httpStatus == 401) onUnauthorized()
                                        else errorMessage = res.message
                                    }
                                }
                                submitting = false
                            }
                        }
                ) {
                    Box(contentAlignment = Alignment.CenterStart, modifier = Modifier.padding(horizontal = 16.dp)) {
                        Text(
                            text = if (submitting) "Đang xử lý..."
                            else if (isPaid) "Hủy · Yêu cầu hoàn"
                            else "Xác nhận hủy lịch",
                            fontWeight = FontWeight.Bold,
                            color = Color(0xFFC62828)
                        )
                    }
                }
            }
        }
    )
}

@Composable
private fun RescheduleAppointmentDialog(
    item: EnrichedAppointment,
    appointmentsController: AppointmentsController,
    bookingController: BookingController,
    onDismiss: () -> Unit,
    onUnauthorized: () -> Unit,
    onRescheduled: () -> Unit
) {
    val scope = rememberCoroutineScope()
    val dates = remember {
        val today = LocalDate.now()
        (0L..6L).map { today.plusDays(it) }
    }
    var selectedDate by remember { mutableStateOf(dates.first().toString()) }
    var slotsLoading by remember { mutableStateOf(false) }
    var slots by remember { mutableStateOf<List<AvailableSlotDto>>(emptyList()) }
    var selectedSlotId by remember { mutableStateOf<String?>(null) }
    var submitting by remember { mutableStateOf(false) }
    var errorMessage by remember { mutableStateOf<String?>(null) }

    LaunchedEffect(selectedDate) {
        val docId = item.appointment.doctorId
        val svcId = item.appointment.serviceId
        if (docId.isNullOrBlank() || svcId.isNullOrBlank()) {
            errorMessage = "Lịch cũ không có đủ mã bác sĩ/dịch vụ để tra khung giờ."
            return@LaunchedEffect
        }
        slotsLoading = true
        slots = emptyList()
        selectedSlotId = null
        when (val res = bookingController.loadAvailableSlots(docId, svcId, selectedDate)) {
            is BookingOutcome.Success -> {
                slots = res.data.filter { it.remainingCapacity > 0 && it.slotId != item.appointment.slotId }
                selectedSlotId = slots.firstOrNull()?.slotId
            }
            is BookingOutcome.Failure -> {
                if (res.httpStatus == 401) onUnauthorized()
                else errorMessage = res.message
            }
        }
        slotsLoading = false
    }

    AlertDialog(
        onDismissRequest = { if (!submitting) onDismiss() },
        containerColor = Color.White,
        title = {
            Text("Đổi lịch ${item.effectiveId.take(8).uppercase()}", fontSize = 18.sp, fontWeight = FontWeight.Bold, color = DialogTextDark)
        },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text(
                    text = "Giữ appointmentId, bác sĩ và giá.\nChỉ trước check-in và còn ít nhất 2 giờ.",
                    fontSize = 13.sp,
                    color = DialogTextDark,
                    lineHeight = 19.sp
                )

                errorMessage?.let { err ->
                    AuthBanner(
                        message = "$err\nLịch cũ vẫn được giữ nguyên.",
                        isError = true
                    )
                }

                Row(
                    modifier = Modifier.horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    dates.forEach { d ->
                        val iso = d.toString()
                        FilterChip(
                            selected = selectedDate == iso,
                            onClick = { selectedDate = iso },
                            label = { Text(d.format(DateTimeFormatter.ofPattern("dd/MM")), fontSize = 11.sp) }
                        )
                    }
                }

                when {
                    slotsLoading -> CircularProgressIndicator(modifier = Modifier.size(22.dp), color = AuthBrandBlue)
                    slots.isEmpty() -> Text("Không có khung giờ trống khác trong ngày này.", fontSize = 12.sp, color = AuthTextMuted)
                    else -> Row(
                        modifier = Modifier.horizontalScroll(rememberScrollState()),
                        horizontalArrangement = Arrangement.spacedBy(6.dp)
                    ) {
                        slots.forEach { slot ->
                            FilterChip(
                                selected = slot.slotId == selectedSlotId,
                                onClick = { selectedSlotId = slot.slotId },
                                label = { Text(extractStartTime(slot.startAt), fontSize = 12.sp) }
                            )
                        }
                    }
                }
            }
        },
        confirmButton = {
            Column(
                modifier = Modifier.fillMaxWidth(),
                verticalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                Button(
                    onClick = {
                        val slotId = selectedSlotId ?: return@Button
                        submitting = true
                        errorMessage = null
                        scope.launch {
                            when (
                                val res = appointmentsController.reschedule(
                                    appointmentId = item.effectiveId,
                                    newSlotId = slotId,
                                    expectedVersion = item.appointment.version
                                )
                            ) {
                                is ApptOutcome.Success -> onRescheduled()
                                is ApptOutcome.Failure -> {
                                    if (res.httpStatus == 401) onUnauthorized()
                                    else errorMessage = res.message
                                }
                            }
                            submitting = false
                        }
                    },
                    enabled = !submitting && selectedSlotId != null,
                    colors = ButtonDefaults.buttonColors(containerColor = AuthBrandBlue),
                    shape = RoundedCornerShape(10.dp),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Text(if (submitting) "Đang đổi lịch..." else "Xác nhận đổi lịch", color = Color.White)
                }
                Surface(
                    color = SoftBlueBg,
                    shape = RoundedCornerShape(10.dp),
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(44.dp)
                        .clickable(enabled = !submitting) { onDismiss() }
                ) {
                    Box(contentAlignment = Alignment.CenterStart, modifier = Modifier.padding(horizontal = 16.dp)) {
                        Text("Đóng · Giữ lịch cũ", fontWeight = FontWeight.SemiBold, color = DialogTextDark)
                    }
                }
            }
        }
    )
}
