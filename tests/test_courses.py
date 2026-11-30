def test_unmanaged_legacy_courses_route_is_not_registered(client):
    response = client.get("/courses/")
    assert response.status_code == 404
