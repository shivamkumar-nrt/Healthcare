"""Port of ipd-admission-documents.service.ts and ipd-document-file.ts."""

import hashlib
import logging
import os
import uuid
from pathlib import Path

from fastapi import Request

from app.common.guards.auth import User, is_uuid
from app.common.filters.errors import bad_request, not_found
from app.modules.ipd_admission_documents.repository import ipd_admission_documents_repository as repo
from app.modules.ipd_admission_documents.dto.ipd_admission_documents_dto import display_name, read_text, validate_file
from app.modules.ipd_admission_documents.entity.ipd_admission_documents_entity import (
    ENTITY,
    EXTENSIONS,
    MAX_DOCUMENTS,
    SIGNERS,
)
from app.modules.ipd_admissions.service.ipd_admissions_service import find_admission
from app.modules.ipd_beds.service import ipd_beds_common_service as common

logger = logging.getLogger(__name__)


def _directory(tenant_id: str, admission_id: str) -> Path:
    """Outside anything served publicly; both ids come from the database."""
    if not is_uuid(tenant_id) or not is_uuid(admission_id):
        raise bad_request("Invalid storage location")
    root = (os.environ.get("PRIVATE_STORAGE_DIR") or "").strip() or "storage"
    return Path(root).resolve() / "ipd-consents" / tenant_id / admission_id


def _dtos(conn, documents: list[dict]) -> list[dict]:
    ids = list({d["uploadedByUserId"] for d in documents})
    names: dict = {}
    if ids:
        for row in repo.profile_names(conn, ids):
            name = f"{row['firstName'] or ''} {row['lastName'] or ''}".strip()
            if name:
                names[row["userId"]] = name
        # The account email keeps every upload attributable.
        for row in repo.user_emails(conn, ids):
            names.setdefault(row["id"], row["email"])
    return [{
        "id": d["id"], "admissionId": d["admissionId"], "documentType": d["documentType"],
        "fileName": d["originalFileName"], "mimeType": d["mimeType"], "sizeBytes": d["sizeBytes"],
        "signedBy": d["signedBy"], "signerName": d["signerName"],
        "uploadedByName": names.get(d["uploadedByUserId"]),
        "uploadedAt": common.iso(d["uploadedAt"]),
    } for d in documents]


def _find_document(conn, user: User, admission_id: str, document_id: str) -> dict:
    row = repo.find_document(conn, user.tenant_id, admission_id, document_id)
    if not row:
        raise not_found("Document not found")
    return row


def check_admission(request: Request, user: User, admission_id: str) -> dict:
    with request.app.state.engine.connect() as conn:
        return find_admission(conn, request, user, admission_id)


def list_documents(request: Request, user: User, admission_id: str) -> list[dict]:
    with request.app.state.engine.connect() as conn:
        find_admission(conn, request, user, admission_id)
        return _dtos(conn, repo.list_documents(conn, user.tenant_id, admission_id))


def upload(request: Request, user: User, admission: dict, file_name: str | None,
           declared_type: str, data: bytes, fields: dict) -> dict:
    mime_type = validate_file(data, declared_type)
    extension = EXTENSIONS[mime_type]
    signed_by = read_text(fields, "signedBy", 20) or "Patient"
    if signed_by not in SIGNERS:
        raise bad_request("signedBy must be Patient, Attendant or Other.")
    signer_name = read_text(fields, "signerName", 160)

    engine = request.app.state.engine
    with engine.connect() as conn:
        existing = repo.count_documents(conn, user.tenant_id, admission["id"])
    if existing >= MAX_DOCUMENTS:
        raise common.conflict(f"An admission can hold at most {MAX_DOCUMENTS} consent documents."
                              " Remove one first.")

    # The name on disk is ours alone; nothing from the client reaches a path.
    stored = f"{uuid.uuid4()}.{extension}"
    directory = _directory(user.tenant_id, admission["id"])
    directory.mkdir(parents=True, exist_ok=True)
    path = directory / stored
    with path.open("xb") as handle:
        handle.write(data)
    try:
        with engine.begin() as conn:
            row = repo.insert_document(conn, {
                "tenantId": user.tenant_id, "branchId": admission["branchId"],
                "admissionId": admission["id"], "documentType": "ConsentForm",
                "originalFileName": display_name(file_name, extension), "storedFileName": stored,
                "mimeType": mime_type, "sizeBytes": len(data),
                "sha256": hashlib.sha256(data).hexdigest(), "signedBy": signed_by,
                "signerName": signer_name, "uploadedByUserId": user.id,
                "uploadedAt": common.now()})
            common.audit(conn, request, user, "UPLOAD", ENTITY, row["id"], new={
                k: row[k] for k in ("admissionId", "documentType", "signedBy", "mimeType",
                                    "sizeBytes", "sha256")})
            return _dtos(conn, [row])[0]
    except Exception:
        # No row, so no way to find the file again: do not leave it behind.
        path.unlink(missing_ok=True)
        raise


def open_file(request: Request, user: User, admission_id: str,
              document_id: str) -> tuple[Path, dict]:
    with request.app.state.engine.begin() as conn:
        find_admission(conn, request, user, admission_id)
        document = _find_document(conn, user, admission_id, document_id)
        path = _directory(user.tenant_id, admission_id) / document["storedFileName"]
        if not path.is_file():
            logger.error("Consent file missing on disk for document %s", document["id"])
            raise not_found("The stored file could not be found.")
        common.audit(conn, request, user, "DOWNLOAD", ENTITY, document["id"], new={
            "admissionId": admission_id, "documentType": document["documentType"]})
        return path, document


def remove(request: Request, user: User, admission_id: str, document_id: str) -> None:
    with request.app.state.engine.begin() as conn:
        find_admission(conn, request, user, admission_id)
        document = _find_document(conn, user, admission_id, document_id)
        repo.soft_delete(conn, document)
        common.audit(conn, request, user, "DELETE", ENTITY, document["id"], old={
            "admissionId": admission_id,
            **{k: document[k] for k in ("documentType", "signedBy", "sha256")}})
