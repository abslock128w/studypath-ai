"""The student's personal plan: reads their record, asks the model, builds the steps.

The rules live in src/student_plan.py. This module only fetches what they need:
marks, forecast, journeys, open assignments and the student's own check-in.
"""

import logging
from datetime import date

from sqlalchemy import select

import database
import insights
import student_plan
from backend import classrooms, journeys
from backend.catalogue import pass_rule
from backend.validation import CHECKIN_FIELDS

logger = logging.getLogger(__name__)
T = database


def read_checkin(connection, student):
    row = connection.execute(
        select(T.student_checkins).where(T.student_checkins.c.student_id == student["id"])
    ).mappings().first()
    return {field: row[field] for field in CHECKIN_FIELDS} if row else None


def save_checkin(connection, student, values):
    values = {**values, "updated_at": database.utcnow()}
    statement = database.upsert(connection, T.student_checkins).values(student_id=student["id"], **values)
    connection.execute(statement.on_conflict_do_update(index_elements=["student_id"], set_=values))


def collect(connection, student, classroom):
    """Everything the plan is based on, read in one go."""
    index = classrooms.subject_index(connection, classroom)
    marks = classrooms.marks_by_student(connection, [student["id"]], index, classroom["scheme"])[student["id"]]
    areas = insights.areas(marks)
    internals = classrooms.internals_by_student(connection, [student["id"]])[student["id"]]
    forecast = insights.forecast(marks, classrooms.current_subjects(index, classroom), areas, internals)
    assignments = [
        {"title": item["title"], "done": item["done"],
         "due_date": date.fromisoformat(item["due_date"]) if item["due_date"] else None}
        for item in journeys.student_assignments(connection, student, classroom)
    ]
    return {
        "marks": marks,
        "areas": areas,
        "forecast": [{**item, "see_max": index[item["code"]]["see_max"]} for item in forecast],
        "journeys": journeys.student_journeys(connection, student),
        "assignments": assignments,
        "rule": pass_rule(classroom["scheme"]),
        "semester": classroom["semester"],
        "scheme": str(classroom["scheme"]),
        "checkin": read_checkin(connection, student),
    }


def _prediction(record, service):
    """The model's answer for this student, or None (no check-in, no marks, no model)."""
    if not record["checkin"] or not record["marks"] or not service.loaded:
        return None
    inputs = student_plan.model_inputs(record["marks"], record["areas"], record["checkin"])
    try:
        result = service.predict_students([inputs], reasons="model")[0]
    except Exception:
        # The plan does not depend on the model: show it without the prediction.
        logger.exception("The prediction for a student's plan failed")
        return None
    return {
        "band": result["prediction"],
        "confidence": result["confidence"],
        "reasons": [{key: item[key] for key in ("feature", "label", "reason", "impact")} for item in result["reasons"]],
        "inputs": inputs,
    }


def answer(record, service):
    prediction = _prediction(record, service)
    steps = student_plan.build(
        record["marks"], record["forecast"], record["areas"], record["journeys"], record["assignments"],
        record["rule"], date.today(), record["checkin"], prediction["reasons"] if prediction else None,
        record["semester"],
    )
    average = insights.mean(mark["total"] for mark in record["marks"])
    return {
        "scheme": record["scheme"],
        "steps": steps,
        "backlogs": student_plan.backlogs(record["marks"], record["rule"], record["semester"]),
        "practice": student_plan.practice_sets(record["marks"], record["forecast"], record["areas"], record["checkin"]),
        "history": [{key: mark[key] for key in ("code", "title", "semester", "total", "result", "areas")} for mark in record["marks"]],
        "domains": [{key: row[key] for key in ("area", "label", "average", "level")} for row in record["areas"] if row["area"] != "project"],
        "semesters": [{"semester": item["semester"], "average": item["average"]}
                      for item in insights.semesters(record["marks"])],
        "average": None if average is None else insights.round1(average),
        "subjects": len(record["marks"]),
        "checkin": record["checkin"],
        "prediction": prediction,
    }
