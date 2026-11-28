import java.time.ZonedDateTime
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Properties

plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.android)
    alias(libs.plugins.kotlin.compose)
    alias(libs.plugins.kotlin.serialization)
    alias(libs.plugins.ksp)
    alias(libs.plugins.roborazzi)
}

val keystoreProps = Properties().apply {
    val f = rootProject.file("keystore.properties")
    if (f.exists()) f.inputStream().use { load(it) }
}
val serverUrl = (project.findProperty("yodla.serverUrl") as String?).orEmpty()

android {
    namespace = "uz.yodla.app"
    compileSdk = 35

    defaultConfig {
        applicationId = "uz.yodla.app"
        minSdk = 24
        targetSdk = 35
        // Every build gets a higher version, so an update is always recognisable (Profile → About shows it).
        val built = ZonedDateTime.now(ZoneId.of("Asia/Tashkent"))
        versionCode = ((built.toEpochSecond() - 1767225600L) / 60).toInt() // minutes since 2026-01-01
        versionName = "1.2." + built.format(DateTimeFormatter.ofPattern("MMdd.HHmm"))
        buildConfigField("String", "BUILD_TIME", "\"" + built.format(DateTimeFormatter.ofPattern("dd.MM.yyyy HH:mm")) + "\"")
        buildConfigField("String", "DEFAULT_SERVER_URL", "\"$serverUrl\"")
        // AdMob: pass your own ids with -Pyodla.admobAppId=… -Pyodla.admobBanner=… (defaults are Google's test ids)
        val admobApp = (project.findProperty("yodla.admobAppId") as String?) ?: "ca-app-pub-3940256099942544~3347511713"
        val admobBanner = (project.findProperty("yodla.admobBanner") as String?) ?: "ca-app-pub-3940256099942544/9214589741"
        manifestPlaceholders["admobAppId"] = admobApp
        buildConfigField("String", "ADMOB_BANNER", "\"$admobBanner\"")
        buildConfigField("String", "ADMOB_INTERSTITIAL", "\"" + ((project.findProperty("yodla.admobInterstitial") as String?) ?: "ca-app-pub-3940256099942544/1033173712") + "\"")
        buildConfigField("String", "ADMOB_REWARDED", "\"" + ((project.findProperty("yodla.admobRewarded") as String?) ?: "ca-app-pub-3940256099942544/5224354917") + "\"")
        vectorDrawables { useSupportLibrary = true }
        resourceConfigurations += listOf("en", "uz", "ru")
        // Real phones are ARM; dropping x86 keeps the APK small (Play delivers per-device splits from the AAB anyway).
        ndk { abiFilters += listOf("arm64-v8a", "armeabi-v7a") }
    }

    signingConfigs {
        create("release") {
            if (keystoreProps.isNotEmpty()) {
                storeFile = rootProject.file(keystoreProps.getProperty("storeFile").removePrefix("../"))
                storePassword = keystoreProps.getProperty("storePassword")
                keyAlias = keystoreProps.getProperty("keyAlias")
                keyPassword = keystoreProps.getProperty("keyPassword")
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
            if (keystoreProps.isNotEmpty()) signingConfig = signingConfigs.getByName("release")
        }
        debug { applicationIdSuffix = ".debug" }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
    buildFeatures { compose = true; buildConfig = true }
    androidResources { generateLocaleConfig = true }
    testOptions { unitTests { isIncludeAndroidResources = true } }
    packaging { resources.excludes += setOf("/META-INF/{AL2.0,LGPL2.1}", "META-INF/DEPENDENCIES") }
}

ksp { arg("room.schemaLocation", "$projectDir/schemas") }

dependencies {
    implementation(libs.core.ktx)
    implementation(libs.appcompat)
    implementation(libs.activity.compose)
    implementation(platform(libs.compose.bom))
    implementation(libs.compose.ui)
    implementation(libs.compose.foundation)
    implementation(libs.compose.material3)
    implementation(libs.compose.icons)
    implementation(libs.compose.ui.tooling.preview)
    debugImplementation(libs.compose.ui.tooling)
    implementation(libs.navigation.compose)
    implementation(libs.lifecycle.runtime)
    implementation(libs.lifecycle.viewmodel)
    implementation(libs.room.runtime)
    implementation(libs.room.ktx)
    ksp(libs.room.compiler)
    implementation(libs.work)
    implementation(libs.datastore)
    implementation(libs.splash)
    implementation(libs.exif)
    implementation(libs.serialization)
    implementation(libs.okhttp)
    implementation(libs.coil)
    implementation(libs.pdfbox)
    implementation(libs.mlkit.text)
    implementation(libs.billing)
    implementation(libs.ads)
    implementation(libs.ump)

    testImplementation(libs.junit)
    testImplementation(libs.robolectric)
    testImplementation(libs.test.core)
    testImplementation(platform(libs.compose.bom))
    testImplementation(libs.compose.ui.test)
    testImplementation(libs.roborazzi)
    testImplementation(libs.roborazzi.compose)
    debugImplementation(libs.compose.ui.test.manifest)
}
