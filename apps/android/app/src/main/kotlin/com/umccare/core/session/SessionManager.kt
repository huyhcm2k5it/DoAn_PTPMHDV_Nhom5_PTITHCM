package com.umccare.core.session

import android.content.Context
import android.content.SharedPreferences
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey
import java.util.concurrent.ConcurrentHashMap

interface TokenStore {
    fun get(key: String): String?
    fun put(key: String, value: String)
    fun clear()
}

class InMemoryTokenStore : TokenStore {
    private val map = ConcurrentHashMap<String, String>()
    override fun get(key: String): String? = map[key]
    override fun put(key: String, value: String) {
        map[key] = value
    }
    override fun clear() {
        map.clear()
    }
}

private class EncryptedPrefsTokenStore(private val prefs: SharedPreferences) : TokenStore {
    override fun get(key: String): String? = prefs.getString(key, null)
    override fun put(key: String, value: String) {
        prefs.edit().putString(key, value).apply()
    }
    override fun clear() {
        prefs.edit().clear().apply()
    }
}

class SessionManager(private val store: TokenStore) {
    constructor(context: Context) : this(createEncryptedStore(context))

    companion object {
        private const val KEY_ACCESS_TOKEN = "access_token"
        private const val KEY_REFRESH_TOKEN = "refresh_token"
        private const val KEY_USER_ID = "user_id"
        private const val KEY_ACTOR_TYPE = "actor_type"
        private const val KEY_PHONE = "phone"

        private fun createEncryptedStore(context: Context): TokenStore = try {
            val masterKey = MasterKey.Builder(context.applicationContext)
                .setKeyScheme(MasterKey.KeyScheme.AES256_GCM)
                .build()
            val prefs = EncryptedSharedPreferences.create(
                context.applicationContext,
                "umc_care_encrypted_prefs",
                masterKey,
                EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
                EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM
            )
            EncryptedPrefsTokenStore(prefs)
        } catch (_: Exception) {
            // Never fall back to unencrypted SharedPreferences for tokens
            InMemoryTokenStore()
        }
    }

    fun saveTokens(
        accessToken: String,
        refreshToken: String,
        userId: String,
        actorType: String,
        phone: String? = null
    ) {
        store.put(KEY_ACCESS_TOKEN, accessToken)
        store.put(KEY_REFRESH_TOKEN, refreshToken)
        store.put(KEY_USER_ID, userId)
        store.put(KEY_ACTOR_TYPE, actorType)
        if (!phone.isNullOrBlank()) {
            store.put(KEY_PHONE, phone)
        }
    }

    fun updateUserId(userId: String) {
        store.put(KEY_USER_ID, userId)
    }

    fun getAccessToken(): String? = store.get(KEY_ACCESS_TOKEN)
    fun getRefreshToken(): String? = store.get(KEY_REFRESH_TOKEN)
    fun getUserId(): String? = store.get(KEY_USER_ID)
    fun getActorType(): String? = store.get(KEY_ACTOR_TYPE)
    fun getPhone(): String? = store.get(KEY_PHONE)
    fun isLoggedIn(): Boolean = !getAccessToken().isNullOrBlank()
    fun isPatientSession(): Boolean = isLoggedIn() && getActorType() == "PATIENT"

    fun clearSession() {
        store.clear()
    }
}
