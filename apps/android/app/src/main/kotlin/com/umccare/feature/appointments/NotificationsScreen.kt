package com.umccare.feature.appointments

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.ReceiptLong
import androidx.compose.material.icons.outlined.CalendarMonth
import androidx.compose.material.icons.outlined.Medication
import androidx.compose.material.icons.outlined.Notifications
import androidx.compose.material.icons.outlined.Science
import androidx.compose.material3.*
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.umccare.core.network.NotificationDto
import com.umccare.feature.account.AuthBanner
import com.umccare.feature.account.AuthBorderStroke
import com.umccare.feature.account.AuthBrandBlue
import com.umccare.feature.account.AuthTextDark
import com.umccare.feature.account.AuthTextMuted
import com.umccare.feature.booking.BookingController
import com.umccare.feature.booking.BookingOutcome
import com.umccare.feature.booking.formatInstantDateTime
import kotlinx.coroutines.launch
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId

private val ScreenBg = Color(0xFFF6F8FC)
private val SoftBlueBg = Color(0xFFEAF2FF)
private val UnreadCardBg = Color(0xFFF3F7FF)

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun NotificationsScreen(
    notificationController: NotificationController,
    bookingController: BookingController,
    patientName: String,
    resolvePatientName: (String?) -> String = { patientName },
    onBack: (unreadCount: Int) -> Unit,
    onNavigateAppointments: () -> Unit,
    onNavigateReceipt: (receiptId: String, patientName: String) -> Unit,
    onNavigateLabResults: (orderId: String?) -> Unit,
    onNavigatePrescriptions: (prescriptionId: String?) -> Unit,
    onUnauthorized: () -> Unit
) {
    val scope = rememberCoroutineScope()
    var filterUnreadOnly by remember { mutableStateOf(false) }
    var loading by remember { mutableStateOf(true) }
    var errorMessage by remember { mutableStateOf<String?>(null) }
    var infoMessage by remember { mutableStateOf<String?>(null) }
    var items by remember { mutableStateOf<List<NotificationDto>>(emptyList()) }
    var markingId by remember { mutableStateOf<String?>(null) }
    var reloadTick by remember { mutableIntStateOf(0) }

    val unreadCount = remember(items) { items.count { it.readAt.isNullOrBlank() } }

    BackHandler { onBack(unreadCount) }

    LaunchedEffect(reloadTick) {
        loading = true
        errorMessage = null
        when (val res = notificationController.listNotifications()) {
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

    fun markItemRead(item: NotificationDto, onDone: () -> Unit = {}) {
        if (!item.readAt.isNullOrBlank()) {
            onDone()
            return
        }
        if (markingId == item.id) return
        markingId = item.id
        scope.launch {
            when (val res = notificationController.markAsRead(item.id)) {
                is ApptOutcome.Success -> {
                    items = items.map {
                        if (it.id == item.id) it.copy(readAt = res.data.readAt) else it
                    }
                    onDone()
                }
                is ApptOutcome.Failure -> {
                    if (res.httpStatus == 401) onUnauthorized()
                    else infoMessage = res.message
                }
            }
            markingId = null
        }
    }

    val visibleItems = remember(items, filterUnreadOnly) {
        if (filterUnreadOnly) items.filter { it.readAt.isNullOrBlank() } else items
    }

    val today = remember { LocalDate.now() }
    val (todayItems, olderItems) = remember(visibleItems, today) {
        visibleItems.partition { n ->
            runCatching {
                Instant.parse(n.createdAt).atZone(ZoneId.systemDefault()).toLocalDate() == today
            }.getOrDefault(false)
        }
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(ScreenBg)
            .statusBarsPadding()
            .navigationBarsPadding()
    ) {
        // Transparent Top Bar: <- Thông báo + pill "X chưa đọc"
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 8.dp, vertical = 10.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            IconButton(onClick = { onBack(unreadCount) }) {
                Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Quay lại", tint = AuthTextDark)
            }
            Text(
                text = "Thông báo",
                fontSize = 19.sp,
                fontWeight = FontWeight.Bold,
                color = AuthTextDark,
                modifier = Modifier.weight(1f)
            )
            Surface(
                color = SoftBlueBg,
                shape = RoundedCornerShape(14.dp),
                modifier = Modifier.padding(end = 12.dp)
            ) {
                Text(
                    text = "$unreadCount chưa đọc",
                    fontSize = 12.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = AuthBrandBlue,
                    modifier = Modifier.padding(horizontal = 10.dp, vertical = 5.dp)
                )
            }
        }

        // Filter row: Tất cả / Chưa đọc + Đọc tin đầu
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 20.dp, vertical = 4.dp),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                NotifFilterPill("Tất cả", selected = !filterUnreadOnly) { filterUnreadOnly = false }
                NotifFilterPill("Chưa đọc", selected = filterUnreadOnly) { filterUnreadOnly = true }
            }
            val firstUnread = items.firstOrNull { it.readAt.isNullOrBlank() }
            if (firstUnread != null) {
                Text(
                    text = "Đọc tin đầu",
                    fontSize = 13.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = AuthBrandBlue,
                    modifier = Modifier.clickable(enabled = markingId == null) {
                        markItemRead(firstUnread)
                    }
                )
            }
        }

        Spacer(modifier = Modifier.height(8.dp))

        PullToRefreshBox(
            isRefreshing = loading,
            onRefresh = { reloadTick += 1 },
            modifier = Modifier
                .weight(1f)
                .fillMaxWidth()
        ) {
            LazyColumn(
                modifier = Modifier.fillMaxSize(),
                contentPadding = PaddingValues(horizontal = 20.dp, vertical = 8.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp)
            ) {
            infoMessage?.let { msg -> item { AuthBanner(msg, isError = false) } }

            when {
                loading -> item {
                    Box(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(vertical = 48.dp),
                        contentAlignment = Alignment.Center
                    ) {
                        Column(horizontalAlignment = Alignment.CenterHorizontally) {
                            CircularProgressIndicator(color = AuthBrandBlue)
                            Spacer(modifier = Modifier.height(10.dp))
                            Text("Đang tải thông báo...", fontSize = 13.sp, color = AuthTextMuted)
                        }
                    }
                }

                errorMessage != null -> item {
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
                            Text("Chưa tải được thông báo", fontWeight = FontWeight.Bold, color = AuthTextDark)
                            Spacer(modifier = Modifier.height(6.dp))
                            Text(errorMessage!!, fontSize = 12.sp, color = AuthTextMuted, textAlign = TextAlign.Center)
                            Spacer(modifier = Modifier.height(12.dp))
                            OutlinedButton(onClick = { reloadTick += 1 }) {
                                Text("Thử lại")
                            }
                        }
                    }
                }

                visibleItems.isEmpty() -> item {
                    Card(
                        shape = RoundedCornerShape(16.dp),
                        colors = CardDefaults.cardColors(containerColor = Color.White),
                        border = BorderStroke(1.dp, AuthBorderStroke),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Text(
                            text = if (filterUnreadOnly) "Không có tin chưa đọc." else "Chưa có thông báo nào.",
                            fontSize = 13.sp,
                            color = AuthTextMuted,
                            textAlign = TextAlign.Center,
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(24.dp)
                        )
                    }
                }

                else -> {
                    if (todayItems.isNotEmpty()) {
                        item {
                            Text(
                                text = "Hôm nay",
                                fontSize = 13.sp,
                                fontWeight = FontWeight.Bold,
                                color = AuthTextMuted
                            )
                        }
                        items(todayItems, key = { it.id }) { notif ->
                            NotificationCard(
                                notification = notif,
                                busy = markingId == notif.id,
                                onOpen = {
                                    markItemRead(notif) {
                                        handleNotificationAction(
                                            notif = notif,
                                            scope = scope,
                                            bookingController = bookingController,
                                            resolvePatientName = resolvePatientName,
                                            onNavigateAppointments = onNavigateAppointments,
                                            onNavigateReceipt = onNavigateReceipt,
                                            onNavigateLabResults = onNavigateLabResults,
                                            onNavigatePrescriptions = onNavigatePrescriptions,
                                            onUnauthorized = onUnauthorized,
                                            onNotice = { infoMessage = it }
                                        )
                                    }
                                }
                            )
                        }
                    }
                    if (olderItems.isNotEmpty()) {
                        item {
                            Text(
                                text = "Trước đó",
                                fontSize = 13.sp,
                                fontWeight = FontWeight.Bold,
                                color = AuthTextMuted,
                                modifier = Modifier.padding(top = 4.dp)
                            )
                        }
                        items(olderItems, key = { it.id }) { notif ->
                            NotificationCard(
                                notification = notif,
                                busy = markingId == notif.id,
                                onOpen = {
                                    markItemRead(notif) {
                                        handleNotificationAction(
                                            notif = notif,
                                            scope = scope,
                                            bookingController = bookingController,
                                            resolvePatientName = resolvePatientName,
                                            onNavigateAppointments = onNavigateAppointments,
                                            onNavigateReceipt = onNavigateReceipt,
                                            onNavigateLabResults = onNavigateLabResults,
                                            onNavigatePrescriptions = onNavigatePrescriptions,
                                            onUnauthorized = onUnauthorized,
                                            onNotice = { infoMessage = it }
                                        )
                                    }
                                }
                            )
                        }
                    }
                }
            }
            }
        }
    }
}

private fun handleNotificationAction(
    notif: NotificationDto,
    scope: kotlinx.coroutines.CoroutineScope,
    bookingController: BookingController,
    resolvePatientName: (String?) -> String,
    onNavigateAppointments: () -> Unit,
    onNavigateReceipt: (String, String) -> Unit,
    onNavigateLabResults: (String?) -> Unit,
    onNavigatePrescriptions: (String?) -> Unit,
    onUnauthorized: () -> Unit,
    onNotice: (String) -> Unit
) {
    when (notif.kind.uppercase()) {
        "APPOINTMENT" -> onNavigateAppointments()
        "BILLING" -> {
            val chargeId = notif.payload?.chargeId
            if (chargeId.isNullOrBlank()) {
                onNavigateAppointments()
                return
            }
            scope.launch {
                when (val res = bookingController.getChargeDetail(chargeId)) {
                    is BookingOutcome.Success -> {
                        val recId = res.data.receiptId ?: res.data.latestPayment?.receiptId
                        if (!recId.isNullOrBlank()) {
                            onNavigateReceipt(recId, resolvePatientName(res.data.charge.patientId))
                        } else {
                            onNotice("Khoản thu hiện ở trạng thái ${res.data.charge.state}, chưa có biên nhận.")
                        }
                    }
                    is BookingOutcome.Failure -> {
                        if (res.httpStatus == 401) onUnauthorized()
                        else onNotice(res.message)
                    }
                }
            }
        }
        "DIAGNOSTIC" -> onNavigateLabResults(notif.payload?.orderId)
        "PHARMACY" -> onNavigatePrescriptions(notif.payload?.prescriptionId)
        else -> onNavigateAppointments()
    }
}

@Composable
private fun NotifFilterPill(label: String, selected: Boolean, onClick: () -> Unit) {
    Surface(
        shape = RoundedCornerShape(18.dp),
        color = if (selected) AuthBrandBlue else Color.White,
        border = if (selected) null else BorderStroke(1.dp, AuthBorderStroke),
        modifier = Modifier.clickable(onClick = onClick)
    ) {
        Text(
            text = label,
            fontSize = 13.sp,
            fontWeight = FontWeight.SemiBold,
            color = if (selected) Color.White else AuthTextDark,
            modifier = Modifier.padding(horizontal = 14.dp, vertical = 7.dp)
        )
    }
}

@Composable
private fun NotificationCard(
    notification: NotificationDto,
    busy: Boolean,
    onOpen: () -> Unit
) {
    val unread = notification.readAt.isNullOrBlank()
    val (icon: ImageVector, ctaLabel: String) = when (notification.kind.uppercase()) {
        "APPOINTMENT" -> Icons.Outlined.CalendarMonth to "Xem lịch khám →"
        "BILLING" -> Icons.AutoMirrored.Filled.ReceiptLong to "Xem biên nhận →"
        "DIAGNOSTIC" -> Icons.Outlined.Science to "Xem kết quả →"
        "PHARMACY" -> Icons.Outlined.Medication to "Xem đơn thuốc →"
        else -> Icons.Outlined.Notifications to "Xem chi tiết →"
    }

    Card(
        shape = RoundedCornerShape(16.dp),
        colors = CardDefaults.cardColors(containerColor = if (unread) UnreadCardBg else Color.White),
        border = BorderStroke(1.dp, if (unread) Color(0xFFD6E4FF) else AuthBorderStroke),
        modifier = Modifier
            .fillMaxWidth()
            .clickable(enabled = !busy, onClick = onOpen)
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(14.dp),
            verticalAlignment = Alignment.Top
        ) {
            Box(
                modifier = Modifier
                    .size(40.dp)
                    .clip(RoundedCornerShape(12.dp))
                    .background(if (unread) SoftBlueBg else Color(0xFFEDF0F5)),
                contentAlignment = Alignment.Center
            ) {
                Icon(
                    imageVector = icon,
                    contentDescription = null,
                    tint = if (unread) AuthBrandBlue else AuthTextMuted,
                    modifier = Modifier.size(20.dp)
                )
            }
            Spacer(modifier = Modifier.width(12.dp))
            Column(modifier = Modifier.weight(1f)) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text(
                        text = notification.title,
                        fontSize = 14.sp,
                        fontWeight = FontWeight.Bold,
                        color = AuthTextDark,
                        modifier = Modifier.weight(1f)
                    )
                    if (unread) {
                        Box(
                            modifier = Modifier
                                .size(8.dp)
                                .clip(CircleShape)
                                .background(AuthBrandBlue)
                        )
                    }
                }
                Spacer(modifier = Modifier.height(4.dp))
                Text(
                    text = notification.body,
                    fontSize = 13.sp,
                    color = AuthTextMuted,
                    lineHeight = 18.sp
                )
                Spacer(modifier = Modifier.height(8.dp))
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text(
                        text = formatInstantDateTime(notification.createdAt),
                        fontSize = 11.sp,
                        color = AuthTextMuted
                    )
                    Text(
                        text = if (busy) "Đang mở..." else ctaLabel,
                        fontSize = 12.sp,
                        fontWeight = FontWeight.SemiBold,
                        color = AuthBrandBlue
                    )
                }
            }
        }
    }
}
