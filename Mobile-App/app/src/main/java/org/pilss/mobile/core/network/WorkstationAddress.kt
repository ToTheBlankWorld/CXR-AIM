package org.pilss.mobile.core.network

/**
 * The workstation address a Stage 2 user types in manually (QR pairing
 * replaces this entry flow in Stage 3 — the type itself stays).
 *
 * Pure value type with validation: no Android framework dependencies, so
 * the rules are unit-testable on the JVM.
 */
data class WorkstationAddress(val host: String, val port: Int) {

    /** `host:port` for display, e.g. `192.168.1.105:8000`. */
    val hostAndPort: String get() = "$host:$port"

    /** Retrofit/OkHttp base URL (must end with '/'). */
    val baseUrl: String get() = "http://$hostAndPort/"

    companion object {
        const val DEFAULT_PORT = 8000
        private const val MAX_HOST_LENGTH = 253

        /** Letters, digits, dots, hyphens — covers IPv4 and hostnames. */
        private val HOST_PATTERN = Regex("^[A-Za-z0-9.-]+$")

        /**
         * Cleans pasted input: strips an http(s):// scheme, any path,
         * whitespace and brackets. Returns null if nothing usable remains.
         */
        fun sanitizeHostInput(raw: String): String? {
            var host = raw.trim()
            host = host.removePrefix("http://").removePrefix("https://")
            host = host.substringBefore('/')
            host = host.substringBefore(':') // stray :port pasted with the host
            host = host.trim('[', ']')
            host = host.trim()
            return host.ifEmpty { null }
        }

        /** Null if valid, otherwise a human-readable reason. */
        fun validateHost(host: String): String? = when {
            host.isBlank() -> "Enter the workstation IP or hostname."
            host.length > MAX_HOST_LENGTH -> "Address is too long."
            !HOST_PATTERN.matches(host) -> "Use digits, letters, dots or hyphens only."
            host.endsWith("-") || host.endsWith(".") -> "Address cannot end with '$host.last()'."
            else -> null
        }

        /** Null if valid, otherwise a human-readable reason. */
        fun validatePort(port: Int): String? = when {
            port !in 1..65535 -> "Port must be between 1 and 65535."
            else -> null
        }

        /** Parses a port string; null signals "use the default". */
        fun parsePort(raw: String): Int? =
            raw.trim().ifEmpty { DEFAULT_PORT.toString() }.toIntOrNull()
    }
}
