/**
 * Domain — QR pairing use cases (Stage 3): validate pairing payloads,
 * register the device, hold the device lifecycle per
 * docs/mobile/DEVICE_LIFECYCLE.md.
 */
package org.pilss.mobile.domain.pairing

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import org.pilss.mobile.core.common.PilssErrorKind
import org.pilss.mobile.core.common.PilssResult
import org.pilss.mobile.data.dto.PairingCompleteRequest
import org.pilss.mobile.data.local.DeviceIdentityStore
import org.pilss.mobile.data.local.PairingStore
import org.pilss.mobile.data.local.PairedWorkstation
import org.pilss.mobile.data.repository.PairingRepository
import org.pilss.mobile.ui.notify.AppNotice
import org.pilss.mobile.ui.notify.NoticeCategory
import org.pilss.mobile.ui.notify.NoticeSeverity

/** Outcome of one pairing attempt (UI maps these to fixed messages). */
enum class PairingAttempt {
    IDLE,
    IN_PROGRESS,
    PAIRED,
    QR_MALFORMED,
    QR_WRONG_TYPE,
    QR_UNSUPPORTED_VERSION,
    QR_INVALID_ENDPOINT,
    QR_EXPIRED,
    /** The scanned pairing_id was already consumed by this installation. */
    QR_ALREADY_USED,
    REJECTED_BY_SERVER,
    /** HTTP 403 from pairing/complete: the configured device limit. */
    DEVICE_LIMIT,
    /** HTTP 429/5xx: the workstation errored, try again later. */
    SERVER_ERROR,
    NETWORK_ERROR,
    TIMEOUT
}

/** Maps a transport failure kind onto a pairing attempt outcome. */
fun PilssErrorKind.toPairingAttempt(): PairingAttempt = when (this) {
    PilssErrorKind.CONNECTION_TIMEOUT -> PairingAttempt.TIMEOUT
    PilssErrorKind.NETWORK_UNREACHABLE -> PairingAttempt.NETWORK_ERROR
    PilssErrorKind.FORBIDDEN -> PairingAttempt.DEVICE_LIMIT
    PilssErrorKind.SERVER_UNAVAILABLE -> PairingAttempt.SERVER_ERROR
    else -> PairingAttempt.REJECTED_BY_SERVER
}

/**
 * Orchestrates the QR pairing flow: parse → validate → complete → persist.
 * Instance-safe (no global state); the manager holds only this device's
 * observable pairing state. The raw QR payload (which contains the one-time
 * token) is used exactly once here and never persisted.
 */
class PairingManager(
    private val pairingRepository: PairingRepository,
    private val pairingStore: PairingStore,
    private val deviceIdentityStore: DeviceIdentityStore,
    private val scope: CoroutineScope = CoroutineScope(SupervisorJob() + Dispatchers.IO),
    /**
     * Fired exactly once per terminal pairing outcome (paired, rejected,
     * already-used). Null in unit tests; the container wires the app
     * notification center. Parse-level QR failures stay silent here (they
     * fire continuously while aiming the camera); the screens render them.
     */
    private val onNotice: ((AppNotice) -> Unit)? = null
) {
    private val _paired = MutableStateFlow(pairingStore.loadPaired())
    val paired: StateFlow<PairedWorkstation?> = _paired.asStateFlow()

    private val _attempt = MutableStateFlow(PairingAttempt.IDLE)
    val attempt: StateFlow<PairingAttempt> = _attempt.asStateFlow()

    /**
     * Runs the full pairing flow for a scanned [rawQrPayload]. The device
     * id comes from [DeviceIdentityStore] (local installation UUID); the
     * pairing token stays inside the request and is never stored.
     */
    fun pairFromQr(rawQrPayload: String) {
        scope.launch {
            _attempt.value = PairingAttempt.IN_PROGRESS

            val validation = parsePairingQr(rawQrPayload, nowMs = System.currentTimeMillis())
            val qr = when (validation) {
                is PairingQrValidation.Invalid -> {
                    _attempt.value = when (validation.error) {
                        PairingQrError.MALFORMED -> PairingAttempt.QR_MALFORMED
                        PairingQrError.WRONG_TYPE -> PairingAttempt.QR_WRONG_TYPE
                        PairingQrError.UNSUPPORTED_VERSION -> PairingAttempt.QR_UNSUPPORTED_VERSION
                        PairingQrError.INVALID_ENDPOINT -> PairingAttempt.QR_INVALID_ENDPOINT
                        PairingQrError.EXPIRED -> PairingAttempt.QR_EXPIRED
                    }
                    return@launch
                }
                is PairingQrValidation.Valid -> validation
            }

            // Replay guard: a consumed one-time session can never be reused.
            // Report locally — the server would reject it identically.
            val lastConsumed = pairingStore.loadLastConsumedPairingId()
            if (lastConsumed != null && qr.payload.pairingId == lastConsumed) {
                _attempt.value = PairingAttempt.QR_ALREADY_USED
                onNotice?.invoke(
                    AppNotice(
                        id = 0L,
                        severity = NoticeSeverity.WARNING,
                        title = "Pairing code already used",
                        message = "Generate a new code.",
                        category = NoticeCategory.LOGIN_SECURITY
                    )
                )
                return@launch
            }

            val request = PairingCompleteRequest(
                pairingId = qr.payload.pairingId,
                pairingToken = qr.payload.pairingToken,
                deviceId = deviceIdentityStore.getOrCreateDeviceId(),
                platform = "android",
                appVersion = null,
                protocolVersion = qr.payload.protocolVersion
            )

            when (val result = pairingRepository.complete(qr.address, request)) {
                is PilssResult.Success -> {
                    val paired = PairedWorkstation(
                        host = qr.address.host,
                        port = qr.address.port,
                        deviceId = result.data.deviceId,
                        pairedAtEpochMs = System.currentTimeMillis(),
                        protocolVersion = result.data.protocolVersion
                    )
                    pairingStore.savePaired(paired)
                    pairingStore.saveLastConsumedPairingId(qr.payload.pairingId)
                    _paired.value = paired
                    _attempt.value = PairingAttempt.PAIRED
                    onNotice?.invoke(
                        AppNotice(
                            id = 0L,
                            severity = NoticeSeverity.SUCCESS,
                            title = "TARIS workstation paired",
                            message = "This device is now registered.",
                            category = NoticeCategory.LOGIN_SECURITY
                        )
                    )
                }
                is PilssResult.Failure -> {
                    val attempt = result.error.kind.toPairingAttempt()
                    _attempt.value = attempt
                    when (attempt) {
                        PairingAttempt.REJECTED_BY_SERVER -> onNotice?.invoke(
                            AppNotice(
                                id = 0L,
                                severity = NoticeSeverity.ERROR,
                                title = "Pairing rejected",
                                message = "Device identity was revoked.",
                                category = NoticeCategory.LOGIN_SECURITY
                            )
                        )
                        PairingAttempt.QR_ALREADY_USED -> onNotice?.invoke(
                            AppNotice(
                                id = 0L,
                                severity = NoticeSeverity.WARNING,
                                title = "Pairing code already used",
                                message = "Generate a new code.",
                                category = NoticeCategory.LOGIN_SECURITY
                            )
                        )
                        else -> Unit
                    }
                }
                PilssResult.Loading -> Unit
            }
        }
    }

    /**
     * Clears the local pairing state (explicit user action). When
     * [resetIdentity] is set (revocation flow), the installation identity
     * is regenerated as well — a revoked device_id can never pair again,
     * so returning to connect after revocation starts a fresh identity.
     */
    fun unpair(resetIdentity: Boolean = false) {
        pairingStore.clearPaired()
        if (resetIdentity) {
            deviceIdentityStore.reset()
        }
        _paired.value = null
        _attempt.value = PairingAttempt.IDLE
    }

    /** Resets the last attempt outcome (e.g. after showing feedback). */
    fun resetAttempt() {
        _attempt.value = PairingAttempt.IDLE
    }
}
