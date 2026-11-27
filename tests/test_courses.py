"""Course endpoint tests."""
import pytest


def _register_and_login(client, email, password="pass1234", role="Student"):
    client.post("/auth/register", json={
        "name": "User",
        "email": email,
        "password": password,
        "role": role,
    })
    resp = client.post("/auth/login", json={"email": email, "password": password})
    return resp.json().get("access_token")


def _auth(token):
    return {"Authorization": f"Bearer {token}"}


@pytest.fixture()
def admin_token(client):
    return _register_and_login(client, "course_admin@test.com", role="Admin")


@pytest.fixture()
def student_token(client):
    return _register_and_login(client, "course_student@test.com", role="Student")


class TestCourses:
    def test_get_courses_empty(self, client, student_token):
        resp = client.get("/courses/", headers=_auth(student_token))
        assert resp.status_code == 200
        assert isinstance(resp.json(), list)

    def test_admin_can_create_course(self, client, admin_token):
        resp = client.post(
            "/courses/",
            json={"title": "Mathematics 101", "description": "Intro to Math"},
            headers=_auth(admin_token)
        )
        assert resp.status_code == 201
        body = resp.json()
        assert body["title"] == "Mathematics 101"
        assert "id" in body

    def test_student_cannot_create_course(self, client, student_token):
        resp = client.post(
            "/courses/",
            json={"title": "Physics 101"},
            headers=_auth(student_token)
        )
        assert resp.status_code == 403

    def test_get_course_by_id(self, client, admin_token, student_token):
        create_resp = client.post(
            "/courses/",
            json={"title": "Chemistry 101", "description": "Intro to Chem"},
            headers=_auth(admin_token)
        )
        course_id = create_resp.json()["id"]

        resp = client.get(f"/courses/{course_id}", headers=_auth(student_token))
        assert resp.status_code == 200
        assert resp.json()["title"] == "Chemistry 101"

    def test_update_course(self, client, admin_token):
        create_resp = client.post(
            "/courses/",
            json={"title": "History 101"},
            headers=_auth(admin_token)
        )
        course_id = create_resp.json()["id"]

        resp = client.put(
            f"/courses/{course_id}",
            json={"title": "World History 101"},
            headers=_auth(admin_token)
        )
        assert resp.status_code == 200
        assert resp.json()["title"] == "World History 101"

    def test_delete_course(self, client, admin_token):
        create_resp = client.post(
            "/courses/",
            json={"title": "Art 101"},
            headers=_auth(admin_token)
        )
        course_id = create_resp.json()["id"]

        resp = client.delete(f"/courses/{course_id}", headers=_auth(admin_token))
        assert resp.status_code == 204
