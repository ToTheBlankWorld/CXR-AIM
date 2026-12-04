from enum import Enum

class UserRole(str, Enum):
    SHOOTER = "shooter"
    INSTRUCTOR = "instructor"
    TECHNICIAN = "technician"
    DEVELOPER = "developer"

ALL_ROLES = [role.value for role in UserRole]

PUBLIC_SIGNUP_ROLES = [UserRole.SHOOTER.value, UserRole.INSTRUCTOR.value, UserRole.TECHNICIAN.value]

DEVELOPER_ROLE = UserRole.DEVELOPER.value
TECHNICIAN_ROLE = UserRole.TECHNICIAN.value
INSTRUCTOR_ROLE = UserRole.INSTRUCTOR.value

ROLE_CHECK_SQL = "role IN ('shooter','instructor','technician','developer')"