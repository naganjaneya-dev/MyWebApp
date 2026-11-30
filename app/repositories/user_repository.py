from app.models.user import User
from uuid import UUID
from sqlalchemy import func

class UserRepository:

    @staticmethod
    def get_by_email(db, email):
        normalized_email = email.lower().strip()
        return db.query(User).filter(
            func.lower(User.email) == normalized_email
        ).first()

    @staticmethod
    def get_by_id(db, user_id):
        try:
            return db.query(User).filter(
                User.id == UUID(str(user_id))
            ).first()
        except ValueError:
            return None
