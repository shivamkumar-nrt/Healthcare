import assert from "node:assert/strict";
import test from "node:test";

import type { PermissionKey } from "./rbacStore";
import {
  activeLeafHref,
  allLeaves,
  breadcrumbFor,
  groupOfHref,
  leafAllowed,
  NAV_GROUPS,
  parseOpenGroups,
  toggleOpenGroup,
  visibleGroups,
  withOpenGroup,
} from "./navMenu";

/**
 * One menu replaced two. What it has to get right: the page on screen lights
 * exactly one entry (tabs and views included, since several entries share a
 * path), and a role only sees what the API will let it open.
 */

test("a tab or view in the query picks the more specific entry", () => {
  assert.equal(activeLeafHref("/inventory", "?view=items"), "/inventory?view=items");
  assert.equal(activeLeafHref("/inventory", ""), "/inventory");
  // Import is a tab of Products / Medicines, not of Batch Stock.
  assert.equal(activeLeafHref("/inventory", "?view=import"), "/inventory?view=items");
  assert.equal(activeLeafHref("/pos", "?tab=RETURN"), "/pos?tab=RETURN");
  assert.equal(activeLeafHref("/pos", "tab=RX"), "/pos?tab=RX");
  assert.equal(activeLeafHref("/pos", null), "/pos");
  assert.equal(activeLeafHref("/purchase", "?tab=RETURN"), "/purchase?tab=RETURN");
  // The receipt entry screen is filed under Goods Receipt.
  assert.equal(activeLeafHref("/purchase", undefined), "/purchase/grn");
});

test("query parameters the entry does not name do not stop it matching", () => {
  assert.equal(activeLeafHref("/inventory", "?view=items&search=para"), "/inventory?view=items");
  assert.equal(activeLeafHref("/inventory", "?search=para"), "/inventory");
  // The old top bar linked `?tab=POS`; that is still the billing screen.
  assert.equal(activeLeafHref("/pos", "?tab=POS"), "/pos");
  assert.equal(activeLeafHref("/pos", new URLSearchParams("tab=RETURN")), "/pos?tab=RETURN");
});

test("the stock bell's address lights Items, where it lands", () => {
  assert.equal(activeLeafHref("/inventory", "?filter=alerts"), "/inventory?view=items");
  assert.equal(activeLeafHref("/inventory", "?view=items&filter=alerts"), "/inventory?view=items");
});

test("a trailing slash is the same page", () => {
  assert.equal(activeLeafHref("/khata/", ""), "/khata");
  assert.equal(activeLeafHref("/pos/", "?tab=RETURN"), "/pos?tab=RETURN");
  assert.equal(activeLeafHref("/", ""), "/");
});

test("a page that is not in the menu lights nothing", () => {
  assert.equal(activeLeafHref("/settings/extra", ""), null);
  assert.equal(activeLeafHref("/nowhere", "?tab=RETURN"), null);
  // A path that merely starts like a menu entry is a different page.
  assert.equal(activeLeafHref("/pos-tablet", ""), null);
  assert.equal(activeLeafHref("/pos/extra", ""), null);
  assert.deepEqual(breadcrumbFor("/nowhere", ""), []);
});

test("the breadcrumb names the group and the page", () => {
  assert.deepEqual(breadcrumbFor("/pos", "?tab=RETURN"), ["Sales", "Sales Return"]);
  assert.deepEqual(breadcrumbFor("/inventory", "?view=items"), ["Master", "Products / Medicines"]);
  assert.deepEqual(breadcrumbFor("/batch-tracking", ""), ["Inventory", "Batch Tracking"]);
  assert.deepEqual(breadcrumbFor("/", ""), ["Dashboard"]);
});

test("every entry has its own address, so exactly one can be lit", () => {
  const hrefs = allLeaves().map((leaf) => leaf.href);
  assert.equal(new Set(hrefs).size, hrefs.length);
  for (const href of hrefs) {
    const [path, query = ""] = href.split("?");
    assert.equal(activeLeafHref(path, query), href, `${href} should light itself`);
  }
});

test("every group has entries and a unique id", () => {
  assert.ok(NAV_GROUPS.length > 0);
  for (const group of NAV_GROUPS) assert.ok(group.items.length > 0, `${group.label} is empty`);
  const ids = NAV_GROUPS.map((group) => group.id);
  assert.equal(new Set(ids).size, ids.length);
});

test("every screen but the dashboard asks for a permission", () => {
  // Your own sign-ins are yours to see whatever your role.
  const openToAll = new Set(["/admin/sessions"]);
  for (const leaf of allLeaves().slice(1).filter((entry) => !openToAll.has(entry.href))) {
    assert.ok(leaf.requires, `${leaf.label} is shown to everyone`);
  }
});

test("a role sees only the entries it may open, and no empty group", () => {
  const cashier = new Set<PermissionKey>(["CAN_CREATE_POS_BILL"]);
  const groups = visibleGroups((key) => cashier.has(key));
  assert.deepEqual(
    groups.map((group) => group.id),
    ["sales", "customers", "clinical", "gst-books", "delivery", "reports", "alerts", "admin"],
  );
  // A cashier names the prescriber, so the doctor list is theirs to read.
  assert.deepEqual(
    groups.find((group) => group.id === "customers")?.items.map((leaf) => leaf.href),
    ["/doctors", "/reminders"],
  );
  const sales = groups.find((group) => group.id === "sales");
  assert.ok(sales);
  // The counter raises the return note; paying a refund out and the register stay with refund.
  assert.ok(sales.items.some((leaf) => leaf.href === "/pos?tab=RETURN"));
  assert.ok(!sales.items.some((leaf) => leaf.href === "/returns"));
  assert.ok(sales.items.some((leaf) => leaf.href === "/pos"));
  assert.deepEqual(
    groups.find((group) => group.id === "gst-books")?.items.map((leaf) => leaf.href),
    ["/h1-register"],
  );
});

test("a role with nothing sees only its own sessions; one with everything sees all", () => {
  // Only the ungated entry is left: everyone may manage their own sessions.
  assert.deepEqual(
    visibleGroups(() => false).map((group) => [group.id, group.items.map((leaf) => leaf.href)]),
    [["admin", ["/admin/sessions"]]],
  );
  const all = visibleGroups(() => true);
  assert.equal(all.length, NAV_GROUPS.length);
  // Filtering copies: the shared menu itself is never trimmed.
  visibleGroups(() => false);
  assert.ok(NAV_GROUPS.every((group) => group.items.length > 0));
});

test("each leaf belongs to the group it is listed under", () => {
  assert.equal(groupOfHref("/purchase?tab=RETURN")?.id, "purchase");
  assert.equal(groupOfHref("/inventory?view=items")?.id, "master");
  assert.equal(groupOfHref("/"), null);
  assert.equal(groupOfHref(null), null);
});

test("the remembered open groups survive only as real group ids", () => {
  assert.deepEqual(parseOpenGroups('["sales","purchase"]'), ["sales", "purchase"]);
  assert.deepEqual(parseOpenGroups('["sales","gone",3,"sales"]'), ["sales"]);
  assert.deepEqual(parseOpenGroups("not json"), []);
  assert.deepEqual(parseOpenGroups('{"sales":true}'), []);
  assert.deepEqual(parseOpenGroups(null), []);
});

test("opening and toggling groups", () => {
  assert.deepEqual(toggleOpenGroup(["sales"], "sales"), []);
  assert.deepEqual(toggleOpenGroup([], "sales"), ["sales"]);
  assert.deepEqual(withOpenGroup(["sales"], "sales"), ["sales"]);
  assert.deepEqual(withOpenGroup(["sales"], "admin"), ["sales", "admin"]);
  assert.deepEqual(withOpenGroup(["sales"], null), ["sales"]);
});

test("settings is reachable by the roles that own its tabs, not only role admins", () => {
  // Its four tabs sit under four different grants (counter, discount caps and
  // identity, quarantine, roles & staff). Gating the entry on roles alone hid
  // the screen from the people the tabs are for, now that the old top bar that
  // also reached it is gone.
  const settings = allLeaves().find((leaf) => leaf.href === "/settings");
  assert.equal(settings?.requires, "CAN_OPEN_SETTINGS");

  const stockManager = new Set<PermissionKey>(["CAN_MANAGE_STOCK", "CAN_OPEN_SETTINGS"]);
  const admin = visibleGroups((key) => stockManager.has(key)).find((group) => group.id === "admin");
  assert.deepEqual(
    admin?.items.map((leaf) => leaf.href),
    ["/admin/sessions", "/settings"],
  );
});

test("Master holds the eight entries of the ERP tree, in its order", () => {
  const master = NAV_GROUPS.find((group) => group.id === "master");
  assert.deepEqual(
    master?.items.map((leaf) => leaf.label),
    [
      "Products / Medicines",
      "Categories & Salt",
      "Manufacturers",
      "HSN & GST",
      "Suppliers",
      "Warehouses",
      "Racks / Locations",
      "Expense Masters",
    ],
  );
});

test("a patient's tabs light Patients", () => {
  assert.equal(activeLeafHref("/customer-history", "?patient=p1"), "/customers");
  assert.equal(activeLeafHref("/patient-medicines", ""), "/customers");
  assert.deepEqual(breadcrumbFor("/customers", ""), ["Patients & Doctors", "Patients"]);
});

test("a catalogue list lights the entry it is filed under", () => {
  assert.equal(activeLeafHref("/masters", "?kind=brand"), "/masters?kind=manufacturer");
  assert.equal(activeLeafHref("/masters", "?kind=unit"), "/masters?kind=category");
  assert.equal(activeLeafHref("/masters", "?kind=hsn"), "/masters?kind=hsn");
  // The smaller lists are tabs beside their entry.
  assert.equal(activeLeafHref("/masters", "?kind=division"), "/masters?kind=manufacturer");
  assert.equal(activeLeafHref("/masters", "?kind=salt-group"), "/masters?kind=category");
  assert.equal(activeLeafHref("/masters", "?kind=salt"), "/masters?kind=category");
  assert.equal(activeLeafHref("/masters", "?kind=dosage-form"), "/masters?kind=category");
  assert.equal(activeLeafHref("/masters", "?kind=therapeutic-class"), "/masters?kind=category");
  assert.equal(activeLeafHref("/masters", "?kind=substitute-group"), "/masters?kind=category");
  // The old bare address still lands somewhere lit.
  assert.equal(activeLeafHref("/masters", ""), "/masters?kind=category");
  assert.deepEqual(breadcrumbFor("/masters", "?kind=salt"), ["Master", "Categories & Salt"]);
});

/**
 * The Pharmacy ERP menu tree, group by group, in its order. The screens the
 * tree does not name follow at the end of the group they belong with, so they
 * are checked as a prefix: the tree's entries come first and in its order.
 */
const ERP_TREE: Record<string, { label: string; entries: string[] }> = {
  sales: {
    label: "Sales",
    entries: ["Pharmacy POS", "Prescription Sale", "Sales Register", "Sales Return", "Payment", "Invoice"],
  },
  purchase: {
    label: "Purchase",
    entries: [
      "Purchase Suggestion / Indent",
      "Purchase Order",
      "Goods Receipt",
      "Purchase Invoice",
      "Purchase Checking",
      "Purchase Import",
      "Purchase Return",
    ],
  },
  inventory: {
    label: "Inventory",
    entries: [
      "Stock Dashboard",
      "Batch Stock",
      "Stock Ledger",
      "Expiry",
      "Low Stock",
      "Dead / Slow Stock",
      "Stock Adjustment",
      "Stock Transfer",
      "Rack / Location",
      "Stock Valuation",
    ],
  },
  customers: {
    label: "Patients & Doctors",
    entries: ["Patients", "Doctors", "Refill Reminders"],
  },
  clinical: {
    label: "Clinical",
    entries: ["Prescription Queue", "Substitute Medicines", "Drug Interactions"],
  },
  accounts: {
    label: "Accounts",
    entries: [
      "Cash Book",
      "Bank Book",
      "Patient Ledger (Khata)",
      "Supplier Ledger",
      "Receipts",
      "Payments",
      "Expenses",
    ],
  },
  "gst-books": {
    label: "GST & Compliance",
    entries: ["Input GST", "Output GST", "HSN", "GST Reports", "Credit / Debit Notes"],
  },
  delivery: {
    label: "Delivery",
    entries: ["Home Delivery", "Online Orders", "E-Commerce", "Payment Gateway", "Shipping"],
  },
  reports: {
    label: "Reports & Analytics",
    entries: [
      "Sales",
      "Purchase",
      "Inventory",
      "Profit",
      "Customer",
      "Supplier",
      "Doctor",
      "Payment",
      "Pharmacy Compliance",
      "Dashboard",
      "Custom Report Builder",
      "Report Scheduler",
    ],
  },
  alerts: {
    label: "Alerts & Automation",
    entries: [
      "Low Stock",
      "Expiry",
      "Reorder",
      "Refill",
      "Outstanding",
      "Stock Transfer",
      "Business Alerts",
    ],
  },
  communications: {
    label: "Communications",
    entries: ["WhatsApp", "SMS", "Email", "Notifications"],
  },
  admin: {
    label: "Administration",
    entries: ["Users", "Roles", "Permissions", "Audit Trail", "Sessions", "Login History"],
  },
};

test("the groups follow the ERP tree, in its order", () => {
  assert.deepEqual(
    NAV_GROUPS.map((group) => group.id),
    ["master", ...Object.keys(ERP_TREE)],
  );
  for (const group of NAV_GROUPS.slice(1)) {
    const tree = ERP_TREE[group.id];
    assert.equal(group.label, tree.label);
    assert.deepEqual(
      group.items.slice(0, tree.entries.length).map((leaf) => leaf.label),
      tree.entries,
      `${group.label} is out of step with the tree`,
    );
  }
});

test("one-screen groups light the entry the query names, and a default", () => {
  assert.equal(activeLeafHref("/analytics", "?report=profit"), "/analytics?report=profit");
  assert.equal(activeLeafHref("/analytics", ""), "/analytics?report=dashboard");
  assert.equal(activeLeafHref("/alerts", "?type=expiry"), "/alerts?type=expiry");
  assert.equal(activeLeafHref("/alerts", ""), "/alerts?type=business");
  assert.deepEqual(breadcrumbFor("/analytics", "?report=profit"), ["Reports & Analytics", "Profit"]);
  // Two groups each have a "Low Stock"; the address decides which is lit.
  assert.deepEqual(breadcrumbFor("/inventory/low-stock", ""), ["Inventory", "Low Stock"]);
  assert.deepEqual(breadcrumbFor("/alerts", "?type=low-stock"), ["Alerts & Automation", "Low Stock"]);
});

test("old addresses land on the entry that replaced them", () => {
  assert.equal(activeLeafHref("/prescriptions", ""), "/rx-queue");
  assert.equal(activeLeafHref("/purchase", ""), "/purchase/grn");
  assert.equal(activeLeafHref("/purchase", "?tab=RETURN"), "/purchase?tab=RETURN");
});

test("an entry naming several grants opens for any one of them", () => {
  const issuer = new Set<PermissionKey>(["CAN_ISSUE_STOCK"]);
  const inventory = visibleGroups((key) => issuer.has(key)).find((group) => group.id === "inventory");
  assert.ok(inventory?.items.some((leaf) => leaf.href === "/inventory/adjustments"));
  assert.ok(!inventory?.items.some((leaf) => leaf.href === "/inventory/ledger"));
  const accountant = new Set<PermissionKey>(["CAN_VIEW_ACCOUNTING"]);
  const valuation = allLeaves().find((leaf) => leaf.href === "/inventory/valuation");
  assert.ok(valuation && leafAllowed(valuation, (key) => accountant.has(key)));
  assert.ok(valuation && !leafAllowed(valuation, () => false));
});

test("an item's history page sits under Products / Medicines", () => {
  assert.deepEqual(breadcrumbFor("/inventory/item", "?id=abc"), ["Master", "Products / Medicines"]);
});
