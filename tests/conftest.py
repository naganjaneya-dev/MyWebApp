import os
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

os.environ.setdefault("DATABASE_URL", "sqlite://")
os.environ.setdefault("SECRET_KEY", "isolated-test-access-key")
os.environ.setdefault("REFRESH_SECRET_KEY", "isolated-test-refresh-key")

from app.core.base import Base
from app.core.database import get_db
from app.core.security import get_password_hash
from app.main import app
from app.models.user import User

_ROLES = {
    "Admin": "ADMIN",
    "Back Office": "BACK_OFFICE",
    "Front Office": "FRONT_OFFICE",
    "Teacher": "TEACHER",
    "Student": "STUDENT",
    "Parent": "PARENT",
}


@pytest.fixture
def database():
    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    Base.metadata.create_all(bind=engine)
    factory = sessionmaker(autocommit=False, autoflush=False, bind=engine)
    school_id = uuid4()
    with engine.begin() as connection:
        connection.execute(text("""
            CREATE TABLE schools (
                id CHAR(32) PRIMARY KEY,
                name TEXT NOT NULL,
                is_active BOOLEAN NOT NULL DEFAULT 1
            )
        """))
        connection.execute(text("""
            CREATE TABLE roles (
                id INTEGER PRIMARY KEY,
                name TEXT NOT NULL UNIQUE,
                description TEXT
            )
        """))
        connection.execute(text("""
            CREATE TABLE school_users (
                id CHAR(32) PRIMARY KEY,
                school_id CHAR(32) NOT NULL,
                user_id CHAR(32) NOT NULL,
                role_id INTEGER NOT NULL,
                is_active BOOLEAN NOT NULL DEFAULT 1,
                created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                UNIQUE (school_id,user_id,role_id)
            )
        """))
        connection.execute(
            text("INSERT INTO schools (id,name,is_active) VALUES (:id,:name,1)"),
            {"id": school_id.hex, "name": "Test School"},
        )
        for index, name in enumerate(_ROLES.values(), start=1):
            connection.execute(
                text("INSERT INTO roles (id,name) VALUES (:id,:name)"),
                {"id": index, "name": name},
            )
    yield {"engine": engine, "sessions": factory, "school_id": school_id}
    engine.dispose()


@pytest.fixture
def client(database):
    def override_get_db():
        db = database["sessions"]()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = override_get_db
    with TestClient(app) as test_client:
        yield test_client
    app.dependency_overrides.clear()


@pytest.fixture
def account_factory(database):
    def create_account(email, *, role="Student", password="pass1234",
                       school_id=None, active=True, must_change_password=False):
        tenant_id = school_id or database["school_id"]
        sessions = database["sessions"]
        with sessions() as db:
            if school_id is not None and tenant_id != database["school_id"]:
                db.execute(text("INSERT INTO schools (id,name,is_active) VALUES (:id,:name,1)"),
                           {"id": tenant_id.hex, "name": "Second Test School"})
            user = User(
                first_name="Test",
                last_name="Account",
                email=email.lower(),
                phone="9876543210",
                password_hash=get_password_hash(password),
                is_active=True,
                must_change_password=must_change_password,
            )
            db.add(user)
            db.flush()
            role_name = _ROLES[role]
            role_id = db.execute(text("SELECT id FROM roles WHERE name=:name"),
                                 {"name": role_name}).scalar_one()
            db.execute(text("""
                INSERT INTO school_users (id,school_id,user_id,role_id,is_active)
                VALUES (:id,:school_id,:user_id,:role_id,:active)
            """), {
                "id": uuid4().hex,
                "school_id": tenant_id.hex,
                "user_id": user.id.hex,
                "role_id": role_id,
                "active": active,
            })
            db.commit()
            return {"id": user.id, "school_id": tenant_id, "email": user.email}
    return create_account
