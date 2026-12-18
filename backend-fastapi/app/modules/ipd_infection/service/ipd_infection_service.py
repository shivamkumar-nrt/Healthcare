"""Infection control and HAI surveillance. Port of ipd-infection.service.ts."""

from fastapi import Request

from app.core import ipd_second as db
from app.common.guards.auth import User
from app.core.branches import allowed_branch_ids, assert_branch_allowed
from app.common.filters.errors import bad_request, not_found
from app.core.ipd_days import day_range, day_start, shift
from app.common.interceptors.response import iso_utc
from app.modules.appointments.repository import appointments_repository as records
from app.modules.ipd_infection.repository import ipd_infection_repository as repo
from app.modules.ipd_infection.service import ipd_infection_rules_service as rules
from app.modules.ipd_infection.entity.ipd_infection_entity import CASES_TABLE, ISOLATION_TABLE


def _engine(request: Request):
    return request.app.state.engine


def _clean(value: str | None) -> str | None:
    return (value or "").strip() or None


def _name(names: dict, user_id) -> str | None:
    return names.get(str(user_id), "Staff") if user_id else None


def load_active_isolation(conn, tenant: str, admission_ids: list[str]) -> dict[str, list[str]]:
    """Precautions in place per admission, for the bed board and the nursing worklist."""
    found: dict[str, list[str]] = {}
    for row in repo.active_precautions(conn, tenant, [str(i) for i in admission_ids]):
        found.setdefault(str(row["admissionId"]), []).append(row["precaution"])
    return found


def _precaution(row: dict, names: dict) -> dict:
    return {
        "id": str(row["id"]), "admissionId": str(row["admissionId"]),
        "precaution": row["precaution"], "guidance": rules.PRECAUTIONS[row["precaution"]],
        "organism": row["organism"], "reason": row["reason"],
        "startedByName": _name(names, row["startedByUserId"]),
        "startedAt": iso_utc(row["startedAt"]),
        "endedByName": _name(names, row["endedByUserId"]), "endedAt": iso_utc(row["endedAt"]),
        "endReason": row["endReason"], "active": row["endedAt"] is None,
    }


def _case(row: dict, names: dict, patient: str, number: str) -> dict:
    other = row["infectionType"] == "Other" and row["otherType"]
    return {
        "id": str(row["id"]), "admissionId": str(row["admissionId"]), "patientName": patient,
        "admissionNumber": number, "infectionType": row["infectionType"],
        "typeLabel": other or rules.INFECTION_TYPES[row["infectionType"]],
        "organism": row["organism"], "onsetDate": str(row["onsetDate"]),
        "stayDay": row["stayDay"], "acquisition": row["acquisition"],
        "wardName": row["wardName"], "bedNumber": row["bedNumber"], "notes": row["notes"],
        "status": row["status"], "reportedByName": _name(names, row["reportedByUserId"]),
        "reportedAt": iso_utc(row["reportedAt"]),
        "reviewedByName": _name(names, row["reviewedByUserId"]),
        "reviewedAt": iso_utc(row["reviewedAt"]), "reviewNote": row["reviewNote"],
    }


def _people(rows: list, *columns: str) -> list:
    return [row[column] for row in rows for column in columns]


def _patient_names(conn, ids) -> dict:
    return {str(p["id"]): p["fullName"] for p in repo.patient_names(conn, [str(i) for i in ids])}


def _patient_name(conn, patient_id) -> str:
    return _patient_names(conn, [patient_id]).get(str(patient_id), "Patient")


def for_admission(request: Request, user: User, admission_id: str) -> dict:
    tenant = user.tenant_id
    with _engine(request).connect() as conn:
        admission = db.admission_in_branch(conn, user, admission_id)
        zone = records.time_zone(conn, tenant)
        precautions = repo.precautions_for_admission(conn, tenant, admission["id"])
        cases = repo.cases_for_admission(conn, tenant, admission["id"])
        names = db.staff_names(conn, [
            *_people(precautions, "startedByUserId", "endedByUserId"),
            *_people(cases, "reportedByUserId", "reviewedByUserId")])
        patient = _patient_name(conn, admission["patientId"])
    history = [_precaution(p, names) for p in precautions]
    return {
        "active": [p for p in history if p["active"]],
        "history": history,
        "cases": [_case(c, names, patient, admission["admissionNumber"]) for c in cases],
        "canChange": admission["status"] == "Active",
        "admissionDate": db.clinic_day(admission["admittedOn"], zone),
        "today": records.zoned_now(zone)[0],
    }


def start_isolation(request: Request, user: User, admission_id: str, dto: dict) -> dict:
    if len(dto["reason"].strip()) < 3:
        raise bad_request("Say why the patient is being isolated.")
    with _engine(request).connect() as conn:
        admission = db.admission_in_branch(conn, user, admission_id)
    with _engine(request).begin() as conn:
        repo.lock_admission(conn, admission["id"])
        status = repo.admission_status(conn, admission["id"])
        if status != "Active":
            raise bad_request("Isolation can only start while the patient is admitted.")
        if repo.open_precaution(conn, user.tenant_id, admission["id"], dto["precaution"]):
            raise db.conflict(f"{dto['precaution']} precautions are already in place.")
        organism = _clean(dto.get("organism"))
        created = repo.insert_precaution(conn, {
            "tenantId": user.tenant_id, "branchId": admission["branchId"],
            "admissionId": admission["id"], "patientId": admission["patientId"],
            "precaution": dto["precaution"], "organism": organism,
            "reason": dto["reason"].strip(), "startedByUserId": user.id,
            "startedAt": db.utc_now()})
        db.audit(conn, request, user, "CREATE", "ipd_isolation_precaution", created,
                 {"admissionId": admission["id"], "precaution": dto["precaution"],
                  "organism": organism})
        row = repo.precaution_by_id(conn, created)
        names = db.staff_names(conn, [user.id])
    return _precaution(row, names)


def _owned(conn, user: User, table: str, record_id: str, missing: str, lock: str = "") -> dict:
    found = repo.owned(conn, user.tenant_id, table, record_id, lock)
    if not found:
        raise not_found(missing)
    return found


def end_isolation(request: Request, user: User, record_id: str, dto: dict) -> dict:
    reason = dto["reason"].strip()
    if len(reason) < 3:
        raise bad_request("Say why isolation is lifted.")
    table, missing = ISOLATION_TABLE, "Isolation record not found"
    with _engine(request).connect() as conn:
        found = _owned(conn, user, table, record_id, missing)
        assert_branch_allowed(conn, user, str(found["branchId"]))
    with _engine(request).begin() as conn:
        repo.lock_admission(conn, found["admissionId"])
        row = _owned(conn, user, table, record_id, missing)
        if row["endedAt"]:
            raise db.conflict("This isolation has already ended.")
        row = repo.end_precaution(conn, record_id, db.utc_now(), user.id, reason)
        db.audit(conn, request, user, "UPDATE", "ipd_isolation_precaution", str(row["id"]),
                 {"active": False, "reason": reason}, {"active": True})
        names = db.staff_names(conn, [row["startedByUserId"], user.id])
    return _precaution(row, names)


def report_case(request: Request, user: User, admission_id: str, dto: dict) -> dict:
    tenant = user.tenant_id
    with _engine(request).connect() as conn:
        admission = db.admission_in_branch(conn, user, admission_id)
        zone = records.time_zone(conn, tenant)
        admitted = db.clinic_day(admission["admittedOn"], zone)
        problem = rules.case_problem(dto, admitted, records.zoned_now(zone)[0])
        if problem:
            raise bad_request(problem)
        stays = repo.bed_stays(conn, tenant, admission["id"])
    onset = dto["onsetDate"]
    index = rules.stay_at_onset(
        [(db.clinic_day(s["allocatedAt"], zone),
          db.clinic_day(s["releasedAt"], zone) if s["releasedAt"] else None) for s in stays], onset)
    stay = stays[index] if index >= 0 else {}
    kind = dto["infectionType"]
    with _engine(request).begin() as conn:
        created = repo.insert_case(conn, {
            "tenantId": tenant, "branchId": admission["branchId"],
            "admissionId": admission["id"], "patientId": admission["patientId"],
            "infectionType": kind,
            "otherType": _clean(dto.get("otherType")) if kind == "Other" else None,
            "organism": _clean(dto.get("organism")), "onsetDate": onset,
            "stayDay": rules.stay_day(admitted, onset),
            "acquisition": rules.acquisition(admitted, onset), "wardId": stay.get("wardId"),
            "wardName": stay.get("wardName"), "bedId": stay.get("bedId"),
            "bedNumber": stay.get("bedNumber"), "notes": _clean(dto.get("notes")),
            "status": "Suspected", "reportedByUserId": user.id, "reportedAt": db.utc_now()})
        row = repo.case_by_id(conn, created)
        db.audit(conn, request, user, "CREATE", "ipd_infection_case", created, {
            "admissionId": admission["id"], "infectionType": kind, "onsetDate": onset,
            "acquisition": row["acquisition"],
            "wardId": str(row["wardId"]) if row["wardId"] else None})
        names = db.staff_names(conn, [user.id])
        patient = _patient_name(conn, admission["patientId"])
    return _case(row, names, patient, admission["admissionNumber"])


def review_case(request: Request, user: User, case_id: str, dto: dict) -> dict:
    table, missing = CASES_TABLE, "Infection case not found"
    with _engine(request).connect() as conn:
        found = _owned(conn, user, table, case_id, missing)
        assert_branch_allowed(conn, user, str(found["branchId"]))
    with _engine(request).begin() as conn:
        row = _owned(conn, user, table, case_id, missing, " FOR UPDATE")
        before = row["status"]
        if before != "Suspected":
            raise db.conflict(f"This case is already {before.lower()}.")
        note = _clean(dto.get("note"))
        if dto["status"] == "Ruled out" and len(note or "") < 3:
            raise bad_request("Say why the case is ruled out.")
        row = repo.review_case(conn, case_id, dto["status"], user.id, db.utc_now(), note)
        db.audit(conn, request, user, "UPDATE", "ipd_infection_case", str(row["id"]),
                 {"status": dto["status"], "note": note}, {"status": before})
    with _engine(request).connect() as conn:
        number = repo.admission_number(conn, row["admissionId"], user.tenant_id)
        names = db.staff_names(conn, [row["reportedByUserId"], row["reviewedByUserId"]])
        patient = _patient_name(conn, row["patientId"])
    return _case(row, names, patient, number or "")


def active_isolation(request: Request, user: User, branch_id: str | None) -> list:
    tenant = user.tenant_id
    with _engine(request).connect() as conn:
        branches = allowed_branch_ids(conn, user, db.active_branch(request), branch_id)
        rows = repo.active_isolation_rows(conn, tenant, branches)
        if not rows:
            return []
        admissions = {str(a["id"]): a for a in repo.isolated_admissions(
            conn, tenant, [str(r["admissionId"]) for r in rows])}
        patients = _patient_names(conn, [a["patientId"] for a in admissions.values()])
        names = db.staff_names(conn, _people(rows, "startedByUserId"))
    found = []
    for row in rows:
        admission = admissions.get(str(row["admissionId"]))
        if admission:
            found.append({
                **_precaution(row, names),
                "patientName": patients.get(str(admission["patientId"]), "Patient"),
                "admissionNumber": admission["admissionNumber"],
                "wardName": admission["wardName"], "bedNumber": admission["bedNumber"]})
    found.sort(key=lambda r: (db.locale_key(r["wardName"] or ""),
                              db.locale_key(r["bedNumber"] or "", numeric=True)))
    return found


def _frame(conn, request: Request, user: User, query: dict) -> dict:
    zone = records.time_zone(conn, user.tenant_id)
    today = records.zoned_now(zone)[0]
    start, end, _ = day_range(query.get("from"), query.get("to"), today)
    branches = allowed_branch_ids(conn, user, db.active_branch(request), query.get("branchId"))
    return {"tenant": user.tenant_id, "branches": branches, "zone": zone, "today": today,
            "from": start, "to": end, "start": day_start(start, zone),
            "end": day_start(shift(end, 1), zone)}


def _patient_days(conn, frame: dict) -> list:
    rows = repo.patient_days(conn, frame)
    found = [{"wardId": str(r["wardId"]) if r["wardId"] else None,
              "wardName": "No ward recorded" if r["wardName"] is None else r["wardName"],
              "patientDays": max(0.0, float(r["days"] or 0))} for r in rows]
    return [w for w in found if w["patientDays"] > 0]


def surveillance(request: Request, user: User, query: dict) -> dict:
    window = query.get("windowDays", 14)
    minimum = query.get("minCases", 3)
    with _engine(request).connect() as conn:
        frame = _frame(conn, request, user, query)
        result = {
            "from": frame["from"], "to": frame["to"], "windowDays": window, "minCases": minimum,
            "totals": {"reported": 0, "suspected": 0, "confirmed": 0, "ruledOut": 0,
                       "hospitalAcquired": 0, "presentOnAdmission": 0, "patientDays": 0,
                       "haiPer1000PatientDays": None},
            "byType": [], "wards": [], "clusters": [], "cases": [],
        }
        if not frame["branches"]:
            return result
        every = repo.cases_in_window(conn, frame, shift(frame["from"], -(window - 1)),
                                     frame["to"])
        inside = [c for c in every if str(c["onsetDate"]) >= frame["from"]]
        days = _patient_days(conn, frame)
        admissions = {str(a["id"]): a for a in repo.admissions_by_ids(
            conn, frame["tenant"], [str(c["admissionId"]) for c in inside])}
        patients = _patient_names(conn, [a["patientId"] for a in admissions.values()])
        names = db.staff_names(conn, _people(inside, "reportedByUserId", "reviewedByUserId"))

    live = [c for c in inside if c["status"] != "Ruled out"]
    acquired = sum(c["acquisition"] == "Hospital" for c in live)
    total_days = rules.round1(sum(w["patientDays"] for w in days))
    cases = []
    for case in inside:
        admission = admissions.get(str(case["admissionId"]))
        cases.append(_case(
            case, names,
            patients.get(str(admission["patientId"]), "Patient") if admission else "Patient",
            admission["admissionNumber"] if admission else ""))
    by_type = []
    for kind, label in rules.INFECTION_TYPES.items():
        of_type = [c for c in live if c["infectionType"] == kind]
        if of_type:
            by_type.append({
                "infectionType": kind, "label": label,
                "hospitalAcquired": sum(c["acquisition"] == "Hospital" for c in of_type),
                "total": len(of_type)})
    status = [c["status"] for c in inside]
    result["totals"] = {
        "reported": len(inside), "suspected": status.count("Suspected"),
        "confirmed": status.count("Confirmed"), "ruledOut": status.count("Ruled out"),
        "hospitalAcquired": acquired, "presentOnAdmission": len(live) - acquired,
        "patientDays": total_days,
        "haiPer1000PatientDays": rules.round1(acquired / total_days * 1000)
        if total_days > 0 else None,
    }
    clusters = [c for c in rules.find_clusters(every, window, minimum, frame["today"])
                if c["lastOnset"] >= frame["from"]]
    return {**result, "byType": by_type, "wards": rules.surveillance_by_ward(inside, days),
            "clusters": clusters, "cases": cases}


def stewardship(request: Request, user: User, query: dict) -> dict:
    with _engine(request).connect() as conn:
        frame = _frame(conn, request, user, query)
        head = {"from": frame["from"], "to": frame["to"],
                "accessTargetPercent": rules.ACCESS_TARGET_PERCENT}
        if not frame["branches"]:
            return {**head, **rules.stewardship_summary([], [])}
        doses = repo.antibiotic_doses(conn, frame)
        days = _patient_days(conn, frame)
    for dose in doses:
        dose["admissionId"] = str(dose["admissionId"])
        dose["wardId"] = str(dose["wardId"]) if dose["wardId"] else None
    return {**head, **rules.stewardship_summary(doses, days)}
