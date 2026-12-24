"""The head of department's view: every class in one picture, and the staff accounts.

Functions take an open connection and an already-checked admin (backend/access.py
require_admin). The HOD reads every class but changes no marks, journeys or
students: the only writes here are staff accounts and who teaches a class.
"""

from sqlalchemy import func, select

import database
import insights
from backend import auth
from backend import classrooms as service
from backend.errors import ApiError

T = database

# The accounts the HOD manages. Admin accounts are made with manage.py only, so a
# borrowed HOD session cannot create a second, lasting way in.
MANAGED_ROLES = ("teacher", "mentor")


# --------------------------------------------------------------------------
# The department in numbers
# --------------------------------------------------------------------------

def _share(values):
    """The mean of the values rounded to one decimal, or None without values."""
    values = list(values)
    return insights.round1(insights.mean(values)) if values else None


def _weak_areas(counts):
    return [
        {"area": area, "label": insights.area_label(area), "students": count}
        for area, count in sorted(counts.items(), key=lambda item: (-item[1], item[0]))
    ]


def _count_areas(points):
    counts = {}
    for point in points:
        for area in point["weak_areas"]:
            counts[area] = counts.get(area, 0) + 1
    return counts


def _numbers(points):
    """The totals of a group of students, by the same rules as the class pages."""
    marked = [point for point in points if point["average"] is not None]
    risk = {"high": 0, "medium": 0, "low": 0}
    for point in marked:
        risk[point["risk"]] += 1
    return {
        "students": len(points),
        "joined": sum(1 for point in points if point["joined"]),
        "with_marks": len(marked),
        "average": _share(point["average"] for point in marked),
        "risk": risk,
        "no_backlogs": sum(1 for point in marked if not point["backlogs"]),
        "backlogs": sum(point["backlogs"] for point in marked),
        "steps_done": sum(point["steps_done"] for point in points),
        "steps_total": sum(point["steps_total"] for point in points),
        "weak_areas": _weak_areas(_count_areas(marked)),
    }


def overview(connection):
    """Everything the HOD's page shows, in one answer."""
    rooms = [dict(row) for row in connection.execute(
        select(T.classrooms).order_by(T.classrooms.c.semester, T.classrooms.c.name, T.classrooms.c.id)).mappings()]
    teachers = service._user_names(connection, [room["class_teacher_id"] for room in rooms])
    mentor_counts = dict(connection.execute(
        select(T.classroom_mentors.c.classroom_id, func.count()).group_by(T.classroom_mentors.c.classroom_id)
    ).all())
    by_room = {}
    for row in connection.execute(select(T.students).order_by(T.students.c.usn)).mappings():
        by_room.setdefault(row["classroom_id"], []).append(dict(row))

    everyone, classes, by_semester, catalogues = [], [], {}, {}
    for room in rooms:
        rows = by_room.get(room["id"], [])
        ids = [row["id"] for row in rows]
        key = (room["scheme"], room["branch"])
        if key not in catalogues:
            catalogues[key] = service.subject_index(connection, room)
        marks = service.marks_by_student(connection, ids, catalogues[key], room["scheme"])
        progress = service.journey_progress(connection, ids)
        points = []
        for row in rows:
            summary = insights.summarise(marks[row["id"]])
            points.append({
                "id": row["id"], "usn": row["usn"], "name": row["name"], "class_id": room["id"],
                "joined": row["user_id"] is not None,
                "average": summary["average"], "backlogs": summary["backlogs"], "risk": summary["risk"],
                "weak_areas": summary["weak_areas"],
                "steps_done": progress[row["id"]]["steps_done"], "steps_total": progress[row["id"]]["steps_total"],
            })
            for term in insights.semesters(marks[row["id"]]):
                by_semester.setdefault(term["semester"], []).append(term["average"])
        everyone.extend(points)
        outlook = service.outlook_of(connection, room, rows, catalogues[key], marks)
        classes.append({
            "id": room["id"], "name": room["name"], "branch": room["branch"], "scheme": room["scheme"],
            "semester": room["semester"], "section": room["section"],
            "class_teacher": {"id": room["class_teacher_id"], "name": teachers.get(room["class_teacher_id"])},
            "mentors": int(mentor_counts.get(room["id"], 0)),
            "outlook": [{key: item[key] for key in ("code", "title", "students", "high", "medium", "expected",
                                                    "internal_average")} for item in outlook],
            **_numbers(points),
        })
    roles = dict(connection.execute(select(T.users.c.role, func.count()).group_by(T.users.c.role)).all())
    return {
        "totals": {
            "classes": len(rooms), "teachers": int(roles.get("teacher", 0)), "mentors": int(roles.get("mentor", 0)),
            **_numbers(everyone),
        },
        "semesters": [
            {"semester": semester, "average": _share(values), "students": len(values)}
            for semester, values in sorted(by_semester.items())
        ],
        "classes": classes,
        "students": everyone,
    }


def classroom_row(connection, classroom_id):
    row = connection.execute(select(T.classrooms).where(T.classrooms.c.id == classroom_id)).mappings().first()
    if row is None:
        raise ApiError(404, "not_found", "The requested resource was not found.")
    return dict(row)


def set_class_teacher(connection, classroom, user_id):
    """Hand a class to another teacher. Its students, marks and mentors stay as they are."""
    person = connection.execute(select(T.users.c.role).where(T.users.c.id == user_id)).first()
    if person is None or person[0] not in auth.TEACHER_ROLES:
        raise ApiError(400, "validation_error", "Please correct the highlighted fields.",
                       fields={"class_teacher_id": "Choose a teacher account."})
    connection.execute(
        T.classrooms.update().where(T.classrooms.c.id == classroom["id"]).values(class_teacher_id=user_id))


# --------------------------------------------------------------------------
# Staff accounts
# --------------------------------------------------------------------------

def staff_list(connection):
    """Every teacher and mentor with the classes they run and the students they mentor."""
    owned, mentoring = {}, {}
    for room in connection.execute(
            select(T.classrooms.c.id, T.classrooms.c.name, T.classrooms.c.class_teacher_id)
            .order_by(T.classrooms.c.name)).mappings():
        owned.setdefault(room["class_teacher_id"], []).append({"id": room["id"], "name": room["name"]})
    for row in connection.execute(
            select(T.classroom_mentors.c.user_id, T.classrooms.c.id, T.classrooms.c.name)
            .select_from(T.classroom_mentors.join(
                T.classrooms, T.classrooms.c.id == T.classroom_mentors.c.classroom_id))
            .order_by(T.classrooms.c.name)).mappings():
        mentoring.setdefault(row["user_id"], []).append({"id": row["id"], "name": row["name"]})
    mentees = dict(connection.execute(
        select(T.students.c.mentor_id, func.count())
        .where(T.students.c.mentor_id.isnot(None)).group_by(T.students.c.mentor_id)).all())
    people = connection.execute(
        select(T.users.c.id, T.users.c.username, T.users.c.display_name, T.users.c.role, T.users.c.created_at)
        .where(T.users.c.role.in_(MANAGED_ROLES))).mappings()
    result = [{
        "id": person["id"], "username": person["username"], "name": service.display_name(dict(person)),
        "role": person["role"], "classes": owned.get(person["id"], []), "mentoring": mentoring.get(person["id"], []),
        "mentees": int(mentees.get(person["id"], 0)), "created_at": database.iso_utc(person["created_at"]),
    } for person in people]
    return sorted(result, key=lambda person: (person["role"] != "teacher", person["name"].lower(), person["id"]))


def staff_member(connection, user_id):
    """One managed account. Students, admins and unknown ids all answer 404."""
    person = connection.execute(
        select(T.users.c.id, T.users.c.username, T.users.c.display_name, T.users.c.role)
        .where(T.users.c.id == user_id, T.users.c.role.in_(MANAGED_ROLES))).mappings().first()
    if person is None:
        raise ApiError(404, "not_found", "The requested resource was not found.")
    return dict(person)


def make_mentor(connection, classroom, user_id):
    """Put a new mentor into a class. The class teacher decides who their mentees are."""
    connection.execute(T.classroom_mentors.insert().values(classroom_id=classroom["id"], user_id=user_id))


def remove_staff(connection, person):
    """Delete a teacher or mentor account; what they made stays, without their name on it.

    A class always needs a teacher, so someone who still runs one cannot be
    removed (409 has_classes) until the HOD hands the class over. Every other
    column that points at the account follows the rule in its foreign key.
    """
    owned = connection.execute(
        select(T.classrooms.c.name).where(T.classrooms.c.class_teacher_id == person["id"])
        .order_by(T.classrooms.c.name)).scalars().all()
    if owned:
        raise ApiError(409, "has_classes",
                       f"This teacher still runs {', '.join(owned)}. Give the class to another teacher first.")
    for table in database.metadata.sorted_tables:
        for column in table.columns:
            for key in column.foreign_keys:
                if key.column is not T.users.c.id:
                    continue
                if key.ondelete == "SET NULL":
                    connection.execute(table.update().where(column == person["id"]).values({column.name: None}))
                elif key.ondelete == "CASCADE":
                    connection.execute(table.delete().where(column == person["id"]))
    database.delete_users(connection, [person["id"]])
