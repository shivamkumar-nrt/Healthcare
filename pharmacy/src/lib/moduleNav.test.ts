import assert from "node:assert/strict";
import test from "node:test";

import type { PermissionKey } from "./rbacStore";
import { activeLeafHref, allLeaves, NAV_GROUPS, visibleGroups } from "./navMenu";
import {
  financialYearLabel,
  moduleOfHref,
  resolveModules,
  resolveSidebar,
  SHELL_MODULES,
  SIDEBAR_SECTIONS,
  sidebarEntryActive,
} from "./moduleNav";

const everything = () => true;
const all = visibleGroups(everything, NAV_GROUPS, "off");
const menuHrefs = new Set(allLeaves().map((leaf) => leaf.href));

test("every module part names a real group, and every chosen entry is in it", () => {
  const groups = new Map(NAV_GROUPS.map((group) => [group.id, group]));
  for (const shellModule of SHELL_MODULES) {
    for (const section of shellModule.sections) {
      const group = groups.get(section.group);
      assert.ok(group, `${shellModule.id}: unknown group ${section.group}`);
      for (const href of section.hrefs ?? []) {
        assert.ok(group.items.some((leaf) => leaf.href === href), `${shellModule.id}: ${href} not in ${group.id}`);
      }
    }
  }
});

test("every visible screen is reachable from some top-bar module", () => {
  const modules = resolveModules(all);
  for (const group of all) {
    for (const leaf of group.items) {
      assert.ok(moduleOfHref(leaf.href, modules), `${leaf.label} (${leaf.href}) has no module`);
    }
  }
});

test("Accounts and Book(s) split the accounts group without overlap", () => {
  const modules = resolveModules(all);
  const accounts = modules.find((m) => m.id === "accounts")!.sections.flatMap((s) => s.items);
  const books = modules.find((m) => m.id === "books")!.sections.flatMap((s) => s.items);
  assert.ok(books.some((leaf) => leaf.href === "/accounts/cash-book"));
  assert.ok(accounts.some((leaf) => leaf.href === "/accounts/receipts"));
  assert.equal(accounts.filter((a) => books.includes(a)).length, 0);
});

test("a module with nothing the role may open is dropped", () => {
  const only = (key: PermissionKey) => (k: PermissionKey) => k === key;
  const cashier = resolveModules(visibleGroups(only("CAN_CREATE_POS_BILL"), NAV_GROUPS, "off"));
  assert.ok(cashier.some((m) => m.id === "transactions"));
  assert.ok(!cashier.some((m) => m.id === "books"));
  assert.ok(!cashier.some((m) => m.id === "accounts"));
});

test("every sidebar entry points at a menu entry", () => {
  for (const section of SIDEBAR_SECTIONS) {
    for (const entry of section.entries) {
      if (entry.action) continue;
      const hrefs = entry.menuHrefs ?? [entry.menuHref!];
      assert.ok(hrefs.some((href) => menuHrefs.has(href)), `${entry.label} → ${hrefs.join(", ")}`);
    }
  }
});

test("the sidebar follows permissions and warehouse mode", () => {
  const cashier = resolveSidebar(
    visibleGroups((k) => k === "CAN_CREATE_POS_BILL", NAV_GROUPS, "off"),
  );
  const labels = cashier.flatMap((s) => s.entries.map((e) => e.label));
  assert.ok(labels.includes("Sales (POS)"));
  assert.ok(!labels.includes("Purchase"));
  assert.ok(!cashier.some((s) => s.label === "Purchase"));

  const godown = resolveSidebar(visibleGroups(everything, NAV_GROUPS, "godown"));
  const transfer = godown.flatMap((s) => s.entries).find((e) => e.label === "Stock Transfer");
  assert.equal(transfer?.href, "/supply");
  const off = resolveSidebar(all).flatMap((s) => s.entries).find((e) => e.label === "Stock Transfer");
  assert.equal(off?.href, "/transfers");
});

test("Purchase opens the entry screen and lights only there", () => {
  const entry = resolveSidebar(all).flatMap((s) => s.entries).find((e) => e.label === "Purchase")!;
  assert.equal(entry.href, "/purchase");
  const onEntry = activeLeafHref("/purchase", "");
  assert.ok(sidebarEntryActive(entry, onEntry, "/purchase", ""));
  const onRegister = activeLeafHref("/purchase/grn", "");
  assert.ok(!sidebarEntryActive(entry, onRegister, "/purchase/grn", ""));
  const onReturn = activeLeafHref("/purchase", "tab=RETURN");
  assert.ok(!sidebarEntryActive(entry, onReturn, "/purchase", "tab=RETURN"));
});

test("the financial year turns over in April", () => {
  assert.equal(financialYearLabel(new Date(2026, 10, 23)), "2026-27");
  assert.equal(financialYearLabel(new Date(2027, 2, 31)), "2026-27");
  assert.equal(financialYearLabel(new Date(2027, 3, 1)), "2027-28");
  assert.equal(financialYearLabel(new Date(2099, 5, 1)), "2099-00");
});
