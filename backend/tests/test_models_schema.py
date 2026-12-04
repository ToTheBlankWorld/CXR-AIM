import pytest
from datetime import datetime
from sqlalchemy import Date
from app.models import models
from app.schemas import schemas

def test_session_point_model_attributes():
    assert hasattr(models, "SessionPoint"), "models.py must define SessionPoint"
    
    table = models.SessionPoint.__table__
    col_names = set(table.columns.keys())
    
    required_cols = {
        "id", "session_id", "shooter_id", "lane", "shot_number",
        "x_calibrated", "y_calibrated", "distance_to_center_mm",
        "score", "decimal_score", "zone_name", "is_valid", "created_at"
    }
    for col in required_cols:
        assert col in col_names, f"SessionPoint column '{col}' missing"
        
    forbidden_cols = {"raw_contour", "circularity", "solidity"}
    for col in forbidden_cols:
        assert col not in col_names, f"SessionPoint must NOT have column '{col}'"
        
    assert not hasattr(models, "Shot"), "Shot model should be replaced by SessionPoint"
    assert not hasattr(models, "Detection"), "Detection model should be replaced by SessionPoint"

def test_unit_shooter_attributes():
    table = models.UnitShooter.__table__
    shooter_id_col = table.columns["shooter_id"]
    
    assert shooter_id_col.unique is True, "UnitShooter.shooter_id must be unique=True"
    assert shooter_id_col.nullable is False, "UnitShooter.shooter_id must be nullable=False"
    assert shooter_id_col.index is True, "UnitShooter.shooter_id must have index=True"
    
    joined_date_col = table.columns["joined_date"]
    assert isinstance(joined_date_col.type, Date), "UnitShooter.joined_date must use Date type"

    # Normalized fields & indexes
    badge_col = table.columns["badge_number"]
    assert badge_col.index is True, "Shooter.badge_number must have index=True"
    user_id_col = table.columns["user_id"]
    assert user_id_col.nullable is True, "Shooter.user_id must be nullable=True"
    assert user_id_col.index is True, "Shooter.user_id must have index=True"

def test_instructor_and_unit_attributes():
    assert hasattr(models, "Instructor"), "models.py must define Instructor"
    assert hasattr(models, "Unit"), "models.py must define Unit"
    assert hasattr(models, "UnitInstructor"), "models.py must define UnitInstructor"

    inst_table = models.Instructor.__table__
    assert inst_table.columns["user_id"].nullable is False, "Instructor.user_id must be non-nullable"
    assert inst_table.columns["name"].nullable is False, "Instructor.name must be non-nullable"
    assert inst_table.columns["badge_number"].index is True, "Instructor.badge_number must have index=True"

    ui_table = models.UnitInstructor.__table__
    assert "unit_number" in ui_table.columns
    assert "instructor_id" in ui_table.columns

def test_session_date_column_types():
    session_table = models.Session.__table__
    assert isinstance(session_table.columns["session_date"].type, Date), "Session.session_date must use Date type"
    
    record_table = models.ShooterSessionRecord.__table__
    assert isinstance(record_table.columns["session_date"].type, Date), "ShooterSessionRecord.session_date must use Date type"

def test_foreign_keys():
    rec_table = models.ShooterSessionRecord.__table__
    
    # ShooterSessionRecord.shooter_id -> shooters.shooter_id (RESTRICT)
    shooter_fk = list(rec_table.columns["shooter_id"].foreign_keys)
    assert len(shooter_fk) == 1, "ShooterSessionRecord.shooter_id must have a ForeignKey"
    fk = shooter_fk[0]
    assert fk._get_colspec() in ("shooters.shooter_id", "unit_shooters.shooter_id"), f"ShooterSessionRecord.shooter_id FK target is {fk._get_colspec()}"
    assert fk.ondelete == "RESTRICT", f"ShooterSessionRecord.shooter_id FK ondelete is {fk.ondelete}, expected RESTRICT"
    
    # ShooterSessionRecord.session_id -> sessions.id (SET NULL)
    session_fk = list(rec_table.columns["session_id"].foreign_keys)
    assert len(session_fk) == 1, "ShooterSessionRecord.session_id must have a ForeignKey"
    fk_sess = session_fk[0]
    assert fk_sess._get_colspec() == "sessions.id", f"ShooterSessionRecord.session_id FK target is {fk_sess._get_colspec()}, expected sessions.id"
    assert fk_sess.ondelete == "SET NULL", f"ShooterSessionRecord.session_id FK ondelete is {fk_sess.ondelete}, expected SET NULL"
    
    # SessionPoint.shooter_id -> shooters.shooter_id (SET NULL)
    sp_table = models.SessionPoint.__table__
    sp_shooter_fk = list(sp_table.columns["shooter_id"].foreign_keys)
    assert len(sp_shooter_fk) == 1, "SessionPoint.shooter_id must have a ForeignKey"
    fk_sp = sp_shooter_fk[0]
    assert fk_sp._get_colspec() in ("shooters.shooter_id", "unit_shooters.shooter_id"), f"SessionPoint.shooter_id FK target is {fk_sp._get_colspec()}"
    assert fk_sp.ondelete == "SET NULL", f"SessionPoint.shooter_id FK ondelete is {fk_sp.ondelete}, expected SET NULL"

def test_relationships_cascade():
    rel = models.UnitShooter.session_records.property
    cascade_str = str(rel.cascade)
    assert "delete-orphan" not in cascade_str, "UnitShooter.session_records must NOT have delete-orphan cascade"
    
    sess_rel = models.Session.points.property
    sess_cascade_str = str(sess_rel.cascade)
    assert "delete-orphan" in sess_cascade_str, "Session.points must have delete-orphan cascade"

def test_shot_response_mapping():
    now = datetime.utcnow()
    sp = models.SessionPoint(
        id="sp-123",
        session_id="sess-456",
        shooter_id="shoot-789",
        lane=1,
        shot_number=3,
        x_calibrated=10.5,
        y_calibrated=20.2,
        distance_to_center_mm=5.1,
        score=10,
        decimal_score=10.4,
        zone_name="V-Bull",
        is_valid=True,
        created_at=now
    )
    
    res = schemas.ShotResponse.model_validate(sp) if hasattr(schemas.ShotResponse, "model_validate") else schemas.ShotResponse.from_orm(sp)
    
    assert res.id == "sp-123"
    assert res.session_id == "sess-456"
    assert res.shooter_id == "shoot-789"
    assert res.lane == 1
    assert res.shot_number == 3
    assert res.x_calibrated == 10.5
    assert res.y_calibrated == 20.2
    assert res.distance_to_center_mm == 5.1
    assert res.score == 10
    assert res.zone_name == "V-Bull"
    assert res.is_valid is True
    assert res.created_at == now
