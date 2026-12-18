"""Patient documents, outside prescriptions and education canvases."""

import hashlib
import json
import re
import time
from datetime import datetime

from sqlalchemy.engine import Connection, Engine

from app.common.filters.errors import bad_request, not_found
from app.common.interceptors.response import iso_utc
from app.common.pipes.upload_check import check_known_upload
from app.modules.patients.repository import patients_documents_repository as repo
from app.modules.patients.service import patients_files_service as files
from app.modules.patients.service import patients_mapper_service as mapper
from app.modules.patients.entity.patients_entity import UPLOAD_TYPES
from app.modules.patients.service.patients_service import find

_APPOINTMENT_ID = re.compile(
    r"[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}", re.IGNORECASE)


def response(row, include_canvas: bool = False) -> dict:
    if row["storagePath"] is None:
        raise RuntimeError("Patient document has no file")
    data = {
        "id": str(row["id"]),
        "patientId": str(row["patientId"]),
        "appointmentId": str(row["appointmentId"]) if row["appointmentId"] else None,
        "documentType": row["kind"],
        "title": row["title"],
        "fileUrl": row["storagePath"],
        "mimeType": row["mimeType"],
        "fileSize": int(row["size"]),
        "source": row["origin"],
        "canvasDataAvailable": row["canvasData"] is not None,
        "externalLabName": row["externalLabName"],
        "reportDate": mapper.day(row["reportDate"]),
        "labOrderId": row["labOrderId"],
        "aiExtraction": row["aiExtraction"],
        "createdAt": iso_utc(row["createdAt"]),
    }
    if include_canvas:
        data["canvasData"] = row["canvasData"]
    return data


def require_patient(engine: Engine, patient_id: str, tenant_id: str) -> dict:
    with engine.connect() as conn:
        return find(conn, patient_id, tenant_id)


def list_documents(engine: Engine, tenant_id: str, patient_id: str, kind: str | None = None,
                   include_canvas: bool = False) -> list:
    require_patient(engine, patient_id, tenant_id)
    with engine.connect() as conn:
        rows = repo.document_rows(conn, tenant_id, patient_id, kind)
    return [response(row, include_canvas) for row in rows]


def _folder(conn: Connection, tenant_id: str, name: str, parent_id) -> str | None:
    value = repo.find_folder(conn, tenant_id, name, parent_id)
    return str(value) if value else None


def education_templates(engine: Engine, tenant_id: str, patient_id: str) -> list:
    require_patient(engine, patient_id, tenant_id)
    templates = []
    with engine.connect() as conn:
        root = _folder(conn, tenant_id, "Patient Education Library", None)
        if not root:
            return []
        for name, category in (("Anatomy Diagrams", "anatomy"), ("Scans & X-Rays", "scan")):
            folder = _folder(conn, tenant_id, name, root)
            if not folder:
                continue
            rows = repo.template_files(conn, tenant_id, folder)
            templates += [
                {"id": str(f["id"]), "name": f["title"] or files.stem(f["name"]),
                 "category": category, "url": f["storagePath"], "thumbnailUrl": f["storagePath"],
                 "fileId": str(f["id"])}
                for f in rows if f["mimeType"].startswith("image/")]
    return templates


def _title(value, fallback: str) -> str:
    if not isinstance(value, str):
        return fallback
    return value.strip()[:255] or fallback


def _appointment_id(value) -> str | None:
    if not isinstance(value, str) or not value.strip():
        return None
    if not _APPOINTMENT_ID.fullmatch(value.strip()):
        raise bad_request("Invalid appointment id")
    return value.strip()


def _canvas(value) -> dict:
    if not isinstance(value, dict):
        raise bad_request("Canvas data is required")
    if isinstance(value.get("version"), bool) or value.get("version") != 1:
        raise bad_request("Unsupported canvas data version")
    return value


def _not_json(_):
    raise ValueError("NaN and Infinity are not JSON")


def parse_canvas_payload(raw: str | None) -> dict:
    if raw is None:
        raise bad_request("Canvas payload is required")
    try:
        parsed = json.loads(raw, parse_constant=_not_json)
    except (ValueError, RecursionError):
        raise bad_request("Invalid canvas payload") from None
    if not isinstance(parsed, dict):
        raise bad_request("Canvas payload must be an object")
    return parsed


def upload_document(engine: Engine, tenant_id: str, patient_id: str, upload, buffer_of,
                    title, appointment_id) -> dict:
    patient = require_patient(engine, patient_id, tenant_id)
    files.assert_safe_upload(upload.filename, upload.mimetype)
    if upload.mimetype not in UPLOAD_TYPES:
        raise bad_request("Unsupported patient document type")
    buffer = buffer_of()
    title = _title(title, files.stem(upload.filename))
    appointment = _appointment_id(appointment_id)
    if appointment:
        with engine.connect() as conn:
            if not repo.appointment_belongs(conn, appointment, patient["id"], tenant_id):
                raise bad_request("That appointment does not belong to this patient")
    return create_document(
        engine, patient, tenant_id, upload.filename, upload.mimetype, buffer,
        "UPLOADED_DOCUMENT", "PATIENT_UPLOAD", title, appointment)


def upload_prescription(engine: Engine, tenant_id: str, patient_id: str, upload, buffer_of,
                        appointment_id) -> dict:
    patient = require_patient(engine, patient_id, tenant_id)
    files.assert_safe_upload(upload.filename, upload.mimetype)
    if upload.mimetype not in UPLOAD_TYPES:
        raise bad_request("Unsupported prescription file. Upload a PDF or an image.")
    # As NestJS: the appointment id is not checked against the patient or clinic.
    return create_document(
        engine, patient, tenant_id, upload.filename, upload.mimetype, buffer_of(),
        "EXTERNAL_PRESCRIPTION", "PATIENT_UPLOAD", files.stem(upload.filename), appointment_id)


def save_canvas(engine: Engine, tenant_id: str, patient_id: str, upload, buffer_of,
                payload: dict) -> dict:
    patient = require_patient(engine, patient_id, tenant_id)
    if upload.mimetype != "image/png":
        raise bad_request("Education canvas image must be PNG")
    title = _title(payload.get("title"), "Patient education canvas")
    canvas = _canvas(payload.get("canvasData"))
    buffer = buffer_of()
    return create_document(
        engine, patient, tenant_id, upload.filename or "education-canvas.png", "image/png",
        buffer, "EDUCATION_CANVAS", "EDUCATION_CANVAS", title,
        _appointment_id(payload.get("appointmentId")), canvas, include_canvas=True)


def update_canvas(engine: Engine, tenant_id: str, patient_id: str, document_id: str, upload,
                  buffer_of, payload: dict) -> dict:
    patient = require_patient(engine, patient_id, tenant_id)
    with engine.connect() as conn:
        existing = repo.find_canvas(conn, tenant_id, patient_id, document_id)
    if not existing:
        raise not_found("Education canvas not found")
    if upload.mimetype != "image/png":
        raise bad_request("Education canvas image must be PNG")
    buffer = buffer_of()
    title = _title(payload.get("title"), existing["title"])
    appointment = _appointment_id(payload.get("appointmentId")) or existing["appointmentId"]
    return create_document(
        engine, patient, tenant_id, upload.filename or "education-canvas.png", "image/png",
        buffer, "EDUCATION_CANVAS", "EDUCATION_CANVAS", title, appointment,
        _canvas(payload.get("canvasData")), include_canvas=True, existing_id=existing["id"])


def _slug(value: str) -> str:
    return re.sub(r"(^-|-$)", "", re.sub(r"[^a-z0-9]+", "-", value.strip().lower()))[:120]


def _extension(mimetype: str, name: str) -> str:
    extension = files.extname(name).lower()
    if extension and len(extension) <= 12:
        return extension
    return {"image/png": ".png", "image/jpeg": ".jpg", "image/webp": ".webp",
            "application/pdf": ".pdf"}.get(mimetype, ".bin")


def _insert(conn: Connection, table: str, values: dict) -> str:
    return repo.insert(conn, table, values)


def _ensure_folder(conn: Connection, tenant_id: str, name: str, parent_id) -> str:
    found = repo.find_folder_exact(conn, tenant_id, name, parent_id)
    return str(found) if found else _insert(conn, "file_manager_folders", {
        "tenantId": tenant_id, "parentId": parent_id, "name": name, "slug": _slug(name)})


def apply_storage_delta(conn: Connection, tenant_id: str, delta_bytes: int) -> None:
    if not delta_bytes:
        return
    existing = repo.latest_usage_snapshot(conn, tenant_id)
    delta = delta_bytes / 1024**3
    if not existing:
        if delta_bytes > 0:
            _insert(conn, "tenant_subscription_usage_snapshots", {
                "tenantId": tenant_id, "storageUsedGb": f"{delta:.6f}", "apiCallsUsed": 0,
                "apiCallsLimit": 100000, "capturedAt": datetime.now()})
        return
    used = max(0.0, float(existing["storageUsedGb"] or 0) + delta)
    repo.update_usage_snapshot(
        conn, {"u": f"{used:.6f}", "at": datetime.now(), "id": existing["id"]})


def create_document(engine: Engine, patient, tenant_id: str, name: str, mimetype: str,
                    buffer: bytes, kind: str, source: str, title: str, appointment_id,
                    canvas: dict | None = None, include_canvas: bool = False,
                    existing_id=None) -> dict:
    """Writes the file, then its rows; a failed write leaves neither."""
    check_known_upload(buffer, mimetype, name)
    digest = hashlib.sha256(buffer + str(int(time.time() * 1000)).encode()).hexdigest()[:20]
    stored = f"{digest}{_extension(mimetype, name)}"
    parts = ("patients", _slug(patient["patientNumber"]), "documents")
    folder = files.public_dir().joinpath(tenant_id, "uploads", *parts)
    path = folder / stored
    try:
        folder.mkdir(parents=True, exist_ok=True)
        path.write_bytes(buffer)
    except (OSError, ValueError):
        raise RuntimeError("Could not save patient document file") from None
    try:
        with engine.begin() as conn:
            root = _ensure_folder(conn, tenant_id, "Patients", None)
            own = _ensure_folder(conn, tenant_id, patient["patientNumber"], root)
            documents = _ensure_folder(conn, tenant_id, "Documents", own)
            file_id = _insert(conn, "file_manager_files", {
                "tenantId": tenant_id, "folderId": documents, "name": name,
                "storagePath": f"/public/uploads/{'/'.join(parts)}/{stored}",
                "mimeType": mimetype, "size": len(buffer), "title": title})
            data = None if canvas is None else json.dumps(canvas)
            values = {"fileId": file_id, "title": title, "appointmentId": appointment_id,
                      "canvasData": data}
            if existing_id:
                repo.update_document(conn, {**values, "id": existing_id})
                document_id = str(existing_id)
            else:
                document_id = _insert(conn, "patient_documents", {
                    **values, "tenantId": tenant_id, "patientId": patient["id"],
                    "documentType": kind, "source": source})
            apply_storage_delta(conn, tenant_id, len(buffer))
            row = repo.document_row(conn, tenant_id, patient["id"], document_id)
            return response(row, include_canvas)
    except Exception:
        path.unlink(missing_ok=True)
        raise
