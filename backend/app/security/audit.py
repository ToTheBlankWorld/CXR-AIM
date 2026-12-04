from app.models.models import AuditLog
from sqlalchemy.ext.asyncio import AsyncSession


async def write_audit(db: AsyncSession, action: str, username=None, detail=None, ip_address=None, user_agent=None) -> None:
    entry = AuditLog(action=action, username=username, detail=detail, ip_address=ip_address, user_agent=user_agent)
    db.add(entry)
    await db.flush()