"""The pre-booking snapshot. Port of patient-booking-snapshot.service.ts."""

import math
from datetime import UTC, date, datetime, time

from fastapi import Request

from app.common.guards.auth import User
from app.common.filters.errors import not_found
from app.common.interceptors.response import iso_utc
from app.core.service_catalogue import plain_number
from app.modules.booking.repository import booking_packages_repository as repo
from app.modules.booking.service.booking_packages_service import summaries, today_iso


def _age(born: date | None) -> int | None:
    if not born:
        return None
    now = date.today()
    age = now.year - born.year - ((now.month, now.day) < (born.month, born.day))
    return age if age >= 0 else None


def _raw_date(value: date | None) -> str | None:
    """NestJS reads this aggregate raw: the driver makes a Date at the server's local midnight."""
    return iso_utc(datetime.combine(value, time()).astimezone(UTC)) if value else None


def get_snapshot(request: Request, user: User, patient_id: str) -> dict:
    scope = {"tenant": user.tenant_id, "patient": patient_id}
    today = today_iso()
    with request.app.state.engine.connect() as conn:
        patient = repo.snapshot_patient(conn, scope)
        if not patient:
            raise not_found("Patient not found")
        last = repo.snapshot_last_visit(conn, scope)
        upcoming = repo.snapshot_upcoming(conn, scope | {"today": today})
        outstanding = repo.snapshot_outstanding(conn, scope)
        advised = repo.snapshot_advised(conn, scope)["value"]
        packages = summaries(conn, user.tenant_id, patient_id, today)
        _balances(conn, user.tenant_id, packages)

    doctor = " ".join(filter(None, ((last["firstName"] or "").strip(),
                                    (last["lastName"] or "").strip()))) if last else ""
    active = [p for p in packages if p["status"] != "expired"]
    visit = (last["appointmentDate"] if last else None) or patient["lastVisit"]
    return {
        "patient": {
            "id": str(patient["id"]),
            "fullName": patient["fullName"],
            "patientNumber": patient["patientNumber"],
            "gender": patient["gender"],
            "age": _age(patient["dateOfBirth"]),
            "phone": patient["phone"],
        },
        "lastVisit": str(visit) if visit else None,
        "lastDoctorSeen": doctor or patient["primaryDoctor"],
        "lastProcedure": None,
        "upcomingAppointments": upcoming["total"],
        "outstandingBalance": plain_number(float(outstanding["total"])),
        "advisedFollowUp": _raw_date(advised),
        "packageTrackingAvailable": True,
        "activePackages": active,
        "expiredPackages": [p for p in packages if p["status"] == "expired"],
        "pendingSittings": sum(p["sittingsRemaining"] for p in active),
    }


def _balances(conn, tenant_id: str, packages: list[dict]) -> None:
    """What is still owed on the bill each package was sold on."""
    if not packages:
        return
    rows = repo.package_balances(conn, tenant_id, [p["id"] for p in packages])
    for package in packages:
        invoice = next((r for r in rows if str(r["patientPackageId"]) == package["id"]), None)
        if not invoice or invoice["status"] == "cancelled":
            continue
        due = float(invoice["amountDue"] or 0)
        if due > 0:
            package["balanceDue"] = plain_number(math.floor(due * 100 + 0.5) / 100)
            package["balanceInvoiceNumber"] = invoice["invoiceNumber"]
