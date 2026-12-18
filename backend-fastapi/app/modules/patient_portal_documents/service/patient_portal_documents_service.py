"""The patient's own documents and outside lab reports."""

import json
import logging

from fastapi import Request
from sqlalchemy.engine import Engine

from app.common.guards.auth import User
from app.common.filters.errors import bad_request, not_found
from app.core.staff_notify import notify_staff
from app.modules.lab.service import lab_ai_service as ai
from app.modules.patient_portal_documents.repository import patient_portal_documents_repository as repo
from app.modules.patients.service import patients_documents_service as documents
from app.modules.patients.service import patients_files_service as files

logger = logging.getLogger("klinivate")

UPLOAD_TYPES = ("image/jpeg", "image/png", "image/webp", "application/pdf")
_OPEN = ("Pending", "Sample Collected", "Processing")


def clinic_ids(engine: Engine, patient_id: str) -> list[str]:
    """getPatientScope: the clinics the patient is registered with."""
    with engine.connect() as conn:
        if not repo.patient_exists(conn, patient_id):
            raise not_found("Patient not found")
        return repo.linked_tenant_ids(conn, patient_id)


def _clinic(engine: Engine, user: User, requested: str | None, what: str) -> str:
    linked = clinic_ids(engine, user.id)
    tenant_id = requested if requested is not None else linked[0] if len(linked) == 1 else None
    if not tenant_id:
        raise bad_request(f"Choose the clinic to send the {what} to.")
    if tenant_id not in linked:
        raise not_found("Clinic not found")
    return tenant_id


def _check_type(upload, message: str) -> None:
    files.assert_safe_upload(upload.filename, upload.mimetype)
    if upload.mimetype not in UPLOAD_TYPES:
        raise bad_request(message)


def upload_document(request: Request, user: User, upload, buffer: bytes, requested, title) -> dict:
    engine = request.app.state.engine
    tenant_id = _clinic(engine, user, requested, "document")
    _check_type(upload, "Upload the document as a PDF, JPG, PNG or WebP.")
    patient = documents.require_patient(engine, user.id, tenant_id)
    title = (title or "").strip()[:255] or files.stem(upload.filename)
    saved = documents.create_document(
        engine, patient, tenant_id, upload.filename, upload.mimetype, buffer,
        "UPLOADED_DOCUMENT", "PATIENT_PORTAL", title, None)
    return {"id": saved["id"], "title": saved["title"]}


def upload_lab_report(request: Request, user: User, upload, buffer: bytes, requested,
                      lab_name: str | None, report_date: str | None) -> dict:
    """ingestPatientUploadedReport without the AI reading; the lab links and verifies it."""
    engine = request.app.state.engine
    tenant_id = _clinic(engine, user, requested, "report")
    patient = documents.require_patient(engine, user.id, tenant_id)
    _check_type(upload, "Upload the outside lab report as a PDF, JPG, PNG or WebP.")
    lab_name = (lab_name or "").strip() or None
    title = f"Outside lab report — {lab_name}" if lab_name else "Outside lab report"
    saved = documents.create_document(
        engine, patient, tenant_id, upload.filename, upload.mimetype, buffer,
        "EXTERNAL_LAB_REPORT", "PATIENT_PORTAL", title, None)
    with engine.begin() as conn:
        repo.set_lab_report_details(conn, saved["id"], lab_name, report_date)
        open_orders = repo.open_lab_orders(conn, user.id, tenant_id, list(_OPEN))
        targets = _targets(conn, [o["id"] for o in open_orders])
    orders = open_orders[:3]
    extraction = _read(engine, user, tenant_id, saved["id"], open_orders, targets, upload,
                       buffer)
    said = f"{patient['fullName']} uploaded an outside lab report"
    said += f" from {lab_name}" if lab_name else ""
    for order in orders:
        common = {"title": "Outside lab report uploaded", "entity_type": "lab_order",
                  "entity_id": order["id"], "actor_user_id": user.id}
        notify_staff(engine, tenant_id, "staff_lab_results_to_verify", **common,
                     message=f"{said}. Link it to {order['id']} and verify the values.",
                     permission_slugs=("tenant:diagnostics.laboratory:results",),
                     branch_id=order["branch"], action_label="Review report",
                     action_url="/lab/result-entry")
        if order["doctor"]:
            notify_staff(engine, tenant_id, "staff_lab_report_ready", **common,
                         message=f"{said} for {order['id']}. AI-read values are unverified until"
                                 " the lab verifies them.",
                         user_ids=(order["doctor"],), action_label="Open lab order",
                         action_url=f"/lab/orders/{order['id']}")
    url = saved["fileUrl"]
    if url.startswith("/public/uploads/") and "tenantId=" not in url:
        url = f"{url}?tenantId={tenant_id}"
    return {"id": saved["id"], "title": saved["title"], "fileUrl": url,
            "externalLabName": lab_name, "reportDate": report_date, "labOrderId": None,
            "uploadedByPatient": True, "createdAt": saved["createdAt"], "aiExtraction": extraction}


def _targets(conn, order_ids: list) -> list[dict]:
    """The unverified tests still open on the patient's orders, one per test."""
    if not order_ids:
        return []
    found: dict[str, dict] = {}
    for item in repo.unverified_items(conn, list(order_ids)):
        if item["test"] not in found:
            found[item["test"]] = {"testId": item["test"], "testName": item["name"],
                                   "parameters": [p for p in repo.test_parameter_names(
                                       conn, item["test"])]}
    return list(found.values())


def _read(engine, user, tenant_id, document_id, open_orders, targets, upload, buffer):
    """AI reads the file against the open tests; a failure leaves the report filed unread."""
    if not targets or not open_orders:
        return None
    try:
        reader = User(id=user.id, type=user.type, tenant_id=tenant_id, role=None)
        reading = ai.extract(engine, reader, open_orders[0]["id"], targets, upload.mimetype, buffer)
        names = {t["testId"]: t["testName"] for t in targets}
        extraction = {"source": reading["source"], "tests": [
            {"testId": t["testId"], "testName": names.get(t["testId"], t["testId"]),
             "results": t["results"]} for t in reading["tests"] if t["results"]]}
        with engine.begin() as conn:
            repo.set_ai_extraction(conn, document_id, tenant_id, json.dumps(extraction))
        return extraction
    except Exception as error:
        logger.warning("AI could not read the patient's outside report %s: %s", document_id,
                       error)
        return None


def delete_document(request: Request, user: User, document_id: str) -> dict:
    """Only the patient's own portal uploads: the clinic's files are not theirs to remove."""
    engine = request.app.state.engine
    linked = clinic_ids(engine, user.id)
    with engine.begin() as conn:
        row = repo.own_portal_document(conn, document_id, user.id, linked)
        if not row:
            raise not_found("Document not found")
        repo.delete_document_row(conn, row["id"])
        if row["storagePath"] is not None:
            repo.delete_file_row(conn, row["fileId"])
            documents.apply_storage_delta(conn, row["tenant"], -int(row["size"]))
    if row["storagePath"]:
        files.delete_by_url(row["storagePath"], row["tenant"])
    return {"deleted": True}
