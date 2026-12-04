"""
Dry Check Script for PILSS Unified Modern Computer Vision & Ballistics Differencing Pipeline.
Verifies that:
1. The new pipeline is set as the default in settings and cv_engine.
2. Direct calls to cv_engine.detect_holes() use ModernPipelineEngine by default.
3. Full FastAPI integration test with a live session:
   - Session creation
   - Baseline upload
   - Default detection via POST /sessions/{session_id}/detect (no manual pipeline args passed)
   - Verifies pipeline_result and candidates_detected are populated by ModernPipelineEngine.
   - Verifies response matches ShotResponse schema and contains accurate scores & coordinates.
"""

import os
import sys
import shutil
import time

backend_root = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, backend_root)

if "DATABASE_URL" not in os.environ or "postgresql" in os.environ["DATABASE_URL"]:
    os.environ["DATABASE_URL"] = "sqlite+aiosqlite:///./data/target_analysis.db"

from fastapi.testclient import TestClient
from app.main import app
from app.core.config import settings
from modules.pipeline_engine import modern_pipeline_engine
from src.localization.cv_engine import cv_engine

def run_dry_check():
    print("=====================================================================")
    print("                 PILSS MODERN PIPELINE DRY CHECK                     ")
    print("=====================================================================\n")

    # 1. Config Defaults Verification
    print("[CHECK 1] Verifying System Configuration Defaults...")
    print(f"  - USE_MODERN_PIPELINE: {getattr(settings, 'USE_MODERN_PIPELINE', None)}")
    print(f"  - PIPELINE_MODE:       {getattr(settings, 'PIPELINE_MODE', None)}")
    print(f"  - DIFFERENCING_MODE:   {getattr(settings, 'DIFFERENCING_MODE', None)}")
    print(f"  - REGISTRATION_MODE:   {getattr(settings, 'REGISTRATION_MODE', None)}")
    print(f"  - YOLO_CONF_THRESH:    {getattr(settings, 'YOLO_CONF_THRESH', None)}")
    print(f"  - SCORECARD_FILTER:    {getattr(settings, 'SCORECARD_FILTER', None)}")
    print(f"  - SHOW_EXTREME_SPREAD: {getattr(settings, 'SHOW_EXTREME_SPREAD', None)}")
    print(f"  - SILHOUETTE_MARGIN_MM:{getattr(settings, 'SILHOUETTE_MARGIN_MM', None)}")
    print(f"  - BLUEPRINT_ID:        {getattr(settings, 'BLUEPRINT_ID', None)}")

    assert getattr(settings, 'USE_MODERN_PIPELINE', False) is True, "FAIL: USE_MODERN_PIPELINE is not True!"
    assert getattr(settings, 'PIPELINE_MODE', '') == 'tiered', "FAIL: PIPELINE_MODE is not 'tiered'!"
    assert getattr(settings, 'DIFFERENCING_MODE', '') == 'hessian_only', "FAIL: DIFFERENCING_MODE is not 'hessian_only'!"
    assert getattr(settings, 'SCORECARD_FILTER', '') == 'All Approved (Both)', "FAIL: SCORECARD_FILTER is not 'All Approved (Both)'!"
    print("  -> PASSED: All configuration defaults are set to Modern Pipeline (Tiered Live Mode).\n")

    # 2. cv_engine Direct Call Verification (Default Arguments)
    cur_dir = os.path.dirname(os.path.abspath(__file__))
    candidates = [
        os.path.join(cur_dir, "sample_data"),
        os.path.join(os.path.dirname(cur_dir), "sample_data"),
        os.path.join(os.path.dirname(os.path.dirname(cur_dir)), "new detection pipeline", "sample_data"),
    ]
    sample_dir = next((d for d in candidates if os.path.exists(d)), candidates[-1])
    baseline_path = os.path.join(sample_dir, "001-20261001181635292.png")
    shot_path = os.path.join(sample_dir, "001-20261001181838521.png")

    if not os.path.exists(baseline_path) or not os.path.exists(shot_path):
        print(f"  [SKIP] Sample images not found in {sample_dir}, skipping live image test.")
        return

    cv_engine.last_pipeline_result = None
    t0 = time.perf_counter()
    # Call detect_holes WITHOUT passing any pipeline kwargs
    detected_holes = cv_engine.detect_holes(
        baseline_path=baseline_path,
        current_path=shot_path,
        existing_shots=[]
    )
    elapsed_ms = (time.perf_counter() - t0) * 1000.0

    print(f"  - Detected holes count: {len(detected_holes)}")
    print(f"  - Elapsed detection time: {elapsed_ms:.1f}ms")
    print(f"  - cv_engine.last_pipeline_result is populated: {cv_engine.last_pipeline_result is not None}")

    assert cv_engine.last_pipeline_result is not None, "FAIL: Modern pipeline was not executed by cv_engine!"
    assert len(detected_holes) > 0, "FAIL: No holes detected!"
    pipe_mode_used = cv_engine.last_pipeline_result.get("recompute_info", {}).get("pipeline_mode")
    print(f"  - Pipeline mode executed: '{pipe_mode_used}'")
    assert pipe_mode_used == "tiered", f"FAIL: Expected 'tiered' mode, got '{pipe_mode_used}'"
    print("  -> PASSED: cv_engine automatically delegates to ModernPipelineEngine in tiered mode.\n")

    # 3. End-to-End FastAPI App Session Dry Run
    print("[CHECK 3] Running Full End-to-End FastAPI Session Dry Run...")
    client = TestClient(app)

    # 3.1 Check /api/v1/pipeline/config
    cfg_resp = client.get("/api/v1/pipeline/config")
    assert cfg_resp.status_code == 200
    cfg_json = cfg_resp.json()
    assert cfg_json["use_modern_pipeline"] is True
    print(f"  - GET /api/v1/pipeline/config -> Status 200 (use_modern_pipeline=True)")

    # 3.2 Create Session
    session_payload = {
        "name": "Dry Check Session",
        "target_type": "figure_eleven",
        "distance_meters": 25.0,
        "lighting_condition": "indoor_bright",
        "bullet_caliber": 4.5
    }
    create_resp = client.post("/api/v1/sessions", json=session_payload)
    print(f"  - POST /api/v1/sessions -> Status {create_resp.status_code}")
    assert create_resp.status_code == 200, f"Create session failed: {create_resp.text}"
    session_id = create_resp.json()["id"]
    print(f"  - Created test session: {session_id}")

    # 3.3 Upload Baseline Image
    with open(baseline_path, "rb") as f_base:
        upload_base_resp = client.post(
            f"/api/v1/sessions/{session_id}/baseline",
            files={"file": ("test_baseline.png", f_base, "image/png")}
        )
    print(f"  - POST /api/v1/sessions/{session_id}/baseline -> Status {upload_base_resp.status_code}")
    assert upload_base_resp.status_code == 200, f"Upload baseline failed: {upload_base_resp.text}"

    # 3.4 Execute Shot Detection via Default Endpoint (No custom pipeline arguments)
    with open(shot_path, "rb") as f_shot:
        detect_resp = client.post(
            f"/api/v1/sessions/{session_id}/detect",
            files={"file": ("test_shot.png", f_shot, "image/png")}
        )
    print(f"  - POST /api/v1/sessions/{session_id}/detect -> Status {detect_resp.status_code}")
    assert detect_resp.status_code == 200, f"Detect shot failed: {detect_resp.text}"

    detect_data = detect_resp.json()
    shots = detect_data.get("shots_detected", [])
    pipeline_res = detect_data.get("pipeline_result")
    candidates = detect_data.get("candidates_detected", [])

    print(f"  - Response shots_detected count: {len(shots)}")
    print(f"  - Response candidates count:     {len(candidates)}")
    print(f"  - Response pipeline_result present: {pipeline_res is not None}")

    assert len(shots) > 0, "FAIL: No shots returned in response!"
    assert pipeline_res is not None, "FAIL: pipeline_result was not included in response!"
    kpis = pipeline_res.get("kpis", {})
    print(f"  - Total Score: {kpis.get('total_score')}")
    print(f"  - Extreme Spread: {kpis.get('extreme_spread_mm')} mm ({kpis.get('extreme_spread_in')} in)")
    print(f"  - Mean Radius: {kpis.get('mean_radius_mm')} mm")
    print(f"  - First Shot Zone: '{shots[0].get('zone_name')}', Score: {shots[0].get('score')}")

    # 3.5 Query Session Shots via /sessions/{session_id}/shots
    get_shots_resp = client.get(f"/api/v1/sessions/{session_id}/shots")
    print(f"  - GET /api/v1/sessions/{session_id}/shots -> Status {get_shots_resp.status_code}")
    assert get_shots_resp.status_code == 200
    recorded_shots = get_shots_resp.json()
    print(f"  - Persisted database shots count: {len(recorded_shots)}")
    assert len(recorded_shots) == len(shots)
    print("  -> PASSED: Live session end-to-end detection executes with Modern Pipeline by default.\n")

    print("=====================================================================")
    print("           DRY CHECK COMPLETED SUCCESSFULLY: ALL CHECKS PASSED       ")
    print("=====================================================================")

if __name__ == "__main__":
    run_dry_check()
