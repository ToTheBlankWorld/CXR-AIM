/**
 * Domain — QR scanning bridge (Stage 3).
 */
package org.pilss.mobile.ui.scanner

import androidx.camera.core.ExperimentalGetImage
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.ImageProxy
import com.google.mlkit.vision.barcode.BarcodeScannerOptions
import com.google.mlkit.vision.barcode.BarcodeScanning
import com.google.mlkit.vision.barcode.common.Barcode
import com.google.mlkit.vision.common.InputImage

/**
 * CameraX analyzer feeding frames into the bundled (offline) ML Kit
 * QR scanner. Invokes [onQrScanned] at most once — the caller stops the
 * analysis after the first detected QR.
 */
class QrAnalyzer(
    private val onQrScanned: (String) -> Unit
) : ImageAnalysis.Analyzer {

    private val scanner = BarcodeScanning.getClient(
        BarcodeScannerOptions.Builder()
            .setBarcodeFormats(Barcode.FORMAT_QR_CODE)
            .build()
    )

    @Volatile
    private var delivered = false

    @androidx.annotation.OptIn(ExperimentalGetImage::class)
    override fun analyze(imageProxy: ImageProxy) {
        if (delivered) {
            imageProxy.close()
            return
        }
        val mediaImage = imageProxy.image
        if (mediaImage == null) {
            imageProxy.close()
            return
        }
        val input = InputImage.fromMediaImage(mediaImage, imageProxy.imageInfo.rotationDegrees)
        try {
            scanner.process(input)
                .addOnSuccessListener { barcodes ->
                    if (!delivered) {
                        barcodes.firstOrNull()?.rawValue?.let { raw ->
                            if (raw.isNotBlank()) {
                                delivered = true
                                onQrScanned(raw)
                            }
                        }
                    }
                }
                .addOnCompleteListener { imageProxy.close() }
        } catch (e: Exception) {
            // The scanner may have been closed during teardown; never leak
            // the frame or crash the analysis thread.
            imageProxy.close()
        }
    }

    fun stop() {
        scanner.close()
    }
}
