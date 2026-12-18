"""PermissionSeeder, FeatureSeeder, PlanSeeder."""

import os

from sqlalchemy import text
from sqlalchemy.engine import Connection

from ._common import catalogs, table_exists


def permission_seeder(conn: Connection) -> None:
    perms = catalogs()["permissions"]
    for slug, p in perms.items():
        conn.execute(text(
            'INSERT INTO permissions (slug, permission, "user", feature, description)'
            " VALUES (:slug, :permission, :user, :feature, :description)"
            " ON CONFLICT (slug) DO UPDATE SET permission = EXCLUDED.permission,"
            ' "user" = EXCLUDED."user", feature = EXCLUDED.feature,'
            ' description = EXCLUDED.description, "updatedAt" = now()'),
            {"slug": slug, **p})
    current = {s for s, p in perms.items() if p["user"] == "tenant"}
    stale = [r.id for r in conn.execute(text(
        "SELECT id, slug FROM permissions WHERE \"user\" = 'tenant' AND \"deletedAt\" IS NULL"))
        if r.slug not in current]
    if stale:
        conn.execute(text('DELETE FROM role_permissions WHERE "permissionId" = ANY(:ids)'),
                     {"ids": stale})
        conn.execute(text("DELETE FROM permissions WHERE id = ANY(:ids)"), {"ids": stale})


def feature_seeder(conn: Connection) -> None:
    for slug, f in catalogs()["features"].items():
        existing = conn.execute(text(
            'SELECT id FROM features WHERE (slug = :slug OR "featureId" = :fid)'
            ' AND "deletedAt" IS NULL LIMIT 1'), {"slug": slug, "fid": f["id"]}).scalar()
        params = {"fid": f["id"], "slug": slug, "title": f["title"],
                  "description": f["description"], "category": f["category"]}
        if existing:
            conn.execute(text(
                'UPDATE features SET "featureId" = :fid, slug = :slug, title = :title,'
                ' description = :description, category = :category, "isActive" = true,'
                ' "updatedAt" = now() WHERE id = :id'), {**params, "id": existing})
        else:
            conn.execute(text(
                'INSERT INTO features ("featureId", slug, title, description, category, "isActive")'
                " VALUES (:fid, :slug, :title, :description, :category, true)"), params)


# --- plans ---------------------------------------------------------------------------------

ALL_FEATURE_SLUGS = list(catalogs()["features"])
CORE_PLATFORM_FEATURE_SLUGS = [
    "dashboard.access", "administration.roles", "administration.settings",
    "administration.notifications", "administration.cms", "administration.media",
    "support_ticket",
]
DEFAULT_ENTERPRISE_TENANT_SLUG = "test"


def _duration(base: float, p6: float, p12: float):
    return [{"durationMonths": 1, "pricePerMonth": base}, {"durationMonths": 6, "pricePerMonth": p6},
            {"durationMonths": 12, "pricePerMonth": p12}]


PUBLIC_PLANS = [
    {
        "name": "Starter", "description": "Perfect for individuals and small teams getting started",
        "type": "standard", "isActive": True, "billingCycle": "monthly", "basePrice": 29,
        "usersLimit": 5, "branchesLimit": 1, "storageLimitGb": 10, "color": "#10b981",
        "featureSlugs": [*CORE_PLATFORM_FEATURE_SLUGS, "patient.registration.create",
                         "patient.registration.search", "opd.appointment.booking",
                         "opd.consultation.view", "administration.staff.profile",
                         "administration.staff.roster"],
        "popularFeatures": ["Email Support", "Basic Dashboard", "Mobile App Access"],
        "durationOptions": _duration(29, 26.1, 23.2),
    },
    {
        "name": "Professional", "description": "For growing teams with advanced needs",
        "type": "standard", "isActive": True, "billingCycle": "monthly", "basePrice": 99,
        "usersLimit": 25, "branchesLimit": 4, "storageLimitGb": 100, "color": "#3b82f6",
        "featureSlugs": [
            *CORE_PLATFORM_FEATURE_SLUGS, "patient.registration.create",
            "patient.registration.search", "opd.appointment.booking", "opd.consultation.emr",
            "opd.consultation.view", "clinical.emr.notes", "clinical.document-repository.read",
            "clinical.document-repository.search", "clinical.document-repository.share",
            "clinical.document-repository.approve", "clinical.document-repository.create",
            "clinical.document-repository.update", "clinical.document-repository.delete",
            "clinical.document-repository.logs", "diagnostics.laboratory.orders",
            "finance.billing.invoice", "analytics.reports.revenue",
            "administration.staff.profile", "administration.staff.roster",
            # A single pharmacy; running several stays an Enterprise feature.
            "pharmacy.inventory.stock", "pharmacy.inventory.expiry", "pharmacy.dispensing.issue",
            "pharmacy.accounting.read", "pharmacy.costs.read",
            "pharmacy.billing.payment", "pharmacy.billing.refund",
            "pharmacy.inventory.purchase", "pharmacy.substitutions.approve",
        ],
        "popularFeatures": ["24/7 Support", "Advanced Reports", "Team Collaboration",
                            "Priority Queue"],
        "durationOptions": _duration(99, 89.1, 79.2),
    },
]
for _p in PUBLIC_PLANS:
    _p.update(totalSubscriptions=0, totalRevenue=0)

ENTERPRISE_TEMPLATE = {
    "description": "For large organizations requiring maximum control", "type": "custom",
    "isActive": True, "billingCycle": "monthly", "basePrice": 299, "usersLimit": 0,
    "branchesLimit": -1, "storageLimitGb": -1, "color": "#8b5cf6",
    "featureSlugs": ALL_FEATURE_SLUGS,
    "popularFeatures": ["Dedicated Account Manager", "Custom SLA", "Advanced Security",
                        "White-label"],
    "durationOptions": _duration(299, 269.1, 239.2),
    "totalSubscriptions": 0, "totalRevenue": 0,
}


def resolve_enterprise_tenant_slugs(raw: str | None = None) -> list[str]:
    raw = os.environ.get("ENTERPRISE_TENANT_SLUGS") if raw is None else raw
    configured = [s.strip().lower() for s in (raw or "").split(",") if s.strip()]
    return list(dict.fromkeys([DEFAULT_ENTERPRISE_TENANT_SLUG, *configured]))


def build_plan_seed_data(slugs: list[str] | None = None) -> list[dict]:
    slugs = resolve_enterprise_tenant_slugs() if slugs is None else slugs
    return [*PUBLIC_PLANS, *({
        **ENTERPRISE_TEMPLATE,
        "name": "Enterprise" if s == DEFAULT_ENTERPRISE_TENANT_SLUG else f"Enterprise ({s})",
        "tenantSlug": s} for s in slugs)]


def _num(v) -> str:
    # String(number) in JS: 29 -> "29", 26.1 -> "26.1"
    return str(int(v)) if float(v).is_integer() else str(v)


def plan_seeder(conn: Connection, enterprise_tenant_slugs: list[str] | None = None) -> None:
    import json

    if not table_exists(conn, "plans"):
        print("Skipping plan seeder: plans table does not exist yet.")
        return
    runtime_plans: dict[str, object] = {}
    for sp in build_plan_seed_data(enterprise_tenant_slugs):
        existing = conn.execute(text(
            'SELECT id FROM plans WHERE name = :n AND "deletedAt" IS NULL'),
            {"n": sp["name"]}).scalar()
        tenant_id = None
        if sp.get("tenantSlug"):
            tenant_id = conn.execute(text(
                'SELECT id FROM tenants WHERE slug = :s AND "deletedAt" IS NULL'),
                {"s": sp["tenantSlug"]}).scalar()
        feats = conn.execute(text(
            'SELECT id, slug FROM features WHERE slug = ANY(:s) AND "deletedAt" IS NULL'),
            {"s": sp["featureSlugs"]}).all()
        missing = [s for s in sp["featureSlugs"] if s not in {f.slug for f in feats}]
        if missing:
            raise RuntimeError(
                f'Plan "{sp["name"]}" is referencing unknown feature slug(s): {", ".join(missing)}')
        params = {
            "name": sp["name"], "description": sp["description"], "type": sp["type"],
            "isActive": sp["isActive"], "billingCycle": sp["billingCycle"],
            "basePrice": _num(sp["basePrice"]), "usersLimit": sp["usersLimit"],
            "branchesLimit": sp["branchesLimit"], "storageLimitGb": sp["storageLimitGb"],
            "color": sp["color"], "popularFeatures": sp["popularFeatures"],
            "durationOptions": json.dumps(sp["durationOptions"]),
            "totalSubscriptions": sp["totalSubscriptions"],
            "totalRevenue": _num(sp["totalRevenue"]), "tenantId": tenant_id,
        }
        if existing:
            plan_id = existing
            conn.execute(text(
                'UPDATE plans SET name=:name, description=:description, type=:type,'
                ' "isActive"=:isActive, "billingCycle"=:billingCycle, "basePrice"=:basePrice,'
                ' "usersLimit"=:usersLimit, "branchesLimit"=:branchesLimit,'
                ' "storageLimitGb"=:storageLimitGb, color=:color,'
                ' "popularFeatures"=:popularFeatures, "durationOptions"=CAST(:durationOptions AS jsonb),'
                ' "totalSubscriptions"=:totalSubscriptions, "totalRevenue"=:totalRevenue,'
                ' "tenantId"=:tenantId, "updatedAt"=now() WHERE id=:id'), {**params, "id": plan_id})
        else:
            plan_id = conn.execute(text(
                'INSERT INTO plans (name, description, type, "isActive", "billingCycle", "basePrice",'
                ' "usersLimit", "branchesLimit", "storageLimitGb", color, "popularFeatures",'
                ' "durationOptions", "totalSubscriptions", "totalRevenue", "tenantId")'
                " VALUES (:name, :description, :type, :isActive, :billingCycle, :basePrice,"
                " :usersLimit, :branchesLimit, :storageLimitGb, :color, :popularFeatures,"
                " CAST(:durationOptions AS jsonb), :totalSubscriptions, :totalRevenue, :tenantId)"
                " RETURNING id"), params).scalar_one()
        if sp.get("tenantSlug") and tenant_id:
            runtime_plans[sp["tenantSlug"]] = plan_id
        want = {f.id for f in feats}
        have = {r.featureId for r in conn.execute(text(
            'SELECT "featureId" FROM plan_features WHERE "planId" = :p'), {"p": plan_id})}
        if have - want:
            conn.execute(text('DELETE FROM plan_features WHERE "planId" = :p AND "featureId" = ANY(:f)'),
                         {"p": plan_id, "f": list(have - want)})
        if want - have:
            conn.execute(text('INSERT INTO plan_features ("planId", "featureId") VALUES (:p, :f)'),
                         [{"p": plan_id, "f": f} for f in want - have])

    for slug, plan_id in runtime_plans.items():
        tenant = conn.execute(text(
            'SELECT id, "planId" FROM tenants WHERE slug = :s AND "deletedAt" IS NULL'),
            {"s": slug}).first()
        if tenant is None:
            print(f'Skipping full-feature plan binding: no tenant with slug "{slug}".')
            continue
        if tenant.planId != plan_id:
            conn.execute(text('UPDATE tenants SET "planId" = :p, "updatedAt" = now() WHERE id = :t'),
                         {"p": plan_id, "t": tenant.id})
        # Entitlements are read off the latest SUBSCRIPTION, not tenant.planId.
        affected = conn.execute(text(
            'UPDATE subscriptions SET "planId" = :p, "updatedAt" = now() WHERE "tenantId" = :t'),
            {"p": plan_id, "t": tenant.id}).rowcount
        if not affected:
            print(f'Tenant "{slug}" now points at the full-feature plan, but it has no '
                  "subscription row - feature entitlements resolve to none until one exists. "
                  "Create a subscription for this tenant, then re-run.")
