package com.dolary.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class AdProvinceMapperTest {

    @Test
    fun mapsArabicProvinceNamesToCanonicalCampaignSlugs() {
        assertEquals("baghdad", AdProvinceMapper.toCampaignSlug("بغداد"))
        assertEquals("basra", AdProvinceMapper.toCampaignSlug("البصرة"))
        assertEquals("duhok", AdProvinceMapper.toCampaignSlug("دهوك"))
        assertEquals("saladin", AdProvinceMapper.toCampaignSlug("صلاح الدين"))
        assertEquals("dhi-qar", AdProvinceMapper.toCampaignSlug("ذي قار"))
        assertEquals("halabja", AdProvinceMapper.toCampaignSlug("حلبجة"))
    }

    @Test
    fun normalizesLegacyPersistedSlugs() {
        assertEquals("duhok", AdProvinceMapper.toCampaignSlug("dohuk"))
        assertEquals("saladin", AdProvinceMapper.toCampaignSlug("salahaddin"))
        assertEquals("dhi-qar", AdProvinceMapper.toCampaignSlug("dhiqar"))
    }

    @Test
    fun rejectsUnknownProvinceInsteadOfSilentlyTargetingBaghdad() {
        assertNull(AdProvinceMapper.toCampaignSlug("مدينة غير معروفة"))
        assertNull(AdProvinceMapper.toCampaignSlug(null))
        assertNull(AdProvinceMapper.toCampaignSlug(""))
    }
}
