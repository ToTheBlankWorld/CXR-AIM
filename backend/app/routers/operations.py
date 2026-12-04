"""Instructor/developer operations surface.

This router adds the actions the phone needs beyond the original read-only
unit screens:

* start a session from the instructor phone (unit + previous settings),
* manage candidates on editable units (add / move / remove), and
* expose the latest captured target image for a candidate.

Authorization is enforced here, not in the app:

* creating a unit is a developer (admin-equivalent) action,
* candidate management is instructor-or-developer,
* starting a session is the existing session-operator gate.
"""

import os
from datetime import date, datetime

import cv2
import numpy as np
from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy import delete, func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.database import get_db
from app.models import models
from app.schemas import schemas
from app.security.dependencies import (
    check_unit_access,
    get_current_user,
    require_developer,
    require_instructor,
    require_session_operator,
)
from app.services.unit_catalog import DEMO_UNIT, ensure_unit_catalog

router = APIRouter(prefix=settings.API_V1_STR, tags=["operations"])


def _clean_unit(value: str) -> str:
    return (value or "").strip()


async def _get_unit(db: AsyncSession, unit_number: str) -> models.Unit:
    unit = await db.get(models.Unit, unit_number)
    if unit is None:
        # A legacy roster may predate the catalog; materialise it lazily.
        await ensure_unit_catalog(db)
        unit = await db.get(models.Unit, unit_number)
    if unit is None:
        raise HTTPException(status_code=404, detail="Unit not found")
    return unit


async def _unit_summary(db: AsyncSession, unit: models.Unit) -> dict:
    shooters = (
        await db.execute(
            select(models.Shooter).where(
                models.Shooter.unit_number == unit.unit_number
            )
        )
    ).scalars().all()

    instructors_query = await db.execute(
        select(models.Instructor.name)
        .join(models.UnitInstructor, models.Instructor.id == models.UnitInstructor.instructor_id)
        .where(models.UnitInstructor.unit_number == unit.unit_number)
    )
    instructor_names = [r[0] for r in instructors_query.all()]

    lead_name = None
    if unit.lead_instructor_id:
        lead = await db.get(models.Instructor, unit.lead_instructor_id)
        if lead:
            lead_name = lead.name

    return {
        "unit_number": unit.unit_number,
        "display_name": unit.display_name or unit.unit_number,
        "is_display_only": bool(unit.is_display_only),
        "lead_instructor_id": unit.lead_instructor_id,
        "lead_instructor_name": lead_name,
        "instructors": instructor_names,
        "personnel_count": len(shooters),
        "active_count": len(
            [
                shooter
                for shooter in shooters
                if (shooter.status or "").lower() in ("active", "ready")
            ]
        ),
        "unit_avg_score": None,
        "attendance_rate": None,
        "top_shooter_name": None,
        "top_shooter_score": None,
    }


@router.post(
    "/units",
    response_model=schemas.UnitSummaryResponse,
    dependencies=[Depends(require_developer)],
)
async def create_unit(
    payload: schemas.UnitCreate, db: AsyncSession = Depends(get_db)
):
    """Create an editable unit (developer/admin only)."""
    unit_number = _clean_unit(payload.unit_number)
    if not unit_number:
        raise HTTPException(status_code=400, detail="Unit number is required")

    existing = await db.get(models.Unit, unit_number)
    roster = (
        await db.execute(
            select(models.UnitShooter).where(
                models.UnitShooter.unit_number == unit_number
            )
        )
    ).scalars().first()
    if existing is not None or roster is not None:
        raise HTTPException(status_code=409, detail="Unit already exists")

    unit = models.Unit(
        unit_number=unit_number,
        display_name=(payload.display_name or unit_number).strip(),
        is_display_only=bool(payload.is_display_only),
        lead_instructor_id=payload.lead_instructor_id,
    )
    db.add(unit)
    await db.commit()
    await db.refresh(unit)
    return await _unit_summary(db, unit)


@router.post(
    "/units/{unit_number}/shooters",
    response_model=schemas.UnitShooterResponse,
    dependencies=[Depends(require_instructor)],
)
async def add_unit_shooter(
    unit_number: str,
    payload: schemas.UnitShooterCreateRequest,
    current_user: models.User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Add a candidate to an editable unit (instructor/developer)."""
    unit = await _get_unit(db, _clean_unit(unit_number))
    if unit.is_display_only:
        raise HTTPException(status_code=403, detail="Unit is display-only")
    await check_unit_access(current_user, unit.unit_number, db)

    shooter_id = payload.shooter_id.strip()
    existing = (
        await db.execute(
            select(models.Shooter).where(
                models.Shooter.shooter_id == shooter_id
            )
        )
    ).scalars().first()
    if existing is not None:
        raise HTTPException(status_code=409, detail="Shooter ID already exists")

    shooter = models.Shooter(
        unit_number=unit.unit_number,
        shooter_id=shooter_id,
        shooter_name=payload.shooter_name.strip(),
        rank=payload.rank or "Pvt",
        badge_number=(payload.badge_number or shooter_id).strip(),
        status=payload.status or "Ready",
        current_weapon="INSAS",
        joined_date=date.today(),
        user_id=payload.user_id,
    )
    db.add(shooter)
    await db.commit()
    await db.refresh(shooter)
    return shooter


@router.patch(
    "/units/{unit_number}/shooters/{shooter_id}",
    response_model=schemas.UnitShooterResponse,
    dependencies=[Depends(require_instructor)],
)
async def move_unit_shooter(
    unit_number: str,
    shooter_id: str,
    payload: schemas.UnitShooterMoveRequest,
    current_user: models.User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Move a candidate between units (instructor/developer)."""
    source = await _get_unit(db, _clean_unit(unit_number))
    if source.is_display_only:
        raise HTTPException(status_code=403, detail="Unit is display-only")
    await check_unit_access(current_user, source.unit_number, db)

    target = await _get_unit(db, _clean_unit(payload.unit_number))
    if target.is_display_only:
        raise HTTPException(status_code=403, detail="Target unit is display-only")
    await check_unit_access(current_user, target.unit_number, db)

    shooter = (
        await db.execute(
            select(models.UnitShooter).where(
                models.UnitShooter.unit_number == source.unit_number,
                models.UnitShooter.shooter_id == shooter_id,
            )
        )
    ).scalars().first()
    if shooter is None:
        raise HTTPException(status_code=404, detail="Candidate not found in unit")

    shooter.unit_number = target.unit_number
    await db.commit()
    await db.refresh(shooter)
    return shooter


@router.delete(
    "/units/{unit_number}/shooters/{shooter_id}",
    dependencies=[Depends(require_instructor)],
)
async def remove_unit_shooter(
    unit_number: str,
    shooter_id: str,
    current_user: models.User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Remove a candidate from an editable unit (instructor/developer)."""
    unit = await _get_unit(db, _clean_unit(unit_number))
    if unit.is_display_only:
        raise HTTPException(status_code=403, detail="Unit is display-only")
    await check_unit_access(current_user, unit.unit_number, db)

    shooter = (
        await db.execute(
            select(models.UnitShooter).where(
                models.UnitShooter.unit_number == unit.unit_number,
                models.UnitShooter.shooter_id == shooter_id,
            )
        )
    ).scalars().first()
    if shooter is None:
        raise HTTPException(status_code=404, detail="Candidate not found in unit")

    # Shooter session records reference the roster row with RESTRICT, so a
    # deliberate roster removal must clear the history it owns first.
    await db.execute(
        delete(models.ShooterSessionRecord).where(
            models.ShooterSessionRecord.shooter_id == shooter.shooter_id
        )
    )
    await db.delete(shooter)
    await db.commit()
    return {"success": True, "shooter_id": shooter_id}


def _format_session_date(value) -> str | None:
    if value is None:
        return None
    if isinstance(value, datetime):
        return value.strftime("%b %d, %Y")
    if isinstance(value, date):
        return value.strftime("%b %d, %Y")
    return str(value)


@router.get(
    "/shooters/{shooter_id}/latest-image",
    dependencies=[Depends(get_current_user)],
)
async def get_latest_shooter_image(
    shooter_id: str, request: Request, db: AsyncSession = Depends(get_db)
):
    """Latest captured image for the candidate's unit.

    Images are session-scoped on the workstation. The candidate detail view
    needs one representative image; the newest image from the newest session
    of the candidate's unit is the truthful choice. When none exists the
    response carries ``image_url: null`` instead of inventing an image.
    """
    shooter = (
        await db.execute(
            select(models.UnitShooter).where(
                (models.UnitShooter.shooter_id == shooter_id)
                | (models.UnitShooter.badge_number == shooter_id)
                | (models.UnitShooter.shooter_name == shooter_id)
            )
        )
    ).scalars().first()
    if shooter is None:
        raise HTTPException(status_code=404, detail="Candidate not found")

    image = (
        await db.execute(
            select(models.Image, models.Session)
            .join(models.Session, models.Image.session_id == models.Session.id)
            .where(models.Session.unit_number == shooter.unit_number)
            .order_by(models.Image.created_at.desc())
            .limit(1)
        )
    ).first()

    if image is None:
        return {
            "image_url": None,
            "image_type": None,
            "session_id": None,
            "session_date": None,
            "created_at": None,
        }

    image_row, session = image
    base = str(request.base_url).rstrip("/")
    file_path = image_row.file_path or ""
    if file_path.startswith("http://") or file_path.startswith("https://"):
        image_url = file_path
    else:
        image_url = base + (file_path if file_path.startswith("/") else "/" + file_path)

    return {
        "image_url": image_url,
        "image_type": image_row.image_type,
        "session_id": session.id,
        "session_date": _format_session_date(session.session_date),
        "created_at": image_row.created_at.isoformat() if image_row.created_at else None,
    }


def _write_demo_target_image(session_id: str) -> str:
    """Create a deterministic demo target frame for a demo session.

    The real pipeline writes captures through the camera; the phone-driven
    demo session has no camera frame yet, so the detail view would otherwise
    have nothing to show. This is explicitly a demo artefact (only written
    for the editable demo unit) and is served from the normal upload mount.
    """

    demo_dir = os.path.join(settings.UPLOAD_DIR, "demo")
    os.makedirs(demo_dir, exist_ok=True)
    filename = f"{session_id}.png"
    path = os.path.join(demo_dir, filename)

    size = 900
    image = np.zeros((size, size, 3), dtype=np.uint8)
    image[:, :] = (28, 30, 34)
    center = (size // 2, size // 2)
    # Outer ring, scoring rings, and a visible black aiming mark.
    for radius, colour, thickness in (
        (380, (235, 235, 235), 4),
        (300, (200, 200, 200), 3),
        (220, (120, 180, 255), 3),
        (140, (200, 200, 200), 3),
        (60, (80, 80, 80), -1),
    ):
        cv2.circle(image, center, radius, colour, thickness, lineType=cv2.LINE_AA)
    cv2.line(image, (center[0] - 24, center[1]), (center[0] + 24, center[1]), (20, 20, 20), 2)
    cv2.line(image, (center[0], center[1] - 24), (center[0], center[1] + 24), (20, 20, 20), 2)
    cv2.putText(
        image,
        "TARIS DEMO",
        (28, size - 28),
        cv2.FONT_HERSHEY_SIMPLEX,
        0.9,
        (180, 180, 180),
        2,
        cv2.LINE_AA,
    )
    cv2.imwrite(path, image)

    # main.py mounts uploads at /static/uploads; keep the URL relative so the
    # caller can prefix its own base URL.
    return f"/static/uploads/demo/{filename}"


@router.post(
    "/sessions/start-now",
    response_model=schemas.SessionResponse,
    dependencies=[Depends(require_session_operator)],
)
async def start_session_now(
    payload: schemas.MobileSessionStart,
    current_user: models.User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Create and immediately activate a session from the instructor phone."""
    unit_number = _clean_unit(payload.unit_number)
    unit = await _get_unit(db, unit_number)
    if unit.is_display_only:
        raise HTTPException(status_code=403, detail="Unit is display-only")
    await check_unit_access(current_user, unit.unit_number, db)

    # One active session at a time, matching the workstation behaviour.
    await db.execute(
        update(models.Session)
        .where(models.Session.status == "active")
        .values(status="completed", updated_at=datetime.utcnow())
    )

    target_type = (payload.target_type or "figure_eleven").strip() or "figure_eleven"
    session = models.Session(
        name=(payload.name or f"Session {unit_number}").strip(),
        description=f"Started from instructor phone · unit {unit_number}",
        status="active",
        target_type=target_type,
        bullet_caliber=5.56,
        session_range=payload.session_range,
        drill_type=payload.drill_type,
        bullets_per_drill=payload.bullets_per_drill,
        unit_number=unit_number,
        session_date=date.today(),
        target_count=payload.target_count or 20,
    )
    db.add(session)
    await db.commit()
    await db.refresh(session)

    # The demo unit gets a demo target frame so candidate detail has an image.
    if unit_number == DEMO_UNIT:
        try:
            relative_path = _write_demo_target_image(session.id)
            db.add(
                models.Image(
                    session_id=session.id,
                    image_type="capture",
                    file_path=relative_path,
                    metadata_json={"source": "mobile-demo"},
                )
            )
            await db.commit()
        except Exception:
            # A demo image failure must never prevent the session start.
            await db.rollback()

    await db.refresh(session)
    return session


@router.get("/shooters/me", response_model=schemas.ShooterMeResponse)
async def get_my_shooter_profile(
    current_user: models.User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Get the profile, assigned unit, and performance for the logged-in shooter."""
    shooter = (
        await db.execute(
            select(models.Shooter).where(
                (models.Shooter.user_id == current_user.id)
                | (models.Shooter.shooter_id == current_user.username)
                | (models.Shooter.badge_number == current_user.username)
            )
        )
    ).scalars().first()
    if shooter is None:
        raise HTTPException(
            status_code=404,
            detail="No shooter profile linked to this user account",
        )

    # Auto-link user_id if not linked yet
    if shooter.user_id is None:
        shooter.user_id = current_user.id
        await db.commit()
        await db.refresh(shooter)

    unit = await db.get(models.Unit, shooter.unit_number)
    unit_display = unit.display_name if unit else shooter.unit_number

    records = (
        await db.execute(
            select(models.ShooterSessionRecord).where(
                models.ShooterSessionRecord.shooter_id == shooter.shooter_id
            )
        )
    ).scalars().all()

    scores = [r.total_score for r in records if r.total_score is not None]
    avg_score = round(sum(scores) / len(scores), 1) if scores else None

    points_count = (
        await db.execute(
            select(func.count(models.SessionPoint.id)).where(
                models.SessionPoint.shooter_id == shooter.shooter_id
            )
        )
    ).scalar() or 0

    return schemas.ShooterMeResponse(
        shooter=schemas.ShooterResponse.model_validate(shooter),
        unit_display_name=unit_display,
        total_shots=points_count,
        average_score=avg_score,
        recent_sessions_count=len(records),
    )

