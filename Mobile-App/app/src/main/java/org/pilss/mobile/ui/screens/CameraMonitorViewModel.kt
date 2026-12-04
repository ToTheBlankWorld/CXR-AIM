package org.pilss.mobile.ui.screens

import android.graphics.BitmapFactory
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.pilss.mobile.core.camera.CameraStreamDataSource
import org.pilss.mobile.core.camera.CameraStreamState
import org.pilss.mobile.data.local.PairingStore

data class CameraMonitorUiState(
    val streamState: CameraStreamState = CameraStreamState.STOPPED,
    val latestFrame: ByteArray? = null,
    val decodedBitmap: android.graphics.Bitmap? = null
)

/**
 * Camera monitor ViewModel: bridges the bounded CameraStreamDataSource to
 * the UI, decoding only the LATEST frame off the main thread (frame dropping
 * by design — smooth preview, bounded memory, no frame history).
 */
class CameraMonitorViewModel(
    private val streamSource: CameraStreamDataSource
) : ViewModel() {

    private val decoded = MutableStateFlow<android.graphics.Bitmap?>(null)

    val uiState: StateFlow<CameraMonitorUiState> = combine(
        streamSource.state,
        streamSource.latestFrame,
        decoded
    ) { streamState, frame, bitmap ->
        CameraMonitorUiState(
            streamState = streamState,
            latestFrame = frame,
            decodedBitmap = bitmap
        )
    }.stateIn(viewModelScope, SharingStarted.Eagerly, CameraMonitorUiState())

    init {
        // Decode loop: replaces the previous bitmap each time a new frame
        // arrives (bounded retention — the old bitmap is garbage-collected).
        viewModelScope.launch {
            streamSource.latestFrame.collect { jpeg ->
                if (jpeg != null) {
                    val bmp = withContext(Dispatchers.IO) {
                        BitmapFactory.decodeByteArray(jpeg, 0, jpeg.size)
                    }
                    decoded.value = bmp
                } else {
                    decoded.value = null
                }
            }
        }
    }

    fun start() {
        streamSource.start()
    }

    fun stop() {
        streamSource.stop()
    }

    fun retry() {
        // stop()+start() with a fresh ladder — streamSource.start() alone
        // would no-op after the retry ladder exhausted (started == true).
        streamSource.retry()
    }

    override fun onCleared() {
        streamSource.stop() // display stops with the screen (lifecycle rule)
        super.onCleared()
    }
}
