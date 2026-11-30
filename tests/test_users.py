from uuid import uuid4

from sqlalchemy import text


def _login(client, account, role):
    response = client.post("/auth/login", json={
        "email": account["email"],
        "password": "pass1234",
        "expected_role": role,
        "school_id": str(account["school_id"]),
    })
    assert response.status_code == 200
    return {"Authorization": f"Bearer {response.json()['access_token']}"}


def test_admin_lists_only_users_with_membership_in_selected_school(client, account_factory, database):
    admin = account_factory("admin-a@example.com", role="Admin")
    same_school = account_factory("member-a@example.com", role="Student")
    school_b = uuid4()
    other_school = account_factory("member-b@example.com", role="Student", school_id=school_b)

    response = client.get("/users/", headers=_login(client, admin, "admin"))
    assert response.status_code == 200
    emails = {row["email"] for row in response.json()}
    assert admin["email"] in emails
    assert same_school["email"] in emails
    assert other_school["email"] not in emails
    assert all("password" not in row and "password_hash" not in row for row in response.json())


def test_non_admin_cannot_list_users(client, account_factory):
    student = account_factory("student@example.com", role="Student")
    headers = _login(client, student, "student")
    assert client.get("/users/", headers=headers).status_code == 403


def test_admin_role_change_is_school_scoped(client, account_factory, database):
    admin = account_factory("role-admin@example.com", role="Admin")
    student = account_factory("role-student@example.com", role="Student")
    headers = _login(client, admin, "admin")
    response = client.put(f"/users/{student['id']}", json={"role": "Back Office"}, headers=headers)
    assert response.status_code == 200
    assert response.json()["role"] == "BACK_OFFICE"
    with database["sessions"]() as db:
        active_roles = db.execute(text("""
            SELECT r.name FROM school_users su JOIN roles r ON r.id=su.role_id
            WHERE su.user_id=:user_id AND su.school_id=:school_id AND su.is_active=1
        """), {"user_id": student["id"].hex,
              "school_id": student["school_id"].hex}).scalars().all()
    assert active_roles == ["BACK_OFFICE"]


def test_admin_removal_deactivates_membership_without_deleting_global_user(
    client, account_factory, database
):
    admin = account_factory("remove-admin@example.com", role="Admin")
    student = account_factory("remove-student@example.com", role="Student")
    response = client.delete(
        f"/users/{student['id']}",
        headers=_login(client, admin, "admin"),
    )
    assert response.status_code == 204
    with database["sessions"]() as db:
        still_exists = db.execute(text("SELECT is_active FROM users WHERE id=:id"),
                                  {"id": student["id"].hex}).scalar_one()
        membership_active = db.execute(text("""
            SELECT is_active FROM school_users WHERE user_id=:id AND school_id=:school_id
        """), {"id": student["id"].hex,
              "school_id": student["school_id"].hex}).scalar_one()
    assert bool(still_exists) is True
    assert bool(membership_active) is False


def test_user_routes_return_not_found_for_another_school(client, account_factory):
    admin = account_factory("other-school-admin@example.com", role="Admin")
    member = account_factory("other-school-member@example.com", role="Teacher", school_id=uuid4())
    response = client.get(f"/users/{member['id']}", headers=_login(client, admin, "admin"))
    assert response.status_code == 404
