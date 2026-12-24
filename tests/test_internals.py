"""Internal tests: import, the forecast they move, the class outlook and the semester-4 demo class."""

import pytest
from sqlalchemy import func, select

import database
import insights
from backend import demo, manage
from backend.config import build_config
from tests.classroom_helpers import Setup, csv_bytes

pytestmark = pytest.mark.usefixtures("fast_hashing")


def past(code, semester, total, areas):
    return {"code": code, "title": code, "semester": semester, "areas": areas, "credits": 3, "cie": total / 2,
            "see": total / 2, "total": float(total), "result": "pass" if total >= 40 else "fail"}


MATHS = {"code": "BCS405A", "title": "Discrete Mathematics", "semester": 4, "areas": ["mathematics"], "elective": True}
GRAPHS = {**MATHS, "code": "BCS405B", "title": "Graph Theory"}
PAST = [past("M1", 1, 50, ["mathematics"]), past("P1", 1, 80, ["programming"])]


# ----- the forecast

def test_an_internal_moves_the_forecast_by_the_documented_weight():
    # From past marks: 0.6 x 50 + 0.4 x 65 = 56.
    [before] = insights.forecast(PAST, [MATHS])
    assert before["expected"] == before["from_past"] == 56 and before["internals"] == []
    # One test at 8/25 = 32%: 0.6 x 56 + 0.4 x 32 = 46.4.
    [one] = insights.forecast(PAST, [MATHS], internals={"BCS405A": [{"test": 1, "score": 8, "max": 25}]})
    assert (one["expected"], one["from_past"], one["risk"]) == (46, 56, "high")
    assert one["because"] == "It leans on mathematics (your 50%). Internal 1 was 8 of 25."
    # Two tests, 32% and 80%: 0.4 x 56 + 0.6 x 56 = 56. Different maxima are fine.
    [two] = insights.forecast(PAST, [MATHS], internals={
        "BCS405A": [{"test": 2, "score": 40, "max": 50}, {"test": 1, "score": 8, "max": 25}]})
    assert two["expected"] == 56 and two["because"].endswith("The internals were 8 of 25 and 40 of 50.")


def test_a_test_shows_which_elective_was_chosen():
    assert len(insights.forecast(PAST, [MATHS, GRAPHS])) == 2
    [only] = insights.forecast(PAST, [MATHS, GRAPHS], internals={"BCS405B": [{"test": 1, "score": 20, "max": 25}]})
    assert only["code"] == "BCS405B"


def test_internals_never_count_as_marks():
    internals = {"BCS405A": [{"test": 1, "score": 0, "max": 25}]}
    with_test, without = insights.build_profile(PAST, [MATHS], internals), insights.build_profile(PAST, [MATHS])
    for key in ("overall", "areas", "backlogs", "semesters", "headline"):
        assert with_test[key] == without[key], key


def test_outlook_lists_who_is_at_risk_and_why():
    falling = [past("M1", 1, 52, ["mathematics"]), past("M2", 2, 44, ["mathematics"])]
    students = [
        {"id": 1, "usn": "A", "name": "Falling", "marks": falling, "internals": {"BCS405A": [{"test": 1, "score": 7, "max": 25}]}},
        {"id": 2, "usn": "B", "name": "Fine", "marks": [past("M1", 1, 90, ["mathematics"])],
         "internals": {"BCS405A": [{"test": 1, "score": 23, "max": 25}]}},
        {"id": 3, "usn": "C", "name": "Took another elective", "marks": falling, "internals": {}},
        {"id": 4, "usn": "D", "name": "No marks", "marks": [], "internals": {}},
    ]
    [subject] = insights.outlook(students, [MATHS])
    assert (subject["students"], subject["high"], subject["medium"]) == (2, 1, 0)
    assert subject["internal_average"] == 60.0
    [entry] = subject["at_risk"]
    assert entry["name"] == "Falling" and entry["area"]["average"] == 48.0
    assert entry["area"]["history"] == [{"semester": 1, "average": 52.0}, {"semester": 2, "average": 44.0}]


# ----- the import

def upload(api, cid, *lines):
    return api.upload(f"/api/classrooms/{cid}/internals/import", "i.csv", csv_bytes("usn,subject_code,test,score,max", *lines))


def test_import_updates_the_student_page_and_reports_bad_rows(app):
    setup = Setup(app)
    before = setup.student1.get("/api/me").get_json()
    answer = upload(setup.teacher, setup.cid,
                    "1SP23CS001,BCS602,1,6,20", "1SP23CS002,BCS602,1,,",
                    "1SP23CS999,BCS602,1,6,", "1SP23CS001,BMATS101,1,6,", "1SP23CS001,BCS685,1,6,",
                    "1SP23CS001,BCS602,3,6,", "1SP23CS001,BCS602,1,26,", "1SP23CS001,BCS602,1,1e1,").get_json()
    assert (answer["imported"], answer["updated"], answer["skipped"], answer["error_count"]) == (1, 0, 1, 6)
    assert [e["code"] for e in answer["errors"]] == [
        "unknown_student", "unknown_subject", "unknown_subject", "invalid_mark", "invalid_mark", "invalid_mark"]
    after = setup.student1.get("/api/me").get_json()
    item = next(f for f in after["forecast"] if f["code"] == "BCS602")
    assert item["internals"] == [{"test": 1, "score": 6, "max": 20}] and item["expected"] < item["from_past"]
    assert after["overall"] == before["overall"] and after["backlogs"] == before["backlogs"]
    again = upload(setup.teacher, setup.cid, "1SP23CS001,BCS602,1,19,20").get_json()
    assert (again["imported"], again["updated"]) == (0, 1)


def test_the_template_comes_back_as_it_was_downloaded(app):
    setup = Setup(app)
    upload(setup.teacher, setup.cid, "1SP23CS001,BCS602,2,30,40")
    text = setup.teacher.get(f"/api/classrooms/{setup.cid}/internals/template?test=2").get_data(as_text=True)
    lines = text.strip().splitlines()
    assert lines[0].strip() == "usn,name,subject_code,subject_title,test,score,max"
    assert any(line.startswith("1SP23CS001") and line.strip().endswith("BCS602,Machine Learning,2,30,40") for line in lines)
    assert not any("BCS685" in line for line in lines)  # a project has no internal test
    result = setup.teacher.upload(f"/api/classrooms/{setup.cid}/internals/import", "t.csv", text.encode()).get_json()
    assert result["updated"] == 1 and result["imported"] == 0 and result["error_count"] == 0
    assert setup.teacher.get(f"/api/classrooms/{setup.cid}/internals/template?test=3").status_code == 400


def test_a_mentor_sees_the_outlook_of_their_mentees_only(app):
    setup = Setup(app)
    path = f"/api/classrooms/{setup.cid}/outlook"
    names = lambda api: {s["usn"] for subject in api.get(path).get_json()["subjects"] for s in subject["at_risk"]}  # noqa: E731
    assert "1SP23CS001" in names(setup.teacher) and "1SP23CS001" in names(setup.mentor1_api)
    assert "1SP23CS001" not in names(setup.mentor2_api)


def test_deleting_a_student_and_a_class_deletes_their_internals(app):
    setup = Setup(app)
    upload(setup.teacher, setup.cid, "1SP23CS001,BCS602,1,6,", "1SP23CS002,BCS602,1,6,")

    def left():
        with database.read(app.extensions["db"]) as connection:
            return connection.execute(select(func.count()).select_from(database.internals)).scalar()
    assert left() == 2
    setup.teacher.delete(f"/api/students/{setup.sid('1SP23CS001')}")
    assert left() == 1
    setup.teacher.delete(f"/api/classrooms/{setup.cid}")
    assert left() == 0


# ----- the demo class (needs the real catalogue)

@pytest.fixture(scope="module")
def fourth(tmp_path_factory):
    patch = pytest.MonkeyPatch()
    folder = tmp_path_factory.mktemp("fourth")
    patch.delenv("DATABASE_URL", raising=False)
    patch.setenv("STUDYPATH_DB", str(folder / "demo.db"))
    patch.setenv("STUDYPATH_INSTANCE_DIR", str(folder / "instance"))
    patch.setenv("SECRET_KEY", "fourth-test-secret-0123456789")
    config = build_config()
    db = str(folder / "demo.db")
    database.init_db(db)
    owner = database.create_user(db, "head.teacher", "hash", "teacher")
    demo.seed_fourth_semester(config, db, "head.teacher", out=lambda text: None)
    yield config, db, owner
    patch.undo()


def test_demo_class_has_three_semesters_and_one_internal(fourth):
    _config, db, _owner = fourth
    with database.read(db) as connection:
        per_semester = dict(connection.execute(
            select(database.marks.c.semester, func.count()).group_by(database.marks.c.semester)).all())
        assert per_semester == {1: 48 * 8, 2: 48 * 8, 3: 48 * 9}  # nothing for semester 4
        assert connection.execute(select(database.internals.c.test).distinct()).scalars().all() == [1]
        assert connection.execute(select(func.count()).select_from(database.internals)).scalar() == 48 * 6


def test_demo_class_shows_its_stories(fourth):
    from backend import classrooms

    _config, db, owner = fourth
    with database.read(db) as connection:
        room = dict(connection.execute(select(database.classrooms)).mappings().one())
        outlook = classrooms.classroom_outlook(connection, room, {"id": owner}, "class_teacher")
    # The lab has an exam but no internal test yet, so it is estimated from past marks alone.
    assert {s["code"] for s in outlook["subjects"]} == {*demo.FOURTH_INTERNALS, "BCSL404"}
    maths = next(s for s in outlook["subjects"] if s["code"] == "BCS405A")
    assert maths["students"] == 48 and maths["high"] >= 8
    falling = [s for s in maths["at_risk"] if len(s["area"]["history"]) == 3
               and s["area"]["history"][0]["average"] > s["area"]["history"][2]["average"]]
    assert len(falling) >= 8
    surprises = [s for s in maths["at_risk"] if s["from_past"] >= 60]
    assert surprises, "someone with a good record and a poor first internal"


def test_demo_class_reset_replaces_only_itself(fourth):
    config, db, _owner = fourth
    with pytest.raises(SystemExit):
        demo.seed_fourth_semester(config, db, "head.teacher", out=lambda text: None)
    with pytest.raises(SystemExit):
        demo.seed_fourth_semester(config, db, "nobody", out=lambda text: None)
    demo.seed_fourth_semester(config, db, "head.teacher", reset=True, out=lambda text: None)
    with database.read(db) as connection:
        assert connection.execute(select(func.count()).select_from(database.classrooms)).scalar() == 1
        assert connection.execute(select(func.count()).select_from(database.students)).scalar() == 48
    assert manage.build_parser().parse_args(["seed-fourth-semester", "--teacher", "x"]).teacher == "x"


def test_demo_class_has_mentors_journeys_and_an_assignment(fourth):
    config, db, _owner = fourth
    T = database
    with T.write(T.engine_for(db)) as connection:
        T.insert_user(connection, "helping.mentor", "unused-hash", "mentor", "Prof. Helping Mentor")
    demo.seed_fourth_semester(config, db, "head.teacher", reset=True, mentors=("helping.mentor",), out=lambda text: None)
    with T.engine_for(db).connect() as connection:
        students = connection.execute(select(T.students)).mappings().all()
        with_mentor = [s for s in students if s["mentor_id"]]
        assert 0 < len(with_mentor) < len(students)  # some stay free, to show assigning
        assert connection.execute(select(T.journey_assignments.c.journey_id)).first()
        assert connection.execute(select(T.step_progress.c.step_id)).first()
        links = connection.execute(select(T.assignments.c.link)).scalars().all()
    assert len(links) == 1 and links[0].startswith("https://")
    with pytest.raises(SystemExit):
        demo.seed_fourth_semester(config, db, "head.teacher", reset=True, mentors=("nobody",), out=lambda text: None)
