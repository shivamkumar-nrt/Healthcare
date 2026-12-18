import assert from "node:assert/strict";
import { describe, test } from "node:test";
import sidebarData from "../data/sidebar.json" with { type: "json" };
import { canAccessPath, normalizeAppPath } from "./route-permissions.ts";

describe("route permission path normalization", () => {
  test("strips /admin prefix", () => {
    assert.equal(
      normalizeAppPath("/admin/settings/branding"),
      "/settings/branding",
    );
  });

  test("keeps regular paths untouched", () => {
    assert.equal(normalizeAppPath("/users"), "/users");
  });
});

describe("route permission access checks", () => {
  const adminOwnerPermissions = new Set([
    "admin:user:read",
    "admin:user:create",
    "admin:user:edit",
    "admin:user:delete",
    "admin:role:read",
    "admin:role:create",
    "admin:role:edit",
    "admin:role:delete",
    "admin:tenant:read",
    "admin:tenant:create",
    "admin:tenant:update",
    "admin:tenant:delete",
    "admin:plan:read",
    "admin:plan:create",
    "admin:plan:update",
    "admin:plan:delete",
    "admin:add_on:read",
    "admin:add_on:create",
    "admin:add_on:update",
    "admin:add_on:delete",
    "admin:ai_usage:read",
    "admin:ai_usage:update",
    "admin:feature:read",
    "admin:feature:update",
    "admin:setting:read",
    "admin:setting:update",
    "admin:asset:read",
    "admin:asset:create",
    "admin:asset:update",
    "admin:asset:edit",
    "admin:asset:delete",
    "admin:email_template:read",
    "admin:email_template:create",
    "admin:email_template:update",
    "admin:email_template:delete",
    "admin:announcement:read",
    "admin:announcement:create",
    "admin:announcement:update",
    "admin:announcement:delete",
    "admin:notification:read",
    "admin:notification:update",
    "admin:notification:delete",
    "admin:support_ticket:read",
    "admin:support_ticket:create",
    "admin:support_ticket:update",
    "admin:support_ticket:delete",
    "admin:knowledge_base:read",
    "admin:knowledge_base:create",
    "admin:knowledge_base:update",
    "admin:knowledge_base:delete",
    "admin:live_chat:read",
    "admin:live_chat:update",
    "admin:cms_page:read",
    "admin:cms_page:create",
    "admin:cms_page:update",
    "admin:cms_page:delete",
  ]);

  test("allows dashboard routes for authenticated users", () => {
    assert.equal(
      canAccessPath("/dashboard/unknown", new Set(["tenant:staff:read"])),
      true,
    );
  });

  test("allows admin owner to access every admin sidebar tab", () => {
    const sidebarPaths = [
      "/dashboard/overview",
      "/dashboard/analytics",
      "/dashboard/reports",
      "/dashboard/insights",
      "/tenants",
      "/users",
      "/users/roles",
      "/plans",
      "/plans/features",
      "/subscriptions",
      "/subscriptions/add-ons",
      "/subscriptions/ai-usage",
      "/support/tickets",
      "/support/knowledge-base",
      "/support/live-chat",
      "/cms/pages",
      "/media/all-media",
      "/communications/email-templates",
      "/communications/announcements",
      "/settings/branding",
      "/settings/payment-gateway",
      "/settings/email",
      "/settings/security",
      "/settings/backup",
    ];

    for (const path of sidebarPaths) {
      assert.equal(canAccessPath(path, adminOwnerPermissions), true, path);
    }
  });

  /*
   * `/support` is a protected prefix, so a tab under it with no rule of its own
   * falls through to the deny branch and is dark for everyone. The live chat
   * inbox shipped that way: the page existed, the API permission existed, and
   * nothing could reach it. Reading the tabs from `sidebar.json` keeps the next
   * tab from repeating it.
   */
  test("gives admin owner every tab the sidebar renders", () => {
    for (const sidebarModule of sidebarData as Array<{
      tabs?: Array<{ path: string }>;
    }>) {
      for (const tab of sidebarModule.tabs ?? []) {
        assert.equal(
          canAccessPath(`/${tab.path}`, adminOwnerPermissions),
          true,
          `/${tab.path}`,
        );
      }
    }
  });

  test("allows admin seeded edit permissions on admin edit routes", () => {
    assert.equal(
      canAccessPath("/users/123/edit", new Set(["admin:user:edit"])),
      true,
    );
    assert.equal(
      canAccessPath("/users/roles/123/edit", new Set(["admin:role:edit"])),
      true,
    );
  });

  test("gates subscription add-ons by add-on permissions", () => {
    assert.equal(
      canAccessPath(
        "/subscriptions/add-ons",
        new Set(["admin:add_on:read"]),
      ),
      true,
    );
    assert.equal(
      canAccessPath(
        "/subscriptions/add-ons",
        new Set(["admin:tenant:read"]),
      ),
      false,
    );
  });

  test("allows general settings only with general settings read permission", () => {
    const granted = new Set(["tenant:settings.general:read"]);
    assert.equal(canAccessPath("/settings", granted), true);
    assert.equal(canAccessPath("/settings/payment-gateway", granted), false);
  });

  test("allows admin settings routes with generic setting permissions", () => {
    const granted = new Set(["admin:setting:read"]);

    assert.equal(canAccessPath("/settings", granted), true);
    assert.equal(canAccessPath("/settings/branding", granted), true);
    assert.equal(canAccessPath("/settings/payment-gateway", granted), true);
    assert.equal(canAccessPath("/settings/security", granted), true);
    assert.equal(canAccessPath("/settings/backup", granted), true);
  });

  test("gates the platform Email (SMTP) page by the generic admin setting permissions only", () => {
    assert.equal(canAccessPath("/settings/email", new Set(["admin:setting:read"])), true);
    assert.equal(canAccessPath("/admin/settings/email", new Set(["admin:setting:update"])), true);
    // No tenant permission opens it - not even a clinic's notification settings.
    assert.equal(
      canAccessPath(
        "/settings/email",
        new Set([
          "tenant:settings.general:read",
          "tenant:settings.notifications:read",
          "tenant:settings.notifications:update",
        ]),
      ),
      false,
    );
    assert.equal(canAccessPath("/settings/email", new Set(["admin:tenant:read"])), false);
  });

  test("blocks settings module when setting read permission is missing", () => {
    const granted = new Set(["tenant:staff:read"]);
    assert.equal(canAccessPath("/settings/payment-gateway", granted), false);
  });

  test("allows administration payment gateway with payment gateway permission", () => {
    assert.equal(
      canAccessPath(
        "/administration/payment-gateway",
        new Set(["tenant:settings.payment-gateway:read"]),
      ),
      true,
    );
  });

  test("allows tenant staff creation page only with create permission", () => {
    const granted = new Set(["tenant:staff:create"]);
    assert.equal(canAccessPath("/team/staff/create", granted), true);
    assert.equal(
      canAccessPath("/team/staff/create", new Set(["tenant:staff:read"])),
      false,
    );
  });

  test("requires branch permissions for tenant branch pages", () => {
    const readGranted = new Set(["tenant:branches:read"]);
    const createGranted = new Set(["tenant:branches:create"]);

    assert.equal(canAccessPath("/administration/branches", readGranted), true);
    assert.equal(canAccessPath("/branches/branches/new", readGranted), false);
    assert.equal(canAccessPath("/branches/branches/new", createGranted), true);
    assert.equal(
      canAccessPath("/administration/branches/new", readGranted),
      false,
    );
    assert.equal(
      canAccessPath("/administration/branches/new", createGranted),
      true,
    );
  });

  test("requires department permissions for tenant department pages", () => {
    assert.equal(
      canAccessPath(
        "/administration/departments",
        new Set(["tenant:departments:read"]),
      ),
      true,
    );
    assert.equal(
      canAccessPath(
        "/administration/departments",
        new Set(["tenant:settings.general:read"]),
      ),
      false,
    );
  });

  test("allows administration media with any asset permission", () => {
    assert.equal(
      canAccessPath("/administration/media", new Set(["tenant:asset:read"])),
      true,
    );
    assert.equal(
      canAccessPath("/administration/media", new Set(["tenant:asset:delete"])),
      true,
    );
    assert.equal(
      canAccessPath("/administration/media", new Set(["tenant:staff:read"])),
      false,
    );
  });

  test("always allows account routes", () => {
    assert.equal(canAccessPath("/account/profile", new Set()), true);
  });

  test("blocks settings when permissions are missing even for admin", () => {
    assert.equal(canAccessPath("/settings/security", new Set()), false);
  });

  test("opens each medical master on its own tab permission", () => {
    assert.equal(
      canAccessPath(
        "/medical-masters/diagnosis",
        new Set(["tenant:nav.medical-masters.diagnosis:read"]),
      ),
      true,
    );
    assert.equal(
      canAccessPath(
        "/medical-masters/diagnosis",
        new Set(["tenant:nav.medical-masters.symptoms:read"]),
      ),
      false,
    );
    // Symptom Locations open on the Symptoms tab's permission.
    assert.equal(
      canAccessPath(
        "/medical-masters/symptom-locations",
        new Set(["tenant:nav.medical-masters.symptoms:read"]),
      ),
      true,
    );
    assert.equal(canAccessPath("/medical-masters/diagnosis", new Set()), false);
  });

  test("opens Prescription Templates on its own tab permission", () => {
    assert.equal(
      canAccessPath(
        "/medical-masters/prescription-templates",
        new Set(["tenant:nav.medical-masters.prescription-templates:read"]),
      ),
      true,
    );
    assert.equal(
      canAccessPath(
        "/medical-masters/prescription-templates",
        new Set(["tenant:nav.medical-masters.post-op-instructions:read"]),
      ),
      false,
    );
  });

  test("gates procedure catalog list and edit routes by procedure permissions", () => {
    assert.equal(
      canAccessPath(
        "/procedures/catalog",
        new Set(["tenant:procedure.catalog:read"]),
      ),
      true,
    );
    assert.equal(
      canAccessPath(
        "/procedures/catalog/123/edit",
        new Set(["tenant:procedure.catalog:update"]),
      ),
      true,
    );
    assert.equal(
      canAccessPath("/procedures/catalog", new Set(["tenant:staff:read"])),
      false,
    );
  });

  test("gates procedures inventory routes by inventory permissions", () => {
    assert.equal(
      canAccessPath(
        "/procedures/equipment",
        new Set(["tenant:procedure.equipment:read"]),
      ),
      true,
    );
    assert.equal(
      canAccessPath(
        "/procedures/purchase-orders",
        new Set(["tenant:procedure.purchase-orders:read"]),
      ),
      true,
    );
    assert.equal(
      canAccessPath(
        "/procedures/consumables",
        new Set(["tenant:procedure.equipment:read"]),
      ),
      false,
    );
    assert.equal(
      canAccessPath(
        "/procedures/purchase-orders",
        new Set(["tenant:procedure.suppliers:read"]),
      ),
      false,
    );
    assert.equal(
      canAccessPath("/procedures/consumables", new Set()),
      false,
    );
  });

  test("gates procedure room routes by procedure room permissions", () => {
    // The Rooms tab is reached by its own navigation permission. It used to
    // share `procedure.rooms:read` with Room Schedule, which made it impossible
    // to withhold one without the other.
    assert.equal(
      canAccessPath(
        "/procedures/rooms",
        new Set(["tenant:nav.procedures.rooms:read"]),
      ),
      true,
    );
    assert.equal(
      canAccessPath(
        "/procedures/rooms",
        new Set(["tenant:procedure.rooms:read"]),
      ),
      false,
    );
    // Deeper routes keep the action permission they already required, so the
    // per-tab rule does not loosen or shadow them.
    assert.equal(
      canAccessPath(
        "/procedures/rooms/add",
        new Set(["tenant:procedure.rooms:create"]),
      ),
      true,
    );
    assert.equal(
      canAccessPath("/procedures/rooms/schedule", new Set()),
      false,
    );
    assert.equal(
      canAccessPath(
        "/procedures/room-masters/room-types",
        new Set(["tenant:procedure.room-masters:read"]),
      ),
      true,
    );
  });

  test("gates procedure package routes by package permissions", () => {
    assert.equal(
      canAccessPath(
        "/procedures/packages",
        new Set(["tenant:procedure.packages:read"]),
      ),
      true,
    );
    assert.equal(
      canAccessPath(
        "/procedures/packages/add",
        new Set(["tenant:procedure.packages:create"]),
      ),
      true,
    );
    assert.equal(
      canAccessPath("/procedures/packages/123/edit", new Set()),
      false,
    );
  });
});
