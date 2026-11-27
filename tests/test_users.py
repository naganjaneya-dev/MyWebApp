"""User CRUD endpoint tests — Admin-only routes."""
import pytest


def _register_and_login(client, email, password="pass1234", role="Student"):
    client.post("/auth/register", json={
        "name": "Someone",
        "email": email,
        "password": password,
        "role": role,
    })
    resp = client.post("/auth/login", json={"email": email, "password": password})
    return resp.json().get("access_token")


def _auth(token):
    return {"Authorization": f"Bearer {token}"}


@pytest.fixture()
def admin(client):
    return _register_and_login(client, "crud_admin@test.com", role="Admin")


@pytest.fixture()
def student(client):
    return _register_and_login(client, "crud_student@test.com", role="Student")


class TestGetUsers:
    def test_admin_can_list_users(self, client, admin):
        resp = client.get("/users/", headers=_auth(admin))
        assert resp.status_code == 200
        assert isinstance(resp.json(), list)

    def test_unauthenticated_returns_403_or_401(self, client):
        resp = client.get("/users/")
        assert resp.status_code in (401, 403)

    def test_non_admin_is_forbidden(self, client, student):
        resp = client.get("/users/", headers=_auth(student))
        assert resp.status_code == 403

    def test_response_has_no_password_field(self, client, admin):
        resp = client.get("/users/", headers=_auth(admin))
        for user in resp.json():
            assert "password" not in user


class TestGetUser:
    def test_authenticated_user_can_get_self(self, client, student):
        # get all users as admin to find the student id
        admin_token = _register_and_login(client, "tmp_admin@test.com", role="Admin")
        users = client.get("/users/", headers=_auth(admin_token)).json()
        student_id = next(u["id"] for u in users if u["email"] == "crud_student@test.com")
        resp = client.get(f"/users/{student_id}", headers=_auth(student))
        assert resp.status_code == 200
        assert resp.json()["email"] == "crud_student@test.com"

    def test_get_nonexistent_user_returns_404(self, client, admin):
        resp = client.get("/users/999999", headers=_auth(admin))
        assert resp.status_code == 404


class TestUpdateUser:
    def test_admin_can_update_user(self, client, admin):
        users = client.get("/users/", headers=_auth(admin)).json()
        target = users[0]
        resp = client.put(f"/users/{target['id']}", json={"name": "Updated Name"}, headers=_auth(admin))
        assert resp.status_code == 200
        assert resp.json()["name"] == "Updated Name"

    def test_non_admin_cannot_update(self, client, student, admin):
        users = client.get("/users/", headers=_auth(admin)).json()
        target = users[0]
        resp = client.put(f"/users/{target['id']}", json={"name": "Hack"}, headers=_auth(student))
        assert resp.status_code == 403

    def test_update_nonexistent_user_returns_404(self, client, admin):
        resp = client.put("/users/999999", json={"name": "Ghost"}, headers=_auth(admin))
        assert resp.status_code == 404


class TestDeleteUser:
    def test_admin_can_delete_user(self, client, admin):
        # Create a throwaway user then delete them
        client.post("/auth/register", json={
            "name": "Deletable",
            "email": "todelete@test.com",
            "password": "pass1234",
            "role": "Student",
        })
        users = client.get("/users/", headers=_auth(admin)).json()
        target = next(u for u in users if u["email"] == "todelete@test.com")
        resp = client.delete(f"/users/{target['id']}", headers=_auth(admin))
        assert resp.status_code == 204

    def test_non_admin_cannot_delete(self, client, student, admin):
        users = client.get("/users/", headers=_auth(admin)).json()
        target = users[0]
        resp = client.delete(f"/users/{target['id']}", headers=_auth(student))
        assert resp.status_code == 403

    def test_delete_nonexistent_user_returns_404(self, client, admin):
        resp = client.delete("/users/999999", headers=_auth(admin))
        assert resp.status_code == 404
