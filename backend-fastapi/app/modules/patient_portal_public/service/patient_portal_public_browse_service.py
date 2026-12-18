"""The booking lists, shared by the public and the signed-in routes."""

import math

from sqlalchemy.engine import Connection

from app.common.guards.auth import User
from app.common.filters.errors import bad_request, not_found
from app.modules.appointments.service import appointments_doctors_service as doctors
from app.modules.appointments.service import appointments_slots_service as slots
from app.modules.procedure_catalog.service.procedure_catalog_service import gst
from app.modules.patient_portal_public.repository import patient_portal_public_browse_repository as repo
from app.modules.patient_portal_public.entity.patient_portal_public_entity import NOBODY as _NOBODY
from app.modules.patient_portal_public.entity.patient_portal_public_entity import SLOT_KEYS as _SLOT_KEYS
from app.modules.procedure_packages.service.procedure_packages_service import _response, num



def number(value) -> float:
    """toNumber: parseFloat, else 0."""
    try:
        result = float(value or 0)
    except (TypeError, ValueError):
        return 0
    return num(result) if math.isfinite(result) else 0


def _is_closed(tenant) -> bool:
    return (tenant["status"] != "active" or tenant["slug"].lower() == "admin"
            or tenant["type"].lower() == "admin")


def _tenant(conn: Connection, column: str, value: str):
    return repo.tenant_by(conn, column, value)


def bookable_tenant(conn: Connection, tenant_id: str):
    tenant = _tenant(conn, "id", tenant_id)
    if not tenant:
        raise not_found("Tenant not found")
    if _is_closed(tenant):
        raise bad_request("Tenant is not available for booking")
    return tenant


def public_tenant(conn: Connection, slug: str):
    tenant = _tenant(conn, "slug", slug)
    if not tenant:
        raise not_found(f"Tenant {slug} not found")
    if _is_closed(tenant):
        raise bad_request("Tenant is not available for public access")
    return tenant


def consultation_offer(row) -> dict:
    duration = float(row["duration"] or 0)
    amount = float(row["amount"] or 0)
    return {
        "id": str(row["id"]),
        "name": row["name"],
        "durationMinutes": num(duration * 60 if row["durationUnit"] == "hours" else duration),
        "amount": num(amount) if math.isfinite(amount) and amount > 0 else 0,
    }


def booking_doctors(conn: Connection, tenant_id: str) -> list[dict]:
    """listBookingDoctors: doctors with an active sitting at a named branch and department."""
    listed = doctors.list_doctors(conn, User(_NOBODY, "TENANT", tenant_id))
    if not listed:
        return []
    rows = repo.doctor_sittings(conn, tenant_id)
    online, places = set(), {}
    for row in rows:
        if row["type"] == "Teleconsultation":
            online.add(row["doctor"])
        branch_name = (row["branch_name"] or "").strip()
        department_name = (row["department_name"] or "").strip()
        if not (row["branch"] and row["department"] and branch_name and department_name):
            continue
        found = places.setdefault(row["doctor"], [])
        if all(place["branchId"] != row["branch"] for place in found):
            found.append({"branchId": row["branch"], "branchName": branch_name,
                          "departmentId": row["department"], "departmentName": department_name})
    listed = [doctor for doctor in listed if doctor["id"] in places]
    offers: dict[str, list] = {}
    for row in repo.consultation_types(conn, tenant_id, [d["id"] for d in listed]):
        offers.setdefault(row["doctor"], []).append(consultation_offer(row))
    result = []
    for doctor in listed:
        locations = sorted(places[doctor["id"]], key=lambda p: p["branchName"].casefold())
        only = locations[0] if len(locations) == 1 else {}
        result.append({
            **{key: doctor[key] for key in ("id", "fullName", "specialization", "fee",
                                            "experience", "languages")},
            "videoConsult": doctor["id"] in online,
            **{key: only.get(key) for key in ("departmentId", "departmentName", "branchId",
                                              "branchName")},
            "locations": locations,
            "consultationTypes": offers.get(doctor["id"], []),
        })
    return result


def availability(conn: Connection, tenant_id: str, query: dict) -> dict:
    """getAvailability without a staff context: no branch-access check."""
    doctor, branch = query["doctorId"], query["branchId"]
    day = query["appointmentDate"]
    slots._doctor_is_assigned(conn, tenant_id, doctor, branch)
    slots.resolve_doctor(conn, tenant_id, doctor)
    slots.resolve_active(conn, tenant_id, "branches", branch, "Branch")
    schedule = slots.find_schedule(conn, tenant_id, doctor, branch)
    visit_type = query.get("visitType") or "OPD"
    found = slots.day_slots(conn, tenant_id, schedule, doctor, branch, day[:10], visit_type,
                            query.get("excludeAppointmentId"), None)
    return {"doctorId": doctor, "branchId": branch, "appointmentDate": day,
            "visitType": visit_type,
            "slots": [{**{k: slot.get(k) for k in _SLOT_KEYS}, "appointmentDate": day}
                      for slot in found]}


def _visit_type(categories) -> str:
    return "Surgery" if any(c in ("Major", "Surgical") for c in categories) else "Procedure"


def _minutes(procedure) -> float:
    return number(procedure and procedure["estimatedDurationMinutes"]) or 60


def patient_price(procedure) -> float:
    """What the invoice will charge: the service's tax treatment plus its materials."""
    materials = sum(number(m.get("unitCost")) * max(0, number(m.get("quantity")))
                    for m in procedure["materialsRequired"] or [])
    return num(float(f"{gst(procedure)[1] + materials:.2f}"))


def _option(row, booking_type: str, visit_type: str, minutes, price) -> dict:
    return {"id": str(row["id"]), "code": row["code"], "name": row["name"],
            "description": row["description"],
            "departmentId": str(row["departmentId"]) if row["departmentId"] else None,
            "departmentName": row["departmentName"], "bookingType": booking_type,
            "visitType": visit_type, "estimatedDurationMinutes": minutes, "price": price}


def procedure_options(conn: Connection, tenant_id: str) -> list[dict]:
    """Only what the clinic has published for direct online booking."""
    rows = repo.online_procedures(conn, tenant_id)
    return [_option(r, "catalog", _visit_type([r["category"]]), _minutes(r), patient_price(r))
            for r in rows]


def package_options(conn: Connection, tenant_id: str) -> list[dict]:
    rows = repo.active_packages(conn, tenant_id)
    ids = list({p.get("procedureId") for r in rows for p in r["procedures"] or []
                if p.get("procedureId")})
    catalogue = {r["id"]: r for r in repo.catalogue(conn, tenant_id, ids)}
    options = []
    for row in rows:
        quoted = _response(row)
        summaries, categories, minutes = [], [], 0
        for item in row["procedures"] or []:
            found = catalogue.get(item.get("procedureId"))
            count = max(1, number(item.get("count")) or 1)
            summaries.append({
                "procedureId": item.get("procedureId"),
                "procedureCode": found["code"] if found else item.get("procedureCode"),
                "procedureName": found["name"] if found else item.get("procedureName"),
                "count": count,
            })
            if found and found["category"]:
                categories.append(found["category"])
            minutes += _minutes(found) * count
        option = _option(row, "package", _visit_type(categories), num(minutes or 60),
                         quoted["finalPrice"])
        options.append({
            **option,
            "procedureCount": len(summaries),
            **{key: quoted[key] for key in ("individualTotal", "roomCharges", "packagePrice",
                                            "packageSubtotal", "gstPercent", "gstAmount",
                                            "savings")},
            "procedures": summaries,
        })
    return options
