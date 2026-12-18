"""Patient registration and records. Port of the clinic side of PatientsService."""

import re
from datetime import UTC, date, datetime, timedelta

from fastapi import Request
from sqlalchemy.engine import Connection, Engine

from app.core.activity import log_activity
from app.common.guards.auth import User
from app.core.branches import resolve_scope
from app.common.filters.errors import ApiError, bad_request, not_found
from app.core.setup_guide_live import publish_for_tenant
from app.modules.patients.repository import patients_repository as repo
from app.modules.patients.service import patients_detail_service as detail
from app.modules.patients.service import patients_files_service as files
from app.modules.patients.service import patients_mapper_service as mapper
from app.modules.patients.entity.patients_entity import (
    BASIC_ARRAYS, BASIC_TEXT, CONSENTS, INTAKE_TEXT, NO_CONTACT, VISIT_COLUMNS)

def _trimmed(value) -> str | None:
    return (value or "").strip() or None


def _email(value) -> str | None:
    return (value or "").strip().lower() or None


def _digits(value) -> str | None:
    return re.sub(r"[^0-9]", "", value or "") or None


def _strings(value) -> list[str]:
    return [item.strip() for item in value or [] if item.strip()]


def _national(value: str) -> str:
    digits = re.sub(r"[^0-9]", "", value)
    return digits[2:] if len(digits) == 12 and digits.startswith("91") else digits


def _check_date_of_birth(value) -> None:
    if not value:
        return
    year, month, days = (int(part) for part in value.split("-"))
    try:
        born = date(year, month, 1) + timedelta(days=days - 1) if 1 <= days <= 31 else None
    except (ValueError, OverflowError):
        born = None
    if born and born > datetime.now(UTC).date():
        raise bad_request("Date of birth cannot be in the future.")


def _check_contact(dto: dict, existing=None) -> None:
    """Only what this save changes: older records may fail these rules."""
    phone = (dto.get("phone") or "").strip()
    if (phone and _national(phone) != _national((existing and existing["phone"]) or "")
            and not re.fullmatch(r"[6-9][0-9]{9}", _national(phone))):
        raise bad_request("phone must be a valid 10-digit Indian mobile number.")
    pincode = (dto.get("pincode") or "").strip()
    if (pincode and pincode != (existing and existing["pincode"])
            and not re.fullmatch(r"[0-9]{6}", pincode)):
        raise bad_request("Pincode must be 6 digits.")


def find(conn: Connection, patient_id: str, tenant_id: str) -> dict:
    row = repo.find_row(conn, patient_id, tenant_id)
    if not row:
        raise not_found("Patient not found")
    return dict(row)


def _family(conn: Connection, phone: str, tenant_id: str) -> list:
    return repo.family_rows(conn, phone, tenant_id)


def _describe(family: list) -> str:
    names = [f"{m['fullName']} ({m['patientNumber']})" for m in family[:3]]
    more = f" and {len(family) - 3} more" if len(family) > 3 else ""
    if len(names) > 1:
        return f"{', '.join(names[:-1])} and {names[-1]}{more}"
    return f"{names[0]}{more}"


def _email_owner(conn: Connection, email: str):
    return repo.email_owner(conn, email)


def _clinic_statuses(conn: Connection, ids: list[str], tenant_id: str) -> dict:
    if not ids:
        return {}
    rows = repo.clinic_status_rows(conn, ids, tenant_id)
    return {str(row[0]): row[1] for row in rows}


def build_detail(engine: Engine, patient_id: str, tenant_id: str) -> dict:
    with engine.connect() as conn:
        patient = find(conn, patient_id, tenant_id)
        status = _clinic_statuses(conn, [str(patient["id"])], tenant_id).get(str(patient["id"]))
        patient["status"] = status or patient["status"]
        overrides = detail.overrides(conn, patient, tenant_id)
        if not overrides["branch"]:
            # A clinic with one branch can only mean that one.
            names = repo.active_branch_names(conn, tenant_id)
            overrides["branch"] = _trimmed(names[0]) if len(names) == 1 else None
        return mapper.detail(patient, overrides)


def _visit_sorts(sort_by: list, today: str) -> tuple[str, ...]:
    """Last visit, visits and next appointment are worked out, not stored."""

    def among(statuses):
        return ", ".join(f"'{status}'" for status in statuses)

    scope = ('FROM appointments v WHERE v."patientId" = p.id AND v."tenantId" = :tenant'
             ' AND v."deletedAt" IS NULL AND v.status IN')
    # Constants and the server's own date only: nothing here comes from the request.
    expressions = {
        "lastVisit": f'(SELECT MAX(v."appointmentDate") {scope} ({among(detail.LAST_VISIT)}))',
        "totalVisits": f"(SELECT COUNT(*) {scope} ({among(detail.COUNTED)}))",
        "nextAppointment": f'(SELECT MIN(v."appointmentDate") {scope} ({among(detail.UPCOMING)})'
                           f" AND v.\"appointmentDate\" >= DATE '{today}')",
    }
    return tuple(
        f"{expressions[column]} {'DESC' if direction == 'DESC' else 'ASC'} NULLS LAST"
        for column, direction in sort_by if column in expressions)


def list_patients(engine: Engine, tenant_id: str, query: dict):
    where, params = ['p."deletedAt" IS NULL'], {"tenant": tenant_id}
    query = dict(query)
    with engine.connect() as conn:
        order_first: tuple[str, ...] = ()
        sort_by = query["sortBy"] or []
        if any(column in VISIT_COLUMNS for column, _ in sort_by):
            order_first = _visit_sorts(sort_by, detail.clinic_today(conn, tenant_id))
            query["sortBy"] = [o for o in sort_by if o[0] not in VISIT_COLUMNS] or None

        search = (query["search"] or "").strip()
        if re.fullmatch(r"[+0-9\s()-]+", search) and len(_national(search)) >= 4:
            where.append(
                "(regexp_replace(COALESCE(p.phone, ''), '\\D', '', 'g') LIKE :phone_search"
                ' OR p."patientNumber" ILIKE :phone_search)')
            params["phone_search"] = f"%{_national(search)}%"
            query["search"] = None

        # A clinic filters on its own status, not the overall one.
        status = (query["filter"] or {}).get("status")
        if isinstance(status, str):
            where.append("link.status = :clinic_status")
            params["clinic_status"] = status.split(":")[-1]
            query["filter"] = {k: v for k, v in query["filter"].items() if k != "status"}

        rows, meta, links = repo.paginate_patients(conn, query, where, params, order_first)
        ids = [str(row["id"]) for row in rows]
        stats = _visit_stats(conn, ids, tenant_id)
        statuses = _clinic_statuses(conn, ids, tenant_id)
    never = {"lastVisit": None, "totalVisits": 0, "nextAppointment": None}
    data = []
    for row in rows:
        key = str(row["id"])
        item = mapper.list_item(row, stats.get(key, never))
        item["status"] = statuses.get(key, row["status"])
        data.append(item)
    return data, meta, links


def _visit_stats(conn: Connection, ids: list[str], tenant_id: str) -> dict:
    if not ids:
        return {}
    rows = repo.visit_stat_rows(conn, {
        "t": tenant_id, "ids": ids, "last": list(detail.LAST_VISIT),
        "counted": list(detail.COUNTED), "upcoming": list(detail.UPCOMING),
        "today": detail.clinic_today(conn, tenant_id)})
    return {str(r[0]): {"lastVisit": r[1], "totalVisits": int(r[2] or 0), "nextAppointment": r[3]}
            for r in rows}


def find_family(engine: Engine, tenant_id: str, phone: str) -> list:
    normalized = _digits(phone)
    if not normalized:
        return []
    with engine.connect() as conn:
        family = _family(conn, normalized, tenant_id)
    return [{"id": str(m["id"]), "patientNumber": m["patientNumber"], "fullName": m["fullName"],
             "age": mapper.age(m["dateOfBirth"]), "gender": m["gender"],
             "familyRelation": m["familyRelation"]} for m in family]


def _intake_staff(conn: Connection, user: User, dto: dict) -> tuple:
    """Who recorded the consents: only a clinic user who answered one."""
    if user.type != "TENANT" or not any(key in dto for key in CONSENTS):
        return None, None
    profile = repo.staff_name_parts(conn, user.id)
    name = " ".join(p for p in ((v or "").strip() for v in profile or ()) if p)
    return user.id, name[:160] or None


def _intake_updates(current: dict, dto: dict, staff: tuple) -> None:
    for key in INTAKE_TEXT:
        if key in dto:
            current[key] = _trimmed(dto[key])
    if "concernAreas" in dto:
        current["concernAreas"] = _strings(dto["concernAreas"])
    answered = [key for key in CONSENTS if key in dto]
    for key in answered:
        current[key] = dto[key]
    # A "no" cannot stand beside a "yes" to the same question.
    if current.get("aiAssistConsent"):
        current["aiDeclined"] = False
    if answered:
        current["intakeCapturedAt"] = datetime.now()
        current["intakeCompletedByUserId"], current["intakeCompletedByName"] = staff
    for key in ("guardianName", "guardianRelationship"):
        if key in dto:
            current[key] = _trimmed(dto[key])


def _registration_branch(engine: Engine, user: User, active_branch: str | None) -> str | None:
    """The branch selected in the app if allowed, else the user's primary one."""
    try:
        with engine.connect() as conn:
            ids = resolve_scope(conn, user).branch_ids
            active = (active_branch or "").strip()
            branch_id = active if active in ids else (ids[0] if ids else None)
            if not branch_id:
                return None
            name = repo.branch_name(conn, branch_id, user.tenant_id)
        return _trimmed(name)
    except Exception:  # a lookup failure never blocks registration
        return None


def _insert(conn: Connection, table: str, values: dict) -> str:
    return repo.insert(conn, table, values)


def _update(conn: Connection, table: str, row_id, values: dict) -> None:
    repo.update(conn, table, row_id, values)


def _column(value):
    """Dates and ids compare as the text they were sent as."""
    if value is None or isinstance(value, (bool, list, datetime)):
        return value
    return str(value)


def _save_changes(conn: Connection, before: dict, after: dict) -> None:
    """TypeORM's save: only changed columns, and `updatedAt` only then."""
    changed = {k: v for k, v in after.items() if _column(v) != _column(before[k])}
    if changed:
        _update(conn, "patients", before["id"], changed)


def _ensure_link(conn: Connection, patient_id: str, user: User) -> None:
    link = repo.find_link(conn, patient_id, user.tenant_id)
    if not link:
        _insert(conn, "patient_tenant_links", {
            "patientId": patient_id, "tenantId": user.tenant_id,
            "createdBy": user.id, "updatedBy": user.id})
    elif str(link["updatedBy"]) != user.id:
        _update(conn, "patient_tenant_links", link["id"], {"updatedBy": user.id})


def _log(conn: Connection, request: Request, user: User, action: str, patient_id: str) -> None:
    log_activity(conn, request, user, action, "patient", patient_id, None,
                 {"patientId": patient_id})


def create_patient(request: Request, user: User, dto: dict) -> dict:
    engine = request.app.state.engine
    phone, email = _digits(dto.get("phone")), _email(dto.get("email"))
    _check_date_of_birth(dto.get("dateOfBirth"))
    _check_contact(dto)
    if not phone and not email:
        raise bad_request(f"{NO_CONTACT} for registration.")

    with engine.connect() as conn:
        # One number, a whole family - but never by accident.
        if phone and not dto.get("registerAsFamilyMember"):
            family = _family(conn, phone, user.tenant_id)
            if family:
                raise ApiError(409, "This mobile number is already registered to "
                               f"{_describe(family)}. Select the existing patient, or register"
                               " a new family member on this number.")
        # Email stays one person: it is the patient portal login.
        if email:
            owner = _email_owner(conn, email)
            if owner:
                here = str(owner["id"]) in _clinic_statuses(
                    conn, [str(owner["id"])], user.tenant_id)
                who = (f"{owner['fullName']} ({owner['patientNumber']})" if here
                       else "another patient")
                raise ApiError(409, f"This email is already registered to {who}."
                                    " Use a different email or leave it blank.")

    branch = ((dto.get("branch") or "").strip()
              or _registration_branch(engine, user, request.headers.get("x-active-branch-id")))
    relation = dto.get("familyRelation")
    if relation is None:
        relation = "Other" if dto.get("registerAsFamilyMember") else "Self"
    values = {
        "fullName": dto["fullName"].strip(),
        "normalizedPhone": phone,
        "normalizedEmail": email,
        "email": _email(dto.get("email")),
        "dateOfBirth": dto.get("dateOfBirth") or None,
        "familyRelation": relation,
        "insuranceExpiry": dto.get("insuranceExpiry") or None,
        "status": "ACTIVE",
        **{key: _trimmed(dto.get(key)) for key in ("phone", *BASIC_TEXT)},
        **{key: _strings(dto.get(key)) for key in BASIC_ARRAYS},
        "branch": branch,
    }
    with engine.begin() as conn:
        _intake_updates(values, dto, _intake_staff(conn, user, dto))
        patient_id = _insert(conn, "patients", values)
        _ensure_link(conn, patient_id, user)
        _log(conn, request, user, "CREATE", patient_id)
    publish_for_tenant(user.tenant_id)
    return build_detail(engine, patient_id, user.tenant_id)


def update_patient(request: Request, user: User, patient_id: str, dto: dict) -> dict:
    engine = request.app.state.engine
    with engine.connect() as conn:
        patient = find(conn, patient_id, user.tenant_id)
    phone = _digits(dto["phone"]) if "phone" in dto else patient["normalizedPhone"]
    email = _email(dto["email"]) if "email" in dto else patient["normalizedEmail"]
    _check_date_of_birth(dto.get("dateOfBirth"))
    _check_contact(dto, patient)
    if not phone and not email:
        raise bad_request(f"{NO_CONTACT}.")

    with engine.begin() as conn:
        # A family may share a number; email stays one person.
        if email and email != patient["normalizedEmail"]:
            owner = _email_owner(conn, email)
            if owner and owner["id"] != patient["id"]:
                raise bad_request("Another shared patient already exists for this email address.")
        current: dict = {
            "fullName": (dto.get("fullName") or "").strip() or patient["fullName"],
            "normalizedPhone": phone,
            "normalizedEmail": email,
        }
        for key in ("familyRelation", "dateOfBirth", "insuranceExpiry"):
            if key in dto:
                current[key] = dto[key] or None
        for key in BASIC_TEXT:
            if key in dto:
                current[key] = _trimmed(dto[key])
        for key in BASIC_ARRAYS:
            if key in dto:
                current[key] = _strings(dto[key])
        if "phone" in dto:
            current["phone"] = _trimmed(dto["phone"])
        if "email" in dto:
            current["email"] = _email(dto["email"])
        intake = {k: patient[k] for k in ("aiAssistConsent", "aiDeclined")}
        _intake_updates(intake, dto, _intake_staff(conn, user, dto))
        current.update(intake)
        _save_changes(conn, patient, current)
        _ensure_link(conn, str(patient["id"]), user)
        _log(conn, request, user, "UPDATE", str(patient["id"]))
    publish_for_tenant(user.tenant_id)
    return build_detail(engine, patient_id, user.tenant_id)


def update_notes(request: Request, user: User, patient_id: str, notes: str) -> dict:
    engine = request.app.state.engine
    with engine.begin() as conn:
        patient = find(conn, patient_id, user.tenant_id)
        _save_changes(conn, patient, {"notes": notes.strip() or None})
        _log(conn, request, user, "UPDATE", str(patient["id"]))
    return build_detail(engine, patient_id, user.tenant_id)


def update_status(request: Request, user: User, patient_id: str, status: str) -> dict:
    """This clinic's status; the overall one is inactive only when every clinic agrees."""
    engine = request.app.state.engine
    with engine.begin() as conn:
        patient = find(conn, patient_id, user.tenant_id)
        key = {"p": patient["id"], "t": user.tenant_id}
        repo.set_link_status(conn, key, status)
        active = repo.any_active_link(conn, key)
        _update(conn, "patients", patient["id"], {"status": "ACTIVE" if active else "INACTIVE"})
        _log(conn, request, user, "STATUS_CHANGE", str(patient["id"]))
    return build_detail(engine, patient_id, user.tenant_id)


def update_avatar(request: Request, user: User, patient_id: str, avatar: str) -> dict:
    engine = request.app.state.engine
    with engine.connect() as conn:
        patient = find(conn, patient_id, user.tenant_id)
    previous, following = patient["avatar"], None
    if avatar.strip():
        try:
            following = files.save_base64_image(avatar.strip(), user.tenant_id)
        except (ValueError, OSError):
            raise bad_request("Unable to save the patient photo.") from None
    with engine.begin() as conn:
        _save_changes(conn, patient, {"avatar": following})
        _log(conn, request, user, "UPDATE", str(patient["id"]))
    # The old file goes only once the new one is in place.
    if previous and previous.startswith("/public/"):
        files.delete_by_url(previous.split("?")[0], user.tenant_id)
    return build_detail(engine, patient_id, user.tenant_id)


def delete_patient(request: Request, user: User, patient_id: str) -> dict:
    with request.app.state.engine.begin() as conn:
        patient = find(conn, patient_id, user.tenant_id)
        key = {"p": patient["id"], "t": user.tenant_id}
        repo.soft_delete_link(conn, key)
        if not repo.any_link_left(conn, key):
            repo.soft_delete_patient(conn, key)
        _log(conn, request, user, "DELETE", str(patient["id"]))
    publish_for_tenant(user.tenant_id)
    return {"deleted": True}
