"""Port of ipd-clinical.service.ts."""

from fastapi import Request

from app.common.guards.auth import User
from app.common.filters.errors import ApiError, bad_request, not_found
from app.modules.ipd_beds.service import ipd_beds_common_service as common
from app.modules.ipd_beds.service import ipd_beds_people_service as people
from app.modules.ipd_clinical.repository import ipd_clinical_repository as repo
from app.modules.ipd_clinical.service import ipd_clinical_chart_service as chart
from app.modules.ipd_clinical.service import ipd_clinical_vitals_service as vitals
from app.modules.ipd_clinical.entity.ipd_clinical_entity import CLOSED, EARLY_GIVE, WARD_CHART_HORIZON
from app.modules.ipd_clinical.service.ipd_clinical_drafts_service import claim_ai_draft


def _number(value):
    return None if value is None else common.plain_number(value)


def _js_text(dto: dict, key: str) -> str | None:
    """String(value) of a property that was sent. A JSON null becomes the text "null",
    which the numeric column refuses, as in NestJS."""
    if key not in dto:
        return None
    return "null" if dto[key] is None else str(common.plain_number(dto[key]))


def _name(conn, user_id: str) -> str:
    return people.names(conn, [user_id])[str(user_id)]


# -- Vitals --

def _vital_dto(row: dict, name: str) -> dict:
    news = vitals.compute_news(
        row["respiratoryRate"], row["spo2"], row["onOxygen"], row["systolic"], row["pulse"],
        row["consciousness"], row["temperature"])
    return {
        "id": row["id"], "admissionId": row["admissionId"], "patientId": row["patientId"],
        **chart.placed(row),
        "recordedAt": common.iso(row["recordedAt"]), "recordedByName": name,
        "bp": vitals.format_bp(row["systolic"], row["diastolic"]), "pulse": row["pulse"],
        "temperature": _number(row["temperature"]), "spo2": row["spo2"],
        "respiratoryRate": row["respiratoryRate"], "painScore": row["painScore"],
        "weightKg": _number(row["weightKg"]), "bloodSugar": _number(row["bloodSugar"]),
        "notes": row["notes"], "consciousness": row["consciousness"],
        "onOxygen": row["onOxygen"], "oxygenFlowLpm": _number(row["oxygenFlowLpm"]),
        "glucoseType": row["glucoseType"], "newsScore": row["newsScore"],
        "newsBand": row["newsBand"],
        "newsAdvice": news["advice"] if row["newsBand"] else None,
        "newsMissing": news["missing"],
    }


def list_vitals(request: Request, user: User, admission_id, limit) -> list[dict]:
    with request.app.state.engine.connect() as conn:
        records = chart.list_rows(
            conn, request, user, "ipd_vital_records", admission_id, 't."recordedAt" DESC',
            common.clamp_limit(limit, 200, 1000))
        names = people.names(conn, [r["recordedByUserId"] for r in records])
        return [_vital_dto(r, names[r["recordedByUserId"]]) for r in records]


def record_vitals(request: Request, user: User, admission_id: str, dto: dict) -> dict:
    problem = vitals.record_problem(dto)
    if problem:
        raise bad_request(problem)
    with request.app.state.engine.begin() as conn:
        admission = chart.writable_admission(conn, request, user, admission_id, CLOSED)
        news = vitals.compute_news(
            dto.get("respiratoryRate"), dto.get("spo2"), dto.get("onOxygen"), dto.get("systolic"),
            dto.get("pulse"), dto.get("consciousness"), dto.get("temperature"))
        integers = ("systolic", "diastolic", "pulse", "spo2", "respiratoryRate", "painScore")
        on_oxygen = dto.get("onOxygen")
        row = repo.insert_vital_record(conn, {
            "tenantId": user.tenant_id, "branchId": admission["branchId"],
            "admissionId": admission["id"], "patientId": admission["patientId"],
            "recordedByUserId": user.id, "recordedAt": common.now(),
            **{k: None if dto.get(k) is None else int(dto[k]) for k in integers},
            "temperature": _js_text(dto, "temperature"),
            "weightKg": _js_text(dto, "weightKg"),
            "bloodSugar": _js_text(dto, "bloodSugar"),
            "notes": dto.get("notes"), "consciousness": dto.get("consciousness"),
            "onOxygen": False if on_oxygen is None else on_oxygen,
            "oxygenFlowLpm": _js_text(dto, "oxygenFlowLpm") if on_oxygen else None,
            "glucoseType": dto.get("glucoseType") if "bloodSugar" in dto else None,
            "newsScore": news["score"], "newsBand": news["band"]})
        common.audit(conn, request, user, "CREATE", "ipd_vital_record", row["id"], new={
            "admissionId": row["admissionId"], "recordedAt": common.iso(row["recordedAt"]),
            "newsScore": row["newsScore"], "newsBand": row["newsBand"]})
        placed = {k: admission[k] for k in chart.PLACED}
        return _vital_dto({**row, **placed}, _name(conn, user.id))


# -- Medications (MAR) --

def _mar_dto(row: dict, names: dict) -> dict:
    given, checked = row["administeredByUserId"], row["secondCheckedByUserId"]
    amount = row["doseAmount"]
    return {
        "id": row["id"], "admissionId": row["admissionId"], "patientId": row["patientId"],
        **chart.placed(row),
        "medicationName": row["medicationName"], "route": row["route"],
        "scheduledAt": common.iso(row["scheduledAt"]), "status": row["status"],
        "administeredByName": names.get(given) if given else None,
        "administeredAt": common.iso(row["administeredAt"]), "notes": row["notes"],
        "createdAt": common.iso(row["createdAt"]), "orderId": row["orderId"],
        "dose": f"{common.plain_number(amount)} {row['doseUnit']}"
        if amount is not None and row["doseUnit"] else None,
        "reasonCode": row["reasonCode"], "isPrn": row["isPrn"],
        "isHighAlert": row["isHighAlert"],
        "secondCheckedByName": names.get(checked) if checked else None,
        "secondCheckedAt": common.iso(row["secondCheckedAt"]),
    }


def list_medications(request: Request, user: User, admission_id, status, limit) -> list[dict]:
    extra, params = [], {}
    if not admission_id and not status:
        # Ward-wide this is a working list, not every dose scheduled days ahead.
        extra.append("(t.status <> 'Pending' OR t.\"scheduledAt\" <= :horizon)")
        params["horizon"] = (common.now() + WARD_CHART_HORIZON).replace(microsecond=0)
    if status:
        extra.append("t.status = :status")
        params["status"] = status
    else:
        # Doses cancelled by a held or stopped order are history, not work.
        extra.append("t.status <> 'Cancelled'")
    with request.app.state.engine.connect() as conn:
        records = chart.list_rows(
            conn, request, user, "ipd_medication_administrations", admission_id,
            't."scheduledAt" DESC', common.clamp_limit(limit, 500, 2000), tuple(extra), **params)
        names = people.names(conn, [r[k] for r in records
                                    for k in ("administeredByUserId", "secondCheckedByUserId")])
        return [_mar_dto(r, names) for r in records]


def _dose(conn, request: Request, user: User, dose_id: str) -> dict:
    """Locked, so two nurses charting one dose cannot both succeed."""
    where = ["t.id = :id", 't."tenantId" = :tenant', 't."deletedAt" IS NULL']
    params = {"id": dose_id, "tenant": user.tenant_id}
    common.branch_condition(conn, request, user, 't."branchId"', where, params)
    row = repo.lock_dose(conn, where, params)
    if not row:
        raise not_found("Medication record not found")
    if row["admission_status"] != "Active":
        raise common.conflict(CLOSED)
    return row


def _reason_problem(dto: dict) -> str | None:
    """marReasonProblem: a dose not given needs a reason."""
    if dto["status"] == "Administered":
        return None
    if not dto.get("reasonCode"):
        return "Choose a reason"
    if dto["reasonCode"] == "OTHER" and not common.trimmed(dto.get("notes")):
        return "Describe the reason"
    return None


def administer(request: Request, user: User, dose_id: str, dto: dict) -> dict:
    problem = _reason_problem(dto)
    if problem:
        raise ApiError(422, problem)
    with request.app.state.engine.begin() as conn:
        record = _dose(conn, request, user, dose_id)
        if record["status"] != "Pending":
            raise common.conflict("This dose has already been charted")
        given = dto["status"] == "Administered"
        if (given and not record["isPrn"]
                and record["scheduledAt"] > common.now() + EARLY_GIVE):
            raise common.conflict("This dose is not due yet. It can be given from an hour before"
                                  " its scheduled time.")
        if given and record["isHighAlert"]:
            if not record["secondCheckedByUserId"]:
                raise common.conflict("This is a high-alert medicine. A second nurse must check it"
                                      " before it is given.")
            if record["secondCheckedByUserId"] == user.id:
                raise common.conflict("The second check must be by a different nurse than the one"
                                      " giving the dose.")
        now = common.now()
        reason = None if given else dto.get("reasonCode")
        saved = repo.update_dose(conn, record, {
            "status": dto["status"], "administeredByUserId": user.id, "administeredAt": now,
            "notes": common.trimmed(dto.get("notes")) or record["notes"], "reasonCode": reason})
        common.audit(conn, request, user, "STATUS_CHANGE", "ipd_medication_dose", record["id"],
                     old={"status": "Pending"}, new={
                         "status": dto["status"], "reasonCode": reason,
                         "admissionId": record["admissionId"], "orderId": record["orderId"],
                         "medicationName": record["medicationName"],
                         "administeredAt": common.iso(now),
                         "secondCheckedByUserId": record["secondCheckedByUserId"]})
        names = people.names(conn, [user.id, record["secondCheckedByUserId"]])
        return _mar_dto({**record, **saved}, names)


def second_check(request: Request, user: User, dose_id: str) -> dict:
    with request.app.state.engine.begin() as conn:
        record = _dose(conn, request, user, dose_id)
        if not record["isHighAlert"]:
            raise common.conflict("This dose does not need a second check")
        if record["status"] != "Pending":
            raise common.conflict("This dose has already been charted")
        if record["secondCheckedByUserId"]:
            raise common.conflict("This dose has already been checked")
        saved = repo.update_dose(conn, record, {
            "secondCheckedByUserId": user.id, "secondCheckedAt": common.now()})
        common.audit(conn, request, user, "UPDATE", "ipd_medication_dose", record["id"], new={
            "secondCheck": True, "admissionId": record["admissionId"],
            "medicationName": record["medicationName"]})
        names = people.names(conn, [record["administeredByUserId"], user.id])
        return _mar_dto({**record, **saved}, names)


# -- Nursing notes --

def note_dto(row: dict, name: str, acknowledged_by: str | None) -> dict:
    return {
        "id": row["id"], "admissionId": row["admissionId"], "patientId": row["patientId"],
        **chart.placed(row),
        "nurseName": name, "category": row["category"], "priority": row["priority"],
        "note": row["note"], "recordedAt": common.iso(row["recordedAt"]),
        "acknowledgedByName": acknowledged_by,
        "acknowledgedAt": common.iso(row["acknowledgedAt"]),
    }


def list_notes(request: Request, user: User, admission_id, limit) -> list[dict]:
    with request.app.state.engine.connect() as conn:
        notes = chart.list_rows(
            conn, request, user, "ipd_nursing_notes", admission_id, 't."recordedAt" DESC',
            common.clamp_limit(limit, 200, 1000))
        names = people.names(conn, [n[k] for n in notes
                                    for k in ("nurseUserId", "acknowledgedByUserId")])
        return [note_dto(n, names[n["nurseUserId"]],
                         names.get(n["acknowledgedByUserId"])
                         if n["acknowledgedByUserId"] else None) for n in notes]


def create_note(request: Request, user: User, admission_id: str, dto: dict) -> dict:
    with request.app.state.engine.begin() as conn:
        admission = chart.writable_admission(conn, request, user, admission_id, CLOSED)
        draft_id = claim_ai_draft(conn, user, dto.get("aiDraftId"), admission["id"],
                                  ("ipd_nursing_note",))
        row = repo.insert_nursing_note(conn, {
            "tenantId": user.tenant_id, "branchId": admission["branchId"],
            "admissionId": admission["id"], "patientId": admission["patientId"],
            "nurseUserId": user.id, "category": dto["category"],
            "priority": dto.get("priority") or "Normal", "note": dto["note"],
            "recordedAt": common.now(), "entryMode": "ai" if draft_id else "manual",
            "aiDraftId": draft_id})
        common.audit(conn, request, user, "CREATE", "ipd_nursing_note", row["id"], new={
            k: row[k] for k in ("admissionId", "category", "priority")})
        placed = {k: admission[k] for k in chart.PLACED}
        return note_dto({**row, **placed}, _name(conn, user.id), None)
