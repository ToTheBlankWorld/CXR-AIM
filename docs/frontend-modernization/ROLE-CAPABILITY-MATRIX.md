# TARIS — Role Capability Matrix (Stage 4, discovery-only)

Date: 2026-10-17 · Branch `main` · HEAD `ade6f1ba98b4` · **Read-only audit — no code changed**

One page per question: *what each role sees* (frontend visibility), *what the UI actually calls* (frontend wiring),
and *what the server actually enforces* (backend authorization). The three layers are kept separate because they
disagree in several places — most importantly, camera, session and analytics endpoints have **no server-side
authorization at all** while some UI surfaces do hide actions. Everything below is cited to source.

---

## 1. Roles that exist

| Role | Where defined | Notes |
|---|---|---|
| `shooter` | `backend/app/core/roles.py` (`UserRole`) | Public signup allowed (`PUBLIC_SIGNUP_ROLES`) |
| `instructor` | same | Public signup allowed |
| `technician` | same | Public signup allowed |
| `developer` | same | **Not** publicly requestable; this is the "administrator" role (see `PRODUCT-REQUIREMENTS.md` C1). All `/admin/*` APIs require it (`backend/app/routers/admin.py:23`). |
| Unauthenticated web visitor | not a role | Can pick a workspace view (technician/instructor/shooter) in the operations menu ("kiosk" behavior) and reach `/login`, `/signup` (`operations-menu.tsx` doc comment; `page.tsx:50-59` restores a saved view role) |
| Paired mobile device user | any of the four roles | Android app; role decides shell tabs |

There is no literal `admin` role, no `operator` role, and no role above `developer`.

---

## 2. Web frontend — visibility (what renders per role)

| Surface | Unauthenticated | shooter | instructor | technician | developer |
|---|---|---|---|---|---|
| View switcher (choose shooter/instructor/technician view) | Yes (operations menu) | — | — | — | Yes (`app-shell-header.tsx` comment: developer view switcher) |
| Dashboard chosen by view role | view role's dashboard | ShooterDashboard | InstructorDashboard | TechnicianDashboard | **AdminPanel** (`page.tsx:1864-1866`) |
| Operations menu: New session | menu item only when signed-out view allows | — | ✓ | ✓ | — (menu hidden for developer) |
| Operations menu: AI verifier toggle, Create target, Manage targets, Import unit CSV | — | — | — | ✓ (`operations-menu.tsx`) | — |
| Operations menu: Close session (active) | — | — | ✓ | ✓ | — |
| Instructor workspace nav (Session / Review Queue tabs) | — | — | ✓ (`InstructorWorkspaceNav.tsx`, `page.tsx:1855-1858`) | — | — |
| Session context bar (active session + shooter selector) | active session only | ✓ + shooter selector | ✓ + shooter selector | active session | active session |
| Camera controls (source, resolution, connect, calibrate, fire) | — | ✓ (props wired; `ShooterDashboard.tsx` receives camera handlers) | ✓ (`InstructorDashboard.tsx:369-408`) | ✓ (`TechnicianDashboard.tsx:161-229`) | — |
| Review queue actions (Approve / Exclude / View) | — | — | ✓ (`InstructorDashboard.tsx` review tab; handlers `page.tsx:684-735`) | — | — |

**Enforcement note (important).** Visibility above is *presentation only*. A hard "role-lock" effect forces
non-developer accounts to their own role view (`page.tsx:72-76`), and the AdminPanel mount is gated on
`userRole === "developer"` (`page.tsx:1864-1866`) — but none of this is a security boundary; the server is.

---

## 3. Web frontend — wiring (what the UI actually calls)

| Action | Caller (evidence) | Endpoint called | Auth sent? |
|---|---|---|---|
| List/load dashboard data | `page.tsx` mount effects | `GET /api/v1/sessions/active/all`, `/units`, `/targets`, `/camera/mappings`, `/shots/{id}` etc. | Mixed: `fetchMe` uses cookies; data fetches are plain `fetch` |
| New session (wizard step 1) | `NewSessionWizard.tsx` | `POST /api/sessions` (alias of `/api/v1/sessions/setup`) | No credentials attached |
| Save lane assignments (wizard step 3) | `NewSessionWizard.tsx:298` | `POST /api/sessions/{id}/lane-assignments` | No |
| Start session (wizard step 3) | `NewSessionWizard.tsx:313` | `POST /api/sessions/{id}/start` | No |
| Close session | `page.tsx:932` | `POST /api/v1/sessions/{id}/close` | No |
| Live reassignment ("Swap Team"/next shooter) | `page.tsx:157-162` laneStates | **nothing — localStorage only** | — |
| Detect shot / fire | `page.tsx` handlers | `POST /api/v1/shots/detect` (file upload), `POST /api/v1/camera/fire` | No |
| Review queue fetch | `page.tsx:672-682` | `GET /api/v1/shots/review` | No |
| Review approve / exclude | `page.tsx:684-720` | `PATCH /api/v1/shots/{id}` with `boundary_status` (ignored server-side) | No |
| Shooter profile (own-home) | `ShooterProfileView.tsx:139-151` | `GET /api/v1/shooters/{id}/profile`, falls back to hardcoded demo data on failure | `credentials: "include"` |
| Unit analytics | `UnitAnalyticsView.tsx:81,102-104` | `GET /api/v1/units`, `/units/personnel?unit_number=` | No |
| Camera connect | `page.tsx:1607-1634` | `POST /api/v1/camera/start?source=&width=&height=` | No |
| Camera live view | `TechnicianDashboard.tsx:228-229` etc. | `<img src={BACKEND_URL}/api/v1/camera/stream>` (MJPEG) | No |
| AI-verifier toggle | operations menu | `GET/POST /api/v1/config/ai-verifier` | No |
| Pairing QR | `/app-config` page | `POST /api/v1/mobile/pairing/create` (session-cookie authenticated) | Cookie |
| Login/logout/session | `lib/auth.ts`, `login/page.tsx` | `POST /api/v1/auth/login`, `/logout`, `GET /api/v1/auth/me` | Cookie |
| Admin panel actions | AdminPanel | `/api/v1/admin/*` | Cookie/bearer |

---

## 4. Backend — authorization reality (server-side truth)

| Endpoint group | Auth required? | Role check? | Evidence |
|---|---|---|---|
| `/admin/*` (users, account requests, audit, password changes) | Yes (`require_developer`) | developer only | `admin.py:23` |
| `/auth/signup`, `/auth/login`, `/auth/logout` | No (by design); `/auth/me` requires session | Signup limited to `PUBLIC_SIGNUP_ROLES` (no developer) | `auth.py:25,75,131,155` |
| `/mobile/pairing/create` | Yes (web session) | any role | `mobile.py:153` |
| `/mobile/pairing/complete` | No (pairing token is the bootstrap; one-time, hashed) | n/a | `mobile.py:204` |
| `/mobile/auth/login`, `/mobile/auth/logout` | Credentials/device-session | **no role restriction — developer can log in from mobile** | `mobile.py:351,440` |
| `/mobile/devices*` (list/detail/revoke) | Yes | developer only | `mobile.py:504,536,563` |
| `/mobile/devices/heartbeat` | Session (device derived server-side) | any paired role | `mobile.py:614` |
| Sessions: create (both variants), lane-assignments GET/POST, start, close | **No** | **None** | `main.py:442,2277,2441,2471,2517,2545` |
| Shots: list/detect/review/PATCH/DELETE/clear | **No** | **None** | `main.py:1131,1240,1270,1337` |
| Camera: start/stop/ping/mappings/test-connection/calibrate/before_fire/rounds/zoom/measure/fire/stream | **No** | **None** | `main.py:1523-1620`, `main.py:2047` |
| Units: roster, personnel, status PATCH, CSV import/export, seed | **No** | **None** | `main.py:2054,2263-2288,2333,2419-2438,2574,3271,3538` |
| Shooter profile analytics | **No** | **None** | `main.py:2982-2984` |
| Targets: list/get/create/delete | **No** | **None** | `main.py:474,500,659,674` |
| WebSocket `/ws/session/{id}` | Yes (session or bearer, `resolve_ws_identity`) | any authenticated user; no unit/session-ownership scoping found | `main.py:1455,1484-1506` |
| Legacy `/pipeline/*` router (also registered at `/api/v1/pipeline/*`) | **No** | **None** | `main.py:436-437` (double registration), `routers/pipeline.py:71-231` |

**Conclusion for the twelve requirements:** the only real authorization in the product today is the admin/devices
surface (`require_developer`) and authentication on auth/mobile/WS routes. Everything else — sessions, shots, camera,
units, targets, analytics — is open. Requirements R2, R3, R7 (role gating), R10/R12 (scoping) therefore cannot be
met without backend changes; navigation-hiding is explicitly disallowed and would be dishonest anyway.

---

## 5. Android (Mobile-App) — role matrix

Tabs are built in `AuthenticatedShell.kt:149-158` from `RoleCapabilities.kt` (UX only — comment at
`RoleCapabilities.kt:5-10` states the backend remains the boundary):

| Role | Bottom-bar tabs | Role-specific content |
|---|---|---|
| shooter | HOME · LIVE · HISTORY · PROFILE · SETTINGS | `ShooterHomeContent`: active-session card (first of all sessions, no unit filter), LIVE CTA, history entry, connection status |
| instructor | HOME · LIVE · HISTORY · PROFILE · SETTINGS | `InstructorHomeContent`: session overview + history entry + explicit note that the workstation does not model session ownership |
| technician | HOME · LIVE · TOOLS · PROFILE · SETTINGS | technician tools (incl. camera monitor: `CameraMonitorViewModel`/`CameraMonitorCard`) |
| developer | HOME · LIVE · **DEVICES** · **AUDIT** · PROFILE · SETTINGS | `DeveloperHomeContent`: device registry summary, MANAGE DEVICES, VIEW AUDIT LOG |

Key facts affecting requirements:

- **R2:** developer (administrator) currently has full mobile access — login accepts any role (`mobile.py:351`) and the app provides DEVICES/AUDIT tabs (`AuthenticatedShell.kt:154-155`). There is no enforcement anywhere to prevent this.
- **R10:** shooter home shows the *first* active session (no unit filter, `ShooterHomeContent.kt:167,196-199`) and the idle text "NO ACTIVE SESSION / Waiting for the workstation to start a session." — the exact required string "No active session for your unit" is not used.
- **R12(B):** mobile live view consumes the same realtime events; last-shot score/zone/distance come from authoritative data (`LiveSessionScreen.kt:202-235`). No SSE is used or available.
- **Client/server mismatch (pre-existing):** the app declares `POST api/v1/mobile/auth/manual-login` (`PilssApi.kt:68-71`) but the backend router defines no such route (`mobile.py` route list: pairing/create, pairing/complete, auth/login, auth/logout, devices*, heartbeat). Manual login therefore cannot work against the current backend.

---

## 6. Requirement-relevant role conclusions

| Req | Frontend visibility | Frontend wiring | Backend authorization | Verdict |
|---|---|---|---|---|
| R1 | Technician-only (ops menu); developer cannot see it; no upload UI | POST `/api/v1/targets` body with base64 preview | None | PARTIAL / BLOCKED (server roles) |
| R2 | Web gates admin UI to developer only | AdminPanel ↔ `/admin/*` | Admin APIs gated; **mobile not gated** | BLOCKED (mobile enforcement missing) |
| R3 | Unit selector shows all units | Wizard start calls unauthenticated `/start` | None; no assignment model | BLOCKED (model + auth) |
| R4 | No web bottom bar exists; Android has one | — | n/a | Proposal only |
| R7 | Camera controls on 3 role dashboards | Camera endpoints called directly | None | BLOCKED (protected routes + missing modes) |
| R8 | No unit editor UI | CSV import/status PATCH only | None | BLOCKED (endpoints + model) |
| R10 | Shooter home = profile view; hardcoded fallbacks | Unscoped profile endpoint | None; identity link absent | PARTIAL / BLOCKED (server scoping) |
| R11 | Single-camera technician panel; no camera list | ping/test-connection/mappings exist | None | PARTIAL / BLOCKED (multi-camera + gating) |
| R12 (A/D) | Instructor tabs exist | Review queue unscoped; broken approve/exclude | None | DEFECT / BLOCKED (scoping) |
