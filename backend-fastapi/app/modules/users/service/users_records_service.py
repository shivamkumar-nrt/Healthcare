"""Reading a staff account and shaping it as users.mapper.ts does."""

from sqlalchemy.engine import Connection

from app.core.clock import iso
from app.common.filters.errors import not_found
from app.common.interceptors.response import iso_utc
from app.modules.users.repository import users_repository as repo
from app.modules.users.service.users_profile_service import load_onboarding, number


def find_user(conn: Connection, user_id: str, tenant_id: str) -> dict:
    """The account with its role, profile and branch postings, or 404."""
    user = repo.find_account(conn, user_id, tenant_id)
    if not user:
        raise not_found("User not found")
    user = dict(user)
    profile = repo.find_profile(conn, user_id)
    user["profile"] = dict(profile) if profile else None
    user["assignments"] = [{
        "branchId": str(row.branchId), "isPrimary": row.isPrimary,
        "id": None if row.id is None else str(row.id), "name": row.name,
    } for row in repo.list_assignments(conn, user_id, tenant_id)]
    return user


def _id(value) -> str | None:
    return str(value) if value else None


def detail(conn: Connection, user: dict, tenant_id: str, *, onboarding: bool = True,
           assignments: bool = True) -> dict:
    profile = user["profile"] or {}
    posted = user["assignments"] if assignments else []
    branch_ids = [a["branchId"] for a in posted] or (
        [str(profile["branchId"])] if profile.get("branchId") else [])
    primary = next((a["branchId"] for a in posted if a["isPrimary"]),
                   branch_ids[0] if branch_ids else None)
    first, last = profile.get("firstName") or "", profile.get("lastName") or ""
    name = f"{first} {last}".strip() or user["email"]

    def of(key):
        return profile.get(key) or None

    record = None
    if onboarding and user["profile"]:
        record = load_onboarding(conn, tenant_id, str(user["id"]), user["profile"])
    return {
        "id": str(user["id"]),
        "fullName": name,
        "email": user["email"],
        "firstName": first,
        "lastName": last,
        "phoneNumber": of("phoneNumber"),
        "bio": of("bio"),
        "username": of("jobRole"),
        "roleId": _id(user["roleId"]),
        "roleName": user["roleName"],
        "isActive": user["isActive"],
        "isTenantOwner": user["isTenantOwner"],
        "departmentId": _id(profile.get("departmentId")),
        "departmentName": of("departmentName") or of("department"),
        "branchId": _id(profile.get("branchId")),
        "branchName": of("branchName"),
        "branchIds": branch_ids,
        "primaryBranchId": primary,
        "branches": [{"id": a["id"], "name": a["name"], "isPrimary": a["isPrimary"]}
                     for a in posted if a["id"]],
        "designation": of("designation"),
        "specialization": of("specialization"),
        "licenseNo": of("licenseNo"),
        "qualification": of("qualification"),
        "experience": of("experience"),
        "consultationFee": number(profile.get("consultationFee")),
        "workingDays": of("workingDays"),
        "workingHours": of("workingHours"),
        "emergencyContactName": of("emergencyContactName"),
        "emergencyContactPhone": of("emergencyContactPhone"),
        "emergencyContactRelation": of("emergencyContactRelation"),
        "staffOnboarding": record,
        "createdAt": iso_utc(user["createdAt"]),
        "updatedAt": iso_utc(user["updatedAt"]),
        "lastLoginAt": iso(user["lastLoginAt"]),
    }


def journal(mapped: dict) -> dict:
    """NestJS masks a response holding Date objects, which journals each of them as {}."""
    entry = dict(mapped)
    if entry.get("lastLoginAt"):
        entry["lastLoginAt"] = {}
    if entry.get("staffOnboarding"):
        record = entry["staffOnboarding"] = dict(entry["staffOnboarding"])
        for key in ("declarationSignedAt", "dataUseAcknowledgedAt", "onboardingReviewedAt"):
            if record.get(key):
                record[key] = {}
    return entry


def list_item(row) -> dict:
    profile = None
    if row["profileId"]:
        profile = {key: row[key] for key in (
            "firstName", "lastName", "phoneNumber", "bio", "jobRole", "designation",
            "specialization")}
        profile.update({
            "department": row["departmentName"] if row["departmentName"] is not None
            else row["department"],
            "branch": None,  # the NestJS list does not load the branch
            "avatar": row["avatar"],
            "onboardingStatus": row["onboardingStatus"] or "draft",
            "onboardingReviewOutcome": row["onboardingReviewOutcome"],
        })
    return {
        "id": str(row["id"]),
        "email": row["email"],
        "isActive": row["isActive"],
        "isTenantOwner": row["isTenantOwner"],
        "roleId": _id(row["roleId"]),
        "createdAt": iso_utc(row["createdAt"]),
        "updatedAt": iso_utc(row["updatedAt"]),
        "lastLoginAt": iso(row["lastLoginAt"]),
        "profile": profile,
        "role": None if not row["roleRef"] else {
            "id": str(row["roleRef"]), "name": row["roleName"],
            "scope": "pharmacy" if row["roleScope"] == "pharmacy" else "emr",
        },
    }
