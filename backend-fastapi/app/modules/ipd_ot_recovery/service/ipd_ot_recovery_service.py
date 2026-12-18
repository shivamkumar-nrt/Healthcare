"""The recovery room (PACU). Port of ipd-ot-recovery.service.ts and ipd-ot-recovery.ts."""

from datetime import UTC, datetime

from fastapi import Request
from sqlalchemy.exc import IntegrityError

from app.core import ipd_second as db
from app.common.guards.auth import User
from app.core.branches import allowed_branch_ids, assert_branch_allowed
from app.common.filters.errors import not_found
from app.core.iso_dates import parse
from app.common.interceptors.response import iso_utc
from app.modules.ipd_ot_recovery.repository import ipd_ot_recovery_repository as repo
from app.modules.ipd_ot_recovery.entity.ipd_ot_recovery_entity import (
    ALREADY, CLOSED, DISCHARGE_MIN, MINUTE, SCORE_KEYS)


def _engine(request: Request):
    return request.app.state.engine


def _clean(value: str | None) -> str | None:
    return (value or "").strip() or None


def _instant(value: str | None, default: datetime) -> datetime | None:
    if not value:
        return default
    try:
        moment = parse(value).astimezone(UTC).replace(tzinfo=None)
    except ValueError:
        return None
    return moment.replace(microsecond=moment.microsecond // 1000 * 1000)


def _texts(found: dict) -> dict:
    for key, value in found.items():
        if key == "id" or key.endswith("Id"):
            found[key] = str(value) if value else None
    return found


def _find(conn, user: User, table: str, record_id: str, missing: str, lock: bool = False) -> dict:
    found = repo.find_row(conn, user.tenant_id, table, record_id, lock)
    if not found:
        raise not_found(missing)
    assert_branch_allowed(conn, user, str(found["branchId"]))
    return _texts(found)


def _case(conn, user: User, case_id: str) -> dict:
    return _find(conn, user, "ipd_ot_cases", case_id, "OT case not found")


def _recovery(conn, user: User, recovery_id: str, lock: bool = False) -> dict:
    return _find(conn, user, "ipd_ot_recoveries", recovery_id, "Recovery record not found", lock)


def _assert_open(conn, admission_id: str) -> None:
    status = repo.admission_status(conn, admission_id)
    if status != "Active":
        raise db.conflict(CLOSED)


def _observation(row: dict, names: dict) -> dict:
    by = str(row["recordedByUserId"])
    temperature = row["temperature"]
    return {
        "id": str(row["id"]), "recordedAt": iso_utc(row["recordedAt"]), "recordedByUserId": by,
        "recordedByName": names.get(by, "Staff"),
        **{k: row[k] for k in ("systolic", "diastolic", "pulse", "spo2", "respiratoryRate")},
        "temperature": None if temperature is None else db.num(temperature),
        "painScore": row["painScore"], "nausea": row["nausea"],
        **{k: row[k] for k in SCORE_KEYS},
        "aldreteScore": row["aldreteScore"], "notes": row["notes"],
    }


def _responses(conn, found: list[dict]) -> list:
    if not found:
        return []
    now = db.utc_now()
    observations = repo.observations_of(conn, [str(r["id"]) for r in found])
    procedures = {str(c["id"]): c["procedureName"] for c in repo.case_procedures(
        conn, [str(r["caseId"]) for r in found])}
    admissions = {str(a["id"]): a for a in repo.admission_summaries(
        conn, [str(r["admissionId"]) for r in found])}
    names = db.staff_names(conn, [
        *(r["receivedByUserId"] for r in found), *(r["dischargedByUserId"] for r in found),
        *(o["recordedByUserId"] for o in observations)])

    def name_of(value):
        return names.get(str(value), "Staff") if value else None

    result = []
    for row in found:
        mine = [o for o in observations if str(o["recoveryId"]) == str(row["id"])]
        last = mine[-1] if mine else None
        admission = admissions.get(str(row["admissionId"])) or {}
        waiting = row["status"] == "InRecovery"
        arrived, left = row["arrivedAt"], row["dischargedAt"]
        due = (last["recordedAt"] if last else arrived) + 15 * MINUTE
        result.append({
            "id": str(row["id"]), "caseId": str(row["caseId"]),
            "admissionId": str(row["admissionId"]),
            "admissionNumber": admission.get("admissionNumber") or "",
            "patientName": admission.get("fullName") or "",
            "patientUhid": admission.get("patientNumber"),
            "procedureName": procedures.get(str(row["caseId"]), ""), "status": row["status"],
            "arrivedAt": iso_utc(arrived),
            "receivedByName": name_of(row["receivedByUserId"]) or "Staff",
            "arrivalNote": row["arrivalNote"], "dischargedAt": iso_utc(left),
            "dischargedByName": name_of(row["dischargedByUserId"]),
            "destination": row["destination"], "dischargeAldrete": row["dischargeAldrete"],
            "overrideReason": row["overrideReason"], "handoverNote": row["handoverNote"],
            "minutesInRecovery": max(0, ((left or now) - arrived) // MINUTE),
            "latestAldrete": last["aldreteScore"] if last else None,
            "meetsDischargeCriteria": bool(last) and last["aldreteScore"] >= DISCHARGE_MIN,
            "nextObservationDue": iso_utc(due) if waiting else None,
            "observationOverdue": waiting and due < now,
            "observations": [_observation(o, names) for o in mine],
        })
    return result


def for_case(request: Request, user: User, case_id: str) -> dict | None:
    with _engine(request).connect() as conn:
        case = _case(conn, user, case_id)
        found = repo.recovery_of_case(conn, user.tenant_id, case["id"])
        return _responses(conn, found)[0] if found else None


def one(request: Request, user: User, recovery_id: str) -> dict:
    with _engine(request).connect() as conn:
        return _responses(conn, [_recovery(conn, user, recovery_id)])[0]


def board(request: Request, user: User, branch_id: str | None, status: str | None) -> list:
    status = status or "InRecovery"
    waiting = status == "InRecovery"
    with _engine(request).connect() as conn:
        branches = allowed_branch_ids(conn, user, db.active_branch(request), branch_id)
        if not branches:
            return []
        order = '"arrivedAt" ASC' if waiting else '"dischargedAt" DESC'
        found = repo.recoveries_on_board(conn, user.tenant_id, branches, status, order,
                                         200 if waiting else 50)
        result = _responses(conn, found)
    if waiting:
        result.sort(key=lambda r: (not r["observationOverdue"], r["nextObservationDue"] or ""))
    return result


def receive(request: Request, user: User, case_id: str, dto: dict) -> dict:
    now = db.utc_now()
    try:
        with _engine(request).begin() as conn:
            case = _case(conn, user, case_id)
            _assert_open(conn, case["admissionId"])
            existing = repo.count_for_case(conn, case["id"])
            arrived = _instant(dto.get("arrivedAt"), now)
            if case["status"] != "Completed":
                raise db.conflict("Only a completed surgery can be received into recovery")
            if existing:
                raise db.conflict(ALREADY)
            if arrived is None:
                raise db.unprocessable("Enter a valid arrival time")
            if arrived > now + MINUTE:
                raise db.unprocessable("The arrival time cannot be in the future")
            if case["endedAt"] and arrived < case["endedAt"]:
                raise db.unprocessable(
                    "The patient cannot arrive in recovery before the surgery ended")
            created = repo.insert_recovery(conn, {
                "tenantId": case["tenantId"], "branchId": case["branchId"],
                "admissionId": case["admissionId"], "patientId": case["patientId"],
                "caseId": case["id"], "status": "InRecovery", "arrivedAt": arrived,
                "receivedByUserId": user.id, "arrivalNote": _clean(dto.get("arrivalNote"))})
            db.audit(conn, request, user, "CREATE", "ipd_ot_recovery", created,
                     {"caseId": case["id"], "status": "InRecovery"})
    except IntegrityError as error:
        if getattr(error.orig, "pgcode", None) == "23505":
            raise db.conflict(ALREADY) from None
        raise
    return one(request, user, created)


def observe(request: Request, user: User, recovery_id: str, dto: dict) -> dict:
    scores = {k: dto[k] for k in SCORE_KEYS}
    now = db.utc_now()
    with _engine(request).begin() as conn:
        row = _recovery(conn, user, recovery_id, lock=True)
        if row["status"] != "InRecovery":
            raise db.conflict("The patient has left recovery; the recovery record is final.")
        _assert_open(conn, row["admissionId"])
        recorded = _instant(dto.get("recordedAt"), now)
        if recorded is None:
            raise db.unprocessable("Enter a valid observation time")
        if recorded > now + MINUTE:
            raise db.unprocessable("An observation cannot be recorded in the future")
        if recorded < row["arrivedAt"]:
            raise db.unprocessable(
                "An observation cannot be earlier than the arrival in recovery")
        total = sum(scores.values())
        created = repo.insert_observation(conn, {
            "tenantId": row["tenantId"], "recoveryId": row["id"], "recordedAt": recorded,
            "recordedByUserId": user.id,
            **{k: dto.get(k) for k in ("systolic", "diastolic", "pulse", "spo2",
                                       "respiratoryRate", "temperature", "painScore")},
            "nausea": bool(dto.get("nausea")), **scores, "aldreteScore": total,
            "notes": _clean(dto.get("notes"))})
        db.audit(conn, request, user, "CREATE", "ipd_ot_recovery_observation", created,
                 {"recoveryId": row["id"], "aldreteScore": total})
    return one(request, user, recovery_id)


def discharge(request: Request, user: User, recovery_id: str, dto: dict) -> dict:
    now = db.utc_now()
    with _engine(request).begin() as conn:
        row = _recovery(conn, user, recovery_id, lock=True)
        _assert_open(conn, row["admissionId"])
        latest = repo.latest_observation(conn, row["id"])
        if row["status"] != "InRecovery":
            raise db.conflict("This patient has already left recovery")
        if not latest:
            raise db.unprocessable(
                "Record at least one set of observations before the patient leaves recovery")
        if now - latest["recordedAt"] > 30 * MINUTE:
            raise db.unprocessable("The last observations are more than 30 minutes old. Record a"
                                   " fresh set before the patient leaves.")
        score = latest["aldreteScore"]
        meets = score >= DISCHARGE_MIN
        if not meets and len((dto.get("overrideReason") or "").strip()) < 10:
            raise db.unprocessable(
                f"The Aldrete score is {score}, below {DISCHARGE_MIN}. Give a reason of at least"
                " 10 characters to discharge anyway.")
        override = None if meets else _clean(dto.get("overrideReason"))
        repo.mark_discharged(conn, row["id"], at=max(now, row["arrivedAt"]), by=user.id,
                             destination=dto["destination"], score=score, why=override,
                             note=_clean(dto.get("handoverNote")))
        db.audit(conn, request, user, "UPDATE", "ipd_ot_recovery", row["id"],
                 {"status": "Discharged", "destination": dto["destination"], "aldrete": score,
                  "overridden": override is not None})
    return one(request, user, recovery_id)
