"""A staff member's full record. Port of UsersMapper.toDetail with the
onboarding aggregate (StaffOnboardingService.load and loadStaffSchedule)."""

import datetime as dt
from decimal import Decimal

from sqlalchemy import text
from sqlalchemy.engine import Connection

from app.common.filters.errors import not_found
from app.common.interceptors.response import iso_utc

DAYS = ("Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday")
# Date objects in the NestJS response; the journal stores each of them as {}.
_DATE_KEYS = ("lastLoginAt",)
_DATE_ONBOARDING = ("declarationSignedAt", "dataUseAcknowledgedAt", "onboardingReviewedAt")


def plain(value):
    """A database value as NestJS serialises it."""
    if isinstance(value, Decimal):
        value = float(value)
        return int(value) if value.is_integer() else value
    if isinstance(value, dt.datetime):
        return iso_utc(value.astimezone(dt.UTC))
    if isinstance(value, dt.date):
        return value.isoformat()
    return value


def _rows(conn: Connection, table: str, tenant_id: str, user_id: str, order: str = "") -> list:
    return conn.execute(
        text(f'SELECT * FROM {table} WHERE "tenantId" = :tenant AND "userId" = :user'
             f' AND "deletedAt" IS NULL{order}'),
        {"tenant": tenant_id, "user": user_id},
    ).mappings().all()


def _pick(row, keys: tuple) -> dict:
    return {key: str(row[key]) if key in ("id", "taxRateId") and row[key] else plain(row[key])
            for key in keys}


def _slot_rule(row) -> dict:
    return _pick(row, ("ruleKey", "numericValue", "unit", "textValue", "isLocked"))


def _minutes(value: str) -> int:
    hours, minutes = value.split(":")[:2]
    return int(hours) * 60 + int(minutes)


def _schedule(conn: Connection, tenant_id: str, user_id: str, branch_id) -> dict | None:
    schedules = conn.execute(
        text('SELECT id, "branchId" FROM schedules WHERE "tenantId" = :tenant AND "doctorId" = :user'
             ' AND "isArchived" = false AND "deletedAt" IS NULL ORDER BY "createdAt"'),
        {"tenant": tenant_id, "user": user_id},
    ).mappings().all()
    if not schedules:
        return None
    schedule = next((s for s in schedules if s["branchId"] == branch_id), schedules[0])
    sessions = conn.execute(
        text("SELECT * FROM schedule_sessions WHERE \"scheduleId\" = :id AND type IN ('OPD',"
             " 'Procedure') AND \"deletedAt\" IS NULL ORDER BY \"sortOrder\", \"startTime\""),
        {"id": schedule["id"]},
    ).mappings().all()
    days = []
    for day in DAYS:
        found = sorted((s for s in sessions if s["day"] == day and s["status"] == "active"),
                       key=lambda s: _minutes(s["startTime"]))
        sittings: dict[tuple, dict] = {}
        for session in found:
            key = (session["startTime"], session["endTime"])
            if key in sittings:
                sittings[key]["types"].add(session["type"])
            else:
                sittings[key] = {"types": {session["type"]}, "source": session}
        breaks = []
        for sitting in sittings.values():
            breaks += [
                dict(row) for row in conn.execute(
                    text('SELECT type, "startTime", "endTime", note FROM schedule_session_breaks'
                         ' WHERE "sessionId" = :id AND "deletedAt" IS NULL ORDER BY "sortOrder"'),
                    {"id": sitting["source"]["id"]},
                ).mappings()
            ]
        days.append({
            "day": day,
            "isWorking": bool(sittings),
            "frequency": found[0]["frequency"] if found else "every_week",
            "sessions": [
                {"startTime": key[0], "endTime": key[1],
                 "type": "Both" if len(s["types"]) > 1 else next(iter(s["types"]))}
                for key, s in sittings.items()
            ],
            "breaks": breaks,
        })
    return {
        "branchId": str(schedule["branchId"]),
        "slotMinutes": sessions[0]["slotDuration"] if sessions else 15,
        "patientsPerSlot": sessions[0]["maxPatientsPerSlot"] if sessions else 1,
        "days": days,
    }


def _onboarding(conn: Connection, tenant_id: str, user_id: str, profile: dict) -> dict:
    def get(key, default=None):
        value = profile.get(key)
        return default if value is None else plain(value)

    def children(table: str, keys: tuple) -> list:
        return [_pick(r, keys)
                for r in _rows(conn, table, tenant_id, user_id, ' ORDER BY "sortOrder"')]

    standards = conn.execute(
        text('SELECT * FROM booking_slot_rules WHERE "tenantId" = :tenant AND "userId" IS NULL'
             ' AND "deletedAt" IS NULL'), {"tenant": tenant_id},
    ).mappings().all()
    result = {key: get(key) for key in (
        "gender", "dateOfBirth", "displayName", "staffCategory", "reportsToUserId",
        "employmentType", "dateOfJoining", "employeeCode", "indemnityInsurer",
        "indemnityValidTill")}
    if result["reportsToUserId"] is not None:
        result["reportsToUserId"] = str(result["reportsToUserId"])
    result |= {
        "deviceCompetencies": get("deviceCompetencies", []),
        "acceptingOnlineBookings": get("acceptingOnlineBookings", True),
        "acceptingNewPatients": get("acceptingNewPatients", True),
        "teleconsultationEnabled": get("teleconsultationEnabled", False),
        "recurringDaysOff": get("recurringDaysOff", []),
        "leaveNoticeDays": get("leaveNoticeDays", 14),
        "uiLanguage": get("language"),
        "professionalHeadline": get("professionalHeadline"),
        "yearsInPractice": get("yearsInPractice"),
        "profileSummary": get("profileSummary"),
        "conditionsTreated": get("conditionsTreated", []),
        "consultationLanguages": get("consultationLanguages", []),
        "publications": get("publications"),
        "awards": get("awards"),
        "onboardingStatus": get("onboardingStatus", "draft"),
        **{key: get(key) for key in (
            "declarationSignedName", "declarationSignedAt", "dataUseAcknowledgedAt",
            "onboardingReviewOutcome", "onboardingReviewNote", "onboardingReviewedAt",
            "onboardingReviewedByName")},
        "councilRegistrations": children("staff_council_registrations", (
            "id", "kind", "councilName", "registrationNumber", "registeredSince", "validTill")),
        "qualifications": children("staff_qualifications", (
            "id", "kind", "title", "institution", "year")),
        "memberships": children("staff_memberships", (
            "id", "body", "membershipNumber", "memberSince")),
        "profileLinks": children("staff_profile_links", ("id", "site", "url")),
        "consultationTypes": children("staff_consultation_types", (
            "id", "name", "duration", "durationUnit", "amount", "taxRateId", "gstPercent",
            "taxTreatment")),
        "slotRules": [_slot_rule(r)
                      for r in _rows(conn, "booking_slot_rules", tenant_id, user_id)],
        "schedule": _schedule(conn, tenant_id, user_id, profile.get("branchId")),
        "clinicSlotStandards": [_slot_rule(r) for r in standards],
        "consents": [
            {"consentKey": r["consentKey"], "isGranted": r["isGranted"],
             "updatedAt": iso_utc(r["updatedAt"])}
            for r in _rows(conn, "staff_publish_consents", tenant_id, user_id)],
    }
    for item in result["consultationTypes"]:
        item["gstPercent"] = item["gstPercent"] or 0
        item["taxTreatment"] = item["taxTreatment"] or "exempt"
    return result


def find_user(conn: Connection, tenant_id: str, user_id: str) -> dict:
    """The user row with role, profile and branch assignments, or 404."""
    user = conn.execute(
        text('SELECT u.id, u.email, u."userType"::text AS "userType", u."isActive",'
             ' u."isTenantOwner", u."roleId", u."tenantId", u."createdAt", u."updatedAt",'
             ' u."lastLoginAt", r.name AS "roleName" FROM users u'
             ' LEFT JOIN roles r ON r.id = u."roleId" AND r."deletedAt" IS NULL'
             ' WHERE u.id = :id AND u."tenantId" = :tenant AND u."deletedAt" IS NULL'),
        {"id": user_id, "tenant": tenant_id},
    ).mappings().first()
    if not user:
        raise not_found("User not found")
    profile = conn.execute(
        text('SELECT p.*, d.name AS "departmentRefName", b.name AS "branchRefName"'
             ' FROM user_profiles p LEFT JOIN departments d ON d.id = p."departmentId"'
             ' AND d."deletedAt" IS NULL LEFT JOIN branches b ON b.id = p."branchId"'
             ' AND b."deletedAt" IS NULL WHERE p."userId" = :id AND p."deletedAt" IS NULL'),
        {"id": user_id},
    ).mappings().first()
    assignments = conn.execute(
        text('SELECT a."branchId", a."isPrimary", b.name FROM user_branch_assignments a'
             ' LEFT JOIN branches b ON b.id = a."branchId" AND b."deletedAt" IS NULL'
             ' WHERE a."userId" = :id AND a."deletedAt" IS NULL'),
        {"id": user_id},
    ).mappings().all()
    return {**user, "profile": dict(profile) if profile else None,
            "assignments": [dict(a) for a in assignments]}


def to_detail(conn: Connection, tenant_id: str, user: dict) -> dict:
    user_id = str(user["id"])
    profile = user["profile"]
    p = profile or {}
    first, last = p.get("firstName") or "", p.get("lastName") or ""
    branches = [{"id": str(a["branchId"]), "name": a["name"], "isPrimary": a["isPrimary"]}
                for a in user["assignments"] if a["name"] is not None]
    branch_id = str(p["branchId"]) if p.get("branchId") else None
    ids = [b["id"] for b in branches] or ([branch_id] if branch_id else [])
    fee = p.get("consultationFee")
    return {
        "id": user_id,
        "fullName": f"{first} {last}".strip() or user["email"],
        "email": user["email"],
        "firstName": first,
        "lastName": last,
        "phoneNumber": p.get("phoneNumber") or None,
        "bio": p.get("bio") or None,
        "username": p.get("jobRole") or None,
        "roleId": str(user["roleId"]) if user["roleId"] else None,
        "roleName": user["roleName"] or None,
        "isActive": user["isActive"],
        "isTenantOwner": user["isTenantOwner"] is True,
        "departmentId": str(p["departmentId"]) if p.get("departmentId") else None,
        "departmentName": p.get("departmentRefName") or p.get("department") or None,
        "branchId": branch_id,
        "branchName": p.get("branchRefName") or None,
        "branchIds": ids,
        "primaryBranchId": next((b["id"] for b in branches if b["isPrimary"]),
                                ids[0] if ids else None),
        "branches": branches,
        **{key: p.get(key) or None for key in (
            "designation", "specialization", "licenseNo", "qualification", "experience")},
        "consultationFee": plain(fee) if fee is not None else None,
        **{key: p.get(key) or None for key in (
            "workingDays", "workingHours", "emergencyContactName", "emergencyContactPhone",
            "emergencyContactRelation")},
        "staffOnboarding": _onboarding(conn, tenant_id, user_id, profile) if profile else None,
        "createdAt": iso_utc(user["createdAt"]),
        "updatedAt": iso_utc(user["updatedAt"]),
        "lastLoginAt": plain(user["lastLoginAt"]),
    }


def load_detail(conn: Connection, tenant_id: str, user_id: str) -> dict:
    return to_detail(conn, tenant_id, find_user(conn, tenant_id, user_id))


def journal_form(detail: dict) -> dict:
    """What NestJS's mask makes of a response holding Date objects."""
    found = {k: {} if k in _DATE_KEYS and v is not None else v for k, v in detail.items()}
    if found.get("staffOnboarding"):
        onboarding = {
            k: {} if k in _DATE_ONBOARDING and v is not None else v
            for k, v in found["staffOnboarding"].items()}
        onboarding["consents"] = [{**c, "updatedAt": {}} for c in onboarding["consents"]]
        found["staffOnboarding"] = onboarding
    return found
