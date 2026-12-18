"""The patient's history around a consultation, the linked procedures and the follow-ups."""

import re
from urllib.parse import quote

from app.common.guards.auth import User
from app.core.branches import branch_filter_ids
from app.common.pipes.pagination import Config
from app.modules.appointments.repository import appointments_repository as db
from app.modules.appointments.repository import appointments_journey_repository as repo
from app.modules.appointments.service import appointments_mapper_service as mapper
from app.modules.appointments.entity.appointments_entity import ACTIVE, age, minutes_of, number
from app.modules.appointments.entity.appointments_journey_entity import (
    AI_SUMMARIES, APPOINTMENTS, DOCTORS, DOCTORS_SOURCE, INVOICES, LAB_ORDERS, NOTES,
    PRESCRIPTIONS, PRESCRIPTIONS_SOURCE, SEEN, SITTINGS, TERMINAL_SITTINGS, WITH_PRESCRIPTION)

# -- sidebar -----------------------------------------------------------------

def _order_key(a: dict):
    return a["appointmentDate"], minutes_of(a["startTime"])


def _kind(a: dict, current: dict) -> str:
    upcoming = a["status"] in ACTIVE and _order_key(a) > _order_key(current)
    return "upcoming_booking" if upcoming else "visit"


def _lab_order_names(conn, tenant_id: str, ids: list[str]) -> dict:
    result: dict = {}
    for row in repo.lab_order_names(conn, tenant_id, ids):
        if (row["name"] or "").strip():
            result.setdefault(row["visit"], []).append(row["name"].strip())
    return result


def _related(conn, tenant_id: str, patient_id: str, exclude: str) -> list[dict]:
    found = repo.related_ids(conn, tenant_id, patient_id, exclude)
    return mapper.load(conn, [r["id"] for r in found])


def sidebar(conn, user: User, appointment_id: str) -> dict:
    current = mapper.find(conn, user.tenant_id, appointment_id)
    related = _related(conn, user.tenant_id, current["patientId"], current["id"])
    everything = [current, *related]
    ids = [a["id"] for a in everything]
    labs = _lab_order_names(conn, user.tenant_id, ids)
    payment = {k: v["invoiceStatus"]
               for k, v in mapper.billing_summaries(conn, user.tenant_id, ids).items()}
    kinds = [(a, _kind(a, current)) for a in related]
    upcoming = sorted((a for a, k in kinds if k == "upcoming_booking"), key=_order_key)
    past = sorted((a for a, k in kinds if k == "visit"), key=_order_key, reverse=True)
    visits = [a for a in everything if a["status"] == "completed"]
    counted = sum(a["status"] in SEEN for a in everything)
    patient = current["patient"]
    item = lambda a, kind: mapper.timeline_item(a, kind, payment.get(a["id"]),
                                                labs.get(a["id"], ()))
    return {
        "patient": {
            "patientId": patient["id"], "patientNumber": patient["patientNumber"],
            "patientName": patient["fullName"], "avatarUrl": patient["avatar"],
            "age": age(patient["dateOfBirth"]), "gender": patient["gender"],
            "bloodGroup": patient["bloodGroup"], "allergies": patient["allergies"] or [],
            "medicalHistory": patient["medicalHistory"] or [],
            "currentMedications": patient["currentMedications"] or [],
            "importantNotes": patient["notes"],
            "lastVisit": max((a["appointmentDate"] for a in visits), default=patient["lastVisit"]),
            "nextBooking": upcoming[0]["appointmentDate"] if upcoming
            else patient["nextAppointment"],
            "totalVisits": counted if counted > 0 else patient["totalVisits"],
        },
        "currentAppointment": item(current, "visit"),
        "timeline": [item(a, "upcoming_booking") for a in upcoming]
        + [item(a, "visit") for a in past],
    }


# -- journey lists -----------------------------------------------------------

def _page(conn, query, config, source, where, params, select="x.id"):
    found, meta, links = repo.page(conn, query, config, select, source, where, params)
    return [str(r["id"]) for r in found], meta, links


def _current(conn, user, appointment_id: str):
    current = mapper.find(conn, user.tenant_id, appointment_id)
    params = {"tenant": user.tenant_id, "patient": current["patientId"], "current": current["id"]}
    where = ['x."tenantId" = :tenant', 'x."patientId" = :patient']
    return current, where, params


def journey_appointments(conn, user, appointment_id: str, query: dict):
    current, where, params = _current(conn, user, appointment_id)
    ids, meta, links = _page(conn, query, APPOINTMENTS, "appointments x",
                             [*where, 'x."deletedAt" IS NULL'], params)
    labs = _lab_order_names(conn, user.tenant_id, ids) if ids else {}
    billing = mapper.billing_summaries(conn, user.tenant_id, ids)
    loaded = mapper.load(conn, ids)
    for a in loaded:  # this list does not join who recorded the vitals
        if a["vitals"]:
            a["vitals"]["recordedByUser"] = None
    data = [mapper.timeline_item(a, _kind(a, current),
                                 (billing.get(a["id"]) or {}).get("invoiceStatus"),
                                 labs.get(a["id"], ()))
            for a in loaded]
    return data, meta, links


def journey_doctors(conn, user, appointment_id: str, query: dict):
    _, _, params = _current(conn, user, appointment_id)
    where = ['x."tenantId" = :tenant', 'x."userType" = \'TENANT\'', 'x."deletedAt" IS NULL',
             'EXISTS (SELECT 1 FROM appointments s WHERE s."tenantId" = :tenant'
             ' AND s."patientId" = :patient AND s."doctorId" = x.id'
             " AND s.status::text IN ('in_consultation', 'completed'))"]
    ids, meta, links = _page(
        conn, query, DOCTORS,
        DOCTORS_SOURCE,
        where, params)
    stats = {}
    if ids:
        stats = {r["doctorId"]: r for r in repo.doctor_stats(conn, params, ids)}
    doctors = db.users(conn, ids)
    data = []
    for doctor_id in ids:
        profile = doctors[doctor_id]["profile"] or {}
        row = stats.get(doctor_id) or {}
        designation = profile.get("designation")
        department = (profile.get("department_ref") or {}).get("name")
        department = profile.get("department") if department is None else department
        branch = (profile.get("branch_ref") or {}).get("name")
        data.append({
            "doctorId": doctor_id, "doctorName": mapper.doctor_name(profile),
            "designation": profile.get("jobRole") if designation is None else designation,
            "specialization": profile.get("specialization"),
            "departments": [v for v in row.get("departments") or [] if v]
            or [v for v in [department] if v],
            "branches": [v for v in row.get("branches") or [] if v]
            or [v for v in [branch] if v],
            "visitCount": row.get("visits", 0),
            "firstVisit": db.local_midnight(row.get("first")),
            "lastVisit": db.local_midnight(row.get("last"))})
    return data, meta, links


_MARKERS = ("[START_CONSULTATION_SYMPTOMS]", "[START_CONSULTATION_ALLERGIES]",
            "[START_CONSULTATION_FOLLOW_UP_NOTES]", "[START_CONSULTATION_EXAMINATION]")


def parse_notes(value) -> tuple[str, list, list, str, str]:
    """(clinical notes, symptoms, allergies, follow-up notes, examination)."""
    value = (value or "").strip()
    found = sorted((value.index(m), m) for m in _MARKERS if m in value)
    if not found:
        return value, [], [], "", ""
    sections = {}
    for position, (index, marker) in enumerate(found):
        end = found[position + 1][0] if position + 1 < len(found) else len(value)
        sections[marker] = value[index + len(marker):end].strip()
    lines = lambda m: [v.strip() for v in sections.get(m, "").split("\n") if v.strip()]
    return (value[:found[0][0]].strip(), lines(_MARKERS[0]), lines(_MARKERS[1]),
            sections.get(_MARKERS[2], ""), sections.get(_MARKERS[3], ""))


def _doctor_note_points(conn, user, ids: list[str]) -> dict:
    points: dict = {}
    if not ids:
        return points
    for note in repo.doctor_notes(conn, user.tenant_id, ids):
        if note["authorUserId"] == user.id or user.id in (note["sharedWithUserIds"] or []):
            points.setdefault(note["appointmentId"], []).extend(
                v.strip() for v in note["items"] or [] if v.strip())
    return points


def journey_notes(conn, user, appointment_id: str, query: dict, exclude_current: bool):
    _, where, params = _current(conn, user, appointment_id)
    where += [
        'x."deletedAt" IS NULL',
        "(NULLIF(BTRIM(regexp_replace(x.notes, '^\\s*Consult type\\:[^•]*(•\\s*)?', '', 'i')), '')"
        ' IS NOT NULL OR NULLIF(BTRIM(pr."additionalNotes"), \'\') IS NOT NULL'
        ' OR NULLIF(BTRIM(pr."generalInstructions"), \'\') IS NOT NULL'
        " OR array_length(pr.diagnosis, 1) > 0)"]
    if exclude_current:
        where.append("x.id <> :current")
    ids, meta, links = _page(conn, query, NOTES, WITH_PRESCRIPTION, where, params)
    points = _doctor_note_points(conn, user, ids)
    data = []
    for a in mapper.load(conn, ids):
        p = a["prescription"] or {}
        clinical, symptoms, allergies, follow_up, examination = parse_notes(
            p.get("additionalNotes"))
        data.append({
            "appointmentId": a["id"], "appointmentDate": a["appointmentDate"],
            "startTime": a["startTime"], "endTime": a["endTime"],
            "doctorName": mapper.name_of(a["doctor"]), "departmentName": a["department"]["name"],
            "chiefComplaint": mapper.chief_complaint(a), "appointmentNotes": a["notes"],
            "clinicalNotes": clinical or None, "symptoms": symptoms, "allergies": allergies,
            "followUpNotes": follow_up or None, "examination": examination or None,
            "diagnosis": p.get("diagnosis") or [],
            "createdAt": p.get("prescribedAt") or p.get("createdAt") or a["createdAt"],
            "signedAt": p.get("prescribedAt"),
            "generalInstructions": (p.get("generalInstructions") or "").strip() or None,
            "doctorNote": points.get(a["id"], [])})
    return data, meta, links


def _label(value: str) -> str:
    value = re.sub(r"([a-z])([A-Z])", r"\1 \2", value)
    value = re.sub(r"\s+", " ", re.sub(r"[_-]+", " ", value)).strip()
    return re.sub(r"\b\w", lambda m: m[0].upper(), value, flags=re.ASCII)


def _summary_values(value) -> list[str]:
    if isinstance(value, str):
        return [value.strip()] if value.strip() else []
    if isinstance(value, bool):
        return ["true" if value else "false"]
    if isinstance(value, (int, float)):
        return [str(number(value))]
    if isinstance(value, list):
        return [v for item in value for v in _summary_values(item)]
    if isinstance(value, dict):
        return [f"{_label(k)}: {v}" for k, item in value.items() for v in _summary_values(item)]
    return []


def journey_ai_summaries(conn, user, appointment_id: str, query: dict):
    _, where, params = _current(conn, user, appointment_id)
    ids, meta, links = _page(conn, query, AI_SUMMARIES, WITH_PRESCRIPTION,
                             [*where, 'x."deletedAt" IS NULL', 'pr."aiState" IS NOT NULL'], params)
    data = []
    for a in mapper.load(conn, ids):
        p = a["prescription"] or {}
        state = mapper.ai_state(p.get("aiState")) or {}
        payload = state.get("reportPayload") or {}
        draft = payload.get("consultationDraft")
        draft = draft if isinstance(draft, dict) else payload
        sections = [{"label": _label(k), "values": _summary_values(v)[:6]}
                    for k, v in draft.items()]
        sections = [s for s in sections if s["values"]][:8]
        preferred = next((s for s in sections if s["label"] in
                          ("Summary", "Clinical Notes", "Chief Complaint")),
                         sections[0] if sections else None)
        suggestions = [" | ".join(filter(None, (s["medication"], s["dosage"], s["frequency"],
                                                s["duration"])))
                       for s in state.get("suggestions", [])]
        data.append({
            "appointmentId": a["id"], "appointmentDate": a["appointmentDate"],
            "startTime": a["startTime"], "endTime": a["endTime"],
            "doctorName": mapper.name_of(a["doctor"]), "departmentName": a["department"]["name"],
            "entryMode": p.get("entryMode") or "ai",
            "reportReady": bool(state.get("reportReady")),
            "reportStep": state.get("reportStep"),
            "summaryText": preferred["values"][0] if preferred else None,
            "sections": sections, "transcript": state.get("transcript", []),
            "suggestions": [s for s in suggestions if s]})
    return data, meta, links


def journey_invoices(conn, user, appointment_id: str, query: dict):
    _, where, params = _current(conn, user, appointment_id)
    ids, meta, links = _page(conn, query, INVOICES, "patient_invoices x",
                             [*where, 'x."deletedAt" IS NULL'], params)
    invoices = db.keyed(conn, "patient_invoices", ids)
    lines = db.grouped(conn, "patient_invoice_items", "invoiceId", ids, ' ORDER BY "sortOrder"')
    payments = db.grouped(conn, "patient_payments", "invoiceId", ids, ' ORDER BY "paidAt"')
    trimmed = lambda v: (v or "").strip() or None
    data = []
    for invoice_id in ids:
        invoice, items = invoices[invoice_id], lines.get(invoice_id, [])
        names = [(i["description"] or "").strip() for i in items]
        data.append({
            **{k: invoice[k] for k in ("id", "invoiceNumber", "invoiceDate", "dueDate", "status",
                                       "currency")},
            **{k: number(invoice[k]) for k in ("total", "amountPaid", "amountDue")},
            "paymentMethod": invoice["paymentMethod"],
            "appointmentId": invoice["appointmentId"],
            "itemNames": [n for n in names if n],
            "lineItems": [{"description": name or "Item", "serviceType": i["serviceType"],
                           "qty": number(i["qty"]), "rate": number(i["rate"]),
                           "amount": number(i["amount"])} for name, i in zip(names, items)],
            **{k: number(invoice[k]) for k in ("subtotal", "discount", "tax")},
            "paidAt": invoice["paidAt"], "waived": bool(invoice["waived"]),
            "waivedReason": trimmed(invoice["waivedReason"]),
            "refundStatus": invoice["refundStatus"], "notes": trimmed(invoice["notes"]),
            "payments": [{"amount": number(p["amount"]), "method": p["method"],
                          "status": p["status"], "paidAt": p["paidAt"],
                          "reference": trimmed(p["transactionReference"]),
                          "note": trimmed(p["notes"])} for p in payments.get(invoice_id, [])]})
    return data, meta, links


def journey_lab_orders(conn, user, appointment_id: str, query: dict):
    _, where, params = _current(conn, user, appointment_id)
    ids, meta, links = _page(conn, query, LAB_ORDERS, "lab_orders x", where, params)
    orders = db.keyed(conn, "lab_orders", ids, deleted=True)
    tests = db.grouped(conn, "lab_order_items", "orderId", ids, " ORDER BY id", soft=False)
    all_tests = [t for found in tests.values() for t in found]
    results = db.grouped(conn, "lab_result_entries", "orderItemId", [t["id"] for t in all_tests],
                         " ORDER BY id", soft=False)
    documents = db.keyed(conn, "patient_documents", [t["externalDocumentId"] for t in all_tests])
    files = db.keyed(conn, "file_manager_files", [d["fileId"] for d in documents.values()])
    doctors = db.users(conn, [o["doctorId"] for o in orders.values()])
    trimmed = lambda v: (v or "").strip() or None

    def report_url(item):
        document = documents.get(item["externalDocumentId"])
        path = (files.get(document["fileId"]) or {}).get("storagePath") if document else None
        if path and path.startswith("/public/uploads/") and "tenantId=" not in path:
            return f"{path}?tenantId={quote(user.tenant_id, safe='')}"
        return path or None

    data = []
    for order_id in ids:
        order = orders[order_id]
        found = [{
            "testName": t["testName"], "shortName": t["shortName"], "status": t["status"],
            "verifiedAt": t["verifiedAt"], "source": t["source"] or "IN_HOUSE",
            "externalLabName": t["externalLabName"], "externalReportUrl": report_url(t),
            "results": [{k: r[k] for k in ("paramName", "value", "unit", "refRange", "flag")}
                        for r in results.get(t["id"], [])]} for t in tests.get(order_id, [])]
        profile = (doctors.get(order["doctorId"]) or {}).get("profile")
        data.append({
            **{k: order[k] for k in ("id", "consultationId", "orderDate", "completedDate",
                                     "deliveredDate", "status", "priority", "paymentStatus")},
            "totalAmount": number(order["totalAmount"]),
            "doctorName": mapper.doctor_name(profile) if profile else None,
            "sampleId": order["sampleId"], "sampleCollectedDate": order["sampleCollectedDate"],
            "reportReadyAt": order["reportReadyAt"],
            "verifiedBy": trimmed(order["verifiedBy"]),
            "clinicalNotes": trimmed(order["clinicalNotes"]),
            "labNotes": trimmed(order["notes"]), "labInstructions": trimmed(order["notes"]),
            "labObservations": trimmed(order["labObservations"]),
            "reportFile": {"url": order["reportFileUrl"],
                           "name": trimmed(order["reportFileName"]) or "Lab report",
                           "uploadedAt": order["reportUploadedAt"]}
            if order["reportFileUrl"] else None,
            "tests": found,
            "reportAvailable": order["status"] in ("Completed", "Delivered")
            or any(t["results"] for t in found)})
    return data, meta, links


def journey_prescriptions(conn, user, appointment_id: str, query: dict, exclude_current: bool):
    _, where, params = _current(conn, user, appointment_id)
    where += [
        'x."deletedAt" IS NULL',
        "(x.\"prescribedAt\" IS NOT NULL OR (a.status::text NOT IN ('cancelled', 'no_show') AND"
        ' (EXISTS (SELECT 1 FROM appointment_prescription_items i WHERE i."prescriptionId" = x.id'
        ' AND i."deletedAt" IS NULL) OR cardinality(x.diagnosis) > 0'
        " OR COALESCE(TRIM(x.advice), '') <> ''"
        " OR COALESCE(TRIM(x.\"additionalNotes\"), '') <> '')))"]
    if exclude_current:
        where.append('x."appointmentId" <> :current')
    source = PRESCRIPTIONS_SOURCE
    # The visit date leads; the requested sort only breaks its ties.
    sort = [s for s in query["sortBy"] or []
            if s[0] in PRESCRIPTIONS.sortable and s[1] in ("ASC", "DESC")]
    sort = sort or [list(s) for s in PRESCRIPTIONS.default_sort]
    lead = [["_date", "DESC"], ["_time", "DESC NULLS LAST"]]
    full = Config(
        columns={**PRESCRIPTIONS.columns, "_date": 'a."appointmentDate"', "_time": 'a."startTime"'},
        sortable=PRESCRIPTIONS.sortable, searchable=PRESCRIPTIONS.searchable,
        default_sort=tuple(map(tuple, lead + sort)), filterable=PRESCRIPTIONS.filterable)
    ids, meta, links = _page(conn, {**query, "sortBy": None}, full, source, where, params)
    meta["sortBy"] = sort
    links = _without_lead(links, lead, sort)
    found = db.keyed(conn, "appointment_prescriptions", ids)
    lines = db.grouped(conn, "appointment_prescription_items", "prescriptionId", ids,
                       ' ORDER BY "sortOrder"')
    visits = db.keyed(conn, "appointments", [p["appointmentId"] for p in found.values()])
    doctors = db.users(conn, [p["doctorId"] for p in found.values()])
    data = []
    for prescription_id in ids:
        p = found[prescription_id]
        data.append({
            "id": p["id"], "appointmentId": p["appointmentId"], "prescribedAt": p["prescribedAt"],
            "visitDate": (visits.get(p["appointmentId"]) or {}).get("appointmentDate"),
            "isSigned": bool(p["prescribedAt"]), "diagnosis": p["diagnosis"] or [],
            "advice": (p["advice"] or "").strip() or None,
            "generalInstructions": (p["generalInstructions"] or "").strip() or None,
            "additionalNotes": p["additionalNotes"],
            "doctorName": mapper.name_of(doctors.get(p["doctorId"])),
            "exercises": mapper.exercises(p["exercises"]),
            "medications": [{k: i[k] for k in ("medication", "type", "dosage", "frequency",
                                               "route", "duration", "instructions")}
                            for i in lines.get(prescription_id, [])]})
    return data, meta, links


def _without_lead(links: dict, lead: list, sort: list) -> dict:
    """The links name the requested sort only."""
    drop = "".join(f"&sortBy={c}:{d}" for c, d in lead)
    drop = quote(drop, safe="&=:")
    return {k: v.replace(drop, "") if v else v for k, v in links.items()}


def journey_procedures(conn, user, appointment_id: str, query: dict):
    _, where, params = _current(conn, user, appointment_id)
    ids, meta, links = _page(conn, query, SITTINGS, "procedure_scheduled_cases x",
                             [*where, 'x."deletedAt" IS NULL'], params)
    sittings = db.keyed(conn, "procedure_scheduled_cases", ids)
    column = lambda key: [s[key] for s in sittings.values()]
    bookings = db.keyed(conn, "procedure_bookings", column("procedureBookingId"))
    packages = db.keyed(conn, "procedure_packages", [b["packageId"] for b in bookings.values()])
    catalog = db.keyed(conn, "procedure_catalog", column("procedureId"))
    departments = db.keyed(conn, "departments", [c["departmentId"] for c in catalog.values()])
    doctors, branches = db.users(conn, column("doctorId")), db.keyed(conn, "branches",
                                                                     column("branchId"))
    rooms = db.keyed(conn, "procedure_rooms", column("roomId"))
    trimmed = lambda v: (v or "").strip() or None
    data = []
    for sitting_id in ids:
        s = sittings[sitting_id]
        booking = bookings.get(s["procedureBookingId"]) or {}
        procedure = catalog.get(s["procedureId"]) or {}
        snapshot = (booking.get("sourceSnapshot") or {}).get("name")
        name = procedure.get("name")
        if name is None:
            name = snapshot if isinstance(snapshot, str) else "Procedure"
        room = (rooms.get(s["roomId"]) or {}).get("name")
        room = s["roomLabel"] if room is None else room
        cost = number(s["totalCost"])
        source = s["sourceAppointmentId"]
        data.append({
            "id": s["id"],
            "appointmentId": booking.get("appointmentId") if source is None else source,
            "bookingType": booking.get("bookingType") or "catalog",
            "displayName": name,
            "packageName": (packages.get(booking.get("packageId")) or {}).get("name"),
            "scheduledDate": s["scheduledDate"], "scheduledTime": s["scheduledTime"],
            "doctorName": mapper.name_of(doctors.get(s["doctorId"])),
            "branchName": (branches.get(s["branchId"]) or {}).get("name") or "",
            "totalCost": cost, "status": s["status"],
            "procedureCode": procedure.get("code"), "category": procedure.get("category"),
            "departmentName": (departments.get(procedure.get("departmentId")) or {}).get("name"),
            "description": trimmed(procedure.get("description")), "roomLabel": room,
            "estimatedDurationMinutes": procedure.get("estimatedDurationMinutes"),
            "actualDurationMinutes": s["actualDurationMinutes"],
            "consentStatus": s["consentStatus"], "anesthesiaType": s["anesthesiaType"],
            **{k: trimmed(s[k]) for k in ("specialInstructions", "procedureNotes", "outcome",
                                          "complications", "postOpNotes")},
            "scheduledCases": [{"id": s["id"], "procedureName": name, "status": s["status"],
                                "scheduledDate": s["scheduledDate"],
                                "scheduledTime": s["scheduledTime"], "roomLabel": room,
                                "totalCost": cost}]})
    return data, meta, links


def procedure_notes(conn, user, patient_id: str) -> list[dict]:
    found = repo.procedure_note_rows(conn, user.tenant_id, patient_id)
    found = [p for p in found
             if p["plannedProcedures"] or (p["procedureInstructions"] or "").strip()]
    doctors = db.users(conn, [p["doctorId"] for p in found])
    return [{"appointmentId": p["appointmentId"], "consultationDate": p["visit_date"],
             "doctorName": mapper.name_of(doctors.get(p["doctorId"])),
             "plannedProcedures": p["plannedProcedures"] or [],
             "procedureInstructions": p["procedureInstructions"]} for p in found]


def appointment_procedure_notes(conn, user, appointment_id: str) -> list[dict]:
    return procedure_notes(conn, user,
                           mapper.find(conn, user.tenant_id, appointment_id)["patientId"])


# -- linked procedures -------------------------------------------------------

def _cases(conn, where: str, params: dict) -> list[dict]:
    found = repo.scheduled_cases(conn, where, params)
    _relate(conn, found)
    return found


def _relate(conn, items: list[dict]) -> None:
    column = lambda key: [i.get(key) for i in items]
    catalog = db.keyed(conn, "procedure_catalog", column("procedureId"))
    departments = db.keyed(conn, "departments", [c["departmentId"] for c in catalog.values()])
    patients = db.keyed(conn, "patients", column("patientId"))
    doctors = db.users(conn, column("doctorId"))
    branches = db.keyed(conn, "branches", column("branchId"))
    rooms = db.keyed(conn, "procedure_rooms", column("roomId"))
    packages = db.keyed(conn, "procedure_packages", column("packageId"))
    for item in items:
        procedure = catalog.get(item.get("procedureId"))
        item["procedure"] = procedure
        item["procedure_department"] = (
            departments.get(procedure["departmentId"]) or {}).get("name") if procedure else None
        item["patient_name"] = (patients.get(item["patientId"]) or {}).get("fullName") or ""
        item["doctor_name"] = mapper.name_of(doctors.get(item["doctorId"]))
        item["branch_name"] = (branches.get(item["branchId"]) or {}).get("name") or ""
        item["room"] = rooms.get(item.get("roomId"))
        item["package"] = packages.get(item.get("packageId"))


def _linked(source: dict, **values) -> dict:
    """One row of the linked-procedure list, in the response's key order."""
    return {
        "scheduledCaseId": None, "sourceAppointmentId": None, "procedureBookingId": None,
        "packageItemIndex": None, "bookingType": None, "packageId": None, "packageName": None,
        "isDeferredBooking": False, "procedureId": None, "procedureCode": "",
        "procedureName": "", "departmentName": None, "patientId": source["patientId"],
        "patientName": source["patient_name"], "doctorId": source["doctorId"],
        "doctorName": source["doctor_name"], "branchId": source["branchId"],
        "branchName": source["branch_name"], "roomId": None, "roomLabel": None,
        "scheduledDate": source["scheduledDate"], "scheduledTime": source["scheduledTime"],
        "status": "Scheduled", "consentStatus": "Pending", "anesthesiaType": "None",
        "anesthesiologist": None, "specialInstructions": None,
        "createdAt": source["createdAt"], "updatedAt": source["updatedAt"], **values,
    }


def _case_row(case: dict) -> dict:
    procedure = case["procedure"] or {}
    room = (case["room"] or {}).get("name")
    return _linked(
        case, scheduledCaseId=case["id"],
        **{k: case[k] for k in ("sourceAppointmentId", "procedureBookingId", "packageItemIndex",
                                "procedureId", "roomId", "status", "consentStatus",
                                "anesthesiaType", "anesthesiologist", "specialInstructions")},
        procedureCode=procedure.get("code") or "", procedureName=procedure.get("name") or "",
        departmentName=case["procedure_department"],
        roomLabel=case["roomLabel"] if room is None else room)


def _booking_rows(booking: dict, excluded: set) -> list[dict]:
    snapshot = booking["sourceSnapshot"] or {}
    included = snapshot.get("procedures")
    package = booking["package"] or {}
    first = lambda *values: next((v for v in values if v is not None), None)
    common = {"sourceAppointmentId": booking["appointmentId"],
              "procedureBookingId": booking["id"], "bookingType": booking["bookingType"],
              "packageId": booking["packageId"], "isDeferredBooking": True}
    is_package = booking["bookingType"] == "package"
    if is_package and isinstance(included, list) and included:
        result, index = [], 0
        for procedure in included:
            for _ in range(max(1, int(number(procedure.get("count", 1)) or 0))):
                index += 1
                if index not in excluded:
                    result.append(_linked(
                        booking, **common, packageItemIndex=index,
                        packageName=first(package.get("name"), snapshot.get("name")),
                        procedureId=procedure.get("procedureId"),
                        procedureCode=first(procedure.get("procedureCode"), ""),
                        procedureName=first(procedure.get("procedureName"), "Procedure pending"),
                        departmentName=snapshot.get("departmentName")))
        return result
    procedure = booking["procedure"] or {}
    owner = package if is_package else procedure
    fallback = "Procedure package" if is_package else "Procedure pending"
    return [_linked(
        booking, **common, packageName=package.get("name"), procedureId=booking["procedureId"],
        procedureCode=first(owner.get("code"), snapshot.get("code"), ""),
        procedureName=first(owner.get("name"), snapshot.get("name"), fallback),
        departmentName=first(booking["procedure_department"], snapshot.get("departmentName")))]


def procedures(conn, user, appointment_id: str) -> list[dict]:
    mapper.find(conn, user.tenant_id, appointment_id)
    params = {"tenant": user.tenant_id, "id": appointment_id}
    cases = _cases(conn, '"sourceAppointmentId" = :id', params)
    package_items: dict = {}
    scheduled = set()
    for case in cases:
        booking_id = case["procedureBookingId"]
        if not booking_id:
            continue
        if case["packageItemIndex"] is not None:
            package_items.setdefault(booking_id, set()).add(case["packageItemIndex"])
        else:
            scheduled.add(booking_id)
    bookings = repo.procedure_bookings(conn, params)
    _relate(conn, bookings)
    return [row for b in bookings if b["id"] not in scheduled
            for row in _booking_rows(b, package_items.get(b["id"], set()))
            ] + [_case_row(c) for c in cases]


def carried_forward(conn, user, appointment_id: str) -> list[dict]:
    appointment = mapper.find(conn, user.tenant_id, appointment_id)
    cases = _cases(conn, '"patientId" = :patient AND status::text NOT IN :done',
                   {"tenant": user.tenant_id, "patient": appointment["patientId"],
                    "done": list(TERMINAL_SITTINGS)})
    return [_case_row(c) for c in cases if c["sourceAppointmentId"] != appointment["id"]]


# -- follow-ups --------------------------------------------------------------

def follow_ups(conn, user, active_branch: str | None) -> list[dict]:
    branches = branch_filter_ids(conn, user, active_branch)
    if branches is not None and not branches:
        return []
    params: dict = {"tenant": user.tenant_id}
    scoped = ""
    if branches:
        params["branches"] = branches
        scoped = ' AND a."branchId" IN :branches'
    found = repo.follow_up_prescriptions(conn, scoped, params)
    ids = [p["appointmentId"] for p in found]
    ids += [p["followUpAppointmentId"] for p in found if p["followUpAppointmentId"]]
    live = db.keyed(conn, "appointments", ids)
    visits = {a["id"]: a for a in mapper.load(conn, list(live))}
    return [mapper.follow_up_item(visits[p["appointmentId"]],
                                  visits.get(p["followUpAppointmentId"]), p)
            for p in found if visits[p["appointmentId"]]["patient"]]
