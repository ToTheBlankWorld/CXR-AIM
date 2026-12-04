/**
 * Domain — realtime event contract (Stage 6).
 *
 * The backend event envelope is `{ "event": "<TYPE>", "data": {...} }`
 * (preserved unchanged for web compatibility — no event ids exist, so
 * dedup is id-based per event and full REST resync is the reconciliation
 * strategy after reconnects). Unknown event types and malformed payloads
 * parse into explicit values so they can be ignored safely — the client
 * must never crash because the backend adds or changes an event.
 */
package org.pilss.mobile.core.websocket

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonObject
import org.pilss.mobile.data.dto.ShotDto

/** Backend event type names (the ACTUAL emitted set — see main.py). */
object RealtimeEventTypes {
    const val SHOT_DETECTED = "SHOT_DETECTED"
    const val SHOT_UPDATED = "SHOT_UPDATED"
    const val BASELINE_UPLOADED = "BASELINE_UPLOADED"
    const val SHOTS_CLEARED = "SHOTS_CLEARED"
    const val ROUND_STARTED = "ROUND_STARTED"
    const val SESSION_CLOSED = "SESSION_CLOSED"
}

sealed interface RealtimeEvent {
    data class ShotDetected(val shot: ShotDto) : RealtimeEvent
    data class ShotUpdated(val shot: ShotDto) : RealtimeEvent
    data class BaselineUploaded(val imagePath: String?) : RealtimeEvent
    data object ShotsCleared : RealtimeEvent
    data class RoundStarted(val filePath: String?) : RealtimeEvent
    data class SessionClosed(val sessionId: String?) : RealtimeEvent

    /** A structurally valid envelope with an unknown event type (future
     *  backend event) — ignored by the repository. */
    data class Unknown(val eventType: String) : RealtimeEvent

    /** Undecodable frame (bad JSON / missing fields) — ignored safely. */
    data class Malformed(val reason: String) : RealtimeEvent
}

/** Tolerant data parsing: unknown FIELDS are forward-compatible. */
val realtimeJson: Json = Json { ignoreUnknownKeys = true }

object WebSocketEventParser {

    /** Parses one text frame into a [RealtimeEvent]; never throws. */
    fun parse(text: String): RealtimeEvent {
        val envelope = try {
            realtimeJson.parseToJsonElement(text).jsonObject
        } catch (e: Exception) {
            return RealtimeEvent.Malformed("not a json object")
        }
        val type = (envelope["event"] as? JsonPrimitive)?.content
            ?: return RealtimeEvent.Malformed("missing event type")
        val data: JsonObject = envelope["data"] as? JsonObject ?: JsonObject(emptyMap())

        return when (type) {
            RealtimeEventTypes.SHOT_DETECTED -> decodeShot(type, data)
            RealtimeEventTypes.SHOT_UPDATED -> decodeShot(type, data)
            RealtimeEventTypes.BASELINE_UPLOADED ->
                RealtimeEvent.BaselineUploaded(data["file_path"]?.toString()?.removeSurrounding("\""))
            RealtimeEventTypes.SHOTS_CLEARED -> RealtimeEvent.ShotsCleared
            RealtimeEventTypes.ROUND_STARTED ->
                RealtimeEvent.RoundStarted(data["file_path"]?.toString()?.removeSurrounding("\""))
            RealtimeEventTypes.SESSION_CLOSED ->
                RealtimeEvent.SessionClosed(data["session_id"]?.toString()?.removeSurrounding("\""))
            else -> RealtimeEvent.Unknown(type)
        }
    }

    private fun decodeShot(type: String, data: JsonObject): RealtimeEvent {
        val shot = try {
            realtimeJson.decodeFromJsonElement(ShotDto.serializer(), data)
        } catch (e: Exception) {
            return RealtimeEvent.Malformed("$type payload is not a valid shot")
        }
        return if (type == RealtimeEventTypes.SHOT_DETECTED) {
            RealtimeEvent.ShotDetected(shot)
        } else {
            RealtimeEvent.ShotUpdated(shot)
        }
    }
}
