import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  fitTopBarModules,
  hasTopBarSubmenu,
  shortModuleLabel,
  topBarSubmenuSections,
} from "./top-bar-module-fit";

/**
 * The top bar shows every module by name on one line (12-11-2026).
 *
 * Full names when they fit, short names when they do not, and when even the
 * short names do not fit, the modules that are left go into a "More" menu.
 * The open module is always on the bar itself, never hidden in "More".
 */

describe("shortModuleLabel", () => {
  test("drops the part after the ampersand", () => {
    assert.equal(shortModuleLabel("Lab & Diagnostics"), "Lab");
    assert.equal(shortModuleLabel("Billing & Finance"), "Billing");
    assert.equal(shortModuleLabel("Reports & Audit"), "Reports");
    assert.equal(shortModuleLabel("Help & Support"), "Help");
    assert.equal(shortModuleLabel("Insurance & TPA"), "Insurance");
  });

  test("shortens Administration, and leaves short names alone", () => {
    assert.equal(shortModuleLabel("Administration"), "Admin");
    assert.equal(shortModuleLabel("OPD"), "OPD");
    assert.equal(shortModuleLabel("Dashboard"), "Dashboard");
  });
});

describe("fitTopBarModules", () => {
  const base = {
    fullWidths: [100, 100, 100],
    shortWidths: [50, 50, 50],
    gap: 2,
    moreWidth: 60,
    activeIndex: 0,
  };

  test("full names when every full name fits", () => {
    assert.deepEqual(fitTopBarModules({ ...base, available: 304 }), {
      mode: "full",
      visible: [0, 1, 2],
    });
  });

  test("short names when only the short names fit", () => {
    assert.deepEqual(fitTopBarModules({ ...base, available: 303 }), {
      mode: "short",
      visible: [0, 1, 2],
    });
    assert.deepEqual(fitTopBarModules({ ...base, available: 154 }), {
      mode: "short",
      visible: [0, 1, 2],
    });
  });

  // Four modules: all four short names need 4 * 50 + 3 * 2 = 206.
  const four = {
    ...base,
    fullWidths: [100, 100, 100, 100],
    shortWidths: [50, 50, 50, 50],
  };

  test("the rest go into More when even the short names do not fit", () => {
    // One module and More: 50 + 2 + 60 = 112; two: 50 + 2 + 50 + 2 + 60 = 164.
    assert.deepEqual(fitTopBarModules({ ...four, available: 163 }), {
      mode: "short",
      visible: [0],
    });
    assert.deepEqual(fitTopBarModules({ ...four, available: 164 }), {
      mode: "short",
      visible: [0, 1],
    });
  });

  test("the open module stays on the bar even when it is late in the list", () => {
    assert.deepEqual(
      fitTopBarModules({ ...four, available: 164, activeIndex: 3 }),
      { mode: "short", visible: [0, 3] },
    );
  });

  test("with no open module the bar fills in list order", () => {
    assert.deepEqual(
      fitTopBarModules({ ...four, available: 164, activeIndex: -1 }),
      { mode: "short", visible: [0, 1] },
    );
  });

  test("the open module is shown even when nothing else fits", () => {
    assert.deepEqual(
      fitTopBarModules({ ...four, available: 80, activeIndex: 2 }),
      { mode: "short", visible: [2] },
    );
  });

  test("no width measured yet shows every module in full", () => {
    assert.deepEqual(fitTopBarModules({ ...base, available: 0 }), {
      mode: "full",
      visible: [0, 1, 2],
    });
  });
});

/**
 * 18-11-2026: every module stays on the top bar and its tabs open in a hover
 * menu, under the module's group headings when it declares groups.
 */
describe("topBarSubmenuSections", () => {
  const groups = [
    { id: "buy", label: "Purchase" },
    { id: "sell", label: "Sales" },
    { id: "books", label: "Accounts" },
  ];

  test("an ungrouped module is one untitled section", () => {
    const tabs = [{ id: "a" }, { id: "b" }];
    assert.deepEqual(topBarSubmenuSections(tabs, []), [
      { id: "all", label: null, tabs },
    ]);
  });

  test("grouped tabs follow the declared group order, empty groups dropped", () => {
    const tabs = [
      { id: "pos", group: "sell" },
      { id: "po", group: "buy" },
      { id: "returns", group: "sell" },
    ];
    const sections = topBarSubmenuSections(tabs, groups);
    assert.deepEqual(
      sections.map((section) => [section.label, section.tabs.map((tab) => tab.id)]),
      [
        ["Purchase", ["po"]],
        ["Sales", ["pos", "returns"]],
      ],
    );
  });

  test("an untagged tab in a grouped module is still reachable", () => {
    const tabs = [{ id: "po", group: "buy" }, { id: "settings" }, { id: "x", group: "gone" }];
    const sections = topBarSubmenuSections(tabs, groups);
    assert.deepEqual(sections.at(-1), {
      id: "other",
      label: null,
      tabs: [{ id: "settings" }, { id: "x", group: "gone" }],
    });
  });

  test("no tabs, no sections", () => {
    assert.deepEqual(topBarSubmenuSections([], []), []);
    assert.deepEqual(topBarSubmenuSections([], groups), []);
  });
});

describe("hasTopBarSubmenu", () => {
  test("a menu only when there is more than one tab to choose", () => {
    assert.equal(hasTopBarSubmenu(undefined), false);
    assert.equal(hasTopBarSubmenu([]), false);
    // The dashboard's single Overview tab is the dashboard itself.
    assert.equal(hasTopBarSubmenu([{ id: "overview" }]), false);
    assert.equal(hasTopBarSubmenu([{ id: "a" }, { id: "b" }]), true);
  });
});
