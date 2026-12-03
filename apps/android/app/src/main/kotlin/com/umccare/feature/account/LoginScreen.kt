package com.umccare.feature.account

import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Lock
import androidx.compose.material.icons.filled.Phone
import androidx.compose.material.icons.filled.SecurityUpdateGood
import androidx.compose.material.icons.filled.Visibility
import androidx.compose.material.icons.filled.VisibilityOff
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.umccare.R
import kotlinx.coroutines.launch

internal val AuthBrandBlue = Color(0xFF1764D5)
internal val AuthTextDark = Color(0xFF142D4D)
internal val AuthTextMuted = Color(0xFF62738B)
internal val AuthBorderStroke = Color(0xFFE2E8F1)
internal val AuthInputBg = Color(0xFFFFFFFF)

@Composable
fun LoginScreen(
    authController: AuthController,
    infoBanner: String? = null,
    onNavigateRegister: () -> Unit,
    onNavigateForgotPassword: () -> Unit,
    onLoginSuccess: () -> Unit
) {
    val coroutineScope = rememberCoroutineScope()
    var phone by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var passwordVisible by remember { mutableStateOf(false) }
    var loading by remember { mutableStateOf(false) }
    var errorMessage by remember { mutableStateOf<String?>(null) }
    val scrollState = rememberScrollState()

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(Color.White)
            .statusBarsPadding()
            .navigationBarsPadding()
            .verticalScroll(scrollState)
            .padding(horizontal = 24.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.SpaceBetween
    ) {
        Column(
            horizontalAlignment = Alignment.CenterHorizontally,
            modifier = Modifier.fillMaxWidth()
        ) {
            Spacer(modifier = Modifier.height(20.dp))

            UmcBrandHeader()

            Spacer(modifier = Modifier.height(20.dp))

            Image(
                painter = painterResource(id = R.drawable.img_healthcare_banner),
                contentDescription = "Minh họa chăm sóc sức khỏe",
                contentScale = ContentScale.Crop,
                modifier = Modifier
                    .fillMaxWidth()
                    .height(156.dp)
                    .clip(RoundedCornerShape(24.dp))
            )

            Spacer(modifier = Modifier.height(16.dp))

            Text(
                text = "Chào mừng trở lại!",
                fontSize = 28.sp,
                fontWeight = FontWeight.Bold,
                color = AuthTextDark,
                textAlign = TextAlign.Center,
                letterSpacing = (-0.8).sp
            )
            Spacer(modifier = Modifier.height(6.dp))
            Text(
                text = "Đăng nhập để đặt lịch và quản lý\nthông tin khám bệnh của bạn.",
                fontSize = 14.sp,
                color = AuthTextMuted,
                textAlign = TextAlign.Center,
                lineHeight = 21.sp
            )

            Spacer(modifier = Modifier.height(20.dp))

            if (!infoBanner.isNullOrBlank()) {
                AuthBanner(message = infoBanner, isError = false)
            }

            errorMessage?.let { error ->
                AuthBanner(message = error, isError = true)
            }

            RequiredFieldLabel("Số điện thoại")
            OutlinedTextField(
                value = phone,
                onValueChange = { phone = it },
                placeholder = { Text("0912 345 678", color = Color(0xFFA0AEC0)) },
                leadingIcon = {
                    Icon(
                        imageVector = Icons.Default.Phone,
                        contentDescription = null,
                        tint = AuthTextMuted,
                        modifier = Modifier.size(20.dp)
                    )
                },
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Phone),
                singleLine = true,
                shape = RoundedCornerShape(12.dp),
                colors = authTextFieldColors(),
                modifier = Modifier
                    .fillMaxWidth()
                    .height(54.dp)
            )

            Spacer(modifier = Modifier.height(16.dp))

            RequiredFieldLabel("Mật khẩu")
            OutlinedTextField(
                value = password,
                onValueChange = { password = it },
                placeholder = { Text("••••••••••", color = Color(0xFFA0AEC0)) },
                leadingIcon = {
                    Icon(
                        imageVector = Icons.Default.Lock,
                        contentDescription = null,
                        tint = AuthTextMuted,
                        modifier = Modifier.size(20.dp)
                    )
                },
                trailingIcon = {
                    IconButton(onClick = { passwordVisible = !passwordVisible }) {
                        Icon(
                            imageVector = if (passwordVisible) Icons.Default.Visibility else Icons.Default.VisibilityOff,
                            contentDescription = if (passwordVisible) "Ẩn mật khẩu" else "Hiện mật khẩu",
                            tint = AuthTextMuted,
                            modifier = Modifier.size(20.dp)
                        )
                    }
                },
                visualTransformation = if (passwordVisible) VisualTransformation.None else PasswordVisualTransformation(),
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password),
                singleLine = true,
                shape = RoundedCornerShape(12.dp),
                colors = authTextFieldColors(),
                modifier = Modifier
                    .fillMaxWidth()
                    .height(54.dp)
            )

            Spacer(modifier = Modifier.height(10.dp))

            Box(
                modifier = Modifier.fillMaxWidth(),
                contentAlignment = Alignment.CenterEnd
            ) {
                Text(
                    text = "Quên mật khẩu?",
                    fontSize = 13.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = AuthBrandBlue,
                    modifier = Modifier
                        .clickable(enabled = !loading) { onNavigateForgotPassword() }
                        .padding(vertical = 4.dp)
                )
            }

            Spacer(modifier = Modifier.height(18.dp))

            Button(
                onClick = {
                    loading = true
                    errorMessage = null
                    coroutineScope.launch {
                        when (val outcome = authController.login(phone, password)) {
                            is AuthOutcome.Success -> onLoginSuccess()
                            is AuthOutcome.Failure -> errorMessage = outcome.message
                        }
                        loading = false
                    }
                },
                enabled = !loading && phone.isNotBlank() && password.isNotBlank(),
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
                    Text(
                        text = "Đăng nhập",
                        fontSize = 15.sp,
                        fontWeight = FontWeight.SemiBold,
                        color = Color.White
                    )
                }
            }
        }

        Column(
            horizontalAlignment = Alignment.CenterHorizontally,
            modifier = Modifier
                .fillMaxWidth()
                .padding(top = 28.dp, bottom = 16.dp)
        ) {
            val signupText = buildAnnotatedString {
                append("Chưa có tài khoản? ")
                withStyle(style = SpanStyle(color = AuthBrandBlue, fontWeight = FontWeight.Bold)) {
                    append("Đăng ký")
                }
            }
            Text(
                text = signupText,
                fontSize = 14.sp,
                color = AuthTextMuted,
                modifier = Modifier.clickable(enabled = !loading) { onNavigateRegister() }
            )

            Spacer(modifier = Modifier.height(12.dp))

            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.Center
            ) {
                Icon(
                    imageVector = Icons.Default.SecurityUpdateGood,
                    contentDescription = null,
                    tint = AuthTextMuted,
                    modifier = Modifier.size(15.dp)
                )
                Spacer(modifier = Modifier.width(6.dp))
                Text(
                    text = "Thông tin của bạn luôn được bảo mật",
                    fontSize = 11.sp,
                    color = AuthTextMuted
                )
            }
        }
    }
}

@Composable
internal fun UmcBrandHeader() {
    Row(
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.Center,
        modifier = Modifier.fillMaxWidth()
    ) {
        Image(
            painter = painterResource(id = R.drawable.ic_medical_cross),
            contentDescription = "HQH Logo",
            modifier = Modifier
                .size(42.dp)
                .clip(RoundedCornerShape(12.dp))
        )
        Spacer(modifier = Modifier.width(10.dp))
        Text(
            text = "HQH CARE",
            fontSize = 24.sp,
            fontWeight = FontWeight.Bold,
            color = AuthBrandBlue,
            letterSpacing = (-0.6).sp
        )
    }
}

@Composable
internal fun RequiredFieldLabel(label: String) {
    val text = buildAnnotatedString {
        append(label)
        append(" ")
        withStyle(SpanStyle(color = Color(0xFFD32F2F))) {
            append("*")
        }
    }
    Text(
        text = text,
        fontSize = 13.sp,
        fontWeight = FontWeight.SemiBold,
        color = AuthTextDark,
        modifier = Modifier
            .fillMaxWidth()
            .padding(bottom = 8.dp)
    )
}

@Composable
internal fun AuthBanner(message: String, isError: Boolean) {
    Surface(
        color = if (isError) Color(0xFFFFEBEE) else Color(0xFFE8F5E9),
        shape = RoundedCornerShape(12.dp),
        modifier = Modifier
            .fillMaxWidth()
            .padding(bottom = 16.dp)
    ) {
        Text(
            text = message,
            color = if (isError) Color(0xFFC62828) else Color(0xFF2E7D32),
            fontSize = 13.sp,
            modifier = Modifier.padding(12.dp),
            textAlign = TextAlign.Center
        )
    }
}

@Composable
internal fun authTextFieldColors() = OutlinedTextFieldDefaults.colors(
    focusedContainerColor = AuthInputBg,
    unfocusedContainerColor = AuthInputBg,
    focusedBorderColor = AuthBrandBlue,
    unfocusedBorderColor = AuthBorderStroke,
    focusedTextColor = AuthTextDark,
    unfocusedTextColor = AuthTextDark
)
