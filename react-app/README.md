# TARIS Mobile (React Native)

TARIS — **Target Alignment, Registration and Impact Scoring**. This is the React
Native mobile client for the TARIS workstation. It pairs with the workstation over
the local network, authenticates range staff, and provides the live session
console for monitoring shots, scoring and session statistics.

The app is **REST-authoritative**: every state change is confirmed through the
TARIS backend, while the session WebSocket is used for notifications only.

---

## Features

### Workstation pairing and connection
- QR-code pairing with a TARIS workstation.
- Manual connection with a hostname/IP and port (default `8000`).
- Health check against the workstation before connecting
  (`GET /api/v1/mobile/health`).
- Accepts both the current `TARIS` service name and the legacy `PILSS` service
  name reported by older workstation builds.
- Remembers the last manual or paired workstation.
- Handles local-network permission prompts on Android.
- Clear offline/timeout diagnostics with suggested causes.

### Authentication
- Username and password login against the workstation
  (`POST /api/v1/mobile/auth/login`).
- Role-aware UI for shooters, instructors and technicians.
- Optional "Remember me" username storage.
- Session restore on app launch.
- Logout keeps the device paired but clears the auth session.

### Home dashboard
- Workstation status badge.
- Active session card with unit number and target count.
- One-tap **Open Live Session**.
- Diagnostics shortcut for workstation health, camera status and AI verifier.

### Live Session console
The Live Session screen was redesigned as a match-day operator console:

- **Session header** with name, drill and live/closed badge. Range and caliber
  are workstation concerns and are not shown in the shooter UI (any caliber /
  range clause embedded in the session description is stripped).
- **Unit / Profile / Shooter** meta strip.
- Four stat tiles: **Shots**, **Missed**, **Grouping**, **Score**. The shots
  numerator is `statistics.total_shots` from the backend (the number the
  workstation range display shows), not the local row count, so void or
  in-flight rows can never make the mobile count drift.
- **Target & baseline** panel:
  - Target geometry rendered portrait and at its real aspect ratio
    (`width_mm` × `height_mm`), with polygon scoring regions, rings and shots.
  - Shot markers scale with the rendered target, so a tight group at the bull
    stays several distinct markers instead of one blob. The latest shot is
    highlighted; void shots stay red.
  - Round baseline preview framed to the target's portrait aspect when the
    workstation image is available.
  - Explicit fallback text if the baseline is registered but its preview cannot
    be loaded.
- Live sync: while the console is mounted the app re-reads the session, shots,
  statistics and baseline from REST every 5 s (WebSocket frames are
  notification-only and may be missed), so the console matches the workstation
  without a manual resync.
- **Camera configuration** card (no live video feed):
  - Lane camera online/offline state and resolution.
  - Capture mode and calibration state.
  - Last REST sync time.
- **Lane control** action cards:
  - **Before Fire** — capture and calibrate the round baseline
    (`POST /api/v1/camera/before_fire`).
  - **Trigger Fired** — capture a shot and run scoring
    (`POST /api/v1/camera/trigger`).
  - Both actions degrade gracefully with an inline message when the camera is
    offline or the workstation rejects the request.
- **Session Details** with two tabs:
  - **Confirmed** — shot table with zone, score, distance and valid/void state.
  - **Metrics** — statistical metrics (shots, valid/missed, total score, best
    shot, grouping, mean radius, session/camera status), plus an allocated-points
    table with per-shot allocation, scored values and totals.
- **Resync** and **Close View** footer controls.
- Completed sessions stop realtime updates and keep their final REST state.

### Tools
- Workstation server version and protocol.
- Camera ping and status.
- AI verifier configuration state.
- Manual diagnostics refresh.

### Profile and settings
- Authenticated user details from `/auth/me` (never from local storage).
- Workstation address and auth-session status.
- Theme switcher (light/dark) using the existing TARIS palette.
- Unpair workstation and device-identity controls.

---

## Backend integration

The app talks only to the TARIS backend; it never processes camera or CV data
locally.

| Purpose | Endpoint |
| --- | --- |
| Health / service discovery | `GET /api/v1/mobile/health` |
| Login | `POST /api/v1/mobile/auth/login` |
| Current user | `GET /api/v1/auth/me` |
| Active sessions | `GET /api/v1/sessions/active/all` |
| Session detail | `GET /api/v1/sessions/{session_id}` |
| Shots | `GET /api/v1/sessions/{session_id}/shots` |
| Statistics | `GET /api/v1/sessions/{session_id}/statistics` |
| Baseline image metadata | `GET /api/v1/sessions/{session_id}/baseline` |
| Before Fire | `POST /api/v1/camera/before_fire?session_id=...` |
| Trigger shot | `POST /api/v1/camera/trigger?session_id=...` |
| Camera ping | `GET /api/v1/camera/ping` |
| Realtime notifications | `WS /ws/session/{session_id}` |

A typical workstation address is the TARIS laptop's LAN IP on port `8000`, for
example `192.168.1.20:8000`. When using the Android emulator against a backend
running on the host machine, use `10.0.2.2:8000`.

---

## Project structure

```
react-app/
├─ android/                 Native Android shell (package com.taris)
├─ src/
│  ├─ assets/               Branding and target artwork
│  ├─ design-system/        Theme palette, typography, motion, icons
│  ├─ navigation/           Root navigator and auth/startup routing
│  ├─ screens/              Connect, Login, Welcome, tabs, shell
│  │  ├─ components/        Target visualizer and shared screen widgets
│  │  └─ tabs/              Home, Live Session, Tools, Profile, Settings
│  ├─ services/             REST/WS clients, repositories, stores, pairing
│  ├─ state/                App and session providers
│  └─ ui/                   Shared UI kit, tokens and NativeWind helpers
├─ App.tsx                  Root component re-export
├─ index.js                 App registration
└─ README.md
```

State flow: `AppProvider` holds auth/workstation state, `SessionProvider` owns the
opened session, and `sessionRepository` keeps REST responses and socket events in
sync. Screen components never call the network directly except through services.

---

## Requirements

- Node.js 20+ (tested with Node 26)
- JDK 17
- Android SDK with build tools and platform tools
- Android emulator or device (Android 8+)
- React Native `0.88.1`, Hermes, new architecture
- A reachable TARIS backend on port `8000`

Native dependencies include React Navigation, NativeWind, Reanimated,
react-native-svg, Keychain, camera-kit, Async Storage and vector icons.

---

## Build and run

### 1. Install dependencies

```sh
cd react-app
npm install
```

### 2. Start Metro

```sh
npm start
```

### 3. Prepare the device

For a USB-connected device or emulator using Metro over `adb`:

```sh
adb reverse tcp:8081 tcp:8081
```

### 4. Build the debug APK

Windows, using a local JDK 17:

```powershell
$env:JAVA_HOME="E:\TARIS\react-app\.gradle-home\jdks\eclipse_adoptium-17-amd64-windows.2"
$env:GRADLE_USER_HOME="E:\TARIS\react-app\.gradle-home"
cd android
.\gradlew.bat assembleDebug -PreactNativeArchitectures=x86_64 --console=plain
```

Or simply:

```sh
npm run android
```

### 5. Install and launch

```sh
adb install -r android/app/build/outputs/apk/debug/app-debug.apk
adb shell am start -n com.taris/.MainActivity
```

On the Connect screen choose **OR — ENTER SERVER MANUALLY**, enter the workstation
address, test the connection, connect, and continue to login.

Useful emulator permissions:

```sh
adb shell pm grant com.taris android.permission.ACCESS_LOCAL_NETWORK
adb shell pm grant com.taris android.permission.CAMERA
adb shell pm grant com.taris android.permission.POST_NOTIFICATIONS
```

---

## Verification performed

The build was verified on an x86_64 Android API 37 emulator against a live TARIS
backend:

- `npx tsc --noEmit` — clean
- ESLint on changed files — 0 errors
- Gradle `assembleDebug` — `BUILD SUCCESSFUL`
- Manual connection to `10.0.2.2:8000` — health `ONLINE`, service `TARIS`
- Login as a technician — success
- Active session opened — session header, meta, stat tiles and target render
- Shots table — zones, scores, distances and valid/void states render
- Metrics tab — statistics, allocated points and totals render
- Resync — updates REST timestamp without losing state
- Before Fire / Trigger Fired with camera offline — inline error, no crash
- No ReactNativeJS runtime errors in logcat

---

## Recent changes (mobile-app)

### Live Session redesign
- Replaced the old live-camera layout with the operator dashboard described
  above.
- Removed the live MJPEG feed from the mobile screen; the camera is represented
  by a configuration/status card only.
- Added the four stat tiles, target/baseline preview, camera configuration,
  action cards, and the Confirmed/Metrics session-details tabs.

### Backend compatibility
- Health checks now accept both `TARIS` and the legacy `PILSS` service name:
  - `src/services/api.ts`
  - `src/screens/ConnectScreen.tsx`
  - `src/services/reachability.ts`
- The Login screen previously reported `OFFLINE` because its reachability probe
  still required `PILSS`; it now reports `ONLINE` correctly.

### API and data model
- Added `captureBeforeFire`, `triggerShot` and `getSessionBaseline` wrappers.
- Extended `SessionDto` with `bullet_caliber`, `session_range`, `drill_type`,
  `bullets_per_drill`, and corrected `unit_number` to `string | number | null`.
- Added `SessionImageDto`.
- Session full-resync now loads the baseline image path in parallel.
- Normalized target polygon points, which the workstation may serialize as
  `"x y"` strings rather than `[x, y]` pairs.

### UI robustness
- Shot-table state badges no longer wrap (`VALID` previously rendered as
  `VALI / D`).
- Target preview is capped in height so it fits a dashboard card.
- Baseline preview is framed to the target's portrait aspect, shows the whole
  image (`contain`) and falls back to an explicit message when the workstation
  file is missing or fails to load.
- Session metric labels distinguish locally recorded shots from the workstation
  statistics total.

### Shot count sync and target fixes (1.0.3)
- **Shot count sync** — the Shots tile reads `statistics.total_shots` (the
  workstation's valid-shot total) instead of the local shot-row count, and the
  console re-syncs from REST every 5 s while open. Live updates now match the
  workstation; adding or voiding a shot server-side is reflected within one
  polling interval.
- **Target & baseline rendering** — shot, ring and halo markers are sized from
  the rendered target instead of fixed pixels, so a tight group at the bull no
  longer collapses into a single blob; void shots keep their red ring. The
  target is drawn portrait at its real aspect ratio, and the fallback
  `ShotPlot` (used when geometry is unavailable) now treats calibrated
  coordinates as top-left-origin millimetres instead of centre-origin.
- **Range and caliber removed** — the Range/Caliber fact row is gone, the
  action section is titled **Lane control**, and caliber/range clauses are
  stripped from the session subtitle. The backend DTO fields are unchanged.

### Test data
During emulator validation, four demo shots were inserted into
`session_points` for the active test session so the tables, grouping and scoring
metrics could be exercised. This is test data only; no backend code was changed.

---

## Known limitations

- The mobile client intentionally has **no live camera preview**. Camera and CV
  processing stay on the workstation.
- `Before Fire` and `Trigger Fired` require a running lane camera on the
  workstation. When it is offline the app shows an inline error instead of
  attempting the capture.
- Baseline thumbnails depend on the image file still existing in the
  workstation's uploads directory. Missing files are reported in the UI.
- The debug APK loads JavaScript from Metro. For standalone builds, create a
  release bundle or use a release build.

---

## Troubleshooting

- **Workstation unreachable** — confirm the laptop is on the same network, the
  backend is listening on `0.0.0.0:8000`, and Windows Firewall allows port 8000
  on the private profile.
- **Emulator cannot reach the host** — use `10.0.2.2` instead of `127.0.0.1`.
- **Metro connection refused** — run `adb reverse tcp:8081 tcp:8081` and restart
  the app.
- **Stale JS after edits** — open the React Native Dev Menu and choose
  **Reload**.
- **Login returns OFFLINE** — check that the workstation `/api/v1/mobile/health`
  endpoint responds; the app accepts both `TARIS` and `PILSS` service names.

---

## Learn more

- [React Native documentation](https://reactnative.dev/docs/getting-started)
- [React Navigation](https://reactnavigation.org/docs/getting-started)
- [NativeWind](https://www.nativewind.dev/)
- [react-native-svg](https://github.com/software-mansion/react-native-svg)
