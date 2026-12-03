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
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.Edit
import androidx.compose.material.icons.filled.Lock
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material3.*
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
import com.umccare.feature.account.authTextFieldColors
import kotlinx.coroutines.launch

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

internal fun relationLabel(relation: String): String =
    if (relation == "SELF") "Bản thân" else "Người thân"

internal fun sexLabel(sex: String?): String =
    SEX_OPTIONS.firstOrNull { it.first == sex }?.second ?: "Chưa rõ"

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

        Column(
            modifier = Modifier
                .weight(1f)
                .fillMaxWidth()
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
    var birthDate by remember(editing?.id) { mutableStateOf(editing?.birthDate ?: "") }
    var sex by remember(editing?.id) { mutableStateOf(editing?.sex ?: "UNKNOWN") }
    var bhyt by remember(editing?.id) { mutableStateOf(editing?.bhytSelfDeclared ?: "") }
    var contactPhone by remember(editing?.id) { mutableStateOf(editing?.contactPhone ?: "") }
    var address by remember(editing?.id) { mutableStateOf(editing?.address ?: "") }

    var saving by remember { mutableStateOf(false) }
    var errorMessage by remember { mutableStateOf<String?>(null) }
    var conflictDetected by remember { mutableStateOf(false) }
    var showDiscardDialog by remember { mutableStateOf(false) }

    val isDirty = remember(currentEditing, relation, fullName, birthDate, sex, bhyt, contactPhone, address) {
        val base = currentEditing
        if (base == null) {
            fullName.isNotBlank() || birthDate.isNotBlank() || bhyt.isNotBlank() ||
                contactPhone.isNotBlank() || address.isNotBlank()
        } else {
            fullName != base.fullName ||
                birthDate != base.birthDate ||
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

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(Color.White)
            .statusBarsPadding()
            .navigationBarsPadding()
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 8.dp, vertical = 10.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            IconButton(onClick = handleBack, enabled = !saving) {
                Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Quay lại", tint = AuthTextDark)
            }
            Text(
                text = if (currentEditing == null) "Thêm hồ sơ bệnh nhân" else "Sửa hồ sơ bệnh nhân",
                fontSize = 18.sp,
                fontWeight = FontWeight.Bold,
                color = AuthTextDark
            )
        }
        HorizontalDivider(color = AuthBorderStroke)

        Column(
            modifier = Modifier
                .weight(1f)
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 20.dp, vertical = 16.dp)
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
                                    birthDate = latest.birthDate
                                    sex = latest.sex ?: "UNKNOWN"
                                    bhyt = latest.bhytSelfDeclared ?: ""
                                    contactPhone = latest.contactPhone ?: ""
                                    address = latest.address ?: ""
                                    conflictDetected = false
                                    errorMessage = null
                                }
                            }
                        },
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(bottom = 12.dp)
                    ) {
                        Text("Tải bản mới nhất (ghi đè bản nháp)")
                    }
                }
            }

            if (currentEditing == null) {
                RequiredFieldLabel("Quan hệ")
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    listOf("SELF" to "Bản thân", "OTHER" to "Người thân").forEach { (value, label) ->
                        FilterChip(
                            selected = relation == value,
                            onClick = { relation = value },
                            label = { Text(label) }
                        )
                    }
                }
                Spacer(modifier = Modifier.height(14.dp))
            } else {
                Text(
                    text = "Quan hệ: ${relationLabel(currentEditing!!.relation)} · Phiên bản ${currentEditing!!.version}",
                    fontSize = 12.sp,
                    color = AuthTextMuted,
                    modifier = Modifier.padding(bottom = 14.dp)
                )
            }

            RequiredFieldLabel("Họ và tên")
            OutlinedTextField(
                value = fullName,
                onValueChange = { fullName = it },
                placeholder = { Text("Nguyễn Hoàng Nam", color = Color(0xFFA0AEC0)) },
                singleLine = true,
                shape = RoundedCornerShape(12.dp),
                colors = authTextFieldColors(),
                modifier = Modifier.fillMaxWidth()
            )
            Spacer(modifier = Modifier.height(14.dp))

            RequiredFieldLabel("Ngày sinh (YYYY-MM-DD)")
            OutlinedTextField(
                value = birthDate,
                onValueChange = { birthDate = it },
                placeholder = { Text("1995-08-20", color = Color(0xFFA0AEC0)) },
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Ascii),
                singleLine = true,
                shape = RoundedCornerShape(12.dp),
                colors = authTextFieldColors(),
                modifier = Modifier.fillMaxWidth()
            )
            Spacer(modifier = Modifier.height(14.dp))

            Text(
                text = "Giới tính",
                fontSize = 13.sp,
                fontWeight = FontWeight.SemiBold,
                color = AuthTextDark,
                modifier = Modifier.padding(bottom = 6.dp)
            )
            Row(
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                modifier = Modifier.fillMaxWidth()
            ) {
                SEX_OPTIONS.forEach { (code, label) ->
                    FilterChip(
                        selected = sex == code,
                        onClick = { sex = code },
                        label = { Text(label, fontSize = 12.sp) }
                    )
                }
            }
            Spacer(modifier = Modifier.height(14.dp))

            Text(
                text = "Số BHYT tự khai",
                fontSize = 13.sp,
                fontWeight = FontWeight.SemiBold,
                color = AuthTextDark,
                modifier = Modifier.padding(bottom = 8.dp)
            )
            OutlinedTextField(
                value = bhyt,
                onValueChange = { bhyt = it },
                placeholder = { Text("DN479...", color = Color(0xFFA0AEC0)) },
                singleLine = true,
                shape = RoundedCornerShape(12.dp),
                colors = authTextFieldColors(),
                modifier = Modifier.fillMaxWidth()
            )
            Spacer(modifier = Modifier.height(14.dp))

            Text(
                text = "Số điện thoại liên hệ",
                fontSize = 13.sp,
                fontWeight = FontWeight.SemiBold,
                color = AuthTextDark,
                modifier = Modifier.padding(bottom = 8.dp)
            )
            OutlinedTextField(
                value = contactPhone,
                onValueChange = { contactPhone = it },
                placeholder = { Text("0912345678", color = Color(0xFFA0AEC0)) },
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Phone),
                singleLine = true,
                shape = RoundedCornerShape(12.dp),
                colors = authTextFieldColors(),
                modifier = Modifier.fillMaxWidth()
            )
            Spacer(modifier = Modifier.height(14.dp))

            Text(
                text = "Địa chỉ",
                fontSize = 13.sp,
                fontWeight = FontWeight.SemiBold,
                color = AuthTextDark,
                modifier = Modifier.padding(bottom = 8.dp)
            )
            OutlinedTextField(
                value = address,
                onValueChange = { address = it },
                placeholder = { Text("Quận 1, TP.HCM", color = Color(0xFFA0AEC0)) },
                singleLine = true,
                shape = RoundedCornerShape(12.dp),
                colors = authTextFieldColors(),
                modifier = Modifier.fillMaxWidth()
            )

            Spacer(modifier = Modifier.height(22.dp))

            Button(
                onClick = {
                    saving = true
                    errorMessage = null
                    conflictDetected = false
                    scope.launch {
                        val res = if (currentEditing == null) {
                            patientController.createProfile(
                                relation = relation,
                                fullName = fullName,
                                birthDate = birthDate,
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
                                birthDate = birthDate,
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
        }
    }
}
