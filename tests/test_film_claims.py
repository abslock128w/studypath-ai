"""The film and the semester scene show a student, marks and features. These tests keep them true:

* every outcome and number they show is what the shipped model and its report say today
* every feature the film shows a student, a teacher or a college works, end to end
"""

import json
from pathlib import Path
import shutil
import subprocess

import pytest

from backend.model_service import ModelService
from tests.classroom_helpers import (
    add_mentor, anonymous, create_classroom, csv_bytes, import_marks, import_roster, join, students_by_usn, teacher,
)

ROOT = Path(__file__).resolve().parents[1]
FILM = ROOT / "frontend" / "dev" / "film.js"


@pytest.fixture(scope="module")
def shipped():
    return ModelService.from_files(ROOT / "ml" / "model_package.pkl", ROOT / "ml" / "model_manifest.json",
                                   ROOT / "ml" / "model_metrics.json")


@pytest.fixture(scope="module")
def metrics():
    return json.loads((ROOT / "ml" / "model_metrics.json").read_text(encoding="utf-8"))


def test_the_story_shows_the_models_own_answers(shipped):
    node = shutil.which("node")
    if not node:
        pytest.skip("node is not installed")
    scene = (ROOT / "frontend" / "js" / "gl" / "thread-scene.js").as_uri()
    script = f"import {{ CHECKPOINTS }} from {json.dumps(scene)}; console.log(JSON.stringify(CHECKPOINTS));"
    done = subprocess.run([node, "--input-type=module", "-e", script], capture_output=True, text=True, timeout=30)
    assert done.returncode == 0, done.stderr
    points = [point for branch in json.loads(done.stdout).values() for point in branch]
    assert len(points) == 7
    for point in points:
        student = {key: point[key] for key in
                   ("attendance", "study_hours", "assignment_score", "internal_score", "backlogs")}
        answer = shipped.predict_one({**student, "previous_marks": 58, "weak_subject": "mathematics",
                                      "learning_style": "practice"})
        assert answer["prediction"] == point["outcome"], point
        assert min(99, round(answer["confidence"])) == point["sure"], point


def test_the_films_numbers_match_the_training_report(metrics):
    film = FILM.read_text(encoding="utf-8")
    best = metrics["results"][metrics["best_model"]]
    assert metrics["best_model"] == "SVM (RBF)" and len(metrics["results"]) == 11
    share = best["accuracy"] * (1 if best["accuracy"] > 1 else 100)
    assert f"{share:.1f}%" == "91.8%" and "91.8%" in film
    matrix = best["confusion_matrix_ordered"]
    assert f"const MATRIX = {json.dumps(matrix)};" in film
    # "When it is wrong, it is only one band away."
    assert all(matrix[y][x] == 0 for y in range(4) for x in range(4) if abs(x - y) > 1)

    lanes = json.loads((ROOT / "frontend" / "dev" / "film-model.json").read_text(encoding="utf-8"))["models"]
    assert lanes[0][0] == "SVM (RBF)" and lanes[0][1] > lanes[1][1]
    for name, shown in lanes:
        value = metrics["results"][name]["cv_accuracy"]
        assert shown == pytest.approx(value * (1 if value > 1 else 100), abs=0.051), name


def test_the_teachers_ten_seconds(app):
    """Sixty students: upload the marks once, see who needs you first, give each one a path, watch every step land."""
    api = teacher(app)
    room = create_classroom(api)
    cid = room["id"]
    usns = [f"1SP23CS{n:03}" for n in range(1, 61)]
    import_roster(api, cid, [(usn, f"Student {n}") for n, usn in enumerate(usns, 1)])
    struggling = {usns[n] for n in (9, 17, 28, 38, 43, 55)}

    # one upload for the whole class
    lines = [f"{usn},{code},{'12,15' if usn in struggling else '42,44'}"
             for usn in usns for code in ("BMATS101", "BCS301", "BCS302")]
    uploaded = import_marks(api, cid, lines).get_json()
    assert uploaded["imported"] == 180 and uploaded["error_count"] == 0

    # the risk filter names exactly the six who need help
    high = api.get(f"/api/classrooms/{cid}/students?risk=high").get_json()["students"]
    assert {student["usn"] for student in high} == struggling

    # one journey, given to all six in one go
    steps = [{"title": f"Step {n}", "kind": "read"} for n in range(1, 5)]
    journey = api.post(f"/api/classrooms/{cid}/journeys",
                       {"title": "Back on track", "area": "mathematics", "steps": steps}).get_json()["journey"]
    given = api.post(f"/api/journeys/{journey['id']}/assign", {"student_ids": [student["id"] for student in high]})
    assert given.get_json() == {"assigned": 6, "already": 0}

    # a student finishes a step and the teacher sees it
    student = anonymous(app)
    assert join(student, room["join_code"], sorted(struggling)[0]).status_code == 200
    first = student.get("/api/me/journeys").get_json()["journeys"][0]["steps"][0]
    assert student.post(f"/api/me/steps/{first['id']}/complete").status_code == 200
    seen = api.get(f"/api/journeys/{journey['id']}").get_json()["journey"]["assignments"]
    assert sorted((row["done"], row["total"]) for row in seen) == [(0, 4)] * 5 + [(1, 4)]


def test_every_student_gets_a_mentor(app):
    api = teacher(app)
    cid = create_classroom(api)["id"]
    import_roster(api, cid, [(f"1SP23CS{n:03}", f"Student {n}") for n in range(1, 61)])
    for name in ("mentor_a", "mentor_b", "mentor_c"):
        add_mentor(api, cid, name)
    shared = api.post(f"/api/classrooms/{cid}/mentors/auto-assign", {}).get_json()
    assert [group["students"] for group in shared["groups"]] == [20, 20, 20]
    assert all(student["mentor"] for student in students_by_usn(api, cid).values())


def test_ten_thousand_students_in_one_file(app):
    """The film's 10,000 dots are this file, in this order."""
    source = ROOT / "dataset" / "project_batch_students_10000.csv"
    response = teacher(app).upload("/api/batch", source.name, source.read_bytes())
    assert response.status_code == 200, response.get_json()
    summary = response.get_json()["summary"]
    assert summary["total_students"] == 10000 and summary["invalid"] == 0
