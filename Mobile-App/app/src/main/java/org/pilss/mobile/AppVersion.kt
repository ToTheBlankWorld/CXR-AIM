package org.pilss.mobile

/**
 * Single source of truth for the user-visible app version: shown in the
 * Settings screen and reported to the workstation on heartbeat
 * (`MobileHeartbeatRequest.appVersion`). MUST stay in sync with `versionName`
 * in app/build.gradle.kts — drift is a defect (see AppVersionConsistencyTest).
 */
const val PILSS_APP_VERSION: String = "1.0.0-stage12"
