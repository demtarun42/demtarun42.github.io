from datetime import datetime, timedelta, timezone
from uuid import uuid4

from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerifyMismatchError
from jose import JWTError, jwt

from .config import Settings

password_hasher = PasswordHasher()


def hash_password(password: str) -> str:
    return password_hasher.hash(password)


def verify_password(password: str, hashed: str) -> bool:
    try:
        return password_hasher.verify(hashed, password)
    except (VerifyMismatchError, InvalidHashError):
        return False


def create_access_token(user_id: int, settings: Settings) -> tuple[str, str, datetime]:
    session_id = str(uuid4())
    expires = datetime.now(timezone.utc) + timedelta(minutes=settings.access_token_minutes)
    token = jwt.encode(
        {"sub": str(user_id), "jti": session_id, "exp": expires},
        settings.jwt_secret,
        algorithm=settings.jwt_algorithm,
    )
    return token, session_id, expires


def decode_access_token(token: str, settings: Settings) -> tuple[int, str]:
    try:
        payload = jwt.decode(token, settings.jwt_secret, algorithms=[settings.jwt_algorithm])
        subject = payload.get("sub")
        session_id = payload.get("jti")
        if not isinstance(subject, str) or not subject.isdigit() or not isinstance(session_id, str):
            raise ValueError("Invalid token subject")
        return int(subject), session_id
    except (JWTError, ValueError) as exc:
        raise ValueError("Invalid or expired access token") from exc
