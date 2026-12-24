"""Practice sets for a student's weak subject domains, and the queue of backlogs.

Pure functions, like student_plan. For each weak domain (mathematics,
programming, ...) a set is built from the student's own subjects:

  * repair: past subjects in the domain, uncleared ones first, then the lowest
  * now:    this semester's subjects in the same domain

How much: the daily time grows with the size of the gap (MINUTES), more if a
subject in the domain is uncleared, and never more than a fixed part (CAPS) of
the study time the student told us about. Minutes become a number of problems (UNITS). These
amounts are our own rule of thumb, not a published formula.

How it is spread follows the study methods with the best evidence (Dunlosky et
al., 2013): self-testing on exam questions, spacing (modules come back in later
weeks) and, in week 4, mixing topics (Rohrer et al., 2015, 2020).
"""

import json
import math
from functools import lru_cache
from pathlib import Path

import insights

BANK_FILE = Path(__file__).resolve().parents[1] / "data" / "study_bank.json"
DAYS = 6
WEEKS = 4
MAX_DOMAINS = 2
# Below this average -> minutes a day in that domain.
MINUTES = ((45, 100), (50, 80), (60, 60), (75, 40), (101, 30))
BACKLOG_MINUTES = 20
# Most of the daily study time the first and the second domain may take.
CAPS = (0.4, 0.15)
# What one unit of practice is, and about how long it takes.
UNITS = {"mathematics": ("problem", 12), "programming": ("program", 30)}
DEFAULT_UNIT = ("question", 15)
# Which modules of a past subject come up in each week; every module returns.
REPAIR_MODULES = ((1, 2), (3, 4), (5, 1, 2), (1, 2, 3, 4, 5))
NOW_MODULES = ((1,), (1, 2), (2, 3), (1, 2, 3))
# Share of the week that goes to past subjects.
REPAIR_SHARE = (0.75, 0.6, 0.5, 0.4)


@lru_cache(maxsize=1)
def bank():
    with open(BANK_FILE, encoding="utf-8") as handle:
        return json.load(handle)


def links(code, past=2):
    """Direct links for a subject, the newest exam papers first; empty when none is confirmed."""
    entry = bank()["subjects"].get(code, {})
    found = [{"kind": "past", "label": f"{paper['when']} paper", "url": paper["url"]}
             for paper in entry.get("past", [])[:past]]
    if "model" in entry:
        found.append({"kind": "model", "label": "VTU model paper", "url": entry["model"]})
    if "lab" in entry:
        found.append({"kind": "lab", "label": "Lab programs", "url": entry["lab"]})
    return found


def topics(code, modules):
    """The modules to work on, each with its topic and the page with its notes (None if unknown)."""
    entry = bank()["subjects"].get(code, {})
    names, notes = entry.get("modules") or [None] * 5, entry.get("notes") or [None] * 5
    return [{"module": number, "name": names[number - 1], "notes": notes[number - 1]} for number in modules]


def _not_cleared(mark):
    return mark["result"] == "fail"


def _past_subjects(marks, area):
    """Up to two subjects to repair: uncleared first, then lowest. Each title once."""
    rows = sorted((m for m in marks if area in m["areas"] and m["result"] != "pending" and m["see_max"]),
                  key=lambda m: (not _not_cleared(m), m["total"], m["code"]))
    names, result = set(), []
    for mark in rows:
        if mark["title"] not in names:
            names.add(mark["title"])
            result.append(mark)
    # A strong subject is not repair work just because it is second lowest.
    return [m for i, m in enumerate(result[:2]) if i == 0 or _not_cleared(m) or m["total"] < 60]


def daily_amount(area, average, uncleared, study_hours=None, rank=0):
    """(count, unit, minutes) of practice a day."""
    minutes = next(value for limit, value in MINUTES if average < limit)
    if uncleared:
        minutes += BACKLOG_MINUTES
    if rank:
        minutes /= 2
    if study_hours is not None:
        minutes = min(minutes, study_hours * 60 * CAPS[rank])
    unit, each = UNITS.get(area, DEFAULT_UNIT)
    count = max(1, math.floor(minutes / each + 1e-9))
    return count, unit, count * each


def _weeks(past, now, count):
    total = count * DAYS
    weeks = []
    for index in range(WEEKS):
        repair = total if not now else insights.round0(total * REPAIR_SHARE[index])
        sets = []
        for group, amount, plan, role in ((past, repair, REPAIR_MODULES, "repair"), (now, total - repair, NOW_MODULES, "now")):
            if not group or amount <= 0:
                continue
            first = amount if len(group) == 1 else math.ceil(amount * 0.6)
            for item, size in zip(group, (first, amount - first)):
                if size > 0:
                    sets.append({"code": item["code"], "title": item["title"], "role": role, "count": size,
                                 "topics": topics(item["code"], plan[index])})
        weeks.append({"week": index + 1, "total": total, "mixed": index == WEEKS - 1, "sets": sets})
    return weeks


def domains(marks, forecast, area_rows, live, study_hours=None):
    """Practice for the (at most two) weakest domains that still matter."""
    weak = [row for row in area_rows if row["level"] in ("weak", "watch") and row["area"] in live and row["area"] != "project"]
    weak.sort(key=lambda row: (row["level"] != "weak", row["average"], row["area"]))
    result = []
    for index, row in enumerate(weak[:MAX_DOMAINS]):
        area = row["area"]
        past = _past_subjects(marks, area)
        # The forecast is sorted worst first; electives may not be the student's.
        now = [item for item in forecast if area in item["areas"] and not item["elective"] and item.get("see_max", 1)][:2]
        uncleared = [m for m in marks if area in m["areas"] and _not_cleared(m)]
        count, unit, minutes = daily_amount(area, row["average"], uncleared, study_hours, index)
        result.append({
            "area": area, "label": row["label"], "average": row["average"], "unit": unit, "daily": count, "minutes": minutes,
            "uncleared": len(uncleared),
            "past": [{"code": m["code"], "title": m["title"], "semester": m["semester"], "total": m["total"],
                      "cleared": not _not_cleared(m), "links": links(m["code"])} for m in past],
            "now": [{"code": s["code"], "title": s["title"], "expected": s["expected"], "links": links(s["code"])}
                    for s in now],
            "weeks": _weeks(past, now, count),
        })
    return result
