from app.core.database import SessionLocal
from app.models.user import User
from app.core.security import get_password_hash, verify_password
from app.repositories.user_repository import UserRepository

db = SessionLocal()
try:
    email = "testlogin@example.com"
    password = "mypassword123"

    # Check if user exists
    user = UserRepository.get_by_email(db, email)
    if not user:
        print("User not found, creating test user...")
        hashed = get_password_hash(password)
        user = User(
            first_name="Test",
            last_name="User",
            email=email,
            password_hash=hashed,
            role="Student"
        )
        db.add(user)
        db.commit()
        db.refresh(user)
        print("Test user created with ID:", user.id)
    else:
        print("User found with ID:", user.id)

    # Test verify password
    match = verify_password(password, user.password_hash)
    print("Password verification result:", match)
finally:
    db.close()
