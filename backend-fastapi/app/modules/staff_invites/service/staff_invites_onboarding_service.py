"""The registration fields beyond the user record. Port of StaffOnboardingService.

A key absent from the body is left alone, as `undefined` is in NestJS; a null
sent for a list fails with a 500, as it does there.
"""

import datetime as dt
import re
from decimal import Decimal

from sqlalchemy.engine import Connection

from app.common.filters.errors import bad_request, not_found
from app.modules.staff_invites.repository import staff_invites_onboarding_repository as repo
from app.modules.staff_invites.entity.staff_invites_entity import DIRECT, EXEMPT, FLAGS, TAGS, TRIMMED

def _trimmed(value):
    return (value or "").strip() or None


def _tags(values: list) -> list:
    return list(dict.fromkeys(v.strip() for v in values if v.strip()))


def _allocate_code(conn: Connection, tenant_id: str) -> str:
    codes = repo.employee_codes(conn, tenant_id)
    highest = 0
    for code in codes:
        number = re.match(r"\s*([+-]?\d+)", code[4:]) if code.startswith("EMP-") else None
        if number:
            highest = max(highest, int(number[1]))
    return f"EMP-{highest + 1:04d}"


def profile_fields(conn: Connection, tenant_id: str, body: dict | None,
                   allocate_code: bool = False) -> dict:
    if body is None:
        return {}
    fields = {key: body[key] or None for key in DIRECT if key in body}
    fields |= {key: _trimmed(body[key]) for key in TRIMMED if key in body}
    if allocate_code and not fields.get("employeeCode"):
        fields["employeeCode"] = _allocate_code(conn, tenant_id)
    fields |= {key: body[key] for key in FLAGS if key in body}
    fields |= {key: _tags(body[key]) for key in TAGS if key in body}
    if "uiLanguage" in body:
        fields["language"] = _trimmed(body["uiLanguage"])
    if "yearsInPractice" in body:
        fields["yearsInPractice"] = body["yearsInPractice"]
    if "onboardingStatus" in body:
        fields["onboardingStatus"] = body["onboardingStatus"]
    for key, column in (("declarationSigned", "declarationSignedAt"),
                        ("dataUseAcknowledged", "dataUseAcknowledgedAt")):
        if key in body:  # the server stamps the time, so a consent cannot be backdated
            fields[column] = dt.datetime.now(dt.UTC) if body[key] else None
    if "reportsToUserId" in body:
        fields["reportsToUserId"] = _reports_to(conn, tenant_id, body["reportsToUserId"])
    return fields


def _reports_to(conn: Connection, tenant_id: str, user_id):
    if not user_id:
        return None
    found = repo.find_user_id(conn, tenant_id, user_id)
    if not found:
        raise bad_request("reportsToUserId: manager not found in this clinic")
    return str(found)


def collects(category) -> dict:
    """Which credentials the form shows for a category."""
    clinician = category in ("dermatologist", "aesthetic_physician")
    therapist = category == "therapist"
    return {"qualification": not therapist, "licence": clinician or category == "pharmacist",
            "experience": clinician or therapist}


def derived_doctor_fields(body: dict | None, explicit: dict) -> dict:
    """licenseNo, qualification and experience as the form names them."""
    if body is None:
        return {}
    derived = {}
    if not (explicit.get("licenseNo") or "").strip():
        for entry in body.get("councilRegistrations") or []:
            if (entry.get("registrationNumber") or "").strip():
                derived["licenseNo"] = entry["registrationNumber"].strip()
                break
    if not (explicit.get("qualification") or "").strip():
        entries = body.get("qualifications") or []
        for kind in ("undergraduate", "highest", "postgraduate"):
            match = next((e for e in entries
                          if e.get("kind") == kind and (e.get("title") or "").strip()), None)
            if match:
                derived["qualification"] = match["title"].strip()
                break
    years = body.get("yearsInPractice")
    if not (explicit.get("experience") or "").strip() and isinstance(years, (int, float)):
        derived["experience"] = f"{int(years)} {'year' if years == 1 else 'years'}"
    return derived


def _delete(conn: Connection, table: str, tenant_id: str, user_id: str) -> None:
    repo.delete_rows(conn, table, tenant_id, user_id)


def _insert(conn: Connection, table: str, tenant_id: str, user_id: str, row: dict) -> None:
    repo.insert_row(conn, table, tenant_id, user_id, row)


def _replace(conn: Connection, table: str, tenant_id: str, user_id: str, rows: list) -> None:
    _delete(conn, table, tenant_id, user_id)
    for row in rows:
        _insert(conn, table, tenant_id, user_id, row)


def _tax_terms(conn: Connection, tenant_id: str, rate_id: str) -> tuple:
    rate = repo.find_tax_rate(conn, tenant_id, rate_id)
    if not rate:
        raise not_found("Tax not found")
    if not rate["isActive"]:
        raise bad_request("That tax is inactive. Choose another in GST & Taxes.")
    if rate["isExempt"]:
        return str(rate["id"]), "0.00", "exempt"
    return str(rate["id"]), f"{Decimal(rate['ratePercent']):.2f}", "taxable"


def persist_collections(conn: Connection, tenant_id: str, user_id: str, actor_id: str,
                        body: dict) -> None:
    """A collection that is absent is left untouched; an empty one is cleared."""
    scope = (tenant_id, user_id)
    if "councilRegistrations" in body:
        _replace(conn, "staff_council_registrations", *scope, [{
            "kind": e.get("kind") or "medical", "councilName": e["councilName"].strip(),
            "registrationNumber": e["registrationNumber"].strip(),
            "registeredSince": e.get("registeredSince"), "validTill": e.get("validTill"),
            "sortOrder": i} for i, e in enumerate(body["councilRegistrations"])])
    if "qualifications" in body:
        _replace(conn, "staff_qualifications", *scope, [{
            "kind": e["kind"], "title": e["title"].strip(),
            "institution": _trimmed(e.get("institution")), "year": e.get("year"),
            "sortOrder": i} for i, e in enumerate(body["qualifications"])])
    if "memberships" in body:
        _replace(conn, "staff_memberships", *scope, [{
            "body": e["body"].strip(),
            "membershipNumber": _trimmed(e.get("membershipNumber")),
            "memberSince": e.get("memberSince"), "sortOrder": i}
            for i, e in enumerate(body["memberships"])])
    if "profileLinks" in body:
        _replace(conn, "staff_profile_links", *scope, [{
            "site": e["site"], "url": e["url"].strip(), "sortOrder": i}
            for i, e in enumerate(body["profileLinks"])])
    if "consultationTypes" in body:
        _consultation_types(conn, tenant_id, user_id, body["consultationTypes"])
    if "slotRules" in body:
        _slot_rules(conn, tenant_id, user_id, body["slotRules"] or [])
    if "consents" in body:
        _consents(conn, tenant_id, user_id, actor_id, body["consents"] or [])


def _consultation_types(conn: Connection, tenant_id: str, user_id: str, types: list) -> None:
    taxes = [_tax_terms(conn, tenant_id, t["taxRateId"]) if t.get("taxRateId") else EXEMPT
             for t in types]
    _replace(conn, "staff_consultation_types", tenant_id, user_id, [{
        "name": t["name"].strip(), "duration": t["duration"],
        "durationUnit": t.get("durationUnit") or "minutes", "amount": Decimal(t["amount"]),
        "taxRateId": tax[0], "gstPercent": Decimal(tax[1]), "taxTreatment": tax[2],
        "sortOrder": i} for i, (t, tax) in enumerate(zip(types, taxes))])
    # The fee follows the first priced type, with that type's tax.
    for item, tax in zip(types, taxes):
        amount = Decimal(item["amount"])
        if amount > 0:
            repo.set_consultation_fee(conn, user_id, amount, tax[0], Decimal(tax[1]), tax[2])
            return


def _slot_rules(conn: Connection, tenant_id: str, user_id: str, rules: list) -> None:
    locked = repo.locked_rule_keys(conn, tenant_id)
    rejected = [r["ruleKey"] for r in rules if r["ruleKey"] in locked]
    if rejected:
        raise bad_request("slotRules: these rules are set by the clinic and cannot be overridden"
                          f" — {', '.join(rejected)}")
    _replace(conn, "booking_slot_rules", tenant_id, user_id, [{
        "ruleKey": r["ruleKey"], "numericValue": r.get("numericValue"), "unit": r.get("unit"),
        "textValue": _trimmed(r.get("textValue")), "isLocked": False} for r in rules])


def _consents(conn: Connection, tenant_id: str, user_id: str, actor_id: str,
              consents: list) -> None:
    """Journals only the switches that actually moved."""
    if not consents:
        return
    found = repo.find_consents(conn, tenant_id, user_id, [c["consentKey"] for c in consents])
    existing = {row["consentKey"]: dict(row) for row in found}
    events = []
    for item in consents:
        key, granted = item["consentKey"], item["isGranted"]
        current = existing.get(key)
        if current:
            if current["isGranted"] == granted:
                continue
            current["isGranted"] = granted
            repo.set_consent(conn, current["id"], granted)
        else:
            _insert(conn, "staff_publish_consents", tenant_id, user_id,
                    {"consentKey": key, "isGranted": granted})
            if not granted:  # never granted, so no decision to journal
                continue
        events.append({"consentKey": key, "isGranted": granted, "changedByUserId": actor_id})
    for event in events:
        _insert(conn, "staff_consent_events", tenant_id, user_id, event)
