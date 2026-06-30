import os
import sys
from pydantic_settings import BaseSettings, SettingsConfigDict

class Settings(BaseSettings):
    SUPABASE_URL: str = ""
    SUPABASE_KEY: str = ""
    JWT_SECRET_KEY: str = "09d25e094faa6ca2556c818166b7a9563b93f7099f6f0f4caa6cf63b88e8d3e7"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 1440
    SPEED_ALERT_THRESHOLD: int = 80
    HOST: str = "0.0.0.0"
    PORT: int = 8000

    # Look for .env in the current directory of config.py
    model_config = SettingsConfigDict(
        env_file=os.path.join(os.path.dirname(__file__), ".env"),
        env_file_encoding="utf-8",
        extra="ignore"
    )

# Instantiate settings
settings = Settings()

# Validate that supabase keys are supplied (print warning if not)
if not settings.SUPABASE_URL or not settings.SUPABASE_KEY:
    print(
        "WARNING: SUPABASE_URL or SUPABASE_KEY is missing in your environment configuration.\n"
        "Please create a 'backend/.env' file from '.env.template' and set your Supabase credentials.\n"
        "The app may crash or fail to function on database calls.",
        file=sys.stderr
    )
