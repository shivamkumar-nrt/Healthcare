type PermissionRule = {
  pattern: RegExp;
  required: string[];
};

const ROUTE_PERMISSION_RULES: PermissionRule[] = [
  // Per-tab navigation rules. Each sits ahead of the broader rule it
  // narrows, so a tab can be withheld on its own, and behind anything more
  // specific, so deeper routes keep the permission they already required.
  { pattern: /^\/users\/roles\/create(?:\/|$)/, required: ["role:create"] },
  {
    pattern: /^\/users\/roles\/[^/]+\/edit(?:\/|$)/,
    required: ["role:update", "role:edit"],
  },
  { pattern: /^\/users\/roles(?:\/|$)/, required: ["role:read"] },
  { pattern: /^\/users\/create(?:\/|$)/, required: ["user:create"] },
  {
    pattern: /^\/users\/[^/]+\/edit(?:\/|$)/,
    required: ["user:update", "user:edit"],
  },
  { pattern: /^\/users(?:\/|$)/, required: ["user:read"] },
  { pattern: /^\/team\/roles\/create(?:\/|$)/, required: ["role:create"] },
  {
    pattern: /^\/team\/roles\/[^/]+\/edit(?:\/|$)/,
    required: ["role:update"],
  },
  { pattern: /^\/team\/roles(?:\/|$)/, required: ["role:read"] },
  {
    pattern: /^\/administration\/roles\/create(?:\/|$)/,
    required: ["role:create"],
  },
  {
    pattern: /^\/administration\/roles\/[^/]+\/edit(?:\/|$)/,
    required: ["role:update"],
  },
  { pattern: /^\/administration\/roles(?:\/|$)/, required: ["role:read"] },
  { pattern: /^\/team\/staff\/create(?:\/|$)/, required: ["staff:create"] },
  {
    pattern: /^\/team\/staff\/[^/]+\/edit(?:\/|$)/,
    required: ["staff:update"],
  },
  { pattern: /^\/team\/staff(?:\/|$)/, required: ["staff:read"] },
  {
    pattern: /^\/administration\/staff\/create(?:\/|$)/,
    required: ["staff:create"],
  },
  {
    pattern: /^\/administration\/staff\/[^/]+\/edit(?:\/|$)/,
    required: ["staff:update"],
  },
  { pattern: /^\/administration\/staff(?:\/|$)/, required: ["staff:read"] },
  {
    pattern: /^\/branches\/branches\/new(?:\/|$)/,
    required: ["branches:create"],
  },
  {
    pattern: /^\/branches\/branches\/[^/]+\/edit(?:\/|$)/,
    required: ["branches:update"],
  },
  { pattern: /^\/branches\/branches(?:\/|$)/, required: ["branches:read"] },
  {
    pattern: /^\/administration\/branches\/new(?:\/|$)/,
    required: ["branches:create"],
  },
  {
    pattern: /^\/administration\/branches\/[^/]+\/edit(?:\/|$)/,
    required: ["branches:update"],
  },
  {
    pattern: /^\/administration\/branches(?:\/|$)/,
    required: ["branches:read"],
  },
  {
    pattern: /^\/administration\/departments(?:\/|$)/,
    required: ["departments:read"],
  },
  {
    pattern: /^\/settings\/addresses\/add(?:\/|$)/,
    required: ["branches:create"],
  },
  {
    pattern: /^\/settings\/addresses\/[^/]+\/edit(?:\/|$)/,
    required: ["branches:update"],
  },
  { pattern: /^\/settings\/addresses(?:\/|$)/, required: ["branches:read"] },
  {
    pattern: /^\/settings\/departments(?:\/|$)/,
    required: ["departments:read"],
  },
  { pattern: /^\/tenants\/create(?:\/|$)/, required: ["tenant:create"] },
  { pattern: /^\/tenants\/[^/]+\/edit(?:\/|$)/, required: ["tenant:update"] },
  { pattern: /^\/tenants(?:\/|$)/, required: ["tenant:read"] },
  { pattern: /^\/plans\/create(?:\/|$)/, required: ["plan:create"] },
  { pattern: /^\/plans\/[^/]+\/edit(?:\/|$)/, required: ["plan:update"] },
  { pattern: /^\/plans\/features(?:\/|$)/, required: ["feature:read"] },
  { pattern: /^\/plans(?:\/|$)/, required: ["plan:read"] },
  {
    pattern: /^\/subscriptions\/add-ons(?:\/|$)/,
    required: ["add_on:read"],
  },
  {
    pattern: /^\/subscriptions\/ai-usage(?:\/|$)/,
    required: ["ai_usage:read"],
  },
  { pattern: /^\/subscriptions(?:\/|$)/, required: ["tenant:read"] },
  {
    pattern: /^\/settings\/branding(?:\/|$)/,
    required: [
      "setting:read",
      "setting:update",
      "settings.branding:read",
      "settings.branding:update",
    ],
  },
  {
    pattern: /^\/settings\/payment-gateway(?:\/|$)/,
    required: [
      "setting:read",
      "setting:update",
      "settings.payment-gateway:read",
      "settings.payment-gateway:update",
    ],
  },
  {
    // Platform-wide provider credentials: only the generic admin setting
    // permissions apply, there is no tenant-scoped equivalent to grant.
    pattern: /^\/settings\/ai-providers(?:\/|$)/,
    required: ["setting:read", "setting:update"],
  },
  {
    // The platform SMTP (Super Admin -> Settings -> Email (SMTP)). Like AI
    // Providers, a platform-wide setting: only the generic admin permissions.
    pattern: /^\/settings\/email(?:\/|$)/,
    required: ["setting:read", "setting:update"],
  },
  {
    pattern: /^\/settings\/security(?:\/|$)/,
    required: [
      "setting:read",
      "setting:update",
      "settings.security:read",
      "settings.security:update",
    ],
  },
  {
    pattern: /^\/settings\/backup(?:\/|$)/,
    required: ["setting:read", "setting:update"],
  },
  {
    pattern: /^\/settings(?:\/|$)/,
    required: ["setting:read", "settings.general:read"],
  },
  {
    pattern: /^\/administration\/general(?:\/|$)/,
    required: ["settings.general:read"],
  },
  {
    pattern: /^\/administration\/integrations(?:\/|$)/,
    required: ["settings.integrations:read", "settings.integrations:update"],
  },
  {
    pattern: /^\/administration\/security(?:\/|$)/,
    required: ["tenant:nav.administration.security:read"],
  },
  {
    pattern: /^\/administration\/security(?:\/|$)/,
    required: ["settings.security:read", "settings.security:update"],
  },
  {
    pattern: /^\/administration\/payment-gateway(?:\/|$)/,
    required: [
      "settings.payment-gateway:read",
      "settings.payment-gateway:update",
    ],
  },
  {
    pattern: /^\/administration\/notifications(?:\/|$)/,
    required: ["tenant:nav.administration.notifications:read"],
  },
  {
    pattern: /^\/administration\/notifications(?:\/|$)/,
    required: ["settings.notifications:read", "settings.notifications:update"],
  },
  {
    pattern: /^\/administration\/media(?:\/|$)/,
    required: ["asset:read", "asset:create", "asset:update", "asset:delete"],
  },
  {
    pattern: /^\/communications\/email-templates\/create(?:\/|$)/,
    required: ["email_template:create"],
  },
  {
    pattern: /^\/communications\/email-templates\/[^/]+\/edit(?:\/|$)/,
    required: ["email_template:update"],
  },
  {
    pattern: /^\/communications\/email-templates(?:\/|$)/,
    required: ["email_template:read"],
  },
  {
    pattern: /^\/communications\/announcements\/create(?:\/|$)/,
    required: ["announcement:create"],
  },
  {
    pattern: /^\/communications\/announcements\/[^/]+\/edit(?:\/|$)/,
    required: ["announcement:update"],
  },
  {
    pattern: /^\/communications\/announcements(?:\/|$)/,
    required: ["announcement:read"],
  },
  {
    pattern: /^\/support\/knowledge-base\/create(?:\/|$)/,
    required: ["knowledge_base:create"],
  },
  {
    pattern: /^\/support\/knowledge-base\/[^/]+\/edit(?:\/|$)/,
    required: ["knowledge_base:update"],
  },
  {
    pattern: /^\/support\/knowledge-base(?:\/|$)/,
    required: ["knowledge_base:read"],
  },
  {
    pattern: /^\/support\/tickets\/create(?:\/|$)/,
    required: ["support_ticket:create"],
  },
  { pattern: /^\/support\/tickets(?:\/|$)/, required: ["support_ticket:read"] },
  // `/support` is a protected prefix, so without a rule of its own the admin
  // live chat inbox fell through to the deny branch for every role, including
  // the platform owner.
  { pattern: /^\/support\/live-chat(?:\/|$)/, required: ["live_chat:read"] },
  { pattern: /^\/cms\/create-page(?:\/|$)/, required: ["cms_page:create"] },
  {
    pattern: /^\/cms\/pages\/[^/]+\/edit(?:\/|$)/,
    required: ["cms_page:update"],
  },
  { pattern: /^\/cms(?:\/|$)/, required: ["cms_page:read"] },
  {
    pattern: /^\/media(?:\/|$)/,
    required: ["asset:read", "asset:create", "asset:update", "asset:delete"],
  },
  {
    pattern: /^\/pharmacy\/pharmacies\/create(?:\/|$)/,
    required: ["tenant:pharmacy:multi-location"],
  },
  {
    pattern: /^\/pharmacy\/pharmacies\/[^/]+\/edit(?:\/|$)/,
    required: ["tenant:pharmacy:multi-location"],
  },
  {
    pattern: /^\/pharmacy\/pharmacies(?:\/|$)/,
    required: ["tenant:nav.pharmacy.pharmacies:read"],
  },
  {
    pattern: /^\/pharmacy\/pharmacies(?:\/|$)/,
    required: ["tenant:pharmacy:multi-location"],
  },
  {
    pattern: /^\/pharmacy\/warehouses\/create(?:\/|$)/,
    required: ["tenant:pharmacy:multi-location"],
  },
  {
    pattern: /^\/pharmacy\/warehouses\/[^/]+\/edit(?:\/|$)/,
    required: ["tenant:pharmacy:multi-location"],
  },
  {
    pattern: /^\/pharmacy\/warehouses(?:\/|$)/,
    required: ["tenant:nav.pharmacy.warehouses:read"],
  },
  {
    pattern: /^\/pharmacy\/warehouses(?:\/|$)/,
    required: ["tenant:pharmacy:multi-location"],
  },
  {
    pattern: /^\/pharmacy\/purchase-orders\/create(?:\/|$)/,
    required: ["tenant:operations.inventory:purchase"],
  },
  {
    pattern: /^\/pharmacy\/purchase-orders\/[^/]+\/edit(?:\/|$)/,
    required: ["tenant:operations.inventory:purchase"],
  },
  {
    pattern: /^\/pharmacy\/purchase-orders(?:\/|$)/,
    required: ["tenant:operations.inventory:purchase"],
  },
  {
    pattern: /^\/pharmacy\/suppliers\/create(?:\/|$)/,
    required: ["tenant:pharmacy.inventory:stock"],
  },
  {
    pattern: /^\/pharmacy\/suppliers\/[^/]+\/edit(?:\/|$)/,
    required: ["tenant:pharmacy.inventory:stock"],
  },
  {
    pattern: /^\/pharmacy\/suppliers(?:\/|$)/,
    required: ["tenant:nav.pharmacy.suppliers:read"],
  },
  {
    pattern: /^\/pharmacy\/suppliers(?:\/|$)/,
    required: ["tenant:pharmacy.inventory:stock"],
  },
  {
    pattern: /^\/pharmacy\/stock(?:\/|$)/,
    required: ["tenant:nav.pharmacy.stock:read"],
  },
  {
    pattern: /^\/pharmacy\/stock(?:\/|$)/,
    required: ["tenant:pharmacy.inventory:stock"],
  },
  {
    pattern: /^\/pharmacy\/medicines\/create(?:\/|$)/,
    required: ["tenant:pharmacy.inventory:stock"],
  },
  {
    pattern: /^\/pharmacy\/medicines\/[^/]+\/edit(?:\/|$)/,
    required: ["tenant:pharmacy.inventory:stock"],
  },
  {
    pattern: /^\/pharmacy\/medicines(?:\/|$)/,
    required: ["tenant:nav.pharmacy.medicines:read"],
  },
  {
    pattern: /^\/pharmacy\/medicines(?:\/|$)/,
    required: [
      "tenant:pharmacy.inventory:stock",
      "tenant:pharmacy.inventory:expiry",
    ],
  },
  {
    pattern: /^\/opd\/prescriptions(?:\/|$)/,
    required: ["tenant:opd.consultation:emr", "tenant:opd.consultation:view"],
  },
  {
    pattern: /^\/medical-masters\/diagnosis(?:\/|$)/,
    required: ["tenant:nav.medical-masters.diagnosis:read"],
  },
  {
    pattern: /^\/medical-masters\/chief-complaints(?:\/|$)/,
    required: ["tenant:nav.medical-masters.chief-complaints:read"],
  },
  {
    pattern: /^\/medical-masters\/symptoms(?:\/|$)/,
    required: ["tenant:nav.medical-masters.symptoms:read"],
  },
  {
    pattern: /^\/medical-masters\/symptom-(?:locations|durations)(?:\/|$)/,
    required: ["tenant:nav.medical-masters.symptoms:read"],
  },
  {
    pattern: /^\/medical-masters\/allergies(?:\/|$)/,
    required: ["tenant:nav.medical-masters.allergies:read"],
  },
  {
    pattern: /^\/medical-masters\/services(?:\/|$)/,
    required: ["tenant:nav.medical-masters.services:read"],
  },
  {
    pattern: /^\/medical-masters\/pre-op-checklists(?:\/|$)/,
    required: ["tenant:nav.medical-masters.pre-op-checklists:read"],
  },
  {
    pattern: /^\/medical-masters\/post-op-instructions(?:\/|$)/,
    required: ["tenant:nav.medical-masters.post-op-instructions:read"],
  },
  {
    pattern: /^\/medical-masters\/prescription-templates(?:\/|$)/,
    required: ["tenant:nav.medical-masters.prescription-templates:read"],
  },
  {
    pattern: /^\/procedures\/catalog\/add(?:\/|$)/,
    required: ["tenant:procedure.catalog:create"],
  },
  {
    pattern: /^\/procedures\/catalog\/[^/]+\/edit(?:\/|$)/,
    required: ["tenant:procedure.catalog:update"],
  },
  {
    pattern: /^\/procedures\/catalog(?:\/|$)/,
    required: [
      "tenant:procedure.catalog:read",
      "tenant:procedure.catalog:update",
    ],
  },
  {
    pattern: /^\/procedures\/packages\/add(?:\/|$)/,
    required: ["tenant:procedure.packages:create"],
  },
  {
    pattern: /^\/procedures\/packages\/[^/]+\/edit(?:\/|$)/,
    required: ["tenant:procedure.packages:update"],
  },
  {
    pattern: /^\/procedures\/packages(?:\/|$)/,
    required: [
      "tenant:procedure.packages:read",
      "tenant:procedure.packages:update",
    ],
  },
  {
    pattern: /^\/procedures\/room-masters(?:\/|$)/,
    required: [
      "tenant:procedure.room-masters:read",
      "tenant:procedure.room-masters:update",
    ],
  },
  {
    pattern: /^\/procedures\/rooms\/add(?:\/|$)/,
    required: ["tenant:procedure.rooms:create"],
  },
  {
    pattern: /^\/procedures\/rooms\/[^/]+\/edit(?:\/|$)/,
    required: ["tenant:procedure.rooms:update"],
  },
  {
    pattern: /^\/procedures\/rooms\/schedule(?:\/|$)/,
    required: ["tenant:procedure.rooms:read", "tenant:procedure.rooms:update"],
  },
  {
    pattern: /^\/procedures\/rooms(?:\/|$)/,
    required: ["tenant:nav.procedures.rooms:read"],
  },
  {
    pattern: /^\/procedures\/rooms(?:\/|$)/,
    required: ["tenant:procedure.rooms:read", "tenant:procedure.rooms:update"],
  },
  {
    pattern: /^\/procedures\/equipment(?:\/|$)/,
    required: [
      "tenant:procedure.equipment:read",
      "tenant:procedure.equipment:update",
    ],
  },
  {
    pattern: /^\/procedures\/consumables(?:\/|$)/,
    required: [
      "tenant:procedure.consumables:read",
      "tenant:procedure.consumables:update",
    ],
  },
  {
    pattern: /^\/procedures\/suppliers(?:\/|$)/,
    required: ["tenant:procedure.suppliers:read"],
  },
  {
    pattern: /^\/procedures\/purchase-orders(?:\/|$)/,
    required: ["tenant:procedure.purchase-orders:read"],
  },
  {
    pattern: /^\/dashboard\/overview(?:\/|$)/,
    required: ["tenant:nav.dashboard.overview:read"],
  },
  {
    pattern: /^\/opd\/dashboard(?:\/|$)/,
    required: ["tenant:nav.opd.dashboard:read"],
  },
  {
    pattern: /^\/opd\/appointments(?:\/|$)/,
    required: ["tenant:nav.opd.appointments:read"],
  },
  {
    pattern: /^\/opd\/queue(?:\/|$)/,
    required: ["tenant:nav.opd.queue:read"],
  },
  {
    pattern: /^\/opd\/consultations\/[^/]+\/start(?:\/|$)/,
    required: ["tenant:opd.consultation:emr"],
  },
  {
    pattern: /^\/opd\/consultations\/?$/,
    required: ["tenant:nav.opd.consultations:read"],
  },
  {
    pattern: /^\/opd\/consultations(?:\/|$)/,
    required: ["tenant:opd.consultation:emr", "tenant:opd.consultation:view"],
  },
  {
    pattern: /^\/opd\/follow-ups(?:\/|$)/,
    required: ["tenant:nav.opd.follow-ups:read"],
  },
  {
    pattern: /^\/opd\/referrals(?:\/|$)/,
    required: ["tenant:nav.opd.referrals:read"],
  },
  {
    pattern: /^\/emergency\/dashboard(?:\/|$)/,
    required: ["tenant:nav.emergency.dashboard:read"],
  },
  {
    pattern: /^\/emergency\/triage(?:\/|$)/,
    required: ["tenant:nav.emergency.triage:read"],
  },
  {
    pattern: /^\/emergency\/patients(?:\/|$)/,
    required: ["tenant:nav.emergency.patients:read"],
  },
  {
    pattern: /^\/insurance\/claims(?:\/|$)/,
    required: ["tenant:nav.insurance.claims:read"],
  },
  {
    pattern: /^\/insurance\/pre-auth(?:\/|$)/,
    required: ["tenant:nav.insurance.pre-auth:read"],
  },
  {
    pattern: /^\/insurance\/cashless(?:\/|$)/,
    required: ["tenant:nav.insurance.cashless:read"],
  },
  {
    pattern: /^\/insurance\/tpa(?:\/|$)/,
    required: ["tenant:nav.insurance.tpa:read"],
  },
  {
    pattern: /^\/insurance\/settlements(?:\/|$)/,
    required: ["tenant:nav.insurance.settlements:read"],
  },
  {
    pattern: /^\/messaging\/templates(?:\/|$)/,
    required: [
      "tenant:nav.messaging.templates:read",
      "tenant:communication.templates:read",
    ],
  },
  {
    pattern: /^\/messaging\/message-log(?:\/|$)/,
    required: [
      "tenant:nav.messaging.message-log:read",
      "tenant:communication.logs:read",
    ],
  },
  {
    pattern: /^\/messaging\/notifications(?:\/|$)/,
    required: [
      "tenant:nav.messaging.notifications:read",
      "settings.notifications:read",
    ],
  },
  {
    pattern: /^\/procedures\/schedule(?:\/|$)/,
    required: ["tenant:nav.procedures.schedule:read"],
  },
  {
    pattern: /^\/procedures\/scheduled(?:\/|$)/,
    required: ["tenant:nav.procedures.scheduled:read"],
  },
  {
    pattern: /^\/procedures\/log(?:\/|$)/,
    required: ["tenant:nav.procedures.log:read"],
  },
  {
    pattern: /^\/procedures\/room-schedule(?:\/|$)/,
    required: ["tenant:nav.procedures.room-schedule:read"],
  },
  {
    pattern: /^\/ipd\/dashboard(?:\/|$)/,
    required: ["tenant:nav.ipd.dashboard:read"],
  },
  {
    pattern: /^\/ipd\/admissions(?:\/|$)/,
    required: ["tenant:nav.ipd.admissions:read"],
  },
  {
    pattern: /^\/ipd\/beds(?:\/|$)/,
    required: ["tenant:nav.ipd.beds:read"],
  },
  {
    pattern: /^\/ipd\/nursing-station(?:\/|$)/,
    required: ["tenant:nav.ipd.nursing-station:read"],
  },
  {
    pattern: /^\/ipd\/ot-schedule(?:\/|$)/,
    required: ["tenant:nav.ipd.ot-schedule:read"],
  },
  {
    pattern: /^\/pharmacy\/dashboard(?:\/|$)/,
    required: ["tenant:nav.pharmacy.dashboard:read"],
  },
  {
    pattern: /^\/pharmacy\/sales-dashboard(?:\/|$)/,
    required: ["tenant:nav.pharmacy.sales-dashboard:read"],
  },
  {
    pattern: /^\/pharmacy\/sales-records(?:\/|$)/,
    required: ["tenant:nav.pharmacy.sales-records:read"],
  },
  {
    pattern: /^\/pharmacy\/pos-settings(?:\/|$)/,
    required: ["tenant:nav.pharmacy.pos-settings:read"],
  },
  {
    pattern: /^\/pharmacy\/pos(?:\/|$)/,
    required: ["tenant:nav.pharmacy.pos:read"],
  },
  {
    pattern: /^\/lab\/dashboard(?:\/|$)/,
    required: ["tenant:nav.lab.dashboard:read"],
  },
  {
    pattern: /^\/lab\/tests(?:\/|$)/,
    required: ["tenant:nav.lab.tests:read"],
  },
  {
    pattern: /^\/lab\/orders(?:\/|$)/,
    required: ["tenant:nav.lab.orders:read"],
  },
  {
    pattern: /^\/lab\/sample-tracking(?:\/|$)/,
    required: ["tenant:nav.lab.sample-tracking:read"],
  },
  {
    pattern: /^\/billing\/dashboard(?:\/|$)/,
    required: ["tenant:nav.billing.dashboard:read"],
  },
  {
    pattern: /^\/billing\/invoices(?:\/|$)/,
    required: ["tenant:nav.billing.invoices:read"],
  },
  {
    pattern: /^\/communications\/call-dashboard(?:\/|$)/,
    required: ["tenant:nav.communications.call-dashboard:read"],
  },
  {
    pattern: /^\/communications\/call-logs(?:\/|$)/,
    required: ["tenant:nav.communications.call-logs:read"],
  },
  {
    pattern: /^\/reports\/overview(?:\/|$)/,
    required: ["tenant:nav.reports.overview:read"],
  },
  {
    pattern: /^\/reports\/appointments(?:\/|$)/,
    required: ["tenant:nav.reports.appointments:read"],
  },
  {
    pattern: /^\/reports\/lab(?:\/|$)/,
    required: ["tenant:nav.reports.lab:read"],
  },
  {
    pattern: /^\/reports\/ai(?:\/|$)/,
    required: ["tenant:nav.reports.ai:read"],
  },
  {
    pattern: /^\/reports\/activity(?:\/|$)/,
    required: ["tenant:nav.reports.activity:read"],
  },
  {
    pattern: /^\/reports\/login-history(?:\/|$)/,
    required: ["tenant:nav.reports.login-history:read"],
  },
  {
    pattern: /^\/reports\/data-changes(?:\/|$)/,
    required: ["tenant:nav.reports.data-changes:read"],
  },
  {
    pattern: /^\/administration\/ai-reporting(?:\/|$)/,
    required: ["tenant:nav.administration.ai-reporting:read"],
  },
];

const PROTECTED_PREFIXES = [
  "/dashboard",
  "/tenants",
  "/users",
  "/plans",
  "/subscriptions",
  "/support",
  "/cms",
  "/media",
  "/communications",
  "/settings",
  "/administration",
  "/team",
  "/pharmacy",
  "/opd",
  "/clinical",
  "/medical-masters",
  "/procedures",
  "/billing",
  "/lab",
  "/reports",
];

export function normalizeAppPath(pathname: string): string {
  const [pathOnly] = pathname.split(/[?#]/, 1);
  if (!pathOnly) return "/";
  const stripped = pathOnly.startsWith("/admin/")
    ? pathOnly.slice("/admin".length)
    : pathOnly === "/admin"
      ? "/"
      : pathOnly;
  return stripped || "/";
}

function hasFeaturePermission(
  grantedPermissionSlugs: Set<string>,
  featurePermission: string,
): boolean {
  if (grantedPermissionSlugs.has(featurePermission)) {
    return true;
  }

  for (const slug of grantedPermissionSlugs) {
    if (slug.endsWith(`:${featurePermission}`)) {
      return true;
    }
  }

  return false;
}

export function canAccessPath(
  pathname: string,
  grantedPermissionSlugs: Set<string>,
): boolean {
  const normalizedPath = normalizeAppPath(pathname);

  if (
    normalizedPath.startsWith("/account/") ||
    normalizedPath === "/dashboard" ||
    normalizedPath.startsWith("/dashboard/") ||
    normalizedPath.startsWith("/authenticator-setup")
  ) {
    return true;
  }

  const matchedRule = ROUTE_PERMISSION_RULES.find((rule) =>
    rule.pattern.test(normalizedPath),
  );

  if (!matchedRule) {
    if (
      PROTECTED_PREFIXES.some((prefix) => normalizedPath.startsWith(prefix))
    ) {
      return false;
    }
    return true;
  }

  return matchedRule.required.some((featurePermission) =>
    hasFeaturePermission(grantedPermissionSlugs, featurePermission),
  );
}
