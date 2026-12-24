"""The VTU subject lists: each branch has its own subjects, and one student takes one option per choice."""

import csv
from pathlib import Path

import pytest

import insights
from backend.catalogue import add_slots, find_subject, parse_subject_row, slot_of, subject_out
from backend.demo import FOURTH_SUBJECTS, _taken_subjects

ROOT = Path(__file__).resolve().parents[1]


@pytest.fixture(scope="module")
def lists():
    with open(ROOT / "data" / "vtu" / "subjects.csv", encoding="utf-8", newline="") as handle:
        rows = [row for row in map(parse_subject_row, csv.DictReader(handle)) if row]
    found = {}
    for row in rows:
        found.setdefault((row["scheme"], row["branch"]), []).append(subject_out(row))
    return {key: add_slots(subjects) for key, subjects in found.items()}


def everyone(subjects, semester):
    return {s["code"] for s in subjects if s["semester"] == semester and not s["choice"] and not s["elective"]}


def options(subjects, semester, slot):
    return {s["code"] for s in subjects if s["semester"] == semester and s["slot"] == slot}


# Read off the scheme documents 38aidssch.pdf, 38csedssch.pdf and 38dssch.pdf on vtu.ac.in.
SAME_IN_3 = {"BCS302", "BCS303", "BCS304", "BCSL305", "BSCK307"}
SAME_IN_4 = {"BCS401", "BCS403", "BCSL404", "BBOC407", "BUHK408"}
CORE = {
    "AIDS": {3: SAME_IN_3 | {"BCS301"}, 4: SAME_IN_4 | {"BAD402"},
             6: {"BAD601", "BCS602", "BCSL606", "BAD685", "BIKS609"},
             7: {"BAI701", "BAD702", "BAD703", "BAD786"}},
    "CSDS": {3: SAME_IN_3 | {"BCS301"}, 4: SAME_IN_4 | {"BCS402"},
             6: {"BAD601", "BDS602", "BCSL606", "BCD685", "BIKS609"},
             7: {"BDS701", "BAD702", "BCS703", "BCD786"}},
    "DS": {3: SAME_IN_3 | {"BDS301"}, 4: SAME_IN_4 | {"BDS402"}},
}


@pytest.mark.parametrize("branch, semester", [(b, s) for b, by in CORE.items() for s in by])
def test_the_data_science_branches_have_their_own_core_subjects(lists, branch, semester):
    assert everyone(lists["2022", branch], semester) == CORE[branch][semester]


def test_the_professional_electives_of_semester_5_differ(lists):
    ai, cse_ds = lists["2022", "AIDS"], lists["2022", "CSDS"]
    assert "BAD515C" in options(ai, 5, "515") and "BAD515C" not in options(cse_ds, 5, "515")
    assert "BCD515C" in options(cse_ds, 5, "515") and "BCD515C" not in options(ai, 5, "515")
    # VTU circular 2200 of 12 August 2025 added this one to AI&DS, AI&ML and Data Science only.
    for branch in ("AIDS", "AIML", "DS"):
        assert "BAI515E" in options(lists["2022", branch], 5, "515")
    assert "BAI515E" not in options(cse_ds, 5, "515")


CREDITS_2022 = {1: (20,), 2: (20,), 3: (20, 21), 4: (19, 20), 5: (22,), 6: (18,), 7: (24,), 8: (16,)}


def test_one_option_per_choice_adds_up_to_vtus_credits_in_every_branch(lists):
    """A missing, extra or double subject breaks these sums. A 2022 degree is 160 credits."""
    whole = 0
    for (scheme, branch), subjects in lists.items():
        if scheme != "2022":
            continue
        sums = {n: sum(s["credits"] for s in _taken_subjects(subjects, n)) for n in {s["semester"] for s in subjects}}
        for semester, total in sums.items():
            assert total in CREDITS_2022[semester], (branch, semester, total)
        if len(sums) == 8:
            assert sum(sums.values()) == 160, branch
            whole += 1
    assert whole >= 40


def test_2025_credits_match_the_totals_vtu_prints(lists):
    allowed = {1: (21,), 2: (21,), 3: (21,), 4: (21, 22), 5: (21, 22), 6: (21,), 7: (20,), 8: (15,)}
    for (scheme, branch), subjects in lists.items():
        if scheme == "2025":
            for semester in {s["semester"] for s in subjects}:
                total = sum(s["credits"] for s in _taken_subjects(subjects, semester))
                assert total in allowed[semester], (branch, semester, total)


def test_no_code_means_two_subjects_in_the_2022_computer_branches(lists):
    names = {}
    for (scheme, branch), subjects in lists.items():
        if scheme == "2022" and branch in {"CSE", "ISE", "AIML", "AIDS", "CSDS", "DS", "CSAI", "CSAIML", "CSICB",
                                           "CSIOT", "CSCY", "CS", "COMPE", "CCE", "CSBS", "CSDG", "CST", "CYS"}:
            for s in subjects:
                names.setdefault(s["code"], set()).add(s["title"].lower().replace("&", "and"))
    # The scheme of CSE (AI & ML) itself calls BCS602 "Machine Learning -I".
    assert {code for code, titles in names.items() if len(titles) > 1} <= {"BCS602"}


@pytest.mark.parametrize("code, kind, slot", [
    ("BCS515A", "theory", "515"), ("BAD515B", "theory", "515"), ("BCSL358C", "lab", "358"),
    ("1BECL406A", "lab", "406"), ("BNSK459", "audit", "A459"), ("1BNSK409", "audit", "A409"),
    ("1BEC409", "theory", "409"), ("18CS641", "theory", "64"), ("BXX654X", "theory", "654"),
])
def test_slots(code, kind, slot):
    assert slot_of(code, kind) == slot


def test_a_code_may_be_written_as_the_scheme_or_the_syllabus_prints_it(lists):
    index = {s["code"]: s for s in lists["2022", "AIDS"]}
    assert find_subject(index, "BCS358C")["code"] == "BCSL358C"
    assert find_subject(index, "BAI402")["code"] == "BAD402"
    assert find_subject(index, "BCS402") is None  # Microcontrollers: CSE (Data Science) has it, AI&DS does not


def test_the_demo_class_takes_one_of_each_choice(lists):
    subjects = lists["2022", "CSE"]
    first = {s["code"] for s in _taken_subjects(subjects, 1)}
    second = {s["code"] for s in _taken_subjects(subjects, 2)}
    assert {"BPHYS102", "BPOPS103"} <= first and "BCHES102" not in first
    assert {"BCHES202", "BCEDK203"} <= second and "BPHYS202" not in second
    slots = {s["code"]: s["slot"] for s in subjects}
    for codes in FOURTH_SUBJECTS.values():
        assert len({slots[code] for code in codes}) == len(codes)
    # VTU: an emerging technology course in one semester means a programming course in the other.
    assert any(c.startswith("BETCK") for c in FOURTH_SUBJECTS[1]) and any(c.startswith("BPLCK") for c in FOURTH_SUBJECTS[2])


def test_the_forecast_says_which_subjects_are_alternatives(lists):
    current = [s for s in lists["2022", "AIDS"] if s["semester"] == 5]
    marks = [{"code": "BCS301", "title": "Maths", "semester": 3, "areas": ["mathematics"], "total": 60.0, "result": "pass"}]
    rows = {row["code"]: row for row in insights.forecast(marks, current)}
    assert rows["BCS501"]["slot"] is None and not rows["BCS501"]["elective"]
    assert rows["BAD515B"]["slot"] == rows["BAI515E"]["slot"] == "515"
    assert not any(code.startswith(("BNSK", "BPEK", "BYOK")) for code in rows)


def test_titles_are_readable(lists):
    """Titles read from a PDF where two revisions overlap come out as mixed letters."""
    for (scheme, branch), subjects in lists.items():
        for s in subjects:
            words = [w for w in s["title"].replace("&", " ").split() if w.isalpha()]
            short = sum(len(w) == 1 for w in words)
            assert short <= 3, (scheme, branch, s["code"], s["title"])
            assert len(s["title"]) < 140 and s["title"].count("(") == s["title"].count(")"), (scheme, branch, s["code"], s["title"])


def test_the_ai_and_data_science_branches_have_study_links():
    import practice
    for code in ("BAD402", "BCS402", "BAD515B", "BAD515C", "BAI515E", "BAD601", "BCS602", "BDS602", "BAI701", "BDS701", "BAD702", "BAD703"):
        assert practice.links(code) or any(t["notes"] for t in practice.topics(code, (1, 2, 3, 4, 5))), code


def test_computer_branches_have_no_subject_tagged_as_another_engineering_field(lists):
    """The tag decides which marks predict which subject: "Mining Massive Data" is not mining engineering."""
    computer = {"CSE", "ISE", "AIML", "AIDS", "CSDS", "DS", "CSAI", "CSAIML", "CSICB", "CSIOT", "CSCY", "CYS", "CS",
                "COMPE", "CCE", "CSBS", "CSDG", "CST", "CSAIDS"}
    for (scheme, branch), subjects in lists.items():
        for s in subjects:
            if branch in computer and s["semester"] >= 3:
                assert not {"civil", "mechanical", "electrical"} & set(s["areas"]), (scheme, s["code"], s["title"])
