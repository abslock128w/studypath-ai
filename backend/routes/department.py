"""The HOD's API (/api/department/...), for admin accounts only.

check_access runs for the whole blueprint: a login, then the admin role, then
CSRF on unsafe methods, so a new route here cannot forget any of them.
"""

import secrets

from flask import Blueprint, current_app, jsonify
from sqlalchemy.exc import IntegrityError

import database
from backend import access, auth
from backend import classrooms as service
from backend import department
from backend.errors import ApiError
from backend.extensions import db
from backend.routes.common import catalogue, read_limit, write_limit
from backend.security import require_csrf
from backend.validation import Form, read_json_object

bp = Blueprint("department", __name__)


@bp.before_request
def check_access():
    access.require_admin()
    require_csrf()
    catalogue().ensure_synced(db())


def _staff_out(connection, user_id):
    return next(person for person in department.staff_list(connection) if person["id"] == user_id)


@bp.get("/api/department")
@read_limit
def overview():
    with database.read(db()) as connection:
        return jsonify(department.overview(connection))


@bp.get("/api/department/classrooms/<int:classroom_id>")
@read_limit
def classroom(classroom_id):
    """One class and its students, to read. The join code stays with the class teacher."""
    user = access.require_admin()
    with database.read(db()) as connection:
        room = department.classroom_row(connection, classroom_id)
        return jsonify({
            "classroom": {**service.classroom_out(connection, room, None), "class_teacher_id": room["class_teacher_id"]},
            "students": service.roster(connection, room, user, "class_teacher"),
            "outlook": service.classroom_outlook(connection, room, user, "class_teacher"),
        })


@bp.patch("/api/department/classrooms/<int:classroom_id>")
@write_limit
def change_class_teacher(classroom_id):
    form = Form(read_json_object())
    teacher_id = form.identifier("class_teacher_id", required=True)
    form.check()
    with database.write(db()) as connection:
        room = department.classroom_row(connection, classroom_id)
        department.set_class_teacher(connection, room, teacher_id)
        room = department.classroom_row(connection, classroom_id)
        return jsonify({"classroom": {**service.classroom_out(connection, room, None),
                                      "class_teacher_id": room["class_teacher_id"]}})


@bp.get("/api/department/staff")
@read_limit
def staff():
    with database.read(db()) as connection:
        return jsonify({"staff": department.staff_list(connection)})


@bp.post("/api/department/staff")
@write_limit
def add_staff():
    """Create a teacher or mentor with a one-time password, shown in this answer only.

    A mentor can be put straight into a class with classroom_id; the class
    teacher then gives them students.
    """
    form = Form(read_json_object())
    username = form.text("username", auth.USERNAME_MAX_LENGTH, required=True)
    name = form.text("name", auth.DISPLAY_NAME_MAX_LENGTH, required=True)
    role = form.choice("role", department.MANAGED_ROLES, default="teacher")
    classroom_id = form.identifier("classroom_id")
    if username:
        try:
            username = auth.validate_staff_username(username)
        except ValueError as error:
            form.error("username", str(error))
    form.check()
    password = secrets.token_urlsafe(12)
    password_hash = auth.hash_password(password)  # slow, so before the transaction
    try:
        with database.write(db()) as connection:
            room = department.classroom_row(connection, classroom_id) if classroom_id and role == "mentor" else None
            user_id = database.insert_user(connection, username, password_hash, role, name)
            if room:
                department.make_mentor(connection, room, user_id)
            person = _staff_out(connection, user_id)
    except IntegrityError:
        raise ApiError(409, "username_exists", "That username is taken.",
                       fields={"username": "That username is taken. Choose another."}) from None
    return jsonify({"person": person, "temporary_password": password}), 201


@bp.post("/api/department/staff/<int:user_id>/reset-password")
@write_limit
def reset_password(user_id):
    """A new one-time password: signs the person out everywhere and lifts any lockout."""
    with database.read(db()) as connection:
        person = department.staff_member(connection, user_id)
    password = secrets.token_urlsafe(12)
    database.update_password(db(), person["id"], auth.hash_password(password))
    database.clear_login_throttle(db(), auth.username_key(person["username"], current_app.config["SECRET_KEY"]))
    return jsonify({"username": person["username"], "name": service.display_name(person),
                    "temporary_password": password})


@bp.delete("/api/department/staff/<int:user_id>")
@write_limit
def remove_staff(user_id):
    with database.write(db()) as connection:
        department.remove_staff(connection, department.staff_member(connection, user_id))
    return jsonify({"ok": True})
