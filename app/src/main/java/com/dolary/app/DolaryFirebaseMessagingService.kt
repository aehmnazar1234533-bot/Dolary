package com.dolary.app

import android.Manifest
import android.app.Notification
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.os.Build
import androidx.core.app.NotificationManagerCompat
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.nio.charset.StandardCharsets

class DolaryFirebaseMessagingService : FirebaseMessagingService() {

    companion object {
        private const val PUSH_API = "https://dolary.aehmnazar-1234533.workers.dev"
        private const val HISTORY_LIMIT = 30
        private const val PROCESSED_IDS_KEY = "processed_broadcast_ids"
        private const val PROCESSED_IDS_LIMIT = 200
        private const val MAX_NOTIFICATION_IMAGE_BYTES = 5 * 1024 * 1024
        private const val IMAGE_CONNECT_TIMEOUT_MS = 5000
        private const val IMAGE_READ_TIMEOUT_MS = 7000
        private val PROCESSED_IDS_LOCK = Any()
    }

    @Deprecated("FirebaseMessagingService.onNewToken is deprecated by the Firebase API; kept for token refresh compatibility.")
    override fun onNewToken(token: String) {
        // The Firebase API marks the parent callback deprecated; calling super is unnecessary here.
        registerToken(token)
    }

    override fun onMessageReceived(message: RemoteMessage) {
        super.onMessageReceived(message)

        val title = message.data["title"]?.takeIf { it.isNotBlank() } ?: "دولاري"
        val body = message.data["body"]?.takeIf { it.isNotBlank() } ?: "لديك إشعار جديد من دولاري."
        val url = message.data["url"] ?: ""
        val imageUrl = message.data["imageUrl"]?.trim().orEmpty()
        val broadcastId = message.data["broadcastId"]
            ?.takeIf { it.isNotBlank() }
            ?: message.data["notificationId"]?.takeIf { it.isNotBlank() }
            ?: message.data["id"]?.takeIf { it.isNotBlank() }
            ?: message.messageId?.takeIf { it.isNotBlank() }
            ?: "legacy-" + title.hashCode() + "-" + body.hashCode()

        if (!claimBroadcastId(broadcastId)) return

        saveNotification(title, body, url, broadcastId, imageUrl)
        showNotification(title, body, url, broadcastId, imageUrl)
    }

    private fun claimBroadcastId(id: String): Boolean {
        synchronized(PROCESSED_IDS_LOCK) {
            val prefs = getSharedPreferences(MainActivity.PREFS_NAME, Context.MODE_PRIVATE)
            val existing = try {
                JSONArray(prefs.getString(PROCESSED_IDS_KEY, "[]") ?: "[]")
            } catch (_: Exception) {
                JSONArray()
            }

            for (i in 0 until existing.length()) {
                if (existing.optString(i) == id) return false
            }

            val updated = JSONArray()
            updated.put(id)
            val start = maxOf(0, existing.length() - (PROCESSED_IDS_LIMIT - 1))
            for (i in start until existing.length()) {
                updated.put(existing.optString(i))
            }
            prefs.edit().putString(PROCESSED_IDS_KEY, updated.toString()).apply()
            return true
        }
    }

    private fun registerToken(token: String) {
        Thread {
            try {
                val connection = (URL(PUSH_API + "/api/android/register").openConnection() as HttpURLConnection).apply {
                    requestMethod = "POST"
                    connectTimeout = 8000
                    readTimeout = 8000
                    doOutput = true
                    setRequestProperty("Content-Type", "application/json; charset=utf-8")
                    setRequestProperty("Accept", "application/json")
                    setRequestProperty("Origin", "https://aehamtech.top")
                }
                val payload = JSONObject().apply {
                    put("token", token)
                    put("app", "dolary-android")
                }.toString()
                connection.outputStream.use { it.write(payload.toByteArray(StandardCharsets.UTF_8)) }
                connection.responseCode
                connection.disconnect()
            } catch (_: Exception) {
                // Registration is retried automatically by FCM when a new token is issued.
            }
        }.start()
    }

    private fun saveNotification(title: String, body: String, url: String, id: String, imageUrl: String) {
        val prefs = getSharedPreferences(MainActivity.PREFS_NAME, Context.MODE_PRIVATE)
        val history = try {
            JSONArray(prefs.getString(MainActivity.KEY_NOTIFICATION_HISTORY, "[]") ?: "[]")
        } catch (_: Exception) {
            JSONArray()
        }

        history.put(JSONObject().apply {
            put("title", title)
            put("body", body)
            put("url", url)
            put("imageUrl", sanitizeImageUrl(imageUrl))
            put("id", id)
            put("broadcastId", id)
            put("time", java.text.SimpleDateFormat(
                "yyyy/MM/dd  HH:mm",
                java.util.Locale.getDefault()
            ).format(java.util.Date()))
            put("timestamp", System.currentTimeMillis())
            put("type", "broadcast")
        })

        val trimmed = JSONArray()
        val start = maxOf(0, history.length() - HISTORY_LIMIT)
        for (i in start until history.length()) {
            trimmed.put(history.getJSONObject(i))
        }
        prefs.edit().putString(MainActivity.KEY_NOTIFICATION_HISTORY, trimmed.toString()).apply()
    }

    private fun sanitizeImageUrl(value: String): String {
        val candidate = value.trim()
        if (candidate.isBlank()) return ""
        return try {
            val parsed = URL(candidate)
            if (parsed.protocol.equals("https", ignoreCase = true) || parsed.protocol.equals("http", ignoreCase = true)) {
                candidate.take(2000)
            } else {
                ""
            }
        } catch (_: Exception) {
            ""
        }
    }

    private fun loadNotificationImage(imageUrl: String): Bitmap? {
        val safeUrl = sanitizeImageUrl(imageUrl)
        if (safeUrl.isBlank()) return null

        var connection: HttpURLConnection? = null
        return try {
            val parsed = URL(safeUrl)
            connection = (parsed.openConnection() as? HttpURLConnection) ?: return null
            connection.requestMethod = "GET"
            connection.instanceFollowRedirects = false
            connection.connectTimeout = IMAGE_CONNECT_TIMEOUT_MS
            connection.readTimeout = IMAGE_READ_TIMEOUT_MS
            connection.useCaches = false
            connection.setRequestProperty("Accept", "image/jpeg,image/png,image/webp")
            connection.connect()

            val status = connection.responseCode
            if (status !in 200..299) return null

            val contentLength = connection.contentLengthLong
            if (contentLength > MAX_NOTIFICATION_IMAGE_BYTES) return null

            val output = ByteArrayOutputStream(
                if (contentLength in 1..65536) contentLength.toInt() else 32768
            )
            connection.inputStream.use { input ->
                val buffer = ByteArray(8192)
                var total = 0L
                while (true) {
                    val read = input.read(buffer)
                    if (read <= 0) break
                    total += read
                    if (total > MAX_NOTIFICATION_IMAGE_BYTES) return null
                    output.write(buffer, 0, read)
                }
            }

            val bytes = output.toByteArray()
            if (bytes.isEmpty() || bytes.size > MAX_NOTIFICATION_IMAGE_BYTES) return null

            val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
            if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return null

            var sample = 1
            val maxDimension = maxOf(bounds.outWidth, bounds.outHeight)
            while (maxDimension / sample > 1600) sample *= 2

            val options = BitmapFactory.Options().apply {
                inSampleSize = sample
                inPreferredConfig = Bitmap.Config.ARGB_8888
            }
            BitmapFactory.decodeByteArray(bytes, 0, bytes.size, options)
        } catch (_: Exception) {
            null
        } finally {
            try {
                connection?.disconnect()
            } catch (_: Exception) {
            }
        }
    }

    private fun showNotification(title: String, body: String, url: String, id: String, imageUrl: String) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) return
        if (!NotificationManagerCompat.from(this).areNotificationsEnabled()) return

        val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        val intent = Intent(this, MainActivity::class.java).apply {
            putExtra("notification_url", url)
            putExtra("notification_id", id)
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        val pendingIntent = PendingIntent.getActivity(
            this,
            id.hashCode(),
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val builder = Notification.Builder(this, MainActivity.NOTIFICATION_CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_notification_dolary)
            .setContentTitle(title)
            .setContentText(body)
            .setCategory(Notification.CATEGORY_MESSAGE)
            .setVisibility(Notification.VISIBILITY_PUBLIC)
            .setAutoCancel(true)
            .setContentIntent(pendingIntent)

        val image = if (imageUrl.isNotBlank()) loadNotificationImage(imageUrl) else null
        if (image != null) {
            builder.setStyle(Notification.BigPictureStyle().bigPicture(image))
        } else {
            builder.setStyle(Notification.BigTextStyle().bigText(body))
        }

        manager.notify(id.hashCode(), builder.build())
    }
}
