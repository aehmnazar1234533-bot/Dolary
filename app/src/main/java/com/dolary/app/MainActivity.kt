package com.dolary.app

import android.view.Gravity
import android.Manifest
import android.annotation.SuppressLint
import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Context
import android.content.ClipData
import android.content.Intent
import android.content.SharedPreferences
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.net.Uri
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.provider.Settings
import android.graphics.Color
import android.graphics.BitmapFactory
import android.graphics.drawable.GradientDrawable
import android.util.Base64
import android.util.Log
import androidx.core.content.FileProvider
import java.io.File
import java.io.FileOutputStream
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.View
import android.view.ViewGroup
import android.view.ViewOutlineProvider
import android.widget.FrameLayout
import android.widget.TextView
import android.widget.Toast
import android.webkit.JavascriptInterface
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import com.google.firebase.messaging.FirebaseMessaging
import com.google.android.gms.ads.AdListener
import com.google.android.gms.ads.AdRequest
import com.google.android.gms.ads.AdSize
import com.google.android.gms.ads.AdView
import androidx.activity.OnBackPressedCallback
import androidx.appcompat.app.AppCompatActivity
import androidx.core.app.NotificationManagerCompat
import androidx.core.view.WindowCompat
import androidx.core.splashscreen.SplashScreen.Companion.installSplashScreen
import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedReader
import java.io.InputStreamReader
import java.net.HttpURLConnection
import java.net.URL
import java.nio.charset.StandardCharsets
import java.util.Locale
import java.util.concurrent.Executors

class MainActivity : AppCompatActivity() {

    private lateinit var webView: WebView
    private lateinit var progressBar: View
    private lateinit var adContainer: FrameLayout
    private lateinit var nativeCalculatorContainer: FrameLayout
    private lateinit var nativeCalculator: NativeCalculatorView
    private enum class StartupState {
        APP_STARTING,
        APP_READY,
        APP_OFFLINE_READY,
        APP_ERROR
    }

    @Volatile private var startupState = StartupState.APP_STARTING
    private var adView: AdView? = null
    private var adFrameLabel: TextView? = null
    private var normalAdFrameDark: Boolean? = null
    private var calculatorAdView: AdView? = null
    private var calculatorAdRequested = false
    private var calculatorAdLoaded = false
    private var calculatorAdActive = false
    private var nativeCalculatorVisible = false
    private var adSuppressedByModal = false
    private var commercialAdOverrideActive = false
    private var normalAdLoaded = false
    private var normalAdHeightPx = 0
    // Fixed viewport clipping boundaries for the native banner. These are stored
    // in root coordinates so scroll-time clipping never loses its position when
    // the banner temporarily moves completely outside the viewport.
    private var nativeAdSafeTopPx = 0f
    private var nativeAdSafeBottomPx = 0f
    private var mainPageLoaded = false
    private var adConsentReady = false
    private var adsRequested = false
    private var adConsentStarted = false
    private lateinit var adMobConsentManager: AdMobConsentManager
    private lateinit var appOpenAdManager: AppOpenAdManager
    private lateinit var prefs: SharedPreferences
    private val mainHandler = Handler(Looper.getMainLooper())
    private val ratesExecutor = Executors.newSingleThreadExecutor()
    private val commercialExecutor = Executors.newSingleThreadExecutor()
    private val ratesRequestLock = Any()
    @Volatile private var activeRatesConnection: HttpURLConnection? = null
    private var pendingNotificationUrl: String? = null

    companion object {
        const val PREFS_NAME = "dolary_prefs"
        const val KEY_LAST_JSON = "last_rates_json"
        const val KEY_NOTIFICATIONS = "notifications_enabled"
        const val KEY_AUTO_UPDATE = "auto_update_enabled"
        const val KEY_INTERVAL_MIN = "update_interval_minutes"
        const val KEY_SELECTED_PROVINCE = "selected_province"
        const val KEY_FAVORITES = "favorites_json"
        const val KEY_NOTIFICATION_HISTORY = "notification_history"
        const val KEY_DARK_MODE = "dark_mode_last"
        const val KEY_PERMISSION_ASKED = "notification_permission_asked"
        const val RATES_URL = "https://dolary.aehmnazar-1234533.workers.dev/api/rates"
        const val NOTIFICATION_CHANNEL_ID = "dolary_rate_changes"
        const val COMMERCIAL_ADS_URL = "https://dolary.aehmnazar-1234533.workers.dev/api/v1/ads"
    }

    private fun installReleaseCrashCapture() {
        val previousHandler = Thread.getDefaultUncaughtExceptionHandler()
        Thread.setDefaultUncaughtExceptionHandler { thread, throwable ->
            try {
                val crashFile = File(filesDir, "dolary_release_crash.txt")
                crashFile.writeText(
                    "stage=main_activity\n" +
                        "thread=${thread.name}\n" +
                        "time=${System.currentTimeMillis()}\n" +
                        Log.getStackTraceString(throwable)
                )
            } catch (_: Exception) {
            }
            try {
                previousHandler?.uncaughtException(thread, throwable)
            } catch (_: Exception) {
                android.os.Process.killProcess(android.os.Process.myPid())
            }
        }
    }

    private fun showPreviousReleaseCrashIfAny() {
        try {
            val crashFile = File(filesDir, "dolary_release_crash.txt")
            if (!crashFile.exists()) return
            val crash = crashFile.readText()
            crashFile.delete()
            android.app.AlertDialog.Builder(this)
                .setTitle("Dolary — Release Crash")
                .setMessage(crash)
                .setPositiveButton("موافق", null)
                .show()
        } catch (_: Exception) {
        }
    }

    private fun consumeNotificationIntent(intent: Intent?) {
        val url = intent?.getStringExtra("notification_url")?.trim().orEmpty()
        val notificationId = intent?.getStringExtra("notification_id")?.trim().orEmpty()
        if (url.isBlank() && notificationId.isBlank()) return

        if (url.isNotBlank()) pendingNotificationUrl = url
        intent?.removeExtra("notification_url")
        intent?.removeExtra("notification_id")

        if (::webView.isInitialized && mainPageLoaded) {
            openPendingNotificationTarget()
        }
    }

    private fun openPendingNotificationTarget() {
        val rawUrl = pendingNotificationUrl?.trim().orEmpty()
        if (rawUrl.isBlank() || !::webView.isInitialized || !mainPageLoaded) return
        pendingNotificationUrl = null

        val uri = try {
            Uri.parse(rawUrl)
        } catch (_: Exception) {
            null
        } ?: return

        val scheme = uri.scheme?.lowercase(Locale.ROOT).orEmpty()
        if (scheme != "https" && scheme != "http") return

        val host = uri.host?.lowercase(Locale.ROOT).orEmpty()
        val isDolaryWebsite = host == "aehamtech.top" || host == "www.aehamtech.top"
        val isNotificationsTarget =
            isDolaryWebsite &&
                uri.path?.trimEnd('/') == "/dolary" &&
                (
                    uri.getQueryParameter("pwa-notifications") == "1" ||
                    uri.fragment.equals("pwa-notifications", ignoreCase = true)
                )

        if (isNotificationsTarget) {
            webView.evaluateJavascript(
                "window.activateScreen && window.activateScreen('notificationsScreen', {rememberPrevious:false});",
                null
            )
            return
        }

        try {
            startActivity(Intent(Intent.ACTION_VIEW, uri))
        } catch (_: Exception) {
            Toast.makeText(this, "تعذر فتح رابط الإشعار", Toast.LENGTH_SHORT).show()
        }
    }

    override fun onNewIntent(intent: Intent?) {
        super.onNewIntent(intent)
        setIntent(intent)
        consumeNotificationIntent(intent)
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        val splashScreen = installSplashScreen()
        super.onCreate(savedInstanceState)

        splashScreen.setKeepOnScreenCondition {
            startupState == StartupState.APP_STARTING
        }
        splashScreen.setOnExitAnimationListener { provider ->
            val splashView = provider.view
            val iconView = provider.iconView
            val interpolator = android.view.animation.PathInterpolator(0.20f, 0.90f, 0.30f, 1.00f)

            iconView?.animate()
                ?.alpha(0f)
                ?.scaleX(0.96f)
                ?.scaleY(0.96f)
                ?.setDuration(220L)
                ?.setInterpolator(interpolator)
                ?.start()

            splashView.animate()
                .alpha(0f)
                .setDuration(250L)
                .setInterpolator(interpolator)
                .withEndAction {
                    provider.remove()
                    startAdConsentAfterStartup()
                }
                .start()
        }

        installReleaseCrashCapture()
        setContentView(R.layout.main_screen)
        showPreviousReleaseCrashIfAny()

        prefs = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        createNotificationChannel()

        webView = findViewById(R.id.webView)
        progressBar = findViewById(R.id.progressBar)
        adContainer = findViewById(R.id.adContainer)
        nativeCalculatorContainer = findViewById(R.id.nativeCalculatorContainer)
        nativeCalculator = NativeCalculatorView(this)
        nativeCalculatorContainer.addView(nativeCalculator, FrameLayout.LayoutParams(-1, -1))
        adMobConsentManager = AdMobConsentManager(this)
        appOpenAdManager = AppOpenAdManager(prefs)
        setupAds()

        // Keep the WebView on the normal Android window layout.
        // The HTML bottom navigation is fixed to the WebView viewport and is
        // intentionally independent from WindowInsets/visualViewport changes.
        WindowCompat.setDecorFitsSystemWindows(window, true)
        // Keep the startup surface visually unified until the custom splash exits.
        applySystemBars(true)

        // Keep the native AdMob overlay locked to WebView scroll movement locally.
        // Re-querying getBoundingClientRect() through JS on every scroll frame causes
        // a one-frame lag, which makes the native banner visibly float/flicker.
        webView.setOnScrollChangeListener { _, _, scrollY, _, oldScrollY ->
            if (
                normalAdLoaded &&
                !calculatorAdActive &&
                !commercialAdOverrideActive &&
                !adSuppressedByModal &&
                adContainer.visibility == View.VISIBLE
            ) {
                val deltaY = scrollY - oldScrollY
                if (deltaY != 0) {
                    // Move the native overlay immediately with the WebView.
                    adContainer.translationY -= deltaY.toFloat()

                    // Recompute clipping from fixed viewport boundaries instead of
                    // accumulating a clipped Rect. The old approach clamped the Rect
                    // to zero when the ad left the viewport, then had no information
                    // left to restore it when the ad came back into view.
                    val height = adContainer.height.coerceAtLeast(1)
                    val currentTop = adContainer.translationY
                    val clipTop = (nativeAdSafeTopPx - currentTop)
                        .toInt()
                        .coerceIn(0, height)
                    val clipBottom = (nativeAdSafeBottomPx - currentTop)
                        .toInt()
                        .coerceIn(clipTop, height)
                    val currentClip = adContainer.clipBounds
                    val nextClip = android.graphics.Rect(
                        0,
                        clipTop,
                        adContainer.width.coerceAtLeast(1),
                        clipBottom
                    )
                    if (currentClip != nextClip) {
                        adContainer.clipBounds = nextClip
                    }
                }
            }
        }

        webView.settings.javaScriptEnabled = true
        webView.settings.domStorageEnabled = true
        webView.settings.allowFileAccess = false
        webView.settings.allowContentAccess = false
        // The page is bundled locally and does not need WebView network access.
        webView.settings.blockNetworkLoads = false
        // File-URL cross-origin access remains disabled by WebView defaults.
        // The bundled asset is loaded directly; JavaScript cannot access other files.
        webView.settings.javaScriptCanOpenWindowsAutomatically = false
        webView.settings.setSupportMultipleWindows(false)
        webView.settings.mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
        webView.settings.safeBrowsingEnabled = true
        webView.settings.loadsImagesAutomatically = true
        webView.settings.builtInZoomControls = false
        webView.settings.displayZoomControls = false
        webView.settings.setSupportZoom(false)
        webView.setBackgroundColor(Color.TRANSPARENT)

        webView.webViewClient = object : WebViewClient() {
            override fun onReceivedError(
                view: WebView?,
                request: WebResourceRequest?,
                error: android.webkit.WebResourceError?
            ) {
                if (request?.isForMainFrame == true && startupState == StartupState.APP_STARTING) {
                    updateSystemBars()
                    startupState = StartupState.APP_ERROR
                }
            }

            override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
                // The UI is fully local: never navigate away from the bundled page.
                val uri = request?.url ?: return true
                // Only the exact bundled HTML document is allowed to navigate inside this WebView.
                // All external URLs and other local files are blocked.
                val isBundledPage = uri.scheme == "file" &&
                    uri.host.isNullOrEmpty() &&
                    uri.path == "/android_asset/index.html"
                return !isBundledPage
            }

            override fun onPageCommitVisible(view: WebView?, url: String?) {
                if (startupState == StartupState.APP_STARTING) {
                    updateSystemBars()
                    startupState = if (hasInternetConnection()) {
                        StartupState.APP_READY
                    } else {
                        StartupState.APP_OFFLINE_READY
                    }
                }
            }

            override fun onPageFinished(view: WebView?, url: String?) {
                progressBar.visibility = View.GONE
                mainPageLoaded = true
                loadAdsWhenReady()
                webView.evaluateJavascript("(function(){try{if(window.posthog&&window.posthog.register){window.posthog.register({platform:'android_app',app_name:'dolary'});}}catch(e){}})();", null)
                webView.evaluateJavascript("(function(){try{var m=document.getElementById('provinceModal');if(m){m.classList.add('hidden');m.classList.remove('closing');m.style.pointerEvents='none';}}catch(e){}})();", null)
                webView.evaluateJavascript(
                    "window.initCommercialAdSlots && window.initCommercialAdSlots();",
                    null
                )
                loadCommercialAds()
                pushCachedDataToWebView()

                // Android-only hardening for the daily-card share button.
                // The APK owns this fallback so sharing does not depend on a dynamic JS listener
                // that may be missed during WebView startup. It replaces only that button's
                // existing listeners after the bundled page has loaded.
                webView.evaluateJavascript("""
                    (function(){
                        try{
                            var oldButton=document.getElementById('shareDailyCard');
                            if(!oldButton || oldButton.dataset.nativeAndroidShareBound==='1') return;
                            var button=oldButton.cloneNode(true);
                            button.dataset.nativeAndroidShareBound='1';
                            oldButton.parentNode.replaceChild(button,oldButton);
                            button.addEventListener('click',function(){
                                try{
                                    var canvas=document.getElementById('dailyShareCanvas');
                                    if(!canvas) throw new Error('canvas_missing');
                                    var dataUrl=canvas.toDataURL('image/jpeg',0.92);
                                    if(!dataUrl || dataUrl.indexOf('data:image/jpeg;base64,')!==0){
                                        throw new Error('jpeg_encode_failed');
                                    }
                                    var info=window.__dailyCardInfo||{};
                                    var province=String(info.province||'العراق');
                                    var rate=Number(info.rate);
                                    if(!Number.isFinite(rate)||rate<=0) throw new Error('rate_missing');
                                    var caption='الدولار اليوم في '+province+': '+Math.round(rate).toLocaleString('en-US')+' د.ع لكل 100 دولار. تابع دولاري: https://aehamtech.top/dolary/';
                                    if(!window.AndroidBridge || typeof window.AndroidBridge.shareDailyCard!=='function'){
                                        throw new Error('android_bridge_missing');
                                    }
                                    window.AndroidBridge.shareDailyCard(dataUrl,caption);
                                }catch(error){
                                    try{
                                        if(window.AndroidBridge && typeof window.AndroidBridge.showShareDailyCardError==='function'){
                                            window.AndroidBridge.showShareDailyCardError(String(error&&error.message||'share_failed'));
                                        }
                                    }catch(_){}
                                }
                            });
                        }catch(error){
                            try{
                                if(window.AndroidBridge && typeof window.AndroidBridge.showShareDailyCardError==='function'){
                                    window.AndroidBridge.showShareDailyCardError(String(error&&error.message||'bind_failed'));
                                }
                            }catch(_){}
                        }
                    })();
                """.trimIndent(), null)
                // Push cached data first; fresh rates and all network work continue in the background.
                fetchRates(showProgress = false)
                scheduleBackgroundUpdates()
                registerFirebasePushToken()
                openPendingNotificationTarget()

                // Align system bars with the user's last selected theme before the startup splash exits.
                updateSystemBars()
                startupState = if (hasInternetConnection()) {
                    StartupState.APP_READY
                } else {
                    StartupState.APP_OFFLINE_READY
                }
            }
        }

        webView.addJavascriptInterface(AndroidBridge(), "AndroidBridge")
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (nativeCalculatorVisible) {
                    nativeCalculatorVisible = false
                    nativeCalculatorContainer.visibility = View.GONE
                    webView.evaluateJavascript("window.activateScreen && window.activateScreen('homeScreen')", null)
                    return
                }
                webView.evaluateJavascript("(window.handleBack && window.handleBack()) === true") { result ->
                    if (result != "true") {
                        isEnabled = false
                        onBackPressedDispatcher.onBackPressed()
                    }
                }
            }
        })

        webView.loadUrl("file:///android_asset/index.html")
        consumeNotificationIntent(intent)
    }


    private fun registerFirebasePushToken() {
        try {
            FirebaseMessaging.getInstance().token
                .addOnSuccessListener { token ->
                    FirebaseTokenRegistrar.register(this, token, "main_activity")
                }
                .addOnFailureListener { error ->
                    Log.w("DolaryFCM", "token_received_failed type=${error.javaClass.simpleName}")
                }
        } catch (error: Exception) {
            Log.w("DolaryFCM", "registration_exception type=${error.javaClass.simpleName}")
        }
    }

    @Volatile
    private var latestCommercialRequestId = 0

    private fun loadCommercialAds(clearPrevious: Boolean = false) {
        if (!mainPageLoaded || isFinishing || isDestroyed) return

        val requestId = synchronized(this) {
            latestCommercialRequestId += 1
            latestCommercialRequestId
        }

        val provinceName = prefs.getString(KEY_SELECTED_PROVINCE, "بغداد").orEmpty()
        val province = AdProvinceMapper.toCampaignSlug(provinceName)
        if (province == null) {
            if (clearPrevious) {
                webView.evaluateJavascript(
                    "window.initCommercialAdSlots && window.initCommercialAdSlots('');",
                    null
                )
            }
            Log.w("DolaryCommercial", "Skipping campaign request: unsupported selected province")
            return
        }

        // Keep the currently valid campaign during ordinary refresh/resume.
        // On an actual province change, clear only campaigns that target another province.
        if (clearPrevious) {
            webView.evaluateJavascript(
                "window.initCommercialAdSlots && window.initCommercialAdSlots(" +
                    JSONObject.quote(province) + ");",
                null
            )
        }

        val placements = listOf("home_middle", "favorites")
        commercialExecutor.execute {
            placements.forEach { placement ->
                if (requestId != latestCommercialRequestId || isFinishing || isDestroyed) return@forEach

                try {
                    val url = URL(
                        COMMERCIAL_ADS_URL +
                            "?placement=" + Uri.encode(placement) +
                            "&platform=android&province=" + Uri.encode(province)
                    )

                    val connection = (url.openConnection() as HttpURLConnection).apply {
                        requestMethod = "GET"
                        connectTimeout = 10000
                        readTimeout = 12000
                        useCaches = false
                        setRequestProperty("Accept", "application/json")
                        setRequestProperty("Cache-Control", "no-cache")
                        setRequestProperty("User-Agent", "Dolary Android App/1.6")
                    }

                    try {
                        val code = connection.responseCode
                        if (code !in 200..299) throw IllegalStateException("HTTP " + code)

                        val response = BufferedReader(
                            InputStreamReader(connection.inputStream, StandardCharsets.UTF_8)
                        ).use { it.readText() }

                        val json = JSONObject(response)
                        json.put("province", province)
                        val payload = json.toString()

                        mainHandler.post {
                            if (requestId != latestCommercialRequestId || isFinishing || isDestroyed) return@post
                            val js =
                                "window.setCommercialAdData && window.setCommercialAdData(" +
                                    JSONObject.quote(placement) + "," +
                                    JSONObject.quote(payload) +
                                    ");"
                            webView.evaluateJavascript(js, null)
                        }
                    } finally {
                        connection.disconnect()
                    }
                } catch (error: Exception) {
                    Log.w("DolaryCommercial", "loadCommercialAds " + placement + " failed: " + error.message)
                    mainHandler.post {
                        if (requestId != latestCommercialRequestId || isFinishing || isDestroyed) return@post
                        val emptyPayload = JSONObject()
                            .put("ok", true)
                            .put("ads", org.json.JSONArray())
                            .put("province", province)
                            .toString()
                        val js =
                            "window.setCommercialAdData && window.setCommercialAdData(" +
                                JSONObject.quote(placement) + "," +
                                JSONObject.quote(emptyPayload) +
                                ");"
                        webView.evaluateJavascript(js, null)
                    }
                }
            }
        }
    }

    private fun postCommercialEvent(
        campaignId: String,
        metric: String,
        province: String,
        suppliedEventId: String
    ) {
        try {
            val connection = (URL("https://dolary.aehmnazar-1234533.workers.dev/api/v1/events").openConnection() as HttpURLConnection).apply {
                requestMethod = "POST"
                connectTimeout = 8000
                readTimeout = 8000
                doOutput = true
                setRequestProperty("Content-Type", "application/json; charset=utf-8")
                setRequestProperty("Accept", "application/json")
            }
            try {
                val eventId = suppliedEventId.ifBlank {
                    System.currentTimeMillis().toString() + "-" + campaignId
                }
                val payload = JSONObject().apply {
                    put(
                        "events",
                        JSONArray().put(
                            JSONObject().apply {
                                put("event_id", eventId)
                                put("metric", metric)
                                put("entity_type", "campaign")
                                put("entity_id", campaignId)
                                put("province_slug", province.ifBlank { "baghdad" })
                                put("value", 1)
                            }
                        )
                    )
                }.toString()
                connection.outputStream.use { it.write(payload.toByteArray(StandardCharsets.UTF_8)) }
                connection.responseCode
            } finally {
                connection.disconnect()
            }
        } catch (error: Exception) {
            Log.d("DolaryCommercial", "postCommercialEvent failed: ${error.message}")
        }
    }

    private fun styleNormalAdContainer() {
        val density = resources.displayMetrics.density
        val dark = (resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES
        val needsStyle = adFrameLabel == null ||
            normalAdFrameDark != dark ||
            adContainer.background !is GradientDrawable
        if (!needsStyle) {
            adFrameLabel?.visibility = View.VISIBLE
            adFrameLabel?.bringToFront()
            return
        }

        normalAdFrameDark = dark
        val surface = if (dark) Color.parseColor("#101A29") else Color.WHITE
        val border = if (dark) Color.parseColor("#1F3047") else Color.parseColor("#E6ECF4")
        val muted = if (dark) Color.parseColor("#9AA9BD") else Color.parseColor("#6A7789")

        adContainer.background = GradientDrawable().apply {
            shape = GradientDrawable.RECTANGLE
            cornerRadius = 18f * density
            setColor(surface)
            setStroke((density).toInt().coerceAtLeast(1), border)
        }
        adContainer.clipToOutline = true
        adContainer.outlineProvider = ViewOutlineProvider.BACKGROUND
        adContainer.clipChildren = true
        adContainer.clipToPadding = true

        val label = adFrameLabel ?: TextView(this).also { tv ->
            tv.text = "إعلان"
            tv.textSize = 8f
            tv.setTextColor(muted)
            tv.setTypeface(tv.typeface, android.graphics.Typeface.BOLD)
            tv.gravity = Gravity.CENTER
            tv.setPadding(
                (7f * density).toInt(),
                0,
                (7f * density).toInt(),
                0
            )
            tv.background = GradientDrawable().apply {
                shape = GradientDrawable.RECTANGLE
                cornerRadius = 999f
                setColor(surface)
                setStroke((density).toInt().coerceAtLeast(1), border)
            }
            tv.elevation = 2f * density
            adFrameLabel = tv
            adContainer.addView(
                tv,
                FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.WRAP_CONTENT,
                    (18f * density).toInt(),
                    Gravity.TOP or Gravity.END
                ).apply {
                    topMargin = (7f * density).toInt()
                    rightMargin = (9f * density).toInt()
                }
            )
            tv
        }

        label.visibility = View.VISIBLE
        label.bringToFront()
    }

    private fun layoutNormalBanner(
        banner: AdView,
        slotWidthPx: Int,
        slotHeightPx: Int,
        adHeightPx: Int
    ) {
        val density = resources.displayMetrics.density
        val bannerWidthPx = (banner.adSize?.getWidthInPixels(this) ?: slotWidthPx)
            .coerceAtMost(slotWidthPx)
        val usableHeight = slotHeightPx.coerceAtLeast(1)
        val targetHeight = adHeightPx.coerceAtMost(usableHeight)
        val topReservePx = (22f * density).toInt()
        val centeredFallbackTop = ((usableHeight - targetHeight) / 2).coerceAtLeast(0)
        val topMargin = if (usableHeight >= targetHeight + topReservePx + (4f * density).toInt()) {
            topReservePx
        } else {
            centeredFallbackTop
        }

        val bannerLp = banner.layoutParams as? FrameLayout.LayoutParams
            ?: FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
            )
        bannerLp.width = bannerWidthPx
        bannerLp.height = targetHeight
        bannerLp.gravity = Gravity.TOP or Gravity.CENTER_HORIZONTAL
        bannerLp.leftMargin = 0
        bannerLp.topMargin = topMargin
        bannerLp.rightMargin = 0
        bannerLp.bottomMargin = 0
        banner.layoutParams = bannerLp

        banner.clearAnimation()
        banner.translationX = 0f
        banner.translationY = 0f
        banner.scaleX = 1f
        banner.scaleY = 1f
    }

    private fun setupAds() {
        // The banner is created in code: AdView allows its unit ID and size to be set only once,
        // so we never set them in the XML as well.
        try {
            val banner = AdView(this)
            banner.adUnitId = "ca-app-pub-9157735624204920/8725638919"
            banner.setAdSize(getAdaptiveBannerSize())
            styleNormalAdContainer()
            adContainer.addView(
                banner,
                FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.WRAP_CONTENT,
                    ViewGroup.LayoutParams.WRAP_CONTENT,
                    android.view.Gravity.TOP or android.view.Gravity.CENTER_HORIZONTAL
                )
            )
            banner.adListener = object : AdListener() {
                override fun onAdLoaded() {
                    Log.d("DolaryAds", "Banner loaded")
                    if (!isFinishing && !isDestroyed) {
                        // The ad slot is reserved from app startup, so loading
                        // the ad never changes the WebView height or moves the fixed HTML nav.
                        normalAdHeightPx = banner.adSize?.getHeightInPixels(this@MainActivity)
                            ?.coerceAtLeast((40f * resources.displayMetrics.density).toInt())
                            ?: normalAdHeightPx.coerceAtLeast((40f * resources.displayMetrics.density).toInt())
                        normalAdLoaded = true
                        val adHeightDp = (normalAdHeightPx / resources.displayMetrics.density).coerceAtLeast(40f)
                        if (!calculatorAdActive) {
                            styleNormalAdContainer()
                            banner.visibility = View.VISIBLE
                            adContainer.visibility = View.INVISIBLE
                        }
                        webView.evaluateJavascript(
                            "window.setNativeAdHeight && window.setNativeAdHeight(" + adHeightDp + ");" +
                                "window.setNativeAdLoaded && window.setNativeAdLoaded(true);",
                            null
                        )
                    }
                }

                override fun onAdFailedToLoad(error: com.google.android.gms.ads.LoadAdError) {
                    Log.w(
                        "DolaryAds",
                        "Banner failed: code=" + error.code + ", domain=" + error.domain +
                            ", message=" + error.message + ", responseInfo=" + error.responseInfo
                    )
                    // Keep the reserved slot and WebView geometry stable even on failure.
                    normalAdLoaded = false
                    banner.visibility = View.GONE
                    if (!calculatorAdActive) adContainer.visibility = View.INVISIBLE
                    adsRequested = false
                    webView.evaluateJavascript("window.setNativeAdLoaded && window.setNativeAdLoaded(false);", null)
                }
            }
            adView = banner
            normalAdHeightPx = banner.adSize?.getHeightInPixels(this) ?: 0

            // Dedicated calculator AdMob unit. This does not change the calculator layout;
            // it only keeps the old normal banner out of the calculator.
            val calculatorBanner = AdView(this)
            calculatorBanner.adUnitId = "ca-app-pub-9157735624204920/1071081963"
            calculatorBanner.setAdSize(getCalculatorAdaptiveBannerSize())
            calculatorBanner.visibility = View.GONE
            calculatorBanner.adListener = object : AdListener() {
                override fun onAdLoaded() {
                    Log.d("DolaryAds", "Calculator banner loaded")
                    if (!isFinishing && !isDestroyed) {
                        calculatorAdRequested = false
                        calculatorAdLoaded = true
                        if (calculatorAdActive) {
                            calculatorBanner.visibility = View.VISIBLE
                            adView?.visibility = View.GONE
                            // setCalculatorAdSlotBounds() applies the exact window first.
                            adContainer.visibility =
                                if (adContainer.width > 0 && adContainer.height > 0) View.VISIBLE
                                else View.INVISIBLE
                        } else {
                            calculatorBanner.visibility = View.GONE
                        }
                    }
                }

                override fun onAdFailedToLoad(error: com.google.android.gms.ads.LoadAdError) {
                    Log.w(
                        "DolaryAds",
                        "Calculator banner failed: code=" + error.code +
                            ", domain=" + error.domain +
                            ", message=" + error.message
                    )
                    calculatorAdRequested = false
                    calculatorAdLoaded = false
                    calculatorBanner.visibility = View.GONE
                    adContainer.visibility = View.INVISIBLE
                }
            }
            adContainer.addView(
                calculatorBanner,
                FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.WRAP_CONTENT,
                    ViewGroup.LayoutParams.WRAP_CONTENT,
                    android.view.Gravity.CENTER
                )
            )
            calculatorAdView = calculatorBanner

            // The normal banner is positioned only over explicit HTML ad slots.
            adContainer.visibility = View.VISIBLE

            // Do not show the Google consent dialog over the startup splash.
            // Consent is started only after the local app UI is visible.
            adConsentReady = false
        } catch (_: Exception) {
            // Ads must never be able to crash the app.
            adContainer.visibility = View.GONE
        }
    }

    private fun startAdConsentAfterStartup() {
        if (adConsentStarted || isFinishing || isDestroyed) return
        adConsentStarted = true
        try {
            adMobConsentManager.gatherConsent {
                try {
                    adMobConsentManager.initializeAdsIfAllowed()
                    runOnUiThread {
                        if (isFinishing || isDestroyed) return@runOnUiThread
                        adConsentReady = adMobConsentManager.canRequestAds()
                        loadAdsWhenReady()
                        webView.evaluateJavascript(
                            "window.AndroidBridge && AndroidBridge.setPrivacyOptionsVisible && AndroidBridge.setPrivacyOptionsVisible(" + adMobConsentManager.privacyOptionsRequired() + ");",
                            null
                        )
                        requestNotificationPermissionAfterStartup()
                    }
                } catch (_: Exception) {
                    adConsentReady = false
                    requestNotificationPermissionAfterStartup()
                }
            }
        } catch (_: Exception) {
            adConsentReady = false
            requestNotificationPermissionAfterStartup()
        }
    }

    private fun requestNotificationPermissionAfterStartup() {
        mainHandler.postDelayed({
            if (isFinishing || isDestroyed) return@postDelayed
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
                prefs.getBoolean(KEY_NOTIFICATIONS, true) &&
                !prefs.getBoolean(KEY_PERMISSION_ASKED, false) &&
                checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
            ) {
                prefs.edit().putBoolean(KEY_PERMISSION_ASKED, true).apply()
                requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 7001)
            }
        }, 350L)
    }

    private fun loadAdsWhenReady() {
        if (!mainPageLoaded || !adConsentReady || adsRequested || isFinishing || isDestroyed) return
        val banner = adView ?: return
        Log.d("DolaryAds", "Requesting banner + app-open ads")
        adsRequested = true
        normalAdLoaded = false
        banner.visibility = View.GONE
        calculatorAdView?.visibility = View.GONE
        if (!calculatorAdActive) adContainer.visibility = View.INVISIBLE
        webView.evaluateJavascript("window.setNativeAdLoaded && window.setNativeAdLoaded(false);", null)
        banner.loadAd(AdRequest.Builder().build())
        appOpenAdManager.loadAd(this)
    }

    private fun loadCalculatorAdWhenReady() {
        // Calculator ads are intentionally disabled. The Native Calculator owns
        // the full calculator area and does not reserve or request an ad slot.
        calculatorAdRequested = false
        calculatorAdLoaded = false
        calculatorAdView?.visibility = View.GONE
        if (calculatorAdActive) adContainer.visibility = View.INVISIBLE
    }

    private fun getCalculatorAdaptiveBannerSize(): AdSize {
        val displayMetrics = resources.displayMetrics
        val widthPx = adContainer.width.takeIf { it > 0 } ?: displayMetrics.widthPixels
        val widthDp = (widthPx / displayMetrics.density).toInt().coerceAtLeast(320)
        return AdSize.getCurrentOrientationAnchoredAdaptiveBannerAdSize(this, widthDp)
    }

    private fun getAdaptiveBannerSize(): AdSize {
        val displayMetrics = resources.displayMetrics
        val density = displayMetrics.density
        val measuredWidthDp = adContainer.width
            .takeIf { it > 0 }
            ?.div(density)
            ?.toInt()
        val viewportWidthDp = measuredWidthDp
            ?: (displayMetrics.widthPixels / density).toInt()
        val appShellWidthDp = viewportWidthDp.coerceAtMost(520)
        val horizontalContentInsetDp = if (appShellWidthDp <= 360) 24 else 32
        val adWidthDp = (appShellWidthDp - horizontalContentInsetDp).coerceAtLeast(1)
        return AdSize.getLargeAnchoredAdaptiveBannerAdSize(this, adWidthDp)
    }

    private fun isSystemDark(): Boolean =
        (resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES

    private fun updateSystemBars() {
        // Start from the last theme the UI chose; the page corrects it right after it loads.
        applySystemBars(prefs.getBoolean(KEY_DARK_MODE, isSystemDark()))
    }

    private fun applySystemBars(dark: Boolean) {
        // Status bar matches the top bar, navigation bar matches the page background.
        val controller = WindowCompat.getInsetsController(window, window.decorView)
        controller.isAppearanceLightStatusBars = !dark
        controller.isAppearanceLightNavigationBars = !dark
    }

    override fun onStart() {
        super.onStart()
        if (mainPageLoaded && adConsentReady && ::adMobConsentManager.isInitialized && adMobConsentManager.canRequestAds()) {
            appOpenAdManager.showAdIfAvailable(this)
        }
    }

    override fun onConfigurationChanged(newConfig: Configuration) {
        super.onConfigurationChanged(newConfig)
        // Device switched between light/dark: tell the page so "follow device" updates live.
        webView.evaluateJavascript("window.onSystemThemeChanged && window.onSystemThemeChanged()", null)
        if (::nativeCalculator.isInitialized && nativeCalculatorVisible) {
            nativeCalculatorContainer.removeAllViews()
            nativeCalculator = NativeCalculatorView(this)
            nativeCalculatorContainer.addView(nativeCalculator, FrameLayout.LayoutParams(-1, -1))
        }
    }

    inner class AndroidBridge {
        @JavascriptInterface
        fun setNativeCalculatorVisible(visible: Boolean) {
            runOnUiThread {
                nativeCalculatorVisible = visible
                nativeCalculatorContainer.visibility = if (visible) View.VISIBLE else View.GONE

                // The calculator itself is native. Keep the old WebView calculator alive
                // for its existing navigation/ad geometry logic, but hide only its visual
                // surface and input while the native screen is shown.
                val nativeVisibleJs = if (visible) "true" else "false"
                webView.evaluateJavascript(
                    """
                    (function(){
                        try{
                            var screen=document.getElementById('calculatorScreen');
                            if(!screen) return;
                            if($nativeVisibleJs){
                                screen.style.opacity='0';
                                screen.style.pointerEvents='none';
                            }else{
                                screen.style.opacity='';
                                screen.style.pointerEvents='';
                            }
                        }catch(_){}
                    })();
                    """.trimIndent(),
                    null
                )

                if (visible) nativeCalculator.refreshFromPrefs()
            }
        }

        @JavascriptInterface
        fun setCalculatorAdMode(calculatorActive: Boolean) {
            runOnUiThread {
                this@MainActivity.calculatorAdActive = calculatorActive
                // No calculator ad: always keep the shared ad container hidden on this screen.
                val lp = adContainer.layoutParams as FrameLayout.LayoutParams

                if (calculatorActive) {
                    // The HTML calculator slot supplies the exact remaining strip
                    // between the fixed top bar and the summary cards.
                    lp.width = 0
                    lp.height = 0
                    lp.leftMargin = 0
                    lp.rightMargin = 0
                    lp.topMargin = 0
                    lp.bottomMargin = 0
                    lp.gravity = android.view.Gravity.TOP or android.view.Gravity.START

                    adView?.visibility = View.GONE
                    calculatorAdView?.visibility = if (calculatorAdLoaded) View.VISIBLE else View.GONE
                    adContainer.setPadding(0, 0, 0, 0)
                    adContainer.clipChildren = true
                    adContainer.clipToPadding = true
                    adContainer.clipBounds = null
                    adContainer.background = android.graphics.drawable.ColorDrawable(android.graphics.Color.TRANSPARENT)
                    adContainer.visibility = View.INVISIBLE
                } else {
                    calculatorAdView?.visibility = View.GONE
                    adView?.visibility = if (normalAdLoaded) View.VISIBLE else View.GONE
                    adContainer.setPadding(0, 0, 0, 0)
                    adContainer.clipBounds = null
                    adContainer.background = android.graphics.drawable.ColorDrawable(android.graphics.Color.TRANSPARENT)
                    adContainer.visibility = View.INVISIBLE
                    lp.width = 0
                    lp.height = 0
                    lp.leftMargin = 0
                    lp.rightMargin = 0
                    lp.topMargin = 0
                    lp.bottomMargin = 0
                    lp.gravity = android.view.Gravity.TOP or android.view.Gravity.START
                }

                adContainer.layoutParams = lp
                if (!calculatorActive) adContainer.bringToFront()
            }
        }

        @JavascriptInterface
        fun setCalculatorAdSlotBounds(
            left: Float,
            top: Float,
            width: Float,
            height: Float,
            visible: Boolean
        ) {
            runOnUiThread {
                if (!calculatorAdActive) return@runOnUiThread
                val calculatorBanner = calculatorAdView ?: return@runOnUiThread
                if (!visible || width <= 0f || height <= 0f) {
                    adContainer.visibility = View.INVISIBLE
                    calculatorBanner.visibility = View.GONE
                    return@runOnUiThread
                }

                // JS getBoundingClientRect() reports WebView CSS pixels, which are
                // not always equal to Android dp on devices with a non-1:1 WebView scale.
                // Use the WebView's actual rendering scale so the native ad window lands
                // on the exact same rectangle as the HTML slot.
                val webScale = webView.scale.takeIf { it.isFinite() && it > 0f } ?: 1f
                val webLocation = IntArray(2)
                val rootLocation = IntArray(2)
                webView.getLocationOnScreen(webLocation)
                findViewById<View>(R.id.root).getLocationOnScreen(rootLocation)

                val slotWidthPx = (width * webScale).toInt().coerceAtLeast(1)
                val slotHeightPx = (height * webScale).toInt().coerceAtLeast(1)
                val lp = adContainer.layoutParams as FrameLayout.LayoutParams
                lp.width = slotWidthPx
                lp.height = slotHeightPx
                lp.leftMargin = (webLocation[0] - rootLocation[0] + left * webScale).toInt()
                lp.topMargin = (webLocation[1] - rootLocation[1] + top * webScale).toInt()
                lp.rightMargin = 0
                lp.bottomMargin = 0
                lp.gravity = android.view.Gravity.TOP or android.view.Gravity.START

                adContainer.clipChildren = true
                adContainer.clipToPadding = true
                adContainer.clipBounds = android.graphics.Rect(0, 0, slotWidthPx, slotHeightPx)
                adContainer.setPadding(0, 0, 0, 0)
                adContainer.background = android.graphics.drawable.ColorDrawable(android.graphics.Color.TRANSPARENT)

                val slotWidthDp = width.toInt().coerceAtLeast(320)
                try {
                    calculatorBanner.setAdSize(
                        AdSize.getCurrentOrientationAnchoredAdaptiveBannerAdSize(
                            this@MainActivity,
                            slotWidthDp
                        )
                    )
                } catch (_: Exception) {
                    // Keep the already-created adaptive size as a safe fallback.
                }

                val bannerWidthPx = (calculatorBanner.adSize?.getWidthInPixels(this@MainActivity)
                    ?: slotWidthPx).coerceAtMost(slotWidthPx)
                val bannerHeightPx = (calculatorBanner.adSize?.getHeightInPixels(this@MainActivity)
                    ?: (50f * resources.displayMetrics.density).toInt()).coerceAtMost(slotHeightPx)

                val bannerLp = calculatorBanner.layoutParams as? FrameLayout.LayoutParams
                    ?: FrameLayout.LayoutParams(
                        ViewGroup.LayoutParams.WRAP_CONTENT,
                        ViewGroup.LayoutParams.WRAP_CONTENT
                    )
                bannerLp.width = bannerWidthPx
                bannerLp.height = bannerHeightPx
                bannerLp.gravity = Gravity.CENTER
                bannerLp.leftMargin = 0
                bannerLp.topMargin = 0
                bannerLp.rightMargin = 0
                bannerLp.bottomMargin = 0
                calculatorBanner.layoutParams = bannerLp

                val currentLp = adContainer.layoutParams as? FrameLayout.LayoutParams
                val changed = currentLp == null ||
                    currentLp.width != lp.width ||
                    currentLp.height != lp.height ||
                    currentLp.leftMargin != lp.leftMargin ||
                    currentLp.topMargin != lp.topMargin
                if (changed) {
                    adContainer.layoutParams = lp
                }

                if (calculatorAdLoaded) {
                    adView?.visibility = View.GONE
                    calculatorBanner.visibility = View.VISIBLE
                    adContainer.bringToFront()
                    adContainer.visibility = View.VISIBLE
                } else {
                    calculatorBanner.visibility = View.GONE
                    adContainer.visibility = View.INVISIBLE
                    loadCalculatorAdWhenReady()
                }
            }
        }

        @JavascriptInterface
        fun setAdSlotBounds(
            left: Float,
            top: Float,
            width: Float,
            height: Float,
            visible: Boolean,
            clipTop: Float,
            clipBottom: Float
        ) {
            runOnUiThread {
                if (calculatorAdActive) return@runOnUiThread
                if (commercialAdOverrideActive) {
                    adView?.visibility = View.GONE
                    adContainer.visibility = View.INVISIBLE
                    return@runOnUiThread
                }
                if (adSuppressedByModal) {
                    adView?.visibility = View.INVISIBLE
                    adContainer.visibility = View.INVISIBLE
                    return@runOnUiThread
                }
                if (!visible || width <= 0f || height <= 0f || !normalAdLoaded) {
                    adContainer.visibility = View.INVISIBLE
                    return@runOnUiThread
                }

                val density = resources.displayMetrics.density
                // getBoundingClientRect() is reported in CSS pixels; this WebView uses
                // the device-density mapping for its bundled viewport. Do not multiply
                // by WebView.scale again here, or high-density devices double-scale the
                // native overlay and push it off the HTML slot.
                val pixelsPerCssPixel = density
                val webLocation = IntArray(2)
                val rootLocation = IntArray(2)
                webView.getLocationOnScreen(webLocation)
                findViewById<View>(R.id.root).getLocationOnScreen(rootLocation)

                val slotWidthPx = (width * pixelsPerCssPixel).toInt().coerceAtLeast(1)
                val slotHeightPx = (height * pixelsPerCssPixel).toInt().coerceAtLeast(1)
                val targetX = webLocation[0] - rootLocation[0] + left * pixelsPerCssPixel
                val targetY = webLocation[1] - rootLocation[1] + top * pixelsPerCssPixel
                val actualAdHeightPx = normalAdHeightPx.coerceAtLeast((40f * density).toInt())

                // The HTML rect uses physical left/top coordinates. Use LEFT (not START)
                // so RTL layout direction cannot mirror the native overlay.
                val currentLp = adContainer.layoutParams as? FrameLayout.LayoutParams
                val containerSizeChanged = currentLp == null ||
                    currentLp.width != slotWidthPx ||
                    currentLp.height != slotHeightPx
                if (containerSizeChanged) {
                    val nextLp = if (currentLp != null) {
                        FrameLayout.LayoutParams(currentLp)
                    } else {
                        FrameLayout.LayoutParams(slotWidthPx, slotHeightPx)
                    }
                    nextLp.width = slotWidthPx
                    nextLp.height = slotHeightPx
                    nextLp.leftMargin = 0
                    nextLp.topMargin = 0
                    nextLp.rightMargin = 0
                    nextLp.bottomMargin = 0
                    nextLp.gravity = Gravity.TOP or Gravity.LEFT
                    adContainer.layoutParams = nextLp
                }

                val clipTopPx = (clipTop * pixelsPerCssPixel).toInt().coerceIn(0, slotHeightPx)
                val clipBottomPx = (clipBottom * pixelsPerCssPixel).toInt().coerceIn(clipTopPx, slotHeightPx)

                // Store the fixed viewport clipping boundaries in root coordinates.
                // They remain stable while the HTML document scrolls.
                nativeAdSafeTopPx = targetY + clipTopPx
                nativeAdSafeBottomPx = targetY + clipBottomPx

                val nextClipBounds = android.graphics.Rect(0, clipTopPx, slotWidthPx, clipBottomPx)
                styleNormalAdContainer()
                adContainer.clipChildren = true
                adContainer.clipToPadding = true
                if (adContainer.clipBounds != nextClipBounds) {
                    adContainer.clipBounds = nextClipBounds
                }
                adContainer.setPadding(0, 0, 0, 0)

                adView?.let { banner ->
                    val bannerLp = banner.layoutParams as? FrameLayout.LayoutParams
                    val expectedBannerWidth = (banner.adSize?.getWidthInPixels(this@MainActivity) ?: slotWidthPx)
                        .coerceAtMost(slotWidthPx)
                    val expectedBannerHeight = actualAdHeightPx.coerceAtMost(slotHeightPx)
                    val bannerSizeChanged = containerSizeChanged ||
                        bannerLp == null ||
                        bannerLp.width != expectedBannerWidth ||
                        bannerLp.height != expectedBannerHeight
                    if (bannerSizeChanged) {
                        layoutNormalBanner(banner, slotWidthPx, slotHeightPx, actualAdHeightPx)
                    }
                    if (banner.visibility != View.VISIBLE) banner.visibility = View.VISIBLE
                }

                // Translation updates the on-screen position without requesting a full
                // FrameLayout measure/layout pass for every scroll frame.
                adContainer.translationX = targetX
                adContainer.translationY = targetY
                adContainer.visibility = View.VISIBLE
                adFrameLabel?.bringToFront()
            }
        }
        @JavascriptInterface
        fun setCommercialAdOverride(active: Boolean) {
            runOnUiThread {
                if (calculatorAdActive || adSuppressedByModal) return@runOnUiThread
                commercialAdOverrideActive = active
                if (active) {
                    adView?.visibility = View.GONE
                    adContainer.visibility = View.INVISIBLE
                    return@runOnUiThread
                }
                adView?.visibility = if (normalAdLoaded) View.VISIBLE else View.GONE
                adContainer.visibility = View.INVISIBLE
            }
        }

        @JavascriptInterface
        fun setAdModalOpen(open: Boolean) {
            runOnUiThread {
                if (calculatorAdActive) return@runOnUiThread
                adSuppressedByModal = open
                if (open) {
                    adView?.visibility = View.INVISIBLE
                    adContainer.visibility = View.INVISIBLE
                } else {
                    // The WebView will immediately report the current HTML ad slot bounds again.
                    webView.evaluateJavascript(
                        "window.requestNativeAdSlotSync && window.requestNativeAdSlotSync();",
                        null
                    )
                }
            }
        }

        @JavascriptInterface
        fun setCalculatorBannerVisible(visible: Boolean) {
            runOnUiThread {
                if (calculatorAdActive) {
                    calculatorAdView?.visibility = if (visible) View.VISIBLE else View.INVISIBLE
                    if (visible && calculatorAdView != null && adConsentReady) loadCalculatorAdWhenReady()
                } else {
                    adView?.visibility = if (visible && normalAdLoaded) View.VISIBLE else View.INVISIBLE
                    adContainer.visibility = if (visible && normalAdLoaded) View.VISIBLE else View.INVISIBLE
                    if (visible && adView != null && adConsentReady && !adsRequested) loadAdsWhenReady()
                }
            }
        }

        @JavascriptInterface
        fun refreshRates() {
            runOnUiThread { fetchRates() }
        }

        @JavascriptInterface
        fun setNotificationsEnabled(enabled: Boolean) {
            prefs.edit().putBoolean(KEY_NOTIFICATIONS, enabled).apply()
            if (enabled) {
                createNotificationChannel()
                runOnUiThread { requestNotificationPermissionIfNeeded() }
                scheduleBackgroundUpdates()
            }
        }

        @JavascriptInterface
        fun setAutoUpdateEnabled(enabled: Boolean) {
            prefs.edit().putBoolean(KEY_AUTO_UPDATE, enabled).apply()
            if (enabled) scheduleBackgroundUpdates() else cancelBackgroundUpdates()
        }

        @JavascriptInterface
        fun setUpdateIntervalMinutes(minutes: Int) {
            val safe = when (minutes) {
                40 -> 40
                else -> 40
            }
            prefs.edit().putInt(KEY_INTERVAL_MIN, safe).apply()
            if (prefs.getBoolean(KEY_AUTO_UPDATE, true)) {
                RateWorker.cancel(applicationContext)
                RateWorker.schedule(applicationContext, safe)
            }
        }

        @JavascriptInterface
        fun setSelectedProvince(name: String) {
            val previousProvince = prefs.getString(KEY_SELECTED_PROVINCE, "بغداد")
            prefs.edit().putString(KEY_SELECTED_PROVINCE, name).apply()
            runOnUiThread {
                if (::nativeCalculator.isInitialized && nativeCalculatorVisible) nativeCalculator.refreshFromPrefs()
                if (mainPageLoaded) loadCommercialAds(clearPrevious = previousProvince != name)
            }
        }

        @JavascriptInterface
        fun setFavorites(json: String) {
            prefs.edit().putString(KEY_FAVORITES, json).apply()
        }

        @JavascriptInterface
        fun setQuietHours(enabled: Boolean, start: String, end: String) {
            val validTime = Regex("^(?:[01]\\d|2[0-3]):[0-5]\\d$")
            if (!validTime.matches(start) || !validTime.matches(end) || start == end) return
            prefs.edit().putBoolean("quiet_hours_enabled", enabled).putString("quiet_hours_start", start).putString("quiet_hours_end", end).apply()
        }

        @JavascriptInterface
        fun setTargetAlert(rate: Int, direction: String, province: String) {
            if (rate <= 0 || province.isBlank()) return
            val safeDirection = if (direction == "below") "below" else "above"
            prefs.edit()
                .putInt("target_alert_rate", rate)
                .putString("target_alert_direction", safeDirection)
                .putString("target_alert_province", province)
                .putBoolean("target_alert_enabled", true)
                .apply()
        }

        @JavascriptInterface
        fun areNotificationsAllowed(): Boolean {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
                checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
            ) return false
            if (!NotificationManagerCompat.from(this@MainActivity).areNotificationsEnabled()) return false
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                val channel = (getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager)
                    .getNotificationChannel(NOTIFICATION_CHANNEL_ID)
                if (channel != null && channel.importance == NotificationManager.IMPORTANCE_NONE) return false
            }
            return true
        }

        @JavascriptInterface
        fun openNotificationSettings() {
            runOnUiThread {
                try {
                    val intent = Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).apply {
                        putExtra(Settings.EXTRA_APP_PACKAGE, packageName)
                    }
                    startActivity(intent)
                } catch (_: Exception) {
                }
            }
        }

        @JavascriptInterface
        fun requestNotificationPermission() {
            runOnUiThread { requestNotificationPermissionIfNeeded() }
        }

        @JavascriptInterface
        fun setDarkMode(dark: Boolean) {
            prefs.edit().putBoolean(KEY_DARK_MODE, dark).apply()
            runOnUiThread {
                applySystemBars(dark)
                if (::nativeCalculator.isInitialized && nativeCalculatorVisible) {
                    nativeCalculatorContainer.removeAllViews()
                    nativeCalculator = NativeCalculatorView(this@MainActivity)
                    nativeCalculatorContainer.addView(
                        nativeCalculator,
                        FrameLayout.LayoutParams(-1, -1)
                    )
                    nativeCalculator.refreshFromPrefs()
                }
            }
        }


        @JavascriptInterface
        fun setPrivacyOptionsVisible(visible: Boolean) {
            runOnUiThread {
                webView.evaluateJavascript("window.setPrivacyOptionsVisible && window.setPrivacyOptionsVisible($visible);", null)
            }
        }

        @JavascriptInterface
        fun reloadCommercialAds() {
            loadCommercialAds()
        }

        @JavascriptInterface
        fun trackCommercialAdEvent(
            campaignId: String?,
            metric: String?,
            province: String?,
            eventId: String?
        ) {
            val idValue = campaignId?.trim().orEmpty()
            val metricValue = metric?.trim().orEmpty()
            val provinceValue = province?.trim().orEmpty()
            val eventIdValue = eventId?.trim().orEmpty()
            if (idValue.isBlank()) return
            if (metricValue != "ad_impression" && metricValue != "ad_click") return
            commercialExecutor.execute {
                postCommercialEvent(idValue, metricValue, provinceValue, eventIdValue)
            }
        }

        @JavascriptInterface
        fun openCommercialAd(url: String?) {
            runOnUiThread {
                try {
                    val value = url?.trim().orEmpty()
                    if (!value.startsWith("https://") && !value.startsWith("http://")) return@runOnUiThread
                    startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(value)))
                } catch (_: Exception) {
                }
            }
        }

        @JavascriptInterface
        fun openDolaryWebsite() {
            runOnUiThread {
                try {
                    startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("https://aehamtech.top/dolary/")))
                } catch (_: Exception) {
                }
            }
        }

        @JavascriptInterface
        fun shareDolaryWebsite() {
            runOnUiThread {
                try {
                    val shareIntent = Intent(Intent.ACTION_SEND).apply {
                        type = "text/plain"
                        putExtra(Intent.EXTRA_SUBJECT, "موقع دولاري - أسعار الدولار في العراق")
                        putExtra(Intent.EXTRA_TEXT, "تابع أسعار الدولار في محافظات العراق عبر موقع دولاري:\nhttps://aehamtech.top/dolary/")
                    }
                    startActivity(Intent.createChooser(shareIntent, "مشاركة موقع دولاري"))
                } catch (_: Exception) {
                }
            }
        }


        @JavascriptInterface
        fun getDailyCardLogoBase64(): String {
            return try {
                val pngBytes = resources.openRawResource(R.drawable.dolary_visual).use { it.readBytes() }
                val pngBase64 = Base64.encodeToString(pngBytes, Base64.NO_WRAP)
                val svg = "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 1024 1024\"><image href=\"data:image/png;base64,$pngBase64\" x=\"0\" y=\"0\" width=\"1024\" height=\"1024\" preserveAspectRatio=\"xMidYMid meet\"/></svg>"
                Base64.encodeToString(svg.toByteArray(StandardCharsets.UTF_8), Base64.NO_WRAP)
            } catch (_: Exception) {
                ""
            }
        }

        @JavascriptInterface
        fun showShareDailyCardError(stage: String) {
            Log.e("DolaryShare", "shareDailyCard JS stage failed: $stage")
            runOnUiThread {
                Toast.makeText(
                    this@MainActivity,
                    "تعذرت مشاركة بطاقة اليوم، حاول مرة ثانية",
                    Toast.LENGTH_SHORT
                ).show()
            }
        }

        @JavascriptInterface
        fun shareDailyCard(base64Image: String, caption: String) {
            val encodedImage = base64Image.substringAfter("base64,", base64Image).trim()
            if (encodedImage.isBlank()) {
                Log.w("DolaryShare", "shareDailyCard: empty image payload")
                runOnUiThread {
                    Toast.makeText(
                        this@MainActivity,
                        "صورة البطاقة فارغة، حاول مرة ثانية",
                        Toast.LENGTH_SHORT
                    ).show()
                }
                return
            }

            if (encodedImage.length > 16_000_000) {
                Log.w("DolaryShare", "shareDailyCard: payload too large, chars=${encodedImage.length}")
                runOnUiThread {
                    Toast.makeText(
                        this@MainActivity,
                        "حجم صورة البطاقة كبير، أعد المحاولة",
                        Toast.LENGTH_SHORT
                    ).show()
                }
                return
            }

            Thread({
                var createdFile: File? = null
                try {
                    Log.d("DolaryShare", "shareDailyCard: decoding payload")
                    val bytes = Base64.decode(encodedImage, Base64.DEFAULT)
                    Log.d("DolaryShare", "shareDailyCard: decoded bytes=${bytes.size}")

                    if (bytes.isEmpty() || bytes.size > 12 * 1024 * 1024) {
                        throw IllegalArgumentException("حجم الصورة غير صالح")
                    }

                    // Read only image metadata. Do not decode the full bitmap into memory.
                    val bounds = BitmapFactory.Options().apply {
                        inJustDecodeBounds = true
                    }
                    BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)

                    val mimeType = bounds.outMimeType
                    if (bounds.outWidth <= 0 || bounds.outHeight <= 0 ||
                        bounds.outWidth > 5000 || bounds.outHeight > 5000 ||
                        mimeType.isNullOrBlank() || !mimeType.startsWith("image/")
                    ) {
                        Log.w(
                            "DolaryShare",
                            "shareDailyCard: invalid image metadata width=${bounds.outWidth}, " +
                                "height=${bounds.outHeight}, mime=$mimeType"
                        )
                        throw IllegalArgumentException("صيغة صورة البطاقة غير صالحة")
                    }

                    Log.d(
                        "DolaryShare",
                        "shareDailyCard: image=${bounds.outWidth}x${bounds.outHeight}, mime=$mimeType"
                    )

                    val extension = when (mimeType.lowercase(Locale.ROOT)) {
                        "image/png" -> "png"
                        "image/webp" -> "webp"
                        "image/gif" -> "gif"
                        else -> "jpg"
                    }
                    val outputMimeType = mimeType.lowercase(Locale.ROOT)

                    val shareDirectory = File(cacheDir, "shared").apply {
                        if (!exists() && !mkdirs()) {
                            throw IllegalStateException("تعذر إنشاء مجلد المشاركة")
                        }
                    }

                    shareDirectory.listFiles()?.filter {
                        it.name.startsWith("dolary-daily-card-") &&
                            System.currentTimeMillis() - it.lastModified() > 2L * 24 * 60 * 60 * 1000
                    }?.forEach { stale ->
                        stale.delete()
                    }

                    val outputFile = File(
                        shareDirectory,
                        "dolary-daily-card-${System.currentTimeMillis()}.$extension"
                    )
                    createdFile = outputFile

                    FileOutputStream(outputFile).use { output ->
                        output.write(bytes)
                        output.flush()
                    }

                    Log.d("DolaryShare", "shareDailyCard: file=${outputFile.absolutePath}")

                    val imageUri = FileProvider.getUriForFile(
                        this@MainActivity,
                        "${packageName}.fileprovider",
                        outputFile
                    )
                    Log.d("DolaryShare", "shareDailyCard: uri=$imageUri")

                    val shareIntent = Intent(Intent.ACTION_SEND).apply {
                        type = outputMimeType
                        putExtra(Intent.EXTRA_STREAM, imageUri)
                        putExtra(Intent.EXTRA_TEXT, caption.take(2000))
                        clipData = ClipData.newUri(contentResolver, "بطاقة دولاري", imageUri)
                        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                    }

                    val chooser = Intent.createChooser(
                        shareIntent,
                        "مشاركة بطاقة دولاري"
                    ).apply {
                        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                    }

                    runOnUiThread {
                        try {
                            if (isFinishing || isDestroyed) {
                                Log.w("DolaryShare", "shareDailyCard: activity unavailable")
                                outputFile.delete()
                                return@runOnUiThread
                            }

                            Log.d("DolaryShare", "shareDailyCard: opening chooser")
                            startActivity(chooser)
                        } catch (error: Exception) {
                            Log.e(
                                "DolaryShare",
                                "shareDailyCard: failed to open chooser",
                                error
                            )
                            outputFile.delete()
                            Toast.makeText(
                                this@MainActivity,
                                "تعذر فتح قائمة المشاركة: ${error.localizedMessage ?: "خطأ غير معروف"}",
                                Toast.LENGTH_LONG
                            ).show()
                        }
                    }
                } catch (error: Exception) {
                    Log.e(
                        "DolaryShare",
                        "shareDailyCard: failed to prepare share file",
                        error
                    )
                    createdFile?.delete()
                    runOnUiThread {
                        Toast.makeText(
                            this@MainActivity,
                            "تعذر تجهيز بطاقة المشاركة: ${error.localizedMessage ?: "خطأ غير معروف"}",
                            Toast.LENGTH_LONG
                        ).show()
                    }
                }
            }, "dolary-card-share").start()
        }

        @JavascriptInterface
        fun openPrivacyPolicy() {
            runOnUiThread {
                try {
                    startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("https://aehamtech.top/dolary/privacy_policy.html")))
                } catch (_: Exception) {
                }
            }
        }

        @JavascriptInterface
        fun openDeveloperWhatsApp() {
            runOnUiThread {
                try {
                    val message = Uri.encode("مرحباً، لدي اقتراح أو طلب تطوير بخصوص تطبيق دولاري.")
                    val whatsappUri = Uri.parse("https://wa.me/9647866606413?text=$message")
                    startActivity(Intent(Intent.ACTION_VIEW, whatsappUri))
                } catch (_: Exception) {
                }
            }
        }

        @JavascriptInterface
        fun showPrivacyOptions() {
            runOnUiThread { adMobConsentManager.showPrivacyOptionsForm() }
        }

        @JavascriptInterface
        fun isSystemDark(): Boolean = this@MainActivity.isSystemDark()
    }

    @Deprecated("Use the notification permission result to refresh the settings hint.")
    override fun onRequestPermissionsResult(
        requestCode: Int,
        permissions: Array<out String>,
        grantResults: IntArray
    ) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode == 7001 && ::webView.isInitialized && !isFinishing && !isDestroyed) {
            webView.evaluateJavascript(
                "window.refreshNotificationPermissionStatus && window.refreshNotificationPermissionStatus();",
                null
            )
        }
    }

    private fun requestNotificationPermissionIfNeeded() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) {
            prefs.edit().putBoolean(KEY_PERMISSION_ASKED, true).apply()
            requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 7001)
        }
    }

    private fun hasInternetConnection(): Boolean {
        return try {
            val connectivityManager =
                getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
            val network = connectivityManager.activeNetwork ?: return false
            val capabilities = connectivityManager.getNetworkCapabilities(network) ?: return false
            capabilities.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) &&
                capabilities.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED)
        } catch (_: Exception) {
            false
        }
    }

    private fun pushCachedDataToWebView() {
        val cached = prefs.getString(KEY_LAST_JSON, null)
        if (!cached.isNullOrBlank()) {
            val quoted = JSONObject.quote(cached)
            webView.evaluateJavascript("window.setLiveRates($quoted, true, true);", null)
        }
        // History is independent from the rates cache and must still sync after background alerts.
        val history = prefs.getString(KEY_NOTIFICATION_HISTORY, "[]") ?: "[]"
        webView.evaluateJavascript("window.setNativeNotificationHistory(${JSONObject.quote(history)});", null)
    }

    // A newer manual/automatic request always wins; slow older responses cannot overwrite it.
    @Volatile private var latestRatesRequestId = 0

    private fun fetchRates(showProgress: Boolean = true) {
        val requestId = synchronized(ratesRequestLock) {
            latestRatesRequestId += 1
            activeRatesConnection?.disconnect()
            activeRatesConnection = null
            latestRatesRequestId
        }
        progressBar.visibility = if (showProgress && startupState != StartupState.APP_STARTING) {
            View.VISIBLE
        } else {
            View.GONE
        }
        ratesExecutor.execute {
            if (requestId != latestRatesRequestId || isFinishing || isDestroyed) return@execute
            var connection: HttpURLConnection? = null
            try {
                val openedConnection = (URL(RATES_URL).openConnection() as HttpURLConnection).apply {
                    requestMethod = "GET"
                    connectTimeout = 10000
                    readTimeout = 12000
                    useCaches = false
                    setRequestProperty("Accept", "application/json")
                    setRequestProperty("Cache-Control", "no-cache")
                    setRequestProperty("User-Agent", "Dolary Android App/1.4")
                }
                connection = openedConnection
                synchronized(ratesRequestLock) {
                    if (requestId == latestRatesRequestId) activeRatesConnection = openedConnection
                    else openedConnection.disconnect()
                }
                if (requestId != latestRatesRequestId) return@execute

                val code = openedConnection.responseCode
                if (code !in 200..299) throw Exception("HTTP $code")

                val response = BufferedReader(
                    InputStreamReader(openedConnection.inputStream, StandardCharsets.UTF_8)
                ).use { it.readText() }

                val json = JSONObject(response)
                if (!hasUsableRates(json)) throw Exception("لم تصل أسعار صالحة من المصدر")

                mainHandler.post {
                    if (requestId != latestRatesRequestId || isFinishing || isDestroyed) return@post
                    prefs.edit().putString(KEY_LAST_JSON, response).apply()
                    if (::nativeCalculator.isInitialized && nativeCalculatorVisible) nativeCalculator.refreshFromPrefs()
                    progressBar.visibility = View.GONE
                    webView.evaluateJavascript(
                        "window.setLiveRates(${JSONObject.quote(response)}, false, false);",
                        null
                    )
                }
            } catch (e: Exception) {
                mainHandler.post {
                    if (requestId != latestRatesRequestId || isFinishing || isDestroyed) return@post
                    progressBar.visibility = View.GONE
                    webView.evaluateJavascript(
                        "window.setLiveRatesError(${JSONObject.quote(e.message ?: "Network error")});",
                        null
                    )
                }
            } finally {
                synchronized(ratesRequestLock) {
                    if (activeRatesConnection === connection) activeRatesConnection = null
                }
                connection?.disconnect()
            }
        }
    }

    private fun hasUsableRates(json: JSONObject): Boolean {
        val cities = json.optJSONArray("cities") ?: return false
        for (i in 0 until cities.length()) {
            val city = cities.optJSONObject(i) ?: continue
            val sides = city.optJSONArray("sides")
            if (sides != null) {
                for (j in 0 until sides.length()) {
                    val side = sides.optJSONObject(j) ?: continue
                    val value = side.optDouble("usd_iqd_per_100", Double.NaN)
                    if (value.isFinite() && value > 0.0 && value <= Int.MAX_VALUE) return true
                }
            }
            val primary = city.optDouble("usd_iqd_per_100", Double.NaN)
            if (primary.isFinite() && primary > 0.0 && primary <= Int.MAX_VALUE) return true
        }
        return false
    }

    private fun scheduleBackgroundUpdates() {
        if (!prefs.getBoolean(KEY_AUTO_UPDATE, true)) return
        // Dolary background rate updates are fixed at 40 minutes.
        // Migrate older saved intervals so existing installs also move to the new cadence.
        prefs.edit().putInt(KEY_INTERVAL_MIN, 40).apply()
        RateWorker.schedule(applicationContext, 40)
    }

    private fun cancelBackgroundUpdates() {
        RateWorker.cancel(applicationContext)
    }

    private fun createNotificationChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val channel = NotificationChannel(
            NOTIFICATION_CHANNEL_ID,
            "تغيّرات سعر الدولار",
            NotificationManager.IMPORTANCE_DEFAULT
        ).apply {
            description = "تنبيهات عند تغيّر سعر الدولار في المحافظات المفضلة"
        }
        val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        manager.createNotificationChannel(channel)
    }

    override fun onResume() {
        super.onResume()
        adView?.resume()
        if (::webView.isInitialized) {
            scheduleBackgroundUpdates()
            if (mainPageLoaded) {
                pushCachedDataToWebView()

                // Recover the ad pipeline after background/foreground transitions.
                // Do not show the consent UI while the startup splash is still visible.
                if (!adConsentStarted && startupState != StartupState.APP_STARTING) {
                    startAdConsentAfterStartup()
                }

                loadAdsWhenReady()
                loadCommercialAds()
                webView.evaluateJavascript(
                    "window.requestNativeAdSlotSync && window.requestNativeAdSlotSync();" +
                        "window.requestCalculatorAdSlotSync && window.requestCalculatorAdSlotSync();",
                    null
                )
            }
            webView.evaluateJavascript(
                "window.refreshNotificationPermissionStatus && window.refreshNotificationPermissionStatus();",
                null
            )
        }
    }

    override fun onStop() {
        appOpenAdManager.onAppBackgrounded()
        // Preload the next App Open ad while the app is in the background,
        // so it is ready before the user returns instead of starting the load on tap.
        if (adConsentReady && ::adMobConsentManager.isInitialized && adMobConsentManager.canRequestAds()) {
            appOpenAdManager.loadAd(this)
        }
        super.onStop()
    }

    override fun onPause() {
        adView?.pause()
        super.onPause()
    }

    override fun onDestroy() {
        synchronized(ratesRequestLock) {
            latestRatesRequestId += 1
            activeRatesConnection?.disconnect()
            activeRatesConnection = null
        }
        ratesExecutor.shutdownNow()
        commercialExecutor.shutdownNow()
        adView?.destroy()
        mainHandler.removeCallbacksAndMessages(null)
        if (::webView.isInitialized) {
            webView.removeJavascriptInterface("AndroidBridge")
            webView.destroy()
        }
        super.onDestroy()
    }
}