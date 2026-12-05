package com.umccare.core.network

import com.umccare.BuildConfig
import com.umccare.core.session.SessionManager
import okhttp3.Authenticator
import okhttp3.Interceptor
import okhttp3.OkHttpClient
import okhttp3.logging.HttpLoggingInterceptor
import retrofit2.Retrofit
import retrofit2.converter.gson.GsonConverterFactory
import java.util.UUID
import java.util.concurrent.TimeUnit

object ApiClient {
    private val GATEWAY_URL: String
        get() = if (BuildConfig.GATEWAY_URL.endsWith("/")) BuildConfig.GATEWAY_URL else "${BuildConfig.GATEWAY_URL}/"

    private val UNAUTHENTICATED_PATHS = setOf(
        "/api/v1/auth/register",
        "/api/v1/auth/otp/verify",
        "/api/v1/auth/otp/resend",
        "/api/v1/auth/login",
        "/api/v1/auth/refresh",
        "/api/v1/auth/password/forgot",
        "/api/v1/auth/password/reset"
    )

    private val refreshLock = Any()

    private fun createLoggingInterceptor(): HttpLoggingInterceptor =
        HttpLoggingInterceptor().apply {
            level = if (BuildConfig.DEBUG) {
                HttpLoggingInterceptor.Level.HEADERS
            } else {
                HttpLoggingInterceptor.Level.NONE
            }
            redactHeader("Authorization")
            redactHeader("X-Authorization-Lease")
        }

    private fun createRefreshApi(): AuthApi {
        val client = OkHttpClient.Builder()
            .addInterceptor(createLoggingInterceptor())
            .connectTimeout(15, TimeUnit.SECONDS)
            .readTimeout(15, TimeUnit.SECONDS)
            .build()
        return Retrofit.Builder()
            .baseUrl(GATEWAY_URL)
            .client(client)
            .addConverterFactory(GsonConverterFactory.create())
            .build()
            .create(AuthApi::class.java)
    }

    private fun createOkHttpClient(
        sessionManager: SessionManager,
        onSessionExpired: () -> Unit
    ): OkHttpClient {
        val refreshApi = createRefreshApi()

        val authInterceptor = Interceptor { chain ->
            val original = chain.request()
            val builder = original.newBuilder()
            if (original.url.encodedPath !in UNAUTHENTICATED_PATHS) {
                sessionManager.getAccessToken()?.let { token ->
                    builder.header("Authorization", "Bearer $token")
                }
            }
            chain.proceed(builder.build())
        }

        val tokenAuthenticator = Authenticator { _, response ->
            val requestPath = response.request.url.encodedPath
            if (requestPath in UNAUTHENTICATED_PATHS || response.request.header("X-Auth-Retry") != null) {
                return@Authenticator null
            }

            synchronized(refreshLock) {
                val requestToken = response.request.header("Authorization")?.removePrefix("Bearer ")
                val latestToken = sessionManager.getAccessToken()
                if (!latestToken.isNullOrBlank() && latestToken != requestToken) {
                    return@synchronized response.request.newBuilder()
                        .header("Authorization", "Bearer $latestToken")
                        .header("X-Auth-Retry", "1")
                        .build()
                }

                val refreshToken = sessionManager.getRefreshToken()
                if (refreshToken.isNullOrBlank()) {
                    sessionManager.clearSession()
                    onSessionExpired()
                    return@synchronized null
                }

                val refreshed = try {
                    refreshApi.refreshSync(
                        idempotencyKey = UUID.randomUUID().toString(),
                        req = RefreshRequest(refreshToken)
                    ).execute()
                } catch (_: Exception) {
                    null
                }

                val data = refreshed?.takeIf { it.isSuccessful }?.body()?.data
                if (data != null) {
                    sessionManager.saveTokens(
                        accessToken = data.accessToken,
                        refreshToken = data.refreshToken,
                        userId = sessionManager.getUserId().orEmpty(),
                        actorType = sessionManager.getActorType() ?: "PATIENT",
                        phone = sessionManager.getPhone()
                    )
                    response.request.newBuilder()
                        .header("Authorization", "Bearer ${data.accessToken}")
                        .header("X-Auth-Retry", "1")
                        .build()
                } else {
                    sessionManager.clearSession()
                    onSessionExpired()
                    null
                }
            }
        }

        return OkHttpClient.Builder()
            .addInterceptor(authInterceptor)
            .authenticator(tokenAuthenticator)
            .addInterceptor(createLoggingInterceptor())
            .connectTimeout(15, TimeUnit.SECONDS)
            .readTimeout(15, TimeUnit.SECONDS)
            .build()
    }

    fun getRetrofit(
        sessionManager: SessionManager,
        onSessionExpired: () -> Unit = {}
    ): Retrofit {
        return Retrofit.Builder()
            .baseUrl(GATEWAY_URL)
            .client(createOkHttpClient(sessionManager, onSessionExpired))
            .addConverterFactory(GsonConverterFactory.create())
            .build()
    }

    fun createAuthApi(
        sessionManager: SessionManager,
        onSessionExpired: () -> Unit = {}
    ): AuthApi = getRetrofit(sessionManager, onSessionExpired).create(AuthApi::class.java)

    fun createPatientApi(
        sessionManager: SessionManager,
        onSessionExpired: () -> Unit = {}
    ): PatientApi = getRetrofit(sessionManager, onSessionExpired).create(PatientApi::class.java)

    fun createCatalogApi(
        sessionManager: SessionManager,
        onSessionExpired: () -> Unit = {}
    ): CatalogApi = getRetrofit(sessionManager, onSessionExpired).create(CatalogApi::class.java)

    fun createAppointmentApi(
        sessionManager: SessionManager,
        onSessionExpired: () -> Unit = {}
    ): AppointmentApi = getRetrofit(sessionManager, onSessionExpired).create(AppointmentApi::class.java)

    fun createBillingApi(
        sessionManager: SessionManager,
        onSessionExpired: () -> Unit = {}
    ): BillingApi = getRetrofit(sessionManager, onSessionExpired).create(BillingApi::class.java)

    fun createNotificationApi(
        sessionManager: SessionManager,
        onSessionExpired: () -> Unit = {}
    ): NotificationApi = getRetrofit(sessionManager, onSessionExpired).create(NotificationApi::class.java)

    fun createClinicalApi(
        sessionManager: SessionManager,
        onSessionExpired: () -> Unit = {}
    ): ClinicalApi = getRetrofit(sessionManager, onSessionExpired).create(ClinicalApi::class.java)

    fun createDiagnosticApi(
        sessionManager: SessionManager,
        onSessionExpired: () -> Unit = {}
    ): DiagnosticApi = getRetrofit(sessionManager, onSessionExpired).create(DiagnosticApi::class.java)

    fun createPharmacyApi(
        sessionManager: SessionManager,
        onSessionExpired: () -> Unit = {}
    ): PharmacyApi = getRetrofit(sessionManager, onSessionExpired).create(PharmacyApi::class.java)
}
