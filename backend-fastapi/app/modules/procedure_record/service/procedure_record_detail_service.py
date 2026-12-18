"""The read-only account of a performed sitting, and the Procedure Log's per-row facts."""

from datetime import UTC, date, datetime

from fastapi import Request
from sqlalchemy.engine import Connection, Engine

from app.common.guards.auth import User, is_uuid
from app.core.branches import assert_branch_allowed, branch_filter_ids
from app.common.filters.errors import not_found
from app.common.interceptors.response import iso_utc
from app.core.service_catalogue import plain_number
from app.modules.procedure_inventory.service.procedure_inventory_common_service import local_time
from app.modules.procedure_record.repository import procedure_record_repository as repo
from app.modules.procedure_record.entity.procedure_record_entity import PEOPLE_COLUMNS, RECORD_VIEW
from app.modules.procedure_workflow.service import procedure_workflow_billing_service as billing
from app.modules.procedure_workflow.service import procedure_workflow_service as workflow

def _pick(records: list):
    """The locked record when there is one, else the most recently touched draft."""
    if not records:
        return None
    return sorted(records, key=lambda r: (
        r["status"] != "locked", -(r["updatedAt"] or r["createdAt"]).timestamp()))[0]


def _person(record: dict, role: str):
    column = record[dict(PEOPLE_COLUMNS)[role]]
    if is_uuid(column):
        return column
    detail = (record["procedureDetails"] or {}).get(role)
    return detail if is_uuid(detail) else None


def _named_in(record: dict) -> list:
    """Every user id a record names, wherever it names one."""
    details = record["procedureDetails"] or {}
    signs = record["signOffs"] or {}
    ids = [record[column] for _, column in PEOPLE_COLUMNS]
    ids += [details.get(role) for role, _ in PEOPLE_COLUMNS]
    for line in record["consumables"] or []:
        ids += [line.get("openedById"), line.get("verifiedById")]
    ids += [(signs.get(k) or {}).get("userId") for k in ("therapist", "floorManager", "doctor")]
    ids += [entry.get("userId") for entry in record["amendments"] or []]
    return [i for i in ids if is_uuid(i)]


def _status_of(data):
    value = (data or {}).get("status")
    return value if isinstance(value, str) and value.strip() else None


def _timeline(booked_at, booked_by, logs: list, locked_at, current) -> list:
    """Real, timestamped steps only: a step nothing recorded is absent."""
    entries = []
    if booked_at:
        entries.append({"status": "Scheduled", "at": booked_at, "byUserId": booked_by,
                        "source": "booking"})
    for row in logs:  # already in time order
        after = _status_of(row["newData"])
        if (row["action"] != "STATUS_CHANGE" or not after
                or after == _status_of(row["oldData"])):
            continue
        actor = row["actorUserId"]
        entries.append({"status": after, "at": iso_utc(row["createdAt"]),
                        "byUserId": actor if is_uuid(actor) else None, "source": "status"})
    # Finalising a record checks the sitting out without a status-change log.
    if locked_at and current == "Checked Out" and not any(
            e["status"] == "Checked Out" for e in entries):
        entries.append({"status": "Checked Out", "at": locked_at, "byUserId": None,
                        "source": "record"})
    return entries


def _logs(conn: Connection, tenant_id: str, case_ids: list) -> list:
    return repo.case_logs(conn, tenant_id, case_ids)


def _records(conn: Connection, tenant_id: str, case_ids: list) -> list:
    return repo.records_of_cases(conn, tenant_id, case_ids)


def _names(conn: Connection, tenant_id: str, ids: list) -> dict:
    wanted = list(dict.fromkeys(i for i in ids if is_uuid(i)))
    if not wanted:
        return {}
    rows = repo.user_names(conn, tenant_id, wanted)
    names = {}
    for user_id, email, first, last in rows:
        name = " ".join(part for part in (first, last) if part and part.strip()).strip()
        names[user_id] = name or email or "Staff member"
    return names


def _age(born: date | None) -> int | None:
    if not born:
        return None
    today = datetime.now(UTC).date()
    age = today.year - born.year - ((today.month, today.day) < (born.month, born.day))
    return age if age >= 0 else None


def _number(value) -> float:
    return plain_number(billing.cents(value))


def _record_view(record: dict, branch_name) -> dict:
    return {
        "id": record["id"], "status": record["status"],
        "recordDate": record["recordDate"] or "", "branchId": record["branchId"],
        "branchName": branch_name, "procedureCategory": record["procedureCategory"],
        "treatingDoctorId": _person(record, "treatingDoctor"),
        "performedByStaffId": _person(record, "performedBy"),
        "assistedByStaffId": _person(record, "assistedBy"),
        **{key: record[key] for key in RECORD_VIEW},
        "lockedAt": local_time(record["lockedAt"]), "amendments": record["amendments"],
        "createdAt": iso_utc(record["createdAt"]), "updatedAt": iso_utc(record["updatedAt"]),
    }


def _invoice(conn: Connection, tenant_id: str, appointment_id):
    if not appointment_id:
        return None
    row = repo.invoice_of(conn, tenant_id, appointment_id)
    if not row:
        return None
    return {
        "invoiceNumber": row["invoiceNumber"], "status": row["status"],
        "invoiceDate": iso_utc(row["invoiceDate"].astimezone(UTC)) if row["invoiceDate"] else None,
        "total": _number(row["total"]), "amountPaid": _number(row["amountPaid"]),
        "amountDue": _number(row["amountDue"]),
    }


def by_case(request: Request, user: User, case_id: str) -> dict:
    engine, tenant = request.app.state.engine, user.tenant_id
    with engine.connect() as conn:
        sitting = repo.sitting_head(conn, tenant, case_id)
        if not sitting:
            raise not_found("Scheduled procedure not found")
        assert_branch_allowed(conn, user, sitting["branchId"])

    case = workflow.get_case(engine, tenant, case_id)
    with engine.connect() as conn:
        records = _records(conn, tenant, [case_id])
        patient = repo.patient_facts(conn, sitting["patientId"]) or {}
        logs = _logs(conn, tenant, [case_id])
        record = _pick(records)
        consulting = None
        if case["consultationAppointmentId"]:
            consulting = repo.consulting_doctor(conn, tenant, case["consultationAppointmentId"])
        booked_by = next((r["actorUserId"] for r in logs if r["action"] == "CREATE"), None)
        booked_at = iso_utc(sitting["createdAt"])
        timeline = _timeline(
            booked_at, booked_by if is_uuid(booked_by) else None, logs,
            local_time(record["lockedAt"]) if record else None, case["status"])
        people = _names(conn, tenant, [
            case["doctorId"], consulting, *(_named_in(record) if record else []),
            *(entry["byUserId"] for entry in timeline)])
        record_branch = None
        branch_id = (record["branchId"] or case["branchId"]) if record else None
        if branch_id == case["branchId"]:
            record_branch = case["branchName"] or None
        elif branch_id:
            record_branch = repo.branch_name(conn, tenant, branch_id)
        invoice = _invoice(conn, tenant, case["billingAppointmentId"])

    def given(value, otherwise):
        return otherwise if value is None else value

    return {
        "sitting": {
            **{k: case[k] for k in (
                "id", "patientId", "procedureId", "procedureName", "procedureCode",
                "procedureCategory", "departmentName", "branchId", "branchName", "roomLabel",
                "scheduledDate", "status", "consentStatus", "anesthesiaType", "anesthesiologist",
                "specialInstructions")},
            "scheduledTime": (case["scheduledTime"] or "")[:5],
            "estimatedDurationMinutes": case["estimatedDurationMinutes"] or 0,
            "bookedProviderId": case["doctorId"],
            "bookedProviderName": given(people.get(case["doctorId"]), case["doctorName"] or ""),
            "consultingDoctorId": consulting,
            "consultingDoctorName": people.get(consulting) if consulting else None,
            **{k: case[k] for k in ("consultationAppointmentId", "packageName",
                                    "packageItemIndex")},
            "totalCost": _number(case["totalCost"]),
            "procedureBaseCost": _number(case["procedureBaseCost"]),
            "additionalServices": [
                {"name": s["name"], "quantity": s["quantity"], "amount": _number(s["amount"])}
                for s in case["additionalServices"]],
            **{k: case[k] for k in ("procedureNotes", "complications", "outcome", "postOpNotes",
                                    "actualDurationMinutes")},
            "bookedAt": booked_at,
        },
        "patient": {
            "id": sitting["patientId"],
            "fullName": given(patient.get("fullName"), case["patientName"]),
            "patientNumber": given(patient.get("patientNumber"), case["patientNumber"]),
            "phone": given(patient.get("phone"), case["patientPhone"]),
            "gender": patient.get("gender"),
            "age": _age(patient.get("dateOfBirth")),
            "allergies": patient.get("allergies") or [],
        },
        "record": _record_view(record, record_branch) if record else None,
        "otherRecordCount": max(len(records) - 1, 0),
        "people": people,
        "timeline": timeline,
        "invoice": invoice,
    }


def case_summaries(engine: Engine, request: Request, user: User, case_ids: list) -> list:
    """Only sittings inside the caller's branch scope are answered."""
    tenant = user.tenant_id
    with engine.connect() as conn:
        ids = list(dict.fromkeys(i for i in case_ids if is_uuid(i)))
        branches = branch_filter_ids(conn, user, request.headers.get("x-active-branch-id"))
        sittings = repo.scoped_sittings(conn, tenant, ids, branches)
        if not sittings:
            return []
        allowed = [s[0] for s in sittings]
        by_case_id: dict = {}
        for record in _records(conn, tenant, allowed):
            by_case_id.setdefault(record["procedureScheduledCaseId"], []).append(record)
        logs = _logs(conn, tenant, allowed)
        chosen = {case: _pick(found) for case, found in by_case_id.items()}
        names = _names(conn, tenant, [_person(r, role) for r in chosen.values()
                                      for role in ("treatingDoctor", "performedBy")])

    out = []
    for case_id, status in sittings:
        record = chosen.get(case_id)
        timeline = _timeline(
            None, None, [r for r in logs if r["entityId"] == case_id],
            local_time(record["lockedAt"]) if record else None, status)
        duration = (record["procedureDetails"] or {}).get("duration") if record else None
        answer = (record["immediateResponse"] or {}).get("Any complication") if record else None

        def last(wanted, entries=timeline):
            return next((e["at"] for e in reversed(entries) if e["status"] == wanted), None)

        out.append({
            "scheduledCaseId": case_id,
            "recordId": record["id"] if record else None,
            "recordStatus": record["status"] if record else None,
            "treatingDoctorName": names.get(_person(record, "treatingDoctor")) if record else None,
            "performedByName": names.get(_person(record, "performedBy")) if record else None,
            "complication": answer if isinstance(answer, bool) else None,
            "recordedDuration": duration.strip() or None if isinstance(duration, str) else None,
            "engagedAt": last("Engaged"),
            "checkedOutAt": last("Checked Out"),
        })
    return out
