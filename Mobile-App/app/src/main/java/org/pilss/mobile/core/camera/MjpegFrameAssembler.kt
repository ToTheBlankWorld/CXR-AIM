package org.pilss.mobile.core.camera

/**
 * Stage 11 — MJPEG multipart frame assembler.
 *
 * Pure, testable byte-stream parser for the workstation's
 * `multipart/x-mixed-replace; boundary=frame` camera stream. Feed network
 * chunks of any size; complete JPEG frames (SOI..EOI inclusive) are emitted
 * as they become available. Handles:
 *  - frames split across reads
 *  - multiple frames per read
 *  - multipart boundaries + Content-Type/Content-Length headers (skipped
 *    naturally by SOI/EOI scanning)
 *  - partial/malformed data (dropped safely, bounded buffer)
 *
 * Every [feed] call makes forward progress — no infinite loops.
 * The assembler is stateful and NOT thread-safe — feed from one coroutine.
 * Bounded memory: the buffer never exceeds [maxBufferBytes] (corrupted
 * streams are dropped and counted).
 */
class MjpegFrameAssembler(private val maxBufferBytes: Int = 2 * 1024 * 1024) {

    private val buffer = ArrayDeque<Byte>()
    private var overflowDrops = 0

    /** Feeds a raw network chunk; returns all complete JPEG frames found. */
    fun feed(chunk: ByteArray): List<ByteArray> {
        for (b in chunk) buffer.addLast(b)
        val frames = mutableListOf<ByteArray>()
        while (true) {
            when (val step = step()) {
                is Step.Frame -> frames.add(step.bytes)
                Step.Discarded -> continue // progress made; keep scanning
                Step.NeedMore -> break     // wait for more network data
            }
        }
        if (buffer.size > maxBufferBytes) {
            buffer.clear()
            overflowDrops += 1
        }
        return frames
    }

    fun drops(): Int = overflowDrops

    private sealed interface Step {
        data class Frame(val bytes: ByteArray) : Step
        data object Discarded : Step
        data object NeedMore : Step
    }

    /** One extraction step. Every outcome makes progress. */
    private fun step(): Step {
        val bytes = ByteArray(buffer.size)
        buffer.forEachIndexed { i, b -> bytes[i] = b }

        val soi = indexOfSoi(bytes)
        if (soi == null) {
            // No frame start anywhere: everything buffered is garbage/headers.
            // Keep the last byte only (a split SOI could end there) and wait.
            keepOnlyLastByte()
            return Step.NeedMore
        }
        if (soi > 0) {
            // Discard boundary/header bytes before the frame start.
            repeat(soi) { buffer.removeFirst() }
            return Step.Discarded
        }
        // SOI at index 0: wait for the matching EOI.
        val eoi = findEoi(bytes)
        if (eoi < 0) return Step.NeedMore // frame still arriving

        val frame = bytes.copyOfRange(0, eoi + 2)
        repeat(eoi + 2) { buffer.removeFirst() }
        return Step.Frame(frame)
    }

    private fun keepOnlyLastByte() {
        if (buffer.size > 1) {
            val last = buffer.last()
            buffer.clear()
            buffer.addLast(last)
        }
    }

    /** Finds the JPEG SOI marker (FF D8); null when absent. */
    private fun indexOfSoi(bytes: ByteArray): Int? {
        for (i in 0 until bytes.size - 1) {
            if (bytes[i] == 0xFF.toByte() && bytes[i + 1] == 0xD8.toByte()) return i
        }
        return null
    }

    /** Finds the JPEG EOI marker (FF D9); -1 when absent. */
    private fun findEoi(bytes: ByteArray): Int {
        if (bytes.size < 2) return -1
        for (i in 1 until bytes.size - 1) {
            if (bytes[i] == 0xFF.toByte() && bytes[i + 1] == 0xD9.toByte()) return i
        }
        return -1
    }
}
