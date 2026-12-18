"""Request validation schemas for theatre cases."""

from app.core.dto import Field, integer, number, object_list, one_of, string, uuid_value
from app.core.iso8601 import date_string
from app.modules.ipd_ot.entity import ipd_ot_entity as entity


def _text(key: str, maximum: int, minimum: int = 0, optional: bool = True) -> Field:
    return Field(*string(key, maximum, minimum), optional=optional)


def _choice(key: str, values: tuple) -> Field:
    return Field(*one_of(key, values), optional=True)


def _date(key: str, optional: bool = True) -> Field:
    return Field(*date_string(key), optional=optional)


def _number(key: str, low, high) -> Field:
    return Field(*number(key, low, high), optional=key == "gstPercent")


def _list(key: str, maximum: int, items: dict) -> Field:
    return Field(*object_list(key, maximum), optional=True, items=items)


TEAM = {"role": Field(*one_of("role", entity.ROLES)), "userId": Field(*uuid_value("userId"))}
SCHEDULE_FIELDS = {
    "roomId": Field(*uuid_value("roomId")),
    "procedureName": _text("procedureName", 255, 3, optional=False),
    "priority": _choice("priority", entity.PRIORITIES),
    "scheduledStart": _date("scheduledStart", optional=False),
    "scheduledEnd": _date("scheduledEnd", optional=False),
    "anaesthesiaType": _choice("anaesthesiaType", entity.ANAESTHESIA),
    "notes": _text("notes", 2000),
    "team": _list("team", 12, TEAM),
}
UPDATE_FIELDS = {
    **SCHEDULE_FIELDS,
    "roomId": Field(*uuid_value("roomId"), optional=True),
    "procedureName": _text("procedureName", 255, 3),
    "scheduledStart": _date("scheduledStart"),
    "scheduledEnd": _date("scheduledEnd"),
}
CANCEL = {"reason": _text("reason", 300, 3, optional=False)}
CHECKLIST = {"items": Field((lambda v: isinstance(v, dict), "items must be an object"))}
ANAESTHESIA = {
    "anaesthesiaType": _choice("anaesthesiaType", entity.ANAESTHESIA),
    "asaGrade": Field(*integer("asaGrade", 1, 6), optional=True),
    "agents": _text("agents", 1000),
    "startedAt": _date("startedAt"),
    "endedAt": _date("endedAt"),
    "airwayNotes": _text("airwayNotes", 1000),
    "complications": _text("complications", 1000),
}
IMPLANT = {"name": _text("name", 200, 1, optional=False),
           "serialNumber": _text("serialNumber", 100)}
INTRA_OP = {
    "swabCountCorrect": Field((lambda v: isinstance(v, bool),
                               "swabCountCorrect must be a boolean value"), optional=True),
    "instrumentCountCorrect": Field((lambda v: isinstance(v, bool),
                                     "instrumentCountCorrect must be a boolean value"),
                                    optional=True),
    "countDiscrepancyNote": _text("countDiscrepancyNote", 500),
    "procedurePerformed": _text("procedurePerformed", 1000),
    "findings": _text("findings", 3000),
    "specimens": _text("specimens", 1000),
    "bloodLossMl": Field(*integer("bloodLossMl", 0, 20000), optional=True),
    "implants": _list("implants", 30, IMPLANT),
    "complications": _text("complications", 1000),
}
CHARGE = {
    "description": _text("description", 200, 3, optional=False),
    "qty": _number("qty", 1, 100),
    "rate": _number("rate", 0, 10000000),
    "gstPercent": _number("gstPercent", 0, 100),
}
COMPLETE = {"postOpInstructions": _text("postOpInstructions", 3000),
            "charges": _list("charges", 10, CHARGE)}
