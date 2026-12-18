import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

import {
  hasTenantPermissionAndFeature,
} from "@/lib/tenant-permissions";
import { TEST_ACCESS } from "@/lib/__fixtures__/test-manifest";

/**
 * The most common defect in this module has one shape: a working engine that
 * nothing reaches.
 *
 * A report endpoint gets built, tested and merged, and then the only thing
 * missing is the twenty lines that put it on a screen — so it ships, passes
 * every test, and no one in the pharmacy ever sees it. Four of the reports on
 * this page were in exactly that state. These tests exist so the fifth cannot
 * be, by checking each tab is wired the whole way down rather than only
 * declared.
 */

const dir = import.meta.dirname;
const page = fs.readFileSync(
  path.join(dir, "PharmacyReportsPage.tsx"),
  "utf8",
);
const ui = fs.readFileSync(path.join(dir, "pharmacy-reports-ui.tsx"), "utf8");
const service = fs.readFileSync(
  path.join(dir, "..", "..", "..", "..", "services", "pharmacy.service.ts"),
  "utf8",
);

/** Every id in the `ReportView` union, read from the source itself. */
const declaredViews = (() => {
  const union = page.match(/type ReportView =([\s\S]*?);/);
  assert.ok(union, "ReportView union not found");
  const ids = [...union[1].matchAll(/"([a-z]+)"/g)].map((match) => match[1]);
  assert.ok(ids.length >= 14, `expected the full tab set, got ${ids.length}`);
  return ids;
})();

/**
 * The catch block of `load`, where a failed fetch clears the view it failed on.
 *
 * Isolated so the clear can be asserted without the pattern also matching the
 * load branch, which every view has by definition.
 */
const errorHandling = (() => {
  const from = page.indexOf("} catch (error) {");
  const to = page.indexOf("} finally {", from);
  assert.ok(from > -1 && to > from, "load()'s catch block not found");
  return page.slice(from, to);
})();

test("every declared report view has a tab, a fetch and something to render", () => {
  for (const view of declaredViews) {
    assert.match(
      page,
      new RegExp(`id: "${view}",\\s*\\n\\s*label: "`),
      `${view} is in the union but has no tab, so it can never be selected`,
    );
    // Two branches at minimum: one that loads it and one that draws it. A view
    // with only the render branch shows an empty state for ever.
    const branches = page.split(`view === "${view}"`).length - 1;
    assert.ok(
      branches >= 2,
      `${view} appears in only ${branches} branch(es); it needs a load and a render`,
    );
    /*
     * Searched inside the catch block alone.
     *
     * A pattern loose enough to accept both the one-line and the block form
     * of the clear is also loose enough to match the *load* branch, which
     * every view has — so the assertion would pass for a view that clears
     * nothing. Narrowing the haystack instead of the pattern keeps it honest.
     */
    assert.match(
      errorHandling,
      new RegExp(`view === "${view}"`),
      `${view} is not cleared on error, so a failed fetch leaves stale figures on screen`,
    );
  }
});

test("every report tab asks for permissions the plan gate can resolve", () => {
  const tabBlock = page.match(/const VIEW_TABS[\s\S]*?\n\];/);
  assert.ok(tabBlock, "VIEW_TABS not found");

  const slugs = [...tabBlock[0].matchAll(/"(tenant:[^"]+)"/g)].map(
    (match) => match[1],
  );
  assert.ok(slugs.length >= 20, `expected every tab's slugs, got ${slugs.length}`);

  for (const slug of new Set(slugs)) {
    // The gate has two halves and both must pass: holding the permission, and
    // the plan resolving a feature behind it. A `tenant:` slug with no feature
    // mapping fails the second half closed, so the tab is hidden from
    // everybody — including the owner — with no error raised anywhere. Eleven
    // pharmacy tabs were once dark for exactly this reason.
    assert.equal(
      hasTenantPermissionAndFeature(
        TEST_ACCESS,
        new Set([slug]),
        slug,
        // The fullest plan there is: refused here means refused to everyone,
        // whatever they subscribe to.
        new Set(TEST_ACCESS.allPlanFeatureSlugs),
      ),
      true,
      `${slug} resolves to no plan feature, so any tab needing it is invisible to every role`,
    );
  }
});

test("the four reports that had no screen now reach one", () => {
  const wiring: Array<[string, string, string]> = [
    ["margin", "buildMarginReport", "MarginReportTable"],
    ["ageing", "buildInventoryAgeingReport", "InventoryAgeingTable"],
    ["unclaimed", "buildUnclaimedWriteOffsReport", "UnclaimedWriteOffsTable"],
    ["refunds", "buildOutstandingRefundsReport", "OutstandingRefundsTable"],
  ];

  for (const [view, method, table] of wiring) {
    assert.ok(
      declaredViews.includes(view),
      `${view} is not a declared report view`,
    );
    assert.match(
      page,
      new RegExp(`pharmacyService\\.${method}\\(`),
      `${view} never calls ${method}, so the endpoint stays unreachable`,
    );
    assert.match(
      service,
      new RegExp(`async ${method}\\(`),
      `${method} is called but not defined on the service`,
    );
    assert.match(
      ui,
      new RegExp(`export function ${table}\\(`),
      `${table} is used by the page but not exported by the UI kit`,
    );
    assert.match(
      page,
      new RegExp(`<${table}`),
      `${table} exists but is never rendered`,
    );
  }
});

test("a refund can be recorded from the list of refunds owed", () => {
  // A list of people owed money is only useful beside the act of paying them.
  assert.match(page, /onRecordRefund=\{/);
  assert.match(page, /pharmacyService\.recordCreditNoteRefund\(/);
  assert.match(service, /async recordCreditNoteRefund\(/);
  // Settling a note in full has to remove it from the list, or the next reader
  // chases a refund that has already been handed over.
  assert.match(page, /setRefundTarget\(null\);\s*\n\s*\/\/[^\n]*\n\s*await load\(\);/);
});

test("the margin report never presents an unknown cost as profit", () => {
  // Lines dispensed from a batch with no recorded cost are excluded from the
  // margin rather than costed at zero. Excluding them silently flatters the
  // total just as much as zeroing them, so the reader has to be told.
  assert.match(ui, /report\.unpriced\.lineCount > 0 \? \(/);
  assert.match(ui, /\{report\.unpriced\.note\}/);
});

test("stock ageing distinguishes undated batches from new ones", () => {
  // A batch with no received date is not a batch received today, and rendering
  // its age as 0 would put the oldest stock in the newest bucket.
  assert.match(ui, /row\.ageDays === null \? "—"/);
  assert.match(ui, /\{report\.undated\.note\}/);
});
