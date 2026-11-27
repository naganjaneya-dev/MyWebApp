from app.core.config import settings

print("DATABASE_URL =", settings.DATABASE_URL)
print("SECRET_KEY =", settings.SECRET_KEY)
print("ALGORITHM =", settings.ALGORITHM)
print("TOKEN_EXPIRE =", settings.ACCESS_TOKEN_EXPIRE_MINUTES)