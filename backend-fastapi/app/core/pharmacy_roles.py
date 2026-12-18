"""Which permissions belong to the pharmacy workspace. Port of pharmacy-roles.ts."""

PHARMACY_ADMIN_ROLE_NAME = "Pharmacy Admin"
PHARMACY_OPERATORS_SLUG = "tenant:pharmacy.operators:manage"

# Outside the `pharmacy` namespace, but the pharmacy app's own screens need them.
_EXTRA = frozenset("tenant:" + name for name in (
    "dashboard:read", "notification:read", "notification:update", "notification:delete",
    "support_ticket:read", "support_ticket:create", "knowledge_base:read", "live_chat:read",
    "live_chat:update", "settings.general:read", "subscription:access",
    "operations.inventory:stock", "operations.inventory:transfers",
    "patient.registration:search", "patient.registration:create",
    "settings.notifications:read", "settings.payment-gateway:read",
))


def is_pharmacy_role_permission(slug: str) -> bool:
    if slug == PHARMACY_OPERATORS_SLUG:  # the hospital's decision, never the pharmacy's
        return False
    return slug.startswith(("tenant:pharmacy.", "tenant:pharmacy:", "tenant:nav.pharmacy.")) \
        or slug in _EXTRA


def role_scope(value) -> str:
    return "pharmacy" if value == "pharmacy" else "emr"
