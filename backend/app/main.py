import base64
import binascii
import json
import os
import uuid
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from pathlib import Path
from typing import Annotated

from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from apscheduler.schedulers.background import BackgroundScheduler
from fastapi import Depends, FastAPI, File, HTTPException, Query, UploadFile, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from .audit import append_audit, verify_audit_chain
from .config import Settings, get_settings
from .database import Base, build_engine, build_session_factory
from .models import (
    AuthSession,
    AuditEvent,
    BankConfirmation,
    FDR,
    Institution,
    LoginAttempt,
    Notification,
    SimulatedClock,
    Upload,
    User,
    utc_now,
)
from .schemas import (
    AdminUserCreate,
    AuditVerificationResponse,
    BankVerificationRequest,
    ClockResponse,
    ClockUpdate,
    DashboardResponse,
    FDRCreate,
    FDRResponse,
    LoginRequest,
    NotificationResponse,
    PasswordReset,
    ProfileUpdate,
    SettingsUpdate,
    SignUpRequest,
    TokenResponse,
    TransitionRequest,
    UserResponse,
    VerificationResponse,
)
from .security import create_access_token, decode_access_token, hash_password, verify_password
from .seed import seed_demo_data

bearer = HTTPBearer(auto_error=False)
TRANSITIONS = {
    "Submitted": {"Under Verification"},
    "Under Verification": set(),
    "Active": {"Expiring"},
    "Expiring": {"Matured", "Renewed"},
    "Matured": {"Renewed", "Release Requested"},
    "Renewed": {"Active", "Release Requested"},
    "Release Requested": {"Released"},
    "Released": set(),
}
ROLES = {"institution", "officer", "admin"}
BANK_DISCREPANCY_MESSAGES = {
    "Bank reference does not match FDR number",
    "Bank name does not match",
    "Principal amount does not match",
    "Maturity date does not match",
}


def _aes_key(settings: Settings) -> bytes:
    if not settings.upload_encryption_key:
        raise RuntimeError("UPLOAD_ENCRYPTION_KEY must be configured in .env")
    try:
        key = base64.urlsafe_b64decode(settings.upload_encryption_key.encode("ascii"))
    except (ValueError, UnicodeEncodeError, binascii.Error) as exc:
        raise RuntimeError("UPLOAD_ENCRYPTION_KEY must be base64-encoded AES key material") from exc
    if len(key) != 32:
        raise RuntimeError("UPLOAD_ENCRYPTION_KEY must decode to exactly 32 bytes")
    return key


def _clock(db: Session, institution_id: int) -> datetime:
    state = db.scalar(
        select(SimulatedClock).where(SimulatedClock.institution_id == institution_id)
    )
    if state is not None and state.frozen_at is not None:
        value = state.frozen_at
        return value.replace(tzinfo=timezone.utc) if value.tzinfo is None else value
    return datetime.now(timezone.utc)


def _get_or_create_clock(db: Session, settings: Settings, institution_id: int) -> SimulatedClock:
    clock = db.scalar(
        select(SimulatedClock).where(SimulatedClock.institution_id == institution_id)
    )
    if clock is None:
        initial = datetime.fromisoformat(settings.clock_start) if settings.clock_start else None
        if initial is not None and initial.tzinfo is None:
            initial = initial.replace(tzinfo=timezone.utc)
        clock = SimulatedClock(institution_id=institution_id, frozen_at=initial)
        db.add(clock)
        db.flush()
    return clock


def _record_login(db: Session, email: str, institution_id: int | None, success: bool, reason: str) -> None:
    db.add(
        LoginAttempt(
            email=email,
            institution_id=institution_id,
            successful=success,
            reason=reason,
        )
    )
    append_audit(
        db,
        action="auth.login",
        entity_type="user",
        entity_id=email,
        institution_id=institution_id,
        actor_user_id=None,
        details={"successful": success, "reason": reason},
    )


def create_app(
    settings: Settings | None = None,
    *,
    database_url: str | None = None,
    seed_demo: bool | None = None,
) -> FastAPI:
    settings = settings or get_settings()
    if not settings.jwt_secret or len(settings.jwt_secret) < 32 or settings.jwt_secret.startswith("replace-"):
        raise RuntimeError("JWT_SECRET must be set to a random secret of at least 32 characters in .env")
    _aes_key(settings)
    engine = build_engine(database_url or settings.database_url)
    session_factory = build_session_factory(engine)
    should_seed = settings.seed_demo if seed_demo is None else seed_demo
    uploads_root = Path(settings.upload_dir).resolve()

    def db_dependency():
        db = session_factory()
        try:
            yield db
        finally:
            db.close()

    def current_user(
        credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer)],
        db: Annotated[Session, Depends(db_dependency)],
    ) -> User:
        if credentials is None or credentials.scheme.lower() != "bearer":
            raise HTTPException(status_code=401, detail="Authentication required", headers={"WWW-Authenticate": "Bearer"})
        try:
            user_id, session_id = decode_access_token(credentials.credentials, settings)
        except ValueError as exc:
            raise HTTPException(status_code=401, detail=str(exc), headers={"WWW-Authenticate": "Bearer"}) from exc
        token_session = db.get(AuthSession, session_id)
        if token_session is None or token_session.revoked_at is not None:
            raise HTTPException(status_code=401, detail="Session has been signed out")
        user = db.get(User, user_id)
        if user is None or not user.is_active:
            raise HTTPException(status_code=401, detail="Invalid or inactive account")
        return user

    def role_required(*roles: str):
        def dependency(user: Annotated[User, Depends(current_user)]) -> User:
            if user.role not in roles:
                raise HTTPException(status_code=403, detail="Insufficient role")
            return user

        return dependency

    app = FastAPI(title=settings.app_name, version="1.0.0")
    app.add_middleware(
        CORSMiddleware,
        allow_origins=[origin.strip() for origin in settings.frontend_origins.split(",") if origin.strip()],
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["Authorization", "Content-Type"],
    )
    app.state.engine = engine
    app.state.session_factory = session_factory
    app.state.uploads_root = uploads_root
    app.state.scheduler = None

    @app.on_event("startup")
    def initialize_database():
        Base.metadata.create_all(bind=engine)
        uploads_root.mkdir(parents=True, exist_ok=True)
        with session_factory() as db:
            if should_seed:
                seed_demo_data(db)
            for institution in db.scalars(select(Institution)).all():
                _get_or_create_clock(db, settings, institution.id)
            db.commit()
        if settings.scheduler_enabled:
            scheduler = BackgroundScheduler(timezone="UTC")
            scheduler.add_job(run_scheduled_notifications, "interval", minutes=1, id="sanchay-reminders", replace_existing=True)
            scheduler.start()
            app.state.scheduler = scheduler

    @app.on_event("shutdown")
    def shutdown_database():
        if app.state.scheduler is not None:
            app.state.scheduler.shutdown(wait=False)
        engine.dispose()

    def run_scheduled_notifications():
        with session_factory() as db:
            administrator = db.scalar(select(User).where(User.role == "admin", User.is_active.is_(True)).order_by(User.id))
            if administrator is not None:
                process_notifications(administrator, db, 30)

    @app.get("/health")
    def health():
        return {"status": "ok"}

    @app.post("/api/auth/login", response_model=TokenResponse)
    def login(payload: LoginRequest, db: Annotated[Session, Depends(db_dependency)]):
        email = str(payload.email).strip().lower()
        user = db.scalar(select(User).where(User.email == email))
        if user is None:
            _record_login(db, email, None, False, "invalid_credentials")
            db.commit()
            raise HTTPException(status_code=401, detail="Invalid email or password")
        if payload.role is not None and user.role != payload.role:
            _record_login(db, email, user.institution_id, False, "role_mismatch")
            db.commit()
            raise HTTPException(
                status_code=403,
                detail=f"This account is registered as {user.role}; select that role to sign in.",
            )

        now = utc_now()
        locked_until = user.locked_until
        if locked_until is not None and locked_until.tzinfo is None:
            locked_until = locked_until.replace(tzinfo=timezone.utc)
        if locked_until is not None and locked_until > now:
            _record_login(db, email, user.institution_id, False, "locked")
            db.commit()
            raise HTTPException(status_code=423, detail="Account temporarily locked")
        if locked_until is not None:
            user.locked_until = None
            user.failed_login_count = 0

        if not verify_password(payload.password, user.password_hash):
            user.failed_login_count += 1
            reason = "invalid_credentials"
            if user.failed_login_count >= settings.max_login_attempts:
                user.locked_until = now + timedelta(minutes=settings.lockout_minutes)
                reason = "locked"
            _record_login(db, email, user.institution_id, False, reason)
            db.commit()
            if reason == "locked":
                raise HTTPException(status_code=423, detail="Account temporarily locked")
            raise HTTPException(status_code=401, detail="Invalid email or password")
        if not user.is_active:
            _record_login(db, email, user.institution_id, False, "inactive")
            db.commit()
            raise HTTPException(status_code=403, detail="Account inactive")

        user.failed_login_count = 0
        user.locked_until = None
        user.last_login_at = now
        _record_login(db, email, user.institution_id, True, "success")
        db.commit()
        access_token, session_id, expires_at = create_access_token(user.id, settings)
        db.add(AuthSession(session_id=session_id, user_id=user.id, expires_at=expires_at))
        db.commit()
        return TokenResponse(access_token=access_token, user=user)

    @app.post("/api/auth/signup", response_model=TokenResponse, status_code=status.HTTP_201_CREATED)
    def signup(payload: SignUpRequest, db: Annotated[Session, Depends(db_dependency)]):
        email = str(payload.email).strip().lower()
        if db.scalar(select(User.id).where(User.email == email)) is not None:
            raise HTTPException(status_code=409, detail="An account already uses this email address.")
        institution = db.scalar(select(Institution).where(Institution.aicte_id == payload.aicte_id.strip()))
        if institution is None:
            institution = Institution(name=payload.institution_name.strip(), aicte_id=payload.aicte_id.strip())
            db.add(institution)
            try:
                db.flush()
            except IntegrityError as exc:
                db.rollback()
                raise HTTPException(status_code=409, detail="Institution name or AICTE ID is already registered.") from exc
        elif institution.name.casefold() != payload.institution_name.strip().casefold():
            raise HTTPException(status_code=409, detail="The supplied AICTE institution ID belongs to another institution.")
        user = User(
            institution_id=institution.id,
            email=email,
            full_name=payload.full_name.strip(),
            password_hash=hash_password(payload.password),
            role="institution",
        )
        db.add(user)
        db.flush()
        append_audit(
            db,
            action="auth.signup",
            entity_type="user",
            entity_id=user.id,
            institution_id=institution.id,
            actor_user_id=user.id,
            details={"role": "institution", "aicte_id": institution.aicte_id},
        )
        db.commit()
        db.refresh(user)
        access_token, session_id, expires_at = create_access_token(user.id, settings)
        db.add(AuthSession(session_id=session_id, user_id=user.id, expires_at=expires_at))
        db.commit()
        return TokenResponse(access_token=access_token, user=user)

    @app.post("/api/auth/logout", status_code=status.HTTP_204_NO_CONTENT)
    def logout(
        credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer)],
        user: Annotated[User, Depends(current_user)],
        db: Annotated[Session, Depends(db_dependency)],
    ):
        if credentials is not None:
            _user_id, session_id = decode_access_token(credentials.credentials, settings)
            session = db.get(AuthSession, session_id)
            if session is not None:
                session.revoked_at = utc_now()
                db.commit()
        return None

    @app.get("/api/auth/me", response_model=UserResponse)
    def who_am_i(user: Annotated[User, Depends(current_user)]):
        return user

    @app.patch("/api/users/me", response_model=UserResponse)
    def update_profile(
        payload: ProfileUpdate,
        user: Annotated[User, Depends(current_user)],
        db: Annotated[Session, Depends(db_dependency)],
    ):
        for field in ("full_name", "phone", "designation"):
            value = getattr(payload, field)
            if value is not None:
                setattr(user, field, value.strip())
        db.commit()
        db.refresh(user)
        return user

    @app.patch("/api/users/me/settings")
    def update_settings(
        payload: SettingsUpdate,
        user: Annotated[User, Depends(current_user)],
        db: Annotated[Session, Depends(db_dependency)],
    ):
        user.settings_json = json.dumps(payload.notification_preferences, sort_keys=True)
        db.commit()
        return {"notification_preferences": payload.notification_preferences}

    @app.post("/api/admin/users", response_model=UserResponse, status_code=status.HTTP_201_CREATED)
    def create_staff_user(
        payload: AdminUserCreate,
        user: Annotated[User, Depends(role_required("admin"))],
        db: Annotated[Session, Depends(db_dependency)],
    ):
        email = str(payload.email).strip().lower()
        if db.scalar(select(User.id).where(User.email == email)) is not None:
            raise HTTPException(status_code=409, detail="An account already uses this email address.")
        created = User(
            institution_id=None,
            email=email,
            full_name=payload.full_name.strip(),
            password_hash=hash_password(payload.password),
            role=payload.role,
            is_senior=payload.is_senior and payload.role == "officer",
        )
        db.add(created)
        db.flush()
        append_audit(
            db,
            action="admin.user_created",
            entity_type="user",
            entity_id=created.id,
            institution_id=None,
            actor_user_id=user.id,
            details={"role": created.role, "is_senior": created.is_senior},
        )
        db.commit()
        db.refresh(created)
        return created

    @app.get("/api/admin/users")
    def list_users(
        user: Annotated[User, Depends(role_required("admin"))],
        db: Annotated[Session, Depends(db_dependency)],
    ):
        return [
            {
                "id": item.id,
                "email": item.email,
                "full_name": item.full_name,
                "role": item.role,
                "is_active": item.is_active,
                "is_senior": item.is_senior,
                "institution_id": item.institution_id,
            }
            for item in db.scalars(select(User).order_by(User.id)).all()
        ]

    @app.patch("/api/admin/users/{user_id}/active", response_model=UserResponse)
    def set_user_active(
        user_id: int,
        active: bool,
        user: Annotated[User, Depends(role_required("admin"))],
        db: Annotated[Session, Depends(db_dependency)],
    ):
        target = db.get(User, user_id)
        if target is None:
            raise HTTPException(status_code=404, detail="User not found")
        target.is_active = active
        append_audit(
            db,
            action="admin.user_activation",
            entity_type="user",
            entity_id=target.id,
            institution_id=target.institution_id,
            actor_user_id=user.id,
            details={"active": active},
        )
        db.commit()
        db.refresh(target)
        return target

    @app.post("/api/admin/users/{user_id}/reset-password")
    def reset_user_password(
        user_id: int,
        payload: PasswordReset,
        user: Annotated[User, Depends(role_required("admin"))],
        db: Annotated[Session, Depends(db_dependency)],
    ):
        target = db.get(User, user_id)
        if target is None:
            raise HTTPException(status_code=404, detail="User not found")
        target.password_hash = hash_password(payload.password)
        target.failed_login_count = 0
        target.locked_until = None
        append_audit(
            db,
            action="admin.password_reset",
            entity_type="user",
            entity_id=target.id,
            institution_id=target.institution_id,
            actor_user_id=user.id,
            details={"comment": "Administrator reset the account password."},
        )
        db.commit()
        return {"reset": True}

    @app.get("/api/admin/overview")
    def admin_overview(
        user: Annotated[User, Depends(role_required("admin"))],
        db: Annotated[Session, Depends(db_dependency)],
    ):
        records = db.scalars(select(FDR)).all()
        return {
            "users": db.query(User).count(),
            "institutions": db.query(Institution).count(),
            "departments": db.query(Institution).count(),
            "total_fdrs": len(records),
            "pending_verification": sum(record.status in {"Submitted", "Under Verification"} for record in records),
            "service_status": "Local prototype",
        }

    @app.get("/api/admin/institutions")
    def list_institutions(
        user: Annotated[User, Depends(role_required("admin"))],
        db: Annotated[Session, Depends(db_dependency)],
    ):
        return [
            {"id": institution.id, "name": institution.name, "aicte_id": institution.aicte_id}
            for institution in db.scalars(select(Institution).order_by(Institution.name)).all()
        ]

    @app.get("/api/fdrs", response_model=list[FDRResponse])
    def list_fdrs(
        user: Annotated[User, Depends(current_user)],
        db: Annotated[Session, Depends(db_dependency)],
        fdr_status: list[str] | None = Query(default=None, alias="status"),
        search: str | None = Query(default=None, min_length=1, max_length=80),
    ):
        query = select(FDR)
        if user.role == "institution":
            query = query.where(FDR.institution_id == user.institution_id)
        if fdr_status is not None:
            if any(item not in TRANSITIONS for item in fdr_status):
                raise HTTPException(status_code=422, detail="Unknown FDR status")
            query = query.where(FDR.status.in_(fdr_status))
        if search:
            needle = f"%{search.strip()}%"
            query = query.where(
                FDR.fdr_number.ilike(needle)
                | FDR.bank_name.ilike(needle)
                | FDR.account_holder.ilike(needle)
            )
        return db.scalars(query.order_by(FDR.id)).all()

    @app.post("/api/fdrs", response_model=FDRResponse, status_code=status.HTTP_201_CREATED)
    def create_fdr(
        payload: FDRCreate,
        user: Annotated[User, Depends(role_required("institution"))],
        db: Annotated[Session, Depends(db_dependency)],
    ):
        fdr = FDR(
            institution_id=user.institution_id,
            created_by_id=user.id,
            fdr_number=payload.fdr_number.strip(),
            account_holder=payload.account_holder.strip(),
            bank_name=payload.bank_name.strip(),
            principal=payload.principal,
            interest_rate=payload.interest_rate,
            start_date=payload.start_date,
            maturity_date=payload.maturity_date,
            status="Submitted",
        )
        duplicate_records = db.scalars(
            select(FDR).where(
                FDR.institution_id == user.institution_id,
                FDR.fdr_number.ilike(payload.fdr_number.strip()),
            )
        ).all()
        if duplicate_records:
            fdr.discrepancy_flags_json = json.dumps(["Duplicate FDR number within this institution"])
            for existing in duplicate_records:
                flags = list(existing.discrepancy_flags)
                flags.append("Duplicate FDR number within this institution")
                existing.discrepancy_flags_json = json.dumps(list(dict.fromkeys(flags)))
                existing.discrepancy_notes = "; ".join(existing.discrepancy_flags)
        db.add(fdr)
        try:
            db.flush()
            append_audit(
                db,
                action="fdr.created",
                entity_type="fdr",
                entity_id=fdr.id,
                institution_id=user.institution_id,
                actor_user_id=user.id,
                details={"fdr_number": fdr.fdr_number, "status": fdr.status},
            )
            db.commit()
            db.refresh(fdr)
        except IntegrityError as exc:
            db.rollback()
            raise HTTPException(status_code=409, detail="FDR number already exists in this institution") from exc
        return fdr

    def scoped_fdr(db: Session, user: User, fdr_id: int) -> FDR:
        query = select(FDR).where(FDR.id == fdr_id)
        if user.role == "institution":
            query = query.where(FDR.institution_id == user.institution_id)
        fdr = db.scalar(query)
        if fdr is None:
            raise HTTPException(status_code=404, detail="FDR not found")
        return fdr

    @app.get("/api/fdrs/{fdr_id}", response_model=FDRResponse)
    def get_fdr(
        fdr_id: int,
        user: Annotated[User, Depends(current_user)],
        db: Annotated[Session, Depends(db_dependency)],
    ):
        return scoped_fdr(db, user, fdr_id)

    @app.get("/api/fdrs/{fdr_id}/history", response_model=list[FDRResponse])
    def fdr_history(
        fdr_id: int,
        user: Annotated[User, Depends(current_user)],
        db: Annotated[Session, Depends(db_dependency)],
    ):
        current = scoped_fdr(db, user, fdr_id)
        lineage = [current]
        while lineage[0].previous_instrument_id is not None:
            previous = scoped_fdr(db, user, lineage[0].previous_instrument_id)
            lineage.insert(0, previous)
        descendants = db.scalars(
            select(FDR).where(FDR.previous_instrument_id == current.id).order_by(FDR.id)
        ).all()
        lineage.extend(descendants)
        return lineage

    @app.get("/api/fdrs/{fdr_id}/uploads")
    def list_fdr_uploads(
        fdr_id: int,
        user: Annotated[User, Depends(current_user)],
        db: Annotated[Session, Depends(db_dependency)],
    ):
        scoped_fdr(db, user, fdr_id)
        uploads = db.scalars(select(Upload).where(Upload.fdr_id == fdr_id).order_by(Upload.id)).all()
        return [
            {"id": item.id, "filename": item.original_name, "size_bytes": item.size_bytes, "encrypted": True}
            for item in uploads
        ]

    @app.post("/api/fdrs/{fdr_id}/transition", response_model=FDRResponse)
    def transition_fdr(
        fdr_id: int,
        payload: TransitionRequest,
        user: Annotated[User, Depends(role_required("institution", "officer", "admin"))],
        db: Annotated[Session, Depends(db_dependency)],
    ):
        fdr = scoped_fdr(db, user, fdr_id)
        if user.role == "institution" and payload.status not in {"Release Requested", "Renewed"}:
            raise HTTPException(status_code=403, detail="Institution users may only request renewal or release.")
        allowed = TRANSITIONS.get(fdr.status, set())
        if user.role == "institution":
            allowed = (
                {"Renewed", "Release Requested"}
                if fdr.status in {"Expiring", "Matured"}
                else {"Release Requested"}
                if fdr.status == "Renewed"
                else set()
            )
        elif payload.status == "Released":
            allowed = {"Released"} if fdr.status == "Release Requested" else set()
        if payload.status not in allowed:
            raise HTTPException(status_code=409, detail=f"Transition {fdr.status} -> {payload.status} is not allowed")
        clock_institution_id = user.institution_id or db.scalar(select(Institution.id).order_by(Institution.id).limit(1))
        today = _clock(db, clock_institution_id).date()
        if payload.status == "Expiring" and fdr.maturity_date > today + timedelta(days=30):
            raise HTTPException(status_code=409, detail="FDR is not within the 30-day expiry window")
        if payload.status == "Matured" and fdr.maturity_date > today:
            raise HTTPException(status_code=409, detail="FDR is not yet due for maturity")
        old_status = fdr.status
        if payload.status == "Renewed":
            if payload.start_date < fdr.maturity_date:
                raise HTTPException(status_code=422, detail="Renewal start_date cannot precede current maturity")
            renewed = FDR(
                institution_id=fdr.institution_id,
                created_by_id=user.id,
                fdr_number=f"{fdr.fdr_number}-R{fdr.id}",
                account_holder=fdr.account_holder,
                bank_name=fdr.bank_name,
                principal=fdr.principal,
                interest_rate=fdr.interest_rate,
                start_date=payload.start_date,
                maturity_date=payload.maturity_date,
                previous_instrument_id=fdr.id,
            )
            db.add(renewed)
            db.flush()
            append_audit(
                db,
                action="fdr.renewal_created",
                entity_type="fdr",
                entity_id=renewed.id,
                institution_id=fdr.institution_id,
                actor_user_id=user.id,
                details={"previous_instrument_id": fdr.id, "comment": payload.comment},
            )
            fdr.scrutiny_remarks = payload.comment
        fdr.status = payload.status
        append_audit(
            db,
            action="fdr.transition",
            entity_type="fdr",
            entity_id=fdr.id,
            institution_id=fdr.institution_id,
            actor_user_id=user.id,
            details={"from": old_status, "to": fdr.status, "comment": payload.comment},
        )
        db.commit()
        db.refresh(fdr)
        return fdr

    @app.post("/api/fdrs/{fdr_id}/verify", response_model=VerificationResponse)
    def verify_fdr(
        fdr_id: int,
        payload: BankVerificationRequest,
        user: Annotated[User, Depends(role_required("officer", "admin"))],
        db: Annotated[Session, Depends(db_dependency)],
    ):
        fdr = scoped_fdr(db, user, fdr_id)
        if fdr.status != "Under Verification":
            raise HTTPException(status_code=409, detail="FDR must be under verification before bank verification")
        discrepancies: list[str] = [
            item for item in fdr.discrepancy_flags if item not in BANK_DISCREPANCY_MESSAGES
        ]
        if payload.bank_reference.strip() != fdr.fdr_number:
            discrepancies.append("Bank reference does not match FDR number")
        if payload.bank_name.strip().casefold() != fdr.bank_name.casefold():
            discrepancies.append("Bank name does not match")
        if payload.principal != fdr.principal:
            discrepancies.append("Principal amount does not match")
        if payload.maturity_date != fdr.maturity_date:
            discrepancies.append("Maturity date does not match")
        discrepancies = list(dict.fromkeys(discrepancies))
        fdr.discrepancy_flags_json = json.dumps(discrepancies)
        fdr.verification_source = "Bank-Confirmed"
        fdr.discrepancy_notes = "; ".join(discrepancies) or None
        confirmation = db.scalar(select(BankConfirmation).where(BankConfirmation.fdr_id == fdr.id))
        if confirmation is None:
            confirmation = BankConfirmation(fdr_id=fdr.id)
            db.add(confirmation)
        confirmation.bank_reference = payload.bank_reference.strip()
        confirmation.bank_name = payload.bank_name.strip()
        confirmation.principal = payload.principal
        confirmation.maturity_date = payload.maturity_date
        confirmation.verifier = "Simulated"
        old_status = fdr.status
        if not discrepancies:
            fdr.status = "Active"
            fdr.discrepancy_notes = None
        else:
            fdr.discrepancy_notes = "; ".join(discrepancies)
        append_audit(
            db,
            action="fdr.bank_verification",
            entity_type="fdr",
            entity_id=fdr.id,
            institution_id=fdr.institution_id,
            actor_user_id=user.id,
            details={
                "matched": not discrepancies,
                "discrepancies": discrepancies,
                "from": old_status,
                "to": fdr.status,
                "comment": payload.comment,
                "verifier": "Simulated",
            },
        )
        db.commit()
        db.refresh(fdr)
        return VerificationResponse(fdr=fdr, matched=not discrepancies, discrepancies=discrepancies)

    @app.post("/api/fdrs/{fdr_id}/uploads", status_code=status.HTTP_201_CREATED)
    async def upload_document(
        fdr_id: int,
        user: Annotated[User, Depends(role_required("institution"))],
        db: Annotated[Session, Depends(db_dependency)],
        file: Annotated[UploadFile, File()],
    ):
        fdr = scoped_fdr(db, user, fdr_id)
        contents = await file.read(settings.max_upload_bytes + 1)
        if not contents:
            raise HTTPException(status_code=400, detail="Upload is empty")
        if len(contents) > settings.max_upload_bytes:
            raise HTTPException(status_code=413, detail="Upload exceeds configured size limit")
        if contents.startswith(b"%PDF-"):
            detected_type = "application/pdf"
        elif contents.startswith(b"\x89PNG\r\n\x1a\n"):
            detected_type = "image/png"
        elif contents.startswith(b"\xff\xd8\xff"):
            detected_type = "image/jpeg"
        else:
            raise HTTPException(status_code=415, detail="Upload must be a PDF, PNG, or JPEG document.")
        upload_id = uuid.uuid4().hex
        relative_name = f"{upload_id}.enc"
        target = uploads_root / relative_name
        nonce = os.urandom(12)
        ciphertext = AESGCM(_aes_key(settings)).encrypt(nonce, contents, upload_id.encode("ascii"))
        target.write_bytes(nonce + ciphertext)
        safe_name = Path(file.filename or "upload.bin").name
        safe_name = "".join(char for char in safe_name if char.isprintable() and char not in {'"', "\\"})[:255]
        safe_name = safe_name or "upload.bin"
        upload = Upload(
            institution_id=user.institution_id,
            fdr_id=fdr.id,
            uploaded_by_id=user.id,
            original_name=safe_name,
            content_type=detected_type,
            encrypted_path=relative_name,
            size_bytes=len(contents),
        )
        db.add(upload)
        append_audit(
            db,
            action="upload.created",
            entity_type="upload",
            entity_id=upload_id,
            institution_id=user.institution_id,
            actor_user_id=user.id,
            details={"fdr_id": fdr.id, "size_bytes": len(contents)},
        )
        try:
            db.commit()
            db.refresh(upload)
        except Exception:
            db.rollback()
            target.unlink(missing_ok=True)
            raise
        return {
            "id": upload.id,
            "fdr_id": upload.fdr_id,
            "filename": upload.original_name,
            "size_bytes": upload.size_bytes,
            "encrypted": True,
            "created_at": upload.created_at,
        }

    @app.get("/api/uploads/{upload_id}/download")
    def download_document(
        upload_id: int,
        user: Annotated[User, Depends(current_user)],
        db: Annotated[Session, Depends(db_dependency)],
    ):
        from fastapi.responses import Response

        query = select(Upload).where(Upload.id == upload_id)
        if user.role == "institution":
            query = query.where(Upload.institution_id == user.institution_id)
        upload = db.scalar(query)
        if upload is None:
            raise HTTPException(status_code=404, detail="Upload not found")
        target = (uploads_root / upload.encrypted_path).resolve()
        if target.parent != uploads_root or not target.is_file():
            raise HTTPException(status_code=404, detail="Encrypted upload is unavailable")
        encrypted = target.read_bytes()
        try:
            cleartext = AESGCM(_aes_key(settings)).decrypt(
                encrypted[:12], encrypted[12:], Path(upload.encrypted_path).stem.encode("ascii")
            )
        except Exception as exc:
            raise HTTPException(status_code=500, detail="Upload decryption failed") from exc
        return Response(
            content=cleartext,
            media_type=upload.content_type,
            headers={"Content-Disposition": f'attachment; filename="{upload.original_name}"'},
        )

    @app.get("/api/dashboard", response_model=DashboardResponse)
    def dashboard(
        user: Annotated[User, Depends(current_user)],
        db: Annotated[Session, Depends(db_dependency)],
    ):
        scoped = select(FDR)
        if user.role == "institution":
            scoped = scoped.where(FDR.institution_id == user.institution_id)
        records = db.scalars(scoped).all()
        clock_institution_id = user.institution_id or db.scalar(select(Institution.id).order_by(Institution.id).limit(1))
        now = _clock(db, clock_institution_id)
        upcoming = sum(
            1 for fdr in records
            if fdr.status in {"Active", "Expiring"}
            and now.date() <= fdr.maturity_date <= now.date() + timedelta(days=30)
        )
        counts = {key: sum(record.status == key for record in records) for key in TRANSITIONS}
        total = sum((record.principal for record in records), Decimal("0.00"))
        return DashboardResponse(
            total_fdrs=len(records),
            total_principal=total,
            by_status=counts,
            upcoming_maturities=upcoming,
            recent_fdrs=sorted(records, key=lambda record: record.created_at, reverse=True)[:5],
            summary={
                "total_fdrs": len(records),
                "total_value": total,
                "active": counts["Active"],
                "expiring": counts["Expiring"],
                "pending_verification": counts["Submitted"] + counts["Under Verification"],
                "matured": counts["Matured"],
                "released": counts["Released"],
            },
        )

    @app.get("/api/reports/fdrs")
    def fdr_report(
        user: Annotated[User, Depends(current_user)],
        db: Annotated[Session, Depends(db_dependency)],
        fdr_status: str | None = Query(default=None, alias="status"),
    ):
        query = select(FDR)
        if user.role == "institution":
            query = query.where(FDR.institution_id == user.institution_id)
        if fdr_status is not None:
            if fdr_status not in TRANSITIONS:
                raise HTTPException(status_code=422, detail="Unknown FDR status")
            query = query.where(FDR.status == fdr_status)
        records = db.scalars(query.order_by(FDR.maturity_date)).all()
        return {
            "count": len(records),
            "principal_total": str(sum((record.principal for record in records), Decimal("0.00"))),
            "summary": {
                "total_fdrs": len(records),
                "total_value": str(sum((record.principal for record in records), Decimal("0.00"))),
                "active": sum(record.status == "Active" for record in records),
                "matured": sum(record.status == "Matured" for record in records),
                "released": sum(record.status == "Released" for record in records),
            },
            "by_status": [
                {"status": name, "count": sum(record.status == name for record in records)}
                for name in TRANSITIONS
            ],
            "monthly": [],
            "items": [FDRResponse.model_validate(record).model_dump(mode="json") for record in records],
        }

    @app.get("/api/clock", response_model=ClockResponse)
    def read_clock(
        user: Annotated[User, Depends(current_user)],
        db: Annotated[Session, Depends(db_dependency)],
    ):
        clock_institution_id = user.institution_id or db.scalar(select(Institution.id).order_by(Institution.id).limit(1))
        state = _get_or_create_clock(db, settings, clock_institution_id)
        db.commit()
        return ClockResponse(frozen_at=state.frozen_at, now=_clock(db, clock_institution_id))

    @app.put("/api/clock", response_model=ClockResponse)
    def update_clock(
        payload: ClockUpdate,
        user: Annotated[User, Depends(role_required("admin"))],
        db: Annotated[Session, Depends(db_dependency)],
    ):
        states = db.scalars(select(SimulatedClock)).all()
        for state in states:
            state.frozen_at = payload.frozen_at
        clock_institution_id = user.institution_id or db.scalar(select(Institution.id).order_by(Institution.id).limit(1))
        state = _get_or_create_clock(db, settings, clock_institution_id)
        state.frozen_at = payload.frozen_at
        append_audit(
            db,
            action="clock.updated",
            entity_type="simulated_clock",
            entity_id=state.id,
            institution_id=user.institution_id,
            actor_user_id=user.id,
            details={"frozen_at": payload.frozen_at.isoformat() if payload.frozen_at else None},
        )
        db.commit()
        process_notifications(user, db, 30)
        return ClockResponse(frozen_at=state.frozen_at, now=_clock(db, clock_institution_id))

    @app.post("/api/notifications/process", response_model=list[NotificationResponse])
    def process_notifications(
        user: Annotated[User, Depends(role_required("admin", "officer"))],
        db: Annotated[Session, Depends(db_dependency)],
        days_before: int = Query(default=30, ge=0, le=365),
    ):
        scope_id = user.institution_id
        if user.role != "institution":
            scope_id = None
        clock_institution_id = user.institution_id or db.scalar(select(Institution.id).order_by(Institution.id).limit(1))
        today = _clock(db, clock_institution_id).date()
        query = select(FDR).where(
            FDR.status.in_(("Active", "Expiring", "Matured")),
            FDR.maturity_date <= today + timedelta(days=days_before),
        )
        if scope_id is not None:
            query = query.where(FDR.institution_id == scope_id)
        records = db.scalars(query).all()
        created: list[Notification] = []
        for fdr in records:
            if fdr.maturity_date <= today and fdr.status in {"Active", "Expiring"}:
                old_status = fdr.status
                fdr.status = "Matured"
                append_audit(
                    db,
                    action="fdr.transition",
                    entity_type="fdr",
                    entity_id=fdr.id,
                    institution_id=fdr.institution_id,
                    actor_user_id=user.id,
                    details={"from": old_status, "to": "Matured", "reason": "simulated_clock", "comment": "Maturity reached on the simulated clock."},
                )
            if fdr.maturity_date < today - timedelta(days=settings.escalation_window_days) and fdr.escalated_at is None:
                seniors = db.scalars(select(User).where(User.role == "officer", User.is_senior.is_(True))).all()
                for senior in seniors:
                    notification = Notification(
                        institution_id=fdr.institution_id,
                        fdr_id=fdr.id,
                        recipient_user_id=senior.id,
                        message=f"Escalation: FDR {fdr.fdr_number} is overdue and requires senior review.",
                        due_date=fdr.maturity_date,
                        escalated=True,
                    )
                    db.add(notification)
                    db.flush()
                    created.append(notification)
                fdr.escalated_at = _clock(db, clock_institution_id)
                append_audit(
                    db,
                    action="fdr.escalated",
                    entity_type="fdr",
                    entity_id=fdr.id,
                    institution_id=fdr.institution_id,
                    actor_user_id=user.id,
                    details={"senior_officers_notified": len(seniors), "comment": "Overdue beyond escalation window."},
                )
                continue
            if fdr.maturity_date <= today:
                continue
            if fdr.status == "Active":
                fdr.status = "Expiring"
                append_audit(
                    db,
                    action="fdr.transition",
                    entity_type="fdr",
                    entity_id=fdr.id,
                    institution_id=fdr.institution_id,
                    actor_user_id=user.id,
                    details={"from": "Active", "to": "Expiring", "reason": "maturity_window"},
                )
            exists = db.scalar(
                select(Notification.id).where(
                    Notification.fdr_id == fdr.id,
                    Notification.due_date == fdr.maturity_date,
                )
            )
            if exists is None:
                notification = Notification(
                    institution_id=fdr.institution_id,
                    fdr_id=fdr.id,
                    message=f"FDR {fdr.fdr_number} matures on {fdr.maturity_date.isoformat()}",
                    due_date=fdr.maturity_date,
                )
                db.add(notification)
                db.flush()
                created.append(notification)
                append_audit(
                    db,
                    action="notification.created",
                    entity_type="notification",
                    entity_id=notification.id,
                    institution_id=fdr.institution_id,
                    actor_user_id=user.id,
                    details={"fdr_id": fdr.id, "due_date": fdr.maturity_date.isoformat()},
                )
        db.commit()
        for notification in created:
            db.refresh(notification)
        return created

    @app.get("/api/notifications", response_model=list[NotificationResponse])
    def list_notifications(
        user: Annotated[User, Depends(current_user)],
        db: Annotated[Session, Depends(db_dependency)],
    ):
        query = select(Notification)
        if user.role == "institution":
            query = query.where(Notification.institution_id == user.institution_id)
        elif user.role == "officer" and not user.is_senior:
            query = query.where(Notification.escalated.is_(False))
        elif user.role == "officer":
            query = query.where(
                (Notification.escalated.is_(False)) | (Notification.recipient_user_id == user.id)
            )
        return db.scalars(query.order_by(Notification.created_at.desc())).all()

    @app.get("/api/audit/verify", response_model=AuditVerificationResponse)
    def audit_verify(
        user: Annotated[User, Depends(role_required("admin"))],
        db: Annotated[Session, Depends(db_dependency)],
    ):
        valid, first_invalid, count = verify_audit_chain(db)
        return AuditVerificationResponse(valid=valid, checked_events=count, first_invalid_event_id=first_invalid)

    @app.get("/api/audit/events")
    def audit_events(
        user: Annotated[User, Depends(role_required("admin"))],
        db: Annotated[Session, Depends(db_dependency)],
        limit: int = Query(default=100, ge=1, le=500),
    ):
        records = db.scalars(select(AuditEvent).order_by(AuditEvent.id.desc()).limit(limit)).all()
        return [
            {
                "id": item.id,
                "action": item.action,
                "entity_type": item.entity_type,
                "entity_id": item.entity_id,
                "details": item.details_json,
                "occurred_at": item.occurred_at,
                "previous_hash": item.previous_hash,
                "event_hash": item.event_hash,
            }
            for item in records
        ]

    return app


app = create_app()
