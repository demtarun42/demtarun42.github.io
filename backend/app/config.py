from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    app_name: str = "SANCHAY Academic Prototype API"
    database_url: str = "sqlite:///./sanchay.db"
    jwt_secret: str | None = None
    jwt_algorithm: str = "HS256"
    access_token_minutes: int = 15
    max_login_attempts: int = 5
    lockout_minutes: int = 5
    upload_encryption_key: str | None = None
    upload_dir: Path = Path("./data/uploads")
    max_upload_bytes: int = 5 * 1024 * 1024
    escalation_window_days: int = 7
    scheduler_enabled: bool = True
    seed_demo: bool = True
    clock_start: str | None = None
    frontend_origins: str = "http://localhost:5173,http://127.0.0.1:5173"

    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")


@lru_cache
def get_settings() -> Settings:
    return Settings()
