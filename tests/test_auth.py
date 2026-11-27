"""Auth endpoint tests: register and login flows."""
import pytest


def register(client, email="user@test.com", password="pass1234", role="Student"):
    return client.post("/auth/register", json={
        "name": "Test User",
        "email": email,
        "password": password,
        "role": role,
    })


def login(client, email="user@test.com", password="pass1234", expected_role=None):
    payload = {"email": email, "password": password}
    if expected_role is not None:
        payload["expected_role"] = expected_role
    return client.post("/auth/login", json=payload)


class TestRegister:
    def test_register_returns_user_fields(self, client):
        resp = register(client, email="reg1@test.com")
        assert resp.status_code == 200
        body = resp.json()
        assert body["email"] == "reg1@test.com"
        assert body["role"] == "Student"
        assert "id" in body

    def test_register_does_not_return_password(self, client):
        resp = register(client, email="reg2@test.com")
        assert "password" not in resp.json()

    def test_register_duplicate_email_returns_409(self, client):
        register(client, email="dup@test.com")
        resp = register(client, email="dup@test.com")
        assert resp.status_code == 409
        assert "already registered" in resp.json()["detail"].lower()

    def test_register_invalid_email_returns_422(self, client):
        resp = client.post("/auth/register", json={
            "name": "Bad",
            "email": "not-an-email",
            "password": "pass1234",
        })
        assert resp.status_code == 422


class TestLogin:
    def test_login_success_returns_tokens(self, client):
        register(client, email="login1@test.com", password="mypassword")
        resp = login(client, email="login1@test.com", password="mypassword")
        assert resp.status_code == 200
        body = resp.json()
        assert "access_token" in body
        assert "refresh_token" in body
        assert body["token_type"] == "bearer"

    def test_login_wrong_password_returns_401(self, client):
        register(client, email="login2@test.com", password="correct")
        resp = login(client, email="login2@test.com", password="wrong")
        assert resp.status_code == 401

    def test_login_unknown_email_returns_401(self, client):
        resp = login(client, email="nobody@test.com", password="anything")
        assert resp.status_code == 401

    def test_login_response_includes_role(self, client):
        register(client, email="login3@test.com", role="Teacher")
        resp = login(client, email="login3@test.com")
        assert resp.json()["role"] == "Teacher"

    def test_login_rejects_selected_tab_that_does_not_match_account(self, client):
        register(client, email="role-mismatch@test.com", role="Teacher")
        resp = login(client, email="role-mismatch@test.com", expected_role="admin")
        assert resp.status_code == 403
        assert "registered as Teacher" in resp.json()["detail"]
        assert "Teacher tab" in resp.json()["detail"]

    def test_admin_tab_accepts_super_admin_role_alias(self, client):
        register(client, email="super-admin@test.com", role="Super Admin")
        resp = login(client, email="super-admin@test.com", expected_role="admin")
        assert resp.status_code == 200

    def test_wrong_password_is_not_revealed_by_role_check(self, client):
        register(client, email="role-password@test.com", role="Teacher")
        resp = login(client, email="role-password@test.com", password="wrong", expected_role="admin")
        assert resp.status_code == 401
        assert resp.json()["detail"] == "Invalid credentials"


@pytest.mark.parametrize(
    "origin",
    [
        "http://localhost:3000",
        "http://127.0.0.1:3000",
        "http://localhost:5173",
        "http://127.0.0.1:5173",
    ],
)
def test_login_cors_preflight_allows_frontend_origins(client, origin):
    response = client.options(
        "/auth/login",
        headers={
            "Origin": origin,
            "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "content-type",
        },
    )

    assert response.status_code == 200
    assert response.headers["access-control-allow-origin"] == origin
