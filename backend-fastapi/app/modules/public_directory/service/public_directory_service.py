"""PublicDirectoryService: a read-only, cross-tenant directory of hospitals and doctors.

Public by design: the caller cannot pass a tenant. Eligibility is decided in the repository, from
the tenants table: active, a real clinic, not hosted by another tenant, not suspended; admin and
outside pharmacy-operator tenants never appear.
"""

import math

from sqlalchemy.engine import Connection

from app.common.filters.errors import not_found
from app.core.ipd_second import locale_key
from app.modules.public_directory.repository import public_directory_repository as repo
from app.modules.public_directory.service import public_directory_mapper_service as m
from app.modules.public_directory.entity.public_directory_entity import (
    DAY_RANK, DEFAULT_LIMIT, FACET_LIMIT, MAX_HOSPITAL_DOCTORS, MAX_OTHER_PROFILES,
    RELATED_DOCTORS, UNSET_SUPPORT_EMAILS, VERIFIED_ONBOARDING,
)


def paginate(data: list, total: int, page: int, limit: int, base_path: str) -> dict:
    pages = max(1, math.ceil(total / limit))

    def link(target: int) -> str:
        return f"{base_path}?page={target}&limit={limit}"

    return {"data": data,
            "meta": {"totalItems": total, "itemCount": len(data), "itemsPerPage": limit,
                     "totalPages": pages, "currentPage": page},
            "links": {"first": link(1), "previous": link(page - 1) if page > 1 else None,
                      "next": link(page + 1) if page < pages else None, "last": link(pages)}}


# ── Shared lookups ──────────────────────────────────────────────────────────

def _brandings(conn, tenant_ids: list[str]) -> dict[str, dict]:
    return {row["tenantId"]: row for row in repo.brandings(conn, tenant_ids)}


def _hospital_refs(conn, tenants: list[dict]) -> dict[str, dict]:
    unique = list({t["id"]: t for t in tenants}.values())
    if not unique:
        return {}
    brandings = _brandings(conn, [t["id"] for t in unique])
    return {t["id"]: m.to_hospital_ref(t, brandings.get(t["id"])) for t in unique}


def _public_branches(conn, tenant_ids: list[str]) -> list[dict]:
    if not tenant_ids:
        return []
    return repo.public_branches(conn, tenant_ids)


def _clinical_departments(conn, tenant_ids: list[str]) -> list[dict]:
    return repo.clinical_departments(conn, tenant_ids)


def _load_consents(conn, user_ids: list[str]) -> dict[str, set]:
    granted: dict[str, set] = {}
    if not user_ids:
        return granted
    for row in repo.granted_consents(conn, user_ids):
        granted.setdefault(row["userId"], set()).add(row["consentKey"])
    return granted


def _live_schedules(conn, doctor_ids: list[str]) -> list[dict]:
    """Active schedules with at least one active session, with their branch."""
    if not doctor_ids:
        return []
    schedules = repo.schedules_of(conn, doctor_ids)
    if not schedules:
        return []
    sessions = repo.active_sessions(conn, [s["id"] for s in schedules])
    branches = {b["id"]: b for b in repo.branches_by_ids(
        conn, list({s["branchId"] for s in schedules}))}
    live = []
    for schedule in schedules:
        schedule["sessions"] = [dict(s) for s in sessions if s["scheduleId"] == schedule["id"]]
        schedule["branch"] = branches.get(schedule["branchId"])
        if schedule["sessions"]:
            live.append(schedule)
    return live


def _practice_branches(doctor: dict, schedules: list[dict]) -> list[dict]:
    """The public branches a doctor consults at: home branch first, then every live schedule's."""
    own = [s for s in schedules
           if s["doctorId"] == doctor["id"] and s["tenantId"] == doctor["tenantId"]]
    scheduled = [s["branch"] for s in own]
    if len(scheduled) > 1 and any(branch is None for branch in scheduled):
        raise RuntimeError("a live schedule's branch was deleted")  # NestJS throws a TypeError
    scheduled.sort(key=lambda b: (not b.get("isPrimary"), locale_key(b["name"])))
    seen: set[str] = set()
    found = []
    for branch in [doctor.get("branchRef"), *scheduled]:
        if not branch or not m.is_public_branch(branch) or branch["id"] in seen:
            continue
        seen.add(branch["id"])
        found.append(branch)
    return found


def _doctor_items(conn, doctors: list[dict], hospital: dict | None = None) -> list[dict]:
    if not doctors:
        return []
    ids = [d["id"] for d in doctors]
    refs = {} if hospital else _hospital_refs(conn, [d["tenant"] for d in doctors])
    consents = _load_consents(conn, ids)
    schedules = _live_schedules(conn, ids)
    return [m.to_directory_doctor(
        d, hospital or refs[d["tenantId"]], consents.get(d["id"], frozenset()),
        _practice_branches(d, [s for s in schedules if s["doctorId"] == d["id"]]))
        for d in doctors]


# ── Hospitals ───────────────────────────────────────────────────────────────

def list_hospitals(conn: Connection, query: dict) -> dict:
    page = query.get("page") or 1
    limit = query.get("limit") or DEFAULT_LIMIT
    pattern = m.like_pattern(query["search"]) if query.get("search") else None
    total, rows = repo.page_hospitals(conn, query, pattern, page, limit)
    items = _hospital_items(conn, [dict(row) for row in rows])
    return paginate(items, total, page, limit, "/directory/hospitals")


def _hospital_items(conn, tenants: list[dict]) -> list[dict]:
    if not tenants:
        return []
    ids = [t["id"] for t in tenants]
    refs = _hospital_refs(conn, tenants)
    brandings = _brandings(conn, ids)
    branches = _public_branches(conn, ids)
    doctors = repo.doctors(conn, ' AND t.id = ANY(CAST(:ids AS uuid[]))', {"ids": ids})
    departments = _clinical_departments(conn, ids)
    items = []
    for tenant in tenants:
        own = [b for b in branches if b["tenantId"] == tenant["id"]]
        team = [d for d in doctors if d["tenantId"] == tenant["id"]]
        specialties = m.unique_labels([d["profile"].get("specialization") for d in team])
        if not specialties:
            specialties = m.unique_labels(
                [d["name"] for d in departments if d["tenantId"] == tenant["id"]])
        primary = next((b for b in own if b.get("isPrimary")), own[0] if own else None)
        items.append({
            **refs[tenant["id"]],
            "tagline": m.public_tagline((brandings.get(tenant["id"]) or {}).get("tagline")),
            "cities": m.unique_labels([b.get("city") for b in own]),
            "address": m.to_directory_branch(primary)["address"] if primary else None,
            "specialties": specialties,
            "doctorCount": len(team),
            "branchCount": len(own),
            "siteUrl": m.site_url(tenant["slug"]),
        })
    return items


def _eligible_tenant(conn, slug: str) -> dict:
    row = repo.find_eligible_tenant(conn, slug)
    if not row:
        raise not_found("Hospital not found")
    return dict(row)


def _department_summaries(departments: list[dict], doctors: list[dict]) -> list[dict]:
    counts: dict[str, int] = {}
    for doctor in doctors:
        for label in m.unique_labels([doctor.get("departmentRef"),
                                      doctor["profile"].get("specialization")]):
            counts[label.lower()] = counts.get(label.lower(), 0) + 1
    seen: set[str] = set()
    summaries = []
    for dept in departments:
        name = m.clean_text(dept["name"])
        if not name or name.lower() in seen:
            continue
        seen.add(name.lower())
        summaries.append({"name": name, "description": m.clean_text(dept.get("description")),
                          "doctorCount": counts.get(name.lower(), 0)})
    return summaries


def get_hospital(conn: Connection, slug: str) -> dict:
    tenant = _eligible_tenant(conn, slug)
    item = _hospital_items(conn, [tenant])[0]
    branding = (_brandings(conn, [tenant["id"]]).get(tenant["id"])) or {}
    branches = _public_branches(conn, [tenant["id"]])
    departments = _clinical_departments(conn, [tenant["id"]])
    doctors = repo.doctors(
        conn, " AND t.id = CAST(:tenant AS uuid)", {"tenant": tenant["id"]},
        f' ORDER BY p."firstName" ASC, p."lastName" ASC LIMIT {MAX_HOSPITAL_DOCTORS}')
    sections = repo.landing_sections(conn, tenant["id"])
    ref = {key: item[key] for key in ("slug", "name", "logoUrl", "primaryColor", "currencySymbol")}
    primary = next((b for b in branches if b.get("isPrimary")), branches[0] if branches else None)
    doctor_items = _doctor_items(conn, doctors, ref)
    fees = [d["consultationFee"] for d in doctor_items if d["consultationFee"] is not None]
    support_email = m.clean_text(branding.get("supportEmail"))
    website = m.clean_text(branding.get("website"))
    return {
        **item,
        "description": m.clean_text(branding.get("description")),
        "phone": m.clean_text(branding.get("phoneNumber"))
        or m.clean_text(primary.get("phone") if primary else None),
        "email": support_email if support_email
        and support_email.lower() not in UNSET_SUPPORT_EMAILS
        else m.clean_text(primary.get("email") if primary else None),
        "website": website if website and m.HTTP_URL.fullmatch(website) else None,
        "stats": {
            "doctorCount": len(doctor_items),
            "specialtyCount": len(item["specialties"]),
            "branchCount": len(branches),
            "minFee": min(fees) if fees else None,
            "maxFee": max(fees) if fees else None,
            "teleconsultation": any(d["teleconsultation"] for d in doctor_items),
            "languages": m.clean_list([lang for d in doctor_items for lang in d["languages"]]),
        },
        "content": m.to_hospital_content(sections, item["siteUrl"]),
        "departments": _department_summaries(departments, doctors),
        "branches": [m.to_directory_branch(b) for b in branches],
        "doctors": doctor_items,
        "bookingUrl": f'{item["siteUrl"]}/book-appointment' if item["siteUrl"] else None,
    }


# ── Doctors ─────────────────────────────────────────────────────────────────

def list_doctors(conn: Connection, query: dict) -> dict:
    page = query.get("page") or 1
    limit = query.get("limit") or DEFAULT_LIMIT
    pattern = m.like_pattern(query["search"]) if query.get("search") else None
    total, doctors = repo.page_doctors(conn, query, pattern, page, limit)
    items = _doctor_items(conn, doctors)
    return paginate(items, total, page, limit, "/directory/doctors")


def get_doctor(conn: Connection, doctor_id: str) -> dict:
    found = repo.doctors(conn, " AND u.id = CAST(:id AS uuid)", {"id": doctor_id})
    if not found:
        raise not_found("Doctor not found")
    doctor = found[0]
    hospital = _hospital_refs(conn, [doctor["tenant"]])[doctor["tenantId"]]
    related_where = " AND t.id = CAST(:tenant AS uuid) AND u.id <> CAST(:id AS uuid)"
    related_params = {"tenant": doctor["tenantId"], "id": doctor["id"]}
    specialization = m.clean_text(doctor["profile"].get("specialization"))
    if specialization:
        related_where += " AND LOWER(TRIM(p.specialization)) = LOWER(:specialization)"
        related_params["specialization"] = specialization
    consents = _load_consents(conn, [doctor["id"]])
    schedules = _live_schedules(conn, [doctor["id"]])
    related = repo.doctors(conn, related_where, related_params,
                           f' ORDER BY p."firstName" ASC LIMIT {RELATED_DOCTORS}')
    own_consents = consents.get(doctor["id"], frozenset())
    branches = _practice_branches(doctor, schedules)
    base = m.to_directory_doctor(doctor, hospital, own_consents, branches)
    flat = [(schedule, session) for schedule in schedules for session in schedule["sessions"]]
    flat.sort(key=lambda pair: (DAY_RANK.get(pair[1]["day"].lower(), 9), pair[1]["startTime"]))
    sessions = [{
        "day": session["day"], "startTime": session["startTime"][:5],
        "endTime": session["endTime"][:5], "type": session["type"],
        "branch": m.clean_text(schedule["branch"]["name"])
        if m.is_public_branch(schedule["branch"]) else None,
    } for schedule, session in flat]
    related_items = _doctor_items(conn, related, hospital)
    also = _other_hospital_profiles(conn, doctor, own_consents)
    url = m.site_url(hospital["slug"])
    return {
        **base,
        **m.to_doctor_profile_extras(doctor, own_consents),
        "locations": [m.to_directory_branch(b) for b in branches],
        "sessions": sessions,
        "profileUrl": f'{url}/doctors/{doctor["id"]}' if url else None,
        "relatedDoctors": related_items,
        "alsoConsultsAt": also,
    }


def _other_hospital_profiles(conn, doctor: dict, consents) -> list[dict]:
    """The same doctor's profiles elsewhere: matched on council + number, confirmed by name.

    Both profiles must be verified and have consented to publishing the registration."""
    name_key = m.doctor_name_key(doctor)
    if (not name_key or "council_registration_number" not in consents
            or doctor["profile"].get("onboardingStatus") != VERIFIED_ONBOARDING):
        return []
    own = repo.council_registrations(conn, doctor["id"], doctor["tenantId"])
    own_keys = {key for row in own
                if (key := m.council_key(row["councilName"], row["registrationNumber"]))}
    numbers = list(dict.fromkeys(
        n for row in own if (n := m.normalize_registration_number(row["registrationNumber"]))))
    if not own_keys or not numbers:
        return []
    candidates = repo.other_profile_candidates(
        conn, doctor["tenantId"], VERIFIED_ONBOARDING, numbers, f" LIMIT {MAX_OTHER_PROFILES * 4}")
    named = [c for c in candidates if m.doctor_name_key(c) == name_key]
    if not named:
        return []
    ids = [c["id"] for c in named]
    their_rows = repo.registrations_of(conn, ids)
    their_consents = _load_consents(conn, ids)
    matches = [
        c for c in named
        if "council_registration_number" in their_consents.get(c["id"], ())
        and any(row["userId"] == c["id"] and row["tenantId"] == c["tenantId"]
                and (m.council_key(row["councilName"], row["registrationNumber"]) or "")
                in own_keys for row in their_rows)][:MAX_OTHER_PROFILES]
    return _doctor_items(conn, matches)


# ── Filters ─────────────────────────────────────────────────────────────────

def get_filters(conn: Connection) -> dict:
    specialty_rows = repo.specialty_facets(conn)
    city_rows = repo.city_facets(conn)
    language_rows = repo.language_facets(conn)
    hospital_count = repo.hospital_count(conn)
    doctor_count = repo.doctor_count(conn)

    def facets(rows) -> list[dict]:
        found = [{"name": row["name"], "count": int(row["count"]) or 0} for row in rows]
        found.sort(key=lambda f: (-f["count"], locale_key(f["name"])))
        return found[:FACET_LIMIT]

    return {"specialties": facets(specialty_rows), "cities": facets(city_rows),
            "languages": facets(language_rows),
            "hospitalCount": hospital_count, "doctorCount": doctor_count}
