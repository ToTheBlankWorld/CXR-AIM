# PILSS Mobile — Device Lifecycle

Status: Stage 0 — design document. States marked *(future)* require later
stages' endpoints. **UNPAIRED → PAIRING → PAIRED is now implemented
(Stage 3)**: the local PairingStore holds host/port/device-id/protocol
(never the pairing token); re-opening the app resumes PAIRED and verifies
reachability via the health endpoint; explicit UNPAIR clears local state.
AUTHENTICATED and beyond arrive with Stage 4 (see API_CONTRACT.md).

## State machine

```
 UNPAIRED ──scan QR──> PAIRING ──server validates──> PAIRED
     ^                    │ expired / invalid / reused          │
     │                    v                                     │ login
     │                UNPAIRED                                  v
     │                                                  AUTHENTICATED
     │                    logout                              │
     │                  ┌─────────────────────────────────────┤
     │                  v                                     v
     │              UNPAIRED <──revoked── ACTIVE ⇄ IDLE
     │                                          │
     │                                          │ connection lost
     │                                          v
     │                                    RECONNECTING
     │                                          │ recovered / exhausted
     │                                          └──> ACTIVE (resync) or IDLE
```

## States

| State | Meaning | Stored locally |
|---|---|---|
| UNPAIRED | No workstation binding. App shows CONNECT / SCAN QR. | nothing |
| PAIRING *(future)* | QR scanned; exchanging pairing token with `/mobile/pairing/claim` + registering. | nothing yet |
| PAIRED *(future)* | Device registered as `MobileDevice` with a device secret in Keystore. No user logged in. | host:port, device identity |
| AUTHENTICATED | A user session is valid (24 h token stored in Keystore-backed storage). | token, user profile |
| ACTIVE | Authenticated AND connected (REST reachable, WS subscribed to active session). | — |
| IDLE | Authenticated but not streaming (app backgrounded, no active session). | — |
| RECONNECTING | Connection lost; backoff reconnection in progress, UI shows honest status. | — |
| REVOKED | Server rejected the device (revoked/deleted) or the account (deactivated). | — |

## Transitions and scenarios

### QR expiration
- Pairing QRs *(future)* carry `expires_at` (short-lived, e.g. 2–5 minutes)
  and are **one-time-use**. If expired: QR screen on the web must be
  regenerated; mobile returns to UNPAIRED with an explanatory message.
- Replayed/already-claimed pairing tokens are rejected server-side
  (`used_at` set), keeping the device in UNPAIRED.

### Session expiration
- Auth sessions have a fixed 24 h TTL (`AUTH_SESSION_TTL_HOURS`, backend
  config). On any 401: token is wiped, app moves AUTHENTICATED → PAIRED
  (device binding kept), user must log in again. Sessions are not refreshed
  today; re-login is the renewal path.

### Logout
- `POST /auth/logout` invalidates the server session; local token cleared;
  AUTHENTICATED → PAIRED. Device pairing is **retained** across logouts —
  pairing belongs to the device, login belongs to the user.

### Device revocation *(future)*
- Developer deletes/revokes a `MobileDevice` server-side: device secret and
  binding are wiped on next contact (401/403 with revocation semantics), and
  the app returns to UNPAIRED. Server-side revocation is authoritative; the
  device cannot self-preserve access.

### Server restart
- REST/WS drop; device enters RECONNECTING. Auth sessions live in
  PostgreSQL/SQLite, so after restart the token remains valid — reconnect +
  resync, no re-login needed. (Exception: SQLite-fallback mode after running
  on PostgreSQL means previously issued sessions are not in the fallback DB —
  re-login will be required. Stage 2 must document this operational nuance.)

### Wi-Fi loss
- Device enters RECONNECTING with exponential backoff + jitter
  (1 s → 30 s cap). ConnectivityManager transitions are observed to pause
  backoff while the network is down. On recovery: WS re-subscribe + full REST
  resync (`GET /sessions/{id}/shots`, `/statistics`) because WebSocket is
  notify-only and events may have been missed. UI never fabricates data while
  offline.

### Reinstall (app data cleared)
- All local secrets (device secret, auth token) are gone → device is UNPAIRED.
  The server-side `MobileDevice` row *(future)* remains; Stage 5 must define
  whether re-pairing reuses/rotates the row (proposal: last-seen update +
  stale-device cleanup job, configurable retention).

### Lost device
- Remediation is server-side: deactivate the user account (kills sessions on
  next use) and/or revoke the device *(future)*. Both are developer actions
  today via `/admin/*` (account deactivation exists; device revocation is
  planned).

### Stale device cleanup *(future)*
- Devices with `last_seen_at` older than a configurable threshold are flagged
  for cleanup; a configurable cap on devices per user and total devices
  prevents unbounded growth. Limits are `Settings` values, never hardcoded.

## Local storage rules (all states)

- Auth token, device secret: Android Keystore-backed encryption only.
- Cached dashboards/history: non-authoritative display cache; always
  replaceable via REST resync; never used for decisions the server should
  make.
- Nothing on the device is treated as authoritative application data.
