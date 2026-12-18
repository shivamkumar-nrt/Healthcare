import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { TEST_MANIFEST_SOURCE } from "../../../../lib/__fixtures__/test-manifest.ts";

/**
 * A group you can enter but never navigate within.
 *
 * The POS group has two tabs — the counter and its settings — and the counter
 * is a full-screen till that renders no navigation at all. So clicking POS in
 * the group strip was a one-way trip: the till filled the window, the strip
 * that would have offered "POS Settings" was gone, and the settings screen
 * could only be reached by typing its URL.
 *
 * Confirmed in a browser against the live app before any of this was written:
 * `/pharmacy/pos` showed no nav buttons at all, while `/pharmacy/pos-settings`
 * loaded perfectly and showed both tabs. The page was never broken; only the
 * way to it was.
 */

const dir = import.meta.dirname;
const layout = fs.readFileSync(
  path.join(dir, "TenantDashboardLayout.tsx"),
  "utf8",
);
const pos = fs.readFileSync(path.join(dir, "PharmacyPOS.tsx"), "utf8");

/**
 * The tab declarations, from the tree as written.
 *
 * The module is dormant - pharmacy is the standalone terminal now - so nothing
 * below is reachable today. It is kept and pointed at the source because the
 * trap it describes is a property of the design, and would be waiting again
 * the day the module is revived.
 */
const posGroupTabs = (
  TEST_MANIFEST_SOURCE.modules.find((entry) => entry.id === "pharmacy")?.tabs ??
  []
)
  .filter((tab) => tab.group === "pos")
  .map((tab) => ({ id: tab.id, label: tab.label }));

test("the POS group still has more than one tab", () => {
  // If it ever drops to one, the reachability problem below changes shape and
  // this file should be re-thought rather than quietly kept passing.
  assert.ok(
    posGroupTabs.length >= 2,
    `expected the POS group to hold the counter and its settings, found ${posGroupTabs.length}`,
  );
  assert.ok(posGroupTabs.some((tab) => tab.id === "pos"));
  assert.ok(posGroupTabs.some((tab) => tab.id === "pos-settings"));
});

test("the group does not land on the screen that hides the navigation", () => {
  /*
   * Opening a group lands on its first tab, and the counter is a full-screen
   * till that renders no nav at all — so leading with it made entering the
   * group a one-way trip. Settings leads instead, and the till is reached
   * directly from the dashboard header, which is where somebody about to
   * serve a customer actually starts.
   */
  // Since 18-11-2026 a group is a heading in the module's hover menu and every
  // tab is picked directly, so nothing lands on a group any more; settings
  // still leads the group so the menu reads settings before the till.
  assert.match(layout, /onSelectTab=\{handleModuleTabSelect\}/);
  assert.equal(
    posGroupTabs[0]?.id,
    "pos-settings",
    "a full-screen page must not be a group's landing tab; it leaves nothing to navigate with",
  );
});

test("the counter is one click from the dashboard", () => {
  // The reason settings can lead the group at all: nobody has to walk through
  // it to reach the till.
  const dashboard = fs.readFileSync(
    path.join(dir, "..", "..", "features", "pharmacy", "PharmacyDashboardPage.tsx"),
    "utf8",
  );
  assert.match(dashboard, /label: "POS"/);
  assert.match(dashboard, /navigateTo\("\/pharmacy\/pos"\)/);
});

test("the counter offers a way to its own settings", () => {
  // Because nothing else can: the till renders no nav strip, so without this
  // the second tab of its own group is unreachable through the UI.
  assert.match(pos, /navigateTo\("\/pharmacy\/pos-settings"\)/);
  assert.match(pos, /aria-label="POS settings"/);
});

test("that way is gated on the same permission as the tab", () => {
  /*
   * A control that opens a screen the caller may not open is worse than no
   * control: it turns a missing feature into a permission error, which reads
   * as a broken product rather than a withheld one.
   */
  assert.match(pos, /"tenant:nav\.pharmacy\.pos-settings:read"/);
  assert.match(pos, /const canOpenPosSettings =/);
  assert.match(pos, /\{canOpenPosSettings \? \(/);
  // The tab it opens, and the permission the button checks, are the same one —
  // asserted against the manifest, which is where the tab is now declared.
  const tab = posGroupTabs.find((entry) => entry.id === "pos-settings");
  assert.ok(tab, "the POS Settings tab is gone from the navigation manifest");
  const declared = TEST_MANIFEST_SOURCE.modules
    .find((entry) => entry.id === "pharmacy")
    ?.tabs.find((entry) => entry.id === "pos-settings");
  assert.equal(declared?.permission, "tenant:nav.pharmacy.pos-settings:read");
});

test("the counter is still full-screen, and closing it still leaves", () => {
  // The fix must not have quietly turned the till into an ordinary page — a
  // counter with a nav strip is a counter somebody navigates away from
  // mid-bill.
  assert.match(pos, /flex h-screen w-full flex-col overflow-hidden/);
  assert.match(pos, /navigateTo\("\/pharmacy\/dashboard"\)/);
});
