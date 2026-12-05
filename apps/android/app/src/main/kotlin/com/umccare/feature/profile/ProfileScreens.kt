package com.umccare.feature.profile

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.CalendarMonth
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.Edit
import androidx.compose.material.icons.filled.KeyboardArrowDown
import androidx.compose.material.icons.filled.Lock
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material3.*
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.umccare.core.network.PatientDto
import com.umccare.feature.account.AuthBanner
import com.umccare.feature.account.AuthBorderStroke
import com.umccare.feature.account.AuthBrandBlue
import com.umccare.feature.account.AuthTextDark
import com.umccare.feature.account.AuthTextMuted
import com.umccare.feature.account.RequiredFieldLabel
import kotlinx.coroutines.launch
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneOffset
import java.time.format.DateTimeFormatter
import java.time.format.ResolverStyle

sealed interface ProfileFormMode {
    data object Create : ProfileFormMode
    data class Edit(val profile: PatientDto) : ProfileFormMode
}

private val SEX_OPTIONS = listOf(
    "MALE" to "Nam",
    "FEMALE" to "Nữ",
    "OTHER" to "Khác",
    "UNKNOWN" to "Chưa rõ"
)

private val RELATION_OPTIONS = listOf(
    "SELF" to "SELF · Bản thân",
    "OTHER" to "OTHER · Người thân"
)

private val ProfileScreenBg = Color(0xFFF4F7FA)
private val ProfileBackPillBg = Color(0xFFEBF2FD)
private val ProfileBorderSoft = Color(0xFFE2E8F0)

private val DISPLAY_DATE_FORMAT: DateTimeFormatter =
    DateTimeFormatter.ofPattern("dd/MM/uuuu").withResolverStyle(ResolverStyle.STRICT)
private val ISO_DATE_FORMAT: DateTimeFormatter =
    DateTimeFormatter.ofPattern("uuuu-MM-dd").withResolverStyle(ResolverStyle.STRICT)

internal fun relationLabel(relation: String): String =
    if (relation == "SELF") "Bản thân" else "Người thân"

internal fun sexLabel(sex: String?): String =
    SEX_OPTIONS.firstOrNull { it.first == sex }?.second ?: "Chưa rõ"

internal fun formatBirthDateForDisplay(iso: String): String {
    val trimmed = iso.trim()
    if (trimmed.isEmpty()) return ""
    return runCatching {
        LocalDate.parse(trimmed, ISO_DATE_FORMAT).format(DISPLAY_DATE_FORMAT)
    }.getOrDefault(trimmed)
}

internal fun normalizeBirthDateToIso(input: String): String? {
    val trimmed = input.trim()
    if (trimmed.isEmpty()) return null
    val parsed = runCatching { LocalDate.parse(trimmed, DISPLAY_DATE_FORMAT) }.getOrNull()
        ?: runCatching { LocalDate.parse(trimmed, ISO_DATE_FORMAT) }.getOrNull()
        ?: return null
    return parsed.format(ISO_DATE_FORMAT)
}

@Composable
private fun profileFieldColors() = OutlinedTextFieldDefaults.colors(
    focusedContainerColor = Color.White,
    unfocusedContainerColor = Color.White,
    disabledContainerColor = Color(0xFFF8FAFC),
    focusedBorderColor = AuthBrandBlue,
    unfocusedBorderColor = ProfileBorderSoft,
    disabledBorderColor = ProfileBorderSoft,
    focusedTextColor = AuthTextDark,
    unfocusedTextColor = AuthTextDark,
    disabledTextColor = AuthTextDark
)

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun PatientProfilesScreen(
    profiles: List<PatientDto>,
    selectedPatientId: String?,
    loading: Boolean,
    errorMessage: String?,
    onRefresh: () -> Unit,
    onSelectProfile: (String) -> Unit,
    onCreateClick: () -> Unit,
    onEditClick: (PatientDto) -> Unit
) {
    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(Color(0xFFF8FAFC))
            .statusBarsPadding()
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .background(Color.White)
                .padding(horizontal = 20.dp, vertical = 14.dp),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Column {
                Text(
                    text = "Hồ sơ bệnh nhân",
                    fontSize = 20.sp,
                    fontWeight = FontWeight.Bold,
                    color = AuthTextDark
                )
                Text(
                    text = "Chọn hồ sơ để xem lịch khám và viện phí",
                    fontSize = 12.sp,
                    color = AuthTextMuted
                )
            }
            IconButton(onClick = onRefresh, enabled = !loading) {
                Icon(Icons.Default.Refresh, contentDescription = "Tải lại", tint = AuthBrandBlue)
            }
        }

        HorizontalDivider(color = AuthBorderStroke)

        PullToRefreshBox(
            isRefreshing = loading,
            onRefresh = onRefresh,
            modifier = Modifier
                .weight(1f)
                .fillMaxWidth()
        ) {
            Column(
                modifier = Modifier
                    .fillMaxSize()
                    .padding(horizontal = 16.dp, vertical = 14.dp)
            ) {
                errorMessage?.let { err ->
                    AuthBanner(message = err, isError = true)
                }

                when {
                    loading && profiles.isEmpty() -> {
                        Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                            CircularProgressIndicator(color = AuthBrandBlue)
                        }
                    }

                    profiles.isEmpty() -> {
                        Column(
                            modifier = Modifier
                                .fillMaxSize()
                                .verticalScroll(rememberScrollState()),
                            verticalArrangement = Arrangement.Top
                        ) {
                            Card(
                                shape = RoundedCornerShape(16.dp),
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
                                        fontSize = 16.sp,
                                        fontWeight = FontWeight.Bold,
                                        color = AuthTextDark
                                    )
                                    Spacer(modifier = Modifier.height(6.dp))
                                    Text(
                                        text = "Tạo hồ sơ cho bản thân hoặc người thân để bắt đầu đặt lịch và theo dõi viện phí.",
                                        fontSize = 13.sp,
                                        color = AuthTextMuted,
                                        textAlign = TextAlign.Center
                                    )
                                }
                            }
                        }
                    }

                    else -> {
                        LazyColumn(
                            verticalArrangement = Arrangement.spacedBy(12.dp),
                            modifier = Modifier.fillMaxSize()
                        ) {
                            items(profiles, key = { it.id }) { profile ->
                                val selected = profile.id == selectedPatientId
                                ProfileCard(
                                    profile = profile,
                                    selected = selected,
                                    onSelect = { onSelectProfile(profile.id) },
                                    onEdit = { onEditClick(profile) }
                                )
                            }
                        }
                    }
                }
            }
        }

        Column(
            modifier = Modifier
                .fillMaxWidth()
                .background(Color.White)
                .padding(horizontal = 16.dp, vertical = 12.dp),
            horizontalAlignment = Alignment.CenterHorizontally
        ) {
            Button(
                onClick = onCreateClick,
                shape = RoundedCornerShape(12.dp),
                colors = ButtonDefaults.buttonColors(containerColor = AuthBrandBlue),
                modifier = Modifier
                    .fillMaxWidth()
                    .height(48.dp)
            ) {
                Icon(Icons.Default.Add, contentDescription = null, modifier = Modifier.size(18.dp))
                Spacer(modifier = Modifier.width(6.dp))
                Text("Thêm hồ sơ mới", fontWeight = FontWeight.SemiBold)
            }
            Spacer(modifier = Modifier.height(8.dp))
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(
                    imageVector = Icons.Default.Lock,
                    contentDescription = null,
                    tint = AuthTextMuted,
                    modifier = Modifier.size(13.dp)
                )
                Spacer(modifier = Modifier.width(4.dp))
                Text(
                    text = "Chỉ hiển thị hồ sơ thuộc tài khoản của bạn",
                    fontSize = 11.sp,
                    color = AuthTextMuted
                )
            }
        }
    }
}

@Composable
private fun ProfileCard(
    profile: PatientDto,
    selected: Boolean,
    onSelect: () -> Unit,
    onEdit: () -> Unit
) {
    Card(
        shape = RoundedCornerShape(16.dp),
        colors = CardDefaults.cardColors(containerColor = Color.White),
        border = BorderStroke(if (selected) 2.dp else 1.dp, if (selected) AuthBrandBlue else AuthBorderStroke),
        modifier = Modifier
            .fillMaxWidth()
            .clickable(onClick = onSelect)
    ) {
        Column(modifier = Modifier.padding(16.dp)) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    modifier = Modifier.weight(1f)
                ) {
                    Text(
                        text = profile.fullName,
                        fontSize = 16.sp,
                        fontWeight = FontWeight.Bold,
                        color = AuthTextDark
                    )
                    Spacer(modifier = Modifier.width(8.dp))
                    Surface(
                        color = if (profile.relation == "SELF") Color(0xFFEFF6FF) else Color(0xFFF1F5F9),
                        shape = RoundedCornerShape(10.dp)
                    ) {
                        Text(
                            text = relationLabel(profile.relation),
                            fontSize = 11.sp,
                            fontWeight = FontWeight.SemiBold,
                            color = if (profile.relation == "SELF") AuthBrandBlue else AuthTextMuted,
                            modifier = Modifier.padding(horizontal = 8.dp, vertical = 3.dp)
                        )
                    }
                }
                TextButton(
                    onClick = onEdit,
                    contentPadding = PaddingValues(horizontal = 8.dp, vertical = 0.dp)
                ) {
                    Icon(Icons.Default.Edit, contentDescription = null, modifier = Modifier.size(16.dp))
                    Spacer(modifier = Modifier.width(4.dp))
                    Text("Sửa", fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
                }
            }

            Spacer(modifier = Modifier.height(6.dp))
            Text(
                text = "Ngày sinh: ${profile.birthDate} · Giới tính: ${sexLabel(profile.sex)}",
                fontSize = 13.sp,
                color = AuthTextMuted
            )
            profile.bhytSelfDeclared?.takeIf { it.isNotBlank() }?.let { bhyt ->
                Text(text = "BHYT: $bhyt", fontSize = 12.sp, color = AuthTextMuted)
            }
            profile.contactPhone?.takeIf { it.isNotBlank() }?.let { phone ->
                Text(text = "SĐT liên hệ: $phone", fontSize = 12.sp, color = AuthTextMuted)
            }

            if (selected) {
                Spacer(modifier = Modifier.height(8.dp))
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Icon(
                        imageVector = Icons.Default.CheckCircle,
                        contentDescription = null,
                        tint = AuthBrandBlue,
                        modifier = Modifier.size(15.dp)
                    )
                    Spacer(modifier = Modifier.width(4.dp))
                    Text(
                        text = "Đang chọn làm hồ sơ mặc định",
                        fontSize = 12.sp,
                        fontWeight = FontWeight.SemiBold,
                        color = AuthBrandBlue
                    )
                }
            }
        }
    }
}

@Composable
private fun OptionalFieldLabel(label: String) {
    Row(
        verticalAlignment = Alignment.CenterVertically,
        modifier = Modifier.padding(bottom = 8.dp)
    ) {
        Text(
            text = label,
            fontSize = 13.sp,
            fontWeight = FontWeight.SemiBold,
            color = AuthTextDark
        )
        Text(
            text = " · tùy chọn",
            fontSize = 12.sp,
            color = AuthTextMuted
        )
    }
}

@Composable
private fun ProfileDropdownField(
    displayText: String,
    enabled: Boolean = true,
    options: List<Pair<String, String>>,
    onSelect: (String) -> Unit
) {
    var expanded by remember { mutableStateOf(false) }
    Box(modifier = Modifier.fillMaxWidth()) {
        Surface(
            shape = RoundedCornerShape(12.dp),
            color = if (enabled) Color.White else Color(0xFFF8FAFC),
            border = BorderStroke(1.dp, ProfileBorderSoft),
            modifier = Modifier
                .fillMaxWidth()
                .defaultMinSize(minHeight = 52.dp)
                .then(if (enabled) Modifier.clickable { expanded = true } else Modifier)
        ) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 16.dp, vertical = 14.dp),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text(
                    text = displayText,
                    fontSize = 15.sp,
                    color = AuthTextDark
                )
                if (enabled) {
                    Icon(
                        imageVector = Icons.Default.KeyboardArrowDown,
                        contentDescription = "Chọn",
                        tint = AuthTextMuted,
                        modifier = Modifier.size(20.dp)
                    )
                }
            }
        }
        if (enabled) {
            DropdownMenu(
                expanded = expanded,
                onDismissRequest = { expanded = false },
                modifier = Modifier.background(Color.White)
            ) {
                options.forEach { (value, label) ->
                    DropdownMenuItem(
                        text = { Text(label, color = AuthTextDark, fontSize = 14.sp) },
                        onClick = {
                            expanded = false
                            onSelect(value)
                        }
                    )
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun PatientProfileFormScreen(
    mode: ProfileFormMode,
    patientController: PatientController,
    onBack: () -> Unit,
    onSaved: (PatientDto) -> Unit,
    onReloadConflict: suspend (String) -> PatientDto?
) {
    val editing = (mode as? ProfileFormMode.Edit)?.profile
    val scope = rememberCoroutineScope()

    var currentEditing by remember(editing?.id) { mutableStateOf(editing) }
    var relation by remember(editing?.id) { mutableStateOf(editing?.relation ?: "SELF") }
    var fullName by remember(editing?.id) { mutableStateOf(editing?.fullName ?: "") }
    var birthDate by remember(editing?.id) {
        mutableStateOf(formatBirthDateForDisplay(editing?.birthDate ?: ""))
    }
    var sex by remember(editing?.id) { mutableStateOf(editing?.sex ?: "UNKNOWN") }
    var bhyt by remember(editing?.id) { mutableStateOf(editing?.bhytSelfDeclared ?: "") }
    var contactPhone by remember(editing?.id) { mutableStateOf(editing?.contactPhone ?: "") }
    var address by remember(editing?.id) { mutableStateOf(editing?.address ?: "") }

    var saving by remember { mutableStateOf(false) }
    var errorMessage by remember { mutableStateOf<String?>(null) }
    var conflictDetected by remember { mutableStateOf(false) }
    var showDiscardDialog by remember { mutableStateOf(false) }
    var showDatePicker by remember { mutableStateOf(false) }

    val isDirty = remember(currentEditing, relation, fullName, birthDate, sex, bhyt, contactPhone, address) {
        val base = currentEditing
        if (base == null) {
            fullName.isNotBlank() || birthDate.isNotBlank() || bhyt.isNotBlank() ||
                contactPhone.isNotBlank() || address.isNotBlank()
        } else {
            fullName != base.fullName ||
                birthDate != formatBirthDateForDisplay(base.birthDate) ||
                sex != (base.sex ?: "UNKNOWN") ||
                bhyt != (base.bhytSelfDeclared ?: "") ||
                contactPhone != (base.contactPhone ?: "") ||
                address != (base.address ?: "")
        }
    }

    val handleBack: () -> Unit = {
        if (!saving) {
            if (isDirty) showDiscardDialog = true else onBack()
        }
    }

    BackHandler(onBack = handleBack)

    if (showDiscardDialog) {
        AlertDialog(
            onDismissRequest = { showDiscardDialog = false },
            title = { Text("Thay đổi chưa được lưu") },
            text = { Text("Các thông tin bạn vừa nhập sẽ bị mất nếu rời khỏi màn hình này.") },
            confirmButton = {
                TextButton(onClick = {
                    showDiscardDialog = false
                    onBack()
                }) {
                    Text("Rời đi", color = Color(0xFFD32F2F))
                }
            },
            dismissButton = {
                TextButton(onClick = { showDiscardDialog = false }) {
                    Text("Ở lại")
                }
            }
        )
    }

    if (showDatePicker) {
        val initialMillis = remember(birthDate) {
            normalizeBirthDateToIso(birthDate)
                ?.let { iso ->
                    runCatching {
                        LocalDate.parse(iso, ISO_DATE_FORMAT)
                            .atStartOfDay(ZoneOffset.UTC)
                            .toInstant()
                            .toEpochMilli()
                    }.getOrNull()
                }
        }
        val datePickerState = rememberDatePickerState(initialSelectedDateMillis = initialMillis)
        DatePickerDialog(
            onDismissRequest = { showDatePicker = false },
            confirmButton = {
                TextButton(onClick = {
                    datePickerState.selectedDateMillis?.let { millis ->
                        val picked = Instant.ofEpochMilli(millis).atOffset(ZoneOffset.UTC).toLocalDate()
                        birthDate = picked.format(DISPLAY_DATE_FORMAT)
                    }
                    showDatePicker = false
                }) {
                    Text("Chọn", color = AuthBrandBlue, fontWeight = FontWeight.SemiBold)
                }
            },
            dismissButton = {
                TextButton(onClick = { showDatePicker = false }) {
                    Text("Hủy", color = AuthTextMuted)
                }
            }
        ) {
            DatePicker(state = datePickerState)
        }
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(ProfileScreenBg)
            .statusBarsPadding()
            .navigationBarsPadding()
    ) {
        // Header pill "← Quay lại" + centered title matching Figma Android UI
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 16.dp, vertical = 14.dp)
        ) {
            Surface(
                color = ProfileBackPillBg,
                shape = RoundedCornerShape(12.dp),
                modifier = Modifier
                    .align(Alignment.CenterStart)
                    .defaultMinSize(minHeight = 40.dp)
                    .clickable(enabled = !saving, onClick = handleBack)
            ) {
                Row(
                    modifier = Modifier.padding(horizontal = 12.dp, vertical = 9.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Icon(
                        imageVector = Icons.AutoMirrored.Filled.ArrowBack,
                        contentDescription = "Quay lại",
                        tint = AuthTextDark,
                        modifier = Modifier.size(16.dp)
                    )
                    Spacer(modifier = Modifier.width(6.dp))
                    Text(
                        text = "Quay lại",
                        fontSize = 13.sp,
                        fontWeight = FontWeight.SemiBold,
                        color = AuthTextDark
                    )
                }
            }
            Text(
                text = if (currentEditing == null) "Thêm hồ sơ" else "Sửa hồ sơ",
                fontSize = 20.sp,
                fontWeight = FontWeight.Bold,
                color = AuthTextDark,
                modifier = Modifier.align(Alignment.Center)
            )
        }

        Column(
            modifier = Modifier
                .weight(1f)
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 20.dp, vertical = 6.dp)
        ) {
            errorMessage?.let { err ->
                AuthBanner(message = err, isError = true)
                if (conflictDetected && currentEditing != null) {
                    OutlinedButton(
                        onClick = {
                            scope.launch {
                                val latest = onReloadConflict(currentEditing!!.id)
                                if (latest != null) {
                                    currentEditing = latest
                                    fullName = latest.fullName
                                    birthDate = formatBirthDateForDisplay(latest.birthDate)
                                    sex = latest.sex ?: "UNKNOWN"
                                    bhyt = latest.bhytSelfDeclared ?: ""
                                    contactPhone = latest.contactPhone ?: ""
                                    address = latest.address ?: ""
                                    conflictDetected = false
                                    errorMessage = null
                                }
                            }
                        },
                        shape = RoundedCornerShape(12.dp),
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(bottom = 12.dp)
                    ) {
                        Text("Tải bản mới nhất (ghi đè bản nháp)")
                    }
                }
            }

            RequiredFieldLabel("Quan hệ")
            ProfileDropdownField(
                displayText = if (relation == "SELF") "SELF · Bản thân" else "OTHER · Người thân",
                enabled = currentEditing == null,
                options = RELATION_OPTIONS,
                onSelect = { relation = it }
            )
            Spacer(modifier = Modifier.height(16.dp))

            RequiredFieldLabel("Họ và tên")
            OutlinedTextField(
                value = fullName,
                onValueChange = { fullName = it },
                placeholder = { Text("Nguyễn Hoàng Nam", color = Color(0xFFA0AEC0)) },
                singleLine = true,
                shape = RoundedCornerShape(12.dp),
                colors = profileFieldColors(),
                modifier = Modifier.fillMaxWidth()
            )
            Spacer(modifier = Modifier.height(16.dp))

            RequiredFieldLabel("Ngày sinh")
            OutlinedTextField(
                value = birthDate,
                onValueChange = { birthDate = it },
                placeholder = { Text("12/03/2010", color = Color(0xFFA0AEC0)) },
                trailingIcon = {
                    IconButton(onClick = { showDatePicker = true }) {
                        Icon(
                            imageVector = Icons.Default.CalendarMonth,
                            contentDescription = "Chọn ngày sinh",
                            tint = AuthBrandBlue
                        )
                    }
                },
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                singleLine = true,
                shape = RoundedCornerShape(12.dp),
                colors = profileFieldColors(),
                modifier = Modifier.fillMaxWidth()
            )
            Spacer(modifier = Modifier.height(16.dp))

            OptionalFieldLabel("Giới tính")
            ProfileDropdownField(
                displayText = sexLabel(sex),
                options = SEX_OPTIONS,
                onSelect = { sex = it }
            )
            Spacer(modifier = Modifier.height(20.dp))

            Text(
                text = "THÔNG TIN BỔ SUNG · TÙY CHỌN",
                fontSize = 11.sp,
                fontWeight = FontWeight.Bold,
                letterSpacing = 0.6.sp,
                color = AuthTextMuted,
                modifier = Modifier.padding(bottom = 12.dp)
            )

            OptionalFieldLabel("BHYT tự khai")
            OutlinedTextField(
                value = bhyt,
                onValueChange = { bhyt = it },
                placeholder = { Text("Chưa khai báo", color = Color(0xFFA0AEC0)) },
                singleLine = true,
                shape = RoundedCornerShape(12.dp),
                colors = profileFieldColors(),
                modifier = Modifier.fillMaxWidth()
            )
            Spacer(modifier = Modifier.height(16.dp))

            OptionalFieldLabel("Số điện thoại liên hệ")
            OutlinedTextField(
                value = contactPhone,
                onValueChange = { contactPhone = it },
                placeholder = { Text("0912345678", color = Color(0xFFA0AEC0)) },
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Phone),
                singleLine = true,
                shape = RoundedCornerShape(12.dp),
                colors = profileFieldColors(),
                modifier = Modifier.fillMaxWidth()
            )
            Spacer(modifier = Modifier.height(16.dp))

            OptionalFieldLabel("Địa chỉ")
            OutlinedTextField(
                value = address,
                onValueChange = { address = it },
                placeholder = { Text("Quận 1, TP.HCM", color = Color(0xFFA0AEC0)) },
                maxLines = 2,
                shape = RoundedCornerShape(12.dp),
                colors = profileFieldColors(),
                modifier = Modifier.fillMaxWidth()
            )

            Spacer(modifier = Modifier.height(16.dp))
            Text(
                text = if (currentEditing == null) {
                    "Không hỗ trợ xóa hồ sơ"
                } else {
                    "Phiên bản ${currentEditing!!.version} · Không hỗ trợ xóa hồ sơ"
                },
                fontSize = 12.sp,
                color = AuthTextMuted
            )
            Spacer(modifier = Modifier.height(16.dp))

            Button(
                onClick = {
                    val isoBirthDate = normalizeBirthDateToIso(birthDate)
                    if (isoBirthDate == null) {
                        errorMessage = "Ngày sinh không hợp lệ. Vui lòng chọn trên lịch hoặc nhập theo dạng dd/MM/yyyy."
                        return@Button
                    }
                    saving = true
                    errorMessage = null
                    conflictDetected = false
                    scope.launch {
                        val res = if (currentEditing == null) {
                            patientController.createProfile(
                                relation = relation,
                                fullName = fullName,
                                birthDate = isoBirthDate,
                                sex = sex,
                                bhytSelfDeclared = bhyt,
                                contactPhone = contactPhone,
                                address = address
                            )
                        } else {
                            patientController.updateProfile(
                                patientId = currentEditing!!.id,
                                expectedVersion = currentEditing!!.version,
                                fullName = fullName,
                                birthDate = isoBirthDate,
                                sex = sex,
                                bhytSelfDeclared = bhyt,
                                contactPhone = contactPhone,
                                address = address
                            )
                        }
                        when (res) {
                            is PatientOutcome.Success -> onSaved(res.data)
                            is PatientOutcome.Failure -> {
                                errorMessage = res.message
                                conflictDetected = res.errorCode == "STATE_CONFLICT" || res.httpStatus == 409
                            }
                        }
                        saving = false
                    }
                },
                enabled = !saving && fullName.isNotBlank() && birthDate.isNotBlank(),
                shape = RoundedCornerShape(12.dp),
                colors = ButtonDefaults.buttonColors(containerColor = AuthBrandBlue),
                modifier = Modifier
                    .fillMaxWidth()
                    .height(50.dp)
            ) {
                if (saving) {
                    CircularProgressIndicator(color = Color.White, modifier = Modifier.size(22.dp), strokeWidth = 2.dp)
                } else {
                    Text(
                        text = if (currentEditing == null) "Tạo hồ sơ" else "Lưu thay đổi",
                        fontWeight = FontWeight.SemiBold,
                        color = Color.White
                    )
                }
            }
            Spacer(modifier = Modifier.height(20.dp))
        }
    }
}
