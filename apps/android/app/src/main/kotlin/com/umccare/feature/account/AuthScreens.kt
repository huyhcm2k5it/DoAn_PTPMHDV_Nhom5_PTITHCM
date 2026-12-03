package com.umccare.feature.account

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.Email
import androidx.compose.material.icons.filled.Lock
import androidx.compose.material.icons.filled.Phone
import androidx.compose.material.icons.filled.Pin
import androidx.compose.material.icons.filled.Visibility
import androidx.compose.material.icons.filled.VisibilityOff
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

@Composable
fun RegisterScreen(
    authController: AuthController,
    onBackToLogin: () -> Unit,
    onRegistered: (phone: String, email: String) -> Unit
) {
    val scope = rememberCoroutineScope()
    var phone by remember { mutableStateOf("") }
    var email by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var confirmPassword by remember { mutableStateOf("") }
    var showPassword by remember { mutableStateOf(false) }
    var loading by remember { mutableStateOf(false) }
    var errorMessage by remember { mutableStateOf<String?>(null) }

    AuthScreenScaffold(
        title = "Bắt đầu cùng HQH CARE",
        subtitle = "Tạo tài khoản bệnh nhân bằng số điện thoại và email nhận mã OTP.",
        onBack = onBackToLogin
    ) {
        errorMessage?.let { AuthBanner(it, isError = true) }

        RequiredFieldLabel("Số điện thoại")
        OutlinedTextField(
            value = phone,
            onValueChange = { phone = it },
            placeholder = { Text("0912345678", color = Color(0xFFA0AEC0)) },
            leadingIcon = { Icon(Icons.Default.Phone, contentDescription = null, tint = AuthTextMuted) },
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Phone),
            singleLine = true,
            shape = RoundedCornerShape(12.dp),
            colors = authTextFieldColors(),
            modifier = Modifier.fillMaxWidth()
        )

        Spacer(modifier = Modifier.height(14.dp))

        RequiredFieldLabel("Email nhận OTP")
        OutlinedTextField(
            value = email,
            onValueChange = { email = it },
            placeholder = { Text("benhnhan@example.com", color = Color(0xFFA0AEC0)) },
            leadingIcon = { Icon(Icons.Default.Email, contentDescription = null, tint = AuthTextMuted) },
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email),
            singleLine = true,
            shape = RoundedCornerShape(12.dp),
            colors = authTextFieldColors(),
            modifier = Modifier.fillMaxWidth()
        )

        Spacer(modifier = Modifier.height(14.dp))

        RequiredFieldLabel("Mật khẩu (8–128 ký tự)")
        OutlinedTextField(
            value = password,
            onValueChange = { password = it },
            placeholder = { Text("••••••••", color = Color(0xFFA0AEC0)) },
            leadingIcon = { Icon(Icons.Default.Lock, contentDescription = null, tint = AuthTextMuted) },
            trailingIcon = {
                IconButton(onClick = { showPassword = !showPassword }) {
                    Icon(
                        imageVector = if (showPassword) Icons.Default.Visibility else Icons.Default.VisibilityOff,
                        contentDescription = if (showPassword) "Ẩn mật khẩu" else "Hiện mật khẩu",
                        tint = AuthTextMuted
                    )
                }
            },
            visualTransformation = if (showPassword) VisualTransformation.None else PasswordVisualTransformation(),
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password),
            singleLine = true,
            shape = RoundedCornerShape(12.dp),
            colors = authTextFieldColors(),
            modifier = Modifier.fillMaxWidth()
        )

        Spacer(modifier = Modifier.height(14.dp))

        RequiredFieldLabel("Nhập lại mật khẩu")
        OutlinedTextField(
            value = confirmPassword,
            onValueChange = { confirmPassword = it },
            placeholder = { Text("••••••••", color = Color(0xFFA0AEC0)) },
            leadingIcon = { Icon(Icons.Default.Lock, contentDescription = null, tint = AuthTextMuted) },
            visualTransformation = if (showPassword) VisualTransformation.None else PasswordVisualTransformation(),
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password),
            singleLine = true,
            shape = RoundedCornerShape(12.dp),
            colors = authTextFieldColors(),
            modifier = Modifier.fillMaxWidth()
        )

        Spacer(modifier = Modifier.height(22.dp))

        PrimaryAuthButton(
            text = "Đăng ký tài khoản",
            loading = loading,
            enabled = phone.isNotBlank() && email.isNotBlank() && password.isNotBlank() && confirmPassword.isNotBlank(),
            onClick = {
                if (password != confirmPassword) {
                    errorMessage = "Mật khẩu nhập lại không khớp."
                    return@PrimaryAuthButton
                }
                loading = true
                errorMessage = null
                scope.launch {
                    when (val res = authController.register(phone, email, password)) {
                        is AuthOutcome.Success -> onRegistered(AuthController.normalizePhone(phone), email.trim())
                        is AuthOutcome.Failure -> errorMessage = res.message
                    }
                    loading = false
                }
            }
        )

        Spacer(modifier = Modifier.height(16.dp))

        TextButton(onClick = onBackToLogin, enabled = !loading) {
            Text("Đã có tài khoản? Đăng nhập", color = AuthBrandBlue, fontWeight = FontWeight.SemiBold)
        }
    }
}

@Composable
fun OtpVerifyScreen(
    authController: AuthController,
    phone: String,
    email: String,
    onBackToRegister: () -> Unit,
    onVerified: () -> Unit
) {
    OtpVerificationForm(
        authController = authController,
        title = "Xác thực OTP",
        subtitle = "Nhập mã OTP 6 chữ số đã gửi tới email $email để kích hoạt tài khoản.",
        phone = phone,
        purpose = "REGISTER",
        initialSeconds = 60,
        backLabel = "Quay lại sửa email",
        onBack = onBackToRegister,
        onVerified = { _ -> onVerified() }
    )
}

@Composable
fun ForgotPasswordScreen(
    authController: AuthController,
    onBackToLogin: () -> Unit,
    onRequested: (phone: String, retryAfterSeconds: Int) -> Unit
) {
    val scope = rememberCoroutineScope()
    var phone by remember { mutableStateOf("") }
    var loading by remember { mutableStateOf(false) }
    var errorMessage by remember { mutableStateOf<String?>(null) }

    AuthScreenScaffold(
        title = "Quên mật khẩu",
        subtitle = "Nhập số điện thoại đã đăng ký. Nếu tài khoản hợp lệ, mã OTP đặt lại mật khẩu sẽ được gửi về email liên kết.",
        onBack = onBackToLogin
    ) {
        errorMessage?.let { AuthBanner(it, isError = true) }

        RequiredFieldLabel("Số điện thoại")
        OutlinedTextField(
            value = phone,
            onValueChange = { phone = it },
            placeholder = { Text("0912345678", color = Color(0xFFA0AEC0)) },
            leadingIcon = { Icon(Icons.Default.Phone, contentDescription = null, tint = AuthTextMuted) },
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Phone),
            singleLine = true,
            shape = RoundedCornerShape(12.dp),
            colors = authTextFieldColors(),
            modifier = Modifier.fillMaxWidth()
        )

        Spacer(modifier = Modifier.height(22.dp))

        PrimaryAuthButton(
            text = "Gửi yêu cầu OTP",
            loading = loading,
            enabled = phone.isNotBlank(),
            onClick = {
                loading = true
                errorMessage = null
                scope.launch {
                    when (val res = authController.forgotPassword(phone)) {
                        is AuthOutcome.Success ->
                            onRequested(AuthController.normalizePhone(phone), res.data.retryAfterSeconds.coerceAtLeast(0))
                        is AuthOutcome.Failure -> errorMessage = res.message
                    }
                    loading = false
                }
            }
        )
    }
}

@Composable
fun RecoveryOtpScreen(
    authController: AuthController,
    phone: String,
    initialCooldownSeconds: Int,
    initialError: String? = null,
    onBack: () -> Unit,
    onOtpVerified: (otpCode: String) -> Unit
) {
    OtpVerificationForm(
        authController = authController,
        title = "Nhập mã khôi phục",
        subtitle = "Nếu số $phone có tài khoản hợp lệ, mã OTP 6 chữ số đã được gửi tới email đăng ký.",
        phone = phone,
        purpose = "RESET",
        initialSeconds = initialCooldownSeconds,
        initialError = initialError,
        backLabel = "Quay lại nhập số điện thoại",
        onBack = onBack,
        onVerified = onOtpVerified
    )
}

@Composable
fun ResetPasswordScreen(
    authController: AuthController,
    phone: String,
    otpCode: String,
    onOtpInvalidated: (errorMessage: String) -> Unit,
    onDoneToLogin: () -> Unit
) {
    val scope = rememberCoroutineScope()
    var newPassword by remember { mutableStateOf("") }
    var confirmPassword by remember { mutableStateOf("") }
    var showPassword by remember { mutableStateOf(false) }
    var loading by remember { mutableStateOf(false) }
    var changed by remember { mutableStateOf(false) }
    var errorMessage by remember { mutableStateOf<String?>(null) }

    AuthScreenScaffold(
        title = if (changed) "Đặt lại mật khẩu thành công" else "Đặt mật khẩu mới",
        subtitle = if (changed) {
            "Mật khẩu mới đã được cập nhật. Bạn có thể đăng nhập bằng mật khẩu mới ngay bây giờ."
        } else {
            "Nhập mật khẩu mới (8–128 ký tự) cho tài khoản $phone."
        },
        onBack = if (changed) null else onDoneToLogin
    ) {
        if (changed) {
            AuthBanner("Đổi mật khẩu thành công.", isError = false)
            Spacer(modifier = Modifier.height(8.dp))
            PrimaryAuthButton(
                text = "Về trang đăng nhập",
                loading = false,
                enabled = true,
                onClick = onDoneToLogin
            )
            return@AuthScreenScaffold
        }

        errorMessage?.let { AuthBanner(it, isError = true) }

        RequiredFieldLabel("Mật khẩu mới (8–128 ký tự)")
        OutlinedTextField(
            value = newPassword,
            onValueChange = { newPassword = it },
            placeholder = { Text("••••••••", color = Color(0xFFA0AEC0)) },
            leadingIcon = { Icon(Icons.Default.Lock, contentDescription = null, tint = AuthTextMuted) },
            trailingIcon = {
                IconButton(onClick = { showPassword = !showPassword }) {
                    Icon(
                        imageVector = if (showPassword) Icons.Default.Visibility else Icons.Default.VisibilityOff,
                        contentDescription = if (showPassword) "Ẩn mật khẩu" else "Hiện mật khẩu",
                        tint = AuthTextMuted
                    )
                }
            },
            visualTransformation = if (showPassword) VisualTransformation.None else PasswordVisualTransformation(),
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password),
            singleLine = true,
            shape = RoundedCornerShape(12.dp),
            colors = authTextFieldColors(),
            modifier = Modifier.fillMaxWidth()
        )

        Spacer(modifier = Modifier.height(14.dp))

        RequiredFieldLabel("Xác nhận mật khẩu mới")
        OutlinedTextField(
            value = confirmPassword,
            onValueChange = { confirmPassword = it },
            placeholder = { Text("••••••••", color = Color(0xFFA0AEC0)) },
            leadingIcon = { Icon(Icons.Default.Lock, contentDescription = null, tint = AuthTextMuted) },
            visualTransformation = if (showPassword) VisualTransformation.None else PasswordVisualTransformation(),
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password),
            singleLine = true,
            shape = RoundedCornerShape(12.dp),
            colors = authTextFieldColors(),
            modifier = Modifier.fillMaxWidth()
        )

        Spacer(modifier = Modifier.height(22.dp))

        PrimaryAuthButton(
            text = "Cập nhật mật khẩu",
            loading = loading,
            enabled = newPassword.isNotBlank() && confirmPassword.isNotBlank(),
            onClick = {
                if (newPassword != confirmPassword) {
                    errorMessage = "Mật khẩu nhập lại không khớp."
                    return@PrimaryAuthButton
                }
                loading = true
                errorMessage = null
                scope.launch {
                    when (val res = authController.resetPassword(phone, otpCode, newPassword)) {
                        is AuthOutcome.Success -> {
                            if (res.data.changed) {
                                changed = true
                            } else {
                                errorMessage = "Không thể đặt lại mật khẩu."
                            }
                        }
                        is AuthOutcome.Failure -> {
                            if (res.errorCode == "OTP_EXPIRED" || res.errorCode == "OTP_ALREADY_USED") {
                                onOtpInvalidated(res.message)
                            } else {
                                errorMessage = res.message
                            }
                        }
                    }
                    loading = false
                }
            }
        )
    }
}

@Composable
private fun OtpVerificationForm(
    authController: AuthController,
    title: String,
    subtitle: String,
    phone: String,
    purpose: String,
    initialSeconds: Int,
    initialError: String? = null,
    backLabel: String,
    onBack: () -> Unit,
    onVerified: (otpCode: String) -> Unit
) {
    val scope = rememberCoroutineScope()
    var otpCode by remember { mutableStateOf("") }
    var loading by remember { mutableStateOf(false) }
    var resending by remember { mutableStateOf(false) }
    var errorMessage by remember { mutableStateOf(initialError) }
    var infoMessage by remember { mutableStateOf<String?>(null) }
    var secondsLeft by remember(phone, purpose) { mutableIntStateOf(initialSeconds.coerceAtLeast(0)) }

    LaunchedEffect(secondsLeft) {
        if (secondsLeft > 0) {
            delay(1000L)
            secondsLeft -= 1
        }
    }

    AuthScreenScaffold(
        title = title,
        subtitle = subtitle,
        onBack = onBack
    ) {
        infoMessage?.let { AuthBanner(it, isError = false) }
        errorMessage?.let { AuthBanner(it, isError = true) }

        RequiredFieldLabel("Mã OTP (6 chữ số)")
        OutlinedTextField(
            value = otpCode,
            onValueChange = { raw ->
                otpCode = raw.filter { it.isDigit() }.take(6)
            },
            placeholder = { Text("123456", color = Color(0xFFA0AEC0)) },
            leadingIcon = { Icon(Icons.Default.Pin, contentDescription = null, tint = AuthTextMuted) },
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
            singleLine = true,
            shape = RoundedCornerShape(12.dp),
            colors = authTextFieldColors(),
            modifier = Modifier.fillMaxWidth()
        )

        Spacer(modifier = Modifier.height(22.dp))

        PrimaryAuthButton(
            text = "Xác thực",
            loading = loading,
            enabled = otpCode.length == 6 && !resending,
            onClick = {
                loading = true
                errorMessage = null
                infoMessage = null
                scope.launch {
                    when (val res = authController.verifyOtp(phone, purpose, otpCode)) {
                        is AuthOutcome.Success -> {
                            if (res.data.verified) {
                                onVerified(otpCode)
                            } else {
                                errorMessage = "Mã OTP không chính xác."
                            }
                        }
                        is AuthOutcome.Failure -> {
                            if (res.errorCode == "OTP_EXPIRED" || res.errorCode == "OTP_ALREADY_USED") {
                                otpCode = ""
                            }
                            errorMessage = res.message
                        }
                    }
                    loading = false
                }
            }
        )

        Spacer(modifier = Modifier.height(14.dp))

        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.Center
        ) {
            if (secondsLeft > 0) {
                Text(
                    text = "Gửi lại mã sau ${secondsLeft}s",
                    fontSize = 13.sp,
                    color = AuthTextMuted
                )
            } else {
                Text(
                    text = if (resending) "Đang gửi lại..." else "Gửi lại mã OTP",
                    fontSize = 13.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = AuthBrandBlue,
                    modifier = Modifier.clickable(enabled = !loading && !resending) {
                        resending = true
                        errorMessage = null
                        infoMessage = null
                        scope.launch {
                            when (val res = authController.resendOtp(phone, purpose)) {
                                is AuthOutcome.Success -> {
                                    secondsLeft = res.data.retryAfterSeconds.coerceAtLeast(60)
                                    infoMessage = "Đã gửi yêu cầu cấp mã OTP mới."
                                }
                                is AuthOutcome.Failure -> errorMessage = res.message
                            }
                            resending = false
                        }
                    }
                )
            }
        }

        Spacer(modifier = Modifier.height(8.dp))

        TextButton(onClick = onBack, enabled = !loading && !resending) {
            Text(backLabel, color = AuthTextMuted)
        }
    }
}

@Composable
private fun AuthScreenScaffold(
    title: String,
    subtitle: String,
    onBack: (() -> Unit)?,
    content: @Composable ColumnScope.() -> Unit
) {
    val scrollState = rememberScrollState()
    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(Color.White)
            .statusBarsPadding()
            .navigationBarsPadding()
            .verticalScroll(scrollState)
            .padding(horizontal = 24.dp, vertical = 16.dp),
        horizontalAlignment = Alignment.CenterHorizontally
    ) {
        Box(modifier = Modifier.fillMaxWidth()) {
            if (onBack != null) {
                IconButton(
                    onClick = onBack,
                    modifier = Modifier.align(Alignment.CenterStart)
                ) {
                    Icon(
                        imageVector = Icons.AutoMirrored.Filled.ArrowBack,
                        contentDescription = "Quay lại",
                        tint = AuthTextDark
                    )
                }
            }
            Box(modifier = Modifier.align(Alignment.Center)) {
                UmcBrandHeader()
            }
        }

        Spacer(modifier = Modifier.height(24.dp))

        Text(
            text = title,
            fontSize = 24.sp,
            fontWeight = FontWeight.Bold,
            color = AuthTextDark,
            textAlign = TextAlign.Center
        )
        Spacer(modifier = Modifier.height(8.dp))
        Text(
            text = subtitle,
            fontSize = 14.sp,
            color = AuthTextMuted,
            textAlign = TextAlign.Center,
            lineHeight = 20.sp
        )

        Spacer(modifier = Modifier.height(24.dp))
        content()
    }
}

@Composable
private fun PrimaryAuthButton(
    text: String,
    loading: Boolean,
    enabled: Boolean,
    onClick: () -> Unit
) {
    Button(
        onClick = onClick,
        enabled = enabled && !loading,
        shape = RoundedCornerShape(12.dp),
        colors = ButtonDefaults.buttonColors(
            containerColor = AuthBrandBlue,
            disabledContainerColor = AuthBrandBlue.copy(alpha = 0.5f)
        ),
        modifier = Modifier
            .fillMaxWidth()
            .height(52.dp)
    ) {
        if (loading) {
            CircularProgressIndicator(color = Color.White, modifier = Modifier.size(24.dp))
        } else {
            Text(text = text, fontSize = 15.sp, fontWeight = FontWeight.SemiBold, color = Color.White)
        }
    }
}
