package org.pilss.mobile.core.authorization

import org.pilss.mobile.core.model.UserRole

/**
 * Capabilities the Stage 7 shell can navigate by. This mapping is a
 * UX/NAVIGATION convenience ONLY — the backend authorization layer
 * (require_developer, device revocation, per-endpoint checks) remains the
 * real security boundary. Nothing here grants access; it only decides what
 * the shell shows.
 */
enum class Capability {
    VIEW_LIVE_SESSION,
    VIEW_UNIT_MANAGEMENT,
    VIEW_PROFILE,
    VIEW_SETTINGS,
    VIEW_DEVICES,
    VIEW_AUDIT,
    VIEW_TECHNICIAN_TOOLS
}

object RoleCapabilities {

    /** Every authenticated role (with a resolvable profile) gets the base
     *  shell: live sessions, profile, settings. */
    private val BASE = setOf(
        Capability.VIEW_LIVE_SESSION,
        Capability.VIEW_PROFILE,
        Capability.VIEW_SETTINGS
    )

    /**
     * Capability set per backend role. An UNKNOWN/unresolvable role
     * (null from UserRole.fromRaw) deliberately gets the RESTRICTED base
     * set — never developer abilities — and cannot gain access client-side
     * even if the backend role were changed, because all privileged
     * endpoints are enforced server-side.
     */
    fun capabilitiesFor(role: UserRole?): Set<Capability> = when (role) {
        UserRole.SHOOTER -> BASE
        UserRole.INSTRUCTOR -> BASE + Capability.VIEW_UNIT_MANAGEMENT
        UserRole.TECHNICIAN -> BASE + Capability.VIEW_TECHNICIAN_TOOLS
        UserRole.DEVELOPER -> BASE + setOf(
            Capability.VIEW_DEVICES,
            Capability.VIEW_AUDIT,
            Capability.VIEW_UNIT_MANAGEMENT
        )
        null -> BASE // unknown role: restricted (base shell only)
    }

    fun hasCapability(role: UserRole?, capability: Capability): Boolean =
        capability in capabilitiesFor(role)
}
