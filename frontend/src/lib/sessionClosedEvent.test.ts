import { describe, expect, it } from "vitest";
import {
  parseSessionClosedEvent,
  sessionClosedAppliesTo,
} from "./sessionClosedEvent";

/**
 * Stage 4-N regression coverage for the SESSION_CLOSED event contract.
 *
 * Backend evidence: `close_session_endpoint` broadcasts
 * `{"event": "SESSION_CLOSED", "data": {"session_id": …}}` to the closed
 * session's subscribers. The web client previously ignored the event
 * entirely (Stage 4-M audit, F7), so a session closed from another
 * workstation stayed on screen as active. The payload must be validated
 * against the documented shape, and only the currently displayed session
 * may be cleared.
 */

describe("parseSessionClosedEvent", () => {
  it("accepts the documented payload shape", () => {
    expect(
      parseSessionClosedEvent({ event: "SESSION_CLOSED", data: { session_id: "sess-9" } })
    ).toEqual({ sessionId: "sess-9" });
  });

  it("tolerates additional contract fields", () => {
    expect(
      parseSessionClosedEvent({
        event: "SESSION_CLOSED",
        data: { session_id: "sess-9", reason: "operator" },
      })
    ).toEqual({ sessionId: "sess-9" });
  });

  const malformed: [string, unknown][] = [
    ["a different event", { event: "SHOT_DETECTED", data: { session_id: "sess-9" } }],
    ["no data field", { event: "SESSION_CLOSED" }],
    ["data that is not an object", { event: "SESSION_CLOSED", data: "sess-9" }],
    ["a missing session_id", { event: "SESSION_CLOSED", data: {} }],
    ["a non-string session_id", { event: "SESSION_CLOSED", data: { session_id: 42 } }],
    ["an empty session_id", { event: "SESSION_CLOSED", data: { session_id: "" } }],
    ["a null payload", null],
    ["a bare string payload", "SESSION_CLOSED"],
  ];

  it.each(malformed)("rejects %s (no workspace may be cleared from it)", (_label, payload) => {
    expect(parseSessionClosedEvent(payload)).toBeNull();
  });
});

describe("sessionClosedAppliesTo", () => {
  it("applies to the session currently displayed", () => {
    expect(sessionClosedAppliesTo({ sessionId: "sess-1" }, "sess-1")).toBe(true);
  });

  it("never applies to a different session", () => {
    expect(sessionClosedAppliesTo({ sessionId: "sess-1" }, "sess-2")).toBe(false);
  });

  it("never applies when no session is displayed", () => {
    expect(sessionClosedAppliesTo({ sessionId: "sess-1" }, null)).toBe(false);
  });
});
