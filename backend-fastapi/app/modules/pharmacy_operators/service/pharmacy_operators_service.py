"""Outside operators a hospital rents its pharmacy to, and the pharmacy setting.
Port of pharmacy-operators.service.ts."""

import datetime as dt
import json
import os
import re
import secrets

from fastapi import Request
from sqlalchemy.engine import Connection

from app.core import branches as branch_scope
from app.core.activity import log_activity
from app.common.guards.auth import User
from app.common.filters.errors import bad_request, forbidden, not_found
from app.core.passwords import hash_password
from app.core.pharmacy_roles import PHARMACY_ADMIN_ROLE_NAME, is_pharmacy_role_permission
from app.common.interceptors.response import iso_utc
from app.core.tenants import OPERATOR_TYPE, is_operator
from app.modules.pharmacy_operators.repository import pharmacy_operators_repository as repo
from app.modules.pharmacy_operators.entity.pharmacy_operators_entity import EXPORT_WINDOW_DAYS, ROLE_DESCRIPTION


def _assert_hospital(conn: Connection, user: User):
    tenant = repo.find_tenant(conn, user.tenant_id)
    if not tenant or is_operator(dict(tenant)):
        raise forbidden("Only a hospital can manage pharmacy operators.")
    return tenant


def _assert_tenant_wide(scope, action: str) -> None:
    if not scope.tenant_wide:
        raise forbidden(
            f"Only a hospital-wide admin can {action}. You manage the pharmacy at your own branch.")


def _mode(value) -> str:
    return value if value in ("off", "external") else "internal"


def _effective(tenant, branch) -> tuple[str, str | None]:
    """(mode, operator id) running the pharmacy at a branch."""
    inherited = not branch["pharmacyMode"]
    source = tenant if inherited else branch
    mode = _mode(source["pharmacyMode"])
    operator = source["pharmacyOperatorId"] if mode == "external" else None
    return mode, str(operator) if operator else None


def _visible_ids(conn: Connection, host, scope) -> set | None:
    """The operators a branch admin may see; None means all of them."""
    if scope.tenant_wide:
        return None
    host_id = str(host["id"])
    visible = set()
    for branch in repo.host_branches(conn, host_id):
        operator = _effective(host, branch)[1]
        if str(branch["id"]) in scope.branch_ids and operator:
            visible.add(operator)
    rows = repo.operator_branch_links(conn, host_id)
    visible |= {str(t) for t, hosted in rows if hosted and str(hosted) in scope.branch_ids}
    return visible


def _response(conn: Connection, operator) -> dict:
    tenant_id = str(operator["id"])
    branch = repo.primary_branch(conn, tenant_id)
    staff = repo.staff_count(conn, tenant_id)
    admin = repo.pharmacy_admin(conn, tenant_id)
    host_branch = None
    if branch and branch["hostBranchId"]:
        host_branch = repo.branch_name(conn, str(branch["hostBranchId"]))
    suspended = operator["suspendedAt"]
    suspended = suspended.astimezone(dt.UTC) if suspended else None
    return {
        "id": str(operator["id"]),
        "name": operator["name"],
        "status": operator["status"],
        "suspendedAt": iso_utc(suspended),
        "exportClosesAt": iso_utc(suspended + dt.timedelta(days=EXPORT_WINDOW_DAYS))
        if suspended else None,
        "hostBranchId": str(host_branch["id"]) if host_branch else None,
        "hostBranchName": host_branch["name"] if host_branch else None,
        "admin": {
            "name": " ".join(x for x in (admin["firstName"], admin["lastName"]) if x) or None,
            "email": admin["email"],
            "phone": admin["phoneNumber"],
        } if admin else None,
        "staffCount": staff,
        "createdAt": iso_utc(operator["createdAt"]),
        "updatedAt": iso_utc(operator["updatedAt"]),
    }


def _find_operator(conn: Connection, host_id: str, operator_id: str):
    row = repo.find_operator(conn, host_id, operator_id)
    if not row:
        raise not_found("Pharmacy operator not found")
    return row


def _list(conn: Connection, user: User) -> list:
    host = _assert_hospital(conn, user)
    visible = _visible_ids(conn, host, branch_scope.resolve_scope(conn, user))
    rows = repo.list_operators(conn, str(host["id"]))
    return [_response(conn, row) for row in rows
            if visible is None or str(row["id"]) in visible]


def list_operators(request: Request, user: User) -> list:
    with request.app.state.engine.connect() as conn:
        return _list(conn, user)


def _get(conn: Connection, user: User, operator_id: str) -> dict:
    host = _assert_hospital(conn, user)
    operator = _find_operator(conn, str(host["id"]), operator_id)
    visible = _visible_ids(conn, host, branch_scope.resolve_scope(conn, user))
    if visible is not None and str(operator["id"]) not in visible:
        raise not_found("Pharmacy operator not found")
    return _response(conn, operator)


def get_operator(request: Request, user: User, operator_id: str) -> dict:
    with request.app.state.engine.connect() as conn:
        return _get(conn, user, operator_id)


def _unique_slug(conn: Connection, host_slug: str, name: str) -> str:
    part = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")[:30]
    for _ in range(5):
        slug = f"{host_slug}--{part}-{secrets.token_hex(2)}"
        if not repo.slug_exists(conn, slug):
            return slug
    raise bad_request("Could not allocate an operator id.")


def _pharmacy_admin_role(conn: Connection, tenant_id: str) -> str:
    """createTenantPredefinedRoles with pharmacyOnly."""
    permissions = repo.tenant_permissions(conn)
    if not permissions:
        raise bad_request("Tenant permissions are not configured in the system.")
    role_id = repo.insert(conn, "roles", {
        "tenantId": tenant_id, "name": PHARMACY_ADMIN_ROLE_NAME, "description": ROLE_DESCRIPTION,
        "isPrimary": 1, "scope": "pharmacy"})
    for permission_id, slug in permissions:
        if is_pharmacy_role_permission(slug):
            repo.insert_role_permission(conn, role_id, str(permission_id))
    return role_id


def create_operator(request: Request, user: User, body: dict) -> dict:
    engine = request.app.state.engine
    name = body["name"].strip()
    admin_email = body["adminEmail"].strip().lower()
    admin_name = body["adminName"].strip()
    phone = (body.get("adminPhone") or "").strip() or None
    with engine.connect() as conn:
        host = _assert_hospital(conn, user)
        host_id = str(host["id"])
        host_branch = repo.find_active_branch(conn, body["hostBranchId"], host_id)
        if not host_branch:
            raise bad_request("Choose an active branch of this hospital.")
        scope = branch_scope.resolve_scope(conn, user)
        if not scope.tenant_wide and str(host_branch["id"]) not in scope.branch_ids:
            raise forbidden("You can add an operator only for your own branch.")
        if repo.email_taken(conn, admin_email, host_id):
            raise bad_request("This email is already in use.")
    password = hash_password(body["adminPassword"])
    gstin = body.get("gstin")
    with engine.begin() as conn:
        tenant_id = repo.insert(conn, "tenants", {
            "name": name, "slug": _unique_slug(conn, host["slug"], body["name"]),
            "type": OPERATOR_TYPE, "status": "active", "planId": None, "hostTenantId": host_id,
            "suspendedAt": None})
        repo.insert(conn, "tenant_profiles", {
            "tenantId": tenant_id, "industry": "pharmacy",
            "country": (host_branch["country"] or "").strip() or "India",
            "billingEmail": admin_email, "notes": None})
        # The operator's own branch, inside the hospital branch it serves.
        branch_id = repo.insert(conn, "branches", {
            "tenantId": tenant_id, "name": name, "code": None, "type": "clinic",
            **{key: host_branch[key] for key in ("street", "city", "state", "zip", "country")},
            "phone": phone, "email": admin_email, "managerName": admin_name,
            "managerEmail": admin_email, "managerPhone": phone, "isPrimary": True,
            "isActive": True, "hostBranchId": str(host_branch["id"])})
        gateway = {"tenantId": tenant_id, "razorpayEnabled": True, "razorpayTestMode": True}
        key = os.environ.get("DEFAULT_TENANT_RAZORPAY_PUBLISHABLE_KEY", "").strip()
        secret = os.environ.get("DEFAULT_TENANT_RAZORPAY_SECRET_KEY", "").strip()
        if key and secret:
            gateway |= {"razorpayPublishableKey": key, "razorpaySecretKey": secret}
        repo.insert(conn, "payment_gateway_settings", gateway)
        state = re.match(r"[0-9]{2}", (gstin or "").strip())
        repo.insert(conn, "pharmacy_gst_profiles", {
            "tenantId": tenant_id, "branchId": None, "legalName": name, "tradeName": name,
            "gstin": (gstin or "").strip() or None, "stateCode": state[0] if state else None,
            "drugLicense20": (body.get("drugLicense20") or "").strip() or None,
            "drugLicense21": (body.get("drugLicense21") or "").strip() or None,
            "city": host_branch["city"], "state": host_branch["state"],
            "pincode": host_branch["zip"], "addressLine": host_branch["street"]})
        role_id = _pharmacy_admin_role(conn, tenant_id)
        admin_id = repo.insert(conn, "users", {
            "email": admin_email, "password": password, "userType": "TENANT",
            "tenantId": tenant_id, "roleId": role_id, "isActive": True,
            "mustChangePassword": True})
        first, *rest = admin_name.split() or [""]
        repo.insert(conn, "user_profiles", {
            "userId": admin_id, "firstName": first, "lastName": " ".join(rest),
            "phoneNumber": phone, "jobRole": PHARMACY_ADMIN_ROLE_NAME, "branchId": branch_id})
        repo.insert(conn, "user_branch_assignments", {
            "tenantId": tenant_id, "userId": admin_id, "branchId": branch_id, "isPrimary": True})
        copy = bool(body.get("copyMedicineCatalogue"))
        if copy:
            repo.copy_catalogue(conn, host_id, tenant_id)
        log_activity(conn, request, user, "CREATE", "pharmacy_operator", tenant_id, None, {
            "name": name, "hostBranchId": str(host_branch["id"]), "adminEmail": admin_email,
            "copyMedicineCatalogue": copy})
    return get_operator(request, user, tenant_id)


def _revoke_sessions(conn: Connection, request: Request, user: User, tenant_id: str) -> None:
    ids = repo.member_ids(conn, tenant_id)
    for member_id in map(str, ids):
        revoked = repo.revoke_member_sessions(conn, user.id, member_id)
        if revoked:
            log_activity(conn, request, user, "STATUS_CHANGE", "user_session", member_id, None, {
                "revoked": True, "scope": "all", "targetUserId": member_id,
                "reason": "admin_revoked", "revokedCount": revoked, "keptSessionId": None})


def set_status(request: Request, user: User, operator_id: str, status: str) -> dict:
    """Suspending signs everyone at the operator out; they keep read-only access to
    export their data for the window."""
    engine = request.app.state.engine
    with engine.begin() as conn:
        host = _assert_hospital(conn, user)
        _assert_tenant_wide(
            branch_scope.resolve_scope(conn, user),
            "suspend an operator" if status == "suspended" else "reactivate an operator")
        operator = _find_operator(conn, str(host["id"]), operator_id)
        if operator["status"] == status:
            return _response(conn, operator)
        repo.update_status(conn, operator_id, status,
                           dt.datetime.now() if status == "suspended" else None)
        if status == "suspended":
            _revoke_sessions(conn, request, user, operator_id)
        log_activity(conn, request, user, "STATUS_CHANGE", "pharmacy_operator", operator_id,
                     {"status": operator["status"]}, {"status": status})
    return get_operator(request, user, operator_id)


def _management(conn: Connection, user: User) -> dict:
    host = _assert_hospital(conn, user)
    scope = branch_scope.resolve_scope(conn, user)
    rows = repo.active_host_branches(conn, str(host["id"]))
    branches = []
    for row in rows:
        if not scope.tenant_wide and str(row["id"]) not in scope.branch_ids:
            continue
        mode, operator = _effective(host, row)
        own = row["pharmacyOperatorId"] if row["pharmacyMode"] else None
        branches.append({
            "branchId": str(row["id"]), "branchName": row["name"], "isPrimary": row["isPrimary"],
            "mode": _mode(row["pharmacyMode"]) if row["pharmacyMode"] else None,
            "operatorId": str(own) if own else None,
            "effectiveMode": mode, "effectiveOperatorId": operator})
    chosen = host["pharmacyOperatorId"]
    return {
        "canManageHospitalWide": scope.tenant_wide,
        "global": {"mode": _mode(host["pharmacyMode"]),
                   "operatorId": str(chosen) if chosen else None},
        "branches": branches,
        "operators": _list(conn, user),
    }


def get_management(request: Request, user: User) -> dict:
    with request.app.state.engine.connect() as conn:
        return _management(conn, user)


def _shared_stock_problem(before: list, after: list, multiple: bool) -> str | None:
    """A single-pharmacy hospital keeps one stock: no second in-house branch."""
    if multiple or len(after) <= 1 or len(after) <= len(before):
        return None
    return (f"{', '.join(after)} would all run the hospital's pharmacy, but the hospital runs a"
            " single pharmacy, so they would sell from one stock. Turn on multiple pharmacies in"
            " the pharmacy app (Administration → Pharmacies), or run the pharmacy in-house at one"
            " branch only.")


def _internal(tenant, branches: list) -> list:
    return [b["name"] for b in branches if _effective(tenant, b)[0] == "internal"]


def update_management(request: Request, user: User, body: dict) -> dict:
    """`external` needs one of the hospital's operators; any other mode clears it.
    Branches not sent keep what they have."""
    engine = request.app.state.engine
    with engine.begin() as conn:
        host = _assert_hospital(conn, user)
        host_id = str(host["id"])
        scope = branch_scope.resolve_scope(conn, user)
        visible = _visible_ids(conn, host, scope)
        operators = {
            str(row["id"]) for row in repo.live_operators(conn, host_id)
            if visible is None or str(row["id"]) in visible}

        def resolve(mode, operator_id, where: str):
            if mode != "external":
                return None
            if not operator_id or operator_id not in operators:
                raise bad_request(
                    f"Choose the outside operator who runs the pharmacy ({where}).")
            return operator_id

        branches = repo.host_branches(conn, host_id)
        by_id = {str(b["id"]): b for b in branches}
        for row in body["branches"]:
            if row["branchId"] not in by_id:
                raise bad_request("One of the branches was not found.")
            if not scope.tenant_wide and row["branchId"] not in scope.branch_ids:
                raise forbidden("You can change the pharmacy only at your own branch.")

        # A branch admin's save leaves the hospital-wide setting as it is. A missing
        # `global` fails here for an admin, as in NestJS (500).
        if scope.tenant_wide:
            mode = body["global"]["mode"]
            operator = resolve(mode, body["global"].get("operatorId"), "hospital-wide")
        else:
            mode = _mode(host["pharmacyMode"])
            operator = host["pharmacyOperatorId"] and str(host["pharmacyOperatorId"])
        changed = {row["branchId"]: row for row in body["branches"]}
        after = []
        for branch in branches:
            row = changed.get(str(branch["id"]))
            after.append(branch if row is None else {
                "name": branch["name"], "pharmacyMode": row.get("mode"),
                "pharmacyOperatorId": row.get("operatorId")})
        multiple = repo.multiple_pharmacies_enabled(conn, host_id)
        problem = _shared_stock_problem(
            _internal(host, branches),
            _internal({"pharmacyMode": mode, "pharmacyOperatorId": operator}, after),
            bool(multiple))
        if problem:
            raise bad_request(problem)

        def stored(value):
            return str(value) if value else None

        before = {
            "global": {"mode": host["pharmacyMode"],
                       "operatorId": stored(host["pharmacyOperatorId"])},
            "branches": [{
                "branchId": row["branchId"], "mode": by_id[row["branchId"]]["pharmacyMode"],
                "operatorId": stored(by_id[row["branchId"]]["pharmacyOperatorId"]),
            } for row in body["branches"]],
        }
        repo.update_tenant_pharmacy(conn, host_id, mode, operator)
        for row in body["branches"]:
            branch_mode = row.get("mode")
            repo.update_branch_pharmacy(
                conn, host_id, row["branchId"], branch_mode,
                resolve(branch_mode, row.get("operatorId"), by_id[row["branchId"]]["name"]))
        log_activity(conn, request, user, "UPDATE", "pharmacy_management", host_id, before, {
            "global": {"mode": mode, "operatorId": operator},
            "branches": json.loads(json.dumps(body["branches"]))})
    return get_management(request, user)
