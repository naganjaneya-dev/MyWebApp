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
    def create(db, user):
        db.add(user)
        db.commit()
        db.refresh(user)
        return user

    @staticmethod
    def get_all(db):
        return db.query(User).all()

    @staticmethod
    def get_by_id(db, user_id):
        try:
            return db.query(User).filter(
                User.id == UUID(str(user_id))
            ).first()
        except ValueError:
            return None

    @staticmethod
    def update(db, user, data: dict):
        for field, value in data.items():
            if value is not None:
                setattr(user, field, value)
        db.commit()
        db.refresh(user)
        return user

    @staticmethod
    def delete(db, user):
        db.delete(user)
        db.commit()
