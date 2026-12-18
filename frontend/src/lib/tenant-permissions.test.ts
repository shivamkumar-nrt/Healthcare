import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  canAccessTenantPath,
  canShowTenantAction,
  filterTenantNavigationModules,
  getFirstPermittedExternalApp,
  getFirstPermittedTenantPath,
  getTenantExternalWorkplaceApp,
  hasPermissionSlug,
  hasTenantPermissionAndFeature,
  isTenantDoctorUser,
} from "./tenant-permissions.ts";
import {
  TEST_ACCESS,
  TEST_ACCESS_SOURCE,
  withNavigationPermissions,
} from "./__fixtures__/test-manifest.ts";

/**
 * Grants a permission set the way the server does.
 *
 * Tabs that used to share a permission now each carry one of their own, and the
 * backfill migration and role seeder both hand it to any role holding the
 * permission it superseded. These tests are about plan-feature gating, so they
 * expand the same way rather than restating 55 slugs — the per-tab rule itself
 * is asserted directly in "ungated modules keep the tab-permission rule".
 */
const granting = (...slugs: string[]) => withNavigationPermissions(slugs);

const modules = [
  {
    id: "dashboard",
    tabs: [{ id: "overview" }],
  },
  {
    id: "administration",
    tabs: [
      { id: "staff" },
      { id: "cms" },
      { id: "media" },
      { id: "general" },
      { id: "branches" },
      { id: "departments" },
    ],
  },
  {
    id: "pharmacy",
    tabs: [
      { id: "pharmacies" },
      { id: "warehouses" },
      { id: "medicines" },
      { id: "pos" },
    ],
  },
];

describe("tenant permission helpers", () => {
  test("hasPermissionSlug supports exact and suffix matching", () => {
    const granted = granting("tenant:staff:read");

    assert.equal(hasPermissionSlug(granted, "tenant:staff:read"), true);
    assert.equal(hasPermissionSlug(granted, "staff:read"), true);
    assert.equal(hasPermissionSlug(granted, "tenant:staff:update"), false);
  });

  test("allows tenant route when a required slug exists", () => {
    const granted = granting("tenant:staff:read");

    assert.equal(canAccessTenantPath(TEST_ACCESS, "/administration/staff", granted), true);
  });

  test("gates the holidays route on its permission and plan feature", () => {
    const granted = granting("tenant:holidays:read");

    // canAccessTenantPath fails closed when no route rule matches, so without the
    // rule the Holidays tab would be invisible even to Owner Super Admin.
    assert.equal(
      canAccessTenantPath(
        TEST_ACCESS,
        "/administration/holidays",
        granted,
        new Set(["administration.settings"]),
      ),
      true,
    );
    assert.equal(
      canAccessTenantPath(TEST_ACCESS, "/administration/holidays", granted, new Set()),
      false,
    );
    assert.equal(
      canAccessTenantPath(
        TEST_ACCESS,
        "/administration/holidays",
        granting("tenant:staff:read"),
        new Set(["administration.settings"]),
      ),
      false,
    );
  });

  test("requires plan feature when feature slugs are supplied", () => {
    const granted = granting("tenant:opd.appointment:booking");

    assert.equal(
      canAccessTenantPath(
        TEST_ACCESS,
        "/opd/appointments",
        granted,
        new Set(["opd.appointment.booking"]),
      ),
      true,
    );
    assert.equal(
      canAccessTenantPath(TEST_ACCESS, "/opd/appointments", granted, new Set()),
      false,
    );
  });

  test("gates emergency routes through the emergency plan feature", () => {
    const emergencyPermission = granting("tenant:emergency:access");
    const legacyClinicalPermissions = granting("tenant:opd.appointment:booking", "tenant:patient.registration:create", "tenant:patient.registration:search");

    assert.equal(
      canAccessTenantPath(
        TEST_ACCESS,
        "/emergency/dashboard",
        emergencyPermission,
        new Set(["emergency.access"]),
      ),
      true,
    );
    assert.equal(
      canAccessTenantPath(
        TEST_ACCESS,
        "/emergency/dashboard",
        emergencyPermission,
        new Set(),
      ),
      false,
    );
    assert.equal(
      canAccessTenantPath(
        TEST_ACCESS,
        "/emergency/dashboard",
        legacyClinicalPermissions,
        new Set([
          "opd.appointment.booking",
          "patient.registration.create",
          "patient.registration.search",
        ]),
      ),
      false,
    );
  });

  test("keeps insurance routes gated by the insurance plan feature", () => {
    assert.equal(
      canAccessTenantPath(
        TEST_ACCESS,
        "/insurance/cashless-claims",
        granting("tenant:nav.insurance.cashless-claims:read"),
        new Set(["finance.insurance.claims"]),
      ),
      true,
    );
    assert.equal(
      canAccessTenantPath(
        TEST_ACCESS,
        "/insurance/cashless-claims",
        granting("tenant:nav.insurance.cashless-claims:read"),
        new Set(),
      ),
      false,
    );
  });

  test("keeps account and subscription routes accessible without plan features", () => {
    assert.equal(
      canAccessTenantPath(TEST_ACCESS, "/account/profile", new Set(), new Set()),
      true,
    );
    assert.equal(
      canAccessTenantPath(
        TEST_ACCESS,
        "/billing/subscription",
        granting("tenant:subscription:access"),
        new Set(),
      ),
      true,
    );
    assert.equal(
      canAccessTenantPath(
        TEST_ACCESS,
        "/billing/ai-usage",
        granting("tenant:ai_usage:read"),
        new Set(),
      ),
      true,
    );
  });

  test("gates core tenant workspace routes through their plan features", () => {
    assert.equal(
      canAccessTenantPath(
        TEST_ACCESS,
        "/dashboard/overview",
        granting("tenant:dashboard:read"),
        new Set(["dashboard.access"]),
      ),
      true,
    );
    assert.equal(
      canAccessTenantPath(
        TEST_ACCESS,
        "/dashboard/overview",
        granting("tenant:dashboard:read"),
        new Set(),
      ),
      false,
    );
    assert.equal(
      canAccessTenantPath(
        TEST_ACCESS,
        "/administration/general",
        granting("tenant:settings.general:read"),
        new Set(["administration.settings"]),
      ),
      true,
    );
    assert.equal(
      canAccessTenantPath(
        TEST_ACCESS,
        "/administration/general",
        granting("tenant:settings.general:read"),
        new Set(),
      ),
      false,
    );
    assert.equal(
      canAccessTenantPath(
        TEST_ACCESS,
        "/administration/cms",
        granting("tenant:cms_page:read"),
        new Set(["administration.cms"]),
      ),
      true,
    );
    assert.equal(
      canAccessTenantPath(
        TEST_ACCESS,
        "/administration/cms",
        granting("tenant:cms_page:read"),
        new Set(),
      ),
      false,
    );
    assert.equal(
      canAccessTenantPath(
        TEST_ACCESS,
        "/administration/media",
        granting("tenant:asset:read"),
        new Set(["administration.media"]),
      ),
      true,
    );
    assert.equal(
      canAccessTenantPath(
        TEST_ACCESS,
        "/administration/media",
        granting("tenant:asset:read"),
        new Set(),
      ),
      false,
    );
    assert.equal(
      canAccessTenantPath(
        TEST_ACCESS,
        "/communications/tickets",
        granting("tenant:support_ticket:read"),
        new Set(["support_ticket"]),
      ),
      true,
    );
    assert.equal(
      canAccessTenantPath(
        TEST_ACCESS,
        "/communications/tickets",
        granting("tenant:support_ticket:read"),
        new Set(),
      ),
      false,
    );
    assert.equal(
      canAccessTenantPath(
        TEST_ACCESS,
        "/communications/knowledge-base",
        granting("tenant:knowledge_base:read"),
        new Set(["support_ticket"]),
      ),
      true,
    );
  });

  test("requires write permissions for tenant role create and edit routes", () => {
    const readGranted = granting("tenant:role:read");
    const createGranted = granting("tenant:role:create");
    const updateGranted = granting("tenant:role:update");

    assert.equal(canAccessTenantPath(TEST_ACCESS, "/team/roles", readGranted), true);
    assert.equal(
      canAccessTenantPath(TEST_ACCESS, "/team/roles/role-1/edit", readGranted),
      false,
    );
    assert.equal(canAccessTenantPath(TEST_ACCESS, "/team/roles/create", readGranted), false);
    assert.equal(
      canAccessTenantPath(TEST_ACCESS, "/team/roles/create", createGranted),
      true,
    );
    assert.equal(
      canAccessTenantPath(TEST_ACCESS, "/team/roles/role-1/edit", updateGranted),
      true,
    );
  });

  test("keeps tenant branch create route inaccessible without branch create permission", () => {
    const readGranted = granting("tenant:branches:read");
    const createGranted = granting("tenant:branches:create");

    assert.equal(
      canAccessTenantPath(TEST_ACCESS, "/administration/branches", createGranted),
      true,
    );
    assert.equal(
      canAccessTenantPath(TEST_ACCESS, "/administration/branches/new", readGranted),
      false,
    );
    assert.equal(
      canAccessTenantPath(TEST_ACCESS, "/administration/branches/new", createGranted),
      true,
    );
  });

  test("denies unknown operational permission when feature gating is active", () => {
    assert.equal(
      hasTenantPermissionAndFeature(
        TEST_ACCESS,
        granting("tenant:unknown.workflow:run"),
        "tenant:unknown.workflow:run",
        new Set(["unknown.workflow.run"]),
      ),
      false,
    );
  });

  test("allows protected non-sidebar tenant routes with their backend slugs", () => {
    assert.equal(
      canAccessTenantPath(
        TEST_ACCESS,
        "/doctor/dashboard",
        granting("tenant:opd.appointment:booking"),
      ),
      true,
    );
    assert.equal(
      canAccessTenantPath(
        TEST_ACCESS,
        "/opd/live-feed",
        granting("tenant:opd.appointment:booking"),
      ),
      true,
    );
    assert.equal(
      canAccessTenantPath(
        TEST_ACCESS,
        "/quick-prescribe/pad",
        granting("tenant:opd.consultation:emr"),
      ),
      true,
    );
    assert.equal(
      canAccessTenantPath(
        TEST_ACCESS,
        "/my-schedule/weekly",
        granting("tenant:opd.consultation:emr"),
      ),
      true,
    );
    assert.equal(
      canAccessTenantPath(
        TEST_ACCESS,
        "/my-schedule/leaves",
        granting("tenant:opd.appointment:booking"),
      ),
      true,
    );
  });

  test("blocks tenant route when required slugs are missing", () => {
    const granted = granting("tenant:staff:read");

    assert.equal(
      canAccessTenantPath(TEST_ACCESS, "/administration/general", granted),
      false,
    );
  });

  test("does not let one administration setting permission unlock another tab", () => {
    const departmentGranted = granting("tenant:departments:read");

    assert.equal(
      canAccessTenantPath(TEST_ACCESS, "/administration/departments", departmentGranted),
      true,
    );
    assert.equal(
      canAccessTenantPath(TEST_ACCESS, "/administration/branches", departmentGranted),
      false,
    );
    assert.equal(
      canAccessTenantPath(TEST_ACCESS, "/administration/payment-gateway", departmentGranted),
      false,
    );
  });

  test("does not let one medical master permission unlock another master", () => {
    const symptomsGranted = granting("tenant:medical-masters.symptoms:read");

    assert.equal(
      canAccessTenantPath(TEST_ACCESS, "/medical-masters/symptoms", symptomsGranted),
      true,
    );
    assert.equal(
      canAccessTenantPath(TEST_ACCESS, "/medical-masters/diagnosis", symptomsGranted),
      false,
    );
  });

  test("does not let one procedure inventory permission unlock another inventory tab", () => {
    const equipmentGranted = granting("tenant:procedure.equipment:read");

    assert.equal(
      canAccessTenantPath(TEST_ACCESS, "/procedures/equipment", equipmentGranted),
      true,
    );
    assert.equal(
      canAccessTenantPath(TEST_ACCESS, "/procedures/consumables", equipmentGranted),
      false,
    );
    assert.equal(
      canAccessTenantPath(TEST_ACCESS, "/procedures/purchase-orders", equipmentGranted),
      false,
    );
  });

  // Against the tree as written. This asks what the rule means - which
  // permission and which feature open that screen - and that is a property of
  // the rule, not of whether the module is awake today. What a role can reach
  // while pharmacy is dormant is asserted in the parity suite instead.
  test("gates pharmacy locations by multi-location permission and feature", () => {
    assert.equal(
      canAccessTenantPath(
        TEST_ACCESS_SOURCE,
        "/pharmacy/pharmacies",
        granting("tenant:pharmacy:multi-location"),
        new Set(["pharmacy.multi-location"]),
      ),
      true,
    );
    assert.equal(
      canAccessTenantPath(
        TEST_ACCESS_SOURCE,
        "/pharmacy/pharmacies",
        granting("tenant:pharmacy.inventory:stock"),
        new Set(["pharmacy.inventory.stock"]),
      ),
      false,
    );
    assert.equal(
      canAccessTenantPath(
        TEST_ACCESS_SOURCE,
        "/pharmacy/pharmacies",
        granting("tenant:pharmacy:multi-location"),
        new Set(),
      ),
      false,
    );
    assert.equal(
      canAccessTenantPath(
        TEST_ACCESS_SOURCE,
        "/pharmacy/warehouses",
        granting("tenant:pharmacy:multi-location"),
        new Set(["pharmacy.multi-location"]),
      ),
      true,
    );
  });

  // And what actually ships: the module is asleep, so the permission and the
  // feature no longer matter - nobody opens these at all.
  test("refuses those same screens while the module is dormant", () => {
    for (const path of ["/pharmacy/pharmacies", "/pharmacy/warehouses"]) {
      assert.equal(
        canAccessTenantPath(
          TEST_ACCESS,
          path,
          granting("tenant:pharmacy:multi-location"),
          new Set(["pharmacy.multi-location"]),
        ),
        false,
        `${path} is still reachable`,
      );
    }
  });

  test("unknown protected tenant route denies by default", () => {
    assert.equal(
      canAccessTenantPath(
        TEST_ACCESS,
        "/unknown/module",
        granting("tenant:dashboard:read"),
      ),
      false,
    );
  });

  test("uses specific report permissions before generic report access", () => {
    assert.equal(
      canAccessTenantPath(
        TEST_ACCESS,
        "/reports/revenue",
        granting("tenant:analytics.reports:operations"),
      ),
      false,
    );
    assert.equal(
      canAccessTenantPath(
        TEST_ACCESS,
        "/reports/revenue",
        granting("tenant:analytics.reports:revenue"),
      ),
      true,
    );
    assert.equal(
      canAccessTenantPath(
        TEST_ACCESS,
        "/reports/patients",
        granting("tenant:analytics.reports:patients"),
      ),
      true,
    );
  });

  test("account routes remain accessible without permissions", () => {
    assert.equal(canAccessTenantPath(TEST_ACCESS, "/account/profile", new Set()), true);
  });

  // Against the tree as written, so the assertion stays about the filter
  // rather than about which modules happen to be awake. Pharmacy is dormant,
  // and a filter test whose expected output is "administration only" would
  // stop exercising the tab-level filtering it exists for.
  test("filters tenant modules and tabs by backend permission slugs", () => {
    const granted = granting("tenant:staff:read", "tenant:pharmacy.dispensing:issue");

    assert.deepEqual(filterTenantNavigationModules(TEST_ACCESS_SOURCE, modules, granted), [
      {
        id: "administration",
        tabs: [{ id: "staff" }],
      },
      {
        id: "pharmacy",
        tabs: [{ id: "pos" }],
      },
    ]);

    assert.deepEqual(
      filterTenantNavigationModules(
        TEST_ACCESS_SOURCE,
        modules,
        granted,
        new Set(["administration.staff.profile", "pharmacy.dispensing.issue"]),
      ),
      [
        {
          id: "administration",
          tabs: [{ id: "staff" }],
        },
        {
          id: "pharmacy",
          tabs: [{ id: "pos" }],
        },
      ],
    );

    assert.deepEqual(
      filterTenantNavigationModules(
        TEST_ACCESS_SOURCE,
        modules,
        granting("tenant:pharmacy:multi-location", "tenant:pharmacy.dispensing:issue"),
        new Set(["pharmacy.multi-location", "pharmacy.dispensing.issue"]),
      ),
      [
        {
          id: "pharmacy",
          tabs: [{ id: "pharmacies" }, { id: "warehouses" }, { id: "pos" }],
        },
      ],
    );

    assert.deepEqual(
      filterTenantNavigationModules(TEST_ACCESS_SOURCE, modules, granted, new Set()),
      [],
    );
  });

  // What ships, with pharmacy asleep: the same permissions, and the module
  // contributes nothing at all.
  test("drops a dormant module from the filtered navigation", () => {
    const granted = granting(
      "tenant:staff:read",
      "tenant:pharmacy.dispensing:issue",
    );

    assert.deepEqual(
      filterTenantNavigationModules(TEST_ACCESS, modules, granted),
      [
        {
          id: "administration",
          tabs: [{ id: "staff" }],
        },
      ],
    );
  });

  test("returns first permitted route and falls back to account profile", () => {
    assert.equal(
      getFirstPermittedTenantPath(
        TEST_ACCESS,
        modules,
        // Reading general settings alone no longer counts as administration
        // access (every role holds it), so managing them is what opens the
        // module — and its tabs still need their own read permission.
        granting("tenant:settings.general:read", "tenant:settings.general:update"),
      ),
      "/administration/general",
    );
    assert.equal(
      getFirstPermittedTenantPath(
        TEST_ACCESS,
        modules,
        granting("tenant:settings.general:read"),
      ),
      "/account/profile",
    );
    assert.equal(
      getFirstPermittedTenantPath(TEST_ACCESS, modules, new Set()),
      "/account/profile",
    );
  });

  test("gates tenant header actions", () => {
    assert.equal(
      canShowTenantAction(
        TEST_ACCESS,
        "tenant.header.pharmacy-pos",
        granting("tenant:pharmacy.dispensing:issue"),
      ),
      true,
    );
    assert.equal(
      canShowTenantAction(
        TEST_ACCESS,
        "tenant.header.pharmacy-pos",
        granting("tenant:staff:read"),
      ),
      false,
    );
    assert.equal(
      canShowTenantAction(
        TEST_ACCESS,
        "tenant.header.notifications",
        granting("tenant:notification:read"),
      ),
      true,
    );
    assert.equal(
      canShowTenantAction(
        TEST_ACCESS,
        "tenant.header.notifications",
        granting("tenant:dashboard:read"),
      ),
      false,
    );
  });

  test("identifies a prescribing doctor who does not administer the tenant", () => {
    const doctor = granting("tenant:dashboard:read", "tenant:opd.appointment:booking", "tenant:opd.consultation:emr", "tenant:opd.consultation:view", "tenant:clinical.emr:notes", "tenant:analytics.reports:patients");

    assert.equal(isTenantDoctorUser(TEST_ACCESS, doctor), true);

    const clinicianWithoutSharedMinimum = granting("tenant:opd.consultation:emr");
    assert.equal(isTenantDoctorUser(TEST_ACCESS, clinicianWithoutSharedMinimum), true);
  });

  test("excludes administrators who also hold consultation permissions", () => {
    const tenantAdmin = granting("tenant:dashboard:read", "tenant:staff:read", "tenant:role:read", "tenant:branches:read", "tenant:opd.consultation:emr");
    assert.equal(isTenantDoctorUser(TEST_ACCESS, tenantAdmin), false);

    // A single admin signal (e.g. Branch Admin without branch management)
    // is enough to keep the clinic Overview.
    const branchAdmin = granting("tenant:dashboard:read", "tenant:staff:read", "tenant:role:read", "tenant:opd.consultation:emr");
    assert.equal(isTenantDoctorUser(TEST_ACCESS, branchAdmin), false);
  });

  test("excludes non-prescribing staff and empty permission sets", () => {
    const nurse = granting("tenant:dashboard:read", "tenant:opd.consultation:view", "tenant:clinical.emr:notes");
    assert.equal(isTenantDoctorUser(TEST_ACCESS, nurse), false);

    const receptionist = granting("tenant:dashboard:read", "tenant:patient.registration:create", "tenant:opd.appointment:booking", "tenant:finance.billing:invoice");
    assert.equal(isTenantDoctorUser(TEST_ACCESS, receptionist), false);

    assert.equal(isTenantDoctorUser(TEST_ACCESS, new Set()), false);
  });
});

// Permissions every predefined tenant role receives (backend
// SHARED_MINIMUM_TENANT_PERMISSION_SLUGS). These must never, on their own,
// surface a module in navigation.
const SHARED_MINIMUM = [
  "tenant:dashboard:read",
  "tenant:notification:read",
  "tenant:support_ticket:read",
  "tenant:knowledge_base:read",
  "tenant:call_center:read",
  "tenant:live_chat:read",
  "tenant:live_chat:update",
  "tenant:settings.general:read",
  "tenant:subscription:access",
];

const navModules = [
  { id: "billing", tabs: [{ id: "dashboard" }, { id: "invoices" }, { id: "subscription" }, { id: "ai-usage" }] },
  {
    id: "administration",
    tabs: [
      { id: "staff" },
      { id: "schedules" },
      { id: "general" },
      { id: "notifications" },
      { id: "consultation-layout" },
    ],
  },
];

function visibleModuleIds(permissions: string[]): string[] {
  return filterTenantNavigationModules(TEST_ACCESS, navModules, new Set(permissions)).map(
    (module) => module.id,
  );
}

describe("module visibility is strictly permission based", () => {
  test("a clinician with no finance rights never sees Billing & Finance", () => {
    // The dermatologist role holds no `finance.billing:*` permission; before
    // the module gate, `subscription:access` from the shared minimum was
    // enough to surface the whole module.
    const dermatologist = [
      ...SHARED_MINIMUM,
      "tenant:opd.consultation:emr",
      "tenant:schedule:read",
      "tenant:analytics.reports:patients",
    ];

    assert.equal(visibleModuleIds(dermatologist).includes("billing"), false);
  });

  test("the shared minimum alone surfaces no gated module", () => {
    assert.deepEqual(visibleModuleIds(SHARED_MINIMUM), []);
  });

  test("staff with real billing rights still see the module and its plan tab", () => {
    // Billing's Dashboard and Invoices tabs now carry their own navigation
    // permissions, which is what makes them individually withholdable; the
    // module gate below still keys off the billing rights themselves.
    const frontDesk = [
      ...SHARED_MINIMUM,
      "tenant:finance.billing:invoice",
      "tenant:nav.billing.dashboard:read",
      "tenant:nav.billing.invoices:read",
    ];
    const billing = filterTenantNavigationModules(
      TEST_ACCESS,
      navModules,
      new Set(frontDesk),
    ).find((module) => module.id === "billing");

    assert.ok(billing, "billing module should be visible");
    assert.deepEqual(
      billing.tabs.map((tab) => tab.id),
      ["dashboard", "invoices", "subscription"],
    );
  });

  test("reading general settings does not grant the Administration module", () => {
    assert.equal(
      visibleModuleIds([...SHARED_MINIMUM]).includes("administration"),
      false,
    );

    const admin = [
      ...SHARED_MINIMUM,
      "tenant:staff:read",
      "tenant:settings.notifications:read",
    ];
    const administration = filterTenantNavigationModules(
      TEST_ACCESS,
      navModules,
      new Set(admin),
    ).find((module) => module.id === "administration");

    assert.ok(administration, "administration module should be visible");
    assert.deepEqual(
      administration.tabs.map((tab) => tab.id),
      ["staff", "general", "notifications", "consultation-layout"],
    );
  });

  test("own-notification access does not unlock tenant notification settings", () => {
    assert.equal(
      canAccessTenantPath(
        TEST_ACCESS,
        "/administration/notifications",
        granting("tenant:notification:read"),
      ),
      false,
    );
    assert.equal(
      canAccessTenantPath(
        TEST_ACCESS,
        "/administration/notifications",
        granting("tenant:settings.notifications:read"),
      ),
      true,
    );
  });

  test("ungated modules keep the tab-permission rule", () => {
    const opdModules = [{ id: "opd", tabs: [{ id: "appointments" }] }];
    assert.deepEqual(
      filterTenantNavigationModules(
        TEST_ACCESS,
        opdModules,
        granting("tenant:nav.opd.appointments:read"),
      ).map((module) => module.id),
      ["opd"],
    );
    // Deliberately NOT expanded via granting(): holding the booking right on its
    // own no longer surfaces the tab, because visibility is a permission in its
    // own right. That is what lets one OPD tab be hidden while its siblings
    // stay. Existing roles were handed these by the backfill migration, so
    // nobody lost a tab they already had.
    assert.deepEqual(
      filterTenantNavigationModules(
        TEST_ACCESS,
        opdModules,
        new Set(["tenant:opd.appointment:booking"]),
      ),
      [],
    );
    assert.deepEqual(
      filterTenantNavigationModules(TEST_ACCESS, opdModules, new Set(SHARED_MINIMUM)),
      [],
    );
  });
});

/**
 * The counter terminal is its own app, reached from a tab in this one.
 *
 * Two things can go wrong with a tab that has no page behind it, and both are
 * silent. The route rules fail closed, so without a check of its own the tab is
 * refused to everybody and simply never appears. And the landing-path helper
 * returns whatever tab comes first, so a role whose first pharmacy tab is this
 * one would be dropped on a route this build does not contain.
 */
describe("a navigation tab that opens another app", () => {
  const pharmacyOnly = [
    {
      id: "pharmacy",
      tabs: [
        { id: "pos", permission: "tenant:nav.pharmacy.pos:read" },
        {
          id: "counter-terminal",
          externalApp: "pharmacy-terminal",
          permission: "tenant:pharmacy.dispensing:issue",
        },
      ],
    },
  ];

  const tabIdsFor = (granted: Set<string>) =>
    filterTenantNavigationModules(TEST_ACCESS, pharmacyOnly, granted)
      .flatMap((module) => module.tabs)
      .map((tab) => tab.id);

  test("is shown to a role holding the permission on it", () => {
    assert.ok(
      tabIdsFor(granting("tenant:pharmacy.dispensing:issue")).includes(
        "counter-terminal",
      ),
    );
  });

  test("is withheld from a role without that permission", () => {
    assert.deepEqual(
      tabIdsFor(granting("tenant:nav.pharmacy.medicines:read")).filter(
        (id) => id === "counter-terminal",
      ),
      [],
    );
  });

  // The whole point of the exemption: it must not become a landing route.
  test("is never chosen as the path to land on", () => {
    const granted = granting("tenant:pharmacy.dispensing:issue");
    const landing = getFirstPermittedTenantPath(
      TEST_ACCESS,
      pharmacyOnly,
      granted,
    );

    assert.notEqual(landing, "/pharmacy/counter-terminal");
  });

  // And where it is the only thing a role may reach, the answer is the account
  // page - not a route that would 404.
  test("falls back to the account page when it is the only tab left", () => {
    const externalOnly = [
      {
        id: "pharmacy",
        tabs: [
          {
            id: "counter-terminal",
            externalApp: "pharmacy-terminal",
            permission: "tenant:pharmacy.dispensing:issue",
          },
        ],
      },
    ];

    assert.equal(
      getFirstPermittedTenantPath(
        TEST_ACCESS,
        externalOnly,
        granting("tenant:pharmacy.dispensing:issue"),
      ),
      "/account/profile",
    );
  });

  // A tab naming an app but no permission is a mistake, and it fails closed.
  test("is withheld when it names no permission at all", () => {
    const unguarded = [
      {
        id: "pharmacy",
        tabs: [{ id: "counter-terminal", externalApp: "pharmacy-terminal" }],
      },
    ];

    assert.deepEqual(
      filterTenantNavigationModules(
        TEST_ACCESS,
        unguarded,
        granting("tenant:pharmacy.dispensing:issue"),
      ),
      [],
    );
  });
});

/**
 * Where somebody lands when this app has nothing for them.
 *
 * A pharmacist's only module is Pharmacy, and Pharmacy is dormant here, so the
 * landing-path helper finds no page they may open and answers with the account
 * screen. That is a dead end reached by a sign-in meant to put them at the
 * counter. The rule below is deliberately derived from permissions rather than
 * from a role name, so it cannot drift as roles are edited.
 */
describe("a user whose only module is another app", () => {
  const pharmacyOnly = [
    {
      id: "pharmacy",
      tabs: [
        { id: "pos", permission: "tenant:nav.pharmacy.pos:read" },
        {
          id: "counter-terminal",
          externalApp: "pharmacy-terminal",
          permission: "tenant:pharmacy.dispensing:issue",
        },
      ],
    },
  ];

  const withAdministration = [
    ...pharmacyOnly,
    { id: "administration", tabs: [{ id: "staff" }] },
  ];

  test("is sent to that app", () => {
    assert.equal(
      getFirstPermittedExternalApp(
        TEST_ACCESS,
        pharmacyOnly,
        granting("tenant:pharmacy.dispensing:issue"),
      ),
      "pharmacy-terminal",
    );
  });

  // The rule that keeps an administrator here: holding a dispensing permission
  // must not sweep somebody out of the EMR they actually work in.
  test("somebody with a page of their own stays put", () => {
    assert.equal(
      getFirstPermittedExternalApp(
        TEST_ACCESS,
        withAdministration,
        granting("tenant:staff:read", "tenant:pharmacy.dispensing:issue"),
      ),
      null,
    );
  });

  test("somebody who can reach nothing at all is not sent anywhere", () => {
    assert.equal(
      getFirstPermittedExternalApp(TEST_ACCESS, pharmacyOnly, new Set()),
      null,
    );
  });

  // Without the permission on the tab there is no app to be sent to, even
  // though the module still declares one.
  test("the tab's own permission still gates it", () => {
    assert.equal(
      getFirstPermittedExternalApp(
        TEST_ACCESS,
        pharmacyOnly,
        granting("tenant:nav.pharmacy.medicines:read"),
      ),
      null,
    );
  });

  // And the reason this helper exists at all: the path answer is a dead end.
  test("the path helper alone would have left them on the account screen", () => {
    assert.equal(
      getFirstPermittedTenantPath(
        TEST_ACCESS,
        pharmacyOnly,
        granting("tenant:pharmacy.dispensing:issue"),
      ),
      "/account/profile",
    );
  });
});

/**
 * Whose workplace is another app.
 *
 * The first cut of this asked "can they reach nothing here?" and a pharmacist
 * answered no — the role can search patients — so they signed in and landed on
 * the patient list. The permission sets below are the real ones, read off this
 * tenant's Pharmacist and Admin roles, because the whole rule turns on a
 * difference between them that is easy to get backwards.
 */
describe("the app a user actually works in", () => {
  // Real Pharmacist role: dispenses, can search patients, holds no admin reads.
  const pharmacist = granting(
    "tenant:pharmacy.dispensing:issue",
    "tenant:pharmacy.inventory:stock",
    "tenant:patient.registration:search",
    "tenant:patient.advised-plan:read",
    "tenant:clinical.document-repository:read",
  );

  // Real Admin role: can dispense too, because an owner can do everything.
  const owner = granting(
    "tenant:pharmacy.dispensing:issue",
    "tenant:staff:read",
    "tenant:role:read",
    "tenant:branches:read",
  );

  test("a pharmacist works at the counter", () => {
    assert.equal(
      getTenantExternalWorkplaceApp(TEST_ACCESS, pharmacist),
      "pharmacy-terminal",
    );
  });

  // The half that stops the fix becoming a worse bug than the one it fixed.
  test("an owner who can dispense is not sent to the till", () => {
    assert.equal(getTenantExternalWorkplaceApp(TEST_ACCESS, owner), null);
  });

  test("holding one administrator read is enough to stay here", () => {
    for (const signal of [
      "tenant:staff:read",
      "tenant:role:read",
      "tenant:branches:read",
    ]) {
      assert.equal(
        getTenantExternalWorkplaceApp(
          TEST_ACCESS,
          granting("tenant:pharmacy.dispensing:issue", signal),
        ),
        null,
        `${signal} should keep them in the EMR`,
      );
    }
  });

  test("somebody who cannot dispense is not sent anywhere", () => {
    assert.equal(
      getTenantExternalWorkplaceApp(
        TEST_ACCESS,
        granting("tenant:patient.registration:search"),
      ),
      null,
    );
  });

  // The rule this one had to be added alongside: reaching patients meant the
  // pharmacist was no longer "somebody with nothing here", and the old rule
  // went quiet. Both are asserted so the pair cannot silently collapse.
  test("the nothing-here rule alone would have left them on the patient list", () => {
    const modules = [
      { id: "patients", tabs: [{ id: "all-patients" }] },
      {
        id: "pharmacy",
        tabs: [
          {
            id: "counter-terminal",
            externalApp: "pharmacy-terminal",
            permission: "tenant:pharmacy.dispensing:issue",
          },
        ],
      },
    ];

    assert.equal(
      getFirstPermittedExternalApp(TEST_ACCESS, modules, pharmacist),
      null,
    );
  });
});
