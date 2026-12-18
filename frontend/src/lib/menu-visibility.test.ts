import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import {
  LOCKED_MENU_ITEMS,
  menuTabKey,
  pickInitialMenuRole,
  setMenuItemVisible,
  visibleMenuModules,
  visibleMenuTabs,
} from "./menu-visibility";

const MODULES = [{ id: "dashboard" }, { id: "opd" }, { id: "patients" }];
const TABS = [{ id: "appointments" }, { id: "queue" }, { id: "referrals" }];

describe("visibleMenuModules", () => {
  test("draws everything when nothing is hidden", () => {
    assert.equal(visibleMenuModules(MODULES, new Set()), MODULES);
  });

  // 19-11-2026: a hidden OPD showed while OPD was open and vanished on moving
  // to Patients. A hidden module is now never drawn, open or not.
  test("leaves out hidden modules, the open one too", () => {
    const hidden = new Set(["dashboard", "opd"]);
    assert.deepEqual(
      visibleMenuModules(MODULES, hidden).map((module) => module.id),
      ["patients"],
    );
  });
});

describe("visibleMenuTabs", () => {
  test("hides by module/tab key and keeps the open tab", () => {
    const hidden = new Set([
      menuTabKey("opd", "queue"),
      menuTabKey("opd", "referrals"),
      // Another module's tab of the same id is not this one.
      menuTabKey("ipd", "appointments"),
    ]);
    assert.deepEqual(
      visibleMenuTabs("opd", TABS, hidden, "referrals").map((tab) => tab.id),
      ["appointments", "referrals"],
    );
  });
});

describe("pickInitialMenuRole", () => {
  test("opens on the user's own role when listed, else the first", () => {
    assert.equal(pickInitialMenuRole(["a", "b"], "b"), "b");
    assert.equal(pickInitialMenuRole(["a", "b"], "z"), "a");
    assert.equal(pickInitialMenuRole(["a", "b"], null), "a");
    assert.equal(pickInitialMenuRole([], "b"), "");
  });
});

describe("setMenuItemVisible", () => {
  test("adds and removes without duplicates", () => {
    const once = setMenuItemVisible(["opd"], "patients", false);
    assert.deepEqual(setMenuItemVisible(once, "patients", false), [
      "opd",
      "patients",
    ]);
    assert.deepEqual(setMenuItemVisible(once, "opd", true), ["patients"]);
  });

  test("never hides a locked entry", () => {
    for (const locked of LOCKED_MENU_ITEMS) {
      assert.deepEqual(setMenuItemVisible([], locked, false), []);
    }
  });
});

describe("the shell routes on permitted menus and draws visible ones", () => {
  const source = fs.readFileSync(
    path.join(
      import.meta.dirname,
      "../components/tenant/dashboard/shell/TenantDashboardLayout.tsx",
    ),
    "utf8",
  );

  test("the top bar, drawer and tab strips draw the visible lists", () => {
    assert.match(source, /<TopBarModuleNav\s+modules=\{visibleModules\}/);
    assert.match(source, /\{visibleModules\.map\(\(module\) =>/);
    assert.match(source, /\{visibleTabs\.map\(\(tab: any, index: number\) =>/);
    // Each module's top-bar hover menu reads the role's visible tabs.
    assert.match(source, /const tabs = submenuTabsOf\(module\);/);
    assert.match(source, /return visibleMenuTabs\(\s*module\.id,/);
  });

  test("the redirect to a permitted module still reads the permitted list", () => {
    assert.match(source, /isCurrentModuleAllowed = effectiveModules\.some\(/);
  });
});
