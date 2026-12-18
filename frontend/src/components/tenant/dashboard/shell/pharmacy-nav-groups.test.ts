import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import {
  firstTabOfGroup,
  resolveActiveGroupId,
  tabsForGroup,
  visibleNavGroups,
  type GroupedTab,
  type NavGroupDef,
} from "./nav-groups.ts";
import { TEST_MANIFEST_SOURCE } from "../../../../lib/__fixtures__/test-manifest.ts";

/**
 * Read from the navigation manifest, which is where the strip is now declared.
 *
 * These used to parse the layout source, because the tree was a literal inside
 * a `.tsx` that pulls in a router, an auth context and a tenant. The manifest
 * is plain data on the backend, so the grouping can simply be imported — and a
 * test that imports the same description the shell renders cannot drift from it.
 */
/** Still read as text where the assertion is about how the shell renders. */
const LAYOUT_SOURCE = fs.readFileSync(
  path.join(import.meta.dirname, "TenantDashboardLayout.tsx"),
  "utf8",
);

/**
 * Read from the tree as written, not from what ships.
 *
 * The module is dormant - pharmacy is the standalone terminal now - so what
 * ships is a single tab and no groups. These assertions are about how the
 * strip was *designed*, which is the thing reviving the module would restore,
 * so they are kept and pointed at the source.
 */
const PHARMACY_MODULE = (() => {
  const found = TEST_MANIFEST_SOURCE.modules.find(
    (entry) => entry.id === "pharmacy",
  );
  assert.ok(found, "the pharmacy module is gone from the navigation manifest");
  return found;
})();

/** The groups the module declares, in declaration order. */
const GROUPS: NavGroupDef[] = (PHARMACY_MODULE.groups ?? []).map((group) => ({
  id: group.id,
  label: group.label,
}));

/** The tabs, with whatever group each one was tagged with. */
const TABS: GroupedTab[] = PHARMACY_MODULE.tabs.map((tab) => ({
  id: tab.id,
  label: tab.label,
  group: tab.group,
}));

describe("the pharmacy strip parses, so nothing below is vacuous", () => {
  test("nine groups and the full set of tabs came back", () => {
    assert.equal(GROUPS.length, 9);
    assert.ok(TABS.length >= 56, `parsed only ${TABS.length} tabs`);
  });
});

describe("the pharmacy strip is grouped the way the module was redesigned", () => {
  // Buy, then hold, then sell, then report on it, then account for it.
  // Alphabetical order would put Accounts first and Stock last, which
  // describes nothing.
  test("groups run in workflow order", () => {
    assert.deepEqual(
      GROUPS.map((group) => group.id),
      [
        "dashboard",
        "purchase",
        "sales",
        "pos",
        "stock",
        "reports",
        "accounts",
        "books",
        "masters",
      ],
    );
  });

  // An untagged tab does not disappear — it lands under whichever group is
  // first, which is worse than disappearing because it looks deliberate.
  for (const tab of TABS) {
    test(`${tab.id} is tagged with a group`, () => {
      assert.ok(tab.group, `pharmacy/${tab.id} has no group`);
    });
  }

  test("every tag names a group that exists", () => {
    const declared = new Set(GROUPS.map((group) => group.id));
    const unknown = TABS.filter((tab) => tab.group && !declared.has(tab.group));
    assert.deepEqual(unknown, []);
  });

  // A group with no tabs would render a button that opens onto an empty row.
  test("every group has at least one tab", () => {
    const empty = GROUPS.filter(
      (group) => !TABS.some((tab) => tab.group === group.id),
    );
    assert.deepEqual(
      empty.map((group) => group.id),
      [],
    );
  });

  // The screens somebody uses in one sitting, in the group they belong to.
  // Named individually because these are the placements that were argued over,
  // and a silent move is exactly what this test exists to catch.
  const PLACEMENTS: Array<[string, string]> = [
    ["suppliers", "purchase"],
    ["purchase-orders", "purchase"],
    ["payables", "purchase"],
    ["purchase-returns", "purchase"],
    ["indents", "purchase"],
    ["sales-records", "sales"],
    ["reservations", "sales"],
    ["refills", "sales"],
    ["pos", "pos"],
    ["pos-settings", "pos"],
    ["reports", "reports"],
    ["compliance", "reports"],
    ["medicines", "masters"],
    ["stock", "stock"],
    ["expiry", "stock"],
    ["warehouses", "masters"],
    ["gst-returns", "masters"],
    // The specification's menu tree, placed where the work happens rather than
    // where the PDF's headings fall. A sale return is a counter job, so it
    // sits with Sales and not in a Transactions group of its own; the ledger
    // master is reference data somebody maintains, so it is a master, while
    // the statements it feeds are Books.
    ["sale-returns", "sales"],
    ["orders", "sales"],
    ["replacements", "sales"],
    ["dispatch", "sales"],
    ["purchase-challan", "purchase"],
    ["zero-stock", "stock"],
    ["opening-balances", "stock"],
    ["daily-reports", "reports"],
    ["ledger-master", "masters"],
    ["rate-discount", "masters"],
    ["vouchers", "accounts"],
    ["bank-reconciliation", "accounts"],
    ["voucher-audit", "accounts"],
    ["entry-books", "books"],
    ["outstandings", "books"],
    ["trial-balance", "books"],
    ["final-accounts", "books"],
  ];

  for (const [tabId, groupId] of PLACEMENTS) {
    test(`${tabId} sits under ${groupId}`, () => {
      assert.equal(TABS.find((tab) => tab.id === tabId)?.group, groupId);
    });
  }

  // The register is what the screen lists; the balance is one column of it.
  test("payables is labelled as the document it lists", () => {
    assert.equal(
      TABS.find((tab) => tab.id === "payables")?.label,
      "Purchase Bills",
    );
  });
});

describe("the strip behaves when the real rules are run over it", () => {
  test("every group opens onto one of its own tabs", () => {
    for (const group of visibleNavGroups(TABS, GROUPS)) {
      const landing = firstTabOfGroup(TABS, group.id);
      assert.ok(landing, `${group.id} opens onto nothing`);
      assert.equal(landing.group, group.id);
    }
  });

  // A deep link has to land with its own group already open, or the header is
  // describing a page the user is not on.
  for (const tabId of ["suppliers", "pos-settings", "tally-ledger-map"]) {
    test(`a deep link to ${tabId} opens its own group`, () => {
      const tab = TABS.find((row) => row.id === tabId);
      const groups = visibleNavGroups(TABS, GROUPS);
      const active = resolveActiveGroupId(groups, tab);
      assert.equal(active, tab?.group);
      assert.ok(tabsForGroup(TABS, active).some((row) => row.id === tabId));
    });
  }

  // The second row is what the redesign was for: 28 tabs in one row stopped
  // being navigation. No group may grow back to that.
  test("no group is long enough to need scrolling again", () => {
    for (const group of GROUPS) {
      const size = tabsForGroup(TABS, group.id).length;
      assert.ok(
        size <= 12,
        `${group.id} carries ${size} tabs — split it before it becomes a scroll bar again`,
      );
    }
  });

  // A counter user holds none of the buying permissions. The group must not be
  // offered at all rather than opening onto an empty row.
  test("a group whose tabs are all withheld disappears", () => {
    const withoutPurchase = TABS.filter((tab) => tab.group !== "purchase");
    const groups = visibleNavGroups(withoutPurchase, GROUPS);
    assert.ok(!groups.some((group) => group.id === "purchase"));
    assert.equal(groups.length, GROUPS.length - 1);
  });
});

describe("the desktop tab strip is grouped", () => {
  /**
   * There used to be two desktop strips, one in the header and a docked bar
   * below it, and grouping once landed in only the one nobody was looking at.
   * Since 18-11-2026 each module's tabs open from the top bar on hover
   * (`TopBarModuleNav`), under its group headings, and the row under the
   * header is gone, so there is one desktop menu to get right — plus the
   * phone's strip.
   *
   * A strip that maps `visibleTabs` (the permitted tabs minus those hidden
   * from the role) is ungrouped by construction, whatever the module declares.
   */
  const NAV_SOURCE = fs.readFileSync(
    path.join(import.meta.dirname, "TopBarModuleNav.tsx"),
    "utf8",
  );

  test("each module's hover menu is handed its groups", () => {
    assert.match(
      LAYOUT_SOURCE,
      /groups: visibleNavGroups\(tabs, module\.groups\)/,
    );
  });

  // Mobile keeps the flat list on purpose: it is a horizontal scroller already,
  // and a second row costs vertical space a phone does not have.
  test("the layout draws only the phone's strip, and it stays flat", () => {
    const strips = [
      ...LAYOUT_SOURCE.matchAll(/(visibleTabs|groupedTabs)\.map\(\(tab: any/g),
    ].map((match) => match[1]);
    assert.deepEqual(strips, ["visibleTabs"]);
  });

  test("the hover menu draws a heading per group", () => {
    assert.match(NAV_SOURCE, /topBarSubmenuSections\(submenu\.tabs, submenu\.groups\)/);
    assert.match(NAV_SOURCE, /\{section\.label && \(/);
  });
});
