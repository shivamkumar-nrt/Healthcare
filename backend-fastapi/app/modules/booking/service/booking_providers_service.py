"""Bookable providers. Port of provider-directory.service.ts."""

from fastapi import Request
from app.common.guards.auth import User
from app.core.service_catalogue import plain_number
from app.modules.appointments.entity.appointments_entity import DOCTOR_ROLE_SQL
from app.modules.appointments.service.appointments_doctors_service import bookable_staff
from app.modules.booking.repository import booking_providers_repository as repo

CONDITIONS = {
    "doctor": DOCTOR_ROLE_SQL,
    "therapist": "LOWER(COALESCE(r.name, '')) = 'therapist'",
    "aesthetic-consultant": "LOWER(COALESCE(r.name, '')) LIKE '%aesthetic consultant%'",
}


def _offer(row) -> dict:
    duration = row["duration"] or 0
    amount = float(row["amount"] or 0)
    return {
        "id": str(row["id"]),
        "name": row["name"],
        "durationMinutes": duration * 60 if row["durationUnit"] == "hours" else duration,
        "amount": plain_number(amount) if amount > 0 else 0,
    }


def list_providers(request: Request, user: User, kind: str, branch_id: str | None) -> list[dict]:
    with request.app.state.engine.connect() as conn:
        providers = bookable_staff(conn, user, CONDITIONS[kind], branch_id)
        if not providers:
            return providers
        rows = repo.consultation_types(conn, user.tenant_id, [p["id"] for p in providers])
    return [{**p, "consultationTypes": [_offer(r) for r in rows if str(r["userId"]) == p["id"]]}
            for p in providers]
