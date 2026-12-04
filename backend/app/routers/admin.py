from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.roles import DEVELOPER_ROLE, INSTRUCTOR_ROLE
from app.models import models
from app.models.models import AccountRequest, AuditLog, Instructor, Shooter, Unit, UnitInstructor, User
from app.schemas import schemas
from app.schemas.schemas import (
    AccountRequestDecisionRequest,
    AccountRequestResponse,
    AuditLogResponse,
    InstructorAssignUnitRequest,
    InstructorResponse,
    PasswordChangeRequest,
    UnitInstructorResponse,
    UnitShooterMoveRequest,
    UserAssignShooterRequest,
    UserCreateRequest,
    UserResponse,
    UserUpdateRequest,
)
from app.security.audit import write_audit
from app.security.dependencies import get_client_ip, get_db, require_developer
from app.security.password import hash_password

router = APIRouter(prefix="/admin", tags=["admin"], dependencies=[Depends(require_developer)])


async def _count_active_developers(db: AsyncSession) -> int:
    result = await db.execute(
        select(func.count()).select_from(User).where(
            User.role == DEVELOPER_ROLE, User.is_active.is_(True)
        )
    )
    return result.scalar_one()


@router.get("/users", response_model=list[UserResponse])
async def list_users(
    limit: int | None = Query(default=None, ge=1, le=1000),
    offset: int = Query(default=0, ge=0),
    db: AsyncSession = Depends(get_db),
):
    """Lists users (newest first). Optional limit/offset paginate; when
    omitted the full list is returned (historical behavior preserved)."""
    query = select(User).order_by(User.created_at.desc())
    if offset:
        query = query.offset(offset)
    if limit is not None:
        query = query.limit(limit)
    result = await db.execute(query)
    return result.scalars().all()


@router.get("/users/{user_id}", response_model=UserResponse)
async def get_user(user_id: str, db: AsyncSession = Depends(get_db)):
    user = await db.get(User, user_id)
    if user is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found")
    return user


@router.post("/users/register", response_model=UserResponse, status_code=status.HTTP_201_CREATED)
async def register_user(
    payload: UserCreateRequest,
    request: Request,
    db: AsyncSession = Depends(get_db),
):
    """Creates a user (developer-only). The pre-check gives the friendly
    409; the unique constraint is the authoritative guard — concurrent
    duplicates that slip past the check surface as IntegrityError at
    flush and are mapped to the same 409 (never a 500, never a partial
    write: the transaction rolls back)."""
    existing = await db.execute(select(User).where(User.username == payload.username.strip()))
    if existing.scalar_one_or_none() is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT, detail="Username already registered"
        )
    user = User(
        username=payload.username.strip(),
        password_hash=hash_password(payload.password),
        role=payload.role,
        is_active=True,
    )
    db.add(user)
    try:
        await db.flush()
        if user.role == INSTRUCTOR_ROLE:
            instructor = Instructor(
                user_id=user.id,
                name=user.username,
                rank="Instructor",
                badge_number=f"INST-{user.username[:8]}",
                is_active=True,
            )
            db.add(instructor)
        await write_audit(
            db, "USER_CREATED", username=user.username,
            detail=f"Role: {user.role}", ip_address=get_client_ip(request),
            user_agent=request.headers.get("user-agent"),
        )
        await db.commit()
    except IntegrityError:
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT, detail="Username already registered"
        )
    await db.refresh(user)
    return user


@router.patch("/users/{user_id}", response_model=UserResponse)
async def update_user(
    user_id: str,
    payload: UserUpdateRequest,
    current_user: User = Depends(require_developer),
    request: Request = None,
    db: AsyncSession = Depends(get_db),
):
    user = await db.get(User, user_id)
    if user is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found")

    changes = []
    if payload.role is not None and payload.role != user.role:
        await _guard_last_developer(db, user, removing_role=True, requested_role=payload.role)
        changes.append(f"role: {user.role} -> {payload.role}")
        user.role = payload.role
    if payload.is_active is not None and payload.is_active != user.is_active:
        await _guard_last_developer(db, user, deactivating=not payload.is_active)
        changes.append(f"active: {user.is_active} -> {payload.is_active}")
        user.is_active = payload.is_active

    if changes:
        await write_audit(
            db, "USER_UPDATED", username=user.username, detail="; ".join(changes),
            ip_address=get_client_ip(request), user_agent=request.headers.get("user-agent"),
        )
        await db.commit()

    await db.refresh(user)
    return user


@router.post("/users/{user_id}/password")
async def set_user_password(
    user_id: str,
    payload: PasswordChangeRequest,
    current_user: User = Depends(require_developer),
    request: Request = None,
    db: AsyncSession = Depends(get_db),
):
    user = await db.get(User, user_id)
    if user is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found")
    user.password_hash = hash_password(payload.new_password)
    await write_audit(
        db, "PASSWORD_CHANGED", username=user.username,
        detail="Password reset by developer", ip_address=get_client_ip(request),
        user_agent=request.headers.get("user-agent"),
    )
    await db.commit()
    return {"detail": "Password updated"}


@router.post("/users/{user_id}/activate", response_model=UserResponse)
async def activate_user(user_id: str, request: Request, db: AsyncSession = Depends(get_db)):
    user = await db.get(User, user_id)
    if user is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found")
    if not user.is_active:
        user.is_active = True
        await write_audit(
            db, "ACCOUNT_ACTIVATED", username=user.username,
            ip_address=get_client_ip(request), user_agent=request.headers.get("user-agent"),
        )
        await db.commit()
    await db.refresh(user)
    return user


@router.post("/users/{user_id}/deactivate", response_model=UserResponse)
async def deactivate_user(
    user_id: str,
    current_user: User = Depends(require_developer),
    request: Request = None,
    db: AsyncSession = Depends(get_db),
):
    user = await db.get(User, user_id)
    if user is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found")
    if not user.is_active:
        await db.refresh(user)
        return user

    await _guard_last_developer(db, user, deactivating=True)
    if user.id == current_user.id:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT, detail="You cannot deactivate your own account"
        )
    user.is_active = False
    await write_audit(
        db, "ACCOUNT_DEACTIVATED", username=user.username,
        ip_address=get_client_ip(request), user_agent=request.headers.get("user-agent"),
    )
    await db.commit()
    await db.refresh(user)
    return user


@router.delete("/users/{user_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_user(
    user_id: str,
    current_user: User = Depends(require_developer),
    request: Request = None,
    db: AsyncSession = Depends(get_db),
):
    user = await db.get(User, user_id)
    if user is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found")
    if user.id == current_user.id:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="You cannot delete your own account")
    await _guard_last_developer(db, user, removing_role=True, requested_role=None)
    await write_audit(
        db, "USER_DELETED", username=user.username,
        ip_address=get_client_ip(request), user_agent=request.headers.get("user-agent"),
    )
    await db.delete(user)
    await db.commit()
    return None


@router.get("/account-requests", response_model=list[AccountRequestResponse])
async def list_account_requests(
    status: str = Query(default="pending", pattern="^(pending|approved|rejected|all)$"),
    db: AsyncSession = Depends(get_db),
):
    query = select(AccountRequest).order_by(AccountRequest.requested_at.desc())
    if status != "all":
        query = query.where(AccountRequest.status == status)
    result = await db.execute(query)
    return result.scalars().all()


@router.post("/account-requests/{request_id}/approve", response_model=UserResponse)
async def approve_account_request(
    request_id: str,
    body: PasswordChangeRequest | None = None,
    current_user: User = Depends(require_developer),
    request: Request = None,
    db: AsyncSession = Depends(get_db),
):
    """Approves an account request, creating the user.

    Contract: OMIT the body (or send no JSON) to create the account
    DISABLED with an unusable placeholder password; send
    `{"new_password": ...}` to create it ACTIVE. An explicitly empty
    object is rejected (422) — omission and `{}` are not the same, so
    clients must not send `{}` for the disabled path.
    """
    account_request = await db.get(AccountRequest, request_id)
    if account_request is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Account request not found")
    if account_request.status != "pending":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT, detail=f"Request already {account_request.status}"
        )

    username = account_request.username
    existing = await db.execute(select(User).where(User.username == username))
    if existing.scalar_one_or_none() is not None:
        account_request.status = "rejected"
        account_request.decided_at = datetime.utcnow()
        account_request.decided_by = current_user.username
        account_request.reason = "Username already registered"
        await db.flush()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT, detail="A user with this username already exists"
        )

    new_user = User(
        username=username,
        password_hash=hash_password(body.new_password) if body else hash_password("PLACEHOLDER-DISABLED"),
        role=account_request.requested_role,
        is_active=body is not None,
    )
    db.add(new_user)
    await db.flush()

    if new_user.role == INSTRUCTOR_ROLE:
        instructor = Instructor(
            user_id=new_user.id,
            name=account_request.full_name or account_request.username,
            rank="Instructor",
            badge_number=f"INST-{username[:8]}",
            is_active=True,
        )
        db.add(instructor)
    elif new_user.role == "shooter":
        shooter = (
            await db.execute(
                select(Shooter).where(
                    (Shooter.badge_number == username)
                    | (Shooter.shooter_id == username)
                )
            )
        ).scalars().first()
        if shooter is not None and shooter.user_id is None:
            shooter.user_id = new_user.id

    account_request.status = "approved"
    account_request.decided_at = datetime.utcnow()
    account_request.decided_by = current_user.username

    await write_audit(
        db, "ACCOUNT_APPROVED", username=username,
        detail=f"Requested role: {account_request.requested_role}",
        ip_address=get_client_ip(request), user_agent=request.headers.get("user-agent"),
    )
    await write_audit(
        db, "USER_CREATED", username=username,
        detail=f"Role: {account_request.requested_role}, via account request approval",
        ip_address=get_client_ip(request), user_agent=request.headers.get("user-agent"),
    )
    try:
        await db.flush()
        await db.commit()
    except IntegrityError:
        # Lost a concurrent-approval race on the username uniqueness
        # constraint: roll back cleanly and report a conflict, never a 500.
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT, detail="A user with this username already exists"
        )
    await db.refresh(new_user)
    return new_user


@router.post("/account-requests/{request_id}/reject")
async def reject_account_request(
    request_id: str,
    body: AccountRequestDecisionRequest,
    current_user: User = Depends(require_developer),
    request: Request = None,
    db: AsyncSession = Depends(get_db),
):
    account_request = await db.get(AccountRequest, request_id)
    if account_request is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Account request not found")
    if account_request.status != "pending":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT, detail=f"Request already {account_request.status}"
        )
    account_request.status = "rejected"
    account_request.decided_at = datetime.utcnow()
    account_request.decided_by = current_user.username
    account_request.reason = body.reason
    await write_audit(
        db, "ACCOUNT_REJECTED", username=account_request.username,
        detail=body.reason or "No reason given",
        ip_address=get_client_ip(request), user_agent=request.headers.get("user-agent"),
    )
    await db.commit()
    return {"detail": "Request rejected"}


@router.get("/audit-logs", response_model=list[AuditLogResponse])
async def list_audit_logs(
    action: str = Query(default=None),
    limit: int = Query(default=100, ge=1, le=1000),
    offset: int = Query(default=0, ge=0),
    db: AsyncSession = Depends(get_db),
):
    query = select(AuditLog)
    if action:
        query = query.where(AuditLog.action == action)
    query = query.order_by(AuditLog.created_at.desc()).offset(offset).limit(limit)
    result = await db.execute(query)
    return result.scalars().all()


async def _guard_last_developer(
    db: AsyncSession,
    target: User,
    removing_role: bool = False,
    deactivating: bool = False,
    requested_role: str | None = None,
):
    if target.role != DEVELOPER_ROLE:
        return
    still_developer = not removing_role or (requested_role == DEVELOPER_ROLE)
    still_active = not deactivating
    if still_developer and still_active:
        return
    active_developers = await _count_active_developers(db)
    if active_developers <= 1:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Cannot remove the last active developer",
        )


# --- Instructor & Unit Assignment Management (Developer Only) ---

@router.get("/instructors", response_model=list[InstructorResponse])
async def list_instructors(db: AsyncSession = Depends(get_db)):
    """List all instructor profiles and their assigned units (developer only)."""
    instructors = (
        await db.execute(select(Instructor).order_by(Instructor.created_at.desc()))
    ).scalars().all()

    result = []
    for inst in instructors:
        assigned = (
            await db.execute(
                select(UnitInstructor.unit_number).where(
                    UnitInstructor.instructor_id == inst.id
                )
            )
        ).scalars().all()
        dto = InstructorResponse.model_validate(inst)
        dto.assigned_units = list(assigned)
        result.append(dto)
    return result


@router.post("/instructors/{instructor_id}/units", response_model=UnitInstructorResponse)
async def assign_instructor_to_unit(
    instructor_id: str,
    payload: InstructorAssignUnitRequest,
    db: AsyncSession = Depends(get_db),
):
    """Assign an instructor to a unit (developer only)."""
    instructor = await db.get(Instructor, instructor_id)
    if instructor is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Instructor not found")

    unit = await db.get(Unit, payload.unit_number.strip())
    if unit is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Unit not found")

    existing = (
        await db.execute(
            select(UnitInstructor).where(
                UnitInstructor.unit_number == unit.unit_number,
                UnitInstructor.instructor_id == instructor.id,
            )
        )
    ).scalar_one_or_none()

    if existing is not None:
        return UnitInstructorResponse(
            id=existing.id,
            unit_number=existing.unit_number,
            instructor_id=existing.instructor_id,
            role=existing.role,
            assigned_at=existing.assigned_at,
            instructor_name=instructor.name,
        )

    assignment = UnitInstructor(
        unit_number=unit.unit_number,
        instructor_id=instructor.id,
        role=payload.role or "primary",
    )
    db.add(assignment)
    await db.commit()
    await db.refresh(assignment)

    return UnitInstructorResponse(
        id=assignment.id,
        unit_number=assignment.unit_number,
        instructor_id=assignment.instructor_id,
        role=assignment.role,
        assigned_at=assignment.assigned_at,
        instructor_name=instructor.name,
    )


@router.delete("/instructors/{instructor_id}/units/{unit_number}")
async def unassign_instructor_from_unit(
    instructor_id: str,
    unit_number: str,
    db: AsyncSession = Depends(get_db),
):
    """Unassign an instructor from a unit (developer only)."""
    assignment = (
        await db.execute(
            select(UnitInstructor).where(
                UnitInstructor.unit_number == unit_number.strip(),
                UnitInstructor.instructor_id == instructor_id,
            )
        )
    ).scalar_one_or_none()

    if assignment is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Assignment not found")

    await db.delete(assignment)
    await db.commit()
    return {"success": True, "detail": "Instructor unassigned from unit"}


@router.post("/shooters/{shooter_id}/assign-user")
async def assign_user_to_shooter(
    shooter_id: str,
    payload: UserAssignShooterRequest,
    db: AsyncSession = Depends(get_db),
):
    """Link an existing system user account to a shooter profile (developer only)."""
    shooter = (
        await db.execute(select(Shooter).where(Shooter.shooter_id == shooter_id.strip()))
    ).scalars().first()
    if shooter is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Shooter not found")

    user = await db.get(User, payload.user_id.strip())
    if user is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found")

    shooter.user_id = user.id
    await db.commit()
    await db.refresh(shooter)
    return {"success": True, "shooter_id": shooter.shooter_id, "user_id": shooter.user_id}


@router.post("/shooters/{shooter_id}/move-unit")
async def admin_move_shooter_unit(
    shooter_id: str,
    payload: UnitShooterMoveRequest,
    db: AsyncSession = Depends(get_db),
):
    """Move a candidate to another unit (developer only)."""
    shooter = (
        await db.execute(select(Shooter).where(Shooter.shooter_id == shooter_id.strip()))
    ).scalars().first()
    if shooter is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Shooter not found")

    target_unit = await db.get(Unit, payload.unit_number.strip())
    if target_unit is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Target unit not found")

    shooter.unit_number = target_unit.unit_number
    await db.commit()
    await db.refresh(shooter)
    return {"success": True, "shooter_id": shooter.shooter_id, "unit_number": shooter.unit_number}

