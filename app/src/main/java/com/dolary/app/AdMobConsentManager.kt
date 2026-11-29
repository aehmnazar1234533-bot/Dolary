package com.dolary.app

import android.app.Activity
import com.google.android.gms.ads.MobileAds
import com.google.android.ump.ConsentInformation
import com.google.android.ump.ConsentRequestParameters
import com.google.android.ump.UserMessagingPlatform
import android.util.Log

class AdMobConsentManager(private val activity: Activity) {

    companion object {
        private const val TAG = "DolaryAds"
    }

    private val consentInformation: ConsentInformation =
        UserMessagingPlatform.getConsentInformation(activity)

    fun gatherConsent(onComplete: () -> Unit) {
        val params = ConsentRequestParameters.Builder().build()
        Log.d(TAG, "requestConsentInfoUpdate: start")
        consentInformation.requestConsentInfoUpdate(
            activity,
            params,
            {
                Log.d(TAG, "consent updated: status=${consentInformation.consentStatus}, privacyOptions=${consentInformation.privacyOptionsRequirementStatus}, canRequestAds=${consentInformation.canRequestAds()}")
                UserMessagingPlatform.loadAndShowConsentFormIfRequired(activity) { formError ->
                    if (formError != null) {
                        Log.w(TAG, "consent form: code=${formError.errorCode}, message=${formError.message}")
                    } else {
                        Log.d(TAG, "consent form: completed or not required")
                    }
                    Log.d(TAG, "after form: status=${consentInformation.consentStatus}, privacyOptions=${consentInformation.privacyOptionsRequirementStatus}, canRequestAds=${consentInformation.canRequestAds()}")
                    onComplete()
                }
            },
            { error ->
                // UMP may retain a previous valid consent decision. Check canRequestAds even on update errors.
                Log.w(TAG, "consent update failed: code=${error.errorCode}, message=${error.message}, status=${consentInformation.consentStatus}, canRequestAds=${consentInformation.canRequestAds()}")
                onComplete()
            }
        )
    }
    fun canRequestAds(): Boolean = consentInformation.canRequestAds()

    fun privacyOptionsRequired(): Boolean =
        consentInformation.privacyOptionsRequirementStatus ==
            ConsentInformation.PrivacyOptionsRequirementStatus.REQUIRED

    fun showPrivacyOptionsForm() {
        UserMessagingPlatform.showPrivacyOptionsForm(activity) { }
    }

    fun initializeAdsIfAllowed() {
        if (canRequestAds()) {
            Log.d(TAG, "Mobile Ads initialization allowed")
            MobileAds.initialize(activity) { status ->
                Log.d(TAG, "Mobile Ads initialized: ${status.adapterStatusMap}")
            }
        } else {
            Log.w(TAG, "Mobile Ads initialization blocked: canRequestAds=false")
        }
    }
}
