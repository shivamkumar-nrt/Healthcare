"""The patient's own downloads. Page contents are plain text (pdfkit is not ported); the
refusals, headers and file names are NestJS's."""

from sqlalchemy.engine import Engine

from app.core import clock, pdf
from app.common.guards.auth import is_uuid
from app.common.filters.errors import ApiError, not_found
from app.modules.consultation_summary.service import consultation_summary_pdf_service as consultation
from app.modules.lab.service import lab_catalogue_service as catalogue
from app.modules.lab.service import lab_report_pdf_service as report_pdf
from app.modules.patient_portal_documents.service.patient_portal_documents_service import clinic_ids
from app.modules.patient_portal_prescriptions.repository import patient_portal_prescriptions_repository as repo
from app.modules.patient_portal_prescriptions.service import patient_portal_prescriptions_service as service
from app.modules.patient_portal_prescriptions.entity.patient_portal_prescriptions_entity import FINAL_LAB_STATUSES as _FINAL
from app.modules.patient_portal_prescriptions.entity.patient_portal_prescriptions_entity import LEGACY_VITAL as _LEGACY_VITAL
from app.modules.patient_portal_records.service import patient_portal_records_emr_service as emr
from app.modules.patient_portal_visits.service import patient_portal_visits_service as visits


def _page(lines: list) -> bytes:
    return pdf.document([(40, 40 + 16 * row, 10, str(line)[:110])
                         for row, line in enumerate(lines[:46])])


def _age(born) -> int | None:
    if not born:
        return None
    from datetime import date
    born = born if isinstance(born, date) else date.fromisoformat(str(born)[:10])
    today = clock.now_utc().date()
    return today.year - born.year - ((today.month, today.day) < (born.month, born.day))


def _gap(doc, factor: float) -> None:
    """pdfkit `moveDown(factor)`: factor lines of the current font."""
    doc.y += doc.line_height() * factor


def _muted(doc, value: str) -> None:
    doc.fill_color("#6b7280").font_size(9).text(value)
    doc.fill_color("#111827")


def _joined(value) -> str:
    if isinstance(value, (list, tuple)):
        value = ", ".join(str(v).strip() for v in value if str(v).strip())
    return _shown(value)


def _shown(value, fallback: str = "--") -> str:
    return pdf.printable(str(value)) or fallback if value is not None else fallback


def _header(doc, title: str, subtitle: str) -> None:
    doc.font("Helvetica-Bold").font_size(22).text(title)
    _muted(doc, subtitle)
    _gap(doc, 0.8)


def _section(doc, title: str, body: str, min_height: float = 42) -> None:
    if doc.y + min_height > doc.page.height - doc.page.margins["bottom"]:
        doc.add_page()
    _gap(doc, 0.6)
    doc.font("Helvetica-Bold").font_size(11).text(title)
    _gap(doc, 0.2)
    doc.font("Helvetica").font_size(10).text(body, width=500)


def _metric(doc, label: str, value, x: float, y: float) -> None:
    doc.font("Helvetica-Bold").font_size(10).text(label, x, y)
    doc.font("Helvetica").font_size(10).text(_shown(value, ""), x, y + 14)


def _render(build) -> bytes:
    return pdf.render(build)


def _unreadable() -> ApiError:
    """A value Postgres cannot read as a uuid is a database error to NestJS."""
    return ApiError(500, "Internal server error")


def prescription(engine: Engine, patient_id: str, prescription_id: str) -> tuple[str, bytes]:
    with engine.connect() as conn:
        found = service.signed_prescription(conn, patient_id, prescription_id)
    if not found["appointment"]:
        raise not_found(f"Prescription {prescription_id} PDF is not available")
    return consultation.prescription(engine, found["tenant"], found["appointment"])


def appointment_summary(engine: Engine, patient_id: str, appointment_id: str) -> tuple[str, bytes]:
    with engine.connect() as conn:
        row = repo.appointment_key(conn, patient_id, appointment_id)
    if not row:
        raise not_found(f"Appointment {appointment_id} not found")
    return consultation.summary(engine, row[1], row[0])


def vital(engine: Engine, patient_id: str, vital_id: str) -> tuple[str, bytes]:
    wanted = vital_id.strip()
    legacy = _LEGACY_VITAL.fullmatch(wanted) and wanted[11:].replace("-", "/").strip()
    params: dict = {"p": patient_id}
    if legacy:
        where = 'a."appointmentDate" = CAST(:day AS date) AND v.bp = :bp'
        params |= {"day": wanted[:10], "bp": wanted[11:].replace("-", "/").strip()}
    elif is_uuid(wanted):
        where, params["id"] = "v.id = :id", wanted
    else:
        raise _unreadable()
    with engine.connect() as conn:
        row = repo.vital_row(conn, where, params)
    if not row:
        raise not_found(f"Vital {vital_id} not found")
    doctor = emr.person(row, "u")
    def build(doc):
        _header(doc, "Vitals Snapshot", _shown(row["clinic"] or "Linked Clinic"))
        doc.font("Helvetica-Bold").font_size(11).text(_shown(row["fullName"] or "Patient"))
        doc.font("Helvetica").font_size(10).text(f"UHID: {_shown(row['patientNumber'])}")
        doc.text(f"Doctor: {_shown(doctor or 'Assigned Doctor')}")
        if row["day"]:
            doc.text(f"Visit Date: {pdf.format_long_date(row['day'])}")
        doc.text(f"Recorded: {pdf.format_date_time(row['createdAt']) or '--'}")
        _gap(doc, 0.8)
        left, right, base = doc.page.margins["left"], 300, doc.y
        metrics = [("Blood Pressure", row["bp"]), ("Pulse", row["pulse"]),
                   ("Temperature", row["temp"]), ("SpO2", row["spo2"]),
                   ("Weight", row["weight"]), ("Height", row["height"]),
                   ("Respiratory Rate", row["respiratoryRate"]), ("Pain Score", row["painScore"])]
        for index, (label, value) in enumerate(metrics):
            _metric(doc, label, value, left if index % 2 == 0 else right, base + 48 * (index // 2))
        doc.y = base + 200
        if (row["notes"] or "").strip():
            _gap(doc, 0.6)
            doc.font("Helvetica-Bold").font_size(11).text("Notes")
            _gap(doc, 0.2)
            doc.font("Helvetica").font_size(10).text(row["notes"].strip(), width=500)
        _gap(doc, 1)
        _muted(doc, f"Vitals PDF generated {pdf.format_date_time(row['createdAt']) or '--'}")

    return f"vitals-{row['id']}.pdf", _render(build)


def emr_summary(engine: Engine, patient_id: str) -> tuple[str, bytes]:
    tenants = clinic_ids(engine, patient_id)
    with engine.connect() as conn:
        patient = repo.emr_patient(conn, patient_id)
        record = emr.build(conn, patient_id, tenants)

    def label(value):
        return pdf.format_long_date(value) or "--"

    def build(doc):
        _header(doc, "Health Report", "Patient Portal EMR Summary")
        doc.font("Helvetica-Bold").font_size(11).text(_shown(patient["fullName"] or "Patient"))
        doc.font("Helvetica").font_size(10).text(f"UHID: {_shown(patient['patientNumber'])}")
        age = _age(patient["dateOfBirth"])
        doc.text(f"Gender / Age: {_shown(patient['gender'])} / {'--' if age is None else age}")
        doc.text(f"Blood Group: {_shown(patient['bloodGroup'])}")
        _gap(doc, 0.6)
        if patient["allergies"]:
            _section(doc, "Allergies", _joined(patient["allergies"]))
        if patient["medicalHistory"]:
            _section(doc, "Medical History", _joined(patient["medicalHistory"]))
        if patient["currentMedications"]:
            _section(doc, "Current Patient-Reported Medications",
                     _joined(patient["currentMedications"]))
        if record["vitals"]:
            v = record["vitals"][0]
            _section(doc, "Latest Vitals", "\n".join(filter(None, [
                f"Date: {label(v['date'])}", f"Clinic: {_shown(v['clinic'])}",
                f"Doctor: {_shown(v['doctor'])}", f"Blood Pressure: {v['bp']}",
                f"Pulse: {v['pulse']}", f"SpO2: {v['spo2']}", f"Temperature: {v['temp']}",
                f"Weight: {v['weight']}", f"Height: {v['height']}", f"BMI: {v['bmi']}",
                None if v.get("sugar") is None else f"Blood Sugar: {v['sugar']}"])), 120)
        if record["conditions"]:
            _section(doc, "Conditions", "\n".join(
                f"{c['name']} \u2022 {c['status']} \u2022 {c['severity']} \u2022 "
                f"{label(c['diagnosedDate'])} \u2022 {_shown(c['doctor'])}"
                for c in record["conditions"]), 90)
        if record["medications"]:
            _section(doc, "Medications", "\n".join(
                " \u2022 ".join(filter(None, (
                    m["name"], m["dosage"], m["frequency"], m["condition"], m["status"],
                    f"Refill {label(m['refillDate'])}" if m.get("refillDate") else "")))
                for m in record["medications"]), 100)
        if record["visitNotes"]:
            _section(doc, "Visit Notes", "\n\n".join("\n".join([
                f"{label(n['date'])} \u2022 {_shown(n['doctor'])} \u2022 {_shown(n['department'])}"
                f" \u2022 {_shown(n['clinic'])}",
                f"Chief Complaint: {_shown(n['chiefComplaint'])}",
                f"Assessment: {_shown(n['assessment'])}", f"Plan: {_shown(n['plan'])}"])
                for n in record["visitNotes"]), 130)
        if record["immunizations"]:
            _section(doc, "Immunizations", "\n".join(
                " \u2022 ".join(filter(None, (
                    i["name"], label(i["date"]), _shown(i.get("dose")), _shown(i.get("provider")),
                    f"Next due {label(i['nextDue'])}" if i.get("nextDue") else "")))
                for i in record["immunizations"]), 80)
        if record["familyHistory"]:
            _section(doc, "Family History", "\n".join(
                " \u2022 ".join(filter(None, (
                    e["relation"], "" if e.get("age") is None else f"Age {e['age']}",
                    _joined(e.get("conditions") or []), _shown(e.get("status")))))
                for e in record["familyHistory"]), 80)
        _gap(doc, 1)
        _muted(doc, f"EMR report generated {pdf.format_date_time(clock.now_utc()) or '--'}")

    return f"emr-{patient['id']}.pdf", _render(build)


def _stage(order: dict, items: list) -> dict | None:
    verified = [i for i in items if i["verifiedAt"]]
    if order["status"] in _FINAL:
        return {"interim": False, "verified": len(items), "total": len(items)}
    if order["status"] == "Cancelled" or not verified:
        return None
    return {"interim": len(verified) < len(items), "verified": len(verified), "total": len(items)}


def lab_report(engine: Engine, patient_id: str, order_id: str) -> tuple[str, bytes]:
    tenants = clinic_ids(engine, patient_id)
    with engine.connect() as conn:
        order = repo.lab_order(conn, order_id, patient_id, tenants)
        items = _items(conn, order["id"]) if order else []
    stage = _stage(order, items) if order else None
    if not order or not stage:
        raise not_found(f"Lab report {order_id} not found")
    with engine.connect() as conn:
        clinic = pdf.load_clinic_letterhead(conn, str(order["tenantId"]))
        extra = repo.lab_order_extra(conn, order["id"])
        settings = catalogue.report_settings(conn, str(order["tenantId"]))
        verifier = repo.verifier_name(conn, extra["verifiedBy"]) if extra["verifiedBy"] else None
        types = repo.sample_types(conn, order["id"])
    last = max((i["verifiedAt"] for i in items if i["verifiedAt"]), default=None)
    tests = [{"testName": i["testName"], "sampleType": types.get(i["testName"]),
              "results": [] if stage["interim"] and not i["verifiedAt"]
              else [dict(r) for r in i["results"]]} for i in items]
    data = {
        "clinic": clinic, "reportColor": settings["reportColor"], "labName": settings["labName"],
        "watermark": settings["showWatermark"],
        "logo": pdf.read_tenant_upload_image(settings["logoUrl"], str(order["tenantId"])),
        "labEmail": settings["labEmail"], "labPhone": settings["labPhone"],
        "orderId": order["id"], "patientName": order["fullName"] or "",
        "patientNumber": order["patientNumber"], "patientPhone": extra["phone"],
        "patientAge": _age(extra["dateOfBirth"]), "patientGender": extra["gender"],
        "doctorName": emr.person(order, "u") or "Assigned Doctor", "orderDate": extra["day"],
        "status": order["status"], "sampleId": order["sampleId"],
        "sampleCollectedAt": extra["sampleCollectedDate"], "collectedBy": extra["collectedBy"],
        "reportedAt": extra["reportReadyAt"] or extra["completedDate"] or last,
        "reportStage": (f"Interim ({stage['verified']} of {stage['total']} tests)"
                        if stage["interim"] else None),
        "verifiedByName": " ".join(filter(None, (verifier["firstName"], verifier["lastName"])))
        if verifier else None,
        "labObservations": extra["labObservations"], "tests": tests}
    return f"lab-report-{order['id']}.pdf", report_pdf.build(data)


def _items(conn, order_id: str) -> list:
    return repo.order_items(conn, order_id)
