"""Quotations: draft, approval, sharing, acceptance and conversion to patient
packages. Port of quotation.service.ts."""

import datetime as dt
import json

from sqlalchemy.engine import Connection, Engine

from app.common.guards.auth import User
from app.common.filters.errors import bad_request, not_found
from app.common.interceptors.response import iso_utc
from app.core.staff_notify import notify_staff
from app.modules.quotation.repository import quotation_repository as repo
from app.modules.quotation.service import quotation_calc_service as calc
from app.modules.quotation.entity.quotation_entity import ID_COLUMNS, ITEM_NUMBERS, MONEY, PACKAGE_VALIDITY_DAYS


def _today() -> str:
    return dt.datetime.now(dt.UTC).date().isoformat()


def _load(conn: Connection, tenant_id: str, quotation_id: str) -> dict:
    row = repo.find_row(conn, tenant_id, quotation_id)
    if not row:
        raise not_found("Quotation not found")
    found = dict(row)
    found["validUntil"] = found["validUntil"].isoformat() if found["validUntil"] else None
    for key in ID_COLUMNS:
        found[key] = str(found[key]) if found[key] else None
    return found


def _effective_status(quotation: dict) -> str:
    """Expiry is derived on read."""
    status = quotation["status"]
    if status in ("accepted", "converted", "expired"):
        return status
    if quotation["validUntil"] and quotation["validUntil"] < _today():
        return "expired"
    return status


def _response(quotation: dict) -> dict:
    return {
        "id": quotation["id"],
        "patientId": quotation["patientId"],
        "quotationNumber": quotation["quotationNumber"],
        "version": quotation["version"],
        "status": _effective_status(quotation),
        "validUntil": quotation["validUntil"],
        "items": quotation["items"],
        **{key: calc.number(quotation[key]) for key in MONEY},
        "notes": quotation["notes"],
        "shareLog": quotation["shareLog"] or [],
        "createdAt": iso_utc(quotation["createdAt"]),
    }


def _assert_patient(conn: Connection, tenant_id: str, patient_id: str) -> None:
    if not repo.patient_linked(conn, tenant_id, patient_id):
        raise not_found("Patient not found")


def _describe(engine: Engine, tenant_id: str, quotation: dict) -> str:
    """"Q-2026-00012 for Asha Rao (Rs. 24,000.00, 3 procedures: ...)"."""
    with engine.connect() as conn:
        name = repo.patient_name(conn, tenant_id, quotation["patientId"])
    items = quotation["items"] or []
    names = ", ".join(item["procedureName"] for item in items[:3])
    return (f"{quotation['quotationNumber']} for {(name or '').strip() or 'a patient'}"
            f" ({calc.rupees(quotation['finalPayable'])}, {len(items)}"
            f" procedure{'' if len(items) == 1 else 's'}{f': {names}' if names else ''})")


def _notify(engine: Engine, user: User, quotation: dict, event_id: str, *, title: str,
            message: str, kind: str = "success", user_ids=(), action_label: str = "Open patient",
            permission_slugs=(), branch_id: str | None = None) -> None:
    notify_staff(
        engine, user.tenant_id, event_id, title=title, message=message, kind=kind,
        entity_type="quotation", entity_id=quotation["id"], user_ids=user_ids,
        permission_slugs=permission_slugs, branch_id=branch_id, actor_user_id=user.id,
        action_label=action_label,
        action_url=f"/patients/all-patients/{quotation['patientId']}",
    )


def _owners(quotation: dict) -> list:
    return [quotation["preparedByStaffId"], quotation["suggestedByDoctorId"]]


def _item(item: dict) -> dict:
    discount_value = item.get("discountValue") or 0
    snapshot = {
        "procedureId": item.get("procedureId"),
        "procedureName": item["procedureName"],
        "category": item["category"],
        "sittings": item["sittings"],
        "gapDays": item.get("gapDays") or 0,
        "costPerSitting": item["costPerSitting"],
        "discountType": item["discountType"],
        "discountValue": discount_value,
        "discountReason": item.get("discountReason"),
        "gstPercent": item["gstPercent"],
        **calc.item_amounts(item["sittings"], item["costPerSitting"], item["discountType"],
                            discount_value, item["gstPercent"]),
    }
    return {k: calc.number(v) if k in ITEM_NUMBERS else v for k, v in snapshot.items()}


def create(engine: Engine, user: User, body: dict) -> dict:
    tenant_id = user.tenant_id
    with engine.begin() as conn:
        _assert_patient(conn, tenant_id, body["patientId"])
        items = [_item(item) for item in body["items"]]
        totals = calc.summary(items, body.get("amountPaid") or 0)
        count = repo.count(conn, tenant_id)
        # The branch of the consultation it was quoted at, if there is one.
        appointment_id = body.get("consultationAppointmentId")
        branch_id = repo.appointment_branch(conn, tenant_id, appointment_id) \
            if appointment_id else None
        values = {
            "tenantId": tenant_id,
            "patientId": body["patientId"],
            "consultationAppointmentId": appointment_id,
            "branchId": branch_id,
            "quotationNumber": f"Q-{dt.datetime.now().year}-{count + 1:05d}",
            "version": 1,
            "status": "draft",
            "suggestedByDoctorId": body.get("suggestedByDoctorId"),
            "preparedByStaffId": body.get("preparedByStaffId"),
            "validityPreset": body.get("validityPreset"),
            "validUntil": body.get("validUntil"),
            "items": json.dumps(items),
            **totals,
            "notes": body.get("notes"),
        }
        quotation_id = repo.insert(conn, values)
        saved = _load(conn, tenant_id, str(quotation_id))
    # NestJS answers with the entity it saved, which keeps the date as it was sent.
    saved["validUntil"] = body.get("validUntil")
    doctor = saved["suggestedByDoctorId"]
    _notify(
        engine, user, saved, "staff_quotation_approval", user_ids=[doctor],
        permission_slugs=() if doctor else ("tenant:opd.consultation:emr",),
        branch_id=saved["branchId"], title="Quotation awaiting your approval",
        message=(f"{_describe(engine, tenant_id, saved)} is ready for approval before it is"
                 " shared with the patient."),
        action_label="Review quotation", kind="warning",
    )
    return _response(saved)


def list_for_patient(engine: Engine, user: User, patient_id: str) -> list:
    with engine.connect() as conn:
        _assert_patient(conn, user.tenant_id, patient_id)
        ids = repo.ids_for_patient(conn, user.tenant_id, patient_id)
        return [_response(_load(conn, user.tenant_id, str(i))) for i in ids]


def get_by_id(engine: Engine, user: User, quotation_id: str) -> dict:
    with engine.connect() as conn:
        return _response(_load(conn, user.tenant_id, quotation_id))


def _update(conn: Connection, user: User, quotation_id: str, values: dict) -> dict:
    repo.update(conn, user.tenant_id, quotation_id, values)
    return _load(conn, user.tenant_id, quotation_id)


def approve(engine: Engine, user: User, quotation_id: str) -> dict:
    with engine.begin() as conn:
        quotation = _load(conn, user.tenant_id, quotation_id)
        if quotation["status"] not in ("draft", "prepared"):
            raise bad_request(
                f'A quotation in "{quotation["status"]}" status cannot be approved.')
        if _effective_status(quotation) == "expired":
            raise bad_request("Quotation validity has lapsed — revalidate before approving.")
        if not quotation["items"]:
            raise bad_request("Add at least one procedure before approval.")
        saved = _update(conn, user, quotation_id, {
            "status": "approved", "approvedByDoctorId": user.id,
            "approvedAt": dt.datetime.now()})
    _notify(
        engine, user, saved, "staff_quotation_decision", user_ids=_owners(saved),
        title="Quotation approved",
        message=(f"{_describe(engine, user.tenant_id, saved)} is approved and can be shared with"
                 " the patient."),
    )
    return _response(saved)


def share(engine: Engine, user: User, quotation_id: str, channel: str) -> dict:
    """Records the share; nothing is sent."""
    with engine.begin() as conn:
        quotation = _load(conn, user.tenant_id, quotation_id)
        if _effective_status(quotation) == "expired":
            raise bad_request("Quotation validity has lapsed — revalidate before sharing.")
        if quotation["status"] not in ("approved", "shared"):
            raise bad_request("Only an approved quotation can be shared with the patient.")
        entry = {"channel": channel, "at": iso_utc(dt.datetime.now(dt.UTC)),
                 "sharedByUserId": user.id}
        log = json.dumps([*quotation["shareLog"], entry])
        return _response(_update(conn, user, quotation_id,
                                 {"shareLog": log, "status": "shared"}))


def accept(engine: Engine, user: User, quotation_id: str) -> dict:
    with engine.begin() as conn:
        quotation = _load(conn, user.tenant_id, quotation_id)
        if quotation["status"] not in ("approved", "shared"):
            raise bad_request("Only an approved (or shared) quotation can be marked accepted.")
        saved = _update(conn, user, quotation_id, {"status": "accepted"})
    _notify(
        engine, user, saved, "staff_quotation_decision",
        user_ids=[*_owners(saved), saved["approvedByDoctorId"]],
        title="Quotation accepted by patient",
        message=f"{_describe(engine, user.tenant_id, saved)} was accepted by the patient.",
    )
    return _response(saved)


def _sell_package(engine: Engine, tenant_id: str, patient_id: str, item: dict) -> None:
    """PatientPackagesService.create for one quoted line, in its own transaction."""
    today = dt.datetime.now(dt.UTC).date()
    with engine.begin() as conn:
        _assert_patient(conn, tenant_id, patient_id)
        repo.insert_patient_package(
            conn,
            {"tenant": tenant_id, "patient": patient_id, "package": item.get("procedureId"),
             "name": item["procedureName"], "sittings": item["sittings"], "gap": item["gapDays"],
             "bought": today, "expires": today + dt.timedelta(days=PACKAGE_VALIDITY_DAYS),
             "price": int(item["final"] // 1 + (item["final"] % 1 >= 0.5)),
             "status": "active" if item["sittings"] > 0 else "completed"},
        )


def convert_to_package(engine: Engine, user: User, quotation_id: str) -> dict:
    with engine.connect() as conn:
        quotation = _load(conn, user.tenant_id, quotation_id)
    if quotation["status"] not in ("accepted", "approved"):
        raise bad_request("Only an approved or accepted quotation can be converted.")
    for item in quotation["items"]:
        _sell_package(engine, user.tenant_id, quotation["patientId"], item)
    with engine.begin() as conn:
        saved = _update(conn, user, quotation_id, {"status": "converted"})
    count = len(saved["items"])
    _notify(
        engine, user, saved, "staff_quotation_decision",
        user_ids=[*_owners(saved), saved["approvedByDoctorId"]],
        title="Quotation converted to packages",
        message=(f"{_describe(engine, user.tenant_id, saved)} was converted into {count} patient"
                 f" package{'' if count == 1 else 's'}; its sittings can now be booked."),
    )
    return _response(saved)
