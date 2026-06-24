from pydantic import BaseModel, Field
from datetime import datetime
from typing import Optional, List, Any

class SessionBase(BaseModel):
    name: str
    description: Optional[str] = None

class SessionCreate(SessionBase):
    target_type: Optional[str] = "figure_11"
    bullet_caliber: Optional[float] = 5.56
    unit_number: Optional[str] = None
    session_date: Optional[str] = None
    session_range: Optional[str] = None
    drill_type: Optional[str] = None
    bullets_per_drill: Optional[int] = None

class SessionResponse(SessionBase):
    id: str
    status: str
    created_at: datetime
    updated_at: datetime
    target_type: Optional[str] = None
    bullet_caliber: Optional[float] = None
    unit_number: Optional[str] = None
    session_date: Optional[str] = None
    session_range: Optional[str] = None
    drill_type: Optional[str] = None
    bullets_per_drill: Optional[int] = None

    class Config:
        from_attributes = True

class SessionTargetUpdate(BaseModel):
    target_type: Optional[str] = None
    bullet_caliber: Optional[float] = None

class ImageResponse(BaseModel):
    id: str
    session_id: str
    image_type: str
    file_path: str
    metadata_json: Optional[Any] = None
    created_at: datetime

    class Config:
        from_attributes = True

class DetectionResponse(BaseModel):
    id: str
    area: float
    circularity: float
    solidity: float
    aspect_ratio: float
    raw_contour: Optional[List[List[int]]] = None

    class Config:
        from_attributes = True

class ShotResponse(BaseModel):
    id: str
    session_id: str
    image_id: Optional[str] = None
    shot_number: int
    x_raw: float
    y_raw: float
    x_calibrated: Optional[float] = None
    y_calibrated: Optional[float] = None
    diameter_px: float
    diameter_mm: Optional[float] = None
    confidence: float
    is_valid: bool
    detection_method: Optional[str] = None
    # --- Scoring fields (populated after detection) ---
    score: Optional[int] = None
    decimal_score: Optional[float] = None
    nearest_ring_value: Optional[int] = None
    distance_to_nearest_ring_mm: Optional[float] = None
    bullseye_id: Optional[int] = None
    distance_to_center_mm: Optional[float] = None
    boundary_status: Optional[str] = None
    localization_error_mm: Optional[float] = None
    created_at: datetime
    detection: Optional[DetectionResponse] = None

    class Config:
        from_attributes = True

class ShotUpdate(BaseModel):
    is_valid: Optional[bool] = None
    boundary_status: Optional[str] = None

class StatisticsResponse(BaseModel):
    total_shots: int
    average_diameter_px: float
    largest_diameter_px: float
    smallest_diameter_px: float
    last_shot_time: Optional[datetime] = None
    session_status: str
    camera_status: str

class DetectionPipelineResponse(BaseModel):
    shots_detected: List[ShotResponse]
    new_shots_count: int
    current_frame_url: Optional[str] = None

class ModelVersionResponse(BaseModel):
    id: str
    version_str: str
    model_path: str
    precision: Optional[float] = None
    recall: Optional[float] = None
    map50: Optional[float] = None
    map50_95: Optional[float] = None
    is_active: bool
    created_at: datetime

    class Config:
        from_attributes = True

class TrainingRunCreate(BaseModel):
    epochs: Optional[int] = 50
    batch_size: Optional[int] = 8
    img_size: Optional[int] = 640
    # "auto" -> use GPU if available else CPU; "gpu"/"0" -> force GPU; "cpu" -> force CPU
    device: Optional[str] = "auto"

class TrainingRunResponse(BaseModel):
    id: str
    model_version_id: Optional[str] = None
    status: str
    epochs: Optional[int] = None
    batch_size: Optional[int] = None
    img_size: Optional[int] = None
    dataset_size: Optional[int] = None
    metrics_json: Optional[Any] = None
    error_message: Optional[str] = None
    created_at: datetime
    completed_at: Optional[datetime] = None

    class Config:
        from_attributes = True

class CaptureAfterFireResponse(BaseModel):
    baseline_url: Optional[str] = None
    current_url: Optional[str] = None
    current_frame_url: Optional[str] = None  # alias of current_url for the dashboard UI
    difference_url: Optional[str] = None
    shots_detected: List[ShotResponse]
    new_shots_count: int


# --- Unit roster + session-creation wizard (ported from PILSS) ---
class UnitShooterBase(BaseModel):
    unit_number: str
    shooter_id: str
    shooter_name: str
    status: Optional[str] = "Ready"

class UnitShooterCreate(UnitShooterBase):
    pass

class UnitShooterResponse(UnitShooterBase):
    id: str

    class Config:
        from_attributes = True


class NewSessionCreate(BaseModel):
    unitNumber: str
    targetType: str
    range: Any
    drillType: str
    roundsPerShooter: int
    caliber: str
    sessionDate: Optional[str] = None


class NewSessionResponse(BaseModel):
    sessionId: str
    unitNumber: str


class LaneAssignmentCreateItem(BaseModel):
    lane: int
    targetId: str
    shooterId: str


class LaneAssignmentResponseItem(BaseModel):
    lane: int
    targetId: str
    shooterId: str
    shooterName: Optional[str] = None
