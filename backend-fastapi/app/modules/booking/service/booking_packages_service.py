"""Patient packages. Port of patient-packages.service.ts and patient-package.util.ts."""

import re
from datetime import UTC, date, datetime, timedelta

from fastapi import Request
from sqlalchemy.engine import Connection

from app.common.guards.auth import User
from app.common.filters.errors import bad_request, not_found
from app.modules.booking.repository import booking_packages_repository as repo
from app.modules.booking.entity.booking_entity import DEFAULT_VALIDITY_DAYS
from app.modules.booking.service.booking_notices_service import notice_amount, notice_date, notify_clinician


def today_iso() -> str:
    return datetime.now(UTC).date().isoformat()


def _add_days(value: str, days: int) -> str:
    """Anything but a plain date fails here, as `new Date(...)` does in NestJS (a 500)."""
    if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", value):
        raise ValueError("not a calendar date")
    return (date.fromisoformat(value) + timedelta(days=days)).isoformat()


def _next_eligible(last: str | None, gap: int) -> str | None:
    return _add_days(last, max(gap, 0)) if last else None


def _status(purchased: int, completed: int, expiry: str, today: str) -> str:
    if expiry < today:
        return "expired"
    return "completed" if purchased - completed <= 0 else "active"


def _record(row) -> dict:
    """A row with ids and dates as the strings the entity holds."""
    return {
        key: str(value) if value is not None and (key == "id" or key.endswith(("Id", "Date")))
        else value
        for key, value in row.items()
    }


def summary(pkg: dict, today: str, coverage: dict | None = None) -> dict:
    coverage = coverage or {}
    lines = []
    for line in coverage.get("procedures") or []:
        if line and line.get("procedureId"):
            count = line.get("count")
            lines.append({k: line[k] for k in ("procedureId", "procedureName") if k in line}
                         | {"count": 1 if count is None else count})
    return {
        "id": pkg["id"],
        "procedurePackageId": pkg["packageId"] or coverage.get("procedurePackageId"),
        "packageName": pkg["packageName"],
        "status": _status(pkg["sittingsPurchased"], pkg["sittingsCompleted"],
                          pkg["expiryDate"], today),
        "sittingsPurchased": pkg["sittingsPurchased"],
        "sittingsCompleted": pkg["sittingsCompleted"],
        "sittingsRemaining": max(pkg["sittingsPurchased"] - pkg["sittingsCompleted"], 0),
        "lastSittingDate": pkg["lastSittingDate"],
        "gapDays": pkg["gapDays"],
        "nextEligibleDate": _next_eligible(pkg["lastSittingDate"], pkg["gapDays"]),
        "expiryDate": pkg["expiryDate"],
        "assignedDoctorName": pkg["assignedDoctorName"],
        "procedures": lines,
        "balanceDue": 0,
        "balanceInvoiceNumber": None,
    }


def assert_patient(conn: Connection, tenant_id: str, patient_id: str) -> None:
    if not repo.patient_linked(conn, tenant_id, patient_id):
        raise not_found("Patient not found")


def _coverage(conn: Connection, tenant_id: str, packages: list[dict]) -> dict:
    """What each purchase covers: a template's procedures, or a billed plan's lines."""
    coverage = {}
    ids = [p["packageId"] for p in packages if p["packageId"]]
    if ids:
        templates = {
            str(row["id"]): {"procedures": row["procedures"]}
            for row in repo.package_templates(conn, tenant_id, ids)
        }
        coverage = {p["id"]: templates[p["packageId"]]
                    for p in packages if p["packageId"] in templates}
    from_plans = [p["id"] for p in packages if not p["packageId"]]
    if from_plans:
        plans = repo.advised_plans(conn, tenant_id, from_plans)
        for plan in plans:
            coverage[str(plan["patientPackageId"])] = {
                "procedures": [
                    {"procedureId": item["procedureId"], "count": item.get("sessions")}
                    | ({"procedureName": item["name"]} if "name" in item else {})
                    for item in plan["items"] or [] if item.get("procedureId")
                ],
                "procedurePackageId": (plan["packagePricing"] or {}).get("packageId"),
            }
    return coverage


def summaries(conn: Connection, tenant_id: str, patient_id: str, today: str) -> list[dict]:
    packages = [
        _record(row) for row in repo.patient_packages(conn, tenant_id, patient_id)
    ]
    coverage = _coverage(conn, tenant_id, packages)
    return [summary(p, today, coverage.get(p["id"])) for p in packages]


def list_for_patient(request: Request, user: User, patient_id: str) -> list[dict]:
    with request.app.state.engine.connect() as conn:
        assert_patient(conn, user.tenant_id, patient_id)
        return summaries(conn, user.tenant_id, patient_id, today_iso())


def _notify(request: Request, user: User, pkg: dict, title: str, message, entity_type: str):
    """`message` builds the text from the patient's name."""
    if not pkg["assignedDoctorId"]:
        return
    engine = request.app.state.engine
    with engine.connect() as conn:
        name = repo.patient_name(conn, pkg["tenantId"], pkg["patientId"])
    notify_clinician(
        engine, tenant_id=pkg["tenantId"], clinician_id=pkg["assignedDoctorId"],
        actor_id=user.id, title=title, message=message((name or "").strip() or "a patient"),
        entity_type=entity_type, entity_id=pkg["id"], patient_id=pkg["patientId"],
    )


def create_package(request: Request, user: User, patient_id: str, dto: dict) -> dict:
    with request.app.state.engine.begin() as conn:
        assert_patient(conn, user.tenant_id, patient_id)
        purchase = today_iso() if dto.get("purchaseDate") is None else dto["purchaseDate"]
        validity = dto.get("validityDays")
        validity = DEFAULT_VALIDITY_DAYS if validity is None else int(validity)
        expiry = _add_days(purchase, max(validity, 0))
        purchased = int(dto["sittingsPurchased"])
        values = {
            "tenant": user.tenant_id,
            "patient": patient_id,
            **{k: dto.get(k) for k in ("packageId", "packageName", "packageCode", "departmentId",
                                       "assignedDoctorId", "assignedDoctorName", "notes")},
            "purchased": purchased,
            "gap": int(dto.get("gapDays") or 0),
            "purchase": purchase,
            "expiry": expiry,
            "price": str(int(dto.get("price") or 0)),
            "status": _status(purchased, 0, expiry, today_iso()),
        }
        row = repo.insert_package(conn, values)
    pkg = _record(row)
    _notify(
        request, user, pkg, "Package assigned to you",
        lambda name: f"{pkg['packageName']} ({purchased} sittings,"
                     f" {notice_amount(pkg['price'])}) was sold to {name} on"
                     f" {notice_date(purchase)}, valid till {notice_date(expiry)}.",
        "patient_package",
    )
    return summary(pkg, today_iso())


def book_sitting(request: Request, user: User, patient_id: str, package_id: str,
                 dto: dict) -> dict:
    with request.app.state.engine.begin() as conn:
        assert_patient(conn, user.tenant_id, patient_id)
        row = repo.find_package(conn, user.tenant_id, patient_id, package_id)
        if not row:
            raise not_found("Patient package not found")
        pkg = _record(row)
        today = today_iso()
        sitting = today if dto.get("scheduledDate") is None else dto["scheduledDate"]
        if pkg["expiryDate"] < today:
            raise bad_request("Package has expired — revalidation is required before booking"
                              " a sitting.")
        if pkg["sittingsPurchased"] - pkg["sittingsCompleted"] <= 0:
            raise bad_request("No sittings remaining in this package.")
        eligible = _next_eligible(pkg["lastSittingDate"], pkg["gapDays"])
        if eligible and sitting < eligible and not dto.get("gapOverride"):
            raise bad_request(f"This package's next sitting is eligible from {eligible}."
                              " Enable the gap override to book earlier.")
        pkg["sittingsCompleted"] += 1
        pkg["lastSittingDate"] = sitting
        repo.record_sitting(
            conn, user.tenant_id, package_id, pkg["sittingsCompleted"], sitting,
            _status(pkg["sittingsPurchased"], pkg["sittingsCompleted"], pkg["expiryDate"], today))
    _notify(
        request, user, pkg, "Package sitting booked for you",
        lambda name: f"Sitting {pkg['sittingsCompleted']} of {pkg['sittingsPurchased']} of"
                     f" {pkg['packageName']} for {name} on {notice_date(sitting)}.",
        "patient_package_sitting",
    )
    return summary(pkg, today_iso())
