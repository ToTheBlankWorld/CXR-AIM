# PILSS Mobile — Stage Roadmap

Each stage ends with a reviewed commit on `Nareen/app` (or its successor
branch) and a stage report. A stage must not begin before the previous one's
exit criteria are met. **Stage 0 is complete** (this documentation set).

---

## STAGE 0 — Architecture & Repository Preparation  *(COMPLETE)*
Audit repository, lock architecture, write `docs/mobile/*`, verify existing
app health (backend tests, import check, frontend typecheck), establish clean
baseline. No behavior changes.
**Exit criteria:** docs committed and pushed; existing test suite state
recorded; no regression. ✔

## STAGE 1 — Android App Foundation
Create `mobile/` Gradle project per ARCHITECTURE.md §15: Kotlin, Compose,
Material 3, navigation skeleton, DI, theming placeholders, CI-able build.
**Exit criteria:** app builds and launches on an emulator with a placeholder
screen; structure matches the documented proposal; no backend changes.

## STAGE 2 — Local Network & Server Configuration
Formalize LAN operation: configurable backend bind/host/port, Windows
Firewall documentation, `start_platform.py` IP detection reuse (or equivalent)
for mobile configuration, document PostgreSQL/SQLite-fallback operational
nuances, define how the app obtains the workstation address before pairing.
**Exit criteria:** backend reachable from a real Android device on LAN;
documented setup runbook; no auth changes yet.

## STAGE 3 — QR Pairing System  *(COMPLETE)*
Pairing models + endpoints (`/mobile/pairing/create|complete`,
`MobilePairingSession`, `MobileDevice`) per API_CONTRACT.md; web "App
Configuration" QR screen; mobile CONNECT/SCAN flow; one-time, expiring,
revocable tokens; atomic consumption; DEVICE_PAIRED/PAIRING_FAILED audit.
**Exit criteria:** a device can pair via QR and is registered server-side;
expired/reused QRs rejected; audit events emitted; raw token never logged. ✔
(Device revocation *use* is implemented server-side; the developer device
management UI belongs to Stage 5.)

## STAGE 4 — Secure Authentication  *(COMPLETE)*
Bearer-token acceptance in `get_current_user` (cookie-first, additive);
mobile login/logout against existing session infrastructure; Keystore-backed
token storage; 401 handling; session restoration; MOBILE_* audit events.
**Exit criteria:** mobile login reuses existing users only; token never in
logs; logout invalidates server-side and keeps pairing; disabled accounts
blocked. ✔

## STAGE 5 — Multi-Device Management  *(COMPLETE)*
Device registry APIs (list/detail/revoke/heartbeat), developer devices
UI with confirmation, session invalidation on revocation, 401-vs-403
distinction, configurable device limit, 25-device scale test,
Android heartbeat + revoked-device flow.
**Exit criteria:** revoked devices lose access on next contact; limits
configurable via `Settings`; audit trail complete. ✔

## STAGE 6 — Mobile API + WebSocket Integration  *(COMPLETE)*
Authenticated REST consumption (sessions/shots/statistics, additive
session GET + optional shot pagination), authenticated WebSocket
(cookie/bearer handshake, close codes 4401/4403/4404/4407), hardened
concurrent broadcast manager with 5s send timeout, uvicorn-level ping
keepalive, device-revocation WS teardown; Android: PilssWebSocketClient
with 1-30s exponential backoff, SessionRepository (REST truth + WS events
+ resync), lifecycle-aware realtime, minimal live-session UI.
**Exit criteria:** 25 simulated clients receive broadcasts; reconnect
resyncs correctly; no unauthenticated WS. ✔

## STAGE 7 — Role-Based Mobile Shell  *(COMPLETE)*
Authenticated shell with role-aware bottom navigation (Home/Live/Profile/
Settings + developer Devices tab), central RoleCapabilities mapping,
profile refresh via /auth/me, real Settings with unpair, developer device
entry point over Stage 5 APIs, protected-route guards (logout/401/403/
DEVICE_REVOKED/unpair). **Exit criteria:** each role lands in its own
shell; server deactivation forces re-login; UI is not relied on for
security. ✔ (Session ownership rules remain deferred — no ownership model
exists in the backend; documented in ARCHITECTURE.md §16.)

## STAGE 8 — Shooter Experience  *(COMPLETE)*
Functional shooter home (active-session discovery + idle state), upgraded
live session (latest shot, shot-position plot from backend coordinates,
authoritative shot count, statistics summary, session-complete summary),
paginated session history + REST-only session detail (additive backend
`GET /api/v1/sessions` history endpoint + tests), manual resync, honest
LIVE/RECONNECTING/OFFLINE/CLOSED states. **Exit criteria:** shooter flow
works end-to-end against a live session. ✔ (No scoring/CV on Android;
target ring overlay deferred — position plot only.)

## STAGE 9 — Instructor / Technician / Admin
Instructor (unit overview, analytics, imports/exports), technician (camera
status, session setup, calibration view, diagnostics incl. MJPEG handling),
developer (users, approvals, audit viewer, device management).
**Exit criteria:** parity with the role-relevant web capabilities that make
sense on mobile.

## STAGE 10 — Premium UI / Animation / UX
Military-command-terminal design system, motion (springs, transitions,
animated stats/charts), haptics, QR scan animation, connection-state polish.
**Exit criteria:** design review passed; animations respect reduced-motion;
no regressions to functionality.

## STAGE 11 — Advanced Target Visualization + Live Camera Monitor  *(COMPLETE)*
Authoritative target geometry (`GET /api/v1/targets/{target_type}` — the
same JSON the web virtual target renders) rendered by TargetVisualizer:
bullseye rings, scoring regions, polygon regions, shot markers (latest
emphasized, valid/invalid). Deterministic aspect-preserving mm→canvas
transform (x right, y down, top-left origin). Read-only MJPEG camera
monitor over the existing `/camera/stream` (MjpegFrameAssembler +
CameraStreamDataSource: bounded latest-frame retention, off-main-thread
decode, lifecycle-aware, bounded retry). Zero backend changes.
**Exit criteria:** target isn't stretched; coordinates not inverted;
camera display-only; bounded memory. ✔
Domain API auth rollout (web + mobile together), TLS-on-LAN evaluation with
cert pinning, rate limiting for pairing/device endpoints, audit review,
resilience hardening (server restart, Wi-Fi loss, SQLite fallback), load
test at 20+ devices.
**Exit criteria:** threat model items closed or explicitly accepted;
load test evidence committed to the stage report.

## STAGE 12 — Production Hardening  *(COMPLETE)*
Duplicate-connection prevention (openSession/foreground never recycle a
healthy socket), camera stream hardening (call cancellation on stop,
server-close retry with reset backoff, LifecycleResumeEffect-scoped
streaming — runs only while the LIVE tab is resumed), bounded retry
verification, large-shot-count tests (1000 realtime + 1000 resync,
idempotent upsert, authoritative reconciliation), pagination hardening.
**Exit criteria:** duplicate connections/storms tested and prevented;
camera lifecycle lifecycle-correct. ✔ (Final release/signing runbook
remains for the release stage.)
End-to-end test pass, release build/signing, install runbook, documentation
sweep, versioning/tagging.
**Exit criteria:** signed release APK + runbook; all stages' exit criteria
re-verified.

---

### Standing rules for every stage
- Backend stays authoritative; mobile never duplicates business logic.
- Runtime stays fully offline (LAN only).
- All limits configurable; never hardcode 20.
- No force pushes, no resets, no discarding user work.
