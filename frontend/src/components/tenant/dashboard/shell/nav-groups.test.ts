import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  firstTabOfGroup,
  resolveActiveGroupId,
  tabsForGroup,
  visibleNavGroups,
  type GroupedTab,
  type NavGroupDef,
} from "./nav-groups";

const GROUPS: NavGroupDef[] = [
  { id: "purchase", label: "Purchase" },
  { id: "stock", label: "Stock" },
  { id: "sales", label: "Sales" },
];

const TABS: GroupedTab[] = [
  { id: "suppliers", label: "Suppliers", group: "purchase" },
  { id: "purchase-orders", label: "Purchase Orders", group: "purchase" },
  { id: "medicines", label: "Medicines", group: "stock" },
  { id: "pos", label: "POS", group: "sales" },
];

describe("visibleNavGroups", () => {
  test("keeps the order the module declared, not the tabs' order", () => {
    const shuffled = [TABS[3], TABS[2], TABS[0]];
    assert.deepEqual(
      visibleNavGroups(shuffled, GROUPS).map((group) => group.id),
      ["purchase", "stock", "sales"],
    );
  });

  // A group whose every tab was withheld by permissions must not be offered —
  // it would open onto an empty row.
  test("drops a group whose tabs were all filtered away", () => {
    const withoutSales = TABS.filter((tab) => tab.group !== "sales");
    assert.deepEqual(
      visibleNavGroups(withoutSales, GROUPS).map((group) => group.id),
      ["purchase", "stock"],
    );
  });

  // The path every other module takes: nothing changes for them.
  test("returns nothing for a module that declares no groups", () => {
    assert.deepEqual(visibleNavGroups(TABS, undefined), []);
    assert.deepEqual(visibleNavGroups(TABS, []), []);
  });

  test("returns nothing when the user can open no tab at all", () => {
    assert.deepEqual(visibleNavGroups([], GROUPS), []);
  });
});

describe("resolveActiveGroupId", () => {
  // A deep link to /pharmacy/suppliers has to land with Purchase open.
  test("follows the active tab", () => {
    assert.equal(resolveActiveGroupId(GROUPS, TABS[3]), "sales");
  });

  test("is null for a module with no groups, which keeps the single row", () => {
    assert.equal(resolveActiveGroupId([], TABS[0]), null);
  });

  // Showing the first group is wrong in a small way; showing an empty strip
  // strands the user.
  test("falls back to the first group for an untagged tab", () => {
    assert.equal(
      resolveActiveGroupId(GROUPS, { id: "orphan", label: "Orphan" }),
      "purchase",
    );
    assert.equal(resolveActiveGroupId(GROUPS, undefined), "purchase");
  });

  test("falls back when the tab names a group that is not showing", () => {
    assert.equal(
      resolveActiveGroupId(GROUPS.slice(0, 1), TABS[3]),
      "purchase",
    );
  });
});

describe("tabsForGroup", () => {
  test("returns just the open group", () => {
    assert.deepEqual(
      tabsForGroup(TABS, "purchase").map((tab) => tab.id),
      ["suppliers", "purchase-orders"],
    );
  });

  // The behaviour every ungrouped module relies on.
  test("returns everything when nothing is grouped", () => {
    assert.equal(tabsForGroup(TABS, null).length, TABS.length);
  });

  test("does not mutate what it was given", () => {
    const copy = [...TABS];
    tabsForGroup(TABS, null);
    assert.deepEqual(TABS, copy);
  });
});

describe("firstTabOfGroup", () => {
  // Switching group without navigating leaves the strip showing one group and
  // the page belonging to another.
  test("gives the tab a group click should land on", () => {
    assert.equal(firstTabOfGroup(TABS, "purchase")?.id, "suppliers");
  });

  test("gives nothing for a group with no surviving tabs", () => {
    assert.equal(firstTabOfGroup([], "purchase"), undefined);
  });
});

describe("the whole strip, end to end", () => {
  test("a permission-filtered module still opens on something reachable", () => {
    // A counter user who cannot see purchasing at all.
    const allowed = TABS.filter((tab) => tab.group !== "purchase");
    const groups = visibleNavGroups(allowed, GROUPS);
    const activeGroup = resolveActiveGroupId(groups, allowed[0]);
    const row = tabsForGroup(allowed, activeGroup);

    assert.deepEqual(
      groups.map((group) => group.id),
      ["stock", "sales"],
    );
    assert.equal(activeGroup, "stock");
    assert.deepEqual(
      row.map((tab) => tab.id),
      ["medicines"],
    );
  });
});
