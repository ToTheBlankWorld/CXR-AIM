package org.pilss.mobile

import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Test
import org.pilss.mobile.ui.screens.SettingsUiState

/**
 * The app version has ONE source of truth. [PILSS_APP_VERSION] must match the
 * manifest `versionName` in app/build.gradle.kts, and the Settings screen must
 * display exactly that constant. Regression guard for the drift this fix
 * removed: Settings showed "0.7.0-stage7" and the heartbeat reported
 * "0.6.0-stage6" while the manifest was already at "1.0.0-stage12".
 */
class AppVersionConsistencyTest {

    private val versionNameRegex = Regex("versionName\\s*=\\s*\"([^\"]+)\"")

    @Test
    fun `PILSS_APP_VERSION matches the manifest versionName`() {
        val gradleFile = appGradleFile()
        val versionName = versionNameRegex.find(gradleFile.readText())
            ?.groupValues?.get(1)
            ?: error("versionName not found in ${gradleFile.absolutePath}")
        assertEquals(
            "PILSS_APP_VERSION drifted from versionName in app/build.gradle.kts",
            versionName,
            PILSS_APP_VERSION
        )
    }

    @Test
    fun `settings screen shows the shared app version`() {
        assertEquals(PILSS_APP_VERSION, SettingsUiState().appVersion)
    }

    /** app/build.gradle.kts, located regardless of the unit-test working directory. */
    private fun appGradleFile(): File {
        var dir: File? = File(".").absoluteFile
        while (dir != null) {
            for (candidate in listOf(
                File(dir, "build.gradle.kts"), // working dir = app module
                File(dir, "app/build.gradle.kts"), // working dir = Mobile-App
                File(dir, "Mobile-App/app/build.gradle.kts") // working dir = repo root
            )) {
                if (candidate.isFile && candidate.readText().contains("versionName")) {
                    return candidate
                }
            }
            dir = dir.parentFile
        }
        error("app/build.gradle.kts not found from ${File(".").absolutePath}")
    }
}
