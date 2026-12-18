"""Stored consultation gradings. Port of diagnosis-grading.service.ts."""

from sqlalchemy.engine import Connection, Engine

from app.common.guards.auth import User
from app.common.filters.errors import not_found
from app.modules.diagnosis_grading.repository import diagnosis_grading_repository as repo
from app.modules.diagnosis_grading.service import diagnosis_grading_report_service as report
from app.modules.diagnosis_grading.entity.diagnosis_grading_entity import (
    INVOLVEMENT_BANDS, KINDS, LESION_BANDS, SCALE_MAX, TEMPLATES)


def template(category: str) -> dict:
    """An unknown category has nothing to grade; that is not an error."""
    found = TEMPLATES.get(category)
    fields = [{"kind": kind, "field": name, "max": SCALE_MAX[kind]}
              for kind in KINDS for name in found[kind]] if found else []
    return {"category": category, "fields": fields,
            "lesionBands": list(LESION_BANDS),
            "involvementBands": list(INVOLVEMENT_BANDS)}


def categories() -> list:
    return sorted(TEMPLATES)


def _appointment(conn: Connection, tenant_id: str, appointment_id: str):
    row = repo.find_appointment(conn, tenant_id, appointment_id)
    if not row:
        raise not_found("Appointment not found")
    return row


def _response(row) -> dict:
    return {**row, "id": str(row["id"]), "assessedAt": row["assessedAt"].isoformat()}


def list_for_appointment(engine: Engine, user: User, appointment_id: str) -> list:
    with engine.connect() as conn:
        _appointment(conn, user.tenant_id, appointment_id)
        rows = repo.find_for_appointment(conn, user.tenant_id, appointment_id)
    return [_response(row) for row in rows]


def _whole(score: dict) -> dict:
    return {**score, "value": int(score["value"])}


def save(engine: Engine, user: User, appointment_id: str, entries: list) -> dict:
    """Replaces the consultation's gradings, so a removed diagnosis stops adding to
    the examination note."""
    tenant_id = user.tenant_id
    gradings, note = [], []
    with engine.begin() as conn:
        appointment = _appointment(conn, tenant_id, appointment_id)
        repo.delete_for_appointment(conn, tenant_id, appointment_id)
        for entry in entries:
            severe, category = entry.get("severeByDefinition"), entry.get("category")
            found = repo.find_catalogued(conn, tenant_id, entry["diagnosisDescription"],
                                         entry.get("diagnosisCode")) \
                if severe is None or category is None else None
            if severe is None:
                severe = bool(found and found["severeByDefinition"])
            if category is None:
                category = found["category"] if found else None
            scores = [_whole(score) for score in entry["scores"]]
            description = entry["diagnosisDescription"]
            generated = report.sentence(description, severe, scores)
            grading_id = repo.insert(conn, {
                "tenant": tenant_id, "appointment": appointment_id,
                "patient": str(appointment["patientId"]), "description": description,
                "code": entry.get("diagnosisCode"), "category": category,
                "scores": scores, "generated": generated, "severe": severe,
                "assessed": appointment["appointmentDate"]})
            gradings.append(_response({
                "id": grading_id, "diagnosisDescription": description,
                "diagnosisCode": entry.get("diagnosisCode"), "category": category,
                "scores": scores, "generatedText": generated, "severeByDefinition": severe,
                "assessedAt": appointment["appointmentDate"]}))
            note.append(generated)
    return {"gradings": gradings, "examinationNote": " ".join(s for s in note if s)}
