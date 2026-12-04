# PILSS Android — Stages 1–11 (…→ Target Visualization + Camera Monitor)

Status: **Stages 1–11 complete** (UI foundation, LAN connectivity, QR
pairing, secure authentication, multi-device management + revocation
handling, authenticated realtime, role-based shell, shooter experience,
instructor/technician/developer experiences, premium UI transformation,
authoritative target visualization + read-only camera monitor).
Location: `Mobile-App` (note: this supersedes the `mobile/`
path sketched in ARCHITECTURE.md §15; `Mobile-App` is the authoritative
location and there is exactly one Android project).

Stage 1 did NOT implement (LAN connectivity since delivered by Stage 2):

- ~~LAN connection / network configuration~~ — **implemented in Stage 2** (see below)
- QR scanning or pairing (Stage 3)
- Authentication / credential handling (Stage 4)
- Device management (Stage 5)
- REST integration beyond the health probe, or WebSocket integration (Stage 6)
- Any real backend data beyond the health check (dashboard values remain
  clearly-marked previews)

Stage 2 added real LAN communication: manual workstation address entry +
`GET /api/v1/mobile/health` reachability testing with a deterministic
connection state machine (details in the "Stage 2 networking layer"
section below and in `docs/mobile/LAN_SETUP.md`). QR pairing,
authentication, tokens, WebSocket, and session data still do not exist.

Consistent with the offline-first requirement, the APK declares **no
INTERNET permission** — network access will be added when Stage 2/6 need it.

## Technology stack (verified on this machine)

| Component | Version | Notes |
|---|---|---|
| JDK | 26.0.1 | Gradle 9.8 supports running on JDK 26 |
| Gradle | 9.8.0 (wrapper committed) | AGP 9.4 requires ≥ 9.6.0 |
| Android Gradle Plugin | 9.4.1 | **built-in Kotlin** (no separate kotlin-android plugin) |
| Kotlin (built-in, via AGP) | 2.2.10 | AGP 9.4.1 embeds KGP 2.2.10 |
| Compose compiler plugin | 2.2.10 (`org.jetbrains.kotlin.plugin.compose`) | version must match AGP's embedded Kotlin |
| kotlinx-serialization plugin | 2.2.10 (applied as of Stage 2) | same alignment rule |
| Android SDK | Standard Android SDK, compileSdk/targetSdk **37**, build-tools 36.1/37, minSdk **26** | platform 37 auto-installed by AGP during the first build |
| Jetpack Compose BOM | 2026.09.00 (Material 3) | |
| AndroidX | core-ktx 1.19.1, activity-compose 1.13.0, lifecycle 2.11.0, navigation-compose 2.10.2 | navigation requires compileSdk ≥ 37 |
| Network stack (Stage 2) | OkHttp 5.5.0, Retrofit 3.0.0, converter-kotlinx-serialization 3.0.0, kotlinx-serialization-json 1.11.0, coroutines-test 1.10.2 (test) | explicit 5s connect/read + 8s call timeouts |

Version-alignment rule: when AGP is upgraded, re-check its embedded Kotlin
(`gradle-<agp>.pom` → `org.jetbrains.kotlin:kotlin-gradle-plugin`) and bump
the compose plugin version with it.

## Application identity

- Application ID / package: **`org.pilss.mobile`**
- App label: **PILSS** · subtitle **GREYHOUNDS AIM TRAINING**
- Launcher icon: placeholder reticle vector (`res/drawable/ic_launcher_foreground.xml`)
  — **no official PILSS logo asset exists in the repository**; swap the
  drawable when one is added. Splash/Welcome use typographic identity only.

## Project structure

```
Mobile-App/
  settings.gradle.kts  build.gradle.kts  gradle.properties
  gradle/libs.versions.toml        # version catalog
  gradle/wrapper/ gradlew gradlew.bat
  app/
    build.gradle.kts  proguard-rules.pro
    src/main/AndroidManifest.xml   # no INTERNET permission in Stage 1
    src/main/res/                  # themes.xml (pre-Compose window), strings,
                                   # adaptive launcher icon (reticle placeholder)
    src/main/java/org/pilss/mobile/
      MainActivity.kt
      core/
        common/PilssResult.kt      # Success/Failure/Loading + error kinds
        model/Models.kt            # UserRole (mirrors backend roles), ConnectionState
        util/                      # (empty — helpers land with features)
      data/ api/ dto/ local/ repository/   # placeholders, documented per package
      domain/ auth/ pairing/ dashboard/ shooter/ instructor/ technician/ developer/
      navigation/PilssDestinations.kt  PilssNavHost.kt
      ui/
        theme/ Color.kt Type.kt Shape.kt Spacing.kt Theme.kt
        animation/PilssMotion.kt
        components/ PilssButtons.kt PilssCard.kt PilssStatus.kt
                    PilssBars.kt PilssStates.kt
        screens/ SplashScreen.kt WelcomeScreen.kt ConnectScreen.kt
                LoginScreen.kt DashboardScreen.kt DashboardViewModel.kt
                SettingsScreen.kt
    src/test/java/org/pilss/mobile/  # UserRoleTest, PilssDestinationsTest, PilssResultTest
```

## Architecture

Layering rule (enforced by package boundaries and code review):

```
UI (Compose screens)  →  ViewModel (StateFlow)  →  Domain (Stage 4+)
                      →  Repository (Stage 4+)  →  Data sources (Stage 4+)
```

- Screens hold **no business logic** and make **no network calls**; the
  Stage 1 ViewModels (e.g. `DashboardViewModel`) expose immutable UI state
  via `StateFlow`, and all state values are hard-coded PREVIEW values
  marked as such.
- `core/model/UserRole` mirrors the backend's roles
  (`shooter|instructor|technician|developer`) exactly and is the single
  vocabulary for role handling (server remains authoritative).
- The layer placeholder packages (`data/*`, `domain/*`) contain KDoc-only
  files describing what lands there and in which stage.

## Navigation

Centralized routes in `navigation/PilssDestinations` (raw strings never
scattered). Stage 1 demo flow:
`Splash → Welcome → Connect → Login → Dashboard`, with Settings reachable
from Welcome and Dashboard. Transitions use the centralized `PilssMotion`
navigation tokens. The real device lifecycle state machine
(DEVICE_LIFECYCLE.md) replaces this in Stages 3/4/6.

## Design system

- `PilssTheme` (Material 3 dark "command terminal" as primary brand
  experience; coherent light scheme defined for future use).
- `PilssColors`, `PilssTypography` + `PilssTextStyles` (monospace metrics),
  `PilssShapes`, `PilssSpacing`, `PilssMotion` (Fast/Normal/Slow,
  easings, springs, nav transitions).
- Reusable components: `PilssPrimaryButton(Wide)`, `PilssSecondaryButton`,
  `PilssCard`, `PilssMetricCard`, `PilssStatusIndicator`, `PilssStatusRow`,
  `PilssConnectionBadge`, `PilssTopBar`, `PilssSectionHeader`,
  `PilssLoadingIndicator`, `PilssEmptyState`, `PilssErrorState`.
- Screens adapt up to a 600dp content column (phones and tablets);
  a11y: 48dp touch targets, content descriptions, status shown as
  color + text, sp typography respecting system font scale.

## Build & test

From `Mobile-App/` (JDK 26 works; any JDK ≥ 17 supported by Gradle):

```
./gradlew :app:assembleDebug      # debug APK → app/build/outputs/apk/debug/
./gradlew :app:testDebugUnitTest  # JVM unit tests
./gradlew :app:lintDebug          # Android lint (report: build/reports/lint*)
```

Stage 1 results: assembleDebug ✅ · 9/9 unit tests ✅ · lint ✅ (only
advisory "newer version available" notes; the compose-plugin pin is
intentional). APK verified via `aapt2 dump badging`
(`org.pilss.mobile`, v0.1.0-stage1, minSdk 26, targetSdk 37, no INTERNET
permission). Launching on an emulator was not possible in the build
environment (no system images installed / no attached device) — first
launch verification is a Stage 2 prerequisite on a real device.

`local.properties` (SDK path) is generated locally and git-ignored.

## Stage 6 realtime layer

- **REST (truth):** Retrofit additions for active sessions, single session,
  shots (optional limit/offset paging), statistics — tolerant DTO parsing.
- **WS (events):** `PilssWebSocketClient` (derived from the shared OkHttp
  client + protocol-level ping) — bearer header handshake (token never in
  the URL), `RealtimeState` StateFlow, close-code classification
  (4401 AUTH_FAILED / 4403 FORBIDDEN / 4404+1000 CLOSED / 4407
  DEVICE_REVOKED), exponential backoff 1→30s capped with jitter, reset on
  stable open.
- **SessionRepository:** REST authoritative load + resync; WS events applied
  idempotently (shot upsert by id); SESSION_CLOSED stops reconnects;
  unknown/malformed events ignored safely.
- **Lifecycle:** foreground → reconnect + resync; background → realtime
  suspended (no service, no background traffic).
- **UI (proof only):** LIVE_SESSION screen with real sessions, connection
  badge, shot/statistics view; role UI is Stage 7+.

## Stage 10 premium design system

- **Palette** (`ui/theme/Color.kt`) — layered midnight navy (#050B14 →
  #142238), slate borders, electric blue #2F8CFF/#3DA5FF, signal
  green/amber/red; semantic status colors in `PilssStatusColors` (status is
  always color + text label).
- **Tokens** (`ui/theme/Dimens.kt`) — borders, corner radii, elevations,
  control heights, accent line, content max width. `PilssMotion` tiers:
  MICRO 140ms / NORMAL 280ms / SLOW 420ms (fast, intentional; nothing
  depends on animation completion).
- **Components** — `PilssCommandHeader`, `RealtimeStatusBadge` (pure
  `presentRealtimeState` mapping — never LIVE when disconnected),
  `AnimatedCounter` (animates only on change), `PilssSkeletonRows`
  (opacity-pulse skeleton, stops on load), premium `PilssCard` (accent
  line + hairline border), `PilssHaptics` (CONFIRM/CLOCK_TICK/REJECT on
  meaningful moments only).
- **Screens polished** — splash identity ("TARGET ALIGNMENT, REGISTRATION
  & IMPACT SCORING" + INITIALIZING SYSTEM), bottom-nav selected indicator,
  live-session hierarchy (status badge + animated SHOTS counter + latest
  shot + TARGET POSITION plot + statistics), history skeleton rows,
  session-complete summary with haptic confirmation.
- **Truthful visualization** — shot plot renders backend
  x/y_calibrated millimeters only (x right, y down, matching web canvas
  mapping). Ring/zone overlay deferred: authoritative geometry requires
  the per-session projected-zones API + baseline image (future work).
- **Camera preview deferred** — an MJPEG endpoint exists
  (`/camera/stream`) but client-side multipart decoding adds complexity
  without Stage 10 value; documented as future capability.
- Accessibility: statuses always color + label + contentDescription;
  reduced-motion considerations keep functional transitions short.

## Stage 12 production hardening

- **WS duplicate prevention** — `openSession` for an already-open session
  only resyncs; `onAppForeground` recycles the socket ONLY from a down
  state (CONNECTED/CONNECTING sockets are never torn down on repeated
  foreground events). At most one WS per session subscription (tested).
- **Camera hardening** — the in-flight stream call is cancelled on stop;
  a server-side stream close while started is RETRIED (bounded 5 attempts,
  backoff reset after successful streaming); streaming is scoped by
  `LifecycleResumeEffect` — runs ONLY while the LIVE tab is resumed
  (leaving the tab or backgrounding stops it; returning restarts).
  Camera failure is independent of session/auth state (tested).
- **Large shot counts** — 1000 realtime events → exactly 1000 ordered
  shots; duplicates never double-count; 1000-shot REST resync is
  authoritative over accumulated local events (tested).
- **Retry discipline** — WS reconnect 1→30s backoff; camera retry 1→16s
  bounded with reset; heartbeat failure never logs out; no retry storms
  (tested).

## Stage 11 target visualization + camera monitor

- **Target geometry** — `GET /api/v1/targets/{target_type}` (the exact
  JSON the web virtual target renders): width/height in mm, bullseyes
  with rings, scoring regions, polygon regions (target-space mm,
  top-left origin). Zero backend changes.
- **Coordinate transform** — `TargetTransform.forCanvas`: aspect-preserving
  fit with letterbox, identical scale on both axes, x → right / y → down,
  deterministic. Documented + unit-tested.
- **TargetVisualizer** — renders authoritative bullseye rings (largest →
  smallest), scoring regions, polygon regions, shot markers (latest
  emphasized w/ glow ring; valid filled / invalid hollow). Pure Canvas
  rendering of backend values; no scoring or zone inference on Android.
  Falls back to the Stage 8 position plot when geometry is not provided.
- **Camera monitor** — `MjpegFrameAssembler` (pure SOI/EOI byte-stream
  parser; handles split/multi/malformed frames, bounded buffer) +
  `CameraStreamDataSource` over the existing unauthenticated
  `GET /api/v1/camera/stream`: states STOPPED/CONNECTING/NO_FRAME/
  STREAMING/OFFLINE/ERROR, bounded 5-attempt retry, off-main-thread JPEG
  decode, LATEST-frame-only retention (no frame history), lifecycle-aware
  (stops on background/close). CameraMonitorCard integrates into the LIVE
  tab with fit-aspect display and honest state labels.
- **Camera is DISPLAY ONLY** — frames are never analyzed, stored, or
  proxied; no CV/scoring on Android; the workstation owns all processing.

## Stage 9 instructor/technician/developer experiences

- **Instructor** — role home reuses the shared session overview (active
  session status, monitoring entry, history entry). Sessions/statistics/
  live monitoring flow through the SAME SessionRepository + WebSocket as
  the shooter — no duplicate repositories, no second realtime client.
  The workstation has no session-ownership model, so session data is
  shared across authenticated roles (documented; nothing fabricated).
- **Technician** — TOOLS tab: workstation identity (`/mobile/health`),
  real camera status (`/camera/ping`: online/width/height), AI-verifier
  configuration state, every value honestly UNAVAILABLE when the backend
  does not respond. Monitoring only — no CV/camera processing on Android.
- **Developer** — role home with device-registry summary; DEVICES tab
  (Stage 5 APIs); AUDIT tab over the developer-only `/admin/audit-logs`.
- **Navigation** — shell tab sets are derived per role from
  RoleCapabilities (shooter/instructor 5 tabs, technician 5, developer 6);
  route guards remain UX-only, backend stays authoritative.
- **Privilege escalation** — cross-role server-side tests lock the matrix
  (audit log: developer-only; device registry: developer-only; shared
  session reads: all roles).

## Stage 8 shooter experience

- **Shooter home** — active-session discovery via REST; primary LIVE
  SESSION CTA; honest NO ACTIVE SESSION idle state; history entry.
- **Live session** — latest-shot card (authoritative score/zone/distance,
  "—" when the backend supplies none), SHOTS count from REST state,
  shot-position plot (backend x/y_calibrated millimeters, web canvas
  orientation; rendering only — no rings, no scoring), LazyColumn shot
  list with stable keys, statistics summary, SESSION COMPLETE summary with
  final state retained.
- **History tab** — paginated session history (new endpoint
  `GET /api/v1/sessions?limit≤200&offset`, newest first) + REST-only
  session detail (shots bounded at 500/page; completed sessions never
  open a WebSocket).
- All data flows through SessionRepository (REST truth + WS events +
  resync); Android computes nothing authoritative.

## Stage 7 role-based shell

- **`core/authorization/RoleCapabilities`** — central capability map
  (VIEW_LIVE_SESSION/PROFILE/SETTINGS for all; VIEW_DEVICES developer-only;
  VIEW_TECHNICIAN_TOOLS technician-only; unknown roles → restricted base).
  Navigation/UX only — the backend remains the security boundary.
- **AuthenticatedShell** — bottom navigation (tab set derived from the
  role) hosting Home/Live/Profile/Settings(+Devices); guards route
  LOGGED_OUT/SESSION_EXPIRED → Login, DEVICE_REVOKED → revoked screen,
  unpair → Welcome.
- **Role homes** — minimal per-role identity/status/entry points
  (feature depth = Stages 8/9).
- **Profile** — authoritative /auth/me data; REFRESH re-validates the role
  server-side; LOGOUT keeps pairing.
- **Devices tab (developer)** — consumes the Stage 5 registry APIs
  (list/status/revoke with confirmation).
- **Settings** — real workstation/pairing state, app version, unpair with
  confirmation.

## Stage 6 realtime layer

Added in Stage 5 (server semantics: DEVICE_MANAGEMENT.md):

- **HeartbeatManager** (`domain/auth`) — lifecycle-aware heartbeat while
  AUTHENTICATED: one on authenticated startup, one per foreground return,
  conservative ≤5-min tick while in use, stopped when backgrounded. NO
  background service, no extra permissions. The device is identified
  server-side from the bearer session (spoof-proof).
- **Revocation handling** — a 403 "Device revoked" (from heartbeat,
  restore, or any authenticated call) is classified as its own
  `PilssErrorKind.DEVICE_REVOKED`, never swallowed: token cleared,
  pairing kept, `AuthState.DEVICE_REVOKED` → RevokedScreen
  (DEVICE ACCESS REVOKED). [RETURN TO CONNECT] explicitly unpairs AND
  regenerates the installation identity (a revoked device_id can never
  pair again) → fresh QR pairing. 401 remains a plain session expiry →
  Login with pairing intact. No automatic retries, no silent re-pairing.
- **Startup after revocation**: splash restoration routes to the revoked
  screen via `RestoreResult.DEVICE_REVOKED`.

## Stage 4 authentication layer

Added in Stage 4 (full flow: [AUTHENTICATION.md](AUTHENTICATION.md)):

- **SecureSessionStore** (`data/local/SecureSessionStore.kt`) — AndroidX
  Security Crypto (AES256-GCM key in Android Keystore). The ONLY disk home
  for the bearer token; **no plaintext fallback** (init failure fails
  safely). Passwords are never stored anywhere.
- **AuthInterceptor** (`core/network`) — centralized bearer injection on
  the app's single OkHttp client; never logs headers.
- **AuthRepository / AuthManager** — login, `/auth/me` restoration, logout.
  `AuthState` (LOGGED_OUT / AUTHENTICATING / AUTHENTICATED / SESSION_EXPIRED
  / AUTH_ERROR) is strictly separate from pairing state. 401 → clear token,
  keep pairing → Login; network failure → keep token, offline state.
- **Login screen** — real authentication with fixed, user-safe error
  messages; loading state; masked password (SHOW/HIDE); password cleared
  from state after each attempt.
- **Splash restoration** — StartupViewModel routes: unpaired → Welcome;
  paired+offline → Connect (retry); no/expired session → Login;
  authenticated → Dashboard.
- **Dashboard placeholder** — AUTHENTICATED + user + authoritative role +
  device + SIGN OUT (logout keeps pairing; no role dashboards yet).

## Stage 3 QR pairing layer

Added in Stage 3 (pairing contract + web page: see API_CONTRACT.md and
docs/mobile/LAN_SETUP.md):

- **Permission:** `android.permission.CAMERA` with
  `<uses-feature android:name="android.hardware.camera" required="false">`;
  requested ONLY when entering the scanner screen — never at startup.
- **Scanner:** `ui/screens/ScanQrScreen.kt` + `ui/scanner/QrAnalyzer.kt` —
  CameraX (1.6.2) preview/analysis with **bundled offline ML Kit**
  (barcode-scanning 17.3.0, QR-only). Subtle scan-line animation; the
  analyzer delivers at most one QR and stops.
- **QR validation** (`domain/pairing/PairingQr.kt`): schema → type
  (`PILSS_PAIRING`) → protocol version → host/port → expiration, with a
  sealed `PairingQrValidation` result and an injectable clock for tests.
  UI maps failures to fixed messages (INVALID PAIRING DATA / INVALID PILSS
  QR / UNSUPPORTED PAIRING VERSION / PAIRING QR EXPIRED) — never raw
  parser exceptions.
- **Pairing flow** (`domain/pairing/PairingManager.kt`): parse → validate →
  `POST /api/v1/mobile/pairing/complete` (via `RetrofitPairingRepository`)
  → persist `PairedWorkstation` (host, port, deviceId, protocol) on
  success. The one-time pairing token lives only inside the request and is
  never stored or logged.
- **Device identity** (`DeviceIdentityStore`): random installation UUID,
  persisted, no hardware identifiers.
- **Persistence** (`data/local`): `PairingStore` keeps ONLY host, port,
  device id, timestamps, protocol — never the pairing token. Reopening the
  app resumes the PAIRED state and verifies reachability via the Stage 2
  health check ("PILSS WORKSTATION OFFLINE" + RETRY without erasing
  pairing).
- **Connect screen rework**: paired card (workstation/device/protocol +
  connection status + RETRY) with explicit local UNPAIR; unpaired state
  shows SCAN QR CODE primary, manual Stage 2 host/port flow retained as a
  development fallback.

## Stage 2 networking layer

Added in Stage 2 (`docs/mobile/LAN_SETUP.md` has the operator runbook):

- **Permission:** `android.permission.INTERNET` (sockets only — the app
  still talks exclusively to the user-configured local workstation).
- **`core/network/`** — `WorkstationAddress` (validated host/port value
  type, scheme-stripping sanitizer, `http://host:port/` base URL; no
  subnet assumptions) and `PilssNetwork` (OkHttp with explicit 5 s
  connect/read and 8 s call timeouts; `retryOnConnectionFailure=false`).
- **`data/`** — `PilssApi` (Retrofit, `GET api/v1/mobile/health`),
  `ServerHealthResponse` DTO (@Serializable), `WorkstationConfigStore`
  (SharedPreferences, non-secret host/port only — Stage 4 swaps the
  implementation for Keystore-backed storage), `ConnectionRepository`
  (transport failures → `PilssErrorKind`: NETWORK_UNREACHABLE,
  CONNECTION_TIMEOUT, INVALID_SERVER, MALFORMED_RESPONSE, HTTP_ERROR;
  service-identity check rejects non-PILSS responders).
- **`domain/pairing/ConnectionManager`** — instance-safe (no global
  state) `StateFlow<ConnectionState>` holder: DISCONNECTED → CHECKING →
  CONNECTED | TIMEOUT | UNREACHABLE | INVALID_SERVER | SERVER_ERROR.
  One-shot, user-triggered checks with cancellation; **no polling, no
  retry loops** (lifecycle-aware reconnect is Stage 6).
- **`PilssApplication` + `PilssContainer`** — minimal manual DI.
- **Connect screen** — manual Server address / Port fields, TEST
  CONNECTION button, state-driven status card (`PILSS WORKSTATION FOUND`
  + server/status/protocol on success; deterministic failure headline +
  likely causes incl. the scoped firewall rule on failure), Stage-1 QR
  placeholder retained. Last host/port remembered locally.

## Stage 1 limitations / notes

- Login/Connect are visual shells: nothing is sent, stored, or tokenized.
- The dashboard renders preview values with loud "PREVIEW" markers; it does
  not represent backend state.
- The web `CameraFeed`-style MJPEG problem is untouched (Stage 6).
- `android.builtInKotlin` is used as AGP ships it; if a future stage adds
  compiler plugins (serialization in Stage 4), their versions must match
  the embedded Kotlin 2.2.10.
