"""The head of department: the overview numbers, staff accounts and who may reach them."""

import pytest
from sqlalchemy import select

import database
from backend import department
from tests.classroom_helpers import (
    STAFF_PASSWORD, Setup, anonymous, create_classroom, make_user, signed_in,
)
from tests.conftest import TEACHER_USER

pytestmark = pytest.mark.usefixtures("fast_hashing")

ROUTES = [
    ("GET", "/api/department", None),
    ("GET", "/api/department/classrooms/{cid}", None),
    ("PATCH", "/api/department/classrooms/{cid}", {"class_teacher_id": 1}),
    ("GET", "/api/department/staff", None),
    ("POST", "/api/department/staff", {"username": "newteacher", "name": "New Teacher"}),
    ("POST", "/api/department/staff/{mid}/reset-password", None),
    ("DELETE", "/api/department/staff/{mid}", None),
]


@pytest.fixture
def world(app):
    setup = Setup(app)
    make_user(app, "hod", "admin", name="Head of Department")
    setup.hod = signed_in(app, "HOD", STAFF_PASSWORD)  # usernames ignore case
    return setup


def path_of(world, path):
    return path.format(cid=world.cid, mid=world.mentor2["id"])


def person(world, username):
    return next(p for p in world.hod.get("/api/department/staff").get_json()["staff"] if p["username"] == username)


# ----- who may come in

@pytest.mark.parametrize("method,path,body", ROUTES)
def test_only_the_hod_gets_in(app, world, method, path, body):
    url = path_of(world, path)
    assert anonymous(app).request(method, url, json=body).status_code == 401
    for api in (world.teacher, world.mentor1_api, world.student1):
        assert api.request(method, url, json=body).status_code == 403
    if method != "GET":
        assert world.hod.request(method, url, json=body, csrf=False).status_code == 403
    if "class_teacher_id" in (body or {}):
        body = {"class_teacher_id": person(world, TEACHER_USER)["id"]}
    assert world.hod.request(method, url, json=body).status_code < 400


def test_the_blueprint_has_no_route_missing_from_this_test(app):
    rules = {(method, rule.rule.replace("<int:classroom_id>", "{cid}").replace("<int:user_id>", "{mid}"))
             for rule in app.url_map.iter_rules() if rule.endpoint.startswith("department.")
             for method in rule.methods - {"HEAD", "OPTIONS"}}
    assert rules == {(method, path) for method, path, _ in ROUTES}


def test_the_hod_reads_a_class_but_cannot_change_it(world):
    assert world.hod.get(f"/api/department/classrooms/{world.cid}").status_code == 200
    assert world.hod.get(f"/api/classrooms/{world.cid}").status_code == 404
    assert world.hod.delete(f"/api/students/{world.sid('1SP23CS001')}").status_code == 404
    assert world.hod.get("/api/department/classrooms/99999").status_code == 404


# ----- the numbers

def test_the_overview_agrees_with_the_class_page(world):
    data = world.hod.get("/api/department").get_json()
    page = world.teacher.get(f"/api/classrooms/{world.cid}").get_json()["summary"]
    room = next(item for item in data["classes"] if item["id"] == world.cid)
    for key in ("with_marks", "average", "risk", "weak_areas"):
        assert room[key] == page[key], key
        assert data["totals"][key] == page[key], key
    assert data["totals"]["students"] == len(data["students"]) == 6
    roster = {row["usn"]: row for row in world.teacher.get(
        f"/api/classrooms/{world.cid}/students").get_json()["students"]}
    for point in data["students"]:
        row = roster[point["usn"]]
        assert (point["average"], point["backlogs"], point["risk"]) == (row["average"], row["backlogs"], row["risk"])
    assert [term["semester"] for term in data["semesters"]] == page["marks_semesters"]


def test_totals_cover_every_class(app, world):
    make_user(app, "second", "teacher")
    other = create_classroom(signed_in(app, "second", STAFF_PASSWORD), name="CSE 4B", semester=4)
    data = world.hod.get("/api/department").get_json()
    assert data["totals"]["classes"] == 2 and {room["id"] for room in data["classes"]} == {world.cid, other["id"]}
    empty = next(room for room in data["classes"] if room["id"] == other["id"])
    assert empty["average"] is None and empty["students"] == 0
    assert data["totals"]["students"] == sum(room["students"] for room in data["classes"])


def test_a_department_without_classes(app):
    make_user(app, "hod", "admin")
    data = signed_in(app, "hod", STAFF_PASSWORD).get("/api/department").get_json()
    assert data["totals"]["students"] == 0 and data["totals"]["average"] is None
    assert data["classes"] == data["students"] == data["semesters"] == []


def test_no_answer_carries_a_join_code_or_a_hash(world):
    code = world.teacher.get(f"/api/classrooms/{world.cid}").get_json()["classroom"]["join_code"]
    for path in ("/api/department", f"/api/department/classrooms/{world.cid}", "/api/department/staff"):
        text = world.hod.get(path).get_data(as_text=True)
        assert code not in text and "password" not in text and "scrypt" not in text


# ----- staff accounts

def test_a_new_teacher_signs_in_and_makes_a_class(app, world):
    answer = world.hod.post("/api/department/staff", {"username": "Meera.Nair", "name": "Prof. Meera Nair"})
    assert answer.status_code == 201
    body = answer.get_json()
    assert body["person"]["username"] == "meera.nair" and body["person"]["role"] == "teacher"
    meera = signed_in(app, "meera.nair", body["temporary_password"])
    create_classroom(meera, name="CSE 2A", semester=2)
    assert [room["name"] for room in person(world, "meera.nair")["classes"]] == ["CSE 2A"]


def test_a_new_mentor_can_go_straight_into_a_class(app, world):
    answer = world.hod.post("/api/department/staff", {
        "username": "asha.k", "name": "Prof. Asha K", "role": "mentor", "classroom_id": world.cid})
    assert answer.status_code == 201
    assert [room["id"] for room in person(world, "asha.k")["mentoring"]] == [world.cid]
    asha = signed_in(app, "asha.k", answer.get_json()["temporary_password"])
    assert [room["my_role"] for room in asha.get("/api/classrooms").get_json()["classrooms"]] == ["mentor"]


def test_a_mentor_for_an_unknown_class_is_not_created(world):
    answer = world.hod.post("/api/department/staff", {
        "username": "lost", "name": "Lost Mentor", "role": "mentor", "classroom_id": 999999})
    assert answer.status_code == 404
    assert "lost" not in {p["username"] for p in world.hod.get("/api/department/staff").get_json()["staff"]}


@pytest.mark.parametrize("body,field", [
    ({"name": "No Username"}, "username"),
    ({"username": "noname"}, "name"),
    ({"username": "1SP23CS009", "name": "Looks like a USN"}, "username"),
    ({"username": "boss2", "name": "Another HOD", "role": "admin"}, "role"),
    ({"username": "kid", "name": "A Student", "role": "student"}, "role"),
])
def test_refused_new_accounts(world, body, field):
    answer = world.hod.post("/api/department/staff", body)
    assert answer.status_code == 400 and field in answer.get_json()["fields"]


def test_a_taken_username_is_refused_whatever_the_case(world):
    answer = world.hod.post("/api/department/staff", {"username": "MENTOR1", "name": "Copy"})
    assert answer.status_code == 409 and answer.get_json()["code"] == "username_exists"


def test_reset_ends_the_old_login_and_lifts_a_lockout(app, world):
    for _ in range(12):
        anonymous(app).post("/api/auth/login", {"username": "mentor1", "password": "wrong-password"})
    answer = world.hod.post(f"/api/department/staff/{world.mentor1['id']}/reset-password")
    assert answer.status_code == 200
    assert world.mentor1_api.get("/api/classrooms").status_code == 401
    signed_in(app, "mentor1", answer.get_json()["temporary_password"])


def test_students_and_admins_are_not_staff_to_manage(app, world):
    with database.read(app.extensions["db"]) as connection:
        ids = connection.execute(select(database.users.c.id).where(
            database.users.c.role.in_(("student", "admin")))).scalars().all()
    assert len(ids) >= 2
    for user_id in [*ids, 99999]:
        assert world.hod.post(f"/api/department/staff/{user_id}/reset-password").status_code == 404
        assert world.hod.delete(f"/api/department/staff/{user_id}").status_code == 404


def test_a_teacher_with_a_class_is_removed_only_after_a_handover(app, world):
    old = person(world, TEACHER_USER)["id"]
    refused = world.hod.delete(f"/api/department/staff/{old}")
    assert refused.status_code == 409 and refused.get_json()["code"] == "has_classes"
    journey = world.teacher.post(f"/api/classrooms/{world.cid}/journeys", {
        "title": "Kept", "steps": [{"title": "One", "kind": "read"}]}).get_json()["journey"]

    new = world.hod.post("/api/department/staff", {"username": "newteacher", "name": "New Teacher"}).get_json()
    url = f"/api/department/classrooms/{world.cid}"
    for wrong in (world.mentor1["id"], 99999):
        assert world.hod.patch(url, {"class_teacher_id": wrong}).status_code == 400
    room = world.hod.patch(url, {"class_teacher_id": new["person"]["id"]}).get_json()["classroom"]
    assert room["class_teacher"] == "New Teacher"
    assert world.teacher.get(f"/api/classrooms/{world.cid}").status_code == 404

    assert world.hod.delete(f"/api/department/staff/{old}").status_code == 200
    assert world.teacher.get("/api/classrooms").status_code == 401
    heir = signed_in(app, "newteacher", new["temporary_password"])
    assert len(heir.get(f"/api/classrooms/{world.cid}/students").get_json()["students"]) == 6
    assert heir.get(f"/api/journeys/{journey['id']}").status_code == 200


def test_removing_a_mentor_frees_their_students(world):
    assert world.hod.delete(f"/api/department/staff/{world.mentor1['id']}").status_code == 200
    students = world.teacher.get(f"/api/classrooms/{world.cid}/students").get_json()["students"]
    assert len(students) == 6
    assert {s["mentor"]["name"] for s in students if s["mentor"]} == {"Prof. Ravi K"}


def test_every_link_to_an_account_has_a_rule_for_removal():
    """remove_staff handles SET NULL and CASCADE; class_teacher_id is the one it checks by hand."""
    unruled = {f"{table.name}.{column.name}" for table in database.metadata.sorted_tables for column in table.columns
               for key in column.foreign_keys
               if key.column is database.users.c.id and key.ondelete not in ("SET NULL", "CASCADE")}
    assert unruled == {"classrooms.class_teacher_id"}
    assert department.MANAGED_ROLES == ("teacher", "mentor")
