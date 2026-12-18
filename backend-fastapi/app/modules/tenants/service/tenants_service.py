"""Platform-admin clinic management. Port of tenants.service.ts and tenants.repository.ts."""

import base64
import calendar
import hashlib
import json
import logging
import os
import random
import re
import secrets
from datetime import UTC, datetime, timedelta
from decimal import ROUND_HALF_UP, Decimal
from functools import lru_cache
from pathlib import Path
from urllib.parse import quote

from fastapi import Request
from sqlalchemy.engine import Connection, Engine
from sqlalchemy.exc import IntegrityError

from app.core import mailer, staff_notice
from app.core.cross_tenant_audit import write_log
from app.common.guards.auth import User
from app.core.pharmacy_roles import is_pharmacy_role_permission
from app.common.filters.errors import ApiError, bad_request, forbidden, not_found
from app.common.interceptors.response import iso_utc
from app.core.tenants import is_tenant_access_open
from app.modules.tenants.repository import tenants_repository as repo
from app.modules.tenants.entity.tenants_entity import (RESERVED_SLUGS, SETUP_TTL_HOURS, SLUG_TAKEN,
                                        SNAPSHOT_LIMITS)

logger = logging.getLogger("klinivate")

@lru_cache
def bootstrap_data() -> dict:
    return json.loads((Path(__file__).parents[1] / "data.json").read_text("utf-8"))


def _trim_slug(slug: str) -> str:
    return slug.strip().lower()


def split_name(full: str) -> tuple[str, str]:
    first, *rest = re.sub(r"\s+", " ", full.strip()).split(" ")
    return first, " ".join(rest)


# ---------------------------------------------------------------- reads

def _tenant(conn: Connection, tenant_id, with_deleted: bool = False) -> dict | None:
    return repo.find_tenant(conn, tenant_id, with_deleted)


def _admin(conn: Connection, tenant_id) -> dict | None:
    return repo.find_admin(conn, tenant_id)


def admin_response(admin: dict | None) -> dict | None:
    if not admin:
        return None
    name = f"{(admin['firstName'] or '').strip()} {(admin['lastName'] or '').strip()}".strip()
    return {"id": str(admin["id"]), "fullName": name or admin["email"], "email": admin["email"],
            "phoneNumber": admin["phoneNumber"],
            "roleId": str(admin["roleId"]) if admin["roleId"] else None}


def _user_counts(conn: Connection, ids: list) -> dict:
    return {str(t): n for t, n in repo.user_counts(conn, ids)}


def _as_utc(value: datetime | None) -> str | None:
    if value and value.tzinfo:
        value = value.astimezone(UTC)
    return iso_utc(value)


def _last_active(conn: Connection, ids: list) -> dict:
    return {str(t): _as_utc(at) for t, at in repo.last_active(conn, ids)}


def tenant_response(tenant: dict, admin: dict | None, user_count: int = 0, last_active=None) -> dict:
    plan, profile = tenant["plan"], tenant["profile"]
    return {
        "id": str(tenant["id"]), "name": tenant["name"], "slug": tenant["slug"],
        "type": tenant["type"],
        "status": "deleted" if tenant["deletedAt"] else tenant["status"],
        "planId": str(tenant["planId"]) if tenant["planId"] else None,
        "plan": {"id": str(plan["id"]), "name": plan["name"],
                 "storageLimitGb": plan["storageLimitGb"]} if plan else None,
        "profile": {"tenantId": str(profile["tenantId"]),
                    **{k: profile[k] for k in ("industry", "country", "billingEmail", "notes")}}
        if profile else None,
        "admin": admin_response(admin),
        "userCount": user_count,
        "lastActiveAt": last_active,
        "createdAt": iso_utc(tenant["createdAt"]),
        "updatedAt": iso_utc(tenant["updatedAt"]),
    }


def is_slug_available(engine: Engine, slug: str) -> bool:
    normalized = _trim_slug(slug)
    if normalized in RESERVED_SLUGS:
        return False
    with engine.connect() as conn:
        return not repo.slug_exists(conn, normalized)


def list_options(engine: Engine, search: str | None) -> list[dict]:
    params, extra = {}, ""
    wanted = (search or "").strip().lower()
    if wanted:
        params["search"] = f"%{wanted}%"
        extra = " AND (lower(t.name) LIKE :search OR lower(t.slug) LIKE :search)"
    with engine.connect() as conn:
        rows = repo.list_options(conn, params, extra)
    return [{**row, "id": str(row["id"])} for row in rows]


def list_tenants(engine: Engine, query: dict):
    """`filter.status=$eq:deleted` means "deleted clinics only", not a stored status."""
    deleted_only = False
    filters = query["filter"]
    if filters and "status" in filters:
        value = filters["status"]
        values = value if isinstance(value, list) else [value]
        deleted_only = any(v.strip().lower() == "$eq:deleted" for v in values)
        if deleted_only:
            query = {**query, "filter": {k: v for k, v in filters.items() if k != "status"}}
    with engine.connect() as conn:
        rows, meta, links = repo.paginate_tenants(conn, query, deleted_only)
        ids = [str(row["id"]) for row in rows]
        counts, active = _user_counts(conn, ids), _last_active(conn, ids)
        data = [
            tenant_response(_tenant(conn, key, deleted_only), _admin(conn, key),
                            counts.get(key, 0), active.get(key))
            for key in ids
        ]
    return data, meta, links


def get_tenant(engine: Engine, tenant_id: str) -> dict:
    with engine.connect() as conn:
        tenant = _tenant(conn, tenant_id, with_deleted=True)
        if not tenant:
            raise not_found("Tenant not found")
        key = str(tenant["id"])
        return tenant_response(tenant, _admin(conn, key), _user_counts(conn, [key]).get(key, 0),
                               _last_active(conn, [key]).get(key))


# ---------------------------------------------------------------- shared write rules

def _assert_slug_free(conn: Connection, slug: str, exclude=None) -> None:
    if slug in RESERVED_SLUGS:
        raise bad_request("This slug is reserved and cannot be used.")
    found = repo.find_slug_owner(conn, slug, exclude)
    if found and found["deletedAt"]:
        raise bad_request("This subdomain belongs to a deleted clinic and cannot be reused.")
    if found:
        raise bad_request(SLUG_TAKEN)


def _slug_violation(error: IntegrityError) -> bool:
    diag = getattr(error.orig, "diag", None)
    return bool(diag) and getattr(error.orig, "pgcode", None) == "23505" and (
        diag.constraint_name == "UQ_2310ecc5cb8be427097154b18fc"
        or (diag.table_name == "tenants" and (diag.message_detail or "").startswith("Key (slug)=")))


def _email_taken(conn: Connection, email: str, tenant_id=None, exclude=None) -> bool:
    """A platform admin's email is taken everywhere; a staff email within its sign-in address."""
    params = {"e": email.strip().lower(), "x": exclude, "t": tenant_id}
    if repo.admin_email_taken(conn, params):
        return True
    if not tenant_id:
        return False
    host = repo.host_tenant_id(conn, params)
    root = str(host or tenant_id)
    group = [root, str(tenant_id), *(str(v) for v in repo.hosted_tenant_ids(conn, root))]
    return repo.tenant_email_taken(conn, params, group)


def _number(value):
    number = float(value or 0)
    return int(number) if number.is_integer() else number


def capture_entitlements(conn: Connection, plan_id) -> dict | None:
    """A plan's current terms, frozen onto the subscription that buys it."""
    plan = repo.find_plan(conn, plan_id)
    if not plan:
        return None
    slugs = repo.plan_feature_slugs(conn, plan_id)
    return {"version": 1, "planId": str(plan["id"]), "planName": plan["name"],
            "capturedAt": iso_utc(datetime.now(UTC)),
            "featureSlugs": sorted({s for s in slugs if s}),
            **{k: _number(plan[k]) for k in SNAPSHOT_LIMITS}}


def _end_sessions(conn: Connection, request: Request, user: User, tenant_id, reason: str) -> None:
    staff = repo.tenant_user_ids(conn, tenant_id)
    for staff_id in staff:
        count = repo.revoke_sessions(conn, user.id, reason, staff_id)
        if count:
            write_log(conn, request, user, user.tenant_id, "STATUS_CHANGE", "user_session",
                      str(staff_id), None,
                      {"revoked": True, "scope": "all", "targetUserId": str(staff_id),
                       "reason": reason, "revokedCount": count, "keptSessionId": None})


def _entity(row: dict) -> dict:
    """A TypeORM entity as maskSensitiveFields journals it: Dates become {}."""
    def value(v):
        if isinstance(v, datetime):
            return {}
        if isinstance(v, dict):
            return _entity(v) if "createdAt" in v else v
        if isinstance(v, Decimal):
            return f"{v:f}"
        return v if v is None or isinstance(v, (str, int, float, bool, list)) else str(v)

    return {k: value(v) for k, v in row.items()}


def _notify_account_change(engine: Engine, tenant_id: str, actor_id: str, previous=None,
                           status=None, plan_name=None) -> None:
    lines, kind = [], "info"
    if status and status != previous:
        word = status.lower()
        if word == "active":
            lines.append("Klinivate approved your clinic account. It is now active."
                         if (previous or "").lower().startswith("pending")
                         else "Klinivate activated your clinic account.")
            kind = "success"
        elif word == "suspended":
            lines.append("Klinivate suspended your clinic account. Contact Klinivate support to"
                         " restore access.")
            kind = "warning"
        else:
            lines.append('Klinivate changed your clinic account status to'
                         f' "{status.replace("_", " ")}".')
            kind = "warning"
    if plan_name:
        lines.append(f"Your clinic is now on the {plan_name} plan.")
    if not lines:
        return
    staff_notice.notify_directors(
        engine, tenant_id, "tenant_account_changed", actor_id,
        title="Clinic account updated by Klinivate", message=" ".join(lines),
        entityType="tenant_account", entityId=tenant_id, actionLabel="Open subscription",
        actionUrl="/subscription/management", type=kind)


# ---------------------------------------------------------------- create

def _money(value: float) -> Decimal:
    return Decimal(value).quantize(Decimal("0.01"), ROUND_HALF_UP)


def _pricing(plan: dict, months) -> dict:
    if not float(months).is_integer() or months < 1:
        raise bad_request("Invalid subscription duration selected.")
    months = int(months)
    option = next((o for o in plan["durationOptions"] or []
                   if o.get("durationMonths") == months), None)
    if not option:
        raise bad_request("Subscription duration must match the selected plan options.")
    try:
        price = float(option.get("pricePerMonth"))
    except (TypeError, ValueError):
        raise bad_request("Invalid plan price configuration.") from None
    if not 0 <= price < float("inf"):
        raise bad_request("Invalid plan price configuration.")
    subtotal = float(_money(price * months))
    tax = float(_money(subtotal * 0.18))
    return {"months": months, "price": _money(price), "subtotal": _money(subtotal),
            "tax": _money(tax), "total": _money(float(_money(subtotal + tax)))}


def _add_months(start: datetime, months: int) -> datetime:
    """Date.setMonth: a day past the month's end spills into the next month."""
    year, month = divmod(start.month - 1 + months, 12)
    year, month = start.year + year, month + 1
    last = calendar.monthrange(year, month)[1]
    if start.day <= last:
        return start.replace(year=year, month=month)
    return start.replace(year=year, month=month, day=last) + timedelta(days=start.day - last)


def _insert(conn: Connection, table: str, values: dict) -> str:
    return repo.insert(conn, table, values)


def seed_system_masters(conn: Connection) -> None:
    data = bootstrap_data()
    for code, description in data["diagnoses"]:
        repo.upsert_diagnosis(conn, code, description)
    for table, entries in data["masters"].items():
        for name, description in entries:
            found = repo.find_master(conn, table, name.strip().lower())
            if not found:
                _insert(conn, table, {"name": name, "description": description, "isActive": True})
                continue
            repo.refresh_master(conn, table, description, found["id"])


def _with_navigation(slugs: list, available: dict) -> list:
    """Holding a tab's permissions grants the tab itself (withNavigationPermissions)."""
    held = set(slugs)
    extra = (f"tenant:{feature}:read" for feature, older in bootstrap_data()["navigation"]
             if held.intersection(older))
    return list(dict.fromkeys([*slugs, *(s for s in extra if s in available)]))


def create_roles(conn: Connection, tenant_id: str) -> list[dict]:
    permissions = repo.tenant_permissions(conn)
    if not permissions:
        raise bad_request("Tenant permissions are not configured in the system.")
    created = []
    for config in bootstrap_data()["roles"]:
        name = config["name"]
        # The Director holds everything the database knows, not only the exported list.
        if name == "Director":
            slugs = list(permissions)
        elif name == "Pharmacy Admin":  # built from the catalogue, like the Director
            slugs = [s for s in permissions if is_pharmacy_role_permission(s)]
        else:
            slugs = [s for s in config["permissionSlugs"] if s in permissions]
        if name not in ("Director", "Pharmacy Admin"):
            slugs = _with_navigation(slugs, permissions)
        role_id = _insert(conn, "roles", {
            "tenantId": tenant_id, "name": name, "description": config["description"],
            "isPrimary": 1, "scope": config.get("scope") or "emr"})
        if slugs:
            repo.grant_permissions(conn, [{"r": role_id, "p": permissions[s]} for s in slugs])
        created.append({"id": role_id, "name": name})
    return created


def _password_hash() -> str:
    """An argon2id string nobody holds the password of; the owner sets one from the email link."""
    part = lambda n: base64.b64encode(secrets.token_bytes(n)).decode().rstrip("=")
    return f"$argon2id$v=19$m=65536,t=3,p=4${part(16)}${part(32)}"


def _public_url(slug: str) -> str | None:
    root = (os.environ.get("ROOT_DOMAIN", "").strip()
            or os.environ.get("NEXT_PUBLIC_ROOT_DOMAIN", "").strip())
    if not root or not slug.strip():
        return None
    scheme = "http" if root.startswith("localhost") or "localtest.me" in root else "https"
    return f"{scheme}://{slug.strip()}.{root}"


def _setup_email(engine: Engine, tenant: dict, email: str, contact: str, token: str):
    """(sent, error). The clinic is already committed, so this never raises."""
    url = _public_url(tenant["slug"])
    if not url:
        logger.error("Tenant %s was created but no setup email was sent: ROOT_DOMAIN is not set",
                     tenant["id"])
        return False, ("The server has no public web address configured (ROOT_DOMAIN), so the"
                       " clinic link could not be built.")
    setup = f"{url}/reset-password?token={quote(token, safe='')}"
    subject = f"Your {tenant['name']} account is ready - set your password"
    body = mailer.plain_text_html(
        f"Hello {contact.strip() or email},\n\n{tenant['name']} is ready.\n\nClinic address: {url}\n"
        f"Sign in as: {email}\n\nSet your password (valid for {SETUP_TTL_HOURS} hours):\n{setup}")
    try:
        with engine.connect() as conn:
            transport = (mailer.from_settings(mailer.settings_row(conn, tenant["id"]))
                         or mailer.from_settings(mailer.platform_settings(conn)))
        if not transport:
            transport = {"host": os.environ.get("MAIL_HOST", ""), "port": mailer.environment_port(),
                         "ssl": False, "user": os.environ.get("MAIL_USERNAME"),
                         "password": os.environ.get("MAIL_PASSWORD"), "from_email": None}
        sender = transport["from_email"] or os.environ.get("MAIL_FROM_ADDRESS", "").strip()
        if not sender:
            raise mailer.MailError("No sender address configured: set a From email in Settings ->"
                                   " Notifications or MAIL_FROM_ADDRESS.")
        forced = os.environ.get("MAIL_FORCE_TO", "").strip()
        if os.environ.get("NODE_ENV") == "production" \
                and os.environ.get("MAIL_FORCE_TO_DISABLE_IN_PRODUCTION") == "true":
            forced = ""
        mailer.send(transport, forced or email, subject, body,
                    f"{os.environ.get('MAIL_FROM_NAME') or 'Klinivate'} Support", sender)
        return True, None
    except mailer.MailError as error:
        logger.error("Tenant %s was created but the account setup email could not be sent: %s",
                     tenant["id"], error)
        return False, f"The mail server did not send it: {error}."


def _create_subscription(conn: Connection, tenant_id: str, plan: dict, pricing: dict,
                         paid: bool) -> None:
    now = datetime.now()
    months = pricing["months"]
    end = _add_months(now, months)
    cycle = "monthly" if months == 1 else f"{months} months"
    status = "paid" if paid else "pending"
    snapshot = capture_entitlements(conn, str(plan["id"]))
    subscription = _insert(conn, "subscriptions", {
        "subscriptionId": f"SUB-{now.year}-{random.randint(100000, 999999)}",
        "tenantId": tenant_id, "planId": plan["id"], "status": "active", "paymentStatus": status,
        "autoRenew": True, "durationMonths": months, "billingCycle": cycle,
        "pricePerMonth": pricing["price"], "subtotalAmount": pricing["subtotal"],
        "taxAmount": pricing["tax"], "totalAmount": pricing["total"], "currency": "INR",
        "paymentProvider": "platform_admin", "paymentMethod": "manual", "startDate": now,
        "endDate": end, "nextBillingDate": end,
        "entitlementSnapshot": None if snapshot is None else json.dumps(snapshot)})
    name = (plan["name"] or "").strip()
    _insert(conn, "subscription_invoices", {
        "tenantId": tenant_id, "subscriptionId": subscription,
        "invoiceNumber": f"INV-{now.year}-{random.randint(100000, 999999)}", "invoiceDate": now,
        "description": f"{name} Plan - {cycle}" if name else f"Subscription Plan - {cycle}",
        "amount": pricing["total"], "currency": "INR", "status": status})


def create_tenant(request: Request, user: User, dto: dict) -> dict:
    engine = request.app.state.engine
    slug = _trim_slug(dto["slug"])
    with engine.connect() as conn:
        _assert_slug_free(conn, slug)
        if _email_taken(conn, dto["contactEmail"]):
            raise bad_request("Contact email already exists.")
        plan = repo.find_plan(conn, dto["planId"])
        if not plan or not plan["isActive"]:
            raise bad_request("Invalid plan selected.")
    pricing = _pricing(plan, dto["subscriptionDurationMonths"])
    paid = dto["subscriptionPaymentStatus"] == "paid_manual"
    email = dto["contactEmail"].strip().lower()
    token = secrets.token_urlsafe(32)
    try:
        with engine.begin() as conn:
            tenant_id = _insert(conn, "tenants", {
                "name": dto["tenantName"].strip(), "slug": slug, "type": "medical",
                "status": "active" if paid else "pending_payment", "planId": dto["planId"]})
            _insert(conn, "tenant_profiles", {
                "tenantId": tenant_id, "industry": dto["industry"].strip(),
                "country": dto["country"].strip(),
                "billingEmail": dto["billingEmail"].strip().lower(),
                "notes": (dto.get("notes") or "").strip() or None})
            phone = dto["contactPhone"].strip() or None
            _insert(conn, "branches", {
                "tenantId": tenant_id, "name": dto["tenantName"].strip(), "code": None,
                "type": "clinic", "country": dto["country"].strip() or None, "email": email,
                "phone": phone, "managerName": dto["contactName"].strip() or None,
                "managerEmail": email, "managerPhone": phone, "isPrimary": True, "isActive": True})
            gateway = {"tenantId": tenant_id, "razorpayEnabled": True, "razorpayTestMode": True}
            public = os.environ.get("DEFAULT_TENANT_RAZORPAY_PUBLISHABLE_KEY", "").strip()
            private = os.environ.get("DEFAULT_TENANT_RAZORPAY_SECRET_KEY", "").strip()
            if public and private:
                gateway |= {"razorpayPublishableKey": public, "razorpaySecretKey": private}
            _insert(conn, "payment_gateway_settings", gateway)
            seed_system_masters(conn)
            roles = create_roles(conn, tenant_id)
            director = next((r for r in roles if r["name"] == "Director"), None)
            if not director:
                raise not_found("Tenant admin role bootstrap failed")
            admin_id = _insert(conn, "users", {
                "email": email, "password": _password_hash(), "userType": "TENANT",
                "tenantId": tenant_id, "roleId": director["id"], "isActive": True,
                "mustChangePassword": True, "isTenantOwner": True})
            first, last = split_name(dto["contactName"])
            _insert(conn, "user_profiles", {
                "userId": admin_id, "firstName": first, "lastName": last,
                "phoneNumber": dto["contactPhone"].strip(), "bio": None, "jobRole": None})
            _insert(conn, "otps", {
                "code": hashlib.sha256(token.encode()).hexdigest(), "userId": admin_id,
                "expiresAt": datetime.now() + timedelta(hours=SETUP_TTL_HOURS),
                "purpose": "account_setup"})
            _create_subscription(conn, tenant_id, plan, pricing, paid)

            created = _tenant(conn, tenant_id)
            admin = _admin(conn, tenant_id)
            write_log(conn, request, user, tenant_id, "CREATE", "tenant", tenant_id, None,
                      _entity(created))
            for role in roles:
                write_log(conn, request, user, tenant_id, "CREATE", "role", role["id"], None, role)
            write_log(conn, request, user, tenant_id, "CREATE", "user", admin_id, None,
                      admin_response(admin))
    except IntegrityError as error:
        if _slug_violation(error):
            raise bad_request(SLUG_TAKEN) from None
        raise

    sent, problem = _setup_email(engine, created, admin["email"], dto["contactName"], token)
    _notify_account_change(engine, tenant_id, user.id, plan_name=plan["name"])
    return {"tenant": tenant_response(created, admin, 1), "adminUser": admin_response(admin),
            "createdRoles": roles, "adminPasswordEmailSent": sent,
            "adminPasswordEmailError": problem}


# ---------------------------------------------------------------- update / delete

def _required(dto: dict, key: str) -> str:
    """An explicit null passes @IsOptional; NestJS then dereferences it and answers 500."""
    if dto[key] is None:
        raise ApiError(500, "Internal server error")
    return dto[key].strip()


def _save(conn: Connection, table: str, row_id, old: dict, new: dict) -> None:
    repo.save(conn, table, row_id, old, new)


def _changes(conn: Connection, tenant: dict, dto: dict):
    """(tenant, plan name) column changes, checked in the NestJS order."""
    tenant_new, plan_name = {}, None
    if "slug" in dto:
        slug = _required(dto, "slug").lower()
        _assert_slug_free(conn, slug, str(tenant["id"]))
        tenant_new["slug"] = slug
    if "tenantName" in dto:
        tenant_new["name"] = _required(dto, "tenantName")
    if "planId" in dto:
        plan = repo.find_plan_brief(conn, dto["planId"]) if dto["planId"] else None
        if not plan:
            raise bad_request("Invalid plan selected.")
        tenant_new["planId"] = str(plan["id"])
        plan_name = plan["name"]
    if "status" in dto:
        tenant_new["status"] = _required(dto, "status")
    return tenant_new, plan_name


def update_tenant(request: Request, user: User, tenant_id: str, dto: dict) -> dict:
    engine = request.app.state.engine
    try:
        with engine.begin() as conn:
            tenant = _tenant(conn, tenant_id)
            if not tenant:
                raise not_found("Tenant not found")
            previous_status = tenant["status"]
            previous_plan = str(tenant["planId"]) if tenant["planId"] else None
            tenant_new, plan_name = _changes(conn, tenant, dto)

            admin = _admin(conn, tenant_id)
            if not admin:
                raise not_found("Tenant admin not found")
            user_new, contact_new, profile_new = {}, {}, {}
            if "contactEmail" in dto:
                email = _required(dto, "contactEmail").lower()
                if email != admin["email"]:
                    if _email_taken(conn, email, tenant_id, str(admin["id"])):
                        raise bad_request("Contact email already exists.")
                    user_new["email"] = email
            if admin["profileId"]:
                if "contactName" in dto:
                    contact_new["firstName"], contact_new["lastName"] = split_name(
                        _required(dto, "contactName"))
                if "contactPhone" in dto:
                    contact_new["phoneNumber"] = _required(dto, "contactPhone")
            if tenant["profile"]:
                for key in ("industry", "country", "billingEmail", "notes"):
                    if key not in dto:
                        continue
                    value = _required(dto, key)
                    if key == "billingEmail":
                        value = value.lower()
                    profile_new[key] = (value or None) if key == "notes" else value

            _save(conn, "tenants", tenant["id"], tenant, tenant_new)
            plan_id = tenant_new.get("planId", previous_plan)
            status = tenant_new.get("status", previous_status)
            if plan_id and plan_id != previous_plan:
                _move_subscription(conn, request, user, tenant_id, plan_id)
            if status != previous_status and not is_tenant_access_open({**tenant, "status": status}):
                _end_sessions(conn, request, user, tenant_id, "tenant_suspended")
            _save(conn, "users", admin["id"], admin, user_new)
            if admin["profileId"]:
                _save(conn, "user_profiles", admin["profileId"], admin, contact_new)
            if tenant["profile"]:
                _save(conn, "tenant_profiles", tenant["profile"]["id"], tenant["profile"],
                      profile_new)

            updated = _tenant(conn, tenant_id)
            write_log(conn, request, user, tenant_id, "UPDATE", "tenant", str(updated["id"]), None,
                      _entity(updated))
    except IntegrityError as error:
        if _slug_violation(error):
            raise bad_request(SLUG_TAKEN) from None
        raise

    key = str(updated["id"])
    _notify_account_change(engine, key, user.id, previous_status, status,
                           plan_name if plan_id != previous_plan else None)
    with engine.connect() as conn:
        return tenant_response(updated, _admin(conn, key), _user_counts(conn, [key]).get(key, 0))


def _move_subscription(conn: Connection, request: Request, user: User, tenant_id: str,
                       plan_id: str) -> None:
    """The active subscription takes the new plan's terms; no charge or invoice."""
    if user.type != "ADMIN":
        raise forbidden("Only the platform admin can change a clinic subscription plan.")
    sub = repo.active_subscription(conn, tenant_id)
    if not sub or str(sub["planId"]) == plan_id:
        return
    old = {"planId": str(sub["planId"]), "entitlementSnapshot": sub["entitlementSnapshot"]}
    snapshot = capture_entitlements(conn, plan_id)
    repo.change_subscription_plan(conn, sub["id"], plan_id,
                                  None if snapshot is None else json.dumps(snapshot))
    write_log(conn, request, user, tenant_id, "UPDATE", "subscription", str(sub["id"]), old,
              {"planId": plan_id, "entitlementSnapshot": snapshot,
               "reason": "admin_tenant_plan_change", "charged": False})


def delete_tenant(request: Request, user: User, tenant_id: str) -> dict:
    with request.app.state.engine.begin() as conn:
        tenant = _tenant(conn, tenant_id)
        if not tenant:
            raise not_found("Tenant not found")
        repo.soft_delete_tenant(conn, tenant_id)
        if tenant["profile"]:
            repo.soft_delete_profile(conn, tenant["profile"]["id"])
        _end_sessions(conn, request, user, tenant_id, "tenant_deleted")
        key = str(tenant["id"])
        write_log(conn, request, user, key, "DELETE", "tenant", key,
                  {"id": key, "name": tenant["name"], "slug": tenant["slug"]}, None)
    return {"deleted": True}
