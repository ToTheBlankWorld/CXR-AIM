"""Stage 4-T authorization coverage lock.

Mechanical, DB-free introspection of the FastAPI app: every registered
HTTP route must match the authorization policy agreed in Stage 4-T
(docs/frontend-modernization/STAGE-4T-AUTHORIZATION-HARDENING-REPORT.md).
A newly added route that is not classified here fails this test on
purpose: fail closed, classify it, then extend the table.

Run: cd backend && python -m pytest tests/test_authorization_coverage.py -q
"""

import os
import sys

sys.path.append(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import inspect

from fastapi.routing import APIRoute
from starlette.routing import WebSocketRoute

from app.main import app

# (method, path) -> authorization level
#   developer        : require_developer
#   session_operator : require_session_operator (instructor+technician+developer)
#   instructor       : require_instructor (instructor+developer)
#   technician       : require_technician (technician+developer)
#   authenticated    : get_current_user (any valid session)
#   public           : intentionally reachable without a session
POLICY = {
    ("DELETE", "/admin/users/{user_id}"): "developer",
    ("DELETE", "/api/v1/admin/users/{user_id}"): "developer",
    ("GET", "/api/v1/admin/account-requests"): "developer",
    ("GET", "/api/v1/admin/audit-logs"): "developer",
    ("GET", "/api/v1/admin/users"): "developer",
    ("GET", "/api/v1/admin/users/{user_id}"): "developer",
    ("GET", "/api/v1/auth/me"): "authenticated",
    ("GET", "/api/v1/health"): "public",
    ("GET", "/api/v1/system/health"): "public",
    ("GET", "/health"): "public",
    ("PATCH", "/api/v1/admin/users/{user_id}"): "developer",
    ("POST", "/api/v1/admin/account-requests/{request_id}/approve"): "developer",
    ("POST", "/api/v1/admin/account-requests/{request_id}/reject"): "developer",
    ("POST", "/api/v1/admin/users/register"): "developer",
    ("POST", "/api/v1/admin/users/{user_id}/activate"): "developer",
    ("POST", "/api/v1/admin/users/{user_id}/deactivate"): "developer",
    ("POST", "/api/v1/admin/users/{user_id}/password"): "developer",
    ("POST", "/api/v1/auth/login"): "public",
    ("POST", "/api/v1/auth/logout"): "public",
    ("POST", "/api/v1/auth/signup"): "public",
    ("POST", "/api/v1/camera/trigger"): "authenticated",
    ("DELETE", "/api/v1/sessions/{session_id}"): "session_operator",
    ("DELETE", "/api/v1/sessions/{session_id}/shots"): "technician",
    ("DELETE", "/api/v1/shots/{shot_id}"): "technician",
    ("DELETE", "/api/v1/units/{unit_number}/shooters/{shooter_id}"): "instructor",
    ("DELETE", "/api/v1/targets/{target_id}"): "technician",
    ("DELETE", "/admin/instructors/{instructor_id}/units/{unit_number}"): "developer",
    ("DELETE", "/api/v1/admin/instructors/{instructor_id}/units/{unit_number}"): "developer",
    ("GET", "/admin/account-requests"): "developer",
    ("GET", "/admin/instructors"): "developer",
    ("GET", "/api/v1/admin/instructors"): "developer",
    ("GET", "/admin/audit-logs"): "developer",
    ("GET", "/admin/users"): "developer",
    ("GET", "/admin/users/{user_id}"): "developer",
    ("GET", "/api/sessions/{session_id}/export-csv"): "authenticated",
    ("GET", "/api/sessions/{session_id}/export-telemetry"): "authenticated",
    ("GET", "/api/sessions/{session_id}/lane-assignments"): "authenticated",
    ("GET", "/api/shooters/{shooter_id}/profile"): "authenticated",
    ("GET", "/api/units/personnel"): "authenticated",
    ("GET", "/api/units/shooters"): "authenticated",
    ("GET", "/api/units/{unit_number:path}/personnel"): "authenticated",
    ("GET", "/api/units/{unit_number:path}/shooters"): "authenticated",
    ("GET", "/api/units/{unit_number}/personnel"): "authenticated",
    ("GET", "/api/v1/camera/mappings"): "authenticated",
    ("GET", "/api/v1/camera/mappings/{lane_id}"): "authenticated",
    ("GET", "/api/v1/camera/ping"): "authenticated",
    ("GET", "/api/v1/camera/stream"): "authenticated",
    ("GET", "/api/v1/config/ai-verifier"): "authenticated",
    ("GET", "/api/v1/mobile/devices"): "developer",
    ("GET", "/api/v1/mobile/devices/{device_id}"): "developer",
    ("GET", "/api/v1/mobile/health"): "public",
    ("GET", "/api/v1/pipeline/blueprints"): "technician",
    ("GET", "/api/v1/pipeline/config"): "technician",
    ("GET", "/api/v1/pipeline/images"): "technician",
    ("GET", "/api/v1/pipeline/session_info"): "technician",
    ("GET", "/api/v1/sessions"): "authenticated",
    ("GET", "/api/v1/sessions/active"): "authenticated",
    ("GET", "/api/v1/sessions/active/all"): "authenticated",
    ("GET", "/api/v1/sessions/{session_id}"): "authenticated",
    ("GET", "/api/v1/sessions/{session_id}/baseline"): "authenticated",
    ("GET", "/api/v1/sessions/{session_id}/calibration-adjustments"): "authenticated",
    ("GET", "/api/v1/sessions/{session_id}/export-csv"): "authenticated",
    ("GET", "/api/v1/sessions/{session_id}/export-telemetry"): "authenticated",
    ("GET", "/api/v1/sessions/{session_id}/lane-assignments"): "authenticated",
    ("GET", "/api/v1/sessions/{session_id}/projected-zones"): "authenticated",
    ("GET", "/api/v1/sessions/{session_id}/shots"): "authenticated",
    ("GET", "/api/v1/sessions/{session_id}/statistics"): "authenticated",
    ("GET", "/api/v1/shooters/{shooter_id}/profile"): "authenticated",
    ("GET", "/api/v1/shooters/me"): "authenticated",
    ("GET", "/api/v1/shooters/{shooter_id}/latest-image"): "authenticated",
    ("GET", "/api/v1/shots/review"): "authenticated",
    ("GET", "/api/v1/targets"): "authenticated",
    ("GET", "/api/v1/targets/{target_id}"): "authenticated",
    ("GET", "/api/v1/units"): "authenticated",
    ("GET", "/api/v1/units/personnel"): "authenticated",
    ("GET", "/api/v1/units/shooters"): "authenticated",
    ("GET", "/api/v1/units/{unit_number:path}/personnel"): "authenticated",
    ("GET", "/api/v1/units/{unit_number:path}/shooters"): "authenticated",
    ("GET", "/api/v1/units/{unit_number}/personnel"): "authenticated",
    ("GET", "/auth/me"): "authenticated",
    ("GET", "/pipeline/blueprints"): "technician",
    ("GET", "/pipeline/config"): "technician",
    ("GET", "/pipeline/images"): "technician",
    ("GET", "/pipeline/session_info"): "technician",
    ("PATCH", "/admin/users/{user_id}"): "developer",
    ("PATCH", "/api/units/shooters/status"): "session_operator",
    ("PATCH", "/api/units/{unit_number:path}/shooters/{shooter_id:path}/status"): "session_operator",
    ("PATCH", "/api/v1/shots/{shot_id}"): "instructor",
    ("PATCH", "/api/v1/shots/{shot_id}/recalculate"): "instructor",
    ("PATCH", "/api/v1/units/{unit_number}/shooters/{shooter_id}"): "instructor",
    ("PATCH", "/api/v1/units/shooters/status"): "session_operator",
    ("PATCH", "/api/v1/units/{unit_number:path}/shooters/{shooter_id:path}/status"): "session_operator",
    ("POST", "/admin/account-requests/{request_id}/approve"): "developer",
    ("POST", "/admin/instructors/{instructor_id}/units"): "developer",
    ("POST", "/api/v1/admin/instructors/{instructor_id}/units"): "developer",
    ("POST", "/admin/shooters/{shooter_id}/assign-user"): "developer",
    ("POST", "/api/v1/admin/shooters/{shooter_id}/assign-user"): "developer",
    ("POST", "/admin/shooters/{shooter_id}/move-unit"): "developer",
    ("POST", "/api/v1/admin/shooters/{shooter_id}/move-unit"): "developer",
    ("POST", "/admin/account-requests/{request_id}/reject"): "developer",
    ("POST", "/admin/users/register"): "developer",
    ("POST", "/admin/users/{user_id}/activate"): "developer",
    ("POST", "/admin/users/{user_id}/deactivate"): "developer",
    ("POST", "/admin/users/{user_id}/password"): "developer",
    ("POST", "/api/sessions"): "session_operator",
    ("POST", "/api/sessions/import-csv"): "session_operator",
    ("POST", "/api/sessions/{session_id}/close"): "session_operator",
    ("POST", "/api/sessions/{session_id}/lane-assignments"): "session_operator",
    ("POST", "/api/sessions/{session_id}/start"): "session_operator",
    ("POST", "/api/v1/camera/before_fire"): "authenticated",
    ("POST", "/api/v1/camera/calibrate"): "authenticated",
    ("POST", "/api/v1/camera/end-round"): "authenticated",
    ("POST", "/api/v1/camera/fire"): "authenticated",
    ("POST", "/api/v1/camera/mappings"): "technician",
    ("POST", "/api/v1/camera/measure-distance"): "authenticated",
    ("POST", "/api/v1/camera/start"): "authenticated",
    ("POST", "/api/v1/camera/start-round"): "authenticated",
    ("POST", "/api/v1/camera/stop"): "authenticated",
    ("POST", "/api/v1/camera/test-connection"): "technician",
    ("POST", "/api/v1/camera/zoom"): "authenticated",
    ("POST", "/api/v1/config/ai-verifier"): "technician",
    ("POST", "/api/v1/mobile/auth/login"): "public",
    ("POST", "/api/v1/mobile/auth/logout"): "authenticated",
    ("POST", "/api/v1/mobile/auth/manual-login"): "public",
    ("POST", "/api/v1/mobile/devices/heartbeat"): "authenticated",
    ("POST", "/api/v1/mobile/devices/{device_id}/revoke"): "developer",
    ("POST", "/api/v1/mobile/pairing/complete"): "public",
    ("POST", "/api/v1/mobile/pairing/create"): "authenticated",
    ("POST", "/api/v1/pipeline/calibrate"): "technician",
    ("POST", "/api/v1/pipeline/config"): "technician",
    ("POST", "/api/v1/pipeline/run"): "technician",
    ("POST", "/api/v1/pipeline/scorecard/clear"): "technician",
    ("POST", "/api/v1/pipeline/upload"): "technician",
    ("POST", "/api/v1/sessions"): "session_operator",
    ("POST", "/api/v1/sessions/import-csv"): "session_operator",
    ("POST", "/api/v1/sessions/setup"): "session_operator",
    ("POST", "/api/v1/sessions/{session_id}/baseline"): "session_operator",
    ("POST", "/api/v1/sessions/{session_id}/calibration-adjustments"): "authenticated",
    ("POST", "/api/v1/sessions/{session_id}/close"): "session_operator",
    ("POST", "/api/v1/sessions/{session_id}/detect"): "session_operator",
    ("POST", "/api/v1/sessions/{session_id}/lane-assignments"): "session_operator",
    ("POST", "/api/v1/sessions/{session_id}/start"): "session_operator",
    ("POST", "/api/v1/shots/detect"): "session_operator",
    ("POST", "/api/v1/targets"): "technician",
    ("POST", "/api/v1/units/seed"): "technician",
    ("POST", "/api/v1/units/upload-csv"): "technician",
    ("POST", "/api/v1/units"): "developer",
    ("POST", "/api/v1/units/{unit_number}/shooters"): "instructor",
    ("POST", "/api/v1/sessions/start-now"): "session_operator",
    ("POST", "/auth/login"): "public",
    ("POST", "/auth/logout"): "public",
    ("POST", "/auth/signup"): "public",
    ("POST", "/pipeline/calibrate"): "technician",
    ("POST", "/pipeline/config"): "technician",
    ("POST", "/pipeline/run"): "technician",
    ("POST", "/pipeline/scorecard/clear"): "technician",
    ("POST", "/pipeline/upload"): "technician",
}

PUBLIC_BY_DESIGN = {
    ("GET", "/api/v1/mobile/health"),
    ("GET", "/api/v1/health"),
    ("GET", "/api/v1/system/health"),
    ("GET", "/health"),
    ("POST", "/api/v1/auth/login"),
    ("POST", "/api/v1/auth/logout"),
    ("POST", "/api/v1/auth/signup"),
    ("POST", "/api/v1/mobile/auth/login"),
    ("POST", "/api/v1/mobile/auth/manual-login"),
    ("POST", "/api/v1/mobile/pairing/complete"),
    ("POST", "/auth/login"),
    ("POST", "/auth/logout"),
    ("POST", "/auth/signup"),
}


def _dep_names(dependant, acc=None):
    if acc is None:
        acc = []
    for d in dependant.dependencies:
        if d.call is not None:
            acc.append(getattr(d.call, '__name__', ''))
            _dep_names(d, acc)
    return acc


def _infer_level(route: APIRoute) -> str:
    names = set(_dep_names(route.dependant))
    if 'require_developer' in names:
        return 'developer'
    if 'require_session_operator' in names:
        return 'session_operator'
    if 'require_instructor' in names:
        return 'instructor'
    if 'require_technician' in names:
        return 'technician'
    if 'get_current_user' in names:
        return 'authenticated'
    return 'public'


def _http_routes():
    def _walk(app_or_router, prefix=""):
        for r in app_or_router.routes:
            if isinstance(r, APIRoute):
                for m in sorted(r.methods - {'HEAD'}):
                    yield m, prefix + r.path, r
            elif type(r).__name__ == '_IncludedRouter':
                p = prefix + (getattr(r.include_context, 'prefix', '') or '')
                yield from _walk(r.original_router, p)

    yield from _walk(app)


def test_every_route_matches_the_policy_table():
    seen = set()
    mismatches = []
    for method, path, route in _http_routes():
        key = (method, path)
        seen.add(key)
        expected = POLICY.get(key)
        actual = _infer_level(route)
        if expected is None:
            mismatches.append(f'{method} {path}: UNCLASSIFIED route (actual {actual})')
        elif expected != actual:
            mismatches.append(f'{method} {path}: expected {expected}, actual {actual}')
    for key in sorted(set(POLICY) - seen):
        mismatches.append(f'{key[0]} {key[1]}: policy entry has no registered route')
    assert not mismatches, 'Authorization coverage mismatch:\n' + '\n'.join(mismatches)


def test_public_routes_are_exactly_the_documented_set():
    for method, path, route in _http_routes():
        level = _infer_level(route)
        if level == 'public':
            assert (method, path) in PUBLIC_BY_DESIGN, (
                f'{method} {path} is unauthenticated but not in PUBLIC_BY_DESIGN'
            )
    assert len(PUBLIC_BY_DESIGN) == 13


def test_websocket_handshake_authenticates_before_data():
    ws = [r for r in app.routes if isinstance(r, WebSocketRoute)]
    assert len(ws) == 1
    source = inspect.getsource(ws[0].endpoint)
    assert 'resolve_ws_identity' in source, (
        'WebSocket handler must authenticate the handshake via resolve_ws_identity'
    )
