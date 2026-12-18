"""The onboarding record on a staff profile and the lists that hang off it.

Port of staff-onboarding.service.ts (the parts the staff routes reach).
"""

import re
from decimal import ROUND_HALF_UP, Decimal

from sqlalchemy.engine import Connection

from app.core.clock import iso, now_local
from app.common.filters.errors import bad_request, not_found
from app.common.interceptors.response import iso_utc
from app.modules.users.repository import users_profile_repository as repo
from app.modules.users.service import users_schedule_service as schedule
from app.modules.users.entity.users_entity import ONBOARDING_ARRAYS as _ARRAYS


def number(value):
    """JavaScript's Number(): a whole value prints without a decimal point."""
    if value is None:
        return None
    result = float(value)
    return int(result) if result.is_integer() else result


def save_changes(conn: Connection, table: str, row: dict, changes: dict) -> None:
    """TypeORM save: only changed columns are written, and only then does updatedAt move.

    Column names come from this package, never from the request.
    """
    changed = {key: value for key, value in changes.items() if _differs(row.get(key), value)}
    if not changed:
        return
    repo.update_columns(conn, table, changed, row["id"])
    row.update(changed)


def _differs(old, new) -> bool:
    if old is None or new is None:
        return old is not new
    if isinstance(old, (bool, int, list)):
        return old != new
    if hasattr(old, "isoformat"):  # a date column arrives as an ISO string
        return new[:10] != old.isoformat()[:10] if isinstance(new, str) else new != old
    return str(old) != str(new)


def _unique(values) -> list[str]:
    return list(dict.fromkeys(v.strip() for v in values or [] if v.strip()))


def _trim(value) -> str | None:
    return (value or "").strip() or None


def _next_employee_code(conn: Connection, tenant_id: str) -> str:
    codes = repo.employee_codes(conn, tenant_id)
    highest = 0
    for code in codes:
        match = re.match(r"\s*[+-]?\d+", code[4:])
        if match:
            highest = max(highest, int(match[0]))
    return f"EMP-{highest + 1:04d}"


def profile_fields(conn: Connection, tenant_id: str, dto: dict | None, current: dict | None,
                   allocate_code: bool) -> dict:
    """resolveProfileFields: only the keys the caller sent (null counts)."""
    if dto is None:
        return {}
    fields = {}
    for key in ("gender", "dateOfBirth", "staffCategory", "employmentType", "dateOfJoining",
                "indemnityValidTill"):
        if key in dto:
            fields[key] = dto[key] or None
    for key in ("displayName", "employeeCode", "indemnityInsurer", "professionalHeadline",
                "profileSummary", "publications", "awards", "declarationSignedName"):
        if key in dto:
            fields[key] = _trim(dto[key])
    for key in _ARRAYS:
        if key in dto:
            fields[key] = _unique(dto[key])
    # A null for a not-null column fails at the database (500), as it does in NestJS.
    for key in ("acceptingOnlineBookings", "acceptingNewPatients", "teleconsultationEnabled",
                "leaveNoticeDays", "onboardingStatus", "yearsInPractice"):
        if key in dto:
            fields[key] = dto[key]
    if "uiLanguage" in dto:
        fields["language"] = _trim(dto["uiLanguage"])
    if allocate_code and not fields.get("employeeCode") and not (current or {}).get("employeeCode"):
        fields["employeeCode"] = _next_employee_code(conn, tenant_id)
    for flag, column in (("declarationSigned", "declarationSignedAt"),
                         ("dataUseAcknowledged", "dataUseAcknowledgedAt")):
        if flag in dto:
            fields[column] = now_local() if dto[flag] else None
    if "reportsToUserId" in dto:
        manager = dto["reportsToUserId"] or None
        if manager and not repo.manager_exists(conn, tenant_id, manager):
            raise bad_request("reportsToUserId: manager not found in this clinic")
        fields["reportsToUserId"] = manager
    return fields


def _insert(conn: Connection, table: str, values: dict) -> None:
    repo.insert_row(conn, table, values)


def _replace(conn: Connection, table: str, tenant_id: str, user_id: str, rows: list) -> None:
    repo.delete_owned(conn, table, tenant_id, user_id)
    for index, row in enumerate(rows):
        _insert(conn, table, {"tenantId": tenant_id, "userId": user_id, "sortOrder": index, **row})


def _tax_terms(conn: Connection, tenant_id: str, tax_rate_id) -> dict:
    if not tax_rate_id:
        return {"taxRateId": None, "gstPercent": "0.00", "taxTreatment": "exempt"}
    rate = repo.find_tax_rate(conn, tenant_id, tax_rate_id)
    if not rate:
        raise not_found("Tax not found")
    if not rate["isActive"]:
        raise bad_request("That tax is inactive. Choose another in GST & Taxes.")
    percent = Decimal(0) if rate["isExempt"] else rate["ratePercent"]
    return {
        "taxRateId": str(rate["id"]),
        "gstPercent": str(percent.quantize(Decimal("0.01"), ROUND_HALF_UP)),
        "taxTreatment": "exempt" if rate["isExempt"] else "taxable",
    }


def _slot_rules(conn: Connection, tenant_id: str, user_id: str, rules: list) -> None:
    locked = repo.locked_rule_keys(conn, tenant_id)
    refused = [rule["ruleKey"] for rule in rules if rule["ruleKey"] in locked]
    if refused:
        raise bad_request(
            "slotRules: these rules are set by the clinic and cannot be overridden — "
            + ", ".join(refused))
    repo.delete_slot_rules(conn, tenant_id, user_id)
    for rule in rules:
        _insert(conn, "booking_slot_rules", {
            "tenantId": tenant_id, "userId": user_id, "ruleKey": rule["ruleKey"],
            "numericValue": rule.get("numericValue"), "unit": rule.get("unit"),
            "textValue": _trim(rule.get("textValue")), "isLocked": False,
        })


def _consents(conn: Connection, tenant_id: str, user_id: str, items: list, actor_id: str) -> None:
    existing = repo.consents_by_key(conn, tenant_id, user_id)
    for item in items:
        key, granted = item["consentKey"], item["isGranted"]
        row = existing.get(key)
        owner = {"tenantId": tenant_id, "userId": user_id, "consentKey": key}
        if row:
            if row["isGranted"] == granted:
                continue
            save_changes(conn, "staff_publish_consents", row, {"isGranted": granted})
        else:
            _insert(conn, "staff_publish_consents", {**owner, "isGranted": granted})
            existing[key] = {"id": None, "isGranted": granted}
            if not granted:
                continue
        _insert(conn, "staff_consent_events",
                {**owner, "isGranted": granted, "changedByUserId": actor_id})


def persist_collections(conn: Connection, tenant_id: str, user_id: str, dto: dict,
                        actor_id: str) -> None:
    """Each list the caller sent replaces what is stored."""
    def present(key):
        return dto.get(key) is not None

    if present("councilRegistrations"):
        _replace(conn, "staff_council_registrations", tenant_id, user_id, [{
            "kind": item.get("kind") or "medical",
            "councilName": item["councilName"].strip(),
            "registrationNumber": item["registrationNumber"].strip(),
            "registeredSince": item.get("registeredSince"),
            "validTill": item.get("validTill") or None,
        } for item in dto["councilRegistrations"]])
    if present("qualifications"):
        _replace(conn, "staff_qualifications", tenant_id, user_id, [{
            "kind": item["kind"], "title": item["title"].strip(),
            "institution": _trim(item.get("institution")), "year": item.get("year"),
        } for item in dto["qualifications"]])
    if present("memberships"):
        _replace(conn, "staff_memberships", tenant_id, user_id, [{
            "body": item["body"].strip(),
            "membershipNumber": _trim(item.get("membershipNumber")),
            "memberSince": item.get("memberSince"),
        } for item in dto["memberships"]])
    if present("profileLinks"):
        _replace(conn, "staff_profile_links", tenant_id, user_id, [
            {"site": item["site"], "url": item["url"].strip()} for item in dto["profileLinks"]])
    if present("consultationTypes"):
        types = [{
            "name": item["name"].strip(), "duration": item["duration"],
            "durationUnit": item.get("durationUnit") or "minutes", "amount": item["amount"],
            **_tax_terms(conn, tenant_id, item.get("taxRateId")),
        } for item in dto["consultationTypes"]]
        _replace(conn, "staff_consultation_types", tenant_id, user_id, types)
        priced = next((t for t in types if Decimal(t["amount"]) > 0), None)
        if priced:
            repo.update_consultation_fee(conn, {
                "fee": priced["amount"], "rate": priced["taxRateId"],
                "gst": priced["gstPercent"], "treatment": priced["taxTreatment"], "u": user_id})
    if present("slotRules"):
        _slot_rules(conn, tenant_id, user_id, dto["slotRules"])
    if dto.get("consents"):
        _consents(conn, tenant_id, user_id, dto["consents"], actor_id)


def _rows(conn: Connection, table: str, columns: tuple, tenant_id: str, user_id: str) -> list:
    return repo.list_rows(conn, table, columns, tenant_id, user_id)


def _day(value) -> str | None:
    return value.isoformat() if value else None


def _rules(conn: Connection, tenant_id: str, user_id: str | None) -> list:
    return repo.list_rules(conn, tenant_id, user_id)


def load_onboarding(conn: Connection, tenant_id: str, user_id: str, profile: dict) -> dict:
    councils = _rows(conn, "staff_council_registrations",
                     ("kind", "councilName", "registrationNumber", "registeredSince", "validTill"),
                     tenant_id, user_id)
    for item in councils:
        item["validTill"] = _day(item["validTill"])
    types = _rows(conn, "staff_consultation_types",
                  ("name", "duration", "durationUnit", "amount", "taxRateId", "gstPercent",
                   "taxTreatment"), tenant_id, user_id)
    for item in types:
        item["amount"], item["gstPercent"] = number(item["amount"]), number(item["gstPercent"])
        item["taxRateId"] = str(item["taxRateId"]) if item["taxRateId"] else None
    consents = [{
        "consentKey": row["consentKey"], "isGranted": row["isGranted"],
        "updatedAt": iso_utc(row["updatedAt"]),
    } for row in repo.list_consents(conn, tenant_id, user_id)]
    lists = {
        "councilRegistrations": councils,
        "qualifications": _rows(conn, "staff_qualifications",
                                ("kind", "title", "institution", "year"), tenant_id, user_id),
        "memberships": _rows(conn, "staff_memberships",
                             ("body", "membershipNumber", "memberSince"), tenant_id, user_id),
        "profileLinks": _rows(conn, "staff_profile_links", ("site", "url"), tenant_id, user_id),
        "consultationTypes": types,
    }
    for items in lists.values():
        for item in items:
            item["id"] = str(item["id"])
    plain = {
        key: profile.get(key) for key in (
            "gender", "displayName", "staffCategory", "employmentType", "employeeCode",
            "indemnityInsurer")
    }
    reports_to = profile.get("reportsToUserId")
    return {
        **plain,
        "dateOfBirth": _day(profile.get("dateOfBirth")),
        "reportsToUserId": str(reports_to) if reports_to else None,
        "dateOfJoining": _day(profile.get("dateOfJoining")),
        "indemnityValidTill": _day(profile.get("indemnityValidTill")),
        "deviceCompetencies": profile.get("deviceCompetencies") or [],
        "acceptingOnlineBookings": profile.get("acceptingOnlineBookings") is not False,
        "acceptingNewPatients": profile.get("acceptingNewPatients") is not False,
        "teleconsultationEnabled": bool(profile.get("teleconsultationEnabled")),
        "recurringDaysOff": profile.get("recurringDaysOff") or [],
        "leaveNoticeDays": 14 if profile.get("leaveNoticeDays") is None
        else profile["leaveNoticeDays"],
        "uiLanguage": profile.get("language"),
        "professionalHeadline": profile.get("professionalHeadline"),
        "yearsInPractice": profile.get("yearsInPractice"),
        "profileSummary": profile.get("profileSummary"),
        "conditionsTreated": profile.get("conditionsTreated"),
        "consultationLanguages": profile.get("consultationLanguages"),
        "publications": profile.get("publications"),
        "awards": profile.get("awards"),
        "onboardingStatus": profile.get("onboardingStatus") or "draft",
        "declarationSignedName": profile.get("declarationSignedName"),
        "declarationSignedAt": iso(profile.get("declarationSignedAt")),
        "dataUseAcknowledgedAt": iso(profile.get("dataUseAcknowledgedAt")),
        "onboardingReviewOutcome": profile.get("onboardingReviewOutcome"),
        "onboardingReviewNote": profile.get("onboardingReviewNote"),
        "onboardingReviewedAt": iso(profile.get("onboardingReviewedAt")),
        "onboardingReviewedByName": profile.get("onboardingReviewedByName"),
        **lists,
        "slotRules": _rules(conn, tenant_id, user_id),
        "schedule": schedule.load(conn, tenant_id, user_id, profile.get("branchId")),
        "clinicSlotStandards": _rules(conn, tenant_id, None),
        "consents": consents,
    }
