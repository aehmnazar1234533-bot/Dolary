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
    private lateinit var splashOverlay: View
    private lateinit var splashLogo: View
    private lateinit var splashTitle: View
    private lateinit var splashSubtitle: View
    private lateinit var splashGlow: View
    private lateinit var splashOrbit: View
    private lateinit var splashInnerRing: View
    private lateinit var splashShimmer: View
    private lateinit var splashDot1: View
    private lateinit var splashDot2: View
    private lateinit var splashDot3: View
    private var splashStartedAt: Long = 0L
    private var splashFinishScheduled = false
    @Volatile private var liveRatesReady = false
    private var adView: AdView? = null
    private var adFrameLabel: TextView? = null
    private var normalAdFrameDark: Boolean? = null
    private var calculatorAdView: AdView? = null
    private var calculatorAdRequested = false
    private var calculatorAdLoaded = false
    private var calculatorAdActive = false
    private var nativeCalculatorVisible = false
    private var adSuppressedByModal = false
    private var normalAdLoaded = false
    private var normalAdHeightPx = 0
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

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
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
        splashOverlay = findViewById(R.id.splashOverlay)
        splashLogo = findViewById(R.id.splashLogo)
        splashTitle = findViewById(R.id.splashTitle)
        splashSubtitle = findViewById(R.id.splashSubtitle)
        splashGlow = findViewById(R.id.splashGlow)
        splashOrbit = findViewById(R.id.splashOrbit)
        splashInnerRing = findViewById(R.id.splashInnerRing)
        splashShimmer = findViewById(R.id.splashShimmer)
        splashDot1 = findViewById(R.id.splashDot1)
        splashDot2 = findViewById(R.id.splashDot2)
        splashDot3 = findViewById(R.id.splashDot3)
        splashStartedAt = System.currentTimeMillis()
        // Never let a decorative splash animation prevent the main app from opening.
        try {
            startSplashAnimation()
        } catch (error: Exception) {
            Log.e("DolarySplash", "Splash animation failed; continuing to app", error)
            splashOverlay.clearAnimation()
            splashOverlay.visibility = View.GONE
            splashOverlay.alpha = 1f
        }
        adMobConsentManager = AdMobConsentManager(this)
        appOpenAdManager = AppOpenAdManager(prefs)
        setupAds()

        // Keep the WebView on the normal Android window layout.
        // The HTML bottom navigation is fixed to the WebView viewport and is
        // intentionally independent from WindowInsets/visualViewport changes.
        WindowCompat.setDecorFitsSystemWindows(window, true)
        // Keep the startup surface visually unified until the custom splash exits.
        applySystemBars(true)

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

            override fun onPageFinished(view: WebView?, url: String?) {
                progressBar.visibility = View.GONE
                mainPageLoaded = true
                // Keep the premium splash visible until a valid live rate payload is ready.
                loadAdsWhenReady()
                webView.evaluateJavascript("(function(){try{if(window.posthog&&window.posthog.register){window.posthog.register({platform:'android_app',app_name:'dolary'});}}catch(e){}})();", null)
                webView.evaluateJavascript("(function(){try{var m=document.getElementById('provinceModal');if(m){m.classList.add('hidden');m.classList.remove('closing');m.style.pointerEvents='none';}}catch(e){}})();", null)
                webView.evaluateJavascript("""
                    (function(){
                        try{
                            var list=document.getElementById('commercialAndroidHomeAdSlot');
                            if(!list){
                                var main=document.querySelector('main');
                                if(!main)return;
                                list=document.createElement('div');
                                list.id='commercialAndroidHomeAdSlot';
                                list.className='commercial-android-ad-slot';
                                list.setAttribute('aria-label','إعلان تجاري');
                                var stats=main.querySelector('.stats-row');
                                if(stats&&stats.parentNode)stats.insertAdjacentElement('afterend',list);
                                else main.insertBefore(list,main.firstChild);
                            }
                            function safeUrl(v){
                                var s=String(v||'').trim();
                                return /^https?:\\/\\//i.test(s)?s:null;
                            }
                            function text(v){return String(v==null?'':v);}
                            function track(id,metric,province){
                                try{
                                    if(window.AndroidBridge&&typeof window.AndroidBridge.trackCommercialAdEvent==='function'){
                                        window.AndroidBridge.trackCommercialAdEvent(text(id),text(metric),text(province));
                                    }
                                }catch(_){}
                            }
                            function openAd(url){
                                if(!url)return;
                                try{
                                    if(window.AndroidBridge&&typeof window.AndroidBridge.openCommercialAd==='function'){
                                        window.AndroidBridge.openCommercialAd(url);
                                        return;
                                    }
                                }catch(_){}
                            }
                            window.__dolaryRenderCommercialAds=function(payload){
                                try{
                                    var data=typeof payload==='string'?JSON.parse(payload):payload;
                                    var ads=(data&&Array.isArray(data.ads))?data.ads:[];
                                    var province=(data&&data.province)?text(data.province):'baghdad';
                                    list.replaceChildren();
                                    list.style.display = ads.length ? 'block' : 'none';
                                    ads.slice(0,3).forEach(function(ad){
                                        var card=document.createElement('article');
                                        card.className='commercial-ad-card';
                                        card.setAttribute('data-commercial-campaign',text(ad.id));
                                        var destination=safeUrl(ad.destination_url);
                                        if(!destination&&ad.business_slug)destination='./business.html?slug='+encodeURIComponent(ad.business_slug);
                                        if(ad.creative_url){
                                            var media=document.createElement('div');media.className='commercial-ad-media';
                                            var img=document.createElement('img');img.src=text(ad.creative_url);img.alt='صورة الإعلان';img.loading='lazy';img.referrerPolicy='no-referrer';
                                            img.onerror=function(){media.remove();};
                                            media.appendChild(img);
                                            card.appendChild(media);
                                            media.addEventListener('click',function(){track(ad.id,'ad_click',province);openAd(destination);});
                                            media.style.cursor=destination?'pointer':'default';
                                        }
                                        var copy=document.createElement('div');copy.className='commercial-ad-copy';
                                        var title=document.createElement('strong');title.textContent=text(ad.business_name)||'إعلان تجاري';
                                        var meta=document.createElement('small');meta.textContent=text(ad.business_type)||'نشاط تجاري';
                                        var desc=document.createElement('span');desc.className='commercial-ad-desc';desc.textContent=text(ad.name)||'إعلان تجاري داخل دولاري';
                                        copy.append(title,meta,desc);
                                        var cta=document.createElement('button');cta.type='button';cta.className='commercial-ad-cta';cta.textContent='عرض';
                                        cta.addEventListener('click',function(e){e.stopPropagation();track(ad.id,'ad_click',province);openAd(destination);});
                                        card.append(copy,cta);
                                        list.appendChild(card);
                                        track(ad.id,'ad_impression',province);
                                    });
                                    if(!ads.length){
                                        var empty=document.createElement('div');empty.className='commercial-ad-empty';empty.textContent='لا توجد إعلانات تجارية مميزة حالياً.';list.appendChild(empty);
                                    }
                                }catch(_){
                                    try{
                                        list.replaceChildren();
                                        var empty=document.createElement('div');empty.className='commercial-ad-empty';empty.textContent='تعذر تحميل الإعلانات التجارية الآن.';list.appendChild(empty);
                                    }catch(__){}
                                }
                            };
                            var provinceEl=document.getElementById('provinceSelect');
                            if(provinceEl&&provinceEl.dataset.nativeCommercialBound!=='1'){
                                provinceEl.dataset.nativeCommercialBound='1';
                                provinceEl.addEventListener('change',function(){
                                    try{if(window.AndroidBridge&&typeof window.AndroidBridge.reloadCommercialAds==='function')window.AndroidBridge.reloadCommercialAds();}catch(_){}
                                });
                            }
                        }catch(_){}
                    })();
                """.trimIndent(), null)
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
                // If the device is offline, use the last valid cached rates so the app can open.
                // When online, keep waiting for the fresh XEIQD response before dismissing splash.
                if (!hasInternetConnection()) {
                    val cached = prefs.getString(KEY_LAST_JSON, null)
                    if (!cached.isNullOrBlank()) {
                        try {
                            if (hasUsableRates(JSONObject(cached))) {
                                liveRatesReady = true
                                finishSplashWhenReady()
                            }
                        } catch (_: Exception) {
                        }
                    }
                }
                fetchRates()
                scheduleBackgroundUpdates()
                registerFirebasePushToken()

                // Notification permission is requested after the startup surface is dismissed,
                // never while the splash is covering the first screen.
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
    }


    @Suppress("DEPRECATION")
    private fun registerFirebasePushToken() {
        try {
            FirebaseMessaging.getInstance().token
                .addOnSuccessListener { token ->
                    if (token.isNullOrBlank()) return@addOnSuccessListener
                    Thread {
                        try {
                            val connection = (URL("https://dolary.aehmnazar-1234533.workers.dev/api/android/register").openConnection() as HttpURLConnection).apply {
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
                        }
                    }.start()
                }
                .addOnFailureListener {
                    // Firebase is optional until the Android app is connected to its Firebase project.
                }
        } catch (_: Exception) {
            // Keep the existing app fully usable if Firebase is not configured yet.
        }
    }

    private var latestCommercialRequestId = 0

    private fun loadCommercialAds() {
        if (!mainPageLoaded || isFinishing || isDestroyed) return
        val requestId = synchronized(this) {
            latestCommercialRequestId += 1
            latestCommercialRequestId
        }

        webView.evaluateJavascript(
            "(function(){var e=document.getElementById('provinceSelect');return (e&&e.value)||'baghdad';})()"
        ) { rawProvince ->
            if (requestId != latestCommercialRequestId || isFinishing || isDestroyed) return@evaluateJavascript
            val province = (rawProvince ?: "\"baghdad\"")
                .trim()
                .let { value ->
                    if (value.length >= 2 && value.first() == '"' && value.last() == '"') {
                        value.substring(1, value.length - 1)
                    } else {
                        value
                    }
                }
                .ifBlank { "baghdad" }

            commercialExecutor.execute {
                try {
                    val url = URL(
                        COMMERCIAL_ADS_URL +
                            "?placement=home_middle&platform=android&province=" +
                            Uri.encode(province)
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
                        if (code !in 200..299) throw IllegalStateException("HTTP $code")
                        val response = BufferedReader(
                            InputStreamReader(connection.inputStream, StandardCharsets.UTF_8)
                        ).use { it.readText() }
                        val json = JSONObject(response)
                        json.put("province", province)
                        val payload = json.toString()
                        mainHandler.post {
                            if (requestId != latestCommercialRequestId || isFinishing || isDestroyed) return@post
                            val quoted = JSONObject.quote(payload)
                            webView.evaluateJavascript(
                                "(function(p){try{var d=JSON.parse(p);var slot=document.getElementById('commercialAndroidHomeAdSlot');if(!slot)return;var ads=Array.isArray(d.ads)?d.ads:[];slot.replaceChildren();slot.style.display=ads.length?'block':'none';if(!ads.length)return;ads.slice(0,1).forEach(function(ad){var shell=document.createElement('div');shell.className='commercial-android-ad-shell';var head=document.createElement('div');head.className='commercial-android-ad-kicker';head.innerHTML='<b>إعلان تجاري</b><span class=\\\"commercial-android-ad-badge\\\">موقع + تطبيق</span>';shell.appendChild(head);var card=document.createElement('a');card.className='commercial-android-ad-card';card.href=ad.destination_url||'#';card.target='_blank';card.rel='noopener noreferrer';if(ad.creative_url){var media=document.createElement('div');media.className='commercial-android-ad-media';var img=document.createElement('img');img.src=ad.creative_url;img.alt='صورة الإعلان';media.appendChild(img);card.appendChild(media);}var body=document.createElement('div');body.className='commercial-android-ad-body';var logo=document.createElement('div');logo.className='commercial-android-ad-logo';logo.textContent=String(ad.business_name||'د').slice(0,1);var copy=document.createElement('div');copy.className='commercial-android-ad-copy';var title=document.createElement('strong');title.textContent=ad.business_name||'إعلان تجاري';var meta=document.createElement('small');meta.textContent=ad.business_type||'نشاط تجاري';var desc=document.createElement('span');desc.textContent=ad.name||'إعلان تجاري داخل دولاري';copy.append(title,meta,desc);var cta=document.createElement('span');cta.className='commercial-android-ad-cta';cta.textContent='عرض';body.append(logo,copy,cta);card.appendChild(body);shell.appendChild(card);slot.appendChild(shell);});}catch(e){}})(\$quoted);",
                                null
                            )
                        }
                    } finally {
                        connection.disconnect()
                    }
                } catch (error: Exception) {
                    Log.w("DolaryCommercial", "loadCommercialAds failed: ${error.message}")
                    mainHandler.post {
                        if (requestId != latestCommercialRequestId || isFinishing || isDestroyed) return@post
                        webView.evaluateJavascript(
                            "(function(){var l=document.getElementById('commercialAndroidHomeAdSlot');if(l){l.replaceChildren();l.style.display='none';}})();",
                            null
                        )
                    }
                }
            }
        }
    }

    private fun postCommercialEvent(campaignId: String, metric: String, province: String) {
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
                val eventId = System.currentTimeMillis().toString() + "-" + campaignId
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

    private fun startSplashAnimation() {
        splashOverlay.visibility = View.VISIBLE
        splashOverlay.alpha = 1f

        // Stable premium splash: no infinite animator and no competing property animations.
        // This keeps startup smooth while avoiding animation-related startup crashes.
        val enter = android.view.animation.PathInterpolator(0.20f, 0.90f, 0.30f, 1.00f)
        val fade = android.view.animation.PathInterpolator(0.22f, 1.00f, 0.36f, 1.00f)

        splashGlow.alpha = 0.16f
        splashGlow.scaleX = 0.82f
        splashGlow.scaleY = 0.82f

        splashOrbit.alpha = 0f
        splashOrbit.scaleX = 0.92f
        splashOrbit.scaleY = 0.92f
        splashOrbit.rotation = -5f

        splashInnerRing.alpha = 0f
        splashInnerRing.scaleX = 0.90f
        splashInnerRing.scaleY = 0.90f
        splashInnerRing.rotation = 5f

        splashShimmer.alpha = 0f
        splashShimmer.translationX = -150f

        splashLogo.alpha = 0f
        splashLogo.scaleX = 0.94f
        splashLogo.scaleY = 0.94f
        splashLogo.translationY = 8f

        splashTitle.alpha = 0f
        splashTitle.translationY = 10f
        splashSubtitle.alpha = 0f
        splashSubtitle.translationY = 8f

        splashDot1.alpha = 0.22f
        splashDot2.alpha = 0.22f
        splashDot3.alpha = 0.22f

        splashGlow.animate()
            .alpha(0.72f)
            .scaleX(1f)
            .scaleY(1f)
            .setDuration(700L)
            .setInterpolator(enter)
            .start()

        splashOrbit.animate()
            .alpha(0.38f)
            .scaleX(1f)
            .scaleY(1f)
            .rotation(0f)
            .setDuration(760L)
            .setInterpolator(enter)
            .start()

        splashInnerRing.animate()
            .alpha(0.52f)
            .scaleX(1f)
            .scaleY(1f)
            .rotation(0f)
            .setStartDelay(60L)
            .setDuration(720L)
            .setInterpolator(enter)
            .start()

        splashLogo.animate()
            .alpha(1f)
            .scaleX(1.01f)
            .scaleY(1.01f)
            .translationY(0f)
            .setStartDelay(80L)
            .setDuration(620L)
            .setInterpolator(enter)
            .withEndAction {
                splashLogo.animate()
                    .scaleX(1f)
                    .scaleY(1f)
                    .setDuration(220L)
                    .setInterpolator(fade)
                    .start()
            }
            .start()

        splashTitle.animate()
            .alpha(1f)
            .translationY(0f)
            .setStartDelay(180L)
            .setDuration(480L)
            .setInterpolator(fade)
            .start()

        splashSubtitle.animate()
            .alpha(1f)
            .translationY(0f)
            .setStartDelay(260L)
            .setDuration(460L)
            .setInterpolator(fade)
            .start()

        // One clean light sweep, rather than a continuously running effect.
        splashShimmer.animate()
            .alpha(0.11f)
            .translationX(150f)
            .setStartDelay(260L)
            .setDuration(620L)
            .setInterpolator(fade)
            .withEndAction {
                splashShimmer.animate()
                    .alpha(0f)
                    .setDuration(180L)
                    .start()
            }
            .start()

        animateSplashDot(splashDot1, 420L)
        animateSplashDot(splashDot2, 540L)
        animateSplashDot(splashDot3, 660L)
    }

    private fun animateSplashDot(dot: View, delay: Long) {
        dot.animate()
            .alpha(0.95f)
            .scaleX(1.22f)
            .scaleY(1.22f)
            .setStartDelay(delay)
            .setDuration(300L)
            .setInterpolator(android.view.animation.PathInterpolator(0.22f, 1f, 0.36f, 1f))
            .withEndAction {
                dot.animate()
                    .alpha(0.32f)
                    .scaleX(1f)
                    .scaleY(1f)
                    .setDuration(360L)
                    .setInterpolator(android.view.animation.PathInterpolator(0.33f, 1f, 0.68f, 1f))
                    .start()
            }
            .start()
    }

    private fun finishSplashWhenReady() {
        if (!mainPageLoaded || !liveRatesReady || splashFinishScheduled) return
        splashFinishScheduled = true

        // Give the splash a little more breathing room even when the rates arrive quickly.
        val minimumSplashDuration = 1600L
        val elapsed = System.currentTimeMillis() - splashStartedAt
        val remaining = (minimumSplashDuration - elapsed).coerceAtLeast(0L)

        mainHandler.postDelayed({
            if (isFinishing || isDestroyed) return@postDelayed
            hideSplash()
        }, remaining)
    }

    private fun hideSplash() {
        if (!::splashOverlay.isInitialized || splashOverlay.visibility != View.VISIBLE) return
        (splashOverlay.getTag(android.R.id.content) as? android.animation.ValueAnimator)?.cancel()

        val smoothOut = android.view.animation.PathInterpolator(0.33f, 1f, 0.68f, 1f)

        splashLogo.animate()
            .scaleX(1.01f)
            .scaleY(1.01f)
            .alpha(1f)
            .setDuration(180L)
            .setInterpolator(smoothOut)
            .start()

        splashOverlay.animate()
            .alpha(0f)
            .setDuration(360L)
            .setInterpolator(smoothOut)
            .withEndAction {
                splashOverlay.visibility = View.GONE
                splashOverlay.alpha = 1f
                updateSystemBars()
                startAdConsentAfterStartup()
            }
            .start()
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
        val adWidthPixels = adContainer.width.takeIf { it > 0 } ?: displayMetrics.widthPixels
        val density = displayMetrics.density
        val adWidth = (adWidthPixels / density).toInt().coerceAtLeast(320)
        return AdSize.getLargeAnchoredAdaptiveBannerAdSize(this, adWidth)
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
                val webLocation = IntArray(2)
                val rootLocation = IntArray(2)
                webView.getLocationOnScreen(webLocation)
                findViewById<View>(R.id.root).getLocationOnScreen(rootLocation)

                val lp = adContainer.layoutParams as FrameLayout.LayoutParams
                val slotWidthPx = (width * density).toInt().coerceAtLeast(1)
                val slotHeightPx = (height * density).toInt().coerceAtLeast(1)
                val actualAdHeightPx = normalAdHeightPx.coerceAtLeast((40f * density).toInt())

                // Keep the native container at the exact HTML slot bounds.
                // The clip is applied to the container's drawing area only,
                // so the AdMob banner stays centered in the original window.
                lp.width = slotWidthPx
                lp.height = slotHeightPx
                lp.leftMargin = (webLocation[0] - rootLocation[0] + left * density).toInt()
                lp.topMargin = (webLocation[1] - rootLocation[1] + top * density).toInt()
                lp.rightMargin = 0
                lp.bottomMargin = 0
                lp.gravity = android.view.Gravity.TOP or android.view.Gravity.START

                val clipTopPx = (clipTop * density).toInt().coerceIn(0, slotHeightPx)
                val clipBottomPx = (clipBottom * density).toInt().coerceIn(clipTopPx, slotHeightPx)
                styleNormalAdContainer()
                adContainer.clipChildren = true
                adContainer.clipToPadding = true
                adContainer.clipBounds = android.graphics.Rect(
                    0,
                    clipTopPx,
                    slotWidthPx,
                    clipBottomPx
                )
                adContainer.setPadding(0, 0, 0, 0)

                adView?.let { banner ->
                    layoutNormalBanner(
                        banner,
                        slotWidthPx,
                        slotHeightPx,
                        actualAdHeightPx
                    )
                    banner.visibility = View.VISIBLE
                }

                // Explicitly clear any transform so the native layer cannot
                // drift away from the HTML slot during screen transitions.
                adContainer.animate().cancel()
                adContainer.clearAnimation()
                adContainer.translationX = 0f
                adContainer.translationY = 0f
                adContainer.scaleX = 1f
                adContainer.scaleY = 1f
                adContainer.visibility = View.VISIBLE

                adFrameLabel?.bringToFront()

                // Avoid forcing a new layout on every scroll frame.
                // Only apply the position when it actually changed.
                val currentLp = adContainer.layoutParams as? FrameLayout.LayoutParams
                val changed = currentLp == null ||
                    currentLp.width != lp.width ||
                    currentLp.height != lp.height ||
                    currentLp.leftMargin != lp.leftMargin ||
                    currentLp.topMargin != lp.topMargin
                if (changed) {
                    adContainer.layoutParams = lp
                }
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
            prefs.edit().putString(KEY_SELECTED_PROVINCE, name).apply()
            runOnUiThread {
                if (::nativeCalculator.isInitialized && nativeCalculatorVisible) nativeCalculator.refreshFromPrefs()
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
        fun trackCommercialAdEvent(campaignId: String?, metric: String?, province: String?) {
            val idValue = campaignId?.trim().orEmpty()
            val metricValue = metric?.trim().orEmpty()
            val provinceValue = province?.trim().orEmpty()
            if (idValue.isBlank()) return
            if (metricValue != "ad_impression" && metricValue != "ad_click") return
            commercialExecutor.execute {
                postCommercialEvent(idValue, metricValue, provinceValue)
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

    private fun fetchRates() {
        val requestId = synchronized(ratesRequestLock) {
            latestRatesRequestId += 1
            activeRatesConnection?.disconnect()
            activeRatesConnection = null
            latestRatesRequestId
        }
        progressBar.visibility = View.VISIBLE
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
                    // Only release the splash after the live response contains a usable price.
                    liveRatesReady = true
                    finishSplashWhenReady()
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
                loadAdsWhenReady()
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