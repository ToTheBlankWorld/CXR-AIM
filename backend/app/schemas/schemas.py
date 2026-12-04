from pydantic import BaseModel, Field, field_validator, AliasChoices
from datetime import date, datetime
from typing import Optional, List, Any, Union

class SessionBase(BaseModel):
    name: str = Field(..., validation_alias=AliasChoices("name", "sessionName", "session_name"))
    description: Optional[str] = None
    target_type: Optional[str] = Field("figure_eleven", validation_alias=AliasChoices("target_type", "targetType"))
    bullet_caliber: Optional[float] = Field(4.5, validation_alias=AliasChoices("bullet_caliber", "bulletCaliber", "caliber"))
    session_range: Optional[str] = Field(None, validation_alias=AliasChoices("session_range", "sessionRange", "range"))
    drill_type: Optional[str] = Field(None, validation_alias=AliasChoices("drill_type", "drillType"))
    bullets_per_drill: Optional[int] = Field(None, validation_alias=AliasChoices("bullets_per_drill", "bulletsPerDrill", "roundsPerShooter", "rounds_per_shooter"))
    unit_number: Optional[str] = Field(None, validation_alias=AliasChoices("unit_number", "unitNumber"))
    session_date: Optional[str] = Field(None, validation_alias=AliasChoices("session_date", "sessionDate"))
    target_count: Optional[int] = Field(20, validation_alias=AliasChoices("target_count", "targetCount"))

class SessionCreate(SessionBase):
    pass

class SessionResponse(SessionBase):
    id: str
    status: str
    created_at: datetime
    updated_at: datetime
    session_date: Optional[date] = None

    class Config:
        from_attributes = True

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
    raw_contour: Optional[List[List[Union[int, float]]]] = None
    centroid_x_raw: Optional[float] = None
    centroid_y_raw: Optional[float] = None
    ellipse_x_raw: Optional[float] = None
    ellipse_y_raw: Optional[float] = None
    caliber_x_raw: Optional[float] = None
    caliber_y_raw: Optional[float] = None
    weighted_x_raw: Optional[float] = None
    weighted_y_raw: Optional[float] = None

    class Config:
        from_attributes = True

class ShotResponse(BaseModel):
    id: str
    session_id: str
    image_id: Optional[str] = None
    shot_number: int
    x_raw: Optional[float] = None
    y_raw: Optional[float] = None
    x_calibrated: Optional[float] = None
    y_calibrated: Optional[float] = None
    x_warped: Optional[float] = None
    y_warped: Optional[float] = None
    diameter_px: Optional[float] = 0.0
    diameter_mm: Optional[float] = None
    confidence: Optional[float] = 1.0
    is_valid: bool = True
    score: Optional[int] = None
    decimal_score: Optional[float] = None
    nearest_ring_value: Optional[int] = None
    distance_to_nearest_ring_mm: Optional[float] = None
    bullseye_id: Optional[int] = None
    distance_to_center_mm: Optional[float] = None
    boundary_status: Optional[str] = None
    zone_name: Optional[str] = None
    zone_id: Optional[int] = None
    score_confidence: Optional[float] = None
    boundary_flag: Optional[bool] = None
    localization_method: Optional[str] = "centroid"
    localization_error_mm: Optional[float] = 0.0
    lane: Optional[int] = None
    shooter_id: Optional[str] = None
    created_at: datetime
    detection: Optional[DetectionResponse] = None

    class Config:
        from_attributes = True

class StatisticsResponse(BaseModel):
    total_shots: int
    average_diameter_px: float
    largest_diameter_px: float
    smallest_diameter_px: float
    last_shot_time: Optional[datetime] = None
    session_status: str
    camera_status: str

class CandidateResponse(BaseModel):
    x_raw: float
    y_raw: float
    x_warped: Optional[float] = None
    y_warped: Optional[float] = None
    diameter_px: float
    confidence: float
    verification_method: str
    is_verified: bool

class ShotUpdate(BaseModel):
    is_valid: Optional[bool] = None
    boundary_status: Optional[str] = None

class DetectionPipelineResponse(BaseModel):
    shots_detected: List[ShotResponse]
    new_shots_count: int
    current_frame_url: Optional[str] = None
    candidates_detected: Optional[List[CandidateResponse]] = None

class ShooterBase(BaseModel):
    unit_number: str
    shooter_id: str
    shooter_name: str
    rank: Optional[str] = "Pvt"
    badge_number: Optional[str] = None
    status: Optional[str] = "Ready"
    current_weapon: Optional[str] = "INSAS"
    joined_date: Optional[date] = None
    avatar_url: Optional[str] = None

class ShooterCreate(ShooterBase):
    user_id: Optional[str] = None

class ShooterUpdate(BaseModel):
    unit_number: Optional[str] = None
    shooter_name: Optional[str] = None
    rank: Optional[str] = None
    badge_number: Optional[str] = None
    status: Optional[str] = None
    current_weapon: Optional[str] = None
    user_id: Optional[str] = None

class ShooterResponse(ShooterBase):
    id: str
    user_id: Optional[str] = None
    created_at: Optional[datetime] = None

    class Config:
        from_attributes = True

# Backward-compatibility aliases
UnitShooterBase = ShooterBase
UnitShooterCreate = ShooterCreate
UnitShooterResponse = ShooterResponse


class InstructorBase(BaseModel):
    name: str
    rank: Optional[str] = "Instructor"
    badge_number: Optional[str] = None
    specialization: Optional[str] = None
    phone: Optional[str] = None
    is_active: bool = True

class InstructorCreate(InstructorBase):
    user_id: str

class InstructorUpdate(BaseModel):
    name: Optional[str] = None
    rank: Optional[str] = None
    badge_number: Optional[str] = None
    specialization: Optional[str] = None
    phone: Optional[str] = None
    is_active: Optional[bool] = None

class InstructorResponse(InstructorBase):
    id: str
    user_id: str
    created_at: Optional[datetime] = None
    assigned_units: List[str] = []

    class Config:
        from_attributes = True


class UnitInstructorAssignRequest(BaseModel):
    instructor_id: str
    role: Optional[str] = "primary"

class InstructorAssignUnitRequest(BaseModel):
    unit_number: str
    role: Optional[str] = "primary"

class UserAssignShooterRequest(BaseModel):
    user_id: str

class UnitInstructorResponse(BaseModel):
    id: str
    unit_number: str
    instructor_id: str
    role: str
    assigned_at: Optional[datetime] = None
    instructor_name: Optional[str] = None

    class Config:
        from_attributes = True


class ShooterMeResponse(BaseModel):
    shooter: ShooterResponse
    unit_display_name: Optional[str] = None
    total_shots: int = 0
    average_score: Optional[float] = None
    recent_sessions_count: int = 0


class UnitCreate(BaseModel):
    unit_number: str = Field(min_length=1, max_length=50)
    display_name: Optional[str] = Field(default=None, max_length=255)
    is_display_only: bool = False
    lead_instructor_id: Optional[str] = None


class UnitSummaryResponse(BaseModel):
    unit_number: str
    display_name: Optional[str] = None
    is_display_only: bool = False
    lead_instructor_id: Optional[str] = None
    lead_instructor_name: Optional[str] = None
    instructors: List[str] = []
    personnel_count: int = 0
    active_count: int = 0
    unit_avg_score: Optional[float] = None
    attendance_rate: Optional[str] = None
    top_shooter_name: Optional[str] = None
    top_shooter_score: Optional[float] = None


class UnitShooterCreateRequest(BaseModel):
    shooter_id: str = Field(min_length=1, max_length=50)
    shooter_name: str = Field(min_length=1, max_length=255)
    rank: Optional[str] = Field(default="Pvt", max_length=50)
    status: Optional[str] = Field(default="Ready", max_length=50)
    badge_number: Optional[str] = Field(default=None, max_length=50)
    user_id: Optional[str] = None


class UnitShooterMoveRequest(BaseModel):
    unit_number: str = Field(min_length=1, max_length=50)


class MobileSessionStart(BaseModel):
    unit_number: str = Field(min_length=1, max_length=50)
    name: Optional[str] = Field(default=None, max_length=255)
    target_type: Optional[str] = Field(default="figure_eleven", max_length=50)
    target_count: Optional[int] = Field(default=20, ge=1, le=500)
    bullets_per_drill: Optional[int] = Field(default=None, ge=1, le=500)
    session_range: Optional[str] = Field(default=None, max_length=50)
    drill_type: Optional[str] = Field(default=None, max_length=50)


class NewSessionCreate(BaseModel):
    unitNumber: str = Field(..., validation_alias=AliasChoices("unitNumber", "unit_number", "unit"))
    targetType: str = Field(..., validation_alias=AliasChoices("targetType", "target_type"))
    range: Any = Field(..., validation_alias=AliasChoices("range", "session_range", "sessionRange"))
    drillType: str = Field(..., validation_alias=AliasChoices("drillType", "drill_type"))
    roundsPerShooter: int = Field(..., validation_alias=AliasChoices("roundsPerShooter", "rounds_per_shooter", "bullets_per_drill", "bulletsPerDrill"))
    caliber: str = Field(..., validation_alias=AliasChoices("caliber", "bullet_caliber", "bulletCaliber"))
    sessionDate: Optional[str] = Field(None, validation_alias=AliasChoices("sessionDate", "session_date"))
    targetCount: Optional[int] = Field(20, validation_alias=AliasChoices("targetCount", "target_count"))


class NewSessionResponse(BaseModel):
    sessionId: str
    unitNumber: str


class LaneAssignmentCreateItem(BaseModel):
    lane: int
    targetId: str = Field(..., validation_alias=AliasChoices("targetId", "target_id"))
    shooterId: str = Field(..., validation_alias=AliasChoices("shooterId", "shooter_id"))


class LaneAssignmentResponseItem(BaseModel):
    lane: int
    targetId: str
    shooterId: str
    shooterName: Optional[str] = None


class LaneCameraMappingCreate(BaseModel):
    lane_id: int
    camera_source: str


class LaneCameraMappingResponse(BaseModel):
    id: str
    lane_id: int
    camera_source: str
    created_at: datetime
    updated_at: datetime

    class Config:
        from_attributes = True


class SignupRequest(BaseModel):
    username: str = Field(min_length=3, max_length=64)
    password: str = Field(min_length=8, max_length=128)
    full_name: Optional[str] = Field(default=None, max_length=255)
    requested_role: str = Field(default="shooter", pattern="^(shooter|instructor|technician)$")

    @field_validator("username")
    @classmethod
    def validate_username(cls, value: str) -> str:
        value = value.strip()
        if not all(c.isalnum() or c in "._-" for c in value):
            raise ValueError("Username may only contain letters, numbers, dot, dash and underscore")
        return value

    @field_validator("password")
    @classmethod
    def validate_password_strength(cls, value: str) -> str:
        if value.isdigit() or value.isalpha():
            raise ValueError("Password must mix letters and numbers")
        return value


class LoginRequest(BaseModel):
    username: str = Field(min_length=1, max_length=128)
    password: str = Field(min_length=1, max_length=128)


class UserResponse(BaseModel):
    id: str
    username: str
    role: str
    is_active: bool
    last_active_at: Optional[datetime] = None
    created_at: datetime

    class Config:
        from_attributes = True


class UserCreateRequest(BaseModel):
    username: str = Field(min_length=3, max_length=64)
    password: str = Field(min_length=8, max_length=128)
    role: str = Field(default="shooter", pattern="^(shooter|instructor|technician|developer)$")
    full_name: Optional[str] = Field(default=None, max_length=255)

    @field_validator("username")
    @classmethod
    def validate_username(cls, value: str) -> str:
        value = value.strip()
        if not all(c.isalnum() or c in "._-" for c in value):
            raise ValueError("Username may only contain letters, numbers, dot, dash and underscore")
        return value

    @field_validator("password")
    @classmethod
    def validate_password_strength(cls, value: str) -> str:
        if value.isdigit() or value.isalpha():
            raise ValueError("Password must mix letters and numbers")
        return value


class UserUpdateRequest(BaseModel):
    role: Optional[str] = Field(default=None, pattern="^(shooter|instructor|technician|developer)$")
    is_active: Optional[bool] = None


class PasswordChangeRequest(BaseModel):
    new_password: str = Field(min_length=8, max_length=128)

    @field_validator("new_password")
    @classmethod
    def validate_password_strength(cls, value: str) -> str:
        if value.isdigit() or value.isalpha():
            raise ValueError("Password must mix letters and numbers")
        return value


class AccountRequestResponse(BaseModel):
    id: str
    username: str
    full_name: Optional[str] = None
    requested_role: str
    status: str
    requested_at: datetime
    decided_at: Optional[datetime] = None
    decided_by: Optional[str] = None
    reason: Optional[str] = None

    class Config:
        from_attributes = True


class AccountRequestDecisionRequest(BaseModel):
    reason: Optional[str] = Field(default=None, max_length=512)


class AuditLogResponse(BaseModel):
    id: str
    username: Optional[str] = None
    action: str
    detail: Optional[str] = None
    ip_address: Optional[str] = None
    created_at: datetime


# --- Mobile QR pairing (Stage 3) ---

class MobilePairingCreateResponse(BaseModel):
    """Returned ONLY to the authenticated web frontend at creation time.

    The `token` and `qr_payload` fields exist here and nowhere else — never
    in any GET endpoint or audit log.
    """
    pairing_id: str
    host: str
    port: int
    token: str
    expires_at: str          # UTC ISO-8601 with "Z" suffix
    expires_in: int          # seconds
    protocol_version: int
    qr_payload: str          # exact JSON string to encode into the QR


class MobilePairingCompleteRequest(BaseModel):
    pairing_id: str = Field(min_length=8, max_length=64)
    pairing_token: str = Field(min_length=16, max_length=128)
    device_id: str = Field(min_length=8, max_length=64, pattern=r"^[A-Za-z0-9._-]+$")
    platform: str = Field(default="android", max_length=32)
    app_version: Optional[str] = Field(default=None, max_length=32)
    protocol_version: int = 1


class MobilePairingServerInfo(BaseModel):
    host: str
    port: int


class MobilePairingCompleteResponse(BaseModel):
    status: str
    device_id: str
    server: MobilePairingServerInfo
    protocol_version: int


# --- Mobile authentication (Stage 4) ---

class MobileLoginRequest(BaseModel):
    username: str = Field(min_length=1, max_length=128)
    password: str = Field(min_length=1, max_length=128)
    device_id: str = Field(min_length=8, max_length=64, pattern=r"^[A-Za-z0-9._-]+$")
    platform: str = Field(default="android", max_length=32)
    app_version: Optional[str] = Field(default=None, max_length=32)


class MobileLoginResponse(BaseModel):
    authenticated: bool
    access_token: str
    token_type: str = "Bearer"
    expires_at: str           # UTC ISO-8601 with "Z" suffix
    user: UserResponse


# --- Mobile device management (Stage 5) ---

class MobileDeviceResponse(BaseModel):
    """Safe device fields only — never tokens, hashes, or secrets."""
    device_id: str
    display_name: Optional[str] = None
    platform: str
    app_version: Optional[str] = None
    status: str
    paired_at: Optional[datetime] = None
    last_seen_at: Optional[datetime] = None
    last_ip: Optional[str] = None
    revoked_at: Optional[datetime] = None
    revoked_by: Optional[str] = None

    class Config:
        from_attributes = True


class MobileDeviceListResponse(BaseModel):
    devices: List[MobileDeviceResponse]
    total: int
    limit: int
    offset: int
    # Single source of truth for online/stale display math (minutes).
    stale_after_minutes: int
    max_active_devices: int


class MobileDeviceDetailResponse(BaseModel):
    device: MobileDeviceResponse
    # Usernames of currently active auth sessions bound to this device
    # (safe metadata; no tokens or hashes).
    active_session_users: List[str]


class MobileHeartbeatRequest(BaseModel):
    app_version: Optional[str] = Field(default=None, max_length=32)


class MobileHeartbeatResponse(BaseModel):
    status: str
    last_seen_at: datetime
    stale_after_minutes: int

    class Config:
        from_attributes = True
