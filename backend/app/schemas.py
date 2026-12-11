from datetime import date, datetime
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator, model_validator


FDRStatus = Literal[
    "Submitted",
    "Under Verification",
    "Active",
    "Expiring",
    "Matured",
    "Renewed",
    "Release Requested",
    "Released",
]


class LoginRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=1, max_length=256)
    role: Literal["institution", "officer", "admin"] | None = None


class SignUpRequest(BaseModel):
    full_name: str = Field(min_length=2, max_length=160)
    institution_name: str = Field(min_length=2, max_length=160)
    aicte_id: str = Field(min_length=3, max_length=40)
    email: EmailStr
    password: str = Field(min_length=12, max_length=256)

    model_config = ConfigDict(extra="forbid")

    @field_validator("password")
    @classmethod
    def strong_password(cls, value: str) -> str:
        if not (
            any(char.islower() for char in value)
            and any(char.isupper() for char in value)
            and any(char.isdigit() for char in value)
            and any(not char.isalnum() for char in value)
        ):
            raise ValueError("Password must include uppercase and lowercase letters, a number, and a symbol.")
        return value


class AdminUserCreate(BaseModel):
    email: EmailStr
    full_name: str = Field(min_length=2, max_length=160)
    password: str = Field(min_length=12, max_length=256)
    role: Literal["officer", "admin"]
    is_senior: bool = False

    @field_validator("password")
    @classmethod
    def strong_password(cls, value: str) -> str:
        if not (
            any(char.islower() for char in value)
            and any(char.isupper() for char in value)
            and any(char.isdigit() for char in value)
            and any(not char.isalnum() for char in value)
        ):
            raise ValueError("Password must include uppercase and lowercase letters, a number, and a symbol.")
        return value


class ProfileUpdate(BaseModel):
    full_name: str | None = Field(default=None, min_length=2, max_length=160)
    phone: str | None = Field(default=None, max_length=32)
    designation: str | None = Field(default=None, max_length=120)


class SettingsUpdate(BaseModel):
    notification_preferences: dict[str, bool] = {}


class PasswordReset(BaseModel):
    password: str = Field(min_length=12, max_length=256)


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: "UserResponse"


class UserResponse(BaseModel):
    id: int
    institution_id: int | None
    email: EmailStr
    full_name: str
    role: str
    institution_name: str | None = None
    is_senior: bool = False
    phone: str | None = None
    designation: str | None = None
    last_login_at: datetime | None = None

    model_config = ConfigDict(from_attributes=True)


TokenResponse.model_rebuild()


class FDRCreate(BaseModel):
    fdr_number: str = Field(min_length=1, max_length=80)
    account_holder: str = Field(min_length=2, max_length=160)
    bank_name: str = Field(min_length=1, max_length=120)
    principal: Decimal = Field(gt=0, max_digits=14, decimal_places=2)
    interest_rate: Decimal = Field(ge=0, le=100, max_digits=6, decimal_places=3)
    start_date: date
    maturity_date: date

    model_config = ConfigDict(extra="forbid")

    @model_validator(mode="after")
    def valid_dates(self):
        if self.maturity_date <= self.start_date:
            raise ValueError("maturity_date must be after start_date")
        return self


class FDRResponse(BaseModel):
    id: int
    institution_id: int
    created_by_id: int
    fdr_number: str
    account_holder: str
    bank_name: str
    principal: Decimal
    interest_rate: Decimal
    start_date: date
    maturity_date: date
    status: FDRStatus
    created_at: datetime
    updated_at: datetime
    discrepancy_notes: str | None
    discrepancy_flags: list[str] = []
    verification_source: str = "Declared"
    previous_instrument_id: int | None = None
    scrutiny_remarks: str | None = None

    model_config = ConfigDict(from_attributes=True)


class TransitionRequest(BaseModel):
    status: FDRStatus
    start_date: date | None = None
    maturity_date: date | None = None
    comment: str = Field(default="Transition recorded.", min_length=1, max_length=1000)

    @model_validator(mode="after")
    def renewal_requires_dates(self):
        if self.status == "Renewed" and (self.start_date is None or self.maturity_date is None):
            raise ValueError("Renewed transitions require start_date and maturity_date")
        if self.start_date and self.maturity_date and self.maturity_date <= self.start_date:
            raise ValueError("maturity_date must be after start_date")
        return self


class BankVerificationRequest(BaseModel):
    bank_reference: str = Field(min_length=1, max_length=80)
    bank_name: str = Field(min_length=1, max_length=120)
    principal: Decimal = Field(gt=0, max_digits=14, decimal_places=2)
    maturity_date: date
    comment: str = Field(default="Simulated bank check recorded.", min_length=1, max_length=1000)


class VerificationResponse(BaseModel):
    fdr: FDRResponse
    matched: bool
    discrepancies: list[str]
    verifier: str = "SANCHAY simulated bank verifier"


class DashboardResponse(BaseModel):
    total_fdrs: int
    total_principal: Decimal
    by_status: dict[str, int]
    upcoming_maturities: int
    recent_fdrs: list[FDRResponse] = []
    summary: dict[str, Decimal | int] = {}


class ClockUpdate(BaseModel):
    frozen_at: datetime | None


class ClockResponse(BaseModel):
    frozen_at: datetime | None
    now: datetime


class NotificationResponse(BaseModel):
    id: int
    fdr_id: int
    message: str
    due_date: date
    created_at: datetime
    is_read: bool = False
    escalated: bool = False

    model_config = ConfigDict(from_attributes=True)


class AuditVerificationResponse(BaseModel):
    valid: bool
    checked_events: int
    first_invalid_event_id: int | None = None
