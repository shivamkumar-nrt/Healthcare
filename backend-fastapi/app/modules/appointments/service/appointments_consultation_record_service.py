"""The Consultation Record page's own data: booking lines, signature, follow-up, referrals, bill."""

import re
from datetime import datetime
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from app.common.guards.auth import User
from app.core.branches import assert_branch_allowed
from app.common.filters.errors import not_found
from app.modules.appointments.repository import appointments_repository as db
from app.modules.appointments.repository import appointments_consultation_record_repository as repo
from app.modules.appointments.entity.appointments_entity import DEFAULT_TIME_ZONE

_SOURCE_PREFIX = re.compile(r"^(Lab Order|Pharmacy POS|Procedure) \([^)]+\) - ")


def _name(user: dict | None) -> str | None:
    profile = (user or {}).get("profile") or {}
    parts = [(profile.get(k) or "").strip() for k in ("firstName", "lastName")]
    return " ".join(filter(None, parts)) or None


def _visit(row: dict | None, users: dict) -> dict | None:
    if not row:
        return None
    return {"appointmentId": row["id"], "appointmentDate": row["appointmentDate"],
            "startTime": row["startTime"], "status": row["status"],
            "doctorName": _name(users.get(row["doctorId"])),
            "tokenNumber": row["tokenNumber"], "bookedAt": row["createdAt"] or ""}


def _clinic_date(moment: str, zone: str) -> str:
    try:
        clinic = ZoneInfo(zone)
    except (ZoneInfoNotFoundError, ValueError):
        clinic = ZoneInfo(DEFAULT_TIME_ZONE)
    return datetime.fromisoformat(moment.replace("Z", "+00:00")).astimezone(clinic).date().isoformat()


def _invoice(conn, tenant: str, appointment_id: str) -> dict | None:
    params = {"tenant": tenant, "id": appointment_id}
    invoice = repo.invoice_of(conn, params)
    if not invoice:
        return None
    params["id"] = invoice["id"]
    items = repo.invoice_items(conn, params)
    payments = repo.invoice_payments(conn, params)
    totals = ("subtotal", "discount", "tax", "total", "amountPaid", "amountDue")
    return {
        "id": invoice["id"], "invoiceNumber": invoice["invoiceNumber"],
        "status": invoice["status"],
        "date": _clinic_date(invoice["invoiceDate"], db.time_zone(conn, tenant)),
        **{k: db.number(invoice[k]) for k in totals},
        "items": [{"description": _SOURCE_PREFIX.sub("", i["description"]).strip(),
                   "serviceType": i["serviceType"], "qty": db.number(i["qty"]),
                   "rate": db.number(i["rate"]), "amount": db.number(i["amount"])}
                  for i in items],
        "payments": [{"amount": db.number(p["amount"]), "method": p["method"],
                      "status": p["status"], "paidAt": p["paidAt"],
                      "reference": p["transactionReference"],
                      "note": (p["notes"] or "").strip() or None} for p in payments],
    }


def get(conn, user: User, appointment_id: str) -> dict:
    tenant = user.tenant_id
    params = {"tenant": tenant, "id": appointment_id}
    appointment = repo.appointment(conn, params)
    if not appointment:
        raise not_found("Appointment not found")
    assert_branch_allowed(conn, user, appointment["branchId"])
    services = repo.service_lines(conn, params)
    prescription = repo.prescription_by(conn, "appointmentId", params)
    follow_of = repo.prescription_by(conn, "followUpAppointmentId", params)
    referrals = repo.referrals(conn, params)

    def visit_row(visit_id):
        return visit_id and repo.appointment(conn, {"tenant": tenant, "id": visit_id})

    follow_up = visit_row(prescription and prescription["followUpAppointmentId"])
    follow_up_of = visit_row(follow_of and follow_of["appointmentId"])
    users = db.users(conn, [
        prescription and prescription["prescribedByUserId"],
        follow_up and follow_up["doctorId"], follow_up_of and follow_up_of["doctorId"],
        *(r["createdByUserId"] for r in referrals), *(r["targetDoctorId"] for r in referrals)])
    departments = db.keyed(conn, "departments", [r["targetDepartmentId"] for r in referrals])
    group = appointment["bookingGroupId"] and repo.booking_group(
        conn, {"tenant": tenant, "id": appointment["bookingGroupId"]})
    return {
        "appointmentId": appointment["id"],
        "booking": {
            "bookedAt": appointment["createdAt"] or "",
            "bookingReference": group["reference"] if group else None,
            "rescheduledFromAppointmentId": appointment["rescheduledFromAppointmentId"],
            "services": [{"name": s["name"], "source": s["source"],
                          "quantity": db.number(s["quantity"]),
                          "unitPrice": db.number(s["unitPrice"]),
                          "amount": db.number(s["amount"])} for s in services],
        },
        "prescription": {
            "prescribedAt": prescription["prescribedAt"],
            "prescribedByName": _name(users.get(prescription["prescribedByUserId"])),
            "followUpStatus": prescription["followUpStatus"],
            "updatedAt": prescription["updatedAt"] or "",
        } if prescription else None,
        "followUpAppointment": _visit(follow_up, users),
        "followUpOf": _visit(follow_up_of, users),
        "referrals": [{
            **{k: r[k] for k in ("id", "referralNumber", "referralType", "urgency", "status")},
            "targetDoctorName": _name(users.get(r["targetDoctorId"])) or r["targetDoctorName"],
            "targetDepartmentName": (departments.get(r["targetDepartmentId"]) or {}).get("name")
            or r["targetDepartmentName"],
            **{k: r[k] for k in ("targetHospitalName", "diagnosis", "reason", "notes",
                                 "referralDate", "targetAppointmentDate")},
            "createdAt": r["createdAt"] or "",
            "createdByName": _name(users.get(r["createdByUserId"])),
        } for r in referrals],
        "invoice": _invoice(conn, tenant, appointment["id"]),
    }
