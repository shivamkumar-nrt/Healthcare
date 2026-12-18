"""The patient's clinics' doctors and the clinics open for booking."""

import re
from datetime import UTC, datetime, timedelta

from sqlalchemy.engine import Connection

from app.modules.patient_portal_browse.repository import patient_portal_browse_repository as repo
from app.modules.patient_portal_public.service.patient_portal_public_browse_service import number
from app.modules.patient_portal_public.service.patient_portal_public_service import initials


def clinic_doctors(conn: Connection, tenant_ids: list[str]) -> list[dict]:
    """Doctors of the clinics the patient is registered with, and of no others."""
    if not tenant_ids:
        return []
    rows, online = repo.clinic_doctor_rows(conn, tenant_ids)
    tomorrow = (datetime.now(UTC) + timedelta(days=1)).date().isoformat()
    result = []
    for row in rows:
        name = " ".join(filter(None, (row["firstName"], row["lastName"]))).strip() or row["email"]
        years = re.match(r"\s*([+-]?[0-9]+)", "0" if row["experience"] is None
                         else row["experience"])
        result.append({
            "id": row["id"], "name": name, "avatar": initials(name),
            "department": (row["specialization"] or row["department"] or row["role"]
                           or "General Medicine"),
            "clinicId": row["tenant"], "fee": number(row["consultationFee"]),
            "experience": int(years[1]) if years else 0, "nextAvailable": tomorrow,
            "rating": 4.8,
            "languages": [row["language"]] if row["language"] else ["English"],
            "videoConsult": row["id"] in online,
        })
    return result


def booking_tenants(conn: Connection) -> list[dict]:
    """Every active clinic with a doctor who has an active sitting: any patient may book one."""
    rows = repo.bookable_tenants(conn)
    return [dict(row) for row in rows]
