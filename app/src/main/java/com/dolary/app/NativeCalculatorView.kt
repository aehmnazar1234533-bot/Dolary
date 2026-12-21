package com.dolary.app

import android.content.Context
import android.graphics.Color
import android.graphics.drawable.GradientDrawable
import android.view.Gravity
import android.view.HapticFeedbackConstants
import android.view.View
import android.widget.Button
import android.widget.FrameLayout
import android.widget.GridLayout
import android.widget.LinearLayout
import android.widget.TextView
import org.json.JSONObject
import java.text.DecimalFormat
import kotlin.math.floor

class NativeCalculatorView(context: Context) : FrameLayout(context) {
    private val prefs = context.getSharedPreferences(MainActivity.PREFS_NAME, Context.MODE_PRIVATE)
    private var amount = "100"
    private var directionUsd = true
    private var per100 = 0.0
    private var province = "بغداد"
    private val summaryRemaining = text("0 د.ع", 16f, true)
    private val summaryConversion = text("—", 20f, true)
    private val summaryPapers = text("0", 20f, true)
    private val inputValue = text("100", 31f, true)
    private val inputUnit = text("USD", 11f, true)
    private val ratePill = text("جارٍ قراءة سعر المحافظة", 10f, true)
    private val numberFormat = DecimalFormat("#,##0")
    private val decimalFormat = DecimalFormat("#,##0.##")

    init {
        setBackgroundColor(bg())
        isClickable = true
        build()
        refreshFromPrefs()
    }

    private fun dp(v: Int) = (v * resources.displayMetrics.density).toInt()
    private fun dark() = (resources.configuration.uiMode and android.content.res.Configuration.UI_MODE_NIGHT_MASK) == android.content.res.Configuration.UI_MODE_NIGHT_YES
    private fun bg() = Color.parseColor(if (dark()) "#09111E" else "#F3F6FB")
    private fun surface() = Color.parseColor(if (dark()) "#101A29" else "#FFFFFF")
    private fun surface2() = Color.parseColor(if (dark()) "#172334" else "#EEF2F8")
    private fun textColor() = Color.parseColor(if (dark()) "#F1F5FB" else "#0F1A2B")
    private fun muted() = Color.parseColor(if (dark()) "#9AA9BD" else "#6A7789")
    private fun primary() = Color.parseColor(if (dark()) "#6AA3FF" else "#1769FF")
    private fun border() = Color.parseColor(if (dark()) "#1F3047" else "#E6ECF4")

    private fun text(value: String, size: Float, bold: Boolean) = TextView(context).apply {
        text = value
        textSize = size
        setTextColor(textColor())
        gravity = Gravity.CENTER
        includeFontPadding = false
        typeface = android.graphics.Typeface.create("sans-serif", if (bold) android.graphics.Typeface.BOLD else android.graphics.Typeface.NORMAL)
    }

    private fun rounded(color: Int, radius: Int, stroke: Int? = null) = GradientDrawable().apply {
        setColor(color)
        cornerRadius = dp(radius).toFloat()
        if (stroke != null) setStroke(dp(1), stroke)
    }

    private fun card() = LinearLayout(context).apply {
        orientation = LinearLayout.VERTICAL
        gravity = Gravity.CENTER_VERTICAL
        setPadding(dp(14), dp(10), dp(14), dp(10))
        background = rounded(surface(), 20, border())
        elevation = dp(2).toFloat()
    }

    private fun build() {
        val root = LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.BOTTOM
            setPadding(dp(16), dp(58), dp(16), dp(10))
        }
        addView(root, LayoutParams(-1, -1))

        val titleRow = LinearLayout(context).apply { gravity = Gravity.CENTER_VERTICAL }
        val title = text("الحاسبة", 22f, true).apply { gravity = Gravity.START or Gravity.CENTER_VERTICAL }
        titleRow.addView(title, LinearLayout.LayoutParams(0, dp(36), 1f))
        val badge = text("أصلي", 8f, true).apply {
            setTextColor(primary())
            background = rounded(if (dark()) Color.parseColor("#14294A") else Color.parseColor("#E8F0FF"), 999)
            setPadding(dp(9), dp(6), dp(9), dp(6))
        }
        titleRow.addView(badge)
        root.addView(titleRow, LinearLayout.LayoutParams(-1, dp(38)))

        ratePill.gravity = Gravity.START or Gravity.CENTER_VERTICAL
        ratePill.setTextColor(muted())
        ratePill.setPadding(dp(12), 0, dp(12), 0)
        ratePill.background = rounded(surface2(), 999)
        root.addView(ratePill, LinearLayout.LayoutParams(-1, dp(34)).apply { topMargin = dp(5) })

        val summary = LinearLayout(context).apply { orientation = LinearLayout.HORIZONTAL; weightSum = 2f }
        summary.addView(summaryCard("المتبقي", summaryRemaining, 1f))
        summary.addView(summaryCard("التحويل", summaryConversion, 1f))
        root.addView(summary, LinearLayout.LayoutParams(-1, dp(82)).apply { topMargin = dp(8) })

        val papers = card()
        val ph = LinearLayout(context).apply { gravity = Gravity.CENTER_VERTICAL }
        ph.addView(text("أوراق 100$", 10f, false).apply { gravity = Gravity.START or Gravity.CENTER_VERTICAL }, LinearLayout.LayoutParams(0, dp(24), 1f))
        ph.addView(summaryPapers, LinearLayout.LayoutParams(dp(90), dp(34)))
        papers.addView(ph)
        root.addView(papers, LinearLayout.LayoutParams(-1, dp(58)).apply { topMargin = dp(7) })

        val inputCard = card()
        inputCard.setPadding(dp(14), dp(8), dp(14), dp(8))
        val ih = LinearLayout(context).apply { gravity = Gravity.CENTER_VERTICAL }
        ih.addView(text("المبلغ المراد تحويله", 10f, false).apply { gravity = Gravity.START or Gravity.CENTER_VERTICAL }, LinearLayout.LayoutParams(0, dp(25), 1f))
        val unitPill = text("USD", 9f, true).apply {
            setTextColor(primary())
            background = rounded(if (dark()) Color.parseColor("#14294A") else Color.parseColor("#E8F0FF"), 999)
            setPadding(dp(9), dp(5), dp(9), dp(5))
        }
        ih.addView(unitPill, LinearLayout.LayoutParams(dp(54), dp(28)))
        inputCard.addView(ih)
        val ir = LinearLayout(context).apply { gravity = Gravity.CENTER_VERTICAL }
        inputValue.gravity = Gravity.START or Gravity.CENTER_VERTICAL
        ir.addView(inputValue, LinearLayout.LayoutParams(0, dp(45), 1f))
        inputUnit.setTextColor(muted())
        ir.addView(inputUnit, LinearLayout.LayoutParams(dp(48), dp(35)))
        inputCard.addView(ir)
        root.addView(inputCard, LinearLayout.LayoutParams(-1, dp(82)).apply { topMargin = dp(7) })

        val quick = LinearLayout(context).apply { gravity = Gravity.CENTER_VERTICAL }
        listOf("100", "50", "10").forEach { v ->
            val b = keyButton(v, 11f)
            b.setOnClickListener { amount = v; render(); tap(b) }
            quick.addView(b, LinearLayout.LayoutParams(0, dp(34), 1f).apply { marginStart = if (quick.childCount == 0) 0 else dp(5) })
        }
        root.addView(quick, LinearLayout.LayoutParams(-1, dp(34)).apply { topMargin = dp(6) })

        val grid = GridLayout(context).apply { columnCount = 4; rowCount = 4; useDefaultMargins = false }
        val keys = listOf("1","2","3","C","4","5","6","⌫","7","8","9",".","00","000","0","$ ⇄ د.ع")
        keys.forEachIndexed { index, key ->
            val b = keyButton(key, if (index == 15) 10f else 18f)
            if (key == "$ ⇄ د.ع") b.setTextColor(primary())
            if (key == "C") b.setTextColor(Color.parseColor(if (dark()) "#FF7C92" else "#E0475A"))
            if (key == "⌫") b.setTextColor(muted())
            b.setOnClickListener {
                tap(b)
                when (key) {
                    "C" -> amount = "0"
                    "⌫" -> amount = if (amount.length <= 1) "0" else amount.dropLast(1)
                    "." -> if (!amount.contains(".")) amount += "."
                    "00", "000" -> if (amount != "0") amount += key
                    "$ ⇄ د.ع" -> directionUsd = !directionUsd
                    else -> amount = if (amount == "0") key else amount + key
                }
                render()
            }
            val p = GridLayout.LayoutParams(GridLayout.spec(index / 4, 1f), GridLayout.spec(index % 4, 1f))
            p.width = 0
            p.height = dp(48)
            p.setMargins(if (index % 4 == 0) 0 else dp(3), dp(3), if (index % 4 == 3) 0 else dp(3), dp(3))
            grid.addView(b, p)
        }
        root.addView(grid, LinearLayout.LayoutParams(-1, 0, 1f).apply { topMargin = dp(4) })
    }

    private fun summaryCard(label: String, value: TextView, weight: Float) = card().apply {
        addView(text(label, 9f, false).apply { setTextColor(muted()); gravity = Gravity.START or Gravity.CENTER_VERTICAL }, LinearLayout.LayoutParams(-1, dp(20)))
        value.gravity = Gravity.START or Gravity.CENTER_VERTICAL
        addView(value, LinearLayout.LayoutParams(-1, 0, 1f))
        layoutParams = LinearLayout.LayoutParams(0, -1, weight).apply { marginEnd = if (label == "المتبقي") dp(4) else 0 }
    }

    private fun keyButton(label: String, size: Float) = Button(context).apply {
        text = label
        textSize = size
        setTextColor(textColor())
        typeface = android.graphics.Typeface.DEFAULT_BOLD
        gravity = Gravity.CENTER
        minHeight = 0
        minWidth = 0
        stateListAnimator = null
        background = rounded(surface(), 17, border())
        setPadding(0, 0, 0, 0)
        isAllCaps = false
    }

    private fun tap(v: View) {
        v.performHapticFeedback(HapticFeedbackConstants.KEYBOARD_TAP)
        v.animate().scaleX(.96f).scaleY(.96f).setDuration(45).withEndAction {
            v.animate().scaleX(1f).scaleY(1f).setDuration(90).start()
        }.start()
    }

    fun refreshFromPrefs() {
        province = prefs.getString(MainActivity.KEY_SELECTED_PROVINCE, "بغداد") ?: "بغداد"
        per100 = 0.0
        val raw = prefs.getString(MainActivity.KEY_LAST_JSON, null)
        if (!raw.isNullOrBlank()) {
            try {
                val cities = JSONObject(raw).optJSONArray("cities")
                for (i in 0 until (cities?.length() ?: 0)) {
                    val c = cities!!.optJSONObject(i) ?: continue
                    if (c.optString("name") == province || c.optString("slug") == slug(province)) {
                        per100 = c.optDouble("usd_iqd_per_100", 0.0)
                        break
                    }
                }
            } catch (_: Exception) { per100 = 0.0 }
        }
        render()
    }

    private fun slug(name: String) = when (name) {
        "بغداد" -> "baghdad"; "البصرة" -> "basra"; "نينوى" -> "mosul"; "الأنبار" -> "anbar"
        "كركوك" -> "kirkuk"; "صلاح الدين" -> "salahaddin"; "ديالى" -> "diyala"; "النجف" -> "najaf"
        "كربلاء" -> "karbala"; "بابل" -> "babil"; "واسط" -> "wasit"; "ميسان" -> "maysan"
        "ذي قار" -> "dhiqar"; "المثنى" -> "muthanna"; "الديوانية" -> "qadisiyah"; "دهوك" -> "duhok"
        "أربيل" -> "erbil"; "السليمانية" -> "sulaymaniyah"; else -> ""
    }

    private fun render() {
        inputValue.text = amount
        inputUnit.text = if (directionUsd) "USD" else "د.ع"
        if (per100 <= 0.0) {
            summaryRemaining.text = "—"; summaryConversion.text = "السعر غير متاح"; summaryPapers.text = "—"
            ratePill.text = "السعر غير متاح حالياً"; return
        }
        val perDollar = per100 / 100.0
        val n = amount.replace(",", "").toDoubleOrNull()?.coerceAtLeast(0.0) ?: 0.0
        val usd = if (directionUsd) n else n / perDollar
        val converted = if (directionUsd) n * perDollar else n / perDollar
        val papers = floor(usd / 100.0).toInt()
        val remainderIqd = (usd - papers * 100.0).coerceAtLeast(0.0) * perDollar
        summaryRemaining.text = decimalFormat.format(remainderUsd) + " USD · " + numberFormat.format(remainderIqd) + " د.ع"
        summaryConversion.text = (if (directionUsd) "د.ع " + numberFormat.format(converted) else "$ " + decimalFormat.format(converted))
        summaryPapers.text = papers.toString()
        ratePill.text = province + " · " + numberFormat.format(perDollar) + " د.ع لكل 1 USD · المصدر دولاري iQ"
    }
}
