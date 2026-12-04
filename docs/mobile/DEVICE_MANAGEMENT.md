# PILSS Mobile — Device Management (Stage 5)

Status: **IMPLEMENTED — STAGE 5**. The workstation's `mobile_devices`
registry is the single authoritative record of paired installations.

## Concepts kept strictly separate

| Concept | Actor | Meaning |
|---|---|---|
| **UNPAIR** | The device (local action) | The installation forgets the workstation. |
| **REVOKE** | A developer (server action) | The workstation disables a device: status → `revoked`, ALL its auth sessions are deleted server-side, its `device_id` can never pair again. |
| Pairing | One-time QR (Stage 3) | Bootstrap; never a credential. |
| Authentication | Credentials (Stage 4) | User identity; separate lifecycle from the device. |

## Registry model (`MobileDevice`, Stage 3 model + Stage 5 fields)

`device_id` (unique installation UUID — never IMEI/serial/phone number),
`display_name?`, `platform`, `app_version?`, `status` (`active|revoked`),
`paired_at`, `last_seen_at`, `last_ip?`, `revoked_at?`, `revoked_by?`,
`metadata_json?`, `updated_at`. New columns are added to existing
databases idempotently at startup
(`database.ensure_mobile_device_columns`, same pattern as Stage 4).

## APIs (`backend/app/routers/mobile.py`)

| Method | Endpoint | Auth | Purpose |
|---|---|---|---|
| GET | `/api/v1/mobile/devices?limit≤500&offset` | **developer** (`require_developer`) | Paginated registry with SAFE fields only + `stale_after_minutes` + `max_active_devices` (single source of truth for display math) |
| GET | `/api/v1/mobile/devices/{device_id}` | developer | Detail incl. usernames of active bound sessions (never tokens/hashes) |
| POST | `/api/v1/mobile/devices/{device_id}/revoke` | developer | Revocation: `status='revoked'`, `revoked_at`, `revoked_by`, **all `auth_sessions` rows with that device deleted**, `DEVICE_REVOKED` audit. Idempotency: re-revoke → 409. |
| POST | `/api/v1/mobile/devices/heartbeat` | Bearer (device's own session) | Updates `last_seen_at` (+ `last_ip`, optional `app_version`). The device is identified FROM THE SESSION — client-supplied ids are never trusted, spoofing is impossible. Revoked devices are rejected 403 by `get_current_user` before the handler runs. Writes NO audit row (last_seen_at is the record; per-heartbeat audit rows would flood the log). |

## Status & freshness semantics (server-authoritative, single source)

- `status` is ONLY `active` or `revoked` — network conditions never mutate it.
- ONLINE ⇔ `status=active` AND `now − last_seen_at ≤ MOBILE_DEVICE_STALE_MINUTES` (default 2, config).
- STALE/OFFLINE ⇔ `status=active` AND older/never seen — display only.
- All timestamps are UTC internally; the web renders them with
  `toLocaleString()`, the threshold arrives from the API response (no
  duplicated constants).

## 401 vs 403 (the load-bearing distinction)

| Response | Meaning | Android behavior |
|---|---|---|
| **401** | User session invalid/expired (device fine) | Clear token, KEEP pairing → Login |
| **403 "Device revoked"** | The device itself was disabled | Clear token, KEEP pairing until explicit user action → DEVICE ACCESS REVOKED screen → [RETURN TO CONNECT] → local unpair + FRESH installation identity + new QR |

Revocation is enforced per-request inside `get_current_user`: a session
bound to a revoked device is deleted and every call fails 403 — a stale
token on a revoked device is dead even if the device never learns about
the revocation.

## Device limit

`MOBILE_MAX_ACTIVE_DEVICES` (default **0 = unlimited**; the architecture
targets 20+ devices with no artificial cap). If > 0, PAIRING rejects new
devices at the limit (403 `device limit reached`); only ACTIVE devices
count — revoked devices never consume capacity. Enforced server-side at
pairing; tests cover the configured case and the unlimited default.

## Re-pairing policy after revocation

A revoked `device_id` is permanently rejected at pairing (`device_revoked`
failure). Re-pairing = the operator issues a NEW QR **and** the app
generates a FRESH installation identity (local identity reset on
"return to connect"). This is explicit, auditable (`DEVICE_PAIRED` for the
new row, `PAIRING_FAILED device_revoked` for any attempt to reuse the old
id), and can never silently bypass revocation.

## Scale

25-device automated test: create 25 devices + sessions → list all →
revoke exactly one → its session dies (401/403) while the other 24
sessions remain fully valid. Listing is a single indexed paginated query
(no N+1, no secrets).

## Audit events

`DEVICE_REVOKED` (actor = revoking developer), `PAIRING_FAILED … device_limit_reached` /
`device_revoked`. No tokens, hashes, or passwords are ever recorded.
