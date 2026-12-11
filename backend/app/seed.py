from sqlalchemy import select
from sqlalchemy.orm import Session

from .models import Institution, User
from .security import hash_password

DEMO_INSTITUTIONS = [
    ("PSIT Kanpur (Demo)", "AICTE-DEMO-PSIT"),
    ("Sanchay Institute of Technology (Fictional)", "AICTE-DEMO-002"),
    ("North Valley College (Fictional)", "AICTE-DEMO-003"),
]

DEMO_USERS = [
    ("admin@sanchay.demo", "System Administrator", "admin", None, False, "SanchayAdmin!23"),
    ("senior.officer@sanchay.demo", "Senior Regulation Bureau Officer", "officer", None, True, "SanchayOfficer!23"),
    ("officer@sanchay.demo", "Regulation Bureau Officer", "officer", None, False, "SanchayOfficer!23"),
    ("institution@sanchay.demo", "PSIT Kanpur Institution User", "institution", "AICTE-DEMO-PSIT", False, "SanchayInstitution!23"),
    ("institution2@sanchay.demo", "Sanchay Institute Institution User", "institution", "AICTE-DEMO-002", False, "SanchayInstitution!23"),
    ("institution3@sanchay.demo", "North Valley Institution User", "institution", "AICTE-DEMO-003", False, "SanchayInstitution!23"),
]


def seed_demo_data(db: Session) -> None:
    institutions: dict[str, Institution] = {}
    for name, aicte_id in DEMO_INSTITUTIONS:
        institution = db.scalar(select(Institution).where(Institution.aicte_id == aicte_id))
        if institution is None:
            institution = Institution(name=name, aicte_id=aicte_id)
            db.add(institution)
            db.flush()
        institutions[aicte_id] = institution

    for email, full_name, role, aicte_id, is_senior, password in DEMO_USERS:
        user = db.scalar(select(User).where(User.email == email))
        if user is None:
            db.add(
                User(
                    institution_id=institutions[aicte_id].id if aicte_id else None,
                    email=email,
                    full_name=full_name,
                    role=role,
                    is_senior=is_senior,
                    password_hash=hash_password(password),
                )
            )
    db.commit()
