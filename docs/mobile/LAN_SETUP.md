# PILSS Mobile — LAN Setup & Workstation Reachability (Stage 2)

Status: **IMPLEMENTED — STAGE 2** (health endpoint + Android connection
layer). QR pairing (Stage 3) and authentication (Stage 4) are NOT part of
this document's flow yet.

## 1. Network topology

```
Android device(s)  (Wi-Fi client, e.g. 192.168.1.50)
        |
   Local Wi-Fi / LAN  (same subnet as the laptop)
        |
PILSS laptop (e.g. 192.168.1.105)
        |-- FastAPI   :8000   <-- the ONLY port the mobile app talks to
        |-- Next.js   :3000   (web frontend; NOT needed by the mobile app)
        '-- PostgreSQL :5434   (docker; NEVER exposed to clients)
```

Any private range works: `192.168.x.x`, `10.x.x.x`, `172.16.x.x–172.31.x.x`.
No subnet is hardcoded anywhere in the mobile app; the address is entered
(or, later, QR-paired) per workstation.

## 2. FastAPI port and bind address

- Bind host/port are configured via `BACKEND_HOST` / `BACKEND_PORT`
  (environment or `backend/.env`), consumed by `backend/app/core/config.py`
  and applied by `backend/run.py`.
- Defaults: `BACKEND_HOST=0.0.0.0` (all interfaces), `BACKEND_PORT=8000` —
  identical to the pre-Stage-2 behavior, so `python start_platform.py`,
  localhost development, and the web frontend keep working unchanged.
- To run on a specific address: set `BACKEND_HOST=192.168.1.105` (or keep
  `0.0.0.0`) and `BACKEND_PORT=8000` in `backend/.env`, then start as usual.

## 3. LAN address discovery (laptop side)

`start_platform.py` already detects a usable LAN address (prefers
`192.168.x.x`, skips loopback, considers every interface — Wi-Fi or
Ethernet) and prints it at startup:

```
[LAUNCHER] Other devices on network:  http://192.168.1.105:3000
```

The backend port for mobile is the same host's port 8000 (or the configured
`BACKEND_PORT`). No second discovery mechanism was introduced; Stage 3's QR
will simply encode this address.

## 4. Windows Firewall requirement

Android devices must be able to reach the FastAPI port (default 8000) on
the laptop. If the network is marked "Private" and the app works locally
but not from the phone, create ONE narrowly scoped inbound rule (run
PowerShell as Administrator):

```powershell
New-NetFirewallRule -DisplayName "PILSS FastAPI (LAN, private)" `
  -Direction Inbound -Action Allow -Protocol TCP -LocalPort 8000 `
  -Profile Private -RemoteAddress LocalSubnet
```

This allows only TCP 8000, only from the local subnet, only on the Private
profile. Do **not** disable the firewall, do **not** use
"allow all programs", and do **not** open the rule to Public profiles. If
you use a different port, substitute it. (Creating/altering firewall rules
is an explicit operator action — the PILSS project never changes firewall
state by itself.)

## 5. Verifying port reachability

On the laptop (PowerShell): `Test-NetConnection -ComputerName localhost -Port 8000`
and open `http://<laptop-ip>:8000/api/v1/mobile/health` in a local browser —
it must return JSON (see §7).

From another LAN machine or the phone's browser:
`http://<laptop-ip>:8000/api/v1/mobile/health`. Seeing the JSON there means
routing + firewall are fine before even opening the mobile app.

## 6. Testing from the Android device (Stage 2 flow)

1. Phone and laptop on the same Wi-Fi/LAN.
2. Start the backend (`python start_platform.py`, or
   `backend/run.py`).
3. In the app: **CONNECT TO PILSS** → enter the laptop IP (e.g.
   `192.168.1.105`) and port `8000` → **TEST CONNECTION**.
4. Expected: `Checking PILSS workstation…` → `PILSS WORKSTATION FOUND`,
   Server `192.168.1.105:8000`, Status `ONLINE`, connection dot green
   (color + label).
5. The app remembers the last host/port (non-secret config only).

## 7. The health endpoint (contract)

`GET /api/v1/mobile/health` — unauthenticated, stateless, cache-free:

```json
{"service":"PILSS","status":"online","version":"0.1.0","protocol_version":1}
```

It returns exactly these four fields — no configuration, paths, database
details, or user data. Because it is stateless it scales to any number of
concurrent probing devices (20+ device requirement).

## 8. Troubleshooting connection failure

The app's failure card lists likely causes (never "disable the firewall"):

| Symptom | Check |
|---|---|
| `The workstation did not respond in time.` | Laptop asleep? Wi-Fi isolation (AP/client isolation) enabled on the router? |
| `Unable to reach PILSS workstation.` | Wrong IP; backend not running; firewall rule missing (§4); phone on mobile data instead of Wi-Fi. |
| `That address is not responding as a PILSS workstation.` | Right host, wrong service on that port (the identity check rejected it) — verify the port points at FastAPI. |
| `The workstation returned an error.` | Backend error — check the laptop's backend log output. |

Useful diagnostics: ping the laptop from the phone's LAN; open the health
URL in the phone's browser; verify the backend prints its address at
startup; confirm the phone's Wi-Fi has no "client isolation".

## 9. Offline (no-Internet) operation

The runtime path is `phone → LAN → laptop → FastAPI` only. No DNS, cloud,
or internet service is consulted: the app addresses the workstation by raw
IP/hostname, OkHttp performs no external lookups, and the backend serves
everything locally. Disconnecting the router's WAN uplink does not affect
the connection test. (Dev-time dependency downloads — Gradle, pip — are a
separate, development-only concern.)

## 10. Isolation guarantees

- **PostgreSQL (5434) is never reachable from mobile.** The Android app has
  no database driver, no socket code targeting it, and the LAN setup must
  not port-forward or firewall-open 5434. The only documented inbound rule
  is FastAPI's (§4). All data access goes through FastAPI endpoints.
- Frontend port 3000 is not required by the mobile client — it serves the
  browser dashboard only. The mobile app talks to FastAPI directly.
- Android never touches the filesystem, CV engine, camera internals, or
  Python modules of the laptop; FastAPI is the sole boundary.
