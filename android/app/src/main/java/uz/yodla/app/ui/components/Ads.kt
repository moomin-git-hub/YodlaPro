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
        Thread { MobileAds.initialize(activity) { ready.value = true } }.start()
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
