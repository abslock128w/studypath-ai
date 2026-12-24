"""The personal path (/api/me/plan): what it says follows from the student's own record.

The expected numbers are worked out by hand from the VTU 2022 rules: internals (CIE) at
least 20 of 50, exam (SEE) at least 18 of 50 and 40 of 100 together; the internal mark is
carried forward when only the exam is written again; 85% attendance in each course.
"""

import csv
import json
import re
from pathlib import Path

import pytest

import database
import practice
import student_plan
from tests.classroom_helpers import Setup, anonymous, import_marks, join

pytestmark = pytest.mark.usefixtures("fast_hashing")

CHECKIN = {"attendance": 80, "study_hours": 2, "assignment_score": 60, "learning_style": "mixed"}
# Weak in maths, with a C exam and a maths exam to clear and one subject to register for again.
WEAK = ["1SP23CS003,BMATS101,21,12", "1SP23CS003,BPOPS103,22,17", "1SP23CS003,BMATS201,15,20",
        "1SP23CS003,BCS301,24,20", "1SP23CS003,BCS304,38,36", "1SP23CS003,BCS303,37,35"]
STRONG = ["1SP23CS005,BMATS101,46,44", "1SP23CS005,BPOPS103,45,43", "1SP23CS005,BMATS201,47,45",
          "1SP23CS005,BCS301,44,42", "1SP23CS005,BCS304,40,38", "1SP23CS005,BCS303,45,40"]

CATALOGUE = Path(__file__).resolve().parents[1] / "data" / "vtu" / "subjects.csv"


def catalogue():
    with open(CATALOGUE, encoding="utf-8", newline="") as handle:
        return list(csv.DictReader(handle))


@pytest.fixture
def setup(app):
    return Setup(app)


def student(app, setup, usn, lines):
    if lines:
        assert import_marks(setup.teacher, setup.cid, lines).status_code == 200
    code = setup.teacher.get(f"/api/classrooms/{setup.cid}").get_json()["classroom"]["join_code"]
    api = anonymous(app)
    assert join(api, code, usn).status_code == 200
    return api


def plan_of(api):
    response = api.get("/api/me/plan")
    assert response.status_code == 200, response.get_json()
    return response.get_json()


# ---------------------------------------------------------------- what the record says

def test_backlogs_follow_the_pass_rules_and_the_order_to_take_them(app, setup):
    plan = plan_of(student(app, setup, "1SP23CS003", WEAK))
    rows = [(row["code"], row["route"], row["need"], row["paper"]) for row in plan["backlogs"]]
    assert rows == [
        ("BPOPS103", "exam", 18, 36),     # 22 + 18 = 40; scored 17, so 1 short
        ("BMATS101", "exam", 19, 38),     # 21 + 19 = 40; scored 12, so 7 short
        ("BMATS201", "repeat", None, None),  # 15 of 50 internals: no exam can clear it
    ]
    first = next(step for step in plan["steps"] if step["kind"] == "backlog")
    assert first["title"] == "Clear Principles of Programming using C: score 18 in the exam"
    assert "36 on the 100-mark paper" in first["detail"] and "carried forward" in first["detail"]


def test_a_low_internal_can_still_be_saved_only_in_the_running_semester(app, setup):
    api = student(app, setup, "1SP23CS003", ["1SP23CS003,BCS601,12,", "1SP23CS003,BMATS201,15,20"])
    routes = {row["code"]: row["route"] for row in plan_of(api)["backlogs"]}
    assert routes == {"BCS601": "internal", "BMATS201": "repeat"}


def test_the_weak_domain_gets_problems_from_old_and_current_subjects(app, setup):
    plan = plan_of(student(app, setup, "1SP23CS003", WEAK))
    maths = plan["practice"][0]
    assert maths["area"] == "mathematics" and maths["unit"] == "problem"
    assert {item["code"] for item in maths["past"]} == {"BMATS101", "BMATS201"}
    current = {row["code"] for row in catalogue() if row["scheme"] == "2022" and row["semester"] == "6"
               and "mathematics" in row["areas"]}
    assert maths["now"] and {item["code"] for item in maths["now"]} <= current
    # 33, 35 and 44 average 37.3%: under 45 is 100 minutes, a backlog adds 20, a problem takes 12.
    assert (maths["average"], maths["daily"], maths["minutes"]) == (37.3, 10, 120)
    for week in maths["weeks"]:
        assert week["total"] == 60 == sum(item["count"] for item in week["sets"])
    repair = [sum(i["count"] for i in w["sets"] if i["role"] == "repair") for w in maths["weeks"]]
    assert repair == [45, 36, 30, 24]
    assert [week["mixed"] for week in maths["weeks"]] == [False, False, False, True]


def test_two_students_in_one_class_get_different_paths(app, setup):
    weak = plan_of(student(app, setup, "1SP23CS003", WEAK))
    strong = plan_of(student(app, setup, "1SP23CS005", STRONG))
    assert not strong["backlogs"] and not strong["practice"]
    assert "stretch" in [step["kind"] for step in strong["steps"]]
    assert not {s["title"] for s in weak["steps"]} & {s["title"] for s in strong["steps"]}
    for plan in (weak, strong):
        assert 1 <= len(plan["steps"]) <= student_plan.MAX_STEPS
        assert plan["steps"][-1]["kind"] == "checkpoint"
        assert all(step["because"] for step in plan["steps"])
        assert not re.search(r"\b(None|nan|undefined)\b", json.dumps(plan["steps"]).replace("null", ""))


def test_without_marks_nothing_is_made_up(app, setup):
    plan = plan_of(student(app, setup, "1SP23CS006", []))
    assert plan["steps"] == plan["backlogs"] == plan["practice"] == plan["history"] == []
    assert plan["average"] is None and plan["prediction"] is None


# ---------------------------------------------------------------- the check-in

def test_the_checkin_changes_the_plan_and_runs_the_model(app, setup):
    api = student(app, setup, "1SP23CS003", WEAK)
    assert "attendance" not in [step["kind"] for step in plan_of(api)["steps"]]
    assert api.put("/api/me/checkin", CHECKIN).status_code == 200
    plan = plan_of(api)
    assert plan["checkin"] == CHECKIN
    step = next(step for step in plan["steps"] if step["kind"] == "attendance")
    # 32 of 40 attended; (32 + n) / (40 + n) reaches 85% at n = 13.3.
    assert "next 14" in step["detail"] and "85%" in step["title"]
    # Two hours a day become three; maths may take 40% of that: 72 minutes, 6 problems.
    assert (plan["practice"][0]["daily"], plan["practice"][0]["minutes"]) == (6, 72)
    if plan["prediction"]:
        assert plan["prediction"]["band"] in ("Low", "Average", "Good", "Excellent")
    assert api.delete("/api/me/checkin").status_code == 200
    assert plan_of(api)["checkin"] is None


@pytest.mark.parametrize("change", [
    {"attendance": 101}, {"attendance": None}, {"study_hours": -1}, {"assignment_score": "many"},
    {"learning_style": "sleeping"},
])
def test_a_bad_checkin_is_refused_and_not_stored(app, setup, change):
    api = student(app, setup, "1SP23CS003", WEAK)
    response = api.put("/api/me/checkin", {**CHECKIN, **change})
    assert response.status_code == 400
    assert next(iter(change)) in response.get_json()["fields"]
    assert plan_of(api)["checkin"] is None


def test_the_checkin_goes_with_the_student(app, setup):
    api = student(app, setup, "1SP23CS003", WEAK)
    assert api.put("/api/me/checkin", CHECKIN).status_code == 200
    assert setup.teacher.delete(f"/api/students/{setup.sid('1SP23CS003')}").status_code == 200
    with app.extensions["db"].connect() as connection:
        assert connection.execute(database.student_checkins.select()).first() is None


@pytest.mark.parametrize("attendance,classes", [(85, 0), (84, 3), (80, 14), (75, 27), (60, 67)])
def test_classes_needed_is_the_smallest_number_that_reaches_85(attendance, classes):
    assert student_plan.classes_needed(attendance) == classes
    attended = attendance * 0.4
    assert (attended + classes) / (40 + classes) >= 0.85 - 1e-9
    if classes:
        assert (attended + classes - 1) / (40 + classes - 1) < 0.85


# ---------------------------------------------------------------- the study links

def test_study_bank_matches_the_catalogue_and_links_straight_to_papers_and_notes():
    bank = practice.bank()
    assert set(bank["subjects"]) <= {row["code"] for row in catalogue()}
    for code, entry in bank["subjects"].items():
        assert set(entry) <= {"past", "model", "notes", "lab", "modules"}
        for paper in entry.get("past", []):
            assert re.fullmatch(r"https://drive\.google\.com/file/d/[\w-]+/view", paper["url"]), code
            assert re.search(r"20\d\d", paper["when"]), code
        if "model" in entry:
            assert re.fullmatch(r"https://vtu\.ac\.in/pdf/QP/[\w-]+\.pdf", entry["model"]), code
        for number, url in enumerate(entry.get("notes", []), 1):
            assert url is None or re.search(rf"^https://vtucircle\.com/[\w-]*module-?{number}", url), (code, url)
        assert len(entry.get("modules", range(5))) == len(entry.get("notes", range(5))) == 5, code


def test_the_plan_links_each_module_to_its_own_notes():
    [first, second] = practice.topics("BMATS101", (1, 2))
    assert "module-1" in first["notes"] and "module-2" in second["notes"] and second["name"]
    assert practice.topics("UNKNOWN", (3,)) == [{"module": 3, "name": None, "notes": None}]
    kinds = [link["kind"] for link in practice.links("BCS403")]
    assert kinds == ["past", "past", "model"] and practice.links("UNKNOWN") == []


# Homepages, course homes and lists: a student would have to search from there.
GENERAL = re.compile(r"^https?://[^/]+/?$|nptel\.ac\.in/courses|/pages/(assignments|exams|quizzes|problem-sets)/?$|"
                     r"ocw\.mit\.edu/courses/[^/]+/?$|tutorial|-semester-|/courses/?$|CalcII?\.aspx$|youtube\.com/(?!watch)", re.I)


def test_no_journey_step_links_to_a_general_page():
    templates = json.loads((Path(__file__).resolve().parents[1] / "data" / "journey_templates.json").read_text(encoding="utf-8"))["templates"]
    from backend.demo import DEMO_JOURNEY
    for area, steps in [(t["area"], t["steps"]) for t in templates] + [("demo", DEMO_JOURNEY)]:
        for step in steps:
            if step["kind"] == "meet":
                continue
            url = step["resource_url"].replace("tutorial.math.lamar.edu", "lamar.edu")
            assert not GENERAL.search(url), (area, step["title"], url)
            assert step["resource_label"], (area, step["title"])
