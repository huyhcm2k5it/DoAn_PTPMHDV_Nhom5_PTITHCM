package com.umccare

import android.graphics.Color as AndroidColor
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.consumeWindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.CalendarMonth
import androidx.compose.material.icons.filled.FolderShared
import androidx.compose.material.icons.filled.Home
import androidx.compose.material.icons.filled.Person
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.NavigationBarItemDefaults
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.sp
import com.umccare.core.network.ApiClient
import com.umccare.core.network.PatientDto
import com.umccare.core.session.SessionManager
import com.umccare.core.ui.UMCCareTheme
import com.umccare.feature.account.AccountScreen
import com.umccare.feature.account.AuthController
import com.umccare.feature.account.AuthOutcome
import com.umccare.feature.account.ForgotPasswordScreen
import com.umccare.feature.account.LoginScreen
import com.umccare.feature.account.OtpVerifyScreen
import com.umccare.feature.account.RecoveryOtpScreen
import com.umccare.feature.account.RegisterScreen
import com.umccare.feature.account.ResetPasswordScreen
import com.umccare.feature.appointments.AppointmentsController
import com.umccare.feature.appointments.AppointmentsScreen
import com.umccare.feature.appointments.ApptOutcome
import com.umccare.feature.appointments.NotificationController
import com.umccare.feature.appointments.NotificationsScreen
import com.umccare.feature.booking.BookingConfirmScreen
import com.umccare.feature.booking.BookingController
import com.umccare.feature.booking.BookingRoute
import com.umccare.feature.booking.BookingSuccessScreen
import com.umccare.feature.booking.PatientHomeScreen
import com.umccare.feature.booking.PaymentScreen
import com.umccare.feature.booking.ReceiptScreen
import com.umccare.feature.booking.SlotPickerScreen
import com.umccare.feature.profile.PatientController
import com.umccare.feature.profile.PatientOutcome
import com.umccare.feature.profile.PatientProfileFormScreen
import com.umccare.feature.profile.PatientProfilesScreen
import com.umccare.feature.profile.ProfileFormMode
import com.umccare.feature.records.LabResultScreen
import com.umccare.feature.records.PrescriptionScreen
import com.umccare.feature.records.RecordsController
import com.umccare.feature.records.RecordsRoute

private sealed interface AuthRoute {
    data class Login(val infoBanner: String? = null) : AuthRoute
    data object Register : AuthRoute
    data class OtpVerify(val phone: String, val email: String) : AuthRoute
    data object ForgotPassword : AuthRoute
    data class RecoveryOtp(
        val phone: String,
        val retryAfterSeconds: Int,
        val errorMessage: String? = null
    ) : AuthRoute
    data class ResetPassword(val phone: String, val otpCode: String) : AuthRoute
}

private enum class MainTab(val label: String, val icon: ImageVector) {
    HOME("Trang chủ", Icons.Default.Home),
    APPOINTMENTS("Lịch khám", Icons.Default.CalendarMonth),
    PROFILE("Hồ sơ", Icons.Default.FolderShared),
    ACCOUNT("Tài khoản", Icons.Default.Person)
}

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge(
            statusBarStyle = SystemBarStyle.light(
                AndroidColor.TRANSPARENT,
                AndroidColor.TRANSPARENT
            )
        )
        super.onCreate(savedInstanceState)
        val sessionManager = SessionManager(this)

        setContent {
            UMCCareTheme {
                var isLoggedIn by remember { mutableStateOf(false) }
                var checkingSession by remember { mutableStateOf(sessionManager.isPatientSession()) }
                var authRoute by remember { mutableStateOf<AuthRoute>(AuthRoute.Login()) }
                var selectedTab by remember { mutableStateOf(MainTab.HOME) }

                var profiles by remember { mutableStateOf<List<PatientDto>>(emptyList()) }
                var profilesLoading by remember { mutableStateOf(false) }
                var profilesError by remember { mutableStateOf<String?>(null) }
                var selectedPatientId by remember { mutableStateOf<String?>(null) }
                var profileReloadTick by remember { mutableIntStateOf(0) }
                var profileFormMode by remember { mutableStateOf<ProfileFormMode?>(null) }
                var bookingRoute by remember { mutableStateOf<BookingRoute?>(null) }
                var recordsRoute by remember { mutableStateOf<RecordsRoute?>(null) }
                var showNotifications by remember { mutableStateOf(false) }
                var unreadNotificationCount by remember { mutableIntStateOf(0) }

                fun resetSessionToLogin() {
                    isLoggedIn = false
                    checkingSession = false
                    selectedTab = MainTab.HOME
                    profiles = emptyList()
                    profilesLoading = false
                    profilesError = null
                    selectedPatientId = null
                    profileFormMode = null
                    bookingRoute = null
                    recordsRoute = null
                    showNotifications = false
                    unreadNotificationCount = 0
                    authRoute = AuthRoute.Login()
                }

                val onSessionExpired: () -> Unit = remember {
                    { runOnUiThread { resetSessionToLogin() } }
                }

                val authApi = remember { ApiClient.createAuthApi(sessionManager, onSessionExpired) }
                val patientApi = remember { ApiClient.createPatientApi(sessionManager, onSessionExpired) }
                val catalogApi = remember { ApiClient.createCatalogApi(sessionManager, onSessionExpired) }
                val appointmentApi = remember { ApiClient.createAppointmentApi(sessionManager, onSessionExpired) }
                val billingApi = remember { ApiClient.createBillingApi(sessionManager, onSessionExpired) }
                val notificationApi = remember { ApiClient.createNotificationApi(sessionManager, onSessionExpired) }
                val clinicalApi = remember { ApiClient.createClinicalApi(sessionManager, onSessionExpired) }
                val diagnosticApi = remember { ApiClient.createDiagnosticApi(sessionManager, onSessionExpired) }
                val pharmacyApi = remember { ApiClient.createPharmacyApi(sessionManager, onSessionExpired) }

                val authController = remember { AuthController(authApi, sessionManager) }
                val patientController = remember { PatientController(patientApi, authApi) }
                val bookingController = remember {
                    BookingController(catalogApi, appointmentApi, billingApi, authApi)
                }
                val appointmentsController = remember {
                    AppointmentsController(appointmentApi, catalogApi, billingApi, authApi)
                }
                val notificationController = remember { NotificationController(notificationApi) }
                val recordsController = remember {
                    RecordsController(clinicalApi, diagnosticApi, pharmacyApi, catalogApi, authApi)
                }

                LaunchedEffect(Unit) {
                    if (checkingSession) {
                        when (val res = authController.verifySession()) {
                            is AuthOutcome.Success -> isLoggedIn = true
                            is AuthOutcome.Failure -> {
                                if (res.httpStatus == 401 || res.httpStatus == 403 || !sessionManager.isPatientSession()) {
                                    sessionManager.clearSession()
                                    resetSessionToLogin()
                                } else {
                                    // Preserve valid session on transient offline/5xx startup
                                    isLoggedIn = true
                                }
                            }
                        }
                        checkingSession = false
                    }
                }

                LaunchedEffect(isLoggedIn, profileReloadTick) {
                    if (!isLoggedIn) return@LaunchedEffect
                    profilesLoading = true
                    profilesError = null
                    when (val res = patientController.listProfiles()) {
                        is PatientOutcome.Success -> {
                            profiles = res.data
                            val currentStillExists = res.data.any { it.id == selectedPatientId }
                            if (!currentStillExists) {
                                selectedPatientId = res.data.firstOrNull { it.relation == "SELF" }?.id
                                    ?: res.data.firstOrNull()?.id
                            }
                        }
                        is PatientOutcome.Failure -> {
                            if (res.httpStatus == 401) {
                                sessionManager.clearSession()
                                resetSessionToLogin()
                            } else {
                                profilesError = res.message
                            }
                        }
                    }
                    profilesLoading = false
                }

                LaunchedEffect(isLoggedIn) {
                    if (!isLoggedIn) return@LaunchedEffect
                    when (val res = notificationController.countUnreadNotifications()) {
                        is ApptOutcome.Success -> unreadNotificationCount = res.data
                        is ApptOutcome.Failure -> if (res.httpStatus == 401) {
                            sessionManager.clearSession()
                            resetSessionToLogin()
                        }
                    }
                }

                val selectedPatient = profiles.firstOrNull { it.id == selectedPatientId }
                val onUnauthorized: () -> Unit = {
                    sessionManager.clearSession()
                    resetSessionToLogin()
                }

                when {
                    checkingSession -> {
                        Box(
                            modifier = Modifier.fillMaxSize(),
                            contentAlignment = Alignment.Center
                        ) {
                            CircularProgressIndicator()
                        }
                    }

                    isLoggedIn && profileFormMode != null -> {
                        PatientProfileFormScreen(
                            mode = profileFormMode!!,
                            patientController = patientController,
                            onBack = { profileFormMode = null },
                            onSaved = { saved ->
                                selectedPatientId = saved.id
                                profileFormMode = null
                                profileReloadTick += 1
                            },
                            onReloadConflict = { targetId ->
                                when (val res = patientController.listProfiles()) {
                                    is PatientOutcome.Success -> {
                                        profiles = res.data
                                        res.data.firstOrNull { it.id == targetId }
                                    }
                                    is PatientOutcome.Failure -> null
                                }
                            }
                        )
                    }

                    isLoggedIn && bookingRoute != null -> {
                        when (val route = bookingRoute!!) {
                            BookingRoute.SlotPicker -> SlotPickerScreen(
                                profiles = profiles,
                                initialPatientId = selectedPatientId,
                                bookingController = bookingController,
                                onBack = { bookingRoute = null },
                                onCreateProfile = {
                                    bookingRoute = null
                                    profileFormMode = ProfileFormMode.Create
                                },
                                onUnauthorized = onUnauthorized,
                                onHoldCreated = { confirmRoute ->
                                    selectedPatientId = confirmRoute.patient.id
                                    bookingRoute = confirmRoute
                                }
                            )

                            is BookingRoute.Confirm -> BookingConfirmScreen(
                                route = route,
                                bookingController = bookingController,
                                onBackAndRelease = { bookingRoute = BookingRoute.SlotPicker },
                                onUnauthorized = onUnauthorized,
                                onProceedPayment = { paymentRoute ->
                                    bookingRoute = paymentRoute
                                }
                            )

                            is BookingRoute.Payment -> PaymentScreen(
                                route = route,
                                bookingController = bookingController,
                                onDoneToHome = { bookingRoute = null },
                                onUnauthorized = onUnauthorized,
                                onConfirmed = { successRoute ->
                                    bookingRoute = successRoute
                                }
                            )

                            is BookingRoute.Success -> BookingSuccessScreen(
                                route = route,
                                onViewReceipt = { recId ->
                                    bookingRoute = BookingRoute.Receipt(recId, route.patient.fullName)
                                },
                                onDoneToHome = { bookingRoute = null }
                            )

                            is BookingRoute.Receipt -> ReceiptScreen(
                                receiptId = route.receiptId,
                                patientName = route.patientName,
                                bookingController = bookingController,
                                onBack = { bookingRoute = null },
                                onUnauthorized = onUnauthorized
                            )
                        }
                    }

                    isLoggedIn && recordsRoute != null -> {
                        when (val route = recordsRoute!!) {
                            is RecordsRoute.LabResults -> LabResultScreen(
                                selectedPatient = selectedPatient,
                                initialOrderId = route.initialOrderId,
                                recordsController = recordsController,
                                onBack = { recordsRoute = null },
                                onCreateProfile = {
                                    recordsRoute = null
                                    profileFormMode = ProfileFormMode.Create
                                },
                                onUnauthorized = onUnauthorized
                            )

                            is RecordsRoute.Prescriptions -> PrescriptionScreen(
                                selectedPatient = selectedPatient,
                                initialPrescriptionId = route.initialPrescriptionId,
                                initialAppointmentId = route.initialAppointmentId,
                                recordsController = recordsController,
                                onBack = { recordsRoute = null },
                                onCreateProfile = {
                                    recordsRoute = null
                                    profileFormMode = ProfileFormMode.Create
                                },
                                onUnauthorized = onUnauthorized
                            )
                        }
                    }

                    isLoggedIn && showNotifications -> {
                        NotificationsScreen(
                            notificationController = notificationController,
                            bookingController = bookingController,
                            patientName = selectedPatient?.fullName ?: "Bệnh nhân",
                            resolvePatientName = { pid ->
                                profiles.firstOrNull { it.id == pid }?.fullName
                                    ?: selectedPatient?.fullName
                                    ?: "Bệnh nhân"
                            },
                            onBack = { unread ->
                                unreadNotificationCount = unread
                                showNotifications = false
                            },
                            onNavigateAppointments = {
                                showNotifications = false
                                selectedTab = MainTab.APPOINTMENTS
                            },
                            onNavigateReceipt = { recId, patientName ->
                                showNotifications = false
                                bookingRoute = BookingRoute.Receipt(recId, patientName)
                            },
                            onNavigateLabResults = { orderId ->
                                showNotifications = false
                                recordsRoute = RecordsRoute.LabResults(initialOrderId = orderId)
                            },
                            onNavigatePrescriptions = { prescriptionId ->
                                showNotifications = false
                                recordsRoute = RecordsRoute.Prescriptions(initialPrescriptionId = prescriptionId)
                            },
                            onUnauthorized = onUnauthorized
                        )
                    }

                    isLoggedIn -> {
                        BackHandler(enabled = selectedTab != MainTab.HOME) {
                            selectedTab = MainTab.HOME
                        }

                        Scaffold(
                            bottomBar = {
                                Column {
                                    HorizontalDivider(color = Color(0xFFE2E8F1))
                                    NavigationBar(containerColor = Color.White) {
                                        MainTab.entries.forEach { tab ->
                                            NavigationBarItem(
                                                selected = selectedTab == tab,
                                                onClick = { selectedTab = tab },
                                                icon = { Icon(tab.icon, contentDescription = tab.label) },
                                                label = {
                                                    Text(
                                                        tab.label,
                                                        fontSize = 11.sp,
                                                        fontWeight = if (selectedTab == tab) FontWeight.SemiBold else FontWeight.Normal
                                                    )
                                                },
                                                colors = NavigationBarItemDefaults.colors(
                                                    selectedIconColor = Color(0xFF1764D5),
                                                    selectedTextColor = Color(0xFF1764D5),
                                                    indicatorColor = Color(0xFFEFF6FF),
                                                    unselectedIconColor = Color(0xFF64748B),
                                                    unselectedTextColor = Color(0xFF64748B)
                                                )
                                            )
                                        }
                                    }
                                }
                            }
                        ) { innerPadding ->
                            Box(
                                modifier = Modifier
                                    .fillMaxSize()
                                    .padding(innerPadding)
                                    .consumeWindowInsets(innerPadding)
                            ) {
                                when (selectedTab) {
                                    MainTab.HOME -> PatientHomeScreen(
                                        selectedPatient = selectedPatient,
                                        profilesLoading = profilesLoading,
                                        profilesError = profilesError,
                                        unreadCount = unreadNotificationCount,
                                        billingApi = billingApi,
                                        appointmentApi = appointmentApi,
                                        bookingController = bookingController,
                                        onRefreshProfiles = { profileReloadTick += 1 },
                                        onOpenProfiles = { selectedTab = MainTab.PROFILE },
                                        onCreateProfile = { profileFormMode = ProfileFormMode.Create },
                                        onStartBooking = { bookingRoute = BookingRoute.SlotPicker },
                                        onOpenAppointments = { selectedTab = MainTab.APPOINTMENTS },
                                        onOpenNotifications = { showNotifications = true },
                                        onOpenLabResults = { recordsRoute = RecordsRoute.LabResults() },
                                        onOpenPrescriptions = { recordsRoute = RecordsRoute.Prescriptions() },
                                        onViewReceipt = { recId, patientName ->
                                            bookingRoute = BookingRoute.Receipt(recId, patientName)
                                        },
                                        onUnauthorized = onUnauthorized
                                    )

                                    MainTab.APPOINTMENTS -> AppointmentsScreen(
                                        selectedPatient = selectedPatient,
                                        unreadCount = unreadNotificationCount,
                                        appointmentsController = appointmentsController,
                                        bookingController = bookingController,
                                        onRefreshProfiles = { profileReloadTick += 1 },
                                        onOpenNotifications = { showNotifications = true },
                                        onOpenPayment = { paymentRoute ->
                                            bookingRoute = paymentRoute
                                        },
                                        onOpenReceipt = { recId, patientName ->
                                            bookingRoute = BookingRoute.Receipt(recId, patientName)
                                        },
                                        onOpenPrescription = { appointmentId ->
                                            recordsRoute = RecordsRoute.Prescriptions(initialAppointmentId = appointmentId)
                                        },
                                        onCreateProfile = { profileFormMode = ProfileFormMode.Create },
                                        onUnauthorized = onUnauthorized
                                    )

                                    MainTab.PROFILE -> PatientProfilesScreen(
                                        profiles = profiles,
                                        selectedPatientId = selectedPatientId,
                                        loading = profilesLoading,
                                        errorMessage = profilesError,
                                        onRefresh = { profileReloadTick += 1 },
                                        onSelectProfile = { id -> selectedPatientId = id },
                                        onCreateClick = { profileFormMode = ProfileFormMode.Create },
                                        onEditClick = { profile -> profileFormMode = ProfileFormMode.Edit(profile) }
                                    )

                                    MainTab.ACCOUNT -> AccountScreen(
                                        authController = authController,
                                        sessionManager = sessionManager,
                                        onLoggedOut = { resetSessionToLogin() }
                                    )
                                }
                            }
                        }
                    }

                    else -> {
                        when (val route = authRoute) {
                            is AuthRoute.Login -> LoginScreen(
                                authController = authController,
                                infoBanner = route.infoBanner,
                                onNavigateRegister = { authRoute = AuthRoute.Register },
                                onNavigateForgotPassword = { authRoute = AuthRoute.ForgotPassword },
                                onLoginSuccess = {
                                    selectedTab = MainTab.HOME
                                    isLoggedIn = true
                                }
                            )

                            AuthRoute.Register -> {
                                BackHandler { authRoute = AuthRoute.Login() }
                                RegisterScreen(
                                    authController = authController,
                                    onBackToLogin = { authRoute = AuthRoute.Login() },
                                    onRegistered = { phone, email ->
                                        authRoute = AuthRoute.OtpVerify(phone, email)
                                    }
                                )
                            }

                            is AuthRoute.OtpVerify -> {
                                BackHandler { authRoute = AuthRoute.Register }
                                OtpVerifyScreen(
                                    authController = authController,
                                    phone = route.phone,
                                    email = route.email,
                                    onBackToRegister = { authRoute = AuthRoute.Register },
                                    onVerified = {
                                        authRoute = AuthRoute.Login(
                                            infoBanner = "Xác thực tài khoản thành công. Vui lòng đăng nhập."
                                        )
                                    }
                                )
                            }

                            AuthRoute.ForgotPassword -> {
                                BackHandler { authRoute = AuthRoute.Login() }
                                ForgotPasswordScreen(
                                    authController = authController,
                                    onBackToLogin = { authRoute = AuthRoute.Login() },
                                    onRequested = { phone, retryAfter ->
                                        authRoute = AuthRoute.RecoveryOtp(phone, retryAfter)
                                    }
                                )
                            }

                            is AuthRoute.RecoveryOtp -> {
                                BackHandler { authRoute = AuthRoute.ForgotPassword }
                                RecoveryOtpScreen(
                                    authController = authController,
                                    phone = route.phone,
                                    initialCooldownSeconds = route.retryAfterSeconds,
                                    initialError = route.errorMessage,
                                    onBack = { authRoute = AuthRoute.ForgotPassword },
                                    onOtpVerified = { otp ->
                                        authRoute = AuthRoute.ResetPassword(route.phone, otp)
                                    }
                                )
                            }

                            is AuthRoute.ResetPassword -> {
                                BackHandler {
                                    authRoute = AuthRoute.RecoveryOtp(route.phone, 0)
                                }
                                ResetPasswordScreen(
                                    authController = authController,
                                    phone = route.phone,
                                    otpCode = route.otpCode,
                                    onOtpInvalidated = { errMsg ->
                                        authRoute = AuthRoute.RecoveryOtp(
                                            phone = route.phone,
                                            retryAfterSeconds = 0,
                                            errorMessage = errMsg
                                        )
                                    },
                                    onDoneToLogin = {
                                        authRoute = AuthRoute.Login(
                                            infoBanner = "Mật khẩu đã được cập nhật. Vui lòng đăng nhập lại."
                                        )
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
