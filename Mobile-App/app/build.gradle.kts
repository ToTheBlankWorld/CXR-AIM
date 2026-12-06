plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.compose)
    alias(libs.plugins.kotlin.serialization)
}

android {
    namespace = "org.pilss.mobile"
    compileSdk = 37

    defaultConfig {
        applicationId = "org.pilss.mobile"
        minSdk = 26
        targetSdk = 37
        versionCode = 10
        versionName = "1.0.0-stage12"
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    buildFeatures {
        compose = true
    }
}

dependencies {
    implementation(libs.androidx.core.ktx)
    implementation(libs.androidx.lifecycle.runtime.compose)
    implementation(libs.androidx.lifecycle.viewmodel.compose)
    implementation(libs.androidx.activity.compose)

    implementation(platform(libs.androidx.compose.bom))
    implementation(libs.androidx.compose.ui)
    implementation(libs.androidx.compose.ui.graphics)
    implementation(libs.androidx.compose.ui.tooling.preview)
    implementation(libs.androidx.compose.material3)
    implementation(libs.androidx.compose.material.icons.extended)
    implementation(libs.androidx.navigation.compose)

    // Liquid Glass chrome (Stage 13): backdrop blur + lens refraction for
    // the floating dock and glass surfaces. No network, no trackers —
    // pure local rendering over the app's own recorded layer.
    implementation(libs.kyant.backdrop)

    // LAN networking stack (Stage 2): OkHttp + Retrofit with explicit
    // timeouts, kotlinx-serialization DTOs. All traffic targets the
    // user-configured local workstation only — no cloud endpoints.
    implementation(libs.retrofit)
    implementation(libs.retrofit.converter.kotlinx.serialization)
    implementation(libs.okhttp)
    implementation(libs.kotlinx.serialization.json)

    // QR scanning (Stage 3): fully offline bundled ML Kit model + CameraX.
    // No cloud barcode service; camera used only inside the scanner screen.
    implementation(libs.mlkit.barcode.scanning)
    implementation(libs.androidx.camera.camera2)
    implementation(libs.androidx.camera.lifecycle)
    implementation(libs.androidx.camera.view)

    // Secure session storage (Stage 4): AndroidX Security Crypto wraps
    // Android Keystore keys (AES256-GCM) for the auth token. NO plaintext
    // fallback exists — initialization failures must fail safely.
    implementation(libs.androidx.security.crypto)

    debugImplementation(libs.androidx.compose.ui.tooling)

    testImplementation(libs.junit)
    testImplementation(libs.kotlinx.coroutines.test)
    testImplementation(libs.okhttp)
    testImplementation(libs.okhttp.mockwebserver)
    testImplementation(libs.kotlinx.serialization.json)
    testImplementation(libs.retrofit)
}
