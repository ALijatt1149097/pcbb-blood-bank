// How the PCBB Android app is built.
//
// Two kinds of build come out of this file:
//   debug    for a developer: allows a plain http:// server on the laptop.
//   release  what people install: https only, shrunk, and signed.

import java.net.URI

plugins {
    alias(libs.plugins.android.application)
}

/** Reads one of the pcbb... settings from gradle.properties or from -Pname=value. */
fun setting(name: String): String = providers.gradleProperty(name).orElse("").get().trim()

/**
 * Checks a server address while building, with the same rules the app uses
 * when it runs (SiteAddress.kt): a scheme and a host, an optional port, and
 * nothing else. A wrong address then stops the build instead of producing an
 * app that cannot open anything.
 */
fun checkedAddress(name: String): String {
    val value = setting(name).trimEnd('/')
    val uri = runCatching { URI(value) }.getOrNull()
    val ok = uri != null &&
        (uri.scheme == "https" || uri.scheme == "http") &&
        !uri.host.isNullOrBlank() &&
        uri.userInfo == null &&
        uri.rawPath.isNullOrEmpty() &&
        uri.rawQuery == null &&
        uri.rawFragment == null
    require(ok) { "$name must look like https://pcbb.example.org (got '$value')" }
    return value
}

val siteUrl = checkedAddress("pcbbSiteUrl")
val lookupUrl = setting("pcbbLookupUrl")
require(lookupUrl.isEmpty() || (lookupUrl.startsWith("https://") && '"' !in lookupUrl && '\\' !in lookupUrl)) {
    "pcbbLookupUrl must be an https:// address or empty (got '$lookupUrl')"
}

// A private signing key, when this computer has one. Without it the build is
// signed with the shared TEST key in keys/ (see keys/README.md).
val privateKeystore = providers.environmentVariable("PCBB_KEYSTORE_FILE").orNull?.takeIf { it.isNotBlank() }

android {
    namespace = "io.github.alijatt1149097.pcbb"
    compileSdk = 36

    defaultConfig {
        applicationId = "io.github.alijatt1149097.pcbb"
        // Android 8.0 and newer: about 97 in 100 phones in use.
        minSdk = 26
        targetSdk = 36
        versionCode = setting("pcbbVersionCode").toInt()
        versionName = setting("pcbbVersionName")

        // Values the Kotlin code reads as BuildConfig.SITE_URL and so on.
        buildConfigField("String", "SITE_URL", "\"$siteUrl\"")
        buildConfigField("String", "LOOKUP_URL", "\"$lookupUrl\"")
        buildConfigField("boolean", "ALLOW_HTTP", "false")
    }

    signingConfigs {
        create("test") {
            storeFile = rootProject.file("keys/test-signing.jks")
            storePassword = "pcbb-test"
            keyAlias = "pcbb-test"
            keyPassword = "pcbb-test"
        }
        if (privateKeystore != null) {
            create("private") {
                storeFile = file(privateKeystore)
                storePassword = providers.environmentVariable("PCBB_KEYSTORE_PASSWORD").get()
                keyAlias = providers.environmentVariable("PCBB_KEY_ALIAS").get()
                keyPassword = providers.environmentVariable("PCBB_KEY_PASSWORD").get()
            }
        }
    }

    buildTypes {
        debug {
            // Its own id, so it can sit on a phone next to the real app.
            applicationIdSuffix = ".debug"
            versionNameSuffix = "-debug"
            signingConfig = signingConfigs.getByName("test")
            // A developer's laptop serves plain http, and a fixed address is
            // easier to work with than one that is looked up.
            buildConfigField("boolean", "ALLOW_HTTP", "true")
            buildConfigField("String", "LOOKUP_URL", "\"\"")
        }
        release {
            // Remove code and files the app never uses. The file becomes smaller
            // and harder to pick apart.
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
            if (privateKeystore != null) {
                signingConfig = signingConfigs.getByName("private")
            } else {
                // Anyone can read the test key, so a test build gets its own id.
                // A properly signed app can later be installed next to it.
                signingConfig = signingConfigs.getByName("test")
                applicationIdSuffix = ".test"
                versionNameSuffix = "-test"
            }
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    buildFeatures {
        buildConfig = true
    }

    lint {
        // "A newer version exists" is Dependabot's job, not a reason to fail a build.
        disable += setOf("GradleDependency", "NewerVersionAvailable", "AndroidGradlePluginVersion", "OldTargetApi")
        abortOnError = true
    }
}

// What people install must talk to an https server. A plain http address is
// for the debug build only.
tasks.matching { it.name.endsWith("Release") && (it.name.startsWith("assemble") || it.name.startsWith("bundle")) }
    .configureEach {
        doFirst {
            require(siteUrl.startsWith("https://")) {
                "A release build needs an https:// address in pcbbSiteUrl (got '$siteUrl')"
            }
        }
    }

dependencies {
    implementation(libs.androidx.activity)
    implementation(libs.androidx.appcompat)
    implementation(libs.androidx.core)
    implementation(libs.androidx.swiperefreshlayout)
    implementation(libs.androidx.webkit)
    implementation(libs.material)

    // Tests that run on the build computer, with no phone needed.
    testImplementation(libs.junit)
    // Android has its own JSON reader. This is the same one for the build computer.
    testImplementation(libs.json)
}
