package uz.yodla.app.data

import android.app.Activity
import android.app.Application
import com.android.billingclient.api.*
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.serialization.json.*
import kotlin.coroutines.resume

/** What the server says about the user's plan (GET /api/premium). */
data class Plan(
    val premium: Boolean = false, val until: Long? = null, val source: String? = null,
    val aiUsed: Int = 0, val aiLimit: Int = 10, val storageUsed: Long = 0, val storageLimit: Long = 100L * 1024 * 1024,
    val accountTag: String = "", val loaded: Boolean = false,
)
/** One subscription option from Google Play (monthly / yearly base plan). */
data class Offer(val basePlan: String, val price: String, val period: String, val offerToken: String, val details: ProductDetails)

/**
 * Yodla Premium through Google Play Billing. The server verifies every purchase token
 * (POST /api/premium/google) and is the only source of truth for the plan.
 */
class Billing(private val app: Application, private val repo: Repo) : PurchasesUpdatedListener {
    companion object { const val PRODUCT = "yodla_premium" }
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)
    private val _plan = MutableStateFlow(Plan())
    val plan = _plan.asStateFlow()
    private val _offers = MutableStateFlow<List<Offer>>(emptyList())
    val offers = _offers.asStateFlow()
    /** "" idle · "busy" · "ok" · error code */
    val status = MutableStateFlow("")

    private val client: BillingClient = BillingClient.newBuilder(app).setListener(this)
        .enablePendingPurchases(PendingPurchasesParams.newBuilder().enableOneTimeProducts().build()).build()

    private suspend fun connect(): Boolean {
        if (client.isReady) return true
        return suspendCancellableCoroutine { c ->
            client.startConnection(object : BillingClientStateListener {
                override fun onBillingSetupFinished(r: BillingResult) { if (c.isActive) c.resume(r.responseCode == BillingClient.BillingResponseCode.OK) }
                override fun onBillingServiceDisconnected() { if (c.isActive) c.resume(false) }
            })
        }
    }

    /** Reads the plan from the server (cloud accounts only). */
    suspend fun refresh() {
        if (!repo.cloud) { _plan.value = Plan(loaded = true); return }
        runCatching { repo.api.request("GET", "/premium").jsonObject }.onSuccess { o ->
            fun num(path: String, key: String) = o[path]?.jsonObject?.get(key)?.jsonPrimitive
            _plan.value = Plan(
                premium = o["premium"]?.jsonPrimitive?.booleanOrNull == true,
                until = o["until"]?.jsonPrimitive?.longOrNull, source = o["source"]?.jsonPrimitive?.contentOrNull,
                aiUsed = num("ai", "used")?.intOrNull ?: 0, aiLimit = num("ai", "limit")?.intOrNull ?: 10,
                storageUsed = num("storage", "used")?.longOrNull ?: 0, storageLimit = num("storage", "limit")?.longOrNull ?: 0,
                accountTag = o["accountTag"]?.jsonPrimitive?.contentOrNull.orEmpty(), loaded = true,
            )
        }
    }

    /** Prices from Google Play for the paywall. */
    suspend fun loadOffers() {
        if (!connect()) return
        val params = QueryProductDetailsParams.newBuilder().setProductList(listOf(
            QueryProductDetailsParams.Product.newBuilder().setProductId(PRODUCT).setProductType(BillingClient.ProductType.SUBS).build())).build()
        val res = client.queryProductDetails(params)
        val list = res.productDetailsList.orEmpty().flatMap { pd ->
            pd.subscriptionOfferDetails.orEmpty()
                .groupBy { it.basePlanId }
                // prefer an intro/free-trial offer for the base plan if there is one, else the base plan itself
                .map { (_, offers) -> offers.firstOrNull { it.offerId != null } ?: offers.first() }
                .map { o -> val last = o.pricingPhases.pricingPhaseList.last(); Offer(o.basePlanId, last.formattedPrice, last.billingPeriod, o.offerToken, pd) }
        }
        _offers.value = list.sortedBy { if (it.period.endsWith("Y")) 0 else 1 }
    }

    fun buy(activity: Activity, offer: Offer) {
        scope.launch {
            if (!repo.cloud) { status.value = "needAccount"; return@launch }
            if (_plan.value.accountTag.isBlank()) refresh()
            if (!connect()) { status.value = "billingUnavailable"; return@launch }
            val p = BillingFlowParams.ProductDetailsParams.newBuilder().setProductDetails(offer.details).setOfferToken(offer.offerToken).build()
            val flow = BillingFlowParams.newBuilder().setProductDetailsParamsList(listOf(p)).setObfuscatedAccountId(_plan.value.accountTag).build()
            val r = client.launchBillingFlow(activity, flow)
            if (r.responseCode != BillingClient.BillingResponseCode.OK) status.value = "billingError"
        }
    }

    override fun onPurchasesUpdated(r: BillingResult, purchases: MutableList<Purchase>?) {
        when (r.responseCode) {
            BillingClient.BillingResponseCode.OK -> scope.launch { purchases.orEmpty().forEach { send(it) } }
            BillingClient.BillingResponseCode.USER_CANCELED -> status.value = ""
            BillingClient.BillingResponseCode.ITEM_ALREADY_OWNED -> scope.launch { restore() }
            else -> status.value = "billingError"
        }
    }

    private suspend fun send(p: Purchase) {
        if (p.purchaseState != Purchase.PurchaseState.PURCHASED) { if (p.purchaseState == Purchase.PurchaseState.PENDING) status.value = "pending"; return }
        status.value = "busy"
        runCatching {
            repo.api.request("POST", "/premium/google", buildJsonObject { put("purchaseToken", p.purchaseToken); put("productId", p.products.firstOrNull() ?: PRODUCT) })
        }.onSuccess { refresh(); status.value = if (_plan.value.premium) "ok" else "" }
            .onFailure { status.value = (it as? ApiException)?.code ?: "billingError" }
    }

    /** Sends the Play purchases of this Google account to the server again ("Restore purchases" and app start). */
    suspend fun restore(quiet: Boolean = false) {
        if (!repo.cloud || !connect()) { if (!quiet) status.value = if (!repo.cloud) "needAccount" else "billingUnavailable"; return }
        val res = client.queryPurchasesAsync(QueryPurchasesParams.newBuilder().setProductType(BillingClient.ProductType.SUBS).build())
        val owned = res.purchasesList.filter { it.purchaseState == Purchase.PurchaseState.PURCHASED }
        if (owned.isEmpty()) { refresh(); if (!quiet) status.value = "nothingToRestore"; return }
        owned.forEach { send(it) }
        if (quiet && status.value != "busy") status.value = ""
    }
}

/** Free plan limits (Premium has none). Counted on the device from today's data, so they also work offline. */
object FreeLimits {
    const val REVIEWS_PER_DAY = 50
    const val NEW_CARDS_PER_DAY = 20
    /** true when the user is on the free plan (plan known and not Premium) */
    fun free(): Boolean = uz.yodla.app.Graph.billing.plan.value.let { it.loaded && !it.premium }
    fun reviewsToday(d: AppData): Int { val s = Srs.startOfDay(now()); return d.reviews.count { it.ts >= s } }
    /** notes (a card with its reverse / cloze siblings counts once) created today */
    fun createdToday(d: AppData): Int { val s = Srs.startOfDay(now()); return d.cards.filter { it.createdAt >= s && it.type != CardType.REVERSE }.map { it.noteId }.distinct().size }
    fun reviewsLeft(d: AppData) = if (free()) (REVIEWS_PER_DAY + bonus("reviews") - reviewsToday(d)).coerceAtLeast(0) else Int.MAX_VALUE
    fun createLeft(d: AppData) = if (free()) (NEW_CARDS_PER_DAY + bonus("create") - createdToday(d)).coerceAtLeast(0) else Int.MAX_VALUE

    // ---- rewarded ads: watch an ad → +10 reviews or +5 new cards today (up to 3 ads a day) ----
    const val REWARD_REVIEWS = 10
    const val REWARD_CARDS = 5
    const val REWARDS_PER_DAY = 3
    private fun prefs() = uz.yodla.app.Graph.repo.ctx.getSharedPreferences("yodla_ads", android.content.Context.MODE_PRIVATE)
    private fun day() = java.text.SimpleDateFormat("yyyyMMdd", java.util.Locale.US).format(java.util.Date())
    fun bonus(kind: String): Int = prefs().getInt("bonus_${kind}_${day()}", 0)
    fun rewardsToday(): Int = prefs().getInt("rewards_${day()}", 0)
    fun canReward() = free() && rewardsToday() < REWARDS_PER_DAY
    /** Credits one watched rewarded ad; returns the amount added. */
    fun addReward(kind: String): Int {
        val n = if (kind == "reviews") REWARD_REVIEWS else REWARD_CARDS
        val d = day()
        prefs().edit().putInt("bonus_${kind}_$d", bonus(kind) + n).putInt("rewards_$d", rewardsToday() + 1).apply()
        return n
    }
}

/** Ask the UI to show the "free limit reached" dialog: "reviews" or "create". */
object Paywall { val ask = kotlinx.coroutines.flow.MutableStateFlow<String?>(null) }
