package org.pilss.mobile

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.pilss.mobile.core.camera.MjpegFrameAssembler
import org.pilss.mobile.data.dto.TargetDefinitionDto
import org.pilss.mobile.ui.components.TargetTransform

/**
 * Stage 11 tests: MJPEG stream assembly, the deterministic mm→canvas
 * coordinate transform, and tolerant geometry parsing.
 */
class MjpegFrameAssemblerTest {

    // Minimal valid JPEG markers (real files start FF D8 and end FF D9).
    private fun jpeg(payload: String = "X") =
        byteArrayOf(0xFF.toByte(), 0xD8.toByte()) +
            payload.toByteArray() +
            byteArrayOf(0xFF.toByte(), 0xD9.toByte())

    private fun multipartFrame(jpeg: ByteArray): ByteArray {
        val header = "--frame\r\nContent-Type: image/jpeg\r\nContent-Length: ${jpeg.size}\r\n\r\n".toByteArray()
        return header + jpeg + "\r\n".toByteArray()
    }

    @Test
    fun `single complete multipart frame is extracted`() {
        val jpeg = jpeg("frame1")
        val assembler = MjpegFrameAssembler()
        val frames = assembler.feed(multipartFrame(jpeg))
        assertEquals(1, frames.size)
        assertTrue(frames[0].contentEquals(jpeg))
    }

    @Test
    fun `multiple frames in one read are all extracted`() {
        val assembler = MjpegFrameAssembler()
        val chunk = multipartFrame(jpeg("a")) + multipartFrame(jpeg("b")) + multipartFrame(jpeg("c"))
        val frames = assembler.feed(chunk)
        assertEquals(3, frames.size)
        assertTrue(frames[0].contentEquals(jpeg("a")))
        assertTrue(frames[2].contentEquals(jpeg("c")))
    }

    @Test
    fun `frame split across reads is assembled`() {
        val assembler = MjpegFrameAssembler()
        val frame = multipartFrame(jpeg("split-frame-payload"))
        val mid = frame.size / 2

        assertTrue(assembler.feed(frame.copyOfRange(0, mid)).isEmpty())
        val frames = assembler.feed(frame.copyOfRange(mid, frame.size))
        assertEquals(1, frames.size)
        assertTrue(frames[0].contentEquals(jpeg("split-frame-payload")))
    }

    @Test
    fun `boundary split across reads is handled`() {
        val assembler = MjpegFrameAssembler()
        val frame = multipartFrame(jpeg("x"))
        val boundaryEnd = "--frame".toByteArray().size

        assertTrue(assembler.feed(frame.copyOfRange(0, boundaryEnd)).isEmpty())
        val frames = assembler.feed(frame.copyOfRange(boundaryEnd, frame.size))
        assertEquals(1, frames.size)
    }

    @Test
    fun `malformed data without a frame yields nothing and does not crash`() {
        val assembler = MjpegFrameAssembler()
        assertTrue(assembler.feed("garbage with no markers".toByteArray()).isEmpty())
        assertTrue(assembler.feed(ByteArray(0)).isEmpty())
    }

    @Test
    fun `empty stream yields nothing`() {
        val assembler = MjpegFrameAssembler()
        assertTrue(assembler.feed(ByteArray(0)).isEmpty())
    }

    @Test
    fun `oversized partial frame is dropped on overflow - bounded memory`() {
        val assembler = MjpegFrameAssembler(maxBufferBytes = 1024)
        // One chunk larger than the buffer cap: SOI present but EOI never
        // arrives (corrupted giant frame). The overflow guard drops it.
        val corrupted = byteArrayOf(0xFF.toByte(), 0xD8.toByte()) + ByteArray(3000) { 0x41 }
        assertTrue(assembler.feed(corrupted).isEmpty())
        assertTrue("overflow must be counted", assembler.drops() > 0)
        // Assembler still works after recovery.
        val recovered = assembler.feed(multipartFrame(jpeg("recovered")))
        assertEquals(1, recovered.size)
    }

    @Test
    fun `non-frame garbage never accumulates across feeds`() {
        val assembler = MjpegFrameAssembler()
        repeat(50) {
            assertTrue(assembler.feed(ByteArray(100) { 0x41 }).isEmpty())
        }
        // Buffer self-limits (keeps at most 1 byte of split-marker context).
        val frames = assembler.feed(multipartFrame(jpeg("after-garbage")))
        assertEquals(1, frames.size)
    }
}

class TargetTransformTest {

    private val widthMm = 500.0
    private val heightMm = 500.0

    @Test
    fun `origin maps to the top-left offset of the fitted sheet`() {
        val t = TargetTransform.forCanvas(canvasWidth = 500f, canvasHeight = 500f, widthMm, heightMm)
        val origin = t.toCanvas(0.0, 0.0)
        assertEquals(0f, origin.x)
        assertEquals(0f, origin.y)
    }

    @Test
    fun `x goes right and y goes down - never inverted`() {
        val t = TargetTransform.forCanvas(500f, 500f, widthMm, heightMm)
        val right = t.toCanvas(100.0, 0.0)
        val down = t.toCanvas(0.0, 100.0)
        assertTrue("x=100mm must land right of origin", right.x > t.toCanvas(0.0, 0.0).x)
        assertTrue("y=100mm must land below origin", down.y > t.toCanvas(0.0, 0.0).y)
    }

    @Test
    fun `aspect ratio is preserved - uniform scale`() {
        val t = TargetTransform.forCanvas(400f, 800f, widthMm, heightMm) // tall canvas
        val corner = t.toCanvas(500.0, 500.0)
        // Square target fitted in a tall canvas: full width used, letterboxed vertically.
        assertEquals(400f, corner.x, 0.5f)
        assertTrue("sheet must be letterboxed, not stretched", corner.y < 800f)
    }

    @Test
    fun `scale is deterministic`() {
        val a = TargetTransform.forCanvas(300f, 300f, widthMm, heightMm)
        val b = TargetTransform.forCanvas(300f, 300f, widthMm, heightMm)
        assertEquals(a.scale, b.scale, 0.0001f)
        assertEquals(a.toCanvas(42.0, 17.0), b.toCanvas(42.0, 17.0))
    }
}

class TargetGeometryParsingTest {

    private val json = Json { ignoreUnknownKeys = true }

    @Test
    fun `backend target definition parses with rings and regions`() {
        val raw = """
            {"name":"Figure 11","width_mm":500,"height_mm":600,
             "bullseyes":[{"id":1,"center_x_mm":250,"center_y_mm":180,
               "rings":[{"value":10,"outer_radius_mm":25},{"value":9,"outer_radius_mm":50}]}],
             "scoring_regions":[{"id":2,"name":"Inner","value":5,
               "x_min_mm":100,"y_min_mm":400,"x_max_mm":200,"y_max_mm":500}],
             "polygon_regions":[{"id":3,"name":"Silhouette","value":4,
               "polygon_mm":[[50,50],[150,50],[150,150],[50,150]]}],
             "future_field":"ignored"}
        """.trimIndent()
        val element = json.parseToJsonElement(raw).jsonObject
        val def = org.pilss.mobile.data.dto.TargetGeometryJson.parse(element)

        assertNotNull(def)
        def as TargetDefinitionDto
        assertEquals(500.0, def.widthMm!!, 0.001)
        assertEquals(1, def.bullseyes.size)
        assertEquals(2, def.bullseyes[0].rings.size)
        assertEquals(1, def.scoringRegions.size)
        assertEquals(1, def.polygonRegions.size)
    }

    @Test
    fun `malformed geometry parses to null - never crashes`() {
        val element = json.parseToJsonElement("""{"name": 42}""").jsonObject
        assertNull(org.pilss.mobile.data.dto.TargetGeometryJson.parse(element))
    }

    @Test
    fun `partial geometry parses with empty defaults`() {
        val element = json.parseToJsonElement("""{"name":"Minimal","width_mm":300}""").jsonObject
        val def = org.pilss.mobile.data.dto.TargetGeometryJson.parse(element)
        assertNotNull(def)
        assertTrue(def!!.bullseyes.isEmpty())
        assertTrue(def.scoringRegions.isEmpty())
        assertFalse(def.polygonRegions.isNotEmpty())
    }
}
