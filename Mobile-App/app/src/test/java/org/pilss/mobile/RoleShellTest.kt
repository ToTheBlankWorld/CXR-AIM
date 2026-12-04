package org.pilss.mobile

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.pilss.mobile.core.authorization.Capability
import org.pilss.mobile.core.authorization.RoleCapabilities
import org.pilss.mobile.core.common.PilssError
import org.pilss.mobile.core.common.PilssErrorKind
import org.pilss.mobile.core.model.UserRole
import org.pilss.mobile.core.network.WorkstationAddress
import org.pilss.mobile.domain.auth.AuthManager
import org.pilss.mobile.domain.auth.AuthState

// ---------------------------------------------------------------------------
// Capability mapping (navigation/UX only — backend enforces security)
// ---------------------------------------------------------------------------

class RoleCapabilitiesTest {

    @Test
    fun `every real role gets the authenticated base shell`() {
        UserRole.entries.forEach { role ->
            val caps = RoleCapabilities.capabilitiesFor(role)
            assertTrue(Capability.VIEW_LIVE_SESSION in caps)
            assertTrue(Capability.VIEW_PROFILE in caps)
            assertTrue(Capability.VIEW_SETTINGS in caps)
        }
    }

    @Test
    fun `device management is developer-only`() {
        assertTrue(Capability.VIEW_DEVICES in RoleCapabilities.capabilitiesFor(UserRole.DEVELOPER))
        UserRole.entries.filter { it != UserRole.DEVELOPER }.forEach { role ->
            assertFalse(
                "role $role must not see devices",
                Capability.VIEW_DEVICES in RoleCapabilities.capabilitiesFor(role)
            )
        }
    }

    @Test
    fun `technician tools are technician-only`() {
        assertTrue(
            Capability.VIEW_TECHNICIAN_TOOLS in RoleCapabilities.capabilitiesFor(UserRole.TECHNICIAN)
        )
        assertFalse(
            Capability.VIEW_TECHNICIAN_TOOLS in RoleCapabilities.capabilitiesFor(UserRole.SHOOTER)
        )
        assertFalse(
            Capability.VIEW_TECHNICIAN_TOOLS in RoleCapabilities.capabilitiesFor(UserRole.DEVELOPER)
        )
    }

    @Test
    fun `unknown or missing role is restricted - never elevated`() {
        val caps = RoleCapabilities.capabilitiesFor(null)
        assertFalse(Capability.VIEW_DEVICES in caps)
        assertFalse(Capability.VIEW_TECHNICIAN_TOOLS in caps)
        // Restricted users still get the honest base shell (server decides).
        assertTrue(Capability.VIEW_LIVE_SESSION in caps)
    }

    @Test
    fun `hasCapability handles unknown roles defensively`() {
        assertTrue(RoleCapabilities.hasCapability(UserRole.SHOOTER, Capability.VIEW_PROFILE))
        assertFalse(RoleCapabilities.hasCapability(null, Capability.VIEW_DEVICES))
    }

    @Test
    fun `audit log capability is developer-only - stage 9`() {
        assertTrue(Capability.VIEW_AUDIT in RoleCapabilities.capabilitiesFor(UserRole.DEVELOPER))
        UserRole.entries.filter { it != UserRole.DEVELOPER }.forEach { role ->
            assertFalse(
                "role ${'$'}role must not see audit",
                Capability.VIEW_AUDIT in RoleCapabilities.capabilitiesFor(role)
            )
        }
        assertFalse(Capability.VIEW_AUDIT in RoleCapabilities.capabilitiesFor(null))
    }

    @Test
    fun `stage 9 tab sets per role match capabilities`() {
        // shooter/instructor: base + history; technician: base + tools;
        // developer: base + devices + audit. Derivation is the shell's
        // single source of navigation truth.
        fun tabsFor(role: UserRole?): Int {
            val caps = RoleCapabilities.capabilitiesFor(role)
            var n = 4 // HOME, LIVE, PROFILE, SETTINGS
            if (role == UserRole.SHOOTER || role == UserRole.INSTRUCTOR) n += 1 // HISTORY
            if (Capability.VIEW_TECHNICIAN_TOOLS in caps) n += 1
            if (Capability.VIEW_DEVICES in caps) n += 1
            if (Capability.VIEW_AUDIT in caps) n += 1
            return n
        }
        assertEquals(5, tabsFor(UserRole.SHOOTER))
        assertEquals(5, tabsFor(UserRole.INSTRUCTOR))
        assertEquals(5, tabsFor(UserRole.TECHNICIAN))
        assertEquals(6, tabsFor(UserRole.DEVELOPER))
        assertEquals(4, tabsFor(null)) // restricted: no role extras
    }
}

// ---------------------------------------------------------------------------
// Profile refresh (authoritative /auth/me semantics)
// ---------------------------------------------------------------------------

@OptIn(ExperimentalCoroutinesApi::class)
class ProfileRefreshTest {

    private class RefreshFakeAuthRepository : org.pilss.mobile.data.repository.AuthRepository {
        var meOutcome: org.pilss.mobile.core.common.PilssResult<org.pilss.mobile.data.dto.AuthUserResponse> =
            org.pilss.mobile.core.common.PilssResult.Success(
                org.pilss.mobile.data.dto.AuthUserResponse("u1", "user_a", "shooter", true)
            )
        var meCalls = 0

        override suspend fun login(
            address: WorkstationAddress,
            request: org.pilss.mobile.data.dto.MobileLoginRequest
        ): org.pilss.mobile.core.common.PilssResult<org.pilss.mobile.data.dto.MobileLoginResponse> =
            org.pilss.mobile.core.common.PilssResult.Success(
                org.pilss.mobile.data.dto.MobileLoginResponse(
                    authenticated = true,
                    accessToken = "token-0123456789",
                    user = org.pilss.mobile.data.dto.AuthUserResponse("u1", "user_a", "shooter", true)
                )
            )

        override suspend fun me(address: WorkstationAddress): org.pilss.mobile.core.common.PilssResult<org.pilss.mobile.data.dto.AuthUserResponse> {
            meCalls += 1
            return meOutcome
        }

        override suspend fun manualLogin(
            address: WorkstationAddress,
            request: org.pilss.mobile.data.dto.MobileManualLoginRequest
        ): org.pilss.mobile.core.common.PilssResult<org.pilss.mobile.data.dto.MobileLoginResponse> =
            org.pilss.mobile.core.common.PilssResult.Success(
                org.pilss.mobile.data.dto.MobileLoginResponse(
                    authenticated = true,
                    accessToken = "token-0123456789",
                    user = org.pilss.mobile.data.dto.AuthUserResponse("u1", "user_a", "shooter", true)
                )
            )

        override suspend fun logout(address: WorkstationAddress): org.pilss.mobile.core.common.PilssResult<Unit> =
            org.pilss.mobile.core.common.PilssResult.Success(Unit)

        override suspend fun heartbeat(
            address: WorkstationAddress,
            request: org.pilss.mobile.data.dto.MobileHeartbeatRequest
        ): org.pilss.mobile.core.common.PilssResult<org.pilss.mobile.data.dto.MobileHeartbeatResponse> =
            org.pilss.mobile.core.common.PilssResult.Failure(PilssError(PilssErrorKind.UNKNOWN))
    }

    private class AlwaysPairedStore : org.pilss.mobile.data.local.PairingStore {
        var cleared = false
        override fun loadPaired() = org.pilss.mobile.data.local.PairedWorkstation(
            "192.168.1.105", 8000, "dev-1", 0L, 1
        )

        override fun savePaired(paired: org.pilss.mobile.data.local.PairedWorkstation) = Unit
        override fun clearPaired() {
            cleared = true
        }

        override fun loadLastConsumedPairingId(): String? = null
        override fun saveLastConsumedPairingId(pairingId: String) = Unit
    }

    private class RefreshFakeSecureStore : org.pilss.mobile.data.local.SecureSessionStore {
        var token: String? = "stored-token"
        override fun saveToken(token: String) {
            this.token = token
        }

        override fun loadToken(): String? = token
        override fun clearToken() {
            token = null
        }
    }

    @Test
    fun `profile refresh reflects a server-side role change`() = runTest {
        val repo = RefreshFakeAuthRepository()
        val authManager = AuthManager(repo, RefreshFakeSecureStore(), AlwaysPairedStore(), CoroutineScope(UnconfinedTestDispatcher()))
        authManager.login("user_a", "pw123456")
        assertEquals(UserRole.SHOOTER, authManager.user.value?.role)

        // The operator changed the role server-side.
        repo.meOutcome = org.pilss.mobile.core.common.PilssResult.Success(
            org.pilss.mobile.data.dto.AuthUserResponse("u1", "user_a", "developer", true)
        )
        authManager.refreshCurrentUser()

        assertEquals(UserRole.DEVELOPER, authManager.user.value?.role)
        assertEquals(1, repo.meCalls)
    }

    @Test
    fun `refresh on 401 expires the session and keeps pairing`() = runTest {
        val pairing = AlwaysPairedStore()
        val store = RefreshFakeSecureStore()
        val repo = RefreshFakeAuthRepository()
        repo.meOutcome = org.pilss.mobile.core.common.PilssResult.Failure(PilssError(PilssErrorKind.UNAUTHORIZED))
        val authManager = AuthManager(repo, store, pairing, CoroutineScope(UnconfinedTestDispatcher()))
        authManager.login("user_a", "pw123456")

        authManager.refreshCurrentUser()

        assertEquals(AuthState.SESSION_EXPIRED, authManager.state.value)
        assertNull(store.token)
        assertFalse(pairing.cleared) // pairing survives 401
    }

    @Test
    fun `refresh on device revocation enters DEVICE_REVOKED`() = runTest {
        val repo = RefreshFakeAuthRepository()
        repo.meOutcome = org.pilss.mobile.core.common.PilssResult.Failure(PilssError(PilssErrorKind.DEVICE_REVOKED))
        val authManager = AuthManager(repo, RefreshFakeSecureStore(), AlwaysPairedStore(), CoroutineScope(UnconfinedTestDispatcher()))
        authManager.login("user_a", "pw123456")

        authManager.refreshCurrentUser()

        assertEquals(AuthState.DEVICE_REVOKED, authManager.state.value)
    }

    @Test
    fun `refresh with network failure keeps the current user`() = runTest {
        val store = RefreshFakeSecureStore()
        val repo = RefreshFakeAuthRepository()
        repo.meOutcome = org.pilss.mobile.core.common.PilssResult.Failure(PilssError(PilssErrorKind.CONNECTION_TIMEOUT))
        val authManager = AuthManager(repo, store, AlwaysPairedStore(), CoroutineScope(UnconfinedTestDispatcher()))
        authManager.login("user_a", "pw123456")

        authManager.refreshCurrentUser()

        assertEquals(AuthState.AUTHENTICATED, authManager.state.value)
        assertEquals("user_a", authManager.user.value?.username)
        assertNotNull(store.token)
    }

    private fun assertNotNull(any: Any?) {
        org.junit.Assert.assertNotNull(any)
    }
}
