import os
import sys
import pytest
from pathlib import Path

# Add backend directory to path
backend_dir = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if backend_dir not in sys.path:
    sys.path.insert(0, backend_dir)

from fastapi.testclient import TestClient
from app.main import app
from app.security.dependencies import require_technician
from modules.blueprint_adapter import BlueprintAdapter, TargetBlueprint
from modules.pipeline_engine import modern_pipeline_engine


@pytest.fixture
def auth_client():
    app.dependency_overrides[require_technician] = lambda: None
    client = TestClient(app)
    yield client
    app.dependency_overrides.pop(require_technician, None)


def test_blueprints_exist_in_project():
    bp_dir = Path(backend_dir).parent / "blueprints"
    assert bp_dir.exists(), f"Blueprints directory missing: {bp_dir}"

    expected = ["blueprint_outdoor_target", "bp_target_lab"]
    for bp_name in expected:
        target_dir = bp_dir / bp_name
        assert target_dir.exists(), f"Blueprint {bp_name} missing from {bp_dir}"
        assert (target_dir / "blueprint.json").exists(), f"blueprint.json missing in {target_dir}"
        assert (target_dir / "reference_image.jpg").exists(), f"reference_image.jpg missing in {target_dir}"


def test_blueprint_adapter_loads_sample_data_blueprints():
    bp_dir = Path(backend_dir).parent / "blueprints"

    # 1. Test bp_target_lab
    lab_bp = BlueprintAdapter.load_blueprint(bp_dir / "bp_target_lab")
    assert isinstance(lab_bp, TargetBlueprint)
    assert lab_bp.blueprint_id == "bp_target_lab"
    assert len(lab_bp.april_tags) == 4
    assert len(lab_bp.zones) >= 1
    assert len(lab_bp.visual_anchors) > 0
    assert lab_bp.ref_image is not None

    # 2. Test blueprint_outdoor_target
    outdoor_bp = BlueprintAdapter.load_blueprint(bp_dir / "blueprint_outdoor_target")
    assert isinstance(outdoor_bp, TargetBlueprint)
    assert outdoor_bp.blueprint_id == "bp_outdoor_target_001"
    assert len(outdoor_bp.april_tags) == 4
    assert len(outdoor_bp.zones) >= 1
    assert outdoor_bp.ref_image is not None


def test_pipeline_engine_resolves_blueprints():
    # Resolve by folder name
    resolved_lab = modern_pipeline_engine._resolve_blueprint_dir("bp_target_lab")
    assert os.path.exists(resolved_lab)
    assert os.path.exists(os.path.join(resolved_lab, "blueprint.json"))

    # Resolve by declared blueprint_id
    resolved_outdoor = modern_pipeline_engine._resolve_blueprint_dir("bp_outdoor_target_001")
    assert os.path.exists(resolved_outdoor)
    assert os.path.exists(os.path.join(resolved_outdoor, "blueprint.json"))

    resolved_outdoor_folder = modern_pipeline_engine._resolve_blueprint_dir("blueprint_outdoor_target")
    assert os.path.exists(resolved_outdoor_folder)
    assert os.path.exists(os.path.join(resolved_outdoor_folder, "blueprint.json"))


def test_api_pipeline_blueprints_endpoint(auth_client):
    resp = auth_client.get("/api/v1/pipeline/blueprints")
    assert resp.status_code == 200
    data = resp.json()
    assert "blueprints" in data
    bp_list = data["blueprints"]
    ids = [b["id"] for b in bp_list]
    assert "bp_target_lab" in ids
    assert "blueprint_outdoor_target" in ids

    for b in bp_list:
        assert b["has_blueprint_json"] is True
        assert "tags_count" in b
        assert "zones_count" in b


def test_api_pipeline_config_endpoint(auth_client):
    resp = auth_client.get("/api/v1/pipeline/config")
    assert resp.status_code == 200
    cfg = resp.json()
    assert "pipeline_mode" in cfg
    assert "differencing_mode" in cfg
    assert "registration_mode" in cfg


def test_session_point_schema_and_model_have_native_raw():
    from app.models import models
    from app.schemas import schemas
    
    # Model columns
    cols = [c.name for c in models.SessionPoint.__table__.columns]
    assert "x_raw" in cols, "x_raw column missing from SessionPoint model"
    assert "y_raw" in cols, "y_raw column missing from SessionPoint model"
    assert "x_calibrated" in cols, "x_calibrated column missing from SessionPoint model"
    assert "y_calibrated" in cols, "y_calibrated column missing from SessionPoint model"

    # Schema fields
    fields = schemas.ShotResponse.model_fields
    assert "x_raw" in fields
    assert "y_raw" in fields
    assert "x_calibrated" in fields
    assert "y_calibrated" in fields


def test_session_point_to_shot_response_preserves_native_coords():
    from app.models import models
    from app.main import session_point_to_shot_response
    
    sp = models.SessionPoint(
        id="test-shot-1",
        session_id="session-test",
        shot_number=1,
        x_raw=123.45,
        y_raw=678.90,
        x_calibrated=10.5,
        y_calibrated=20.25,
        score=10,
        decimal_score=10.4,
        zone_name="bullseye",
        is_valid=True
    )
    
    resp = session_point_to_shot_response(sp)
    assert resp.x_raw == 123.45
    assert resp.y_raw == 678.90
    assert resp.x_calibrated == 10.5
    assert resp.y_calibrated == 20.25
    assert resp.score == 10
    assert resp.decimal_score == 10.4


def test_camera_and_pipeline_routes_registered():
    routes = [r.path for r in app.routes if hasattr(r, "path")]
    
    assert "/api/v1/camera/calibrate" in routes
    assert "/api/v1/camera/before_fire" in routes
    assert "/api/v1/camera/fire" in routes
    assert "/api/v1/camera/trigger" in routes
    assert "/api/v1/camera/start-round" in routes
    assert "/api/v1/camera/end-round" in routes
    assert "/api/v1/shots/detect" in routes
    assert "/api/v1/sessions/{session_id}/detect" in routes
    assert "/api/v1/sessions/{session_id}/baseline" in routes


def test_real_frame_flow_and_subpixel_alignment():
    from modules.pipeline_engine import modern_pipeline_engine
    
    # Verify pipeline_engine returns img_aligned and subpixel coordinates
    b_path = r"D:\Gitam\CXR\new detection pipeline\sample_data\001-20261001181648873.png"
    c_path = r"D:\Gitam\CXR\new detection pipeline\sample_data\001-20261001181838521.png"
    modern_pipeline_engine.sample_data_dir = r"D:\Gitam\CXR\new detection pipeline\sample_data"

    pipe_params = {
        "baseline_image": b_path,
        "current_image": c_path,
        "bullet_caliber_mm": 7.62,
        "blueprint_id": "bp_target_lab",
        "differencing_mode": "hessian_only",
        "registration_mode": "tagless_sift",
        "scorecard_filter": "YOLO Verified Only",
        "yolo_conf_thresh": 0.20,
        "pipeline_mode": "full",
        "silhouette_margin_mm": 3.0,
        "show_extreme_spread": True
    }

    res = modern_pipeline_engine.run_pipeline(pipe_params, pipeline_mode="full")
    assert "img_aligned" in res, "img_aligned must be returned directly by pipeline engine"
    assert res["img_aligned"] is not None
    assert len(res["records"]) > 0

    for r in res["records"]:
        assert "subpixel_center" in r
        assert "x_raw" in r
        assert "y_raw" in r
        assert "x_warped" in r
        assert "y_warped" in r
        # subpixel_center matches x_raw and y_raw
        assert abs(r["subpixel_center"][0] - r["x_raw"]) < 1e-5
        assert abs(r["subpixel_center"][1] - r["y_raw"]) < 1e-5


