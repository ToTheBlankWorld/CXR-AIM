import uuid
from datetime import datetime
from sqlalchemy import Column, String, Float, Integer, Boolean, DateTime, Date, ForeignKey, JSON, Index, CheckConstraint, text, UniqueConstraint
from sqlalchemy.orm import relationship
from app.core.database import Base
from app.core.roles import ROLE_CHECK_SQL

def generate_uuid():
    return str(uuid.uuid4())

class Session(Base):
    __tablename__ = "sessions"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    name = Column(String(255), nullable=False)
    description = Column(String(1024), nullable=True)
    status = Column(String(50), nullable=False, default="active") # active, completed, paused
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False)
    target_type = Column(String(50), nullable=False, default="figure_eleven")
    bullet_caliber = Column(Float, nullable=False, default=5.56)
    session_range = Column(String(50), nullable=True)
    drill_type = Column(String(50), nullable=True)
    bullets_per_drill = Column(Integer, nullable=True)
    session_date = Column(Date, nullable=True)
    unit_number = Column(String(50), nullable=True)
    target_count = Column(Integer, nullable=False, default=20)

    images = relationship("Image", back_populates="session", cascade="all, delete-orphan")
    points = relationship("SessionPoint", back_populates="session", cascade="all, delete-orphan")

class Image(Base):
    __tablename__ = "images"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    session_id = Column(String(36), ForeignKey("sessions.id", ondelete="CASCADE"), nullable=False)
    image_type = Column(String(50), nullable=False) # baseline, capture
    file_path = Column(String(512), nullable=False)
    metadata_json = Column(JSON, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)

    session = relationship("Session", back_populates="images")

    __table_args__ = (
        Index("ix_images_session_type_created", "session_id", "image_type", "created_at"),
    )

class SessionPoint(Base):
    __tablename__ = "session_points"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    session_id = Column(String(36), ForeignKey("sessions.id", ondelete="CASCADE"), nullable=False, index=True)
    shooter_id = Column(String(50), ForeignKey("shooters.shooter_id", ondelete="SET NULL"), nullable=True, index=True)
    lane = Column(Integer, nullable=True)
    shot_number = Column(Integer, nullable=False)
    x_raw = Column(Float, nullable=True)
    y_raw = Column(Float, nullable=True)
    x_calibrated = Column(Float, nullable=True)
    y_calibrated = Column(Float, nullable=True)
    distance_to_center_mm = Column(Float, nullable=True)
    score = Column(Integer, nullable=True)
    decimal_score = Column(Float, nullable=True)
    zone_name = Column(String(50), nullable=True)
    is_valid = Column(Boolean, default=True, nullable=False)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)

    session = relationship("Session", back_populates="points")
    shooter = relationship("Shooter", back_populates="session_points")

    __table_args__ = (
        Index("ix_session_points_session_shot", "session_id", "shot_number"),
        Index("ix_session_points_session_created", "session_id", "created_at"),
    )

class Instructor(Base):
    """Instructor profile linked to a system user with role 'instructor'."""

    __tablename__ = "instructors"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    user_id = Column(String(36), ForeignKey("users.id", ondelete="CASCADE"), unique=True, nullable=False, index=True)
    name = Column(String(255), nullable=False)
    rank = Column(String(50), nullable=True, default="Instructor")
    badge_number = Column(String(50), nullable=True, index=True)
    specialization = Column(String(100), nullable=True)
    phone = Column(String(50), nullable=True)
    is_active = Column(Boolean, default=True, nullable=False)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False)

    user = relationship("User", back_populates="instructor_profile")
    lead_units = relationship("Unit", back_populates="lead_instructor")
    unit_assignments = relationship("UnitInstructor", back_populates="instructor", cascade="all, delete-orphan")


class Unit(Base):
    """Unit catalog entry.

    Normalized unit record relating instructors and shooters. Units can exist
    before candidates are imported or assigned. Reference units may be flagged
    is_display_only.
    """

    __tablename__ = "units"

    unit_number = Column(String(50), primary_key=True)
    display_name = Column(String(255), nullable=True)
    is_display_only = Column(Boolean, nullable=False, default=False)
    lead_instructor_id = Column(String(36), ForeignKey("instructors.id", ondelete="SET NULL"), nullable=True, index=True)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False)

    lead_instructor = relationship("Instructor", back_populates="lead_units")
    shooters = relationship("Shooter", back_populates="unit", cascade="all, delete-orphan")
    instructor_assignments = relationship("UnitInstructor", back_populates="unit", cascade="all, delete-orphan")


class UnitInstructor(Base):
    """Junction table for M:N Unit <-> Instructor assignments."""

    __tablename__ = "unit_instructors"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    unit_number = Column(String(50), ForeignKey("units.unit_number", ondelete="CASCADE"), nullable=False, index=True)
    instructor_id = Column(String(36), ForeignKey("instructors.id", ondelete="CASCADE"), nullable=False, index=True)
    role = Column(String(50), nullable=False, default="primary")  # primary, assistant, evaluator
    assigned_at = Column(DateTime, default=datetime.utcnow, nullable=False)

    unit = relationship("Unit", back_populates="instructor_assignments")
    instructor = relationship("Instructor", back_populates="unit_assignments")

    __table_args__ = (
        UniqueConstraint("unit_number", "instructor_id", name="uq_unit_instructors_unit_instructor"),
    )


class Shooter(Base):
    """Normalized tactical range shooter profile.

    Relates to:
    * users.id (nullable unique FK): system user account if registered
    * units.unit_number (FK): assigned unit
    * sessions via ShooterSessionRecord and SessionPoint (via unique shooter_id)
    """

    __tablename__ = "shooters"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    user_id = Column(String(36), ForeignKey("users.id", ondelete="SET NULL"), unique=True, nullable=True, index=True)
    unit_number = Column(String(50), ForeignKey("units.unit_number", ondelete="CASCADE"), nullable=False, index=True)
    shooter_id = Column(String(50), unique=True, nullable=False, index=True)
    shooter_name = Column(String(255), nullable=False)
    rank = Column(String(50), nullable=True, default="Pvt")
    badge_number = Column(String(50), nullable=True, index=True)
    status = Column(String(50), nullable=False, default="Ready")  # Active, Ready, Pending, Absent
    current_weapon = Column(String(100), nullable=True, default="INSAS")
    joined_date = Column(Date, nullable=True)
    avatar_url = Column(String(512), nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False)

    user = relationship("User", back_populates="shooter_profile")
    unit = relationship("Unit", back_populates="shooters")
    session_records = relationship("ShooterSessionRecord", back_populates="shooter")
    session_points = relationship("SessionPoint", back_populates="shooter")


# Backward-compatibility alias
UnitShooter = Shooter


class ShooterSessionRecord(Base):
    __tablename__ = "shooter_session_records"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    shooter_id = Column(String(50), ForeignKey("shooters.shooter_id", ondelete="RESTRICT"), nullable=False)
    unit_number = Column(String(50), nullable=False)
    session_id = Column(String(36), ForeignKey("sessions.id", ondelete="SET NULL"), nullable=True)
    session_date = Column(Date, nullable=False)
    status = Column(String(50), nullable=False, default="Present") # Present, Absent
    grouping_score = Column(Float, nullable=True)
    application_score = Column(Float, nullable=True)
    moving_score = Column(Float, nullable=True)
    snap_score = Column(Float, nullable=True)
    total_score = Column(Float, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)

    shooter = relationship("Shooter", back_populates="session_records")
    session = relationship("Session")

class LaneAssignment(Base):
    __tablename__ = "lane_assignments"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    session_id = Column(String(36), ForeignKey("sessions.id", ondelete="CASCADE"), nullable=False)
    lane = Column(Integer, nullable=False)
    target_id = Column(String(50), nullable=False)
    shooter_id = Column(String(50), nullable=False)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)

    session = relationship("Session")

class LaneCameraMapping(Base):
    __tablename__ = "lane_camera_mappings"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    lane_id = Column(Integer, unique=True, index=True, nullable=False)
    camera_source = Column(String(512), nullable=False)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False)


class User(Base):
    __tablename__ = "users"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    username = Column(String(64), unique=True, index=True, nullable=False)
    password_hash = Column(String(255), nullable=False)
    role = Column(String(20), nullable=False, default="shooter")
    is_active = Column(Boolean, default=True, nullable=False)
    last_active_at = Column(DateTime, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False)

    __table_args__ = (
        CheckConstraint(ROLE_CHECK_SQL, name="ck_users_role"),
    )

    sessions = relationship("AuthSession", back_populates="user", cascade="all, delete-orphan")
    instructor_profile = relationship("Instructor", back_populates="user", uselist=False, cascade="all, delete-orphan")
    shooter_profile = relationship("Shooter", back_populates="user", uselist=False)


class AccountRequest(Base):
    __tablename__ = "account_requests"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    username = Column(String(64), nullable=False)
    full_name = Column(String(255), nullable=True)
    requested_role = Column(String(20), nullable=False, default="shooter")
    status = Column(String(20), nullable=False, default="pending")  # pending, approved, rejected
    requested_at = Column(DateTime, default=datetime.utcnow, nullable=False)
    decided_at = Column(DateTime, nullable=True)
    decided_by = Column(String(64), nullable=True)
    reason = Column(String(512), nullable=True)

    __table_args__ = (
        CheckConstraint("requested_role IN ('shooter','instructor','technician','developer')", name="ck_account_requests_role"),
        Index(
            "uq_account_requests_pending_username",
            "username",
            unique=True,
            sqlite_where=text("status = 'pending'"),
            postgresql_where=text("status = 'pending'"),
        ),
    )


class AuthSession(Base):
    __tablename__ = "auth_sessions"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    user_id = Column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    token_hash = Column(String(64), unique=True, index=True, nullable=False)
    expires_at = Column(DateTime, nullable=False)
    user_agent = Column(String(512), nullable=True)
    ip_address = Column(String(64), nullable=True)
    # Mobile association (Stage 4): device_id of the paired MobileDevice for
    # sessions created via mobile login. NULL for web (cookie) sessions.
    device_id = Column(String(64), nullable=True, index=True)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)
    last_used_at = Column(DateTime, nullable=True)

    user = relationship("User", back_populates="sessions")


class AuditLog(Base):
    __tablename__ = "audit_logs"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    username = Column(String(64), nullable=True)
    action = Column(String(64), nullable=False, index=True)
    detail = Column(String(1024), nullable=True)
    ip_address = Column(String(64), nullable=True)
    user_agent = Column(String(512), nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False, index=True)


class MobilePairingSession(Base):
    """Short-lived, one-time-use pairing session behind a Stage 3 QR code.

    The raw pairing token exists ONLY in the create response (rendered into
    the QR by the web frontend). Only its SHA-256 hash is stored here, and
    it is never logged. Consumption is atomic: exactly one complete request
    can move a session from 'pending' to 'used'.
    """

    __tablename__ = "mobile_pairing_sessions"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    pairing_id = Column(String(64), unique=True, index=True, nullable=False)
    token_hash = Column(String(64), unique=True, index=True, nullable=False)
    status = Column(String(20), nullable=False, default="pending", index=True)  # pending|used|expired|revoked|failed
    expires_at = Column(DateTime, nullable=False, index=True)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)
    consumed_at = Column(DateTime, nullable=True)
    consumed_by_device_id = Column(String(64), nullable=True)
    failure_reason = Column(String(128), nullable=True)


class MobileDevice(Base):
    """A paired mobile installation.

    device_id is generated locally on the device (random installation UUID,
    not a hardware identifier). There is intentionally NO hardcoded device
    limit — the workstation supports an arbitrary number of paired devices.
    """

    __tablename__ = "mobile_devices"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    device_id = Column(String(64), unique=True, index=True, nullable=False)
    display_name = Column(String(64), nullable=True)
    platform = Column(String(32), nullable=False, default="android")
    app_version = Column(String(32), nullable=True)
    status = Column(String(20), nullable=False, default="active")  # active|revoked
    paired_at = Column(DateTime, default=datetime.utcnow, nullable=False)
    last_seen_at = Column(DateTime, nullable=True)
    last_ip = Column(String(64), nullable=True)
    revoked_at = Column(DateTime, nullable=True)
    revoked_by = Column(String(64), nullable=True)
    metadata_json = Column(JSON, nullable=True)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False)



