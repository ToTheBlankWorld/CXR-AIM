# Stage 4-S — Security Audit Report

**Repository**: `D:\CXR-AIM-2` — HEAD `ade6f1b` ("Merge backendPipelineOverHaul"), all changes uncommitted (WIP preserved).
**Date**: 2026-10-19.
**Scope**: focused, evidence-driven security audit of the surfaces flagged at the end of Stage 4-R:
1. the CSRF/CORS backend test failure (`test_auth_endpoints.py::test_csrf_blocks_untrusted_origin`),
2. manual-login authentication/authorization boundaries (backend + Android),
3. the authorization endpoint matrix,
4. the stale first-request-after-idle issue.

**Method**: static code audit, mechanical route introspection (all 120 `APIRoute`s with resolved dependency guards), isolated reproduction of the failing test, targeted regression tests, a documented full-backend-suite protocol, live loopback probes against a freshly restarted platform, and device-side network probes.

Every statement is tagged:
- **[FACT]** — verified in this audit with a command/artifact (test run, log, file hash, live probe);
- **[HYPOTHESIS]** — inferred but not directly demonstrated;
- **[DECISION REQUIRED]** — product/infrastructure policy that was deliberately not chosen by the auditor.

Stage 4-T was **not** started. This report is the final 4-S deliverable.

---

## 1. Scope, constraints and method

**In scope**
- `backend/app/security/` (middleware, dependencies, session, ratelimit, password) and the manual-login/logout surface in `backend/app/routers/mobile.py`.
- Manual-login client-side handling in `Mobile-App` (`AuthManager`, `SecureSessionStore`, `AuthInterceptor`, logout behaviour).
- Authorization requirements of ALL registered HTTP routes (matrix below).
- The stale-connection symptom observed on the Android device.

**Out of scope / not touched**
- CV/detection/scoring/camera/streaming core (protected core, per `docs/frontend-modernization/PROTECTED-CORE.md`).
- The friend's separate result-collection backend (not audited, not modified).
- No dependency changes; no feature work; no UI modernization.
- No commits, staging, resets or discards: `git status` WIP is exactly as before the audit (section 9).

**Constraints honoured** [FACT]
- `start_platform.py` worktree hash = `6714c92624e0eedd8d40f685ecc17392389b350d` (required blob), verified with `git hash-object` / `git rev-parse`.
- `frontend/package.json` / `frontend/package-lock.json` were **not** modified by this audit (their porcelain `M` state predates it; see section 9).
- Fix policy: only the one confirmed defect below was fixed, in test-covered code; all policy questions were flagged, not silently resolved. No test was skipped, no assertion weakened, no middleware disabled.

**Test methodology notes**
- All backend test runs used a **fresh scratch SQLite database** (`sqlite+aiosqlite:///<TEMP>/s4s-tests/*.db`), never PostgreSQL and never the repo's dev fallback file.
- One run per scratch DB (the suite is stateful); the full-suite protocol is described in section 8.

---

## 2. Findings summary

| ID | Finding | Classification | Status |
|----|---------|----------------|--------|
| 4S-1 | CSRF/CORS: a wildcard shortcut added in `2d6d551` disabled origin verification for unsafe methods and reflected credentialed CORS headers to arbitrary origins | **Confirmed security defect** (regression vs the audited `df8c780` design and documented LAN-scoped policy) | **Fixed** — code + 7 new regression tests + live verification |
| 4S-2 | Rate limiting keyed on `X-Forwarded-For`, which is trusted unconditionally | Residual risk (deployment-dependent) | Documented; **[DECISION REQUIRED]** proxy policy |
| 4S-3 | Domain APIs (sessions/shots/targets/units/camera/pipeline) require no authentication | Pre-existing, documented Stage 0 gap | Documented; **[DECISION REQUIRED]** auth posture |
| 4S-4 | Mobile device registry (list/detail/revoke) is developer-only | Behaviour as built; policy not ratified | **[DECISION REQUIRED]** (B1) |
| 4S-5 | Stale first request after ~8 s idle is silently dropped on the device | Transport-level keep-alive race; not an app/auth defect | No code change (evidence in section 6) |
| 4S-6 | `tests/test_upload_serving.py` imports `serve_upload`, which does not exist (collection error) | Pre-existing test defect | Documented; not fixed (outside 4-S defect set; `main.py` is active WIP) |
| 4S-7 | Two migration tests require the user's personal legacy SQLite snapshot (`backend/data/target_analysis.db`), absent from this working copy | Pre-existing, environment-dependent | Documented (the only 2 full-suite failures) |
| 4S-8 | `tests/test_database_fallback.py` rebinds the global DB engine mid-suite, poisoning later DB tests in the same process | Pre-existing test-harness hazard | Causally proven; run protocol documents the workaround |
| — | Manual-login checklist (Argon2, rate limit, tokens, expiry, logout, unpaired flow, roles, leaks, Android state) | No confirmed defects; one low residual observation | Section 4 |

Workspace hygiene: test artifacts created by the audit's diagnostic runs were removed; production PostgreSQL was never touched; the platform was stopped again after the live probes (section 9).

---

## 3. Finding 4S-1 — CSRF/CORS origin bypass (confirmed, fixed)

### 3.1 Root cause [FACT]
Commit `2d6d551` ("Added startup scripts", 2026-10-15) changed `_origin_is_trusted()` in `backend/app/security/middleware.py` to:

```python
if "*" in allowed or origin in allowed:
```

With the default `CORS_ORIGINS=["*"]`, this shortcut trusted **every** origin. Consequences:
- Unsafe methods (`POST/PUT/PATCH/DELETE`) with an attacker-controlled `Origin` header were no longer blocked (CSRF origin verification effectively disabled).
- Responses to any origin received `Access-Control-Allow-Origin: <origin>` + `Access-Control-Allow-Credentials: true` (credentialed CORS reflection to arbitrary sites).

The design that was audited at `df8c780` (the login-system commit) used `if origin in allowed:` only, and the documented policy is LAN-scoped: same-host, private-network (RFC1918/localhost/`*.local`) and explicitly listed origins are trusted — see `docs/mobile/SECURITY.md:50-56` and `docs/mobile/AUDIT.md:194-195`.

### 3.2 Reproduction [FACT]
- In-process (ASGI) repro before the fix: `POST /auth/login` with `Origin: http://evil.example.com` returned **200** (expected 403). This is the same failure the pre-existing test `test_auth_endpoints.py::test_csrf_blocks_untrusted_origin` asserts against (it failed through Stage 4-R, where it was recorded as a "pre-existing failure" without root-causing).
- Live (before restart, pre-fix middleware still loaded by the running server): the probe returned **200** as well.

### 3.3 Fix [FACT]
`backend/app/security/middleware.py` — wildcard shortcut removed; allowlist membership restored, with an explanatory comment stating that `"*"` must not widen trust and that public origins must be listed explicitly:

```python
if origin in allowed:
    return True
```

No other file was changed for this defect. The default configuration value was intentionally left alone (config is active WIP); the safe behaviour is enforced in the middleware itself.

### 3.4 Verification
- **Isolated tests** [FACT] — `tests/test_security_csrf_cors.py` (7 new tests) plus the two pre-existing sensitive tests (`test_csrf_blocks_untrusted_origin`, `test_cors_header_reflected_for_trusted_origin`): **9 passed**. New tests pin: wildcard config does not disable CSRF; untrusted login POST blocked; untrusted preflight rejected; no CORS reflection to untrusted origins; LAN origin still trusted with credentials; LAN preflight allowed; explicitly allow-listed public origin still works (deployment path retained).
- **Live probes** [FACT] — platform restarted (the dev `uvicorn` reload did not pick up the middleware edit without a restart), then verified on loopback (full log: `%TEMP%\opencode\s4s\live-csrf-probe.log`):

| # | Probe | Result |
|---|-------|--------|
| 1 | `POST /auth/login` Origin `evil` | **403** `{"detail":"Cross-site request blocked"}` (pre-fix live: 200) |
| 2 | `POST /auth/logout` Origin `evil` | 403 blocked |
| 3 | `OPTIONS /auth/login` Origin `evil` | 403 `{"detail":"Origin not allowed"}` |
| 4 | `GET /auth/me` Origin `evil` | 401, **no** ACAO/ACAC headers |
| 5 | `GET /auth/me` Origin `http://192.168.1.50:3000` (LAN) | 401 + ACAO echo + `ACAC: true` |
| 6 | `OPTIONS /auth/login` LAN origin | 200 + ACAO echo + methods |
| 7 | `OPTIONS /auth/login` `http://localhost:3000` | 200 + ACAO echo |
| 8 | `POST /api/v1/config/ai-verifier` localhost origin, no auth | **401** (authz gate; CSRF let the trusted origin through) |
| 9 | `POST /api/v1/config/ai-verifier` evil origin | 403 (CSRF blocked first) |
| 10 | `GET /api/v1/mobile/health` | 200 `{"service":"PILSS","status":"online",...}` |
| 11 | Frontend `/` | 200 |

### 3.5 Deployment note [DECISION REQUIRED]
The default `CORS_ORIGINS=["*"]` is now inert for trust decisions (trust = same-host ∪ private/LAN ∪ explicit list). Before exposing the backend beyond a LAN, the operator must list the deployment's real origins explicitly in `CORS_ORIGINS`. This is a configuration decision; the safe behaviour holds either way.

---

## 4. Manual-login authentication / authorization audit

### 4.1 Checklist verdicts (backend)

| Item | Verdict | Evidence |
|------|---------|----------|
| Password verification uses Argon2 (same path as web login) | **OK** [FACT] | `app/security/password.py` `verify_password` (argon2); manual-login calls the shared verify; unknown/wrong/inactive users rejected and audited |
| Rate limiting shared with web login; not bypassable on the manual path | **OK (with 4S-2 caveat)** [FACT] | manual-login applies `login_rate_limited()`/`login_limiter` (the same shared limiter as `POST /auth/login`); new endpoint-level test returns **429** after repeated failures; limiter is intentionally disabled under pytest (`rate_limited()` short-circuit) but the wiring is asserted; live enforcement unchanged |
| Raw token returned only to the client; only a hash persisted | **OK** [FACT] | 256-bit opaque token in the login response; DB stores `hash_token(...)` (SHA-256) only; `test_manual_login_stores_only_sha256_hash_and_no_device` |
| Server-side expiry respected | **OK** [FACT] | 24 h TTL; `test_manual_session_expiry_is_enforced_server_side`, `test_manual_login_token_expiry_matches_configured_ttl` |
| Logout revokes the device-unbound session | **OK** [FACT] | `test_manual_logout_revokes_device_unbound_session` |
| Unpaired flow creates no `MobileDevice` and never silently uses the paired path | **OK** [FACT] | `test_manual_login_ignores_device_id_and_never_binds_a_device`; login stores no device row |
| Role / account-status validation | **OK** [FACT] | `is_active` enforced; current-user resolution role-checks per route (`require_developer` / `require_technician`); inactive user test exists |
| No password/token/hash/account leaks | **OK** [FACT] | audit of `mobile.py`, `dependencies.py`, `session.py`, `ratelimit.py`, `password.py`: no secret logging; audit events `MOBILE_MANUAL_LOGIN_SUCCESS`/`FAILED` carry no sensitive material |
| Android clears sensitive state on logout / failed auth | **OK** [FACT] | `AuthManager` + `SecureSessionStore` (Keystore-backed, no plaintext fallback) + `AuthInterceptor`: password never persisted; bearer cleared on logout/failure; no secret logging |

### 4.2 Regression tests added (5) [FACT]
Appended to `backend/tests/test_mobile_manual_login.py` ("Stage 4-S additions"):
`test_manual_session_expiry_is_enforced_server_side`, `test_manual_logout_revokes_device_unbound_session`, `test_manual_login_ignores_device_id_and_never_binds_a_device`, `test_manual_login_endpoint_returns_429_after_repeated_failures`, `test_manual_login_token_expiry_matches_configured_ttl`.
Combined isolated run (manual-login file + CSRF/CORS file): **21 passed**.

### 4.3 Observations
- Timing short-circuit in the manual-login failure path (`bool(user) and user.is_active and verify_password(...)`) — **[HYPOTHESIS]** low-impact username-enumeration/ timing observation; no policy violated; no change made.
- `get_client_ip` trusts `X-Forwarded-For` unconditionally → see 4S-2 below.

---

## 5. Authorization matrix

**Method** [FACT]: read-only introspection (`route_dump.py`, `%TEMP%\opencode\s4s\route-dump-4s.txt`) resolves each of the **120 APIRoutes** with its transitive dependency guards; registration order was also dumped to check for shadowing (none found; `/api/v1/sessions/active*` is registered before `/api/v1/sessions/{session_id}`; `/api/v1/mobile/devices/heartbeat` cannot be shadowed by `{device_id}`). WebSocket route: `/ws/session/{session_id}` (auth validated at connect time; covered by `test_mobile_realtime.py`).

| Area (prefix) | Routes | Unauthenticated (`get_db`-only or no deps) | Authenticated | Guards observed |
|---|---|---|---|---|
| `/admin/*` | 12 | 0 | 12 | `require_developer` (all) |
| `/auth/*` | 4 | 3 (`login`,`signup`,`logout`) | 1 (`me`) | `get_current_user` (`/auth/me`) |
| `/api/v1/mobile/*` | 10 | 4 (`auth/login`, `auth/manual-login`, `pairing/complete`, `health`) | 6 | `require_developer` (devices list/detail/revoke), `get_current_user` (heartbeat, pairing/create, auth/logout) |
| `/api/v1/config/ai-verifier` | 2 | 1 (`GET` — open by design) | 1 | `require_technician` (`POST`) |
| `/api(v1)/sessions*` | 31 | 31 | 0 | — (documented Stage 0 gap) |
| `/api(v1)/shots*` | 5 | 5 | 0 | — |
| `/api/v1/targets*` | 4 | 4 | 0 | — (no dependencies at all) |
| `/api(v1)/units*` | 17 | 17 | 0 | — |
| `/api(v1)/shooters*` | 2 | 2 | 0 | — |
| `/api/v1/camera/*` | 15 | 15 | 0 | — |
| `/api/v1/pipeline/*` + `/pipeline/*` | 18 | 18 | 0 | — (both prefixes registered) |

Notes [FACT]:
- Public-by-design endpoints (`/api/v1/mobile/health`, `auth/login`, `auth/signup`, `pairing/complete`, `GET /api/v1/config/ai-verifier`) are **not** blanket-protected; this matches their documented purpose and the 4-S instruction not to touch health endpoints.
- Several admin routes declare the guard twice (`require_developer, get_current_user, get_db, require_developer, get_current_user, get_db, get_db`), i.e. the dependency executes twice per request. Cosmetic/perf only; no auth difference. **[HYPOTHESIS]** duplicated declaration (router-level + endpoint-level).
- `POST /api/v1/config/ai-verifier` is technician-gated (verified live: unauthenticated trusted-origin POST → 401, i.e. CSRF passes and authz denies).

**Unresolved policy questions** (behaviour documented, policy not chosen by the auditor) — **[DECISION REQUIRED]**:
1. **B1**: mobile device registry (list/detail/revoke) is `require_developer`-only. Confirm developer-only is the intended product policy, or open it to technicians.
2. The unauthenticated domain APIs above are a documented Stage 0 gap premised on a trusted LAN. Decide the production posture (LAN-only deployment vs adding auth) before any non-LAN exposure.
3. Whether `/pipeline/*` domain APIs should remain open likewise.

---

## 6. Stale first-request-after-idle — conclusion

**Symptom** [FACT]: the first request after ~8 s idle was silently dropped (client kept waiting); an immediate retry succeeded.

**Evidence collected**
- Server-side loopback keep-alive probe: 8 s idle twice → all responses 200. The server closes idle keep-alive connections (default uvicorn `timeout_keep_alive = 5 s`; `backend/run.py` does not override it). [FACT]
- Device-side probe using `nc` with base64-encoded request files, over **both** `adb reverse` (`127.0.0.1:8000`) and emulator NAT (`10.0.2.2:8000`): **identical** behaviour — first request answered, second request after ~8 s idle silently dropped. No `Keep-Alive: timeout` header exposed. [FACT]
- `adb reverse` therefore ruled out as the cause (behaviour identical without it). [FACT]

**Conclusion**: transport-level keep-alive lifetime mismatch — the server legally closes the idle connection at 5 s, and the client reused a connection that had been closed in the window where the close had not yet been observed. **[HYPOTHESIS]** the client's pooled connection raced the FIN (classic keep-alive race); not an application, authentication or middleware defect in owned code. No blind retries added, no code change made (consistent with the 4-S instruction: change only if the cause is demonstrated and the fix is within ownership).

**Recommendation (future stage)**: ensure the Android HTTP client re-validates pooled connections/retries safely (idempotent methods only; never blind-retry non-idempotent POSTs), or align client/server idle timeouts.

---

## 7. Residual risks, observations and decisions

1. **X-Forwarded-For trusted unconditionally (4S-2)** [FACT]: the rate-limit key comes from `X-Forwarded-For` without validating the immediate peer. When the backend is reachable directly (no reverse proxy), a client can rotate the header to obtain fresh rate-limit buckets. [HYPOTHESIS] behind a trusted proxy that overwrites the header, impact is limited. **[DECISION REQUIRED]**: proxy topology + header policy. No change made (changing it without knowing the topology could break legitimate proxy setups or the Android/LAN flows).
2. **Wildcard CORS default** — see 3.5. **[DECISION REQUIRED]**.
3. **Unauthenticated domain APIs** — see section 5. **[DECISION REQUIRED]**.
4. **B1 device-registry role policy** — see section 5. **[DECISION REQUIRED]**.
5. **Migration tooling depends on a personal artifact** [FACT]: `scripts/migrate_sqlite_to_pg.py` expects the authoritative source at `backend/data/target_analysis.db` (gitignored; expects user `cxrjhaan`, 12 unit shooters, 221 shooter-session records, ≥488 upload files). This snapshot is **absent** in this working copy (it was created there for the first time only by this audit's diagnostic runs, then removed; see section 9). If the migration tooling is still needed, the snapshot must be restored from the user's machine/backup.
6. **Test-suite hazards** [FACT] (pre-existing; see section 8 for proofs): (a) running `pytest tests` without a `DATABASE_URL` env var uses the repo's dev fallback file via `conftest.py:9-11`; (b) `tests/test_database_fallback.py` rebinds the global engine (`app/core/database.py:35-46`) for the rest of the process and poisons every later DB test; (c) `tests/test_upload_serving.py` fails at collection (stale import of `serve_upload`; absent from `app/main.py` at HEAD — uploads are served by a `StaticFiles` mount). None were fixed (outside 4-S's defect set / protected WIP).
7. **Timing short-circuit** in manual-login failure handling — [HYPOTHESIS] micro-observation, no change (section 4.3).

---

## 8. Verification results

### 8.1 Backend — isolated runs [FACT]
| Run | Result |
|---|---|
| CSRF/CORS focused (`test_security_csrf_cors.py` + 2 pre-existing sensitive tests in `test_auth_endpoints.py`) | **9 passed** |
| Manual-login + CSRF/CORS combined (`test_mobile_manual_login.py` 14 tests + `test_security_csrf_cors.py` 7 tests) | **21 passed** |

### 8.2 Backend — full suite [FACT]
**Protocol used** (documented because the suite has pre-existing order/state hazards):
1. fresh scratch SQLite DB; 2. create the schema first (`Base.metadata.create_all` — mirrors app startup; `ASGITransport` does not run lifespan); 3. one pytest process over **31 modules**; 4. `test_database_fallback.py` executed **last** (it rebinds the global engine); 5. excluded: the four authorization-required script-style CV tests (`test_full_calibration_pipeline.py`, `test_rectified_zones.py`, `test_rifle_match.py`, `test_rifle_zones.py`) and `test_upload_serving.py` (4S-6 collection error).

**Result on the workspace as it really was (pristine state): `249 passed, 2 failed`.** Both failures are in `tests/test_migrate_sqlite_to_pg.py` and both require the absent personal legacy snapshot (4S-7):
- `test_guard_identity_accepts_authoritative` — `assert DEFAULT_SOURCE.exists()` → False (`backend/data/target_analysis.db` absent);
- `test_sync_cli_against_real_source` — `FileNotFoundError` on the same path.

Neither is related to Stage 4 or to any change in this audit; the other 28 tests of that module pass. Diagnostic detail: when a (schema-only, empty) file was present instead, the same module reported `GUARD FAILED: Source contains 0 unit_shooters, expected 12`, confirming the tests track the personal dataset, not product behaviour. Earlier mid-order diagnostic runs produced `auth_sessions contains 37/74 rows` guard failures because the mid-suite global switch (4S-8) redirected test activity into that gitignored file; that file and those rows were cleaned up (section 9).

**Causality proof for 4S-8 (the fallback-switch hazard)** [FACT]:
- `pytest tests/test_auth_endpoints.py tests/test_database_fallback.py tests/test_mobile_manual_login.py` → **9 failed / 25 passed** (the 9 manual-login tests all failed because the app wrote to the fallback DB while the tests asserted against the scratch DB).
- Same files with the fallback test **last** → **34 passed / 0 failed**.

### 8.3 Web [FACT]
`vitest`: **45 files / 258 tests passed** (baseline). `tsc` exit 0. `next build` exit 0. `ESLint`: **179 problems (99 errors, 80 warnings)** — identical to the Stage 4-R baseline (179 = 99E/80W). Logs: `%TEMP%\opencode\s4r-web-vitest.log`, `s4r-web-build.log`, `s4r-web-lint.log`.

### 8.4 Android [FACT]
`:app:testDebugUnitTest :app:assembleDebug --rerun-tasks` → **BUILD SUCCESSFUL**; **40 suites / 248 tests / 0 failures / 0 errors** (XML results in `Mobile-App/app/build/test-results/testDebugUnitTest/`). APK: `app-debug.apk`, 49,460,684 bytes, sha256 `ADE2483348A605F1FECFDCA725CA1A143447DB1372EF33DB7C60D64A8C41B632`.

### 8.5 Live [FACT]
- 11 loopback probes against the restarted platform (section 3.4; log `%TEMP%\opencode\s4s\live-csrf-probe.log`). Platform log: `%TEMP%\opencode\s4s-platform-live.log`.
- Distinction of evidence classes: **unit** (8.1, 8.3, 8.4), **live loopback** (8.5), **device/emulator-level network probe** (section 6). No app-level live login flow was exercised in 4-S; the emulator (`emulator-5554`, `adb reverse` in place) remained running with the app on the manual-login screen.

---

## 9. Repository change set and workspace hygiene

**Files changed by this audit** (nothing else; no commits made) [FACT]
- `backend/app/security/middleware.py` — modified (CSRF/CORS fix, 3.3).
- `backend/tests/test_security_csrf_cors.py` — new (7 regression tests).
- `backend/tests/test_mobile_manual_login.py` — 5 regression tests appended ("Stage 4-S additions").
- `docs/frontend-modernization/STAGE-4S-SECURITY-AUDIT-REPORT.md` — this report.

**Verified untouched** [FACT]: `start_platform.py` (hash `6714c926…`, equals the required blob), `frontend/package.json`, `frontend/package-lock.json` (their porcelain `M` state is pre-existing WIP), protected core, PostgreSQL data.

**Pre-existing WIP, not part of this audit's change set** [FACT]: every other modified/untracked path reported by `git status` predates this audit (Stage 4-R and earlier; mtimes 11:27–11:28 today) — including `backend/app/security/dependencies.py`, `backend/app/routers/mobile.py`, `backend/app/main.py`, `docs/mobile/API_CONTRACT.md`, `docs/mobile/AUTHENTICATION.md`, `backend/tests/test_config_ai_verifier_authz.py`, `backend/tests/test_sessions_active_route.py`, and the `Mobile-App` files.

**Hygiene performed after the audit runs** [FACT]:
- Removed the empty `backend/data/target_analysis.db` that the diagnostic suite runs created (pre-audit state: the file did not exist; gitignored). The definitive run above was executed in that pristine state.
- Removed 16 `capture_*.jpg` / `baseline_*.jpg` files written into the gitignored `backend/uploads/` directory by the audit's suite runs (timestamps ≥ 12:45 today); the 18 pre-existing files (incl. avatars and earlier-stage captures) were left untouched.
- All scratch databases live under `%TEMP%\opencode\s4s-tests\`; production PostgreSQL (`localhost:5434`) was never touched.
- Platform stopped after the live probes; ports 8000/3000 verified free again; unrelated Node MCP processes were not killed.

---

## 10. Conclusions and recommended follow-ups

**Conclusion**: one confirmed security defect was found and fixed — the CSRF/CORS wildcard bypass introduced in `2d6d551` (4S-1), verified by isolated tests (9 passed), the combined isolated run (21 passed), the full-suite protocol, and live probes (evil-origin POST: 200 pre-fix → 403 post-fix; trusted LAN/localhost behaviour intact). The manual-login surface passes the full checklist (Argon2, shared rate limiter, hash-only storage, server-side expiry, logout revocation, no device binding, role/status checks, no leaks, Android state hygiene) with one residual rate-limit observation. The authorization matrix is documented for all 120 routes, with domain-API and B1 policy questions flagged rather than silently resolved. The stale first request is a transport keep-alive race, not an application defect. No protected code, no dependencies, and no WIP were modified; all artifacts created by the audit were cleaned up.

**Recommended follow-ups (owner decisions)**
1. Replace the `CORS_ORIGINS=["*"]` default with an explicit origin list before any non-LAN exposure (safe behaviour already holds regardless).
2. Decide the `X-Forwarded-For` / reverse-proxy policy for rate limiting.
3. Decide the authentication posture for the domain APIs (sessions/shots/targets/units/camera/pipeline) — keep LAN-only or add guards.
4. Confirm or revise the developer-only policy for the mobile device registry (B1).
5. Restore (or archive) the personal legacy snapshot if the migration tooling is still needed; otherwise consider gating those two migration tests behind an explicit marker.
6. Repair `tests/test_upload_serving.py` (stale `serve_upload` import) in a future, non-audit change.
7. Improve Android resilience to idle keep-alive teardown (safe retry/revalidation only).
8. Optional hygiene: isolate `test_database_fallback.py` (subprocess or restore-globals) so dir-wide runs cannot poison later tests.

**Stage 4-T not started**; this report closes Stage 4-S.
