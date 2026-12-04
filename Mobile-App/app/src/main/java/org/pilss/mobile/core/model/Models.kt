package org.pilss.mobile.core.model

/**
 * Roles that exist in the PILSS backend (backend/app/core/roles.py):
 * shooter, instructor, technician, developer. The raw strings match the
 * backend's `User.role` values exactly; the developer role is the
 * admin-equivalent. Resolution always comes from the server (/auth/me,
 * Stage 4) — the client never decides privileges.
 */
enum class UserRole(val raw: String) {
    SHOOTER("shooter"),
    INSTRUCTOR("instructor"),
    TECHNICIAN("technician"),
    DEVELOPER("developer");

    companion object {
        /** Maps a backend role string; returns null for unknown values. */
        fun fromRaw(raw: String): UserRole? = entries.firstOrNull { it.raw == raw }
    }
}

/**
 * Connection state for the LAN link to the workstation (Stage 2).
 * Transitions are deterministic: DISCONNECTED → CHECKING →
 * CONNECTED | TIMEOUT | UNREACHABLE | INVALID_SERVER | SERVER_ERROR.
 * CONNECTING/RECONNECTING are used by later stages' lifecycle-aware
 * reconnect logic. Checks are user-triggered in Stage 2 (no polling).
 */
enum class ConnectionState {
    DISCONNECTED,
    CHECKING,
    CONNECTING,
    CONNECTED,
    TIMEOUT,
    UNREACHABLE,
    INVALID_SERVER,
    SERVER_ERROR,
    RECONNECTING
}
