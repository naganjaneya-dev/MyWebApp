from sqlalchemy import create_engine, text
from app.core.config import settings

print(f"Connecting to: {settings.DATABASE_URL}")
try:
    engine = create_engine(settings.DATABASE_URL)
    with engine.connect() as conn:
        result = conn.execute(text("SELECT 1"))
        print("Database connection SUCCESS! Result:", result.scalar())
except Exception as e:
    print("Database connection FAILED:", e)
