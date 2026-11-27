from app.models.user import User

from app.core.security import (
    get_password_hash
)

class UserService:

    @staticmethod
    def create_user(db, payload):

        first_name, *remaining_names = payload.name.strip().split(maxsplit=1)

        user = User(
            first_name=first_name,
            last_name=remaining_names[0] if remaining_names else None,
            email=payload.email.lower().strip(),
            password_hash=get_password_hash(
                payload.password
            ),
            role=payload.role
        )

        db.add(user)
        db.commit()
        db.refresh(user)

        return user
