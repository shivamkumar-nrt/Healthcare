"""Invite links, their e-mails and the member's own onboarding. Port of
StaffInviteService.

Staff self-onboarding: an administrator registers a member with the basics, the
member completes the form through a single-use link and sets a password, and an
administrator approves them before they can sign in.
"""

import datetime as dt
import hashlib
import logging
import os
import secrets
from urllib.parse import quote

from sqlalchemy.engine import Connection, Engine

from app.core import mail, staff_detail, staff_notify
from app.common.filters.errors import bad_request, not_found
from app.core.passwords import assert_complies
from app.common.interceptors.response import iso_utc
from app.core.security_settings import get_settings
from app.modules.staff_invites.repository import staff_invites_repository as repo
from app.modules.staff_invites.service import staff_invites_members_service as members
from app.modules.staff_invites.entity.staff_invites_entity import (
    CLINIC_SETS, INVALID_LINK, POLICY_KEYS, SELF_FIELDS, TTL_HOURS,
)

logger = logging.getLogger("klinivate")

def token_hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def _self_update(body: dict, status: str) -> dict:
    update = {key: body[key] for key in SELF_FIELDS if key in body}
    extra = body.get("staffOnboarding")
    extra = {k: v for k, v in extra.items() if k not in CLINIC_SETS} \
        if isinstance(extra, dict) else {}
    update["staffOnboarding"] = {**extra, "onboardingStatus": status}
    return update


def _expiry(value: dt.datetime) -> str:
    return iso_utc(value.astimezone(dt.UTC))


def _person(conn: Connection, tenant_id: str, user_id: str):
    return repo.find_person(conn, tenant_id, user_id)


def _staff_name(person) -> str:
    return " ".join(p for p in (person["firstName"], person["lastName"]) if p).strip() \
        or person["email"]


def _public_base(slug) -> str | None:
    root = (os.environ.get("ROOT_DOMAIN", "").strip()
            or os.environ.get("NEXT_PUBLIC_ROOT_DOMAIN", "").strip())
    slug = (slug or "").strip()
    if not root or not slug:
        return None
    local = root.startswith("localhost") or "localtest.me" in root
    return f"{'http' if local else 'https'}://{slug}.{root}"


def _send(engine: Engine, tenant_id: str, email: str, template: str, context: dict,
          label: str) -> dict:
    """A failed send does not undo anything; the administrator is told why."""
    try:
        mail.send_template(engine, email, template, context, tenant_id)
        return {"emailSent": True, "emailError": None}
    except Exception as error:
        logger.warning("%s: email failed (%s)", label, type(error).__name__)
        return {"emailSent": False, "emailError":
                f"The mail server did not send it: {error}. Check the email settings under"
                " Administration -> Notifications."}


def _issue(engine: Engine, tenant_id: str, user_id: str, created_by: str,
           correction_note: str | None = None) -> tuple[str, dict]:
    """A new link replaces the ones before it. Returns its expiry and the e-mail outcome."""
    token = secrets.token_urlsafe(32)
    expires = dt.datetime.now() + dt.timedelta(hours=TTL_HOURS)
    with engine.begin() as conn:
        repo.revoke_open_invites(conn, tenant_id, user_id)
        repo.insert_invite(conn, tenant_id, user_id, token_hash(token), expires, created_by)
        person = _person(conn, tenant_id, user_id)
    base = _public_base(person["slug"]) if person else None
    if not base:
        logger.error("Staff invite for user %s: no public URL could be built for the clinic"
                     " (ROOT_DOMAIN is not set on the server), email not sent.", user_id)
        return _expiry(expires), {"emailSent": False, "emailError":
                                  "The server has no public web address configured, so the invite"
                                  " link could not be built. Contact Klinivate support."}
    context = {"staffName": _staff_name(person)[:200], "clinicName": person["clinic"][:200],
               "onboardingUrl": f"{base}/staff-onboarding?token={quote(token, safe='')}",
               "expiryHours": TTL_HOURS}
    template = "staff_onboarding_invite"
    if correction_note:
        template = "staff_onboarding_correction"
        context["reviewNote"] = correction_note[:2000]
    return _expiry(expires), _send(engine, tenant_id, person["email"], template, context,
                                   f"Staff invite for user {user_id}")


def invite(engine: Engine, actor, body: dict) -> dict:
    user = members.create_invited(engine, actor, body)
    expires, outcome = _issue(engine, actor.tenant_id, user["id"], actor.id)
    return {"user": user, "inviteExpiresAt": expires, **outcome}


def resend(engine: Engine, actor, user_id: str) -> dict:
    with engine.connect() as conn:
        members.assert_can_invite(conn, actor)
        person = _person(conn, actor.tenant_id, user_id)
    if not person:
        raise members.not_found_user()
    if person["onboardingStatus"] != "invited":
        raise bad_request("An invite can only be resent to a staff member who has not submitted"
                          " their onboarding yet.")
    expires, outcome = _issue(engine, actor.tenant_id, user_id, actor.id)
    return {"inviteExpiresAt": expires, **outcome}


def update_invite(engine: Engine, actor, user_id: str, body: dict) -> dict:
    user, changed = members.update_invited(engine, actor, user_id, body)
    outcome = {"emailSent": False, "emailError": None}
    if changed:
        _, outcome = _issue(engine, actor.tenant_id, user_id, actor.id)
    return {"user": user, "emailChanged": changed, **outcome}


def approve(engine: Engine, actor, user_id: str) -> dict:
    return members.review(engine, actor, user_id, "approved", None)


def request_correction(engine: Engine, actor, user_id: str, note: str) -> dict:
    user = members.review(engine, actor, user_id, "correction", note)
    expires, outcome = _issue(engine, actor.tenant_id, user_id, actor.id, note.strip())
    return {"user": user, "inviteExpiresAt": expires, **outcome}


def reject(engine: Engine, actor, user_id: str, note: str) -> dict:
    user = members.review(engine, actor, user_id, "rejected", note)
    with engine.begin() as conn:
        repo.revoke_open_invites(conn, actor.tenant_id, user_id)
        person = _person(conn, actor.tenant_id, user_id)
    if not person or person["clinic"] is None:
        return {"user": user, "emailSent": False, "emailError": "Staff member not found."}
    context = {"staffName": _staff_name(person)[:200], "clinicName": person["clinic"][:200],
               "reviewNote": note.strip()[:2000]}
    outcome = _send(engine, actor.tenant_id, person["email"], "staff_onboarding_rejected",
                    context, f"Staff onboarding rejection for user {user_id}")
    return {"user": user, **outcome}


def resolve_link(engine: Engine, token: str, slug: str | None) -> dict:
    """One refusal for every way a link can be wrong, so nothing is revealed."""
    with engine.connect() as conn:
        found = repo.find_invite(conn, token_hash(token))
        if (not found or found["usedAt"] or found["revokedAt"]
                or found["expiresAt"] <= dt.datetime.now()):
            raise not_found(INVALID_LINK)
        tenant_id, user_id = str(found["tenantId"]), str(found["userId"])
        tenant = repo.find_tenant(conn, tenant_id)
        if not tenant or (slug and slug.lower() != (tenant["slug"] or "").lower()):
            raise not_found(INVALID_LINK)
        person = _person(conn, tenant_id, user_id)
    if not person or person["onboardingStatus"] != "invited":
        raise not_found(INVALID_LINK)
    return {"id": found["id"], "tenantId": tenant_id, "userId": user_id,
            "expiresAt": found["expiresAt"], "clinic": tenant["name"],
            # Only a submit sets a password, and a submitted form comes back as a correction.
            "passwordSet": person["onboardingReviewOutcome"] == "correction"}


def session(engine: Engine, token: str, slug: str | None) -> dict:
    link = resolve_link(engine, token, slug)
    with engine.connect() as conn:
        staff = staff_detail.load_detail(conn, link["tenantId"], link["userId"])
        departments = [{"id": str(row.id), "name": row.name}
                       for row in repo.active_departments(conn, link["tenantId"])]
    settings = get_settings(engine, link["tenantId"])
    return {"staff": staff, "clinicName": link["clinic"], "departments": departments,
            "expiresAt": _expiry(link["expiresAt"]),
            "passwordPolicy": {key: settings[key] for key in POLICY_KEYS},
            "passwordSet": link["passwordSet"]}


def save(engine: Engine, body: dict, slug: str | None) -> dict:
    link = resolve_link(engine, body["token"], slug)
    actor = members.Actor.member(link["userId"], link["tenantId"])
    return members.apply_update(engine, actor, link["userId"], _self_update(body, "invited"),
                                enforce_doctor=False)


def submit(engine: Engine, body: dict, slug: str | None) -> dict:
    link = resolve_link(engine, body["token"], slug)
    tenant_id, user_id = link["tenantId"], link["userId"]
    password = body.get("password") or None
    if password:
        assert_complies(password, get_settings(engine, tenant_id))
    elif not link["passwordSet"]:
        raise bad_request("Set a password to finish your onboarding.")
    # Spend the link first: of two submits racing on one link, one gets here.
    with engine.begin() as conn:
        claimed = repo.claim_invite(conn, link["id"])
    if not claimed:
        raise not_found(INVALID_LINK)
    update = _self_update(body, "submitted")
    if password:
        update["password"] = password
    try:
        member = members.apply_update(
            engine, members.Actor.member(user_id, tenant_id), user_id, update)
    except Exception:
        with engine.begin() as conn:  # nothing was saved, so the link is given back
            repo.release_invite(conn, link["id"])
        raise
    staff_notify.notify_staff(
        engine, tenant_id, "staff_onboarding_submitted",
        permission_slugs=["tenant:staff:update"], directors=True, actor_user_id=user_id,
        title="Onboarding to review",
        message=f"{member['fullName'] or member['email']} submitted their onboarding. Review it"
                " to approve, send back or reject.",
        entity_type="staff_onboarding", entity_id=user_id, action_label="Review onboarding",
        action_url=f"/administration/staff/{user_id}", kind="warning")
    return {"status": "submitted"}
