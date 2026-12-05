package com.umccare.feature.booking

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowForward
import androidx.compose.material.icons.automirrored.filled.ReceiptLong
import androidx.compose.material.icons.filled.CalendarMonth
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Description
import androidx.compose.material.icons.filled.Medication
import androidx.compose.material.icons.outlined.CalendarMonth
import androidx.compose.material.icons.outlined.Notifications
import androidx.compose.material.icons.outlined.Person
import androidx.compose.material3.*
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.umccare.core.network.AppointmentApi
import com.umccare.core.network.AppointmentDto
import com.umccare.core.network.BillingApi
import com.umccare.core.network.ChargeDto
import com.umccare.core.network.PatientDto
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
import java.util.Locale
import java.util.UUID

private val ScreenBg = Color(0xFFF5F8FC)
private val SoftBlueBg = Color(0xFFEFF6FF)
private val SoftGreenBg = Color(0xFFE8F7EE)
private val GreenSuccess = Color(0xFF15803D)
private val GreenBadge = Color(0xFF16A34A)

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun PatientHomeScreen(
    selectedPatient: PatientDto?,
    profilesLoading: Boolean,
    profilesError: String?,
    unreadCount: Int,
    billingApi: BillingApi,
    appointmentApi: AppointmentApi,
    bookingController: BookingController,
    onRefreshProfiles: () -> Unit,
    onOpenProfiles: () -> Unit,
    onCreateProfile: () -> Unit,
    onStartBooking: () -> Unit,
    onOpenAppointments: () -> Unit,
    onOpenNotifications: () -> Unit,
    onOpenLabResults: () -> Unit,
    onOpenPrescriptions: () -> Unit,
    onViewReceipt: (receiptId: String, patientName: String) -> Unit,
    onUnauthorized: () -> Unit
) {
    val scope = rememberCoroutineScope()
    var charges by remember { mutableStateOf<List<ChargeDto>>(emptyList()) }
    var appointments by remember { mutableStateOf<List<AppointmentDto>>(emptyList()) }
    var dataLoading by remember { mutableStateOf(false) }
    var refreshTick by remember { mutableIntStateOf(0) }
    var actionMessage by remember { mutableStateOf<String?>(null) }
    var isErrorAction by remember { mutableStateOf(false) }

    val chargeAttempts = remember { mutableStateMapOf<String, String>() }
    val inFlightCharges = remember { mutableStateListOf<String>() }
    var activeStripeSession by remember { mutableStateOf<Pair<String, StripeCheckoutSessionData>?>(null) }

    LaunchedEffect(selectedPatient?.id) {
        activeStripeSession = null
        chargeAttempts.clear()
        inFlightCharges.clear()
        actionMessage = null
        isErrorAction = false
    }

    LaunchedEffect(selectedPatient?.id, refreshTick) {
        charges = emptyList()
        appointments = emptyList()
        val patientId = selectedPatient?.id ?: return@LaunchedEffect
        dataLoading = true
        actionMessage = null

        try {
            val apptRes = appointmentApi.getPatientAppointments(patientId)
            val chargeRes = billingApi.getPatientCharges(patientId, page = 1, limit = 100)

            if (apptRes.code() == 401 || chargeRes.code() == 401) {
                onUnauthorized()
                return@LaunchedEffect
            }

            if (apptRes.isSuccessful && apptRes.body()?.data != null) {
                appointments = apptRes.body()!!.data!!.items
            }
            if (chargeRes.isSuccessful && chargeRes.body()?.data != null) {
                charges = chargeRes.body()!!.data!!.items
            } else {
                actionMessage = "Không tải được viện phí (${chargeRes.code()})"
                isErrorAction = true
            }
        } catch (e: Exception) {
            actionMessage = "Lỗi kết nối dữ liệu hồ sơ: ${e.localizedMessage ?: "Lỗi mạng"}"
            isErrorAction = true
        } finally {
            dataLoading = false
        }
    }

    fun handlePayment(charge: ChargeDto) {
        if (!isChargePayable(charge.state, charge.settlementState, null)) return
        if (inFlightCharges.contains(charge.id)) return
        val originPatientId = selectedPatient?.id
        inFlightCharges.add(charge.id)

        val idempotencyKey = chargeAttempts.getOrPut(charge.id) {
            UUID.randomUUID().toString()
        }

        scope.launch {
            try {
                when (val res = bookingController.createStripeCheckoutSession(charge.id, idempotencyKey)) {
                    is BookingOutcome.Success -> {
                        if (selectedPatient?.id != originPatientId) return@launch
                        activeStripeSession = charge.id to res.data
                        actionMessage = "Đang mở cổng thanh toán Stripe..."
                        isErrorAction = false
                    }
                    is BookingOutcome.Failure -> {
                        if (selectedPatient?.id != originPatientId) return@launch
                        if (res.httpStatus == 401 && res.errorCode != "AUTHZ_LEASE_EXPIRED") {
                            onUnauthorized()
                        } else {
                            actionMessage = res.message
                            isErrorAction = true
                            if (res.errorCode == "CHARGE_NOT_PAYABLE") {
                                chargeAttempts.remove(charge.id)
                            }
                        }
                    }
                }
            } finally {
                inFlightCharges.remove(charge.id)
            }
        }
    }

    activeStripeSession?.let { (chargeId, session) ->
        StripeCheckoutDialog(
            checkoutUrl = session.checkoutUrl,
            fallbackSessionId = session.sessionId,
            onCompleted = { resolvedSessionId ->
                val originPatientId = selectedPatient?.id
                activeStripeSession = null
                inFlightCharges.add(chargeId)
                actionMessage = "Đang xác minh giao dịch với Stripe..."
                isErrorAction = false
                scope.launch {
                    try {
                        when (val res = bookingController.confirmStripePayment(resolvedSessionId)) {
                            is BookingOutcome.Success -> {
                                if (selectedPatient?.id != originPatientId) return@launch
                                actionMessage = "Đã tiếp nhận thanh toán. Đang đối soát trạng thái..."
                                isErrorAction = false
                                chargeAttempts.remove(chargeId)
                                var terminalState: String? = null
                                for (attempt in 1..12) {
                                    delay(1500L)
                                    if (selectedPatient?.id != originPatientId) return@launch
                                    when (val detail = bookingController.getChargeDetail(chargeId)) {
                                        is BookingOutcome.Success -> {
                                            val cState = detail.data.charge.state
                                            val pState = detail.data.latestPayment?.state
                                            if (cState == "PAID" || pState == "SUCCEEDED") {
                                                terminalState = "PAID"
                                                break
                                            }
                                            if (pState == "FAILED") {
                                                terminalState = "FAILED"
                                                break
                                            }
                                            if (pState == "IN_DOUBT") {
                                                terminalState = "IN_DOUBT"
                                            }
                                        }
                                        is BookingOutcome.Failure -> {
                                            if (detail.httpStatus == 401) {
                                                onUnauthorized()
                                                return@launch
                                            }
                                        }
                                    }
                                }
                                if (selectedPatient?.id != originPatientId) return@launch
                                when (terminalState) {
                                    "PAID" -> {
                                        actionMessage = "Thanh toán đã được xác nhận."
                                        isErrorAction = false
                                    }
                                    "FAILED" -> {
                                        actionMessage = "Thanh toán thất bại. Vui lòng thử lại."
                                        isErrorAction = true
                                    }
                                    "IN_DOUBT" -> {
                                        actionMessage = "Giao dịch đang chờ đối soát (IN_DOUBT). Không thanh toán lặp."
                                        isErrorAction = false
                                    }
                                    else -> {
                                        actionMessage = "Đang chờ hệ thống hoàn tất đối soát. Vui lòng tải lại sau."
                                        isErrorAction = false
                                    }
                                }
                                refreshTick += 1
                            }
                            is BookingOutcome.Failure -> {
                                if (selectedPatient?.id != originPatientId) return@launch
                                if (res.httpStatus == 401 && res.errorCode != "AUTHZ_LEASE_EXPIRED") {
                                    onUnauthorized()
                                } else {
                                    actionMessage = res.message
                                    isErrorAction = true
                                }
                            }
                        }
                    } finally {
                        inFlightCharges.remove(chargeId)
                    }
                }
            },
            onCancelled = {
                activeStripeSession = null
                chargeAttempts.remove(chargeId)
                actionMessage = "Bạn đã hủy thanh toán trên Stripe."
                isErrorAction = false
            },
            onDismissed = {
                activeStripeSession = null
            }
        )
    }

    val initialChar = remember(selectedPatient?.fullName) {
        selectedPatient?.fullName
            ?.trim()
            ?.split(Regex("\\s+"))
            ?.lastOrNull()
            ?.firstOrNull()
            ?.uppercaseChar()
            ?.toString()
            ?: "U"
    }

    PullToRefreshBox(
        isRefreshing = dataLoading || profilesLoading,
        onRefresh = {
            onRefreshProfiles()
            refreshTick += 1
        },
        modifier = Modifier
            .fillMaxSize()
            .background(ScreenBg)
            .statusBarsPadding()
    ) {
        LazyColumn(
            modifier = Modifier.fillMaxSize(),
            contentPadding = PaddingValues(horizontal = 20.dp, vertical = 14.dp),
            verticalArrangement = Arrangement.spacedBy(18.dp)
        ) {
        // 1. Header hòa vào nền (avatar chữ cái đầu + lời chào + tên + chuông thông báo)
        item {
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically
            ) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    modifier = Modifier
                        .weight(1f)
                        .clickable(onClick = onOpenProfiles)
                ) {
                    Box(
                        modifier = Modifier
                            .size(44.dp)
                            .clip(CircleShape)
                            .background(Color(0xFFE3EEFC)),
                        contentAlignment = Alignment.Center
                    ) {
                        Text(
                            text = initialChar,
                            fontSize = 17.sp,
                            fontWeight = FontWeight.Bold,
                            color = AuthBrandBlue
                        )
                    }
                    Spacer(modifier = Modifier.width(12.dp))
                    Column {
                        Text(
                            text = "Chào buổi sáng,",
                            fontSize = 12.sp,
                            color = AuthTextMuted
                        )
                        Text(
                            text = selectedPatient?.fullName ?: "Chọn hoặc tạo hồ sơ",
                            fontSize = 17.sp,
                            fontWeight = FontWeight.Bold,
                            color = AuthTextDark,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                    }
                }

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
                                .background(GreenBadge)
                        )
                    }
                }
            }
        }

        actionMessage?.let { msg ->
            item {
                AuthBanner(message = msg, isError = isErrorAction)
            }
        }

        if (profilesLoading && selectedPatient == null) {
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
        } else if (selectedPatient == null) {
            item {
                profilesError?.let { err ->
                    AuthBanner(message = err, isError = true)
                }
                Card(
                    shape = RoundedCornerShape(18.dp),
                    colors = CardDefaults.cardColors(containerColor = Color.White),
                    border = BorderStroke(1.dp, AuthBorderStroke),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Column(
                        modifier = Modifier.padding(24.dp),
                        horizontalAlignment = Alignment.CenterHorizontally
                    ) {
                        Text(
                            text = "Chưa có hồ sơ bệnh nhân",
                            fontSize = 17.sp,
                            fontWeight = FontWeight.Bold,
                            color = AuthTextDark
                        )
                        Spacer(modifier = Modifier.height(6.dp))
                        Text(
                            text = "Bạn cần tạo ít nhất một hồ sơ để đặt lịch khám và xem viện phí.",
                            fontSize = 13.sp,
                            color = AuthTextMuted,
                            textAlign = TextAlign.Center
                        )
                        Spacer(modifier = Modifier.height(16.dp))
                        Button(
                            onClick = onCreateProfile,
                            shape = RoundedCornerShape(12.dp),
                            colors = ButtonDefaults.buttonColors(containerColor = AuthBrandBlue)
                        ) {
                            Text("Tạo hồ sơ ngay", color = Color.White, fontWeight = FontWeight.SemiBold)
                        }
                    }
                }
            }
        } else {
            // 2. Hero Banner 2 cột (gradient xanh dương + thẻ lịch dấu tick xanh lá bên phải)
            item {
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(22.dp))
                        .background(
                            Brush.linearGradient(
                                colors = listOf(Color(0xFF1D6FE8), Color(0xFF1355BD))
                            )
                        )
                        .clickable(onClick = onStartBooking)
                        .padding(20.dp)
                ) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = "Đặt lịch khám",
                                fontSize = 22.sp,
                                fontWeight = FontWeight.Bold,
                                color = Color.White
                            )
                            Spacer(modifier = Modifier.height(6.dp))
                            Text(
                                text = "Chủ động thời gian,\nan tâm thăm khám.",
                                fontSize = 13.sp,
                                color = Color.White.copy(alpha = 0.88f),
                                lineHeight = 19.sp
                            )
                            Spacer(modifier = Modifier.height(14.dp))
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                Text(
                                    text = "Đặt ngay",
                                    fontSize = 14.sp,
                                    fontWeight = FontWeight.SemiBold,
                                    color = Color.White
                                )
                                Spacer(modifier = Modifier.width(6.dp))
                                Icon(
                                    imageVector = Icons.AutoMirrored.Filled.ArrowForward,
                                    contentDescription = null,
                                    tint = Color.White,
                                    modifier = Modifier.size(16.dp)
                                )
                            }
                        }

                        Spacer(modifier = Modifier.width(12.dp))

                        Box(
                            modifier = Modifier
                                .size(92.dp)
                                .clip(RoundedCornerShape(20.dp))
                                .background(Color.White.copy(alpha = 0.14f)),
                            contentAlignment = Alignment.Center
                        ) {
                            Box(modifier = Modifier.size(66.dp)) {
                                Box(
                                    modifier = Modifier
                                        .size(60.dp)
                                        .align(Alignment.Center)
                                        .clip(RoundedCornerShape(16.dp))
                                        .background(Color.White),
                                    contentAlignment = Alignment.Center
                                ) {
                                    Icon(
                                        imageVector = Icons.Outlined.CalendarMonth,
                                        contentDescription = null,
                                        tint = AuthBrandBlue,
                                        modifier = Modifier.size(30.dp)
                                    )
                                }
                                Box(
                                    modifier = Modifier
                                        .size(22.dp)
                                        .align(Alignment.BottomEnd)
                                        .clip(CircleShape)
                                        .background(GreenBadge)
                                        .border(2.dp, Color(0xFF155CC9), CircleShape),
                                    contentAlignment = Alignment.Center
                                ) {
                                    Icon(
                                        imageVector = Icons.Default.Check,
                                        contentDescription = null,
                                        tint = Color.White,
                                        modifier = Modifier.size(13.dp)
                                    )
                                }
                            }
                        }
                    }
                }
            }

            // 3. Bạn cần hỗ trợ gì? (4 ô vuông trắng chỉ chứa icon, nhãn nằm dưới)
            item {
                Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    Text(
                        text = "Bạn cần hỗ trợ gì?",
                        fontSize = 16.sp,
                        fontWeight = FontWeight.Bold,
                        color = AuthTextDark
                    )
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween
                    ) {
                        QuickActionTile(
                            icon = Icons.Outlined.CalendarMonth,
                            label = "Đặt khám",
                            modifier = Modifier.weight(1f),
                            onClick = onStartBooking
                        )
                        QuickActionTile(
                            icon = Icons.Default.Description,
                            label = "Xem kết quả",
                            modifier = Modifier.weight(1f),
                            onClick = onOpenLabResults
                        )
                        QuickActionTile(
                            icon = Icons.Default.Medication,
                            label = "Đơn thuốc",
                            modifier = Modifier.weight(1f),
                            onClick = onOpenPrescriptions
                        )
                        QuickActionTile(
                            icon = Icons.AutoMirrored.Filled.ReceiptLong,
                            label = "Biên nhận",
                            modifier = Modifier.weight(1f),
                            onClick = {
                                actionMessage = "Danh sách khoản thu của hồ sơ được hiển thị bên dưới."
                                isErrorAction = false
                            }
                        )
                    }
                }
            }

            // 4. Lịch khám gần nhất + "Xem tất cả"
            item {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text(
                            text = "Lịch khám gần nhất",
                            fontSize = 16.sp,
                            fontWeight = FontWeight.Bold,
                            color = AuthTextDark
                        )
                        Text(
                            text = "Xem tất cả",
                            fontSize = 13.sp,
                            fontWeight = FontWeight.SemiBold,
                            color = AuthBrandBlue,
                            modifier = Modifier.clickable(onClick = onOpenAppointments)
                        )
                    }

                    val latest = appointments.firstOrNull()
                    Card(
                        shape = RoundedCornerShape(18.dp),
                        colors = CardDefaults.cardColors(containerColor = Color.White),
                        border = BorderStroke(1.dp, AuthBorderStroke),
                        elevation = CardDefaults.cardElevation(defaultElevation = 1.dp),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        if (dataLoading && latest == null) {
                            Box(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(24.dp),
                                contentAlignment = Alignment.Center
                            ) {
                                CircularProgressIndicator(modifier = Modifier.size(22.dp), color = AuthBrandBlue)
                            }
                        } else if (latest == null) {
                            Column(modifier = Modifier.padding(16.dp)) {
                                Text(
                                    text = "Hồ sơ ${selectedPatient.fullName} chưa có lịch khám nào.",
                                    fontSize = 13.sp,
                                    color = AuthTextMuted
                                )
                                Spacer(modifier = Modifier.height(12.dp))
                                Surface(
                                    color = SoftBlueBg,
                                    shape = RoundedCornerShape(10.dp),
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .clickable(onClick = onOpenAppointments)
                                ) {
                                    Text(
                                        text = "Xem lịch khám",
                                        fontSize = 13.sp,
                                        fontWeight = FontWeight.SemiBold,
                                        color = AuthBrandBlue,
                                        textAlign = TextAlign.Center,
                                        modifier = Modifier.padding(vertical = 11.dp)
                                    )
                                }
                            }
                        } else {
                            Column(modifier = Modifier.padding(16.dp)) {
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    Text(
                                        text = "Mã lịch: ${(latest.appointmentId ?: latest.id).take(8).uppercase()}",
                                        fontSize = 12.sp,
                                        color = AuthTextMuted
                                    )
                                    Surface(
                                        color = SoftGreenBg,
                                        shape = RoundedCornerShape(12.dp)
                                    ) {
                                        Text(
                                            text = latest.state,
                                            fontSize = 11.sp,
                                            fontWeight = FontWeight.SemiBold,
                                            color = GreenSuccess,
                                            modifier = Modifier.padding(horizontal = 10.dp, vertical = 4.dp)
                                        )
                                    }
                                }

                                Spacer(modifier = Modifier.height(10.dp))
                                HorizontalDivider(color = AuthBorderStroke)
                                Spacer(modifier = Modifier.height(10.dp))

                                Row(verticalAlignment = Alignment.CenterVertically) {
                                    Icon(
                                        imageVector = Icons.Default.CalendarMonth,
                                        contentDescription = null,
                                        tint = AuthBrandBlue,
                                        modifier = Modifier.size(16.dp)
                                    )
                                    Spacer(modifier = Modifier.width(8.dp))
                                    Text(
                                        text = latest.createdAt ?: "Chưa có thời gian cụ thể",
                                        fontSize = 13.sp,
                                        fontWeight = FontWeight.SemiBold,
                                        color = AuthBrandBlue
                                    )
                                }
                                Spacer(modifier = Modifier.height(6.dp))
                                Row(verticalAlignment = Alignment.CenterVertically) {
                                    Icon(
                                        imageVector = Icons.Outlined.Person,
                                        contentDescription = null,
                                        tint = AuthTextMuted,
                                        modifier = Modifier.size(16.dp)
                                    )
                                    Spacer(modifier = Modifier.width(8.dp))
                                    Text(
                                        text = "${selectedPatient.fullName} · ${relationLabel(selectedPatient.relation)}",
                                        fontSize = 13.sp,
                                        color = AuthTextDark
                                    )
                                }

                                Spacer(modifier = Modifier.height(14.dp))

                                Surface(
                                    color = SoftBlueBg,
                                    shape = RoundedCornerShape(12.dp),
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .clickable(onClick = onOpenAppointments)
                                ) {
                                    Text(
                                        text = "Xem chi tiết lịch khám",
                                        fontSize = 13.sp,
                                        fontWeight = FontWeight.SemiBold,
                                        color = AuthBrandBlue,
                                        textAlign = TextAlign.Center,
                                        modifier = Modifier.padding(vertical = 12.dp)
                                    )
                                }
                            }
                        }
                    }
                }
            }

            // 5. Khoản thu viện phí của hồ sơ (route /api/v1/patients/{patientId}/charges)
            item {
                Text(
                    text = "Khoản thu viện phí",
                    fontSize = 16.sp,
                    fontWeight = FontWeight.Bold,
                    color = AuthTextDark
                )
            }

            if (dataLoading && charges.isEmpty()) {
                item {
                    Box(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(vertical = 12.dp),
                        contentAlignment = Alignment.Center
                    ) {
                        CircularProgressIndicator(modifier = Modifier.size(22.dp), color = AuthBrandBlue)
                    }
                }
            } else if (charges.isEmpty()) {
                item {
                    Card(
                        shape = RoundedCornerShape(16.dp),
                        colors = CardDefaults.cardColors(containerColor = Color.White),
                        border = BorderStroke(1.dp, AuthBorderStroke),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Text(
                            text = "Hồ sơ này hiện chưa có khoản thu viện phí nào.",
                            fontSize = 13.sp,
                            color = AuthTextMuted,
                            modifier = Modifier.padding(16.dp)
                        )
                    }
                }
            } else {
                items(charges, key = { it.id }) { charge ->
                    ChargeCard(
                        charge = charge,
                        isProcessing = inFlightCharges.contains(charge.id),
                        onPayClick = { handlePayment(charge) },
                        onReceiptClick = {
                            scope.launch {
                                when (val detail = bookingController.getChargeDetail(charge.id)) {
                                    is BookingOutcome.Success -> {
                                        val recId = detail.data.receiptId ?: detail.data.latestPayment?.receiptId
                                        if (!recId.isNullOrBlank()) {
                                            onViewReceipt(recId, selectedPatient.fullName)
                                        } else {
                                            actionMessage = "Khoản thu này chưa có biên nhận."
                                            isErrorAction = false
                                        }
                                    }
                                    is BookingOutcome.Failure -> {
                                        if (detail.httpStatus == 401) onUnauthorized()
                                        else {
                                            actionMessage = detail.message
                                            isErrorAction = true
                                        }
                                    }
                                }
                            }
                        }
                    )
                }
            }
        }
        }
    }
}

@Composable
private fun QuickActionTile(
    icon: ImageVector,
    label: String,
    modifier: Modifier = Modifier,
    onClick: () -> Unit
) {
    Column(
        modifier = modifier.clickable(onClick = onClick),
        horizontalAlignment = Alignment.CenterHorizontally
    ) {
        Surface(
            shape = RoundedCornerShape(16.dp),
            color = Color.White,
            border = BorderStroke(1.dp, AuthBorderStroke),
            shadowElevation = 1.dp,
            modifier = Modifier.size(56.dp)
        ) {
            Box(contentAlignment = Alignment.Center) {
                Icon(
                    imageVector = icon,
                    contentDescription = label,
                    tint = AuthBrandBlue,
                    modifier = Modifier.size(24.dp)
                )
            }
        }
        Spacer(modifier = Modifier.height(7.dp))
        Text(
            text = label,
            fontSize = 12.sp,
            fontWeight = FontWeight.Medium,
            color = AuthTextDark,
            textAlign = TextAlign.Center,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis
        )
    }
}

@Composable
fun ChargeCard(
    charge: ChargeDto,
    isProcessing: Boolean,
    onPayClick: () -> Unit,
    onReceiptClick: (() -> Unit)? = null
) {
    val formatter = NumberFormat.getCurrencyInstance(Locale("vi", "VN"))
    val isPaid = charge.state == "PAID"
    val canPay = isChargePayable(charge.state, charge.settlementState, null)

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
                    text = formatter.format(charge.amountVnd),
                    fontSize = 18.sp,
                    fontWeight = FontWeight.Bold,
                    color = AuthBrandBlue
                )
                Surface(
                    color = if (isPaid) SoftGreenBg else Color(0xFFFFF3E0),
                    shape = RoundedCornerShape(16.dp)
                ) {
                    Text(
                        text = charge.state,
                        color = if (isPaid) GreenSuccess else Color(0xFFE65100),
                        fontSize = 12.sp,
                        fontWeight = FontWeight.Bold,
                        modifier = Modifier.padding(horizontal = 10.dp, vertical = 4.dp)
                    )
                }
            }

            Spacer(modifier = Modifier.height(8.dp))
            Text(text = "Mã khoản thu: ${charge.id}", fontSize = 12.sp, color = AuthTextMuted)
            charge.settlementState?.let {
                Text(text = "Đối soát Saga: $it", fontSize = 12.sp, color = Color.DarkGray)
            }

            if (canPay) {
                Spacer(modifier = Modifier.height(12.dp))
                Button(
                    onClick = onPayClick,
                    enabled = !isProcessing,
                    colors = ButtonDefaults.buttonColors(containerColor = AuthBrandBlue),
                    shape = RoundedCornerShape(10.dp),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    if (isProcessing) {
                        CircularProgressIndicator(
                            color = Color.White,
                            modifier = Modifier.size(20.dp),
                            strokeWidth = 2.dp
                        )
                        Spacer(modifier = Modifier.width(8.dp))
                        Text("Đang xử lý...")
                    } else {
                        Text("Thanh toán viện phí ngay")
                    }
                }
            } else if (onReceiptClick != null) {
                Spacer(modifier = Modifier.height(10.dp))
                OutlinedButton(
                    onClick = onReceiptClick,
                    shape = RoundedCornerShape(10.dp),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Text("Xem biên nhận")
                }
            }
        }
    }
}
