"""Clinic branches. Port of branches.service.ts (modules-tenant)."""

import logging

from sqlalchemy.engine import Connection, Engine

from app.core import tabular
from app.common.guards.auth import User
from app.core.branches import (
    TENANT_ADMIN_ROLES,
    allowed_branch_ids,
    assert_branch_allowed,
    resolve_scope,
)
from app.common.filters.errors import ApiError, bad_request, forbidden, not_found
from app.core.tabular import row_error_message
from app.common.guards.permissions import latest_subscription
from app.common.interceptors.response import iso_utc
from app.core.setup_guide_live import publish_for_tenant
from app.modules.branches.repository import branches_repository as repo
from app.modules.branches.dto.branches_dto import import_row
from app.modules.branches.entity.branches_entity import ADDRESS, CONTACT, EMAILS, FIELDS

logger = logging.getLogger("klinivate")


def _response(conn: Connection, row) -> dict:
    profiles = repo.count_profiles(conn, row["id"])
    assigned = repo.count_assignments(conn, row["tenantId"], row["id"])
    return {
        "id": str(row["id"]),
        **{key: row[key] for key in FIELDS},
        "staffCount": max(profiles, assigned),
        "patientCount": repo.count_patients(
            conn, row["tenantId"], row["name"], row["id"], row["isPrimary"]),
        "createdAt": iso_utc(row["createdAt"]),
        "updatedAt": iso_utc(row["updatedAt"]),
    }


def _find(conn: Connection, tenant_id: str, branch_id: str):
    rows = repo.find_all(conn, tenant_id, " AND b.id = :id", id=branch_id)
    if not rows:
        raise not_found("Branch not found")
    return rows[0]


def _assert_can_manage(conn: Connection, user: User, branch_id: str) -> None:
    if not resolve_scope(conn, user).tenant_wide:
        assert_branch_allowed(conn, user, branch_id)


def list_branches(engine: Engine, user: User, query: dict):
    requested = (query["filter"] or {}).get("branchId")
    with engine.connect() as conn:
        allowed = None
        if requested or not resolve_scope(conn, user).tenant_wide:
            # The branch list shows the whole clinic even while one branch is selected.
            allowed = allowed_branch_ids(conn, user, None, requested) or []
        rows, meta, links = repo.paginate_all(conn, query, user.tenant_id, allowed)
        return [_response(conn, row) for row in rows], meta, links


def list_options(engine: Engine, user: User) -> list[dict]:
    order = ' ORDER BY b."isPrimary" DESC, b.name ASC'
    with engine.connect() as conn:
        scope = resolve_scope(conn, user)
        if scope.tenant_wide:
            rows = repo.find_all(conn, user.tenant_id, ' AND b."isActive" = true' + order)
        elif not scope.branch_ids:
            rows = []
        else:
            rows = repo.find_all(
                conn, user.tenant_id,
                ' AND b."isActive" = true AND b.id = ANY(CAST(:ids AS uuid[]))' + order,
                ids=scope.branch_ids,
            )
    return [{"id": str(r["id"]), "name": r["name"], "code": r["code"],
             "isPrimary": r["isPrimary"], "isActive": r["isActive"]} for r in rows]


def _branch_limit(conn: Connection, tenant_id: str) -> int | None:
    """What the latest subscription allows; None is unlimited."""
    sub = latest_subscription(conn, tenant_id)
    if not sub:
        return None
    snapshot = sub["entitlementSnapshot"]
    if isinstance(snapshot, dict) and isinstance(snapshot.get("featureSlugs"), list):
        try:
            limit = int(snapshot.get("branchesLimit") or 0)
        except (TypeError, ValueError):
            limit = 0
    else:
        limit = repo.plan_branches_limit(conn, sub["planId"])
    return None if limit is None or limit < 0 else int(limit)


def _usage(conn: Connection, tenant_id: str) -> dict:
    used = repo.count_secondary_active(conn, tenant_id)
    limit = _branch_limit(conn, tenant_id)
    return {"usedBranches": used, "branchesLimit": limit,
            "remainingBranches": None if limit is None else max(0, limit - used)}


def get_usage(engine: Engine, user: User) -> dict:
    with engine.connect() as conn:
        return _usage(conn, user.tenant_id)


def get_branch(engine: Engine, user: User, branch_id: str) -> dict:
    with engine.connect() as conn:
        _assert_can_manage(conn, user, branch_id)
        return _response(conn, _find(conn, user.tenant_id, branch_id))


def _assert_can_create(conn: Connection, user: User) -> None:
    """Only the clinic's own administrator adds branches, whatever a role was granted."""
    role = None
    if user.type == "TENANT":
        role = repo.tenant_admin_role(conn, user.id, user.tenant_id)
    if (role or "").strip().lower() not in TENANT_ADMIN_ROLES:
        raise forbidden("Permission denied")


def _assert_unique(conn: Connection, tenant_id: str, column: str, value: str, exclude=None) -> None:
    rows = repo.find_all(conn, tenant_id, f" AND b.{column} = :value LIMIT 1", value=value)
    if rows and str(rows[0]["id"]) != str(exclude):
        raise bad_request(f"Branch {column} already exists.")


def _new_pharmacy_mode(conn: Connection, tenant_id: str) -> str | None:
    """Port of newBranchPharmacyMode: a new branch starts `off` rather than take a shared counter."""
    tenant = repo.tenant_pharmacy_mode(conn, tenant_id)
    if not tenant:
        return None

    def normal(mode):
        return mode if mode in ("off", "external") else "internal"

    hospital = normal(tenant["pharmacyMode"])
    if hospital == "external":
        return "off"
    if hospital != "internal":
        return None
    multiple = repo.multiple_pharmacies_enabled(conn, tenant_id)
    in_house = sum(
        normal(row) == "internal"
        for row in (
            mode or tenant["pharmacyMode"]
            for mode in repo.branch_pharmacy_modes(conn, tenant_id)
        )
    )
    return "off" if not multiple and in_house > 0 else None


def _clean(dto: dict, key: str) -> str | None:
    value = (dto.get(key) or "").strip()
    return (value.lower() if key in EMAILS else value) or None


def _create(conn: Connection, tenant_id: str, dto: dict) -> str:
    _assert_unique(conn, tenant_id, "name", dto["name"].strip())
    code = (dto.get("code") or "").strip().upper()
    if code:
        _assert_unique(conn, tenant_id, "code", code)

    # The clinic's very first branch is its primary one, which the plan does not count.
    is_primary = bool(dto.get("isPrimary")) or not repo.count_all(conn, tenant_id)
    if is_primary:
        repo.clear_primary(conn, tenant_id)
    else:
        usage = _usage(conn, tenant_id)
        if usage["branchesLimit"] is not None and usage["usedBranches"] >= usage["branchesLimit"]:
            raise bad_request("Branch limit reached for current plan.")

    active = dto.get("isActive")
    values = {key: _clean(dto, key) for key in CONTACT}
    values |= {key: dto[key].strip() for key in ADDRESS}
    values |= {
        "name": dto["name"].strip(), "code": code or None, "type": dto["type"],
        "isPrimary": is_primary, "isActive": True if active is None else active,
        "tenantId": tenant_id, "pharmacyMode": _new_pharmacy_mode(conn, tenant_id),
    }
    return repo.insert(conn, values)


def _update(conn: Connection, tenant_id: str, branch_id: str, dto: dict) -> None:
    row = _find(conn, tenant_id, branch_id)
    values = {key: row[key] for key in FIELDS}

    name = dto.get("name")
    if name is not None and name.strip().lower() != row["name"].strip().lower():
        _assert_unique(conn, tenant_id, "name", name.strip(), row["id"])
        values["name"] = name.strip()
    if "code" in dto:
        code = (dto["code"] or "").strip().upper()
        if (row["code"] or "") != code and code:
            _assert_unique(conn, tenant_id, "code", code, row["id"])
        values["code"] = code or None
    if dto.get("type") is not None:
        values["type"] = dto["type"]
    for key in ADDRESS:
        if dto.get(key) is not None:
            values[key] = dto[key].strip() or None
    for key in CONTACT:
        if key in dto:
            values[key] = _clean(dto, key)
    # An explicit null reaches the not-null column here, exactly as it does in NestJS.
    if "isActive" in dto:
        values["isActive"] = dto["isActive"]
    if "isPrimary" in dto:
        if dto["isPrimary"]:
            repo.clear_primary(conn, tenant_id, row["id"])
        values["isPrimary"] = dto["isPrimary"]

    if values != {key: row[key] for key in FIELDS}:
        repo.update(conn, {**values, "id": branch_id, "tenant": tenant_id})


def create_branch(engine: Engine, user: User, dto: dict) -> dict:
    with engine.begin() as conn:
        _assert_can_create(conn, user)
        branch_id = _create(conn, user.tenant_id, dto)
    publish_for_tenant(user.tenant_id)
    with engine.connect() as conn:
        return _response(conn, _find(conn, user.tenant_id, branch_id))


def update_branch(engine: Engine, user: User, branch_id: str, dto: dict) -> dict:
    with engine.begin() as conn:
        _assert_can_manage(conn, user, branch_id)
        _update(conn, user.tenant_id, branch_id, dto)
    publish_for_tenant(user.tenant_id)
    with engine.connect() as conn:
        return _response(conn, _find(conn, user.tenant_id, branch_id))


def delete_branch(engine: Engine, user: User, branch_id: str) -> dict:
    with engine.begin() as conn:
        _assert_can_manage(conn, user, branch_id)
        result = _response(conn, _find(conn, user.tenant_id, branch_id))
        if result["isPrimary"]:
            raise bad_request(
                "Primary branch cannot be deleted. Assign another primary branch first."
            )
        if result["staffCount"] > 0:
            raise bad_request(
                f'Cannot delete "{result["name"]}" because staff are still assigned to it.'
            )
        repo.delete(conn, user.tenant_id, branch_id)
    publish_for_tenant(user.tenant_id)
    return result


def import_template(file_format: str | None) -> dict:
    return tabular.build_template(file_format, "branch-import-template", "Branches", {
        "name": "Klinivate MG Road", "code": "MGR", "type": "clinic", "street": "12 MG Road",
        "city": "Bengaluru", "state": "Karnataka", "zip": "560001", "country": "India",
        "phone": "+919876543210", "email": "mgroad@example.com", "operatingHours": "09:00-18:00",
        "managerName": "Clinic Manager", "managerEmail": "manager@example.com",
        "managerPhone": "+919876543211", "description": "Main outpatient branch",
        "isPrimary": False, "isActive": True,
    })


def import_branches(engine: Engine, user: User, filename: str, data: bytes,
                    check_row) -> dict:
    """`check_row` returns the first fault in a row's values, or None."""
    with engine.connect() as conn:
        _assert_can_create(conn, user)
    result = {"createdCount": 0, "updatedCount": 0, "successCount": 0, "failureCount": 0,
              "rowErrors": []}
    rows = tabular.parse_rows(filename, data, ("name", "type", *ADDRESS))
    for index, row in enumerate(rows):
        try:
            dto = import_row(row)
            fault = check_row(dto)
            if fault:
                raise bad_request(fault)
            code = dto.get("code", "").strip().upper()
            match, value = (
                (" AND b.code = :value", code) if code
                else (" AND LOWER(b.name) = :value", dto["name"].strip().lower())
            )
            with engine.begin() as conn:
                existing = repo.find_all(conn, user.tenant_id, match + " LIMIT 1", value=value)
                if existing:
                    _update(conn, user.tenant_id, str(existing[0]["id"]), dto)
                else:
                    _create(conn, user.tenant_id, dto)
            publish_for_tenant(user.tenant_id)
            result["updatedCount" if existing else "createdCount"] += 1
            result["successCount"] += 1
        except Exception as error:  # one bad row must not stop the file
            if not isinstance(error, ApiError):
                logger.error("Branch import row failed", exc_info=error)
            result["failureCount"] += 1
            result["rowErrors"].append({
                "row": index + 2,
                "message": row_error_message(error),
            })
    return result
