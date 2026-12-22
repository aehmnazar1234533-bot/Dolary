package com.dolary.app
import android.content.Context
import android.content.res.ColorStateList
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.RippleDrawable
import android.view.Gravity
import android.view.HapticFeedbackConstants
import android.view.View
import android.widget.Button
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import org.json.JSONObject
import java.math.BigDecimal
import java.math.RoundingMode
import java.text.NumberFormat
import java.util.Locale

class NativeCalculatorView(context: Context) : FrameLayout(context) {
    private val prefs = context.getSharedPreferences(MainActivity.PREFS_NAME, Context.MODE_PRIVATE)
    private var rawAmount = "100"
    private var directionUsd = true
    private var ratePer100 = BigDecimal.ZERO
    private var selectedProvince = "بغداد"
    private val latinNumber = NumberFormat.getNumberInstance(Locale.US).apply { isGroupingUsed = true; maximumFractionDigits = 0 }
    private val latinDecimal = NumberFormat.getNumberInstance(Locale.US).apply { isGroupingUsed = true; minimumFractionDigits = 0; maximumFractionDigits = 2 }
    private lateinit var rateValue: TextView
    private lateinit var rateProvince: TextView
    private lateinit var inputValue: TextView
    private lateinit var inputUnit: TextView
    private lateinit var resultLabel: TextView
    private lateinit var resultValue: TextView
    private lateinit var resultUnit: TextView
    private lateinit var papersValue: TextView
    private lateinit var papersRemainder: TextView
    private lateinit var remainingValue: TextView
    private lateinit var remainingIqd: TextView
    private var builtDark = isDark()

    private fun dp(v: Int) = (v * resources.displayMetrics.density).toInt()
    private fun isDark() = prefs.getBoolean(MainActivity.KEY_DARK_MODE, (resources.configuration.uiMode and android.content.res.Configuration.UI_MODE_NIGHT_MASK) == android.content.res.Configuration.UI_MODE_NIGHT_YES)
    private fun bg() = Color.parseColor(if (isDark()) "#09111E" else "#F3F6FB")
    private fun surface() = Color.parseColor(if (isDark()) "#101A29" else "#FFFFFF")
    private fun surface2() = Color.parseColor(if (isDark()) "#172334" else "#EEF2F8")
    private fun primary() = Color.parseColor(if (isDark()) "#6AA3FF" else "#1769FF")
    private fun textColor() = Color.parseColor(if (isDark()) "#F1F5FB" else "#0F1A2B")
    private fun muted() = Color.parseColor(if (isDark()) "#9AA9BD" else "#6A7789")
    private fun border() = Color.parseColor(if (isDark()) "#1F3047" else "#E6ECF4")
    private fun danger() = Color.parseColor(if (isDark()) "#FF7C92" else "#E0475A")
    private fun rounded(color: Int, radius: Int, stroke: Int? = null) = GradientDrawable().apply { setColor(color); cornerRadius = dp(radius).toFloat(); if (stroke != null) setStroke(dp(1), stroke) }
    private fun text(value: String, size: Float, bold: Boolean = false) = TextView(context).apply { text = value; textSize = size; setTextColor(textColor()); includeFontPadding = false; gravity = Gravity.CENTER_VERTICAL; typeface = Typeface.create("sans-serif", if (bold) Typeface.BOLD else Typeface.NORMAL) }
    private fun card() = LinearLayout(context).apply { orientation = LinearLayout.VERTICAL; setPadding(dp(14), dp(8), dp(14), dp(8)); background = rounded(surface(), 18, border()); elevation = dp(1).toFloat() }

    init { layoutDirection = View.LAYOUT_DIRECTION_RTL; setBackgroundColor(bg()); isClickable = true; build(); refreshFromPrefs() }

    private fun build() {
        val root = LinearLayout(context).apply { orientation = LinearLayout.VERTICAL; layoutDirection = View.LAYOUT_DIRECTION_RTL; setPadding(dp(16), dp(8), dp(16), dp(7)) }
        addView(root, LayoutParams(-1, -1))
        val top = LinearLayout(context).apply { gravity = Gravity.CENTER_VERTICAL; layoutDirection = View.LAYOUT_DIRECTION_RTL }
        val titleCol = LinearLayout(context).apply { orientation = LinearLayout.VERTICAL; gravity = Gravity.CENTER_VERTICAL }
        titleCol.addView(text("حاسبة الدولار", 20f, true), LinearLayout.LayoutParams(-1, dp(24)))
        titleCol.addView(text("احسب قيمة الدولار وأوراق الـ100", 9f).apply { setTextColor(muted()) }, LinearLayout.LayoutParams(-1, dp(17)))
        top.addView(titleCol, LinearLayout.LayoutParams(0, dp(42), 1f))

        root.addView(top, LinearLayout.LayoutParams(-1, dp(42)))
        val rateCard = card()
        val rh = LinearLayout(context).apply { gravity = Gravity.CENTER_VERTICAL; layoutDirection = View.LAYOUT_DIRECTION_RTL }
        rh.addView(text("سعر الدولار", 10f, true), LinearLayout.LayoutParams(0, dp(20), 1f))
        rateProvince = text(selectedProvince, 9f, true).apply { setTextColor(primary()); gravity = Gravity.CENTER; background = rounded(surface2(), 999); setPadding(dp(9),0,dp(9),0) }
        rh.addView(rateProvince, LinearLayout.LayoutParams(dp(78), dp(23))); rateCard.addView(rh)
        val rr = LinearLayout(context).apply { gravity = Gravity.CENTER_VERTICAL; layoutDirection = View.LAYOUT_DIRECTION_LTR }
        rateValue = text("—", 21f, true).apply { textDirection = View.TEXT_DIRECTION_LTR; gravity = Gravity.START or Gravity.CENTER_VERTICAL }
        rr.addView(rateValue, LinearLayout.LayoutParams(0, dp(29), 1f))
        rr.addView(text("د.ع لكل 100 دولار", 8.5f).apply { setTextColor(muted()); gravity = Gravity.CENTER_VERTICAL }, LinearLayout.LayoutParams(dp(105), dp(26)))
        rateCard.addView(rr); root.addView(rateCard, LinearLayout.LayoutParams(-1, dp(59)).apply { topMargin = dp(4) })
        val summary = LinearLayout(context).apply { orientation = LinearLayout.HORIZONTAL; layoutDirection = View.LAYOUT_DIRECTION_RTL }
        val resultCard = card().apply { setPadding(dp(13),dp(7),dp(13),dp(7)) }
        resultLabel = text("التحويل إلى دينار", 8.5f).apply { setTextColor(muted()) }; resultCard.addView(resultLabel, LinearLayout.LayoutParams(-1, dp(17)))
        val resultRow = LinearLayout(context).apply { gravity = Gravity.CENTER_VERTICAL; layoutDirection = View.LAYOUT_DIRECTION_LTR }
        resultValue = text("—", 22f, true).apply { textDirection = View.TEXT_DIRECTION_LTR; gravity = Gravity.START or Gravity.CENTER_VERTICAL }
        resultUnit = text("د.ع", 9f, true).apply { setTextColor(primary()); textDirection = View.TEXT_DIRECTION_LTR }
        resultRow.addView(resultValue, LinearLayout.LayoutParams(0, dp(32), 1f)); resultRow.addView(resultUnit, LinearLayout.LayoutParams(dp(34), dp(28)))
        resultCard.addView(resultRow, LinearLayout.LayoutParams(-1, dp(32))); summary.addView(resultCard, LinearLayout.LayoutParams(0, dp(67), 1f).apply { marginStart = dp(4) })
        val papersCard = card().apply { setPadding(dp(12),dp(7),dp(12),dp(7)) }
        papersCard.addView(text("أوراق \$100", 8.5f).apply { setTextColor(muted()) }, LinearLayout.LayoutParams(-1, dp(17)))
        papersValue = text("0 ورقة", 15f, true).apply { textDirection = View.TEXT_DIRECTION_LTR; gravity = Gravity.START or Gravity.CENTER_VERTICAL }; papersCard.addView(papersValue, LinearLayout.LayoutParams(-1, dp(24)))
        papersRemainder = text("المتبقي 0 USD", 8f).apply { setTextColor(muted()); textDirection = View.TEXT_DIRECTION_LTR }; papersCard.addView(papersRemainder, LinearLayout.LayoutParams(-1, dp(15)))
        summary.addView(papersCard, LinearLayout.LayoutParams(0, dp(67), 1f)); root.addView(summary, LinearLayout.LayoutParams(-1, dp(67)).apply { topMargin = dp(5) })
        val remCard = card().apply { setPadding(dp(14),dp(6),dp(14),dp(6)) }
        val remHead = LinearLayout(context).apply { gravity = Gravity.CENTER_VERTICAL; layoutDirection = View.LAYOUT_DIRECTION_RTL }
        remHead.addView(text("المتبقي من الدولار", 8.5f, true), LinearLayout.LayoutParams(0, dp(18), 1f))
        remainingIqd = text("—", 8f).apply { setTextColor(muted()); textDirection = View.TEXT_DIRECTION_LTR }; remHead.addView(remainingIqd, LinearLayout.LayoutParams(dp(105), dp(18))); remCard.addView(remHead)
        remainingValue = text("0 USD", 14f, true).apply { textDirection = View.TEXT_DIRECTION_LTR; gravity = Gravity.START or Gravity.CENTER_VERTICAL }; remCard.addView(remainingValue, LinearLayout.LayoutParams(-1, dp(23)))
        root.addView(remCard, LinearLayout.LayoutParams(-1, dp(48)).apply { topMargin = dp(5) })
        val inputCard = card().apply { setPadding(dp(14),dp(6),dp(14),dp(6)) }
        val ih = LinearLayout(context).apply { gravity = Gravity.CENTER_VERTICAL; layoutDirection = View.LAYOUT_DIRECTION_RTL }
        ih.addView(text("المبلغ", 9.5f, true), LinearLayout.LayoutParams(0, dp(18), 1f))
        inputUnit = text("USD", 9f, true).apply { setTextColor(primary()); gravity = Gravity.CENTER; background = rounded(if (isDark()) Color.parseColor("#14294A") else Color.parseColor("#E8F0FF"), 999); setPadding(dp(9),0,dp(9),0); textDirection = View.TEXT_DIRECTION_LTR }; ih.addView(inputUnit, LinearLayout.LayoutParams(dp(52), dp(23))); inputCard.addView(ih)
        inputValue = text("100", 28f, true).apply { textDirection = View.TEXT_DIRECTION_LTR; gravity = Gravity.START or Gravity.CENTER_VERTICAL; contentDescription = "المبلغ المدخل" }; inputCard.addView(inputValue, LinearLayout.LayoutParams(-1, dp(36)))
        root.addView(inputCard, LinearLayout.LayoutParams(-1, dp(62)).apply { topMargin = dp(5) })
        val quick = LinearLayout(context).apply { orientation = LinearLayout.HORIZONTAL; layoutDirection = View.LAYOUT_DIRECTION_RTL }
        listOf("10","50","100").forEachIndexed { i,v -> val b=quickButton(v); b.setOnClickListener { rawAmount=v; render() }; quick.addView(b, LinearLayout.LayoutParams(0,dp(30),1f).apply { if(i>0) marginStart=dp(5) }) }; root.addView(quick, LinearLayout.LayoutParams(-1,dp(30)).apply { topMargin=dp(4) })
        val keypad = LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
            layoutDirection = View.LAYOUT_DIRECTION_LTR
        }
        listOf(
            listOf("1","2","3","C"),
            listOf("4","5","6","⌫"),
            listOf("7","8","9","."),
            listOf("00","000","0","$ ⇄ د.ع")
        ).forEachIndexed { rowIndex, values ->
            val row = LinearLayout(context).apply {
                orientation = LinearLayout.HORIZONTAL
                layoutDirection = View.LAYOUT_DIRECTION_LTR
            }
            values.forEachIndexed { i, key ->
                val b = keyButton(key)
                b.setOnClickListener { handleKey(key) }
                row.addView(
                    b,
                    LinearLayout.LayoutParams(0, dp(62), 1f).apply {
                        if (i > 0) marginStart = dp(6)
                    }
                )
            }
            keypad.addView(
                row,
                LinearLayout.LayoutParams(-1, dp(62)).apply {
                    if (rowIndex > 0) topMargin = dp(6)
                }
            )
        }
        root.addView(keypad, LinearLayout.LayoutParams(-1, dp(266)).apply { topMargin = dp(5) })
    }
    private fun quickButton(value:String)=Button(context).apply {
        text=value
        textSize=11f
        typeface=Typeface.DEFAULT_BOLD
        gravity=Gravity.CENTER
        minHeight=0
        minWidth=0
        includeFontPadding=false
        setPadding(0,0,0,0)
        isAllCaps=false
        setTextColor(textColor())
        background=statefulBackground(surface2(),primary(),999)
        setOnTouchListener { v,event ->
            when(event.actionMasked){
                android.view.MotionEvent.ACTION_DOWN -> animatePressDown(v)
                android.view.MotionEvent.ACTION_UP, android.view.MotionEvent.ACTION_CANCEL -> animatePressUp(v)
            }
            false
        }
        contentDescription="قيمة سريعة $value دولار"
    }
    private fun keyButton(key:String)=Button(context).apply {
        text=key
        textSize=if(key=="$ ⇄ د.ع") 9.5f else 17f
        typeface=Typeface.DEFAULT_BOLD
        gravity=Gravity.CENTER
        minHeight=0
        minWidth=0
        includeFontPadding=false
        setPadding(0,0,0,0)
        isAllCaps=false
        setTextColor(when(key){"C"->danger();"⌫"->muted();"$ ⇄ د.ع"->primary();else->textColor()})
        background=statefulBackground(surface(),when(key){"C"->danger();"$ ⇄ د.ع"->primary();else->border()},17)
        setOnTouchListener { v,event ->
            when(event.actionMasked){
                android.view.MotionEvent.ACTION_DOWN -> animatePressDown(v)
                android.view.MotionEvent.ACTION_UP, android.view.MotionEvent.ACTION_CANCEL -> animatePressUp(v)
            }
            false
        }
        contentDescription=when(key){"C"->"مسح المبلغ";"⌫"->"حذف آخر رقم";"."->"فاصلة عشرية";"$ ⇄ د.ع"->"تبديل العملة";else->"الرقم $key"}
    }
    private fun pressedSurface(surface:Int): Int {
        val r=Color.red(surface)
        val g=Color.green(surface)
        val b=Color.blue(surface)
        return Color.rgb(
            (r*0.82f).toInt().coerceIn(0,255),
            (g*0.82f).toInt().coerceIn(0,255),
            (b*0.82f).toInt().coerceIn(0,255)
        )
    }
    private fun statefulBackground(surface:Int,rippleColor:Int,radius:Int): RippleDrawable {
        val normal=rounded(surface,radius,border())
        val pressed=rounded(pressedSurface(surface),radius,border())
        val states=android.graphics.drawable.StateListDrawable().apply {
            addState(intArrayOf(android.R.attr.state_pressed),pressed)
            addState(intArrayOf(),normal)
        }
        return RippleDrawable(
            ColorStateList.valueOf(Color.argb(56,Color.red(rippleColor),Color.green(rippleColor),Color.blue(rippleColor))),
            states,
            null
        )
    }
    private fun animatePressDown(v:View){
        v.performHapticFeedback(HapticFeedbackConstants.KEYBOARD_TAP)
        v.animate().cancel()
        v.animate().scaleX(.955f).scaleY(.955f).setDuration(55).start()
    }
    private fun animatePressUp(v:View){
        v.animate().cancel()
        v.animate().scaleX(1f).scaleY(1f).setDuration(90).start()
    }
    private fun handleKey(key:String){ when(key){"C"->rawAmount="0";"⌫"->rawAmount=if(rawAmount.length<=1)"0" else rawAmount.dropLast(1);"."->if(!rawAmount.contains("."))rawAmount+=".";"00","000"->if(rawAmount!="0")rawAmount+=key;"$ ⇄ د.ع"->directionUsd=!directionUsd;else->rawAmount=if(rawAmount=="0")key else rawAmount+key}; render() }
    fun refreshFromPrefs(){
        selectedProvince=prefs.getString(MainActivity.KEY_SELECTED_PROVINCE,"بغداد")?.takeIf{it.isNotBlank()}?:"بغداد"
        ratePer100=readSelectedRate(prefs.getString(MainActivity.KEY_LAST_JSON,null),selectedProvince)

        val currentDark=isDark()
        if(currentDark!=builtDark){
            builtDark=currentDark
            removeAllViews()
            build()
        }

        setBackgroundColor(bg())
        render()
    }
    private fun readSelectedRate(jsonText: String?, province: String): BigDecimal {
        if (jsonText.isNullOrBlank()) return BigDecimal.ZERO
        return try {
            val cities = JSONObject(jsonText).optJSONArray("cities") ?: return BigDecimal.ZERO
            for (i in 0 until cities.length()) {
                val city = cities.optJSONObject(i) ?: continue
                val cityName = city.optString("name").trim()
                val cityProvince = city.optString("province").trim()
                val cityTitle = city.optString("title").trim()
                val citySlug = city.optString("slug").trim()
                val provinceSlug = when (province) {
                    "بغداد" -> "baghdad"
                    "البصرة" -> "basra"
                    "نينوى" -> "mosul"
                    "الأنبار" -> "anbar"
                    "كركوك" -> "kirkuk"
                    "صلاح الدين" -> "salahaddin"
                    "ديالى" -> "diyala"
                    "بابل" -> "babylon"
                    "كربلاء" -> "karbala"
                    "واسط" -> "wasit"
                    "النجف" -> "najaf"
                    "القادسية" -> "qadisiyah"
                    "المثنى" -> "muthanna"
                    "ذي قار" -> "dhiqar"
                    "ميسان" -> "maysan"
                    "أربيل" -> "erbil"
                    "دهوك" -> "dohuk"
                    "السليمانية" -> "slemani"
                    else -> ""
                }
                val matchesProvince =
                    cityName == province ||
                    cityProvince == province ||
                    cityTitle == province ||
                    (provinceSlug.isNotEmpty() && citySlug == provinceSlug)
                if (!matchesProvince) continue

                var best = city.optString("usd_iqd_per_100")
                    .toBigDecimalOrNull()
                    ?.takeIf { it > BigDecimal.ZERO }
                var bestTime = try {
                    java.time.Instant.parse(city.optString("updated_at")).toEpochMilli()
                } catch (_: Exception) {
                    0L
                }

                val sides = city.optJSONArray("sides")
                if (sides != null) {
                    for (j in 0 until sides.length()) {
                        val side = sides.optJSONObject(j) ?: continue
                        if (side.has("side") && !side.isNull("side")) continue

                        val value = side.optString("usd_iqd_per_100")
                            .toBigDecimalOrNull()
                            ?.takeIf { it > BigDecimal.ZERO }
                            ?: continue
                        val time = try {
                            java.time.Instant.parse(side.optString("updated_at")).toEpochMilli()
                        } catch (_: Exception) {
                            0L
                        }
                        if (best == null || time > bestTime) {
                            best = value
                            bestTime = time
                        }
                    }
                }
                return best ?: BigDecimal.ZERO
            }
            BigDecimal.ZERO
        } catch (_: Exception) {
            BigDecimal.ZERO
        }
    }

    private fun render(){
        rateProvince.text=selectedProvince
        if(ratePer100<=BigDecimal.ZERO){ rateValue.text="السعر غير متاح"; resultLabel.text=if(directionUsd)"التحويل إلى دينار" else "التحويل إلى دولار"; resultValue.text="—"; resultUnit.text=if(directionUsd)"د.ع" else "USD"; remainingValue.text="—"; remainingIqd.text="السعر غير متاح حالياً"; papersValue.text="—"; papersRemainder.text="المتبقي —"; inputValue.text=formatInput(rawAmount); inputUnit.text=if(directionUsd)"USD" else "د.ع"; return }
        val perDollar=ratePer100.divide(BigDecimal(100),8,RoundingMode.HALF_UP); val input=rawAmount.toBigDecimalOrNull()?.max(BigDecimal.ZERO)?:BigDecimal.ZERO; val usdAmount=if(directionUsd)input else input.divide(perDollar,8,RoundingMode.HALF_UP); val converted=if(directionUsd)input.multiply(perDollar) else usdAmount
        val papers=usdAmount.divide(BigDecimal(100),0,RoundingMode.FLOOR).toInt(); val paperUsd=BigDecimal(papers).multiply(BigDecimal(100)); val remainderUsd=(usdAmount-paperUsd).max(BigDecimal.ZERO); val remainderIqd=remainderUsd.multiply(perDollar)
        rateValue.text=latinNumber.format(ratePer100.toDouble()); inputValue.text=formatInput(rawAmount); inputUnit.text=if(directionUsd)"USD" else "د.ع"; resultLabel.text=if(directionUsd)"التحويل إلى دينار" else "التحويل إلى دولار"; resultValue.text=if(directionUsd)latinNumber.format(converted.setScale(0,RoundingMode.HALF_UP).toDouble()) else latinDecimal.format(converted.toDouble()); resultUnit.text=if(directionUsd)"د.ع" else "USD"
        papersValue.text=(if(papers==1)"1" else latinNumber.format(papers.toLong()))+" ورقة"; papersRemainder.text="المتبقي "+formatUsd(remainderUsd); remainingValue.text=formatUsd(remainderUsd); remainingIqd.text=latinNumber.format(remainderIqd.setScale(0,RoundingMode.HALF_UP).toDouble())+" د.ع"
    }
    private fun formatUsd(value:BigDecimal)=latinDecimal.format(value.setScale(2,RoundingMode.HALF_UP).toDouble())+" USD"
    private fun formatInput(value:String):String{ val normalized=value.replace(",","").trim(); if(normalized.isBlank())return "0"; val dot=normalized.indexOf("."); val integerPart=if(dot>=0)normalized.substring(0,dot) else normalized; val fraction=if(dot>=0)normalized.substring(dot+1) else ""; val integer=integerPart.toBigDecimalOrNull()?.setScale(0,RoundingMode.DOWN)?.toPlainString()?:"0"; val grouped=try{latinNumber.format(integer.toLong())}catch(_:Exception){integer}; return if(dot>=0)"$grouped.$fraction" else grouped }
}