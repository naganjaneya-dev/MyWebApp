from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

class Settings(BaseSettings):
    DATABASE_URL: str

    SECRET_KEY: str
    REFRESH_SECRET_KEY: str

    ALGORITHM: str
    
    ACCESS_TOKEN_EXPIRE_MINUTES: int
    REFRESH_TOKEN_EXPIRE_DAYS: int

    TWILIO_ACCOUNT_SID: str | None = None
    TWILIO_AUTH_TOKEN: str | None = None
    TWILIO_SMS_FROM: str | None = None
    TWILIO_WHATSAPP_FROM: str | None = None
    MESSAGING_DEFAULT_COUNTRY_CODE: str = "+91"
    
    class Config:
        env_file = ".env"
        extra = "ignore"

settings = Settings()  # pyright: ignore[reportCallIssue]
