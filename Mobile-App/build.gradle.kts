// PILSS — GREYHOUNDS AIM TRAINING
// Root build configuration. Version catalog: gradle/libs.versions.toml
//
// AGP 9 provides built-in Kotlin compilation (no separate kotlin-android
// plugin). Only the Compose compiler plugin is applied on top; its version
// matches AGP's embedded Kotlin (see libs.versions.toml).
plugins {
    alias(libs.plugins.android.application) apply false
    alias(libs.plugins.kotlin.compose) apply false
    alias(libs.plugins.kotlin.serialization) apply false
}
