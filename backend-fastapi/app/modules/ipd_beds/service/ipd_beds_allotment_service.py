"""Ports of ipd-bed-allotment.ts, ipd-bed-charges.ts and loadActiveIsolation."""

from datetime import UTC, date, datetime
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from sqlalchemy.engine import Connection

from app.common.filters.errors import bad_request, not_found
from app.core.iso_dates import parse
from app.modules.ipd_beds.repository import ipd_beds_repository as repository
from app.modules.ipd_beds.entity.ipd_beds_entity import FUTURE as _FUTURE
from app.modules.ipd_beds.entity.ipd_beds_entity import LIVE_LOCATION, LOCATION_COLUMNS  # noqa: F401  (re-exported)
from app.modules.ipd_beds.repository.ipd_beds_repository import insert, update
from app.modules.ipd_beds.service.ipd_beds_common_service import conflict, naive_utc, now as now_utc, plain_number


def location(row: dict) -> dict:
    return {**row, "roomName": row["roomName"] or "", "roomType": row["roomType"] or "",
            "ratePerDay": plain_number(row["ratePerDay"]) if row["wardId"] else 0}


def load_bed_locations(conn: Connection, tenant_id: str, bed_ids: list) -> dict:
    """bedId -> location, deleted beds included."""
    ids = list({str(i) for i in bed_ids})
    if not ids:
        return {}
    return {r["bedId"]: location(r) for r in repository.bed_locations(conn, tenant_id, ids)}


def lock_bed(conn: Connection, tenant_id: str, bed_id, branch_id=None) -> dict | None:
    return repository.lock_bed(conn, tenant_id, bed_id, branch_id)


def assert_bed_free_for(bed: dict, patient_id: str) -> None:
    if not bed["isActive"]:
        raise conflict("Bed is inactive")
    status = bed["status"]
    if status == "Vacant" or (status == "Reserved" and bed["reservedForPatientId"] == patient_id):
        return
    raise conflict({
        "Reserved": "Bed is reserved for someone else",
        "Occupied": "Bed is already occupied",
        "Under Cleaning": "Bed is awaiting housekeeping",
        "Out of Service": "Bed is out of service",
    }.get(status, "Bed is not available"))


def lock_bed_for_allotment(conn: Connection, tenant_id: str, branch_id: str, bed_id: str,
                           patient_id: str) -> tuple[dict, dict]:
    bed = lock_bed(conn, tenant_id, bed_id, branch_id)
    if not bed:
        raise not_found("Bed not found")
    assert_bed_free_for(bed, patient_id)
    found = load_bed_locations(conn, tenant_id, [bed["id"]]).get(bed["id"])
    if not found or not found["wardId"]:
        raise bad_request(
            "This bed's room is in no ward, so it can't take an admission. "
            "Put the room in a ward in Hospital Infrastructure first.")
    return bed, found


def occupy_bed(conn: Connection, *, tenant_id: str, branch_id: str, admission_id: str, bed: dict,
               location: dict, reason: str, at: datetime, user_id: str, notes=None) -> None:
    insert(conn, "ipd_bed_stays", {
        "tenantId": tenant_id, "branchId": branch_id, "admissionId": admission_id,
        "bedId": bed["id"], "wardId": location["wardId"], "wardName": location["wardName"],
        "ratePerDay": location["ratePerDay"], "startReason": reason, "allocatedAt": at,
        "allocatedByUserId": user_id, "notes": notes,
    })
    update(conn, "hospital_beds", bed, {
        "status": "Occupied", "currentAdmissionId": admission_id, "reservedForPatientId": None,
        "reservedByUserId": None, "statusNote": None, "statusChangedAt": now_utc(),
    })


def vacate_bed(conn: Connection, *, tenant_id: str, admission_id: str, bed: dict | None,
               reason: str, at: datetime, user_id: str) -> None:
    stay = repository.open_stay(conn, tenant_id, admission_id)
    if stay:
        update(conn, "ipd_bed_stays", stay,
                      {"releasedAt": at, "releaseReason": reason, "releasedByUserId": user_id})
    # Only release the bed if it is still ours; never clear someone else's.
    if bed and bed["currentAdmissionId"] == admission_id:
        update(conn, "hospital_beds", bed, {
            "status": "Under Cleaning", "currentAdmissionId": None, "statusNote": None,
            "statusChangedAt": now_utc()})


def load_stays(conn: Connection, tenant_id: str, admission_ids: list) -> list[dict]:
    if not admission_ids:
        return []
    return repository.stays_of(conn, tenant_id, [str(i) for i in admission_ids])


def resolve_movement_time(value: str | None, not_before: datetime, label: str) -> datetime:
    """A user-entered time as UTC wall-clock (naive)."""
    now = now_utc()
    at = now
    if value:
        found = parse(value)
        if found is None:
            raise bad_request(f"{label} is not a valid date")
        at = naive_utc(found)
    if at > now + _FUTURE:
        raise bad_request(f"{label} cannot be in the future")
    if at < not_before:
        raise bad_request(f"{label} cannot be before the patient moved onto the current bed")
    return at


def _clinic_day(instant: datetime, zone) -> int:
    """`instant` is UTC wall-clock."""
    day: date = instant.replace(tzinfo=UTC).astimezone(zone).date()
    return day.toordinal()


def compute_bed_charges(stays: list[tuple], time_zone: str | None, now: datetime | None = None):
    """`stays` are (allocatedAt, releasedAt, ratePerDay). Returns ([(days, amount)], days, amount)."""
    try:
        zone = ZoneInfo((time_zone or "").strip() or "Asia/Kolkata")
    except (ZoneInfoNotFoundError, ValueError):
        zone = ZoneInfo("Asia/Kolkata")
    now = now or now_utc()
    order = sorted(range(len(stays)), key=lambda i: stays[i][0])
    charges = [(0, 0)] * len(stays)
    for position, index in enumerate(order):
        start, released, rate = stays[index]
        first = _clinic_day(start, zone)
        if position + 1 < len(order):
            days = _clinic_day(stays[order[position + 1]][0], zone) - first
        else:
            days = _clinic_day(released or now, zone) - first + 1
        days = max(0, days)
        charges[index] = (days, _money(days * float(rate)))
    return charges, sum(c[0] for c in charges), _money(sum(c[1] for c in charges))


def _money(value: float):
    return plain_number(int(value * 100 + 0.5) / 100)


def load_active_isolation(conn: Connection, tenant_id: str, admission_ids: list) -> dict:
    ids = list({str(i) for i in admission_ids})
    found: dict = {}
    if not ids:
        return found
    for row in repository.isolation_rows(conn, tenant_id, ids):
        found.setdefault(row["admissionId"], []).append(row["precaution"])
    return found
