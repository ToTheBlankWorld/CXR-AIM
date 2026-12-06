# TARIS Mobile (Kotlin / Jetpack Compose)

Native Android client for the TARIS workstation — the Kotlin twin of the
React Native app in `../react-app`. As of Stage 13 the UI is a 1:1 port of
the RN design (same tokens, type scale, spacing and every screen layout),
rendered in Jetpack Compose with a **liquid-glass** material on the
floating chrome.

## Highlights

- **Exact RN parity**: Welcome hero card, kit buttons/inputs/cards/badges,
  avatar shell header, gradient Home hero per role, live console
  (meta strip, stat tiles, target & baseline, camera configuration,
  Before Fire / Trigger lane control, Confirmed/Metrics tables),
  History/Devices/Audit/Diagnostics/Profile/Settings tabs.
- **Liquid glass** (`ui/liquid`): the bottom dock and glass surfaces
  refract a recorded layer of the content behind them (blur + edge lens
  on API 33+, frosted blur on API 31–32, translucent TARIS rim fallback
  below). The selected tab pill glides on a spring and stretches with
  its velocity; buttons answer presses with a swell and a pool of light.
- **Security posture**: LAN-only traffic to the user-configured
  workstation, Keystore-backed session storage, no backup extraction,
  runtime-gated camera / local-network / notification permissions,
  fixed user-safe error copy (no raw backend text in the UI).

## Build & test

Requires JDK 17 and Android SDK 37.

```powershell
$env:JAVA_HOME = "<jdk17>"          # e.g. %USERPROFILE%\.gradle\jdks\eclipse_adoptium-17-amd64-windows.2
$env:ANDROID_HOME = "$env:LOCALAPPDATA\Android\Sdk"
.\gradlew.bat :app:assembleDebug :app:testDebugUnitTest
.\gradlew.bat :app:assembleRelease :app:lintDebug
```

## Emulator notes

- The emulator reaches a workstation running on the dev host at
  `10.0.2.2:<port>` (manual connect flow). Android 17 gates LAN access
  behind `ACCESS_LOCAL_NETWORK`; the app requests it in-flow on
  Connect/Login actions (dialog appears on first use).
- Sign in with any workstation account; role determines the tab set
  (shooter/instructor: Home·Live·History·Profile·Settings ·
  technician: +Tools instead of History · developer: Home·Live·
  Devices·Audit·Profile·Settings).

## Layout

| Path | What |
| --- | --- |
| `app/src/main/java/org/pilss/mobile/ui/kit` | RN kit components (buttons, surfaces, inputs, segmented, confirm sheet, headers) |
| `app/src/main/java/org/pilss/mobile/ui/liquid` | Liquid glass system (backdrop layers, dock, ambient field) |
| `app/src/main/java/org/pilss/mobile/ui/theme` | TARIS palette/typography/shape tokens |
| `app/src/main/java/org/pilss/mobile/ui/screens` | Entry screens, shell, role homes, live console, tabs |
| `app/src/main/java/org/pilss/mobile/data` | Retrofit API, DTOs, repositories, secure stores |

Version source of truth: `AppVersion.kt` (`PILSS_APP_VERSION`), mirrored
in `app/build.gradle.kts` `versionName` (guarded by
`AppVersionConsistencyTest`).
