        }
    }

    private var latestCommercialRequestId = 0

    private fun loadCommercialAds() {
        if (!mainPageLoaded || isFinishing || isDestroyed) return
        val requestId = synchronized(this) {
            latestCommercialRequestId += 1
            latestCommercialRequestId
        }
        // The Android page does not use an HTML <select id="provinceSelect">.
        // The single source of truth is the page's selectedProvince value, which is
        // mapped to its canonical slug before the commercial API is queried.
        webView.evaluateJavascript(
            """
            (function(){
                try {
                    var name = (typeof selectedProvince !== 'undefined' ? String(selectedProvince || '') : '');
                    var list = (typeof provinces !== 'undefined' && Array.isArray(provinces)) ? provinces : [];
                    var item = list.find(function(p){ return String(p && p.name || '') === name; });
                    return item ? String(item.slug || '') : '';
                } catch (_) {
                    return '';
                }
            })();
            """.trimIndent()
        ) { rawProvince ->
            if (requestId != latestCommercialRequestId || isFinishing || isDestroyed) return@evaluateJavascript
            val province = (rawProvince ?: "")
                .trim()
                .let { value ->
                    if (value.length >= 2 && value.first() == '"' && value.last() == '"') {
                        value.substring(1, value.length - 1)
                    } else value
                }
                .trim()
            if (province.isBlank()) return@evaluateJavascript

            val placements = listOf("home_middle")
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