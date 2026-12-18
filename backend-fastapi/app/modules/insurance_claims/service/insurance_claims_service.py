"""Insurance -> Claims: the standalone claim register with its documents and timeline.

Every read and write is limited to the token's tenant and the caller's branches.
"""

import logging
import re
from datetime import UTC, datetime

from fastapi import Request
from sqlalchemy.engine import Connection, Engine

from app.core import private_files
from app.core.activity import log_activity
from app.common.guards.auth import User
from app.core.branches import branch_filter_ids, resolve_branch_for_write, resolve_scope
from app.common.filters.errors import ApiError, bad_request, not_found
from app.core.insurance import fixed2, iso, num, plain
from app.core.insurance_gateway import js_round
from app.core.storage import assert_safe_upload
from app.modules.appointments.entity.appointments_entity import DOCTOR_ROLE_SQL
from app.modules.insurance_claims.repository import insurance_claims_repository as repo
from app.modules.insurance_claims.entity.insurance_claims_entity import (
    DOCUMENT_TYPES, EDITABLE, ENTITY, INSTANTS, MAX_DOCUMENT_BYTES, SIGNATURES, STATUS_LABELS,
    TRANSITIONS)

logger = logging.getLogger("klinivate")

# --- shapes ----------------------------------------------------------------

def _display_name(user: dict | None) -> str | None:
    if not user:
        return None
    name = (user["displayName"] or "").strip() or " ".join(
        filter(None, (user["firstName"], user["lastName"]))).strip()
    return name or None


def _users(conn: Connection, ids, tenant_id: str) -> dict[str, str]:
    """Names of this clinic's staff among `ids`."""
    ids = list({str(i) for i in ids if i})
    if not ids:
        return {}
    rows = repo.staff_rows(conn, ids, tenant_id)
    return {str(r["id"]): _display_name(r) or r["email"] or "Staff member" for r in rows}


def _response(conn: Connection, claim: dict, document_count: int) -> dict:
    patient = repo.load_row(conn, "patients", claim["patientId"]) or {}
    branch = repo.load_row(conn, "branches", claim["branchId"]) or {}
    invoice = repo.load_row(conn, "patient_invoices", claim["invoiceId"]) or {}
    doctor = None
    if claim["doctorId"]:
        doctor = repo.doctor_profile(conn, claim["doctorId"])
    return {
        **{k: claim[k] for k in
           ("id", "claimNumber", "status", "claimType", "patientId", "insurerName", "tpaName",
            "policyNumber", "admissionReference", "diagnosisCode", "diagnosis", "doctorId",
            "branchId", "invoiceId", "appointmentId", "remarks", "settlementReference",
            "expectedSettlementDate")},
        "patientName": patient.get("fullName") or "",
        "patientNumber": patient.get("patientNumber"),
        "doctorName": _display_name(doctor),
        "branchName": branch.get("name"),
        "invoiceNumber": invoice.get("invoiceNumber"),
        "claimedAmount": num(claim["claimedAmount"]) or 0,
        "approvedAmount": num(claim["approvedAmount"]),
        "settledAmount": num(claim["settledAmount"]),
        **{k: iso(claim[k]) for k in INSTANTS},
        "documentCount": document_count,
    }


def _document(document: dict, file: dict | None, uploaded_by: str | None) -> dict:
    file = file or {}
    return {"id": document["id"], "documentType": document["documentType"],
            "fileName": file.get("name") or "document",
            "mimeType": file.get("mimeType") or "application/octet-stream",
            "size": int(file.get("size") or 0), "uploadedAt": iso(document["createdAt"]),
            "uploadedByName": uploaded_by}


def _documents(conn: Connection, claim_id: str, tenant_id: str) -> list[dict]:
    documents = repo.document_rows(conn, claim_id, tenant_id)
    names = _users(conn, (d["uploadedBy"] for d in documents), tenant_id)
    return [_document(d, repo.load_row(conn, "file_manager_files", d["fileId"]),
                      names.get(d["uploadedBy"])) for d in documents]


def _timeline(conn: Connection, claim_id: str, tenant_id: str) -> list[dict]:
    """Newest first. Downloads are audited but are not part of the claim's story."""
    logs = repo.timeline_logs(conn, claim_id, tenant_id, ENTITY)
    names = _users(conn, (log["actorUserId"] for log in logs), tenant_id)
    entries = []
    for log in logs:
        data = log["newData"] or {}
        event, status, note = (data.get(k) if isinstance(data.get(k), str) else None
                               for k in ("event", "status", "note"))
        action = "Claim updated"
        if event == "created":
            action = ("Claim created and submitted" if status == "submitted"
                      else "Claim created")
        elif event == "status_changed" and status:
            action = f"Status changed to {STATUS_LABELS.get(status, status)}"
        elif event == "document_uploaded":
            action = "Document uploaded"
        elif event == "document_removed":
            action = "Document removed"
        entries.append({"id": str(log["id"]), "action": action, "note": note,
                        "by": names.get(str(log["actorUserId"])),
                        "at": iso(log["createdAt"])})
    return entries


# --- reads -----------------------------------------------------------------

def _branch_condition(conn: Connection, request: Request, user: User, where: list,
                      params: dict) -> None:
    ids = branch_filter_ids(conn, user, request.headers.get("x-active-branch-id"))
    if ids is None:
        return
    if not ids:
        where.append("1 = 0")
        return
    where.append('t."branchId" = ANY(CAST(:branches AS uuid[]))')
    params["branches"] = ids


def _scoped(conn: Connection, request: Request, user: User, claim_id: str) -> dict:
    where = ['t.id = :id', 't."tenantId" = :tenant', 't."deletedAt" IS NULL']
    params = {"id": claim_id, "tenant": user.tenant_id}
    _branch_condition(conn, request, user, where, params)
    row = repo.find_scoped(conn, where, params)
    if row is None:
        raise not_found("Insurance claim not found")
    return row


def list_rows(engine: Engine, user: User, request: Request, query: dict):
    where = ['t."tenantId" = :tenant', 't."deletedAt" IS NULL']
    params = {"tenant": user.tenant_id}
    with engine.connect() as conn:
        _branch_condition(conn, request, user, where, params)
        rows, meta, links = repo.paginate_claims(conn, query, where, params)
        data = []
        for row in rows:
            claim = repo.load_row(conn, "insurance_claims", row["id"])
            count = repo.count_documents(conn, claim["id"])
            data.append(_response(conn, claim, count))
    return data, meta, links


def summary(engine: Engine, user: User, request: Request) -> dict:
    where = ['t."tenantId" = :tenant', 't."deletedAt" IS NULL']
    params = {"tenant": user.tenant_id}
    with engine.connect() as conn:
        _branch_condition(conn, request, user, where, params)
        row = repo.claim_summary(conn, where, params)
    return {k: num(v or 0) for k, v in row.items()}


def _detail(conn: Connection, request: Request, user: User, claim_id: str) -> dict:
    claim = _scoped(conn, request, user, claim_id)
    documents = _documents(conn, claim["id"], user.tenant_id)
    return {**_response(conn, claim, len(documents)), "documents": documents,
            "timeline": _timeline(conn, claim["id"], user.tenant_id),
            "allowedTransitions": list(TRANSITIONS[claim["status"]])}


def get(engine: Engine, user: User, request: Request, claim_id: str) -> dict:
    with engine.connect() as conn:
        return _detail(conn, request, user, claim_id)


# --- writes ----------------------------------------------------------------

def _patient(conn: Connection, patient_id: str, tenant_id: str) -> dict:
    row = repo.find_patient(conn, patient_id, tenant_id)
    if row is None:
        raise not_found("Patient not found")
    return row


def _claim_fields(conn: Connection, user: User, patient_id: str, dto_: dict) -> dict:
    """Checks every record the claim points at is this clinic's; fills insurer and policy."""
    patient = _patient(conn, patient_id, user.tenant_id)
    invoice_id, appointment_id, doctor_id = None, None, None
    if dto_.get("invoiceId"):
        invoice = repo.load_row(conn, "patient_invoices", dto_["invoiceId"], user.tenant_id)
        if invoice is None or invoice["patientId"] != patient["id"]:
            raise bad_request("The linked invoice does not belong to this patient.")
        invoice_id, appointment_id = invoice["id"], invoice["appointmentId"]
    if dto_.get("doctorId"):
        doctor = repo.load_row(conn, "users", dto_["doctorId"], user.tenant_id)
        if doctor is None:
            raise bad_request("Treating doctor not found.")
        doctor_id = doctor["id"]
    insurer = ((dto_.get("insurerName") or "").strip()
               or (patient["insuranceProvider"] or "").strip())
    policy = ((dto_.get("policyNumber") or "").strip()
              or (patient["policyNumber"] or "").strip())
    if not insurer:
        raise bad_request("Insurance provider is required.")
    if not policy:
        raise bad_request("Policy number is required.")
    return {
        "invoiceId": invoice_id, "appointmentId": appointment_id, "doctorId": doctor_id,
        "insurerName": insurer, "policyNumber": policy, "claimType": dto_["claimType"],
        **{k: dto_.get(k) for k in ("tpaName", "admissionReference", "diagnosisCode",
                                    "diagnosis", "expectedSettlementDate")},
        "claimedAmount": fixed2(dto_["claimedAmount"]),
        "remarks": (dto_.get("remarks") or "").strip() or None,
    }


def _snapshot(claim: dict) -> dict:
    """What is journalled: never the diagnosis; the policy number is masked on write."""
    return {k: claim[k] for k in
            ("claimNumber", "status", "claimType", "insurerName", "tpaName", "policyNumber",
             "claimedAmount", "approvedAmount", "settledAmount", "invoiceId", "branchId")}


def _log(conn: Connection, request: Request, user: User, action: str, claim_id: str, old,
         new) -> None:
    log_activity(conn, request, user, action, ENTITY, claim_id, old, new)


def create(engine: Engine, user: User, request: Request, dto_: dict) -> dict:
    with engine.begin() as conn:
        fields = _claim_fields(conn, user, dto_["patientId"], dto_)
        active = (request.headers.get("x-active-branch-id") or "").strip()
        if active:
            branch_id = resolve_branch_for_write(conn, user, active)
        else:
            scope = resolve_scope(conn, user)
            branch_id = next(iter(scope.branch_ids), None)
        year = datetime.now().year
        sequence = repo.next_claim_sequence(conn, user.tenant_id, year)
        submit = dto_.get("submit") is True
        claim_id = repo.insert_row(conn, "insurance_claims", {
            "tenantId": user.tenant_id, "branchId": branch_id,
            "claimNumber": f"CLM-{year}-{sequence:05d}",
            "patientId": _patient(conn, dto_["patientId"], user.tenant_id)["id"], **fields,
            "status": "submitted" if submit else "draft",
            "submittedAt": datetime.now(UTC) if submit else None,
            "createdBy": user.id, "updatedBy": user.id})
        saved = repo.load_row(conn, "insurance_claims", claim_id)
        _log(conn, request, user, "CREATE", claim_id, None,
             {"event": "created", **_snapshot(saved)})
    return get(engine, user, request, claim_id)


def update(engine: Engine, user: User, request: Request, claim_id: str, dto_: dict) -> dict:
    with engine.begin() as conn:
        claim = _scoped(conn, request, user, claim_id)
        if claim["status"] not in EDITABLE:
            raise bad_request(
                "A claim can only be edited while it is a draft or answering an insurer query.")
        fields = _claim_fields(conn, user, claim["patientId"], dto_)
        repo.save_row(conn, user, "insurance_claims", claim["id"],
                      {**fields, "updatedBy": user.id})
        _log(conn, request, user, "UPDATE", claim["id"], _snapshot(claim),
             {"event": "updated", **_snapshot(repo.load_row(conn, "insurance_claims", claim["id"]))})
    return get(engine, user, request, claim_id)


def _status_amounts(claim: dict, dto_: dict) -> dict:
    """The workflow rules; returns the amounts to store with the new status."""
    current, target = claim["status"], dto_["status"]
    if target not in TRANSITIONS.get(current, ()):
        raise bad_request(f"A claim that is {current.replace('_', ' ')} cannot be moved to"
                          f" {target.replace('_', ' ')}.")
    if target in ("query_raised", "rejected") and not (dto_.get("remarks") or "").strip():
        raise bad_request("Enter the reason the insurer gave for rejecting the claim."
                          if target == "rejected"
                          else "Enter the query raised by the insurer.")
    claimed = float(claim["claimedAmount"])
    approved = None if claim["approvedAmount"] is None else float(claim["approvedAmount"])

    def money(value):
        return fixed2(js_round(value * 100) / 100)

    if target == "approved":
        amount = dto_.get("approvedAmount")
        amount = claimed if amount is None else amount
        if amount <= 0 or amount > claimed:
            raise bad_request(
                "The approved amount must be above zero and cannot exceed the claimed amount.")
        return {"approvedAmount": money(amount)}
    if target == "partially_approved":
        amount = dto_.get("approvedAmount")
        if amount is None or amount <= 0 or amount >= claimed:
            raise bad_request("For a partial approval, enter an approved amount above zero and"
                              " below the claimed amount.")
        return {"approvedAmount": money(amount)}
    if target == "settled":
        ceiling = claimed if approved is None else approved
        amount = dto_.get("settledAmount")
        amount = ceiling if amount is None else amount
        if amount <= 0 or amount > ceiling:
            raise bad_request(
                "The settled amount must be above zero and cannot exceed the approved amount.")
        return {"settledAmount": money(amount)}
    return {}


def change_status(engine: Engine, user: User, request: Request, claim_id: str,
                  dto_: dict) -> dict:
    with engine.connect() as conn:
        _scoped(conn, request, user, claim_id)
    with engine.begin() as conn:
        # Locked so two people cannot both move the claim from the same status.
        claim = repo.load_row(conn, "insurance_claims", claim_id, user.tenant_id, lock=True)
        if claim is None:
            raise not_found("Insurance claim not found")
        amounts = _status_amounts(claim, dto_)
        status, now = dto_["status"], datetime.now(UTC)
        values = {"status": status, "updatedBy": user.id, **amounts}
        if status == "submitted":
            values["submittedAt"] = now
        if status in ("approved", "partially_approved", "rejected"):
            values["decidedAt"] = now
        if status == "settled":
            values["settledAt"] = now
            values["settlementReference"] = dto_.get("settlementReference")
        if "expectedSettlementDate" in dto_:
            values["expectedSettlementDate"] = dto_["expectedSettlementDate"]
        note = (dto_.get("remarks") or "").strip() or None
        if note:
            values["remarks"] = note
        repo.save_row(conn, user, "insurance_claims", claim["id"], values)
        _log(conn, request, user, "STATUS_CHANGE", claim["id"], _snapshot(claim),
             {"event": "status_changed", "note": note,
              **_snapshot(repo.load_row(conn, "insurance_claims", claim["id"]))})
    return get(engine, user, request, claim_id)


# --- documents -------------------------------------------------------------

def _storage_delta(conn: Connection, tenant_id: str, delta_bytes: int) -> None:
    if not delta_bytes:
        return
    existing = repo.latest_usage_snapshot(conn, tenant_id)
    if existing is None:
        return
    used = max(0.0, float(existing["storageUsedGb"] or 0) + delta_bytes / 1024**3)
    repo.set_storage_used(conn, existing["id"], f"{used:.6f}")


def _check_file(filename: str, mimetype: str, data: bytes) -> str:
    """Refuses a file before anything is written; returns its declared type."""
    if len(data) > MAX_DOCUMENT_BYTES:
        raise ApiError(413, "The file is too large. The limit is 10 MB.")
    if not data:
        raise bad_request("The file is empty.")
    assert_safe_upload(filename, mimetype)
    mimetype = mimetype.strip().lower()
    extensions, signature = SIGNATURES.get(mimetype, ((), ()))
    if filename.split(".")[-1].lower() not in extensions:
        raise bad_request("Upload a PDF, JPG, PNG or WebP file.")
    if not all(data[at:at + len(magic)] == magic for at, magic in signature):
        raise bad_request("The file content does not match its type. Upload a PDF, JPG, PNG or"
                          " WebP file.")
    return mimetype


def _file_name(filename: str) -> str:
    base = re.split(r"[\\/]", filename)[-1]
    cleaned = re.sub(r'[\x00-\x1f"<>|*?:]', "_", base).strip()
    return (cleaned or "document")[:255]


def upload_document(engine: Engine, user: User, request: Request, claim_id: str,
                    filename: str, mimetype: str, data: bytes, document_type) -> dict:
    document_type = ("other" if document_type is None else document_type).strip() or "other"
    if document_type not in DOCUMENT_TYPES:
        raise bad_request("Unknown document type.")
    mimetype = _check_file(filename, mimetype, data)
    with engine.connect() as conn:
        claim = _scoped(conn, request, user, claim_id)
    if claim["status"] in ("rejected", "settled"):
        raise bad_request("Documents cannot be added to a claim that is rejected or settled.")
    name = _file_name(filename)
    path = private_files.save(
        user.tenant_id, f"insurance-claims/{claim['id']}", data, mimetype)
    try:
        with engine.begin() as conn:
            file_id = repo.insert_row(conn, "file_manager_files", {
                "tenantId": user.tenant_id, "name": name, "storagePath": path,
                "mimeType": mimetype, "size": len(data), "title": document_type})
            document_id = repo.insert_row(conn, "insurance_claim_documents", {
                "tenantId": user.tenant_id, "claimId": claim["id"],
                "documentType": document_type, "fileId": file_id, "uploadedBy": user.id})
            _storage_delta(conn, user.tenant_id, len(data))
            _log(conn, request, user, "UPLOAD", claim["id"], None, {
                "event": "document_uploaded", "documentId": document_id,
                "documentType": document_type, "fileName": name, "size": len(data)})
            return _document(
                repo.load_row(conn, "insurance_claim_documents", document_id),
                repo.load_row(conn, "file_manager_files", file_id),
                _users(conn, [user.id], user.tenant_id).get(user.id))
    except Exception:
        # The bytes were written before the rows; never leave an orphan behind.
        private_files.delete(user.tenant_id, path)
        raise


def _claim_document(conn: Connection, user: User, claim_id: str, document_id: str):
    document = repo.load_row(conn, "insurance_claim_documents", document_id, user.tenant_id)
    if document is None or document["claimId"] != claim_id:
        return None, None
    return document, repo.load_row(conn, "file_manager_files", document["fileId"])


def open_document(engine: Engine, user: User, request: Request, claim_id: str,
                  document_id: str):
    """(path, mime type, file name) of one of the claim's documents."""
    with engine.connect() as conn:
        claim = _scoped(conn, request, user, claim_id)
        document, file = _claim_document(conn, user, claim["id"], document_id)
    path = private_files.resolve(user.tenant_id, file["storagePath"]) if file else None
    if not path:
        raise not_found("Document not found")
    try:
        # Reading a claim document is reading PHI: record who opened it.
        with engine.begin() as conn:
            _log(conn, request, user, "DOWNLOAD", claim["id"], None,
                 {"event": "document_downloaded", "documentId": document["id"]})
    except Exception as error:
        logger.warning("Failed to record claim document download: %s", type(error).__name__)
    return path, file["mimeType"], file["name"]


def remove_document(engine: Engine, user: User, request: Request, claim_id: str,
                    document_id: str) -> dict:
    with engine.begin() as conn:
        claim = _scoped(conn, request, user, claim_id)
        if claim["status"] not in EDITABLE:
            raise bad_request("Documents already sent to the insurer stay on the claim. They can"
                              " only be removed while it is a draft or answering a query.")
        document, file = _claim_document(conn, user, claim["id"], document_id)
        if document is None:
            raise not_found("Document not found")
        for table, row_id in (("insurance_claim_documents", document["id"]),
                              ("file_manager_files", document["fileId"])):
            repo.delete_row(conn, table, row_id, user.tenant_id)
        _storage_delta(conn, user.tenant_id, -int((file or {}).get("size") or 0))
        _log(conn, request, user, "DELETE", claim["id"],
             {"documentId": document["id"], "documentType": document["documentType"],
              "fileName": (file or {}).get("name")},
             {"event": "document_removed", "documentId": document["id"]})
    if file:
        private_files.delete(user.tenant_id, file["storagePath"])
    return {"id": document["id"]}


# --- lookups for the claim form --------------------------------------------

def lookup_patients(engine: Engine, user: User, search: str | None, limit) -> list[dict]:
    limit = 20 if limit is None else int(limit)
    search = (search or "").strip()
    with engine.connect() as conn:
        rows = repo.patient_lookup(conn, user.tenant_id, search, limit)
    return [{"id": str(r["id"]), "name": r["fullName"], "patientNumber": r["patientNumber"],
             "insuranceProvider": r["insuranceProvider"], "policyNumber": r["policyNumber"],
             "insuranceExpiry": plain(r["insuranceExpiry"])} for r in rows]


def lookup_doctors(engine: Engine, user: User) -> list[dict]:
    with engine.connect() as conn:
        rows = repo.doctor_lookup(conn, user.tenant_id, DOCTOR_ROLE_SQL)
    return [{"id": str(r["id"]), "name": _display_name(r) or r["email"]} for r in rows]


def lookup_invoices(engine: Engine, user: User, patient_id: str) -> list[dict]:
    with engine.connect() as conn:
        _patient(conn, patient_id, user.tenant_id)
        rows = repo.invoice_lookup(conn, user.tenant_id, patient_id)
    return [{"id": str(r["id"]), "invoiceNumber": r["invoiceNumber"],
             "invoiceDate": iso(r["invoiceDate"]), "total": num(r["total"] or 0),
             "appointmentId": plain(r["appointmentId"])} for r in rows]
