import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  areAllGranted,
  buildRolePermissionTree,
  countGranted,
  permissionActionLabel,
  setPermissions,
} from "./role-permission-tree.helpers.ts";

const catalogue = [
  // Two OPD pages that used to share one permission.
  { feature: "nav.opd.appointments", permission: "read" },
  { feature: "nav.opd.queue", permission: "read" },
  // Reception Booking already owned a unique permission, so it stays a page and
  // is not re-minted; `reminders` has no page and lands under actions.
  { feature: "opd.appointment", permission: "booking" },
  { feature: "opd.appointment", permission: "reminders" },
  // A page in another module, to prove modules do not bleed into each other.
  { feature: "nav.pharmacy.pos", permission: "read" },
  { feature: "pharmacy.dispensing", permission: "issue" },
];

/**
 * A stand-in for the real navigation tree. Driving the helper with a fixture
 * keeps these assertions about the reshaping logic itself, so they do not move
 * every time a tab is added to the sidebar.
 */
const navigation = {
  tree: [
    {
      id: "opd",
      label: "OPD",
      tabs: [
        {
          id: "appointments",
          label: "Appointments",
          permission: "tenant:nav.opd.appointments:read",
        },
        {
          id: "queue",
          label: "Queue & Tokens",
          permission: "tenant:nav.opd.queue:read",
        },
        {
          id: "reception-booking",
          label: "Reception Booking",
          permission: "tenant:opd.appointment:booking",
        },
      ],
    },
    {
      id: "pharmacy",
      label: "Pharmacy",
      tabs: [
        {
          id: "pos",
          label: "POS",
          permission: "tenant:nav.pharmacy.pos:read",
        },
      ],
    },
    { id: "insurance", label: "Insurance & TPA", tabs: [] },
  ],
  resolveModule: (slug: string) => {
    if (slug.startsWith("tenant:opd.") || slug.startsWith("tenant:nav.opd."))
      return "opd";
    if (slug.startsWith("tenant:pharmacy") || slug.startsWith("tenant:nav.pharmacy."))
      return "pharmacy";
    return null;
  },
};

describe("role permission tree", () => {
  test("files pages and actions under the module they belong to", () => {
    const tree = buildRolePermissionTree(catalogue, navigation);
    const opd = tree.find((module) => module.id === "opd");
    const pharmacy = tree.find((module) => module.id === "pharmacy");

    assert.ok(opd, "OPD module should be present");
    // Reception Booking is gated by `opd.appointment:booking`, which it already
    // owned outright, so it appears as a page rather than being duplicated as an
    // action below.
    assert.deepEqual(
      opd.pages.map((page) => page.tabId),
      ["appointments", "queue", "reception-booking"],
    );
    assert.deepEqual(
      opd.actionGroups.flatMap((group) => group.actions.map((a) => a.slug)),
      ["tenant:opd.appointment:reminders"],
    );

    assert.ok(pharmacy, "Pharmacy module should be present");
    assert.deepEqual(
      pharmacy.pages.map((page) => page.tabId),
      ["pos"],
    );
  });

  test("omits modules the catalogue has no permissions for", () => {
    const tree = buildRolePermissionTree(catalogue, navigation);
    assert.equal(
      tree.some((module) => module.id === "insurance"),
      false,
    );
  });

  test("keeps a permission that maps to no module rather than dropping it", () => {
    const tree = buildRolePermissionTree(
      [...catalogue, { feature: "totally_unknown_thing", permission: "read" }],
      navigation,
    );
    const other = tree.find((module) => module.id === "other");

    assert.ok(other, "unmapped permissions must still be grantable");
    assert.deepEqual(
      other.actionGroups.flatMap((group) => group.actions.map((a) => a.slug)),
      ["tenant:totally_unknown_thing:read"],
    );
  });

  test("normalises update to edit so stored grants match the catalogue", () => {
    const tree = buildRolePermissionTree(
      [{ feature: "cms_page", permission: "update" }],
      navigation,
    );
    const actions = tree.flatMap((module) =>
      module.actionGroups.flatMap((group) => group.actions),
    );

    assert.deepEqual(
      actions.map((a) => a.action),
      ["edit"],
    );
  });

  test("module switch grants and clears every permission beneath it", () => {
    const tree = buildRolePermissionTree(catalogue, navigation);
    const opd = tree.find((module) => module.id === "opd");
    assert.ok(opd);

    const granted = setPermissions({}, opd.allPermissions, true);
    assert.equal(areAllGranted(opd.allPermissions, granted), true);
    // Three pages (Appointments, Queue, Reception Booking) plus one action.
    assert.equal(countGranted(opd.allPermissions, granted), 4);

    const cleared = setPermissions(granted, opd.allPermissions, false);
    assert.equal(areAllGranted(opd.allPermissions, cleared), false);
    assert.equal(countGranted(opd.allPermissions, cleared), 0);
  });

  test("clearing one module leaves the others untouched", () => {
    const tree = buildRolePermissionTree(catalogue, navigation);
    const opd = tree.find((module) => module.id === "opd");
    const pharmacy = tree.find((module) => module.id === "pharmacy");
    assert.ok(opd && pharmacy);

    let granted = setPermissions({}, opd.allPermissions, true);
    granted = setPermissions(granted, pharmacy.allPermissions, true);
    granted = setPermissions(granted, opd.allPermissions, false);

    assert.equal(areAllGranted(pharmacy.allPermissions, granted), true);
    assert.equal(countGranted(opd.allPermissions, granted), 0);
  });

  test("a page can be withheld without touching its siblings", () => {
    const tree = buildRolePermissionTree(catalogue, navigation);
    const opd = tree.find((module) => module.id === "opd");
    assert.ok(opd);

    let granted = setPermissions({}, opd.allPermissions, true);
    const queue = opd.pages.find((page) => page.tabId === "queue");
    assert.ok(queue);
    granted = setPermissions(granted, [queue], false);

    assert.equal(granted["nav.opd.queue"].includes("read"), false);
    assert.equal(granted["nav.opd.appointments"].includes("read"), true);
  });

  /**
   * Hiding a module has to remove it whole. Skipping only its section would
   * leave every one of its actions unclaimed, and the "nothing is dropped"
   * rule would then file them under "Other" — showing more of the module than
   * listing it did.
   */
  describe("hidden modules", () => {
    const withIpd = {
      tree: [
        ...navigation.tree,
        {
          id: "ipd",
          label: "IPD",
          tabs: [
            {
              id: "beds",
              label: "Bed Management",
              permission: "tenant:nav.ipd.beds:read",
            },
          ],
        },
      ],
      resolveModule: (slug: string) =>
        slug.startsWith("tenant:ipd.") || slug.startsWith("tenant:nav.ipd.")
          ? "ipd"
          : navigation.resolveModule(slug),
      hiddenModuleIds: new Set(["ipd"]),
    };
    const ipdCatalogue = [
      ...catalogue,
      { feature: "nav.ipd.beds", permission: "read" },
      { feature: "ipd.admission", permission: "create" },
      { feature: "ipd.bed", permission: "allocation" },
    ];

    test("offers neither the module nor its pages", () => {
      const tree = buildRolePermissionTree(ipdCatalogue, withIpd);

      assert.equal(
        tree.find((module) => module.id === "ipd"),
        undefined,
      );
    });

    test("does not let its actions collect under Other", () => {
      const tree = buildRolePermissionTree(ipdCatalogue, withIpd);
      const everySlug = tree.flatMap((module) =>
        module.allPermissions.map((permission) => permission.slug),
      );

      assert.equal(
        everySlug.some((slug) => slug.includes("ipd")),
        false,
        "no IPD permission should be offered anywhere in the editor",
      );
    });

    test("leaves every other module exactly as it was", () => {
      const hiddenTree = buildRolePermissionTree(ipdCatalogue, withIpd);
      const plainTree = buildRolePermissionTree(catalogue, navigation);

      assert.deepEqual(
        hiddenTree.map((module) => module.id),
        plainTree.map((module) => module.id),
      );
    });
  });
});

describe("action rows line up", () => {
  const masters = [
    { feature: "medical-masters.allergies", permission: "delete" },
    { feature: "medical-masters.allergies", permission: "create" },
    { feature: "medical-masters.allergies", permission: "update" },
    { feature: "medical-masters.services", permission: "import" },
    { feature: "medical-masters.services", permission: "read" },
    { feature: "medical-masters.services", permission: "create" },
  ];
  const tree = buildRolePermissionTree(masters, {
    tree: [{ id: "medical-masters", label: "Medical Masters", tabs: [] }],
    resolveModule: () => "medical-masters",
  });
  const mastersModule = tree[0]!;

  test("drops the module's own name from each group label", () => {
    assert.deepEqual(
      mastersModule.actionGroups.map((group) => group.label),
      ["Allergies", "Services"],
    );
  });

  test("orders every row Read, Create, Edit, Delete, Import", () => {
    assert.deepEqual(
      mastersModule.actionGroups.map((group) => group.actions.map((a) => a.action)),
      [
        ["create", "edit", "delete"],
        ["read", "create", "import"],
      ],
    );
    assert.deepEqual(mastersModule.actionColumns, [
      "read",
      "create",
      "edit",
      "delete",
      "import",
    ]);
  });
});

describe("actions outside the fixed columns", () => {
  const tree = buildRolePermissionTree(
    [
      { feature: "procedure.catalog", permission: "read" },
      { feature: "procedure.workflow", permission: "therapist-sign-off" },
      { feature: "procedure.record", permission: "sessions" },
      { feature: "procedure.record", permission: "costs" },
    ],
    {
      tree: [{ id: "procedures", label: "Procedures", tabs: [] }],
      resolveModule: () => "procedures",
    },
  );
  const proceduresModule = tree[0]!;

  test("only the everyday actions take a column", () => {
    assert.deepEqual(proceduresModule.actionColumns, ["read"]);
  });

  test("names the procedure record steps as the step bar does", () => {
    const record = proceduresModule.actionGroups.find(
      (group) => group.feature === "procedure.record",
    )!;
    assert.deepEqual(record.actions.map(permissionActionLabel), [
      "Previous Sessions",
      "Costs & Printout",
    ]);
  });
});

