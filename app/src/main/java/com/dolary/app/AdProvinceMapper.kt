package com.dolary.app

import java.util.Locale

/**
 * Maps the Arabic province name persisted by the Android UI to the canonical
 * campaign province slug used by the commercial Worker and admin dashboard.
 *
 * Rate-data slugs remain untouched; this mapper is intentionally specific to ads.
 */
internal object AdProvinceMapper {
    private val campaignSlugs = mapOf(
        "بغداد" to "baghdad",
        "البصرة" to "basra",
        "نينوى" to "mosul",
        "الموصل" to "mosul",
        "الأنبار" to "anbar",
        "الانبار" to "anbar",
        "كركوك" to "kirkuk",
        "صلاح الدين" to "saladin",
        "ديالى" to "diyala",
        "بابل" to "babylon",
        "كربلاء" to "karbala",
        "واسط" to "wasit",
        "النجف" to "najaf",
        "القادسية" to "qadisiyah",
        "المثنى" to "muthanna",
        "ذي قار" to "dhi-qar",
        "ميسان" to "maysan",
        "أربيل" to "erbil",
        "اربيل" to "erbil",
        "دهوك" to "duhok",
        "السليمانية" to "slemani",
        "حلبجة" to "halabja",
        // Explicitly accept legacy slugs in case an older install persisted one.
        "dohuk" to "duhok",
        "duhok" to "duhok",
        "salahaddin" to "saladin",
        "saladin" to "saladin",
        "dhiqar" to "dhi-qar",
        "dhi-qar" to "dhi-qar",
        "mosul" to "mosul",
        "slemani" to "slemani",
        "erbil" to "erbil"
    )

    fun toCampaignSlug(provinceName: String?): String? {
        val key = provinceName?.trim()?.lowercase(Locale.ROOT).orEmpty()
        if (key.isEmpty()) return null
        return campaignSlugs[key]
    }
}
