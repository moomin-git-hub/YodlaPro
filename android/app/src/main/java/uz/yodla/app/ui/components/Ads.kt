package uz.yodla.app.ui.components

import android.app.Activity
import android.util.DisplayMetrics
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.wrapContentHeight
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.viewinterop.AndroidView
import com.google.android.gms.ads.AdRequest
import com.google.android.gms.ads.AdSize
import com.google.android.gms.ads.AdView
import com.google.android.gms.ads.MobileAds
import com.google.android.gms.ads.FullScreenContentCallback
import com.google.android.gms.ads.LoadAdError
import com.google.android.gms.ads.interstitial.InterstitialAd
import com.google.android.gms.ads.interstitial.InterstitialAdLoadCallback
import com.google.android.gms.ads.rewarded.RewardedAd
import com.google.android.gms.ads.rewarded.RewardedAdLoadCallback
import com.google.android.ump.ConsentRequestParameters
import com.google.android.ump.UserMessagingPlatform
import kotlinx.coroutines.flow.MutableStateFlow
import uz.yodla.app.BuildConfig

/** Google AdMob for the free plan. Consent (UMP) is asked first where the law needs it; no ads for Premium. */
object Ads {
    val ready = MutableStateFlow(false)
    private var started = false
    fun start(activity: Activity) {
        if (started) return
        started = true
        val ci = UserMessagingPlatform.getConsentInformation(activity)
        ci.requestConsentInfoUpdate(activity, ConsentRequestParameters.Builder().build(), {
            UserMessagingPlatform.loadAndShowConsentFormIfRequired(activity) { _ -> if (ci.canRequestAds()) init(activity) }
        }, { _ -> if (ci.canRequestAds()) init(activity) })
        if (ci.canRequestAds()) init(activity)
    }
    private fun init(activity: Activity) {
        if (ready.value) return
        Thread { MobileAds.initialize(activity) { ready.value = true; activity.runOnUiThread { preload(activity) } } }.start()
    }

    // ---- full-screen ads: interstitial after a study session, rewarded for extra free reviews / cards ----
    private var inter: InterstitialAd? = null
    private var rewarded: RewardedAd? = null
    private var lastInter = 0L
    private const val INTER_GAP_MS = 4 * 60_000L // at most one interstitial every 4 minutes
    fun preload(activity: Activity) {
        if (!ready.value) return
        if (inter == null) InterstitialAd.load(activity, BuildConfig.ADMOB_INTERSTITIAL, AdRequest.Builder().build(), object : InterstitialAdLoadCallback() {
            override fun onAdLoaded(ad: InterstitialAd) { inter = ad }
            override fun onAdFailedToLoad(e: LoadAdError) { inter = null }
        })
        if (rewarded == null) RewardedAd.load(activity, BuildConfig.ADMOB_REWARDED, AdRequest.Builder().build(), object : RewardedAdLoadCallback() {
            override fun onAdLoaded(ad: RewardedAd) { rewarded = ad }
            override fun onAdFailedToLoad(e: LoadAdError) { rewarded = null }
        })
    }
    /** Shows the interstitial if one is loaded and the frequency cap allows it. */
    fun showInterstitial(activity: Activity) {
        val ad = inter ?: return preload(activity)
        if (System.currentTimeMillis() - lastInter < INTER_GAP_MS) return
        ad.fullScreenContentCallback = object : FullScreenContentCallback() {
            override fun onAdDismissedFullScreenContent() { preload(activity) }
            override fun onAdFailedToShowFullScreenContent(e: com.google.android.gms.ads.AdError) { preload(activity) }
        }
        inter = null; lastInter = System.currentTimeMillis()
        ad.show(activity)
    }
    val rewardedReady get() = rewarded != null
    /** Shows a rewarded ad; [onReward] runs only when the user watched it to the end. Returns false when none is loaded. */
    fun showRewarded(activity: Activity, onReward: () -> Unit): Boolean {
        val ad = rewarded ?: run { preload(activity); return false }
        rewarded = null
        ad.fullScreenContentCallback = object : FullScreenContentCallback() {
            override fun onAdDismissedFullScreenContent() { preload(activity) }
        }
        ad.show(activity) { onReward() }
        return true
    }
}

/** Adaptive banner across the full width (shown above the bottom navigation for free users). */
@Composable
fun AdBanner(modifier: Modifier = Modifier) {
    val ready by Ads.ready.collectAsState()
    val ctx = LocalContext.current
    if (!ready) return
    val width = remember { val m: DisplayMetrics = ctx.resources.displayMetrics; (m.widthPixels / m.density).toInt() }
    AndroidView(
        factory = { c ->
            AdView(c).apply {
                setAdSize(AdSize.getCurrentOrientationAnchoredAdaptiveBannerAdSize(c, width))
                adUnitId = BuildConfig.ADMOB_BANNER
                loadAd(AdRequest.Builder().build())
            }
        },
        onRelease = { it.destroy() },
        modifier = modifier.fillMaxWidth().wrapContentHeight(),
    )
}
