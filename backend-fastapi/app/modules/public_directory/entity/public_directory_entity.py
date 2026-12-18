"""Public directory entity: limits, sort keys and the SQL fragments the directory queries share.

Eligibility is decided from the tenants table: active, a real clinic, not hosted by another
tenant, not suspended; admin and outside pharmacy-operator tenants never appear.
"""

from app.core.public_branch import PUBLIC_BRANCH_TYPES

MAX_LIMIT = 48
HOSPITAL_SORTS = ("name", "name_desc", "newest")
DOCTOR_SORTS = ("name", "experience", "fee_low", "fee_high")
GENDERS = ("male", "female", "other")
MAX_FEE = 1_000_000
DEFAULT_LIMIT = 12
MAX_HOSPITAL_DOCTORS = 200
RELATED_DOCTORS = 4
FACET_LIMIT = 100
MAX_OTHER_PROFILES = 6
VERIFIED_ONBOARDING = "verified"
# branding_settings column default: the platform's address, not the hospital's.
UNSET_SUPPORT_EMAILS = {"support@klinivate.com"}
DAYS = ("monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday")
DAY_RANK = {day: index for index, day in enumerate(DAYS)}
_TYPES = ", ".join(f"'{kind}'" for kind in PUBLIC_BRANCH_TYPES)

def eligible_tenant(a: str) -> str:
    """A hospital the directory may show: active, a real clinic, self-standing."""
    return (f"({a}.status = 'active' AND LOWER({a}.type) NOT IN ('admin', 'pharmacy_operator')"
            f" AND LOWER({a}.slug) <> 'admin' AND {a}.\"hostTenantId\" IS NULL"
            f" AND {a}.\"suspendedAt\" IS NULL AND {a}.\"deletedAt\" IS NULL)")


def doctor_cond(u: str, p: str, r: str) -> str:
    """Each hospital's own doctors-page rule, plus a first name (never show the login email)."""
    return (f"({u}.\"userType\" = 'TENANT' AND {u}.\"isActive\" = true"
            f" AND COALESCE(TRIM({p}.\"firstName\"), '') <> ''"
            f" AND (LOWER(COALESCE({r}.name, '')) LIKE '%doctor%'"
            f" OR LOWER(COALESCE({p}.designation, '')) LIKE '%doctor%'"
            f" OR COALESCE({p}.specialization, '') <> ''))")


def consent_exists(key: str) -> str:
    """True when the outer doctor `u` granted one publish consent. `key` is never user input."""
    alias = f"dc_{key}"
    return (f'EXISTS (SELECT 1 FROM staff_publish_consents {alias} WHERE {alias}."userId" = u.id'
            f' AND {alias}."consentKey" = \'{key}\' AND {alias}."isGranted" = true'
            f' AND {alias}."deletedAt" IS NULL)')


def public_branch_cond(a: str) -> str:
    return f"({a}.\"isActive\" = true AND {a}.type IN ({_TYPES}) AND {a}.\"hostBranchId\" IS NULL)"


DOCTOR_FROM = (
    ' FROM users u JOIN tenants t ON t.id = u."tenantId" AND t."deletedAt" IS NULL'
    ' JOIN user_profiles p ON p."userId" = u.id AND p."deletedAt" IS NULL'
    ' LEFT JOIN branches br ON br.id = p."branchId" AND br."deletedAt" IS NULL'
    ' LEFT JOIN departments dr ON dr.id = p."departmentId" AND dr."deletedAt" IS NULL'
    ' LEFT JOIN roles r ON r.id = u."roleId" AND r."deletedAt" IS NULL'
    ' LEFT JOIN branding_settings bs ON bs."tenantId" = t.id AND bs."deletedAt" IS NULL')
DOCTOR_WHERE = (f' WHERE u."deletedAt" IS NULL AND {doctor_cond("u", "p", "r")}'
                f" AND {eligible_tenant('t')}")
DOCTOR_SELECT = (
    'SELECT u.id::text AS id, u."tenantId"::text AS "tenantId", t.name AS tenant_name,'
    ' t.slug AS tenant_slug, to_jsonb(p) AS profile, to_jsonb(br) AS branch_ref,'
    ' dr.name AS dept_name')
