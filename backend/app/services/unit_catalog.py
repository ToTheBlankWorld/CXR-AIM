"""Unit catalog + demo roster bootstrap.

The mobile instructor/developer surfaces need explicit unit metadata that
the legacy roster tables never stored:

* a unit can exist without shooters (newly created units, or a demo unit
  that is awaiting its first candidate), and
* the legacy Tamil rosters are reference/display data and must never be
  edited from a phone.

This module keeps that catalog idempotent. It is safe to call on every read:
the first call creates the missing rows, subsequent calls are a no-op.
"""

from datetime import date
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.roles import INSTRUCTOR_ROLE
from app.models import models

DEMO_UNIT = "Demo Unit"

# Reference rosters from the workstation demo data. These units are shown
# in the app for context only; mutations are rejected server-side.
DISPLAY_ONLY_UNITS = {"Delta-3", "1A", "1B"}

# A small, explicitly editable demo roster. The names mirror the team the
# app is being validated with, so the candidate picker is meaningful during
# a live demonstration.
DEMO_SHOOTERS = (
    ("DEMO-NAR", "Nareen", "Cadet", "Active"),
    ("DEMO-JOE", "Joel", "Cadet", "Ready"),
    ("DEMO-HAR", "Harsha", "Cadet", "Ready"),
)


async def ensure_unit_catalog(db: AsyncSession) -> dict[str, models.Unit]:
    """Create missing unit-catalog rows, instructor profiles, and the demo roster.

    Returns the catalog keyed by unit number. The caller may commit; this
    helper commits only when it actually changed something so read-only
    endpoints stay read-only in the steady state.
    """

    changed = False
    demo_unit_created = False

    unit_rows = (await db.execute(select(models.Unit))).scalars().all()
    units = {unit.unit_number: unit for unit in unit_rows}

    # Ensure baseline reference units and demo unit exist in catalog
    known_units = set(DISPLAY_ONLY_UNITS)
    known_units.add(DEMO_UNIT)

    # Also discover any units from shooters
    shooter_units = (
        await db.execute(select(models.Shooter.unit_number).distinct())
    ).all()
    for row in shooter_units:
        if row[0]:
            known_units.add(row[0].strip())

    for unit_number in sorted(known_units):
        if unit_number in units:
            continue
        unit = models.Unit(
            unit_number=unit_number,
            display_name=unit_number,
            is_display_only=unit_number in DISPLAY_ONLY_UNITS,
        )
        db.add(unit)
        units[unit_number] = unit
        changed = True
        if unit_number == DEMO_UNIT:
            demo_unit_created = True

    # Ensure Instructor profile exists for any user with instructor role
    instructor_users = (
        await db.execute(select(models.User).where(models.User.role == INSTRUCTOR_ROLE))
    ).scalars().all()

    for u in instructor_users:
        inst = (
            await db.execute(select(models.Instructor).where(models.Instructor.user_id == u.id))
        ).scalar_one_or_none()
        if inst is None:
            inst = models.Instructor(
                user_id=u.id,
                name=u.username,
                rank="Instructor",
                badge_number=f"INST-{u.username[:8]}",
                is_active=True,
            )
            db.add(inst)
            changed = True

    await db.flush()

    # Auto-assign default seeded demo instructor to Demo Unit if present and not assigned
    demo_inst = (
        await db.execute(
            select(models.Instructor).join(models.User).where(models.User.username == "instructor")
        )
    ).scalar_one_or_none()
    if demo_inst:
        existing_assign = (
            await db.execute(
                select(models.UnitInstructor).where(
                    models.UnitInstructor.unit_number == DEMO_UNIT,
                    models.UnitInstructor.instructor_id == demo_inst.id,
                )
            )
        ).scalar_one_or_none()
        if existing_assign is None:
            db.add(
                models.UnitInstructor(
                    unit_number=DEMO_UNIT,
                    instructor_id=demo_inst.id,
                    role="primary",
                )
            )
            changed = True

    # Seed demo shooters
    existing_ids = {
        row[0]
        for row in (
            await db.execute(select(models.Shooter.shooter_id))
        ).all()
    }

    if demo_unit_created or not any(s_id in existing_ids for s_id, _, _, _ in DEMO_SHOOTERS):
        for shooter_id, name, rank, status in DEMO_SHOOTERS:
            if shooter_id in existing_ids:
                continue
            db.add(
                models.Shooter(
                    unit_number=DEMO_UNIT,
                    shooter_id=shooter_id,
                    shooter_name=name,
                    rank=rank,
                    badge_number=shooter_id,
                    status=status,
                    current_weapon="INSAS",
                    joined_date=date(2026, 1, 1),
                )
            )
            changed = True

    if changed:
        await db.commit()
        units = {
            unit.unit_number: unit
            for unit in (await db.execute(select(models.Unit))).scalars().all()
        }

    return units
