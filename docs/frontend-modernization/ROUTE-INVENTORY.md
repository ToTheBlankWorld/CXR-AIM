# TARIS Frontend — Route Inventory

Derived from `frontend/src/app/` (Next.js App Router) and verified against the production build output (`npm run build`, 2026-10-16). All four pages are client components; there is **no `middleware.ts`, no route group, no dynamic segment, and no redirect declared in `next.config.ts`**. All "role views" live inside `/` — they are component branches, not routes.

## 1. Router-registered routes

| Route | Page / component | Purpose | Authentication | Backend integration | Status |
|---|---|---|---|---|---|
| `/` | `src/app/page.tsx` (3,854 lines) | Main TARIS dashboard. Renders header/menu + one of four role views (`AdminPanel`, `ShooterDashboard`, `InstructorDashboard`, `TechnicianDashboard`), the create-session wizard, target manager/designer, camera pipeline controls, and the session WebSocket. | **None enforced.** Renders unauthenticated (role preview menu). After sign-in, non-developer accounts are locked to their account role (`page.tsx:69-73`); only `developer` sees the ADMIN view. | Extensive — see API-INVENTORY.md. WS: `WS /ws/session/{id}`. | Functional, with verified defects (see §3 and API-INVENTORY.md). Monolithic; primary modernization target. |
| `/login` | `src/app/login/page.tsx` (102 lines) | Sign-in form (`POST /auth/login`), redirects to `/` when already authenticated. | Public (guest form) | `auth.ts → login()` | Functional |
| `/signup` | `src/app/signup/page.tsx` (156 lines) | "Request access" form (username, full name, requested role, password) → `POST /auth/signup` (creates a pending account request for developer approval). | Public | `auth.ts → signup()` | Functional |
| `/app-config` | `src/app/app-config/page.tsx` (208 lines) | Workstation pairing page: generates mobile-pairing QR codes (`POST /api/v1/mobile/pairing/create`), polls the device registry, 30 s countdown refresh. Shows a sign-in link when unauthenticated (QR creation requires a session). | Renders publicly; pairing actions require authenticated user | `PairDeviceModal`-adjacent fetch calls (pairing/create + devices list) | Functional; overlaps with `PairDeviceModal` inside the dashboard (two pairing entry points) |
| `/_not-found` | Next.js generated | Framework 404 page. | — | — | Auto |

No placeholder/"coming soon" pages and no dead links were found (`/login` is the only in-app link target).

## 2. Role views inside `/` (not separate routes)

| View (state value) | Component | Lines | Notes |
|---|---|---|---|
| `developer` | `AdminPanel.tsx` | 864 | Users CRUD, account-request approval, audit log, mobile device registry + pairing modal. Only reachable via the hamburger menu for authenticated developer accounts. |
| `shooter` | `ShooterDashboard.tsx` | 680 | Shot telemetry, camera fire/before-fire, self-service view; tabbed desktop/mobile variants. |
| `instructor` | `InstructorDashboard.tsx` | 1,401 | Review queue (approve/exclude), camera control, roster/lane workflow (Grouping/Application/Snap/Moving), import/export, shooter profile view. |
| `technician` (default) | `TechnicianDashboard.tsx` | 894 | Camera source/lane mapping, calibration, before-fire/fire, baseline/detect uploads; desktop + mobile layouts in one file. |

Supporting views mounted from the dashboard: `LiveTargetView.tsx` (1,460 — canvas, pipeline tabs, measurement), `ShotTable.tsx` (469), `StatsPanel.tsx` (269), `OverviewCards.tsx` (356), `ConnectionStatus.tsx` (53), `TargetPreview.tsx` (206), `MobileActionButtons.tsx` (73), `ToastHost.tsx` (64), `RefreshButton.tsx` (45), modals: `ExportSessionModal.tsx` (256), `ImportCsvModal.tsx` (286), `PairDeviceModal.tsx` (419), `UnitAnalyticsView.tsx` (671), `ShooterProfileView.tsx` (760).

## 3. Accessibility / broken / duplicate / placeholder findings (evidence-based)

| Finding | Evidence | Classification |
|---|---|---|
| The main dashboard's active-session bootstrap cannot succeed: `GET /api/v1/sessions/active` is shadowed by `GET /api/v1/sessions/{session_id}` (registered first) and returns 404. | Probe: `GET /api/v1/sessions/active → 404 {"detail":"Session not found"}`; callers `page.tsx:1084, 1119, 1519`; backend `main.py:738` before `:748`. | **Broken client↔backend contract** (see API-INVENTORY.md §3) |
| `CameraFeed.tsx` (171 lines) is dead code — never imported anywhere; it polls two endpoints (`/api/v1/camera/tag_debug`, `/api/v1/camera/tag_stream`) that do not exist on the backend. | No import matches for `CameraFeed`; the file's fetches (`CameraFeed.tsx:66,94`). | Dead code + broken endpoints |
| Duplicate pairing entry points: `/app-config` page and the in-dashboard `PairDeviceModal` both implement QR pairing. | `app-config/page.tsx` and `PairDeviceModal.tsx` (opened from `AdminPanel.tsx:666` / dashboard). | Duplicate surface |
| Dead/unused props and code inside dashboards: `TechnicianDashboard` accepts `userRole`/`sessionDetailsTab`/`setSessionDetailsTab`/`handleCloseSession` without use; `InstructorDashboard` destructures `handleCloseSession` unused and imports mock data unused; `LiveTargetView`, `StatsPanel`, `ShotTable` import mock helpers unused. | Lint warnings (`no-unused-vars` ×75) + import scans. | Dead code |
| Mock data reachable as UI fallbacks: `store/mockData.ts` templates are inert (`ALLOW_DEV_MOCK_FALLBACK = false`) but `OverviewCards.tsx` has its own never-called mock generator; `ShooterProfileView.tsx` ships hardcoded `FALLBACK_PROFILES` shown **when the profile API fails**; `UnitAnalyticsView.tsx` ships `defaultUnitList = ["Delta-3","1B","1A","Demo Unit"]` and fabricated KPI fallbacks when API data is missing. | See API-INVENTORY.md §5. | Hardcoded-data fallbacks (risk of demo data masquerading as real) |
| All four route pages are `"use client"`; no server components used. Build marks every route static (`○`). | Build output. | Architecture note |
| No route-level loading/error boundaries (`error.tsx`, `loading.tsx`, `not-found.tsx` custom files absent). | Directory listing of `src/app`. | Missing framework states |

No route could be classified as an unreachable placeholder; every implemented page renders real UI. The one *unreachable* backend route relevant here (`/api/v1/sessions/active`) is documented in API-INVENTORY.md.
