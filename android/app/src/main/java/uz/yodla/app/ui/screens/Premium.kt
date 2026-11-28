package uz.yodla.app.ui.screens

import android.app.Activity
import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.navigation.NavHostController
import uz.yodla.app.Graph
import uz.yodla.app.R
import uz.yodla.app.go
import uz.yodla.app.data.Offer
import uz.yodla.app.ui.components.*
import uz.yodla.app.ui.theme.*
import java.text.DateFormat
import kotlinx.coroutines.launch

private fun mb(b: Long) = if (b >= 1024L * 1024 * 1024) "%.0f GB".format(b / (1024.0 * 1024 * 1024)) else "%.0f MB".format(b / (1024.0 * 1024))

/** Yodla Premium: what you get, Google Play plans, restore / manage. */
@Composable
fun PremiumScreen(nav: NavHostController) {
    val ctx = LocalContext.current
    val toast = LocalToast.current
    val billing = Graph.billing
    val plan by billing.plan.collectAsState()
    val offers by billing.offers.collectAsState()
    val status by billing.status.collectAsState()
    val user = appData().session.user
    var chosen by remember { mutableStateOf<String?>(null) }
    LaunchedEffect(Unit) { billing.status.value = ""; billing.refresh(); billing.loadOffers() }
    LaunchedEffect(status) {
        val msg = when (status) {
            "ok" -> R.string.premiumThanks; "pending" -> R.string.premiumPending; "nothingToRestore" -> R.string.premiumNothing
            "needAccount" -> R.string.premiumNeedAccount; "billingUnavailable", "billingError", "billingNotConfigured" -> R.string.premiumBillingError
            "", "busy" -> 0; else -> 0
        }
        if (msg != 0) toast(ctx.getString(msg)) else if (status !in setOf("", "busy")) toast(status)
    }

    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
        PageHeader(stringResource(R.string.premium), onBack = { nav.popBackStack() })
        // hero
        Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(32.dp)).background(BrandGradient).padding(24.dp), horizontalAlignment = Alignment.CenterHorizontally) {
            Box(Modifier.size(64.dp).clip(RoundedCornerShape(22.dp)).background(Color.White.copy(alpha = 0.18f)), contentAlignment = Alignment.Center) {
                Icon(Icons.Rounded.WorkspacePremium, null, tint = Color.White, modifier = Modifier.size(36.dp))
            }
            Spacer(Modifier.height(12.dp))
            Text("Yodla Premium", color = Color.White, fontWeight = FontWeight.ExtraBold, fontSize = 28.sp)
            Text(stringResource(if (plan.premium) R.string.premiumActive else R.string.premiumTagline), color = Color.White.copy(alpha = 0.85f), textAlign = TextAlign.Center, style = MaterialTheme.typography.bodyMedium)
            if (plan.premium) {
                Spacer(Modifier.height(10.dp))
                Text(plan.until?.let { stringResource(R.string.premiumUntil, DateFormat.getDateInstance(DateFormat.MEDIUM).format(it)) } ?: stringResource(R.string.premiumForever),
                    Modifier.clip(CircleShape).background(Color.White.copy(alpha = 0.2f)).padding(horizontal = 14.dp, vertical = 6.dp), color = Color.White, fontWeight = FontWeight.Bold, style = MaterialTheme.typography.labelLarge)
            }
        }

        // usage today
        if (plan.loaded && user?.mode == "cloud") YCard(Modifier.fillMaxWidth(), padding = 16.dp) {
            Text(stringResource(R.string.premiumUsage), style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.Bold)
            Spacer(Modifier.height(10.dp))
            UsageRow(Icons.Rounded.AutoAwesome, stringResource(R.string.premiumAiToday), "${plan.aiUsed} / ${plan.aiLimit}", plan.aiUsed.toFloat() / plan.aiLimit.coerceAtLeast(1))
            Spacer(Modifier.height(10.dp))
            UsageRow(Icons.Rounded.Image, stringResource(R.string.premiumStorage), "${mb(plan.storageUsed)} / ${mb(plan.storageLimit)}", plan.storageUsed.toFloat() / plan.storageLimit.coerceAtLeast(1))
        }

        // Free vs Premium
        YCard(Modifier.fillMaxWidth(), padding = 16.dp) {
            Row(Modifier.fillMaxWidth()) {
                Spacer(Modifier.weight(1f))
                Text(stringResource(R.string.free), Modifier.width(72.dp), textAlign = TextAlign.Center, style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
                Text("Premium", Modifier.width(80.dp), textAlign = TextAlign.Center, style = MaterialTheme.typography.labelLarge, color = Brand, fontWeight = FontWeight.ExtraBold)
            }
            Compare(Icons.Rounded.Repeat, stringResource(R.string.premiumReviews), "50", "∞")
            Compare(Icons.Rounded.AddCard, stringResource(R.string.premiumNewCards), "20", "∞")
            Compare(Icons.Rounded.Block, stringResource(R.string.premiumNoAds), null, "✓")
            Compare(Icons.Rounded.Send, stringResource(R.string.premiumTelegram), null, "✓")
            Compare(Icons.Rounded.AutoAwesome, stringResource(R.string.premiumAiPerDay), "10", "300")
            Compare(Icons.Rounded.Image, stringResource(R.string.premiumImages), "100 MB", "5 GB")
            Compare(Icons.Rounded.Hub, "Claude · ChatGPT · Gemini", null, "✓")
            Compare(Icons.Rounded.Sync, stringResource(R.string.premiumSync), "✓", "✓")
        }

        if (!plan.premium) {
            if (user?.mode != "cloud") {
                Notice(stringResource(R.string.premiumNeedAccount), Brand)
                PrimaryButton(stringResource(R.string.connectAccount), { nav.go("account") }, Modifier.fillMaxWidth(), icon = Icons.Rounded.CloudUpload)
            } else {
                val list = offers.ifEmpty { null }
                if (list == null) {
                    // Play not reachable / products not set up yet: show the planned prices
                    PlanCard(stringResource(R.string.premiumYearly), "349 000 so‘m", stringResource(R.string.perYear), "-40%", true) {}
                    PlanCard(stringResource(R.string.premiumMonthly), "49 000 so‘m", stringResource(R.string.perMonth), null, false) {}
                    Text(stringResource(R.string.premiumPlayOnly), style = Muted, textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth())
                } else {
                    val sel = list.firstOrNull { it.basePlan == chosen } ?: list.first()
                    list.forEach { o ->
                        val yearly = o.period.endsWith("Y")
                        PlanCard(stringResource(if (yearly) R.string.premiumYearly else R.string.premiumMonthly), o.price, stringResource(if (yearly) R.string.perYear else R.string.perMonth),
                            if (yearly) "-40%" else null, o == sel) { chosen = o.basePlan }
                    }
                    PrimaryButton(stringResource(R.string.premiumSubscribe), { (ctx as? Activity)?.let { billing.buy(it, sel) } }, Modifier.fillMaxWidth().height(56.dp), loading = status == "busy", icon = Icons.Rounded.WorkspacePremium)
                    Text(stringResource(R.string.premiumTerms), style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant, textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth())
                }
            }
        }
        if (user?.mode == "cloud") Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            val scope = rememberCoroutineScope()
            SecondaryButton(stringResource(R.string.premiumRestore), { scope.launch { Graph.billing.restore() } }, Modifier.weight(1f), icon = Icons.Rounded.Restore)
            if (plan.premium && plan.source == "google_play") SecondaryButton(stringResource(R.string.premiumManage), {
                ctx.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("https://play.google.com/store/account/subscriptions?sku=yodla_premium&package=${ctx.packageName}")))
            }, Modifier.weight(1f), icon = Icons.Rounded.OpenInNew)
        }
        Spacer(Modifier.height(24.dp))
    }
}


@Composable
private fun UsageRow(icon: ImageVector, label: String, value: String, frac: Float) {
    Row(verticalAlignment = Alignment.CenterVertically) {
        Icon(icon, null, tint = Brand, modifier = Modifier.size(18.dp)); Spacer(Modifier.width(8.dp))
        Text(label, Modifier.weight(1f), style = MaterialTheme.typography.bodyMedium)
        Text(value, style = MaterialTheme.typography.labelLarge, fontWeight = FontWeight.Bold)
    }
    Spacer(Modifier.height(6.dp))
    LinearProgressIndicator({ frac.coerceIn(0f, 1f) }, Modifier.fillMaxWidth().height(6.dp).clip(CircleShape), color = if (frac >= 1f) Rose else Brand, trackColor = MaterialTheme.colorScheme.onSurface.copy(alpha = 0.07f))
}

@Composable
private fun Compare(icon: ImageVector, label: String, free: String?, premium: String) {
    Row(Modifier.fillMaxWidth().padding(vertical = 9.dp), verticalAlignment = Alignment.CenterVertically) {
        Icon(icon, null, tint = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.size(20.dp)); Spacer(Modifier.width(10.dp))
        Text(label, Modifier.weight(1f), style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.SemiBold)
        Text(free ?: "—", Modifier.width(72.dp), textAlign = TextAlign.Center, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        Text(premium, Modifier.width(80.dp), textAlign = TextAlign.Center, style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.ExtraBold, color = Brand)
    }
}

@Composable
private fun PlanCard(title: String, price: String, per: String, badge: String?, selected: Boolean, onClick: () -> Unit) {
    val cs = MaterialTheme.colorScheme
    Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(24.dp)).background(if (selected) Brand.copy(alpha = 0.10f) else cs.surface)
        .border(if (selected) 2.dp else 1.dp, if (selected) Brand else cs.outline, RoundedCornerShape(24.dp)).clickable(onClick = onClick).padding(18.dp),
        verticalAlignment = Alignment.CenterVertically) {
        RadioButton(selected, onClick)
        Spacer(Modifier.width(6.dp))
        Column(Modifier.weight(1f)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(title, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                if (badge != null) { Spacer(Modifier.width(8.dp)); Text(badge, Modifier.clip(CircleShape).background(Emerald).padding(horizontal = 8.dp, vertical = 2.dp), color = Color.White, style = MaterialTheme.typography.labelSmall, fontWeight = FontWeight.ExtraBold) }
            }
        }
        Column(horizontalAlignment = Alignment.End) {
            Text(price, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.ExtraBold)
            Text(per, style = MaterialTheme.typography.labelSmall, color = cs.onSurfaceVariant)
        }
    }
}

/** Small banner for the Profile screen. */
@Composable
fun PremiumBanner(nav: NavHostController) {
    val plan by Graph.billing.plan.collectAsState()
    Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(24.dp)).background(if (plan.premium) Brand.copy(alpha = 0.10f) else Color.Transparent)
        .then(if (plan.premium) Modifier else Modifier.background(BrandGradient)).clickable { nav.go("premium") }.padding(16.dp), verticalAlignment = Alignment.CenterVertically) {
        Icon(Icons.Rounded.WorkspacePremium, null, tint = if (plan.premium) Brand else Color.White, modifier = Modifier.size(28.dp))
        Spacer(Modifier.width(12.dp))
        Column(Modifier.weight(1f)) {
            Text(if (plan.premium) "Yodla Premium ✓" else stringResource(R.string.premiumGet), fontWeight = FontWeight.ExtraBold, color = if (plan.premium) MaterialTheme.colorScheme.onSurface else Color.White)
            Text(stringResource(if (plan.premium) R.string.premiumActiveShort else R.string.premiumTaglineShort), style = MaterialTheme.typography.bodySmall,
                color = if (plan.premium) MaterialTheme.colorScheme.onSurfaceVariant else Color.White.copy(alpha = 0.85f), maxLines = 2)
        }
        Icon(Icons.Rounded.ChevronRight, null, tint = if (plan.premium) MaterialTheme.colorScheme.outline else Color.White)
    }
}

/** "Free limit reached" dialog (50 reviews / 20 new cards a day) — Premium, or a rewarded ad for a few more. */
@Composable
fun LimitDialog(kind: String, onPremium: () -> Unit, onDismiss: () -> Unit) {
    val ctx = LocalContext.current
    val toast = LocalToast.current
    val canReward = remember { uz.yodla.app.data.FreeLimits.canReward() }
    LaunchedEffect(Unit) { (ctx as? Activity)?.let { uz.yodla.app.ui.components.Ads.start(it); uz.yodla.app.ui.components.Ads.preload(it) } }
    AlertDialog(onDismiss,
        icon = { Icon(Icons.Rounded.WorkspacePremium, null, tint = Brand) },
        title = { Text(stringResource(if (kind == "reviews") R.string.limitReviewsTitle else R.string.limitCreateTitle), textAlign = TextAlign.Center) },
        text = {
            Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(14.dp)) {
                Text(stringResource(if (kind == "reviews") R.string.limitReviewsText else R.string.limitCreateText), textAlign = TextAlign.Center)
                if (canReward) OutlinedButton({
                    val act = ctx as? Activity ?: return@OutlinedButton
                    val shown = uz.yodla.app.ui.components.Ads.showRewarded(act) {
                        val n = uz.yodla.app.data.FreeLimits.addReward(kind)
                        toast(ctx.getString(if (kind == "reviews") R.string.rewardedReviews else R.string.rewardedCards, n))
                    }
                    if (shown) onDismiss() else toast(ctx.getString(R.string.adNotReady))
                }, Modifier.fillMaxWidth()) {
                    Icon(Icons.Rounded.OndemandVideo, null, Modifier.size(18.dp)); Spacer(Modifier.width(8.dp))
                    Text(stringResource(if (kind == "reviews") R.string.watchAdReviews else R.string.watchAdCards,
                        if (kind == "reviews") uz.yodla.app.data.FreeLimits.REWARD_REVIEWS else uz.yodla.app.data.FreeLimits.REWARD_CARDS))
                }
            }
        },
        confirmButton = { Button(onPremium) { Text(stringResource(R.string.premiumGet)) } },
        dismissButton = { TextButton(onDismiss) { Text(stringResource(R.string.later)) } })
}
