package com.dolary.app

import android.content.Context
import android.util.Log
import java.net.HttpURLConnection
import java.net.URL
import java.nio.charset.StandardCharsets
import java.security.MessageDigest
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledExecutorService
import java.util.concurrent.TimeUnit

object FirebaseTokenRegistrar {

    private const val TAG = "DolaryFCM"
    private const val PUSH_API = "https://dolary.aehmnazar-1234533.workers.dev"
    private const val REGISTER_PATH = "/api/android/register"
    private const val MAX_ATTEMPTS = 3
    private const val SUCCESS_TTL_MS = 24L * 60L * 60L * 1000L

    private const val KEY_REGISTERED_FINGERPRINT = "fcm_registered_token_fingerprint"
    private const val KEY_REGISTERED_SUCCESS_AT = "fcm_registered_success_at"

    private val executor: ScheduledExecutorService =
        Executors.newSingleThreadScheduledExecutor { runnable ->
            Thread(runnable, "DolaryFCMRegistration").apply { isDaemon = true }
        }

    private val pendingFingerprints = ConcurrentHashMap.newKeySet<String>()

    fun register(context: Context, token: String?, source: String) {
        val cleanToken = token?.trim().orEmpty()
        if (cleanToken.isBlank()) return

        val fingerprint = fingerprint(cleanToken)
        val shortFingerprint = fingerprint.take(12)
        Log.i(TAG, "token_received source=$source fp=$shortFingerprint")

        val prefs = context.getSharedPreferences(MainActivity.PREFS_NAME, Context.MODE_PRIVATE)
        val previousFingerprint = prefs.getString(KEY_REGISTERED_FINGERPRINT, null)
        val previousSuccessAt = prefs.getLong(KEY_REGISTERED_SUCCESS_AT, 0L)
        val alreadyFresh =
            previousFingerprint == fingerprint &&
                previousSuccessAt > 0L &&
                System.currentTimeMillis() - previousSuccessAt < SUCCESS_TTL_MS

        if (alreadyFresh) {
            Log.i(TAG, "registration_skipped source=$source fp=$shortFingerprint")
            return
        }

        if (!pendingFingerprints.add(fingerprint)) {
            Log.i(TAG, "registration_already_pending source=$source fp=$shortFingerprint")
            return
        }

        Log.i(TAG, "registration_started source=$source fp=$shortFingerprint")
        scheduleAttempt(context.applicationContext, cleanToken, fingerprint, source, 1, 0L)
    }

    private fun scheduleAttempt(
        context: Context,
        token: String,
        fingerprint: String,
        source: String,
        attempt: Int,
        delayMs: Long
    ) {
        executor.schedule({
            try {
                val result = registerOnce(token)

                when {
                    result.code == 201 -> {
                        context.getSharedPreferences(MainActivity.PREFS_NAME, Context.MODE_PRIVATE)
                            .edit()
                            .putString(KEY_REGISTERED_FINGERPRINT, fingerprint)
                            .putLong(KEY_REGISTERED_SUCCESS_AT, System.currentTimeMillis())
                            .apply()
                        Log.i(TAG, "registration_success source=" + source + " fp=" + fingerprint.take(12))
                        pendingFingerprints.remove(fingerprint)
                    }

                    result.code == 400 -> {
                        Log.w(TAG, "registration_http_400 source=" + source + " fp=" + fingerprint.take(12))
                        pendingFingerprints.remove(fingerprint)
                    }

                    result.code == 403 -> {
                        Log.w(TAG, "registration_http_403 source=" + source + " fp=" + fingerprint.take(12))
                        pendingFingerprints.remove(fingerprint)
                    }

                    result.retryable && attempt < MAX_ATTEMPTS -> {
                        val nextDelay = if (attempt == 1) 1000L else 3000L
                        Log.w(
                            TAG,
                            "registration_retry_scheduled source=" + source +
                                " fp=" + fingerprint.take(12) +
                                " attempt=" + (attempt + 1) +
                                " delayMs=" + nextDelay +
                                " http=" + result.code
                        )
                        scheduleAttempt(context, token, fingerprint, source, attempt + 1, nextDelay)
                    }

                    else -> {
                        val suffix = if (result.code != null) {
                            "http=" + result.code
                        } else {
                            "exception=" + result.errorType
                        }
                        Log.w(
                            TAG,
                            "registration_failed source=" + source +
                                " fp=" + fingerprint.take(12) + " " + suffix
                        )
                        pendingFingerprints.remove(fingerprint)
                    }
                }
            } catch (error: Exception) {
                if (attempt < MAX_ATTEMPTS) {
                    val nextDelay = if (attempt == 1) 1000L else 3000L
                    Log.w(
                        TAG,
                        "registration_exception source=" + source +
                            " fp=" + fingerprint.take(12) +
                            " attempt=" + attempt +
                            " type=" + error.javaClass.simpleName
                    )
                    scheduleAttempt(context, token, fingerprint, source, attempt + 1, nextDelay)
                } else {
                    Log.e(
                        TAG,
                        "registration_exception source=" + source +
                            " fp=" + fingerprint.take(12) +
                            " attempt=" + attempt +
                            " type=" + error.javaClass.simpleName
                    )
                    pendingFingerprints.remove(fingerprint)
                }
            }
        }, delayMs, TimeUnit.MILLISECONDS)
    }

    private fun registerOnce(token: String): RegistrationResult {
        var connection: HttpURLConnection? = null
        return try {
            connection = (URL(PUSH_API + REGISTER_PATH).openConnection() as HttpURLConnection).apply {
                requestMethod = "POST"
                connectTimeout = 8000
                readTimeout = 8000
                doOutput = true
                setRequestProperty("Content-Type", "application/json; charset=utf-8")
                setRequestProperty("Accept", "application/json")
                setRequestProperty("Origin", "https://aehamtech.top")
            }

            val payload = "{\"token\":" +
                org.json.JSONObject.quote(token) +
                ",\"app\":\"dolary-android\"}"

            connection.outputStream.use {
                it.write(payload.toByteArray(StandardCharsets.UTF_8))
            }

            val responseCode = connection.responseCode
            Log.i(TAG, "registration_http_" + responseCode)
            RegistrationResult(
                code = responseCode,
                retryable = responseCode == 408 || responseCode == 429 || responseCode >= 500
            )
        } catch (error: Exception) {
            RegistrationResult(
                code = null,
                retryable = true,
                errorType = error.javaClass.simpleName
            )
        } finally {
            try {
                connection?.disconnect()
            } catch (_: Exception) {
            }
        }
    }

    private fun fingerprint(token: String): String {
        val digest = MessageDigest.getInstance("SHA-256")
            .digest(token.toByteArray(StandardCharsets.UTF_8))
        return digest.joinToString("") { byte ->
            "%02x".format(byte.toInt() and 0xff)
        }
    }

    private data class RegistrationResult(
        val code: Int?,
        val retryable: Boolean,
        val errorType: String = ""
    )
}
