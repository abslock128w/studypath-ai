"""A signed-in student's personal plan, worked out from their own record.

Pure functions: no Flask, no database, no model. Every step names the
student's own subjects and carries the numbers it came from, so a student,
teacher or examiner can check it by hand:

    {"id", "kind", "horizon", "title", "detail", "because",
     "metric": {"label", "now", "target", "max", "unit"} or None,
     "link": {"section", "journey_id"?, "step_id"?} or None}

What decides the steps, in order of urgency:
  1. work that is due (open assignments)
  2. attendance below the exam line           (needs the student's check-in)
  3. subjects not cleared, closest to a pass first, with the exact SEE needed
  4. subjects whose semester-end exam is still to come, with the SEE needed
  5. the weakest area, by its lowest subjects, with a daily amount of practice
     (see practice.py) and this semester's subject that needs the same skills
  6. the riskiest subject coming up, and the past subject it builds on
  7. exam against internals: which half of the marks is being lost
  8. the internal mark to carry into the exam, from the student's usual exam mark
  9. study hours, shared out over the subjects above  (needs the check-in)
 10. for a student with nothing to repair, the next level up
 11. a measurable checkpoint
An area the student has finished with (nothing failed, no subject left in the
current semester) is left out: the plan spends time only where it still counts.
When a prediction is available, the habits the model says pull this student's
result down move up the list. The rules are fixed; the evidence is personal.
"""

import math
import re

import insights
import practice
from learning_path import STYLE_ADVICE

HORIZONS = ("This week", "Weeks 1-2", "Weeks 3-4", "By the exam")
MAX_STEPS = 7
DUE_SOON_DAYS = 7
PAPER_HOURS = 3  # one VTU exam paper
HALF_GAP = 10  # points between CIE % and SE % that count as a pattern
MIN_SUBJECTS_FOR_PATTERN = 3

# Attendance, VTU 22OB 3.7: 85 % in each course; the Vice Chancellor may condone
# up to 10 points on special grounds (medical, NSS/NCC, sports, ...). Below 75 %
# nothing can be condoned: no exam in that course (grade DX), it is repeated.
ATTENDANCE_REQUIRED = 85
ATTENDANCE_FLOOR = 75

# How to practise each area. How much is worked out per student in practice.py.
AREA_PRACTICE = {
    "mathematics": "Take half of them from previous papers, and redo every wrong one three days later.",
    "programming": "Write each one without looking at the solution, then trace its output by hand.",
    "ai_data": "Work them on a small dataset or table, and explain each result in one sentence.",
    "systems": "Draw the mechanism from memory first (a schedule, a page table, a protocol), then check it.",
    "theory": "Write each proof, automaton or derivation without notes, then correct it.",
    "electronics": "Analyse each circuit on paper first, then check it in a simulator.",
    "electrical": "Draw the circuit or phasor diagram before you calculate.",
    "mechanical": "Start each one with a free-body or process diagram.",
    "civil": "Sketch the section or load diagram before you calculate.",
    "science": "Make a one-page sheet per unit, then answer from memory.",
    "language": "Write the answer, then rewrite it after checking grammar and structure.",
    "management": "Write with headings, a diagram and one real example.",
    "project": "Set one deliverable a week and show it to your guide.",
}

# The model knows four weak subjects; the site knows thirteen areas.
MODEL_SUBJECT = {"mathematics": "mathematics", "programming": "programming", "ai_data": "database"}


def _n(value):
    """30.0 -> '30', 30.5 -> '30.5'."""
    return f"{value:g}"


def _pct(value):
    return f"{insights.round0(value)}%"


def _join(words):
    words = list(words)
    return words[0] if len(words) == 1 else ", ".join(words[:-1]) + " and " + words[-1]


def _metric(label, now, target, maximum=100, unit="%"):
    return {"label": label, "now": round(float(now), 1), "target": round(float(target), 1),
            "max": maximum, "unit": unit}


def _step(kind, horizon, priority, title, detail, because, metric=None, link=None, key=""):
    return {
        "id": f"{kind}:{key}" if key else kind, "kind": kind, "horizon": horizon, "title": title,
        "detail": detail, "because": because, "metric": metric, "link": link, "_priority": priority,
    }


def cie_percent(mark):
    return 100.0 * mark["cie"] / mark["cie_max"] if mark["cie_max"] else 0.0


def _is_lab(mark):
    return bool(re.search(r"\blab(oratory)?\b", mark["title"], re.IGNORECASE))


def _live_areas(marks, forecast):
    """Areas that still matter: in the current semester, or with a subject to clear."""
    # A course without a final exam (yoga, NSS, ...) does not make its area worth drilling.
    live = {area for item in forecast if item.get("see_max", 1) for area in item["areas"]}
    live |= {area for m in marks if m["result"] in ("fail", "pending") for area in m["areas"]}
    return live or {area for m in marks for area in m["areas"]}


def _aim(average):
    """A realistic next average: about five points up, on a round number."""
    return min(95, 5 * insights.round0((average + 5) / 5))


def see_needed(mark, rule, total=None):
    """Lowest whole SEE mark that clears the subject (or reaches `total` %) with
    the CIE the student already has. None when no SEE mark can do it."""
    min_cie, min_see, min_total = rule
    if not mark["see_max"] or cie_percent(mark) < min_cie:
        return None
    wanted = max(min_total, total or 0) * (mark["cie_max"] + mark["see_max"]) / 100.0 - mark["cie"]
    need = math.ceil(max(min_see * mark["see_max"] / 100.0, wanted) - 1e-9)
    return need if need <= mark["see_max"] else None


# --------------------------------------------------------------------------
# One function per kind of step
# --------------------------------------------------------------------------

def _assignment_steps(assignments, today):
    due = []
    for item in assignments:
        if item.get("done") or not item.get("due_date"):
            continue
        days = (item["due_date"] - today).days
        if days <= DUE_SOON_DAYS:
            due.append((days, item["title"]))
    if not due:
        return []
    due.sort()
    late = [title for days, title in due if days < 0]

    def when(days):
        if days < 0:
            return f"{insights._plural(-days, 'day')} late"
        return "due today" if days == 0 else f"due in {insights._plural(days, 'day')}"

    listed = _join(f"{title} ({when(days)})" for days, title in due[:3])
    more = f" {len(due) - 3} more after that." if len(due) > 3 else ""
    return [_step(
        "assignment", "This week", 0 if late else 6, f"Hand in “{due[0][1]}”",
        f"In this order: {listed}.{more}",
        f"{insights._plural(len(due), 'assignment')} not ticked as done"
        + (f", {len(late)} past the date." if late else ", due within a week."),
        link={"section": "assignments"},
    )]


def backlogs(marks, rule, semester=None):
    """Every subject not cleared, in the order to take them: the exam-only ones
    closest to a pass first, then those that must be taken again.

    route "exam":     CIE is enough. The CIE mark is carried forward and only the
                      exam is written again (22OB 4.3, 7).
    route "internal": CIE below the minimum in the running semester: still fixable.
    route "repeat":   CIE below the minimum in a finished semester: no exam is
                      allowed, the course is registered for again (22OB 4.2, 10)."""
    rows = []
    for mark in marks:
        if mark["result"] != "fail":
            continue
        need = see_needed(mark, rule)
        floor = math.ceil(rule[0] * mark["cie_max"] / 100.0)
        if need is not None:
            route, gap = "exam", need - (mark["see"] or 0)
        else:
            route, gap = ("internal" if semester and mark["semester"] >= semester else "repeat"), floor - mark["cie"]
        rows.append({
            "code": mark["code"], "title": mark["title"], "semester": mark["semester"], "areas": mark["areas"],
            "route": route, "gap": gap, "cie": mark["cie"], "cie_max": mark["cie_max"], "cie_floor": floor,
            "see": mark["see"], "see_max": mark["see_max"], "need": need,
            # The exam paper is out of 100 and scaled down (22OB 4.3, 3).
            "paper": math.ceil(100.0 * need / mark["see_max"] - 1e-9) if need is not None else None,
            "lab": _is_lab(mark), "links": practice.links(mark["code"], mark["semester"]),
        })
    order = {"internal": 0, "exam": 1, "repeat": 2}
    rows.sort(key=lambda row: (order[row["route"]], row["gap"], -row["semester"], row["code"]))
    return rows


def _backlog_steps(queue, sets):
    steps = []
    practised = {item["code"] for domain in sets for item in domain["past"]}
    for index, row in enumerate(queue[:2]):
        where = f"{row['title']} (semester {row['semester']})"
        horizon, priority = ("Weeks 1-2" if index == 0 else "Weeks 3-4"), 3 + index * 4
        marks_line = f"Your CIE in {where} is {_n(row['cie'])} out of {_n(row['cie_max'])}; the minimum is {row['cie_floor']}."
        internal = _metric("Internal marks", row["cie"], row["cie_floor"], row["cie_max"], "")
        if row["route"] == "internal":
            steps.append(_step(
                "backlog", "This week", 2 + index, f"Save the internals of {row['title']}",
                f"You cannot write the exam until the internal mark reaches {row['cie_floor']} out of {_n(row['cie_max'])}. "
                f"This semester is still running, so ask the subject teacher this week which tests are left.",
                marks_line, internal, {"section": "marks"}, row["code"],
            ))
            continue
        if row["route"] == "repeat":
            steps.append(_step(
                "backlog", horizon, priority, f"Register again for {row['title']}",
                "No exam mark can clear this one, because the internals are below the minimum. The course has to be "
                "registered for again when it is next offered. Ask your class teacher which semester that is.",
                marks_line, internal, {"section": "marks"}, row["code"],
            ))
            continue
        how = ("Repeat each lab program from a blank file until you can finish it without help." if row["lab"]
               else "Its problems are already in your daily set; write one full previous paper a week on top."
               if row["code"] in practised
               else "Solve one previous paper a week, starting with the modules you left blank.")
        had = "" if row["see"] is None else f" Last time you scored {_n(row['see'])}."
        count = "" if len(queue) == 1 else (
            f" You have {insights._plural(len(queue), 'subject')} to clear; "
            + ("this one is closest to a pass." if index == 0 else "this one comes next."))
        steps.append(_step(
            "backlog", horizon, priority, f"Clear {row['title']}: score {row['need']} in the exam",
            f"Your internal mark of {_n(row['cie'])} is carried forward, so {row['need']} out of {_n(row['see_max'])} passes it. "
            f"That is {row['paper']} on the 100-mark paper. {how}",
            f"{where} is not cleared.{had}{count}",
            _metric("Exam marks", row["see"] or 0, row["need"], row["see_max"], ""), {"section": "marks"}, row["code"],
        ))
    return steps


def _pending_step(marks, rule):
    rows = []
    for mark in marks:
        if mark["result"] == "pending":
            need = see_needed(mark, rule)
            if need is not None:
                rows.append((-need, cie_percent(mark), mark["code"], need, mark))
    if not rows:
        return []
    rows.sort(key=lambda item: item[:3])
    need, mark = rows[0][3], rows[0][4]
    first_class = see_needed(mark, rule, total=60)
    better = f" Score {first_class} and the subject reaches 60%." if first_class and first_class > need else ""
    others = [f"{row[4]['title']} needs {row[3]}" for row in rows[1:3]]
    return [_step(
        "exam", "By the exam", 8, f"{mark['title']}: {need} in the exam passes it",
        f"With your internals already in, {need} out of {_n(mark['see_max'])} is the pass line.{better}"
        + (f" {_join(others)}." if others else ""),
        f"Your CIE is {_n(mark['cie'])} out of {_n(mark['cie_max'])}"
        + (", the lowest of the subjects still waiting for an exam." if len(rows) > 1 else " and the exam is still to come."),
        _metric("Exam marks", 0, need, mark["see_max"], ""), {"section": "marks"}, mark["code"],
    )]


def _open_journey(journeys, area):
    """(journey, its current step) for an area, or (None, None)."""
    for journey in journeys:
        if journey.get("area") == area:
            for index, step in enumerate(journey["steps"], start=1):
                if step["status"] == "current":
                    return journey, {**step, "number": index}
    return None, None


def _lowest(marks, area, count):
    """The student's lowest subjects in an area, each title once."""
    result = []
    for mark in sorted((m for m in marks if area in m["areas"]), key=lambda m: (m["total"], m["code"])):
        if mark["title"] not in [m["title"] for m in result]:
            result.append(mark)
    return result[:count]


def _area_steps(sets, area_rows, journeys, style):
    rows = {row["area"]: row for row in area_rows}
    steps = []
    for index, item in enumerate(sets):
        area, row = item["area"], rows[item["area"]]
        named = _join(f"{m['title']} ({_pct(m['total'])})" for m in item["past"])
        amount = insights._plural(item["daily"], item["unit"])
        detail = (f"Start with {named}: {amount} a day, six days a week. {AREA_PRACTICE.get(area, AREA_PRACTICE['theory'])}"
                  if named else f"{amount} a day, six days a week. {AREA_PRACTICE.get(area, AREA_PRACTICE['theory'])}")
        if item["now"]:
            names = _join(m["title"] for m in item["now"])
            detail += f" {names} this semester {'needs' if len(item['now']) == 1 else 'need'} the same skills, so part of the set comes from there."
        journey, current = _open_journey(journeys, area)
        link = {"section": "focus"}
        if current:
            detail += f" Your journey picks this up at step {current['number']} of {len(journey['steps'])}: {current['title']}."
            link = {"section": "journey", "journey_id": journey["id"], "step_id": current["id"]}
        elif index == 0 and style:
            detail += f" {STYLE_ADVICE[style]}"
        target = next((level for level in (50, 60, 75) if level > row["average"]), 75)
        steps.append(_step(
            "area", "Weeks 1-2" if index == 0 else "Weeks 3-4", 5 + index * 6,
            f"Bring {insights.area_in_sentence(area)} up from {_pct(row['average'])} to {target}%",
            detail, row["message"], _metric(row["label"], insights.round0(row["average"]), target), link, area,
        ))
    return steps


def _upcoming_step(marks, forecast):
    core = [item for item in forecast if not item["elective"] and item["areas"] and item["areas"] != ["project"]]
    if not core:
        return []
    subject = core[0]  # the forecast is sorted worst first
    base = sorted(
        (m for m in marks if set(m["areas"]) & set(subject["areas"])), key=lambda m: (m["total"], m["code"])
    )
    detail = "Read each unit before it is taught and solve its previous-paper questions in the same week."
    if base:
        detail = (f"Before unit 2 starts, revise {base[0]['title']}: you scored {_pct(base[0]['total'])} there and this "
                  f"subject uses the same ground. Then stay one unit ahead of the class.")
    target = next((level for level in (50, 60, 75, 85) if level > subject["expected"]), 95)
    return [_step(
        "upcoming", "Weeks 1-2", 9 if subject["risk"] != "low" else 12, f"Get ahead in {subject['title']}", detail,
        f"Your past marks point to about {subject['expected']}% here (between {subject['low']} and "
        f"{subject['high']}). {subject['because']}",
        _metric("Expected", subject["expected"], target), {"section": "focus"}, subject["code"],
    )]


def _pattern_step(marks):
    rows = [m for m in marks if m["see"] is not None and m["see_max"] and m["cie_max"]]
    if len(rows) < MIN_SUBJECTS_FOR_PATTERN:
        return []
    internal = insights.mean(cie_percent(m) for m in rows)
    exam = insights.mean(100.0 * m["see"] / m["see_max"] for m in rows)
    if abs(internal - exam) < HALF_GAP:
        return []
    because = f"Across {len(rows)} subjects you average {_pct(internal)} in internals and {_pct(exam)} in the final exam."
    if exam < internal:
        worst = min(rows, key=lambda m: (100.0 * m["see"] / m["see_max"] - cie_percent(m), m["code"]))
        return [_step(
            "exam_gap", "Weeks 3-4", 10, "Turn what you know into exam marks",
            f"You know more than your exams show. Write one full three-hour paper every week without notes, then mark "
            f"it yourself. Start with {worst['title']}, where the drop was the biggest.",
            because, _metric("Final exam", insights.round0(exam), insights.round0(min(internal, exam + 10))), {"section": "marks"},
        )]
    worst = min(rows, key=lambda m: (cie_percent(m) - 100.0 * m["see"] / m["see_max"], m["code"]))
    return [_step(
        "exam_gap", "Weeks 1-2", 10, "Stop losing marks in the internals",
        f"Your exams are stronger than your internals, and internals are the easier marks. Put every test and "
        f"submission date in one list and prepare three days before each. {worst['title']} lost the most this way.",
        because, _metric("Internals", insights.round0(internal), insights.round0(min(exam, internal + 10))), {"section": "marks"},
    )]


def classes_needed(attendance, target=ATTENDANCE_REQUIRED, held=40):
    """Classes in a row to attend, after `held` classes, to reach `target` %."""
    return math.ceil(held * (target - attendance) / (100 - target) - 1e-9)


def _attendance_step(checkin):
    value = checkin["attendance"]
    if value >= ATTENDANCE_REQUIRED:
        return []
    low = value < ATTENDANCE_FLOOR
    consequence = (
        f"Below {ATTENDANCE_FLOOR}% nothing can be condoned: you cannot write the exam in that course and have to repeat it." if low
        else f"Between {ATTENDANCE_FLOOR}% and {ATTENDANCE_REQUIRED}% you depend on VTU condoning the shortage, for reasons such as illness, NSS or sports.")
    return [_step(
        "attendance", "This week", 1 if low else 4, f"Bring attendance from {_pct(value)} to {ATTENDANCE_REQUIRED}%",
        f"If 40 classes have been held, that takes the next {classes_needed(value)} without missing one. VTU counts every "
        f"course on its own, so ask your class teacher which ones are short.",
        f"You told us {_pct(value)}. VTU asks for {ATTENDANCE_REQUIRED}% in each course. {consequence}",
        _metric("Attendance", value, ATTENDANCE_REQUIRED),
    )]


def goal_hours(checkin, flagged=()):
    """Study hours a day to aim for: at most one more than now, at least 2.5."""
    now = checkin["study_hours"]
    if now < 2.5 or ("study_hours" in flagged and now < 3.5):
        return min(3.5, max(2.5, now + 1))
    return now


def _hours_step(checkin, flagged, sets, queue, focus):
    """The week's study hours, adding up to the same amounts the other steps ask for."""
    now, goal = checkin["study_hours"], goal_hours(checkin, flagged)
    week = goal * 6
    if week <= 0 or not (sets or focus):
        return []
    if sets:
        shares = [(f"{insights.area_in_sentence(item['area'])} practice", item["minutes"] * practice.DAYS / 60) for item in sets]
        paper = next((row for row in queue if row["route"] == "exam" and not row["lab"]), None)
        if paper and week - sum(hours for _, hours in shares) >= PAPER_HOURS + 1:
            shares.append((f"one full {paper['title']} paper", PAPER_HOURS))
    else:  # nothing to repair: a quarter stays free for this week's classes
        weights = [3, 2, 1][:len(focus)]
        shares = [(name, math.floor(week * 0.75 * weight / sum(weights) * 2) / 2) for name, weight in zip(focus, weights)]
    shares = [(name, round(hours, 1)) for name, hours in shares if hours > 0]
    split = _join(f"{_n(hours)} h on {name}" for name, hours in shares)
    rest = _n(round(week - sum(hours for _, hours in shares), 1))
    grow = goal > now
    title = (f"Go from {_n(now)} to {_n(goal)} study hours a day" if grow
             else f"Spend your {_n(round(week, 1))} study hours where they count")
    return [_step(
        "hours", "This week", 4 if "study_hours" in flagged or now < 1.5 else 9, title,
        f"Over six days that is {_n(round(week, 1))} hours a week: {split}. The other {rest} h are for this week's classes.",
        f"You told us you study {_n(now)} hours a day. The split follows where you are losing the most marks.",
        _metric("Hours a day", now, goal, 6 if goal <= 6 else 12, " h") if grow else None,
    )]


def _internals_step(marks, forecast):
    """The internal mark to carry into the exam, from the student's usual exam mark."""
    rows = [m for m in marks if m["see"] is not None and m["see_max"] == 50 and m["cie_max"] == 50]
    coming = [item for item in forecast if not item["elective"]]
    if len(rows) < MIN_SUBJECTS_FOR_PATTERN or not coming:
        return []
    exam, internal = insights.mean(m["see"] for m in rows), insights.mean(m["cie"] for m in rows)
    aim = _aim(insights.mean(m["total"] for m in marks))
    need = aim - insights.round0(exam)
    if not internal < need <= 48:
        return []
    return [_step(
        "internals", "Weeks 3-4", 11, f"Carry {need} out of 50 into every exam",
        f"Your usual exam mark is {insights.round0(exam)} out of 50. Add {need} from internals and the subject lands on {aim}%. "
        f"Check after each internal test: under {need} means that subject gets the extra hour that week.",
        f"Your internals average {insights.round0(internal)} out of 50 over {len(rows)} subjects.",
        _metric("Internal marks", insights.round0(internal), need, 50, ""), {"section": "marks"},
    )]


def _stretch_step(marks, area_rows, live):
    rows = [row for row in area_rows if row["area"] != "project" and row["area"] in live]
    if not rows or any(row["level"] in ("weak", "watch") for row in rows):
        return []
    lowest, best = rows[0], max(rows, key=lambda row: (row["average"], row["area"]))
    target = next((level for level in (75, 85, 95) if level > lowest["average"]), 100)
    subject = _lowest(marks, lowest["area"], 1)[0]
    strength = "" if best is lowest else (
        f" {best['label']} is your strongest area at {_pct(best['average'])}: explain one topic a week to a classmate.")
    return [_step(
        "stretch", "Weeks 1-2", 6,
        f"Take {insights.area_in_sentence(lowest['area'])} from {_pct(lowest['average'])} to {target}%",
        f"Nothing needs repair, so aim higher. Work the long questions in {subject['title']}, your lowest subject "
        f"there at {_pct(subject['total'])}.{strength}",
        f"No backlogs and no weak area this semester. {lowest['label']} has the most room to grow.",
        _metric(lowest["label"], insights.round0(lowest["average"]), target), {"section": "focus"}, lowest["area"],
    )]


def _checkpoint_step(marks, forecast):
    average = insights.mean(m["total"] for m in marks)
    coming = [item for item in forecast if not item["elective"]]
    aim = _aim(average)
    if coming:
        after = (average * len(marks) + aim * len(coming)) / (len(marks) + len(coming))
        detail = (f"Average {aim}% over this semester's {insights._plural(len(coming), 'core subject')} and your overall "
                  f"moves from {average:.1f}% to {after:.1f}%.")
    else:
        detail = f"Aim for {aim}% in your next set of marks."
    return [_step(
        "checkpoint", "By the exam", 5, f"Average {aim}% this semester",
        f"{detail} This plan is worked out again as soon as new marks are in.",
        f"You are at {average:.1f}% over {insights._plural(len(marks), 'subject')}.",
        _metric("Overall", average, aim), {"section": "marks"},
    )]


# --------------------------------------------------------------------------
# Entry points
# --------------------------------------------------------------------------

def model_inputs(marks, area_rows, checkin):
    """The prediction model's eight inputs: four from marks, four from the check-in."""
    decided = [m for m in marks if not m["provisional"]] or marks
    last = max(m["semester"] for m in decided)
    newest = max(m["semester"] for m in marks)
    rows = [row for row in area_rows if row["area"] != "project"]
    weakest = rows[0]["area"] if rows else "theory"
    return {
        "previous_marks": round(insights.mean(m["total"] for m in decided if m["semester"] == last), 1),
        "internal_score": round(min(100.0, insights.mean(cie_percent(m) for m in marks if m["semester"] == newest)), 1),
        "backlogs": min(10, sum(1 for m in marks if m["result"] == "fail")),
        "weak_subject": MODEL_SUBJECT.get(weakest, "theory"),
        **checkin,
    }


def _focus(steps, marks, forecast):
    """Names to spend study hours on, most urgent first. An area is named only
    when no subject from it is on the list yet, so nothing counts twice."""
    subjects = {item["code"]: item for item in [*marks, *forecast]}
    names, covered = [], set()
    for step in sorted(steps, key=lambda s: s["_priority"]):
        key = step["id"].partition(":")[2]
        if key in subjects:
            names.append(subjects[key]["title"])
            covered.update(subjects[key]["areas"])
        elif key not in covered:
            names.append(insights.area_in_sentence(key))
            covered.add(key)
    return list(dict.fromkeys(names))


def practice_sets(marks, forecast, area_rows, checkin=None):
    """The practice behind the area steps: see practice.py."""
    if not marks:
        return []
    return practice.domains(marks, forecast, area_rows, _live_areas(marks, forecast),
                            goal_hours(checkin) if checkin else None)


def build(marks, forecast, area_rows, journeys, assignments, rule, today, checkin=None, reasons=None, semester=None):
    """The ordered steps (at most MAX_STEPS). No marks: no steps, nothing is made up."""
    if not marks:
        return []
    flagged = {item["feature"] for item in reasons or [] if item.get("impact") in ("high", "medium")}
    style = checkin["learning_style"] if checkin else None

    live = _live_areas(marks, forecast)
    queue, sets = backlogs(marks, rule, semester), practice_sets(marks, forecast, area_rows, checkin)
    steps = _backlog_steps(queue, sets) + _area_steps(sets, area_rows, journeys, style)
    steps += _upcoming_step(marks, forecast) + _stretch_step(marks, area_rows, live)
    if checkin:
        steps += _attendance_step(checkin)
        steps += _hours_step(checkin, flagged, sets, queue, _focus(steps, marks, forecast)[:3])
    steps += _assignment_steps(assignments, today) + _pending_step(marks, rule) + _pattern_step(marks)
    steps += _internals_step(marks, forecast) + _checkpoint_step(marks, forecast)

    steps.sort(key=lambda s: s["_priority"])
    steps = steps[:MAX_STEPS]
    # A timeline that ends at the checkpoint.
    steps.sort(key=lambda s: (HORIZONS.index(s["horizon"]), s["kind"] == "checkpoint", s["_priority"]))
    return [{key: value for key, value in step.items() if key != "_priority"} for step in steps]
