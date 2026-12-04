# PILSS Mobile Documentation

This directory contains the architecture and planning documents for the native
Android (PILSS Mobile) client. Stage 0 established these documents; they are
the authoritative reference for all later mobile stages.

| Document | Purpose |
|---|---|
| [ARCHITECTURE.md](ARCHITECTURE.md) | Product scope, runtime architecture, LAN-only constraints, mobile vs backend responsibilities, auth/pairing/device/REST/WebSocket architecture, 20+ device design, Android stack and project structure, role-based navigation, UI principles |
| [API_CONTRACT.md](API_CONTRACT.md) | Existing backend endpoints that mobile will reuse (verified against code) and the new endpoints that are **planned but not implemented** |
| [DEVICE_LIFECYCLE.md](DEVICE_LIFECYCLE.md) | Device states (UNPAIRED → PAIRED → AUTHENTICATED → …) and transitions (QR expiry, revocation, Wi-Fi loss, reinstall, lost device) |
| [SECURITY.md](SECURITY.md) | Trust boundaries, threat model, current security vs planned mobile security (clearly separated) |
| [ROADMAP.md](ROADMAP.md) | Stage 0–12 implementation roadmap |
| [AUDIT.md](AUDIT.md) | Stage 0 repository audit findings (git state, backend, auth, database, WebSocket, frontend, network, capacity, tests) |
| [ANDROID.md](ANDROID.md) | Stage 1 Android foundation: stack/versions, package ID, structure, build/test instructions, limitations |

## Ground rules (apply to every stage)

- The mobile app is a **client only**. The PILSS laptop (FastAPI + PostgreSQL +
  CV pipeline) remains the single authoritative system.
- The deployed system must operate with **no internet connection** — LAN only.
  No Firebase, no cloud auth, no CDN, no external APIs at runtime.
- The design target is **20+ concurrent Android devices** per workstation, with
  all limits configurable (never hardcoded).
- The backend is the **only** security boundary. Mobile UI state is a
  convenience, never an enforcement mechanism.
- The mobile app must never run CV/YOLO/AprilTag processing, never compute
  authoritative scores, and never touch PostgreSQL/SQLite or the backend
  filesystem directly.
