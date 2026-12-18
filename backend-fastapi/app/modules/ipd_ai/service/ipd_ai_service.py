"""Turns a dictation into a draft for a clinician to review. Port of ipd-ai-scribe.service.ts.

It never writes to the chart.
"""

import json
import uuid
from datetime import datetime

from fastapi import Request

from app.core import ipd_second as db
from app.common.guards.auth import User
from app.common.filters.errors import ApiError, bad_request, forbidden, not_found
from app.common.guards.permissions import assert_permission
from app.common.interceptors.response import iso_utc
from app.modules.ai_usage.service import ai_usage_service as ai_usage
from app.modules.ipd_ai.entity import ipd_ai_prompts_entity as prompts
from app.modules.ipd_ai.repository import ipd_ai_repository as repo
from app.modules.ipd_ai.service import ipd_ai_medicines_service as medicines
from app.modules.ipd_ai.service import ipd_ai_parsing_service as parsing
from app.modules.ipd_ai.service import ipd_ai_providers_service as providers
from app.modules.ipd_ai.dto.ipd_ai_dto import audio_type, checked_audio  # noqa: F401
from app.modules.ipd_ai.entity.ipd_ai_entity import (  # noqa: F401
    FEATURES, MAX_AUDIO_BYTES, SCOPES, WRITE_PERMISSION)
from app.modules.ipd_discharge.service import ipd_discharge_service as discharge


def _engine(request: Request):
    return request.app.state.engine


def _admission(conn, request: Request, user: User, admission_id: str,
               active: bool = False) -> dict:
    found = db.admission(conn, request, user, admission_id)
    if active and found["status"] != "Active":
        raise db.conflict("This admission is closed. Its record is final.")
    return found


def _feature_on(engine, tenant: str) -> bool:
    """A settings lookup must never be the reason clinical AI stops working."""
    try:
        with engine.begin() as conn:
            row = repo.find_feature_toggles(conn, tenant)
            if row:
                return (row["featureToggles"] or {}).get("ipd_scribe") is not False
            repo.insert_default_settings(conn, {
                "tenantId": tenant, "enabled": True, "dataScopes": dict.fromkeys(SCOPES, True),
                "featureToggles": dict.fromkeys(FEATURES, True)})
        return True
    except Exception:
        return True


def _day_of_stay(admitted: datetime) -> int:
    return max(0, int((db.utc_now() - admitted).total_seconds() // 86400)) + 1


def _prompt_context(conn, tenant: str, admission: dict) -> dict:
    aid = admission["id"]
    meds = repo.find_prompt_medicines(conn, tenant, aid)
    vitals = repo.latest_vitals(conn, tenant, aid)
    notes = repo.recent_signed_notes(conn, tenant, aid)
    facts = repo.ward_and_allergies(conn, aid)
    latest = None
    if vitals:
        parts = []
        if vitals["systolic"] is not None and vitals["diastolic"] is not None:
            parts.append(f"BP {vitals['systolic']}/{vitals['diastolic']}")
        if vitals["pulse"] is not None:
            parts.append(f"pulse {vitals['pulse']}")
        if vitals["temperature"] is not None:
            parts.append(f"temp {vitals['temperature']}")
        if vitals["respiratoryRate"]:
            parts.append(f"RR {vitals['respiratoryRate']}")
        latest = ", ".join(parts)
    recent = [" / ".join(filter(None, (n["assessment"], n["plan"])))[:300] for n in notes]
    return {
        "admissionNumber": admission["admissionNumber"],
        "dayOfStay": _day_of_stay(admission["admittedOn"]), "ward": facts["ward"] or "",
        "provisionalDiagnosis": admission["provisionalDiagnosis"] or "",
        "allergies": [a for a in facts["allergies"] or [] if a],
        "activeMedicines": [f"{m['medicineName']} {db.num(m['doseAmount'])} {m['doseUnit']}"
                            f" {m['frequency']}" for m in meds],
        "latestVitals": latest, "recentNotes": [r for r in recent if r]}


def _discharge_basis(request: Request, user: User, admission_id: str) -> str:
    basis = discharge.draft(request, user, admission_id)
    taken = "; ".join(f"{m['name']} {m['dose']} {m['route']} {m['frequency']}".strip()
                      for m in basis["dischargeMedications"])
    return "\n".join([
        f"Diagnosis on the chart: {basis['finalDiagnosis'] or 'not recorded'}",
        f"Course from signed notes: {basis['hospitalCourse'][:1500] or 'none'}",
        f"Active medicines: {taken or 'none'}"])


def _medicine_line(conn, tenant: str, line: dict, admission: dict, warnings: list) -> dict:
    candidates = {}
    for term in medicines.search_terms(line["spokenName"]):
        for found in medicines.search(conn, tenant, term):
            candidates[found["id"]] = found
    match = medicines.match(line["spokenName"], line["strength"], list(candidates.values()))
    unit = parsing.dose_unit(line["doseUnit"])
    route = parsing.route(line["route"])
    frequency = parsing.frequency(line["frequency"])
    problems = []
    if match["status"] == "unmatched":
        problems.append("Not found in the pharmacy master. Choose the medicine yourself.")
    elif match["status"] == "ambiguous":
        problems.append("More than one medicine fits. Choose the right one.")
    if line["doseAmount"] is None:
        problems.append("Dose not given")
    if not unit:
        problems.append(f'Dose unit "{line["doseUnit"]}" not understood' if line["doseUnit"]
                        else "Dose unit not given")
    if not route:
        problems.append(f'Route "{line["route"]}" not understood' if line["route"]
                        else "Route not given")
    if not frequency:
        problems.append(f'Frequency "{line["frequency"]}" not understood' if line["frequency"]
                        else "Frequency not given")
    if frequency == "PRN" and not line["prnIndication"]:
        problems.append("An as-needed order needs a reason for giving it")
    if line["unclear"]:
        problems.append("The audio for this line was unclear. Check it.")

    safety, name = None, line["spokenName"]
    if match["medicineId"]:
        safety = medicines.safety(conn, tenant, admission, match["medicineId"])
        warnings += [f'{name}: possible conflict with the allergy "{a["allergy"]}"'
                     for a in safety["allergies"]]
        warnings += [f"{name}: already ordered ({d['medicineName']})"
                     for d in safety["duplicates"]]
        warnings += [f"{name}: {i['severity']} interaction with {i['withMedicine']}"
                     for i in safety["interactions"]]
        if safety["isHighAlert"]:
            warnings.append(f"{name} is a high-alert medicine and will need a second check")
    return {
        "spokenName": name, "strength": line["strength"], "unclear": line["unclear"],
        "order": {"doseAmount": line["doseAmount"], "doseUnit": unit, "route": route,
                  "frequency": frequency, "durationDays": line["durationDays"],
                  "prnIndication": line["prnIndication"], "instructions": line["instructions"]},
        "match": match, "safety": safety, "problems": problems}


def _tests(conn, tenant: str, name: str) -> list[dict]:
    """The first three lab tests whose name or short name holds the words."""
    term = name.strip()
    if len(term) < 2:
        return []
    like = "%" + term.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%"
    found = repo.find_lab_tests(conn, tenant, like)
    return [{"id": str(r["id"]), "name": r["name"]} for r in found]


def _result(conn, tenant: str, use_case: str, parsed: dict, admission: dict) -> dict:
    if use_case in (prompts.NURSING_NOTE, prompts.HANDOVER):
        return {**parsed, "warnings": []}
    if use_case == prompts.DISCHARGE:
        warnings = [] if parsed["conditionAtDischarge"] \
            else ["The condition at discharge was not dictated."]
        return {**parsed, "warnings": warnings}
    warnings: list[str] = []
    lines = [_medicine_line(conn, tenant, line, admission, warnings)
             for line in parsed["medicines"]]
    investigations = [{"name": t["name"], "note": t["note"],
                       "candidates": _tests(conn, tenant, t["name"])}
                      for t in parsed["investigations"]]
    return {**({"note": parsed["note"]} if "note" in parsed else {}), "medicines": lines,
            "instructions": parsed["instructions"], "investigations": investigations,
            "warnings": list(dict.fromkeys(warnings)), "useCase": use_case}


def _user_name(conn, user_id: str) -> str:
    return db.staff_names(conn, [user_id])[str(user_id)]


def _dto(row: dict, name: str) -> dict:
    return {"id": str(row["id"]), "admissionId": str(row["admissionId"]),
            "useCase": row["useCase"], "status": row["status"], "transcript": row["transcript"],
            "result": row["result"], "createdAt": iso_utc(row["createdAt"]),
            "createdByName": name}


def process(request: Request, user: User, admission_id: str, use_case: str,
            file: tuple | None, multipart: bool) -> dict:
    engine, tenant = _engine(request), user.tenant_id
    if use_case not in WRITE_PERMISSION:
        raise not_found("Unknown AI scribe use case")
    if not _feature_on(engine, tenant):
        raise bad_request("The IPD AI scribe is switched off for this clinic in Administration"
                          " → AI Reporting.")
    with engine.connect() as conn:
        assert_permission(conn, user.id, user.type, WRITE_PERMISSION[use_case], tenant)
        admission = _admission(conn, request, user, admission_id, active=True)
    totals = ai_usage.summary(engine, {}, tenant, True)["totals"]
    if totals["aiCreditsIncluded"] > 0 and totals["remainingCredits"] <= 0:
        raise forbidden("This clinic has used all of its AI credits for the period.")

    audio, mime = checked_audio(file, multipart)
    usage = {"requestId": request.headers.get("x-request-id"), "admissionId": admission["id"],
             "patientId": admission["patientId"], "fileMimeType": mime,
             "fileSizeBytes": len(audio)}
    with engine.connect() as conn:
        settings = providers.config(conn)
    transcript, heard_by = providers.transcribe(engine, user, settings, audio, use_case, usage)
    with engine.connect() as conn:
        context = _prompt_context(conn, tenant, admission)
    if use_case == prompts.DISCHARGE:
        context["chartBasis"] = _discharge_basis(request, user, admission["id"])
    reply, structured_by = providers.structure(
        engine, user, settings, prompts.structuring(use_case, transcript, context), use_case,
        usage)
    try:
        parsed = parsing.parse(use_case, parsing.extract_json(reply))
    except parsing.Unreadable:
        raise ApiError(502, "The AI answer could not be read. Record it again.") from None

    with engine.begin() as conn:
        result = _result(conn, tenant, use_case, parsed, admission)
        draft_id, now = str(uuid.uuid4()), db.utc_now()
        repo.insert_draft(conn, {
            "id": draft_id, "tenantId": tenant, "branchId": admission["branchId"],
            "admissionId": admission["id"], "patientId": admission["patientId"],
            "useCase": use_case, "status": "Draft", "transcript": transcript,
            "result": json.loads(json.dumps(result)), "transcriptionModel": heard_by,
            "structuringModel": structured_by, "createdByUserId": user.id, "createdAt": now})
        # Ids and counts only: the transcript and the draft are clinical text.
        count = len(result["medicines"]) if isinstance(result.get("medicines"), list) else 0
        db.audit(conn, request, user, "CREATE", "ipd_ai_draft", draft_id, {
            "admissionId": admission["id"], "useCase": use_case, "medicineLines": count})
        row = {"id": draft_id, "admissionId": admission["id"], "useCase": use_case,
               "status": "Draft", "transcript": transcript, "result": result, "createdAt": now}
        return _dto(row, _user_name(conn, user.id))


def list_drafts(request: Request, user: User, admission_id: str) -> list[dict]:
    with _engine(request).connect() as conn:
        admission = _admission(conn, request, user, admission_id)
        found = repo.find_drafts(conn, user.tenant_id, admission["id"], user.id)
        name = _user_name(conn, user.id)
    return [_dto(row, name) for row in found]


def _draft(conn, request: Request, user: User, draft_id: str, lock: str = "") -> dict:
    """The caller's own draft, on an admission in their branch scope."""
    found = repo.find_draft(conn, user.tenant_id, draft_id, lock)
    if not found:
        raise not_found("AI draft not found")
    _admission(conn, request, user, str(found["admissionId"]))
    if str(found["createdByUserId"]) != str(user.id):
        raise not_found("AI draft not found")
    return found


def get(request: Request, user: User, draft_id: str) -> dict:
    with _engine(request).connect() as conn:
        row = _draft(conn, request, user, draft_id)
        return _dto(row, _user_name(conn, str(row["createdByUserId"])))


def discard(request: Request, user: User, draft_id: str) -> dict:
    with _engine(request).begin() as conn:
        row = _draft(conn, request, user, draft_id, " FOR UPDATE")
        if row["status"] != "Draft":
            raise db.conflict(f"That draft is already {row['status'].lower()}")
        repo.save_draft(conn, row, {
            "status": "Discarded", "resolvedByUserId": user.id, "resolvedAt": db.utc_now()})
        db.audit(conn, request, user, "UPDATE", "ipd_ai_draft", str(row["id"]),
                 {"status": "Discarded"})
        return _dto({**row, "status": "Discarded"},
                    _user_name(conn, str(row["createdByUserId"])))
