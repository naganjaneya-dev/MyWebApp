from jose import jwt
from sqlalchemy import text

from app.core.config import settings


def _login(client, account, *, password="pass1234", expected_role=None, school_id=None):
    payload = {
        "email": account["email"],
        "password": password,
        "school_id": str(school_id or account["school_id"]),
    }
    if expected_role:
        payload["expected_role"] = expected_role
    return client.post("/auth/login", json=payload)


def test_public_registration_is_disabled(client):
    response = client.post("/auth/register", json={
        "name": "Unapproved User",
        "email": "new-user@example.com",
        "password": "pass1234",
        "role": "Student",
    })
    assert response.status_code == 403


def test_login_requires_a_school_context(client, account_factory):
    account = account_factory("school-context@example.com")
    response = client.post("/auth/login", json={"email": account["email"], "password": "pass1234"})
    assert response.status_code == 400
    assert "Select a school" in response.json()["detail"]


def test_login_returns_school_scoped_tokens(client, account_factory):
    account = account_factory("teacher@example.com", role="Teacher")
    response = _login(client, account, expected_role="teacher")
    assert response.status_code == 200
    body = response.json()
    assert body["role"] == "teacher"
    assert body["school_id"] == str(account["school_id"])
    claims = jwt.decode(body["access_token"], settings.SECRET_KEY, algorithms=[settings.ALGORITHM])
    assert claims["user_id"] == str(account["id"])
    assert claims["school_id"] == str(account["school_id"])
    assert claims["role"] == "teacher"
    assert body["token_type"] == "bearer"


def test_login_checks_password_before_role_membership(client, account_factory):
    account = account_factory("wrong-password@example.com", role="Teacher")
    response = _login(client, account, password="wrong", expected_role="admin")
    assert response.status_code == 401
    assert response.json()["detail"] == "Invalid credentials"


def test_login_rejects_role_tab_without_matching_active_membership(client, account_factory):
    account = account_factory("role-mismatch@example.com", role="Teacher")
    response = _login(client, account, expected_role="admin")
    assert response.status_code == 403
    assert "Teacher access" in response.json()["detail"]


def test_login_rejects_revoked_school_membership(client, account_factory):
    account = account_factory("revoked@example.com", role="Admin", active=False)
    response = _login(client, account, expected_role="admin")
    assert response.status_code == 403
    assert "no active membership" in response.json()["detail"]


def test_access_token_is_invalid_after_membership_revocation(client, account_factory, database):
    account = account_factory("revoke-after-login@example.com", role="Admin")
    login = _login(client, account, expected_role="admin")
    assert login.status_code == 200
    with database["sessions"]() as db:
        db.execute(
            text("UPDATE school_users SET is_active=0 WHERE user_id=:user_id"),
            {"user_id": account["id"].hex},
        )
        db.commit()
    response = client.get("/users/", headers={"Authorization": f"Bearer {login.json()['access_token']}"})
    assert response.status_code == 401


def test_change_password_issues_new_school_scoped_tokens(client, account_factory):
    account = account_factory(
        "temporary-password@example.com", role="Student", must_change_password=True
    )
    login = _login(client, account, expected_role="student")
    assert login.status_code == 200
    response = client.post("/auth/change-password", json={
        "current_password": "pass1234",
        "new_password": "a-new-long-password",
    }, headers={"Authorization": f"Bearer {login.json()['access_token']}"})
    assert response.status_code == 200
    assert response.json()["must_change_password"] is False
    assert response.json()["school_id"] == str(account["school_id"])
    assert _login(client, account, password="a-new-long-password").status_code == 200


def test_refresh_revalidates_active_school_membership(client, account_factory, database):
    account = account_factory("refresh@example.com", role="Admin")
    login = _login(client, account, expected_role="admin")
    refreshed = client.post("/auth/refresh", headers={"Refresh-Token": login.json()["refresh_token"]})
    assert refreshed.status_code == 200
    with database["sessions"]() as db:
        db.execute(text("UPDATE school_users SET is_active=0 WHERE user_id=:id"), {"id": account["id"].hex})
        db.commit()
    rejected = client.post("/auth/refresh", headers={"Refresh-Token": login.json()["refresh_token"]})
    assert rejected.status_code == 403


def test_login_cors_preflight_allows_frontend_origins(client):
    response = client.options("/auth/login", headers={
        "Origin": "http://localhost:3000",
        "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "content-type",
    })
    assert response.status_code == 200
    assert response.headers["access-control-allow-origin"] == "http://localhost:3000"
