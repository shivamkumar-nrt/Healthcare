import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";

const featureRoot = import.meta.dirname;
const srcRoot = path.resolve(featureRoot, "../../../..");

const read = (relative: string) =>
  fs.readFileSync(path.join(srcRoot, relative), "utf8");

const page = (name: string) =>
  read(`components/tenant/features/pharmacy/${name}.tsx`);

const route = (slug: string) =>
  read(`app/(tenant)/tenant/(dashboard)/pharmacy/${slug}/page.tsx`);

const pharmacyService = read("services/pharmacy.service.ts");
const apiConfig = read("config/api.ts");
const navPermissions = read(
  "../../backend/src/common/constants/permissions/navigation.permissions.ts",
);

/**
 * These screens all had a complete backend and no way in — the audit's largest
 * remaining cluster. The tests below are structural: they pin that each screen
 * exists, is routed, is reachable through navigation, and carries the rule
 * that made it worth building rather than just listing rows.
 */
const SCREENS: Array<{
  component: string;
  slug: string;
  navTab: string;
  title: string;
}> = [
  {
    component: "TaxMasterPage",
    slug: "tax-master",
    navTab: "tax-master",
    title: "Tax Master",
  },
  {
    component: "StockTakePage",
    slug: "stock-take",
    navTab: "stock-take",
    title: "Stock Take",
  },
  {
    component: "OpenVialsPage",
    slug: "vials",
    navTab: "vials",
    title: "Open Vials",
  },
  {
    component: "RefillsPage",
    slug: "refills",
    navTab: "refills",
    title: "Refills",
  },
  {
    component: "CompliancePage",
    slug: "compliance",
    navTab: "compliance",
    title: "Compliance",
  },
  {
    component: "PurchaseReturnsPage",
    slug: "purchase-returns",
    navTab: "purchase-returns",
    title: "Purchase Returns",
  },
  {
    component: "ReorderSuggestionsPage",
    slug: "reorder",
    navTab: "reorder",
    title: "Reorder Suggestions",
  },
  {
    component: "TallyLedgerMapPage",
    slug: "tally-ledger-map",
    navTab: "tally-ledger-map",
    title: "Tally Ledger Map",
  },
  {
    component: "SubstitutionsPage",
    slug: "substitutions",
    navTab: "substitutions",
    title: "Substitutions",
  },
  {
    component: "ReservationsPage",
    slug: "reservations",
    navTab: "reservations",
    title: "Reservations",
  },
  {
    component: "GoodsReceiptsPage",
    slug: "goods-receipts",
    navTab: "goods-receipts",
    title: "GRN Register",
  },
];

describe("every new pharmacy screen is wired end to end", () => {
  for (const screen of SCREENS) {
    test(`${screen.title} is routed and reachable`, () => {
      const source = page(screen.component);
      const routeSource = route(screen.slug);

      assert.match(source, new RegExp(`export function ${screen.component}\\(`));
      assert.match(routeSource, new RegExp(`<${screen.component} />`));
      // A page nobody can navigate to is a page nobody uses.
      assert.match(
        navPermissions,
        new RegExp(`tabId: '${screen.navTab}'`),
        `${screen.title} needs a navigation entry`,
      );
    });

    test(`${screen.title} follows the module's page shell`, () => {
      const source = page(screen.component);
      assert.match(source, /<PageHeader/);
      assert.match(source, /breadcrumbs=\{\[/);
      assert.match(source, /isPinned=\{isHeaderPinned\}/);
    });
  }
});

describe("the rules each screen exists to carry", () => {
  // §3.2: a distributor's free issue is not a discount. It arrives as stock,
  // it expires like stock, and it must never be paid for — so one "quantity"
  // column would either overstate the bill or lose the units.
  test("the GRN register keeps charged and free quantities apart", () => {
    const source = page("GoodsReceiptsPage");
    assert.match(source, /chargedQty/);
    assert.match(source, /freeQty/);
    assert.match(source, /free units are counted separately|Free units are counted separately/i);
  });

  // Payables answers what is owed; this answers what arrived. A delivery with
  // no distributor bill number will never match a supplier statement, and it
  // is only cheap to fix while somebody still remembers the delivery.
  test("the GRN register names deliveries with no supplier bill", () => {
    const source = page("GoodsReceiptsPage");
    assert.match(source, /no bill number/);
    assert.match(source, /const unbilled/);
  });

  // The API caps the register, and totals computed over a truncated list are
  // partial. Saying so beats a figure that reads as complete.
  test("the GRN register says when the list was cut short", () => {
    const source = page("GoodsReceiptsPage");
    assert.match(source, /register\?\.truncated/);
    assert.match(source, /registerBeginsOn/);
  });

  // A blank "new GRN" form invites a delivery that no order and no invoice
  // backs. Receipts are recorded against the order they settle, or imported.
  test("the GRN register offers no blank create form", () => {
    const source = page("GoodsReceiptsPage");
    assert.ok(
      !/createGoodsReceipt\(/.test(source),
      "the register must not raise deliveries of its own",
    );
    // The reasoning is written down next to the absence, because a missing
    // button is indistinguishable from an oversight six months later.
    assert.match(source, /There is no "new GRN" button/);
  });

  // §2.3: changing a rate in place would silently re-price every invoice
  // already raised under the old one.
  test("tax master adds a superseding rate rather than editing in place", () => {
    const source = page("TaxMasterPage");
    assert.match(source, /createTaxRate\(/);
    assert.match(source, /A rate is never edited in place/);
    // The only mutation on an existing row is retire/restore, never the rate.
    assert.match(source, /updateTaxRate\(rate\.id, \{ isActive: !rate\.isActive \}\)/);
  });

  // §3.4: a line nobody reached and a line counted as empty must not look the
  // same, or approving the sheet writes off stock that is on the shelf.
  test("stock take never treats an uncounted line as a zero", () => {
    const source = page("StockTakePage");
    assert.match(source, /\.filter\(\(\[, value\]\) => value\.countedQty\.trim\(\) !== ""\)/);
    assert.match(source, /A blank count is not a zero/);
  });

  test("stock take keeps counting and posting as separate acts", () => {
    const source = page("StockTakePage");
    assert.match(source, /submit/);
    assert.match(source, /approveStockTake\(/);
  });

  // §5.5: the printed batch expiry is not the rule once a vial is pierced.
  test("open vials lead with the beyond-use date, soonest first", () => {
    const source = page("OpenVialsPage");
    assert.match(source, /beyondUseDate/);
    assert.match(source, /a\.beyondUseDate\.localeCompare\(b\.beyondUseDate\)/);
    assert.match(source, /discardVial\(/);
  });

  // §5.3: due and entitled are two questions, and a worklist that runs them
  // together keeps refilling prescriptions nobody renewed.
  test("refills keep due and blocked apart", () => {
    const source = page("RefillsPage");
    assert.match(source, /worklist\.due/);
    assert.match(source, /worklist\.blocked/);
    assert.match(source, /review appointment/i);
  });

  // §12: a sales-only recall misses whatever a therapy room used.
  test("recall lists internal consumption alongside sales", () => {
    const source = page("CompliancePage");
    assert.match(source, /trace\.patients/);
    assert.match(source, /trace\.internalUse/);
    assert.match(source, /summary\.stillOnHand/);
  });

  // §3.1: a return to a distributor is a tax document, so the register has to
  // show the note number, the FY series and the tax split — not just a value.
  test("purchase returns read as debit notes", () => {
    const source = page("PurchaseReturnsPage");
    assert.match(source, /noteNumber/);
    assert.match(source, /financialYear/);
    assert.match(source, /taxableValue/);
    assert.match(source, /settlePurchaseReturn\(/);
  });

  // §3.1: the reorder level says *when*, the velocity says *how much*.
  test("reorder suggestions are driven by cover, not just the threshold", () => {
    const source = page("ReorderSuggestionsPage");
    assert.match(source, /daysOfCover/);
    assert.match(source, /dailyVelocity/);
    assert.match(source, /coverDays/);
    assert.match(source, /createPurchaseOrdersFromSuggestions\(/);
  });

  // A list that reloads under a half-made selection would raise orders for
  // items the buyer never ticked.
  test("reorder clears the selection when the list reloads", () => {
    const source = page("ReorderSuggestionsPage");
    // Both inside the same loader, in that order. Asserted by position
    // rather than by counting the lines between them: what matters is that
    // a reload cannot leave a stale tick behind, not how much else the
    // loader does on the way.
    const setsList = source.indexOf("setSuggestions(result.suggestions");
    const clearsSelection = source.indexOf("setSelected(new Set())");
    assert.notEqual(setsList, -1, "the loader no longer fills the list");
    assert.notEqual(
      clearsSelection,
      -1,
      "the loader no longer clears the tick",
    );
    assert.ok(
      clearsSelection > setsList,
      "the selection must be cleared as part of the same reload",
    );
  });

  // §9: the rate list is data, so a Council change must not need a release.
  test("the Tally map edits rate-wise ledgers as a list, not fixed boxes", () => {
    const source = page("TallyLedgerMapPage");
    assert.match(source, /salesByRate/);
    assert.match(source, /Object\.entries\(salesByRate\)/);
    assert.doesNotMatch(source, /salesByRate\["5"\]|salesByRate\.5\b/);
  });

  // §5.2 approves a *pair*, not a salt: two products sharing a composition can
  // differ in strength or release profile, so the form asks for two specific
  // medicines rather than inferring equivalence from text.
  test("substitutions are approved as an explicit pair", () => {
    const source = page("SubstitutionsPage");
    assert.match(source, /prescribedMedicineId/);
    assert.match(source, /substituteMedicineId/);
    assert.match(source, /cannot be a substitute for itself/i);
    // No salt matching: the screen must never *read* a composition to decide
    // equivalence. Anchored on property access rather than the word, since the
    // file's own comment explains why it does not do this.
    assert.doesNotMatch(source, /\.composition\b|\.genericName\b/);
  });

  // One-way is the default because accepting a generic where a brand was
  // written is not the same decision as the reverse.
  test("both-directions is a deliberate tick, not the default", () => {
    const source = page("SubstitutionsPage");
    assert.match(source, /useState\(false\)/);
    assert.match(source, /Off by default/);
    assert.match(source, /isBidirectional/);
  });

  // Withdrawn rather than deleted: a dispense made under an approval that has
  // since been revoked still has to be explicable.
  test("withdrawing keeps the record", () => {
    const source = page("SubstitutionsPage");
    assert.match(source, /withdrawSubstitution\(/);
    assert.match(source, /Past dispenses stay on record/);
    assert.match(source, /Include withdrawn/);
  });

  // §12's one-click recall. This reaches real phones and cannot be unsent, so
  // it is confirmed first — and the unreachable are named, not counted.
  test("recall can message everyone it traced, and says who it missed", () => {
    const source = page("CompliancePage");
    assert.match(source, /notifyRecall\(/);
    assert.match(source, /window\.confirm\(/);
    assert.match(source, /notifyResult\.unreachable\.map\(/);
    assert.match(source, /telephone them/i);
  });

  test("the H1 register can be handed over, not just read", () => {
    const source = page("CompliancePage");
    assert.match(source, /Export CSV/);
    assert.match(source, /function toCsv\(/);
    // Quoting matters: a patient name with a comma would otherwise shift every
    // column after it.
    assert.match(source, /replace\(\/"\/g, '""'\)/);
  });

  // §7.2: a hold that outlives its deadline is stock quietly written off, so
  // the deadline is a column rather than a detail behind a click.
  test("reservations show how long is left, not just when it started", () => {
    const source = page("ReservationsPage");
    assert.match(source, /describeRemaining/);
    assert.match(source, /Hold expires/);
  });

  // Releasing is the one action that takes back something a patient was
  // promised. Without a reason it cannot be told from a mistake later.
  test("releasing held stock demands a reason", () => {
    const source = page("ReservationsPage");
    assert.match(source, /Say why the stock is going back on the shelf/);
  });

  // A patient who has already paid has a stronger claim on the stock, not a
  // weaker one, so Paid keeps holding it.
  test("a paid reservation still holds its stock", () => {
    const source = page("ReservationsPage");
    assert.match(source, /status === "Held" \|\| row\.status === "Paid"/);
  });
});

describe("the API surface the screens read", () => {
  test("each screen's endpoints are declared", () => {
    for (const key of [
      "TaxRates",
      "HsnAudit",
      "StockTakes",
      "StockTakeCounts",
      "StockTakeApprove",
      "Vials",
      "VialDiscard",
      "VialSweepExpired",
      "RefillWorklist",
      "H1Register",
      "RecallTrace",
      "RecallNotify",
      "PurchaseReturns",
      "ReorderSuggestions",
      "TallyLedgerMap",
      "Substitutions",
      "SubstituteOptions",
      "Reservations",
      "ReservationPaymentLink",
      "ReservationCollect",
      "ReservationRelease",
    ]) {
      assert.match(apiConfig, new RegExp(`${key}:`), `${key} endpoint missing`);
    }
  });

  test("each screen's service method exists", () => {
    for (const method of [
      "listTaxRates",
      "createTaxRate",
      "updateTaxRate",
      "auditHsnRates",
      "listStockTakes",
      "getStockTake",
      "createStockTake",
      "updateStockTakeCounts",
      "approveStockTake",
      "listOpenVials",
      "discardVial",
      "sweepExpiredVials",
      "getRefillWorklist",
      "listH1Register",
      "traceRecall",
      "notifyRecall",
      "listPurchaseReturns",
      "settlePurchaseReturn",
      "getReorderSuggestions",
      "createPurchaseOrdersFromSuggestions",
      "getTallyLedgerMap",
      "updateTallyLedgerMap",
      "listSubstitutions",
      "listSubstituteOptions",
      "listStockReservations",
      "createStockReservation",
      "createReservationPaymentLink",
      "markReservationPaid",
      "collectStockReservation",
      "releaseStockReservation",
      "createSubstitution",
      "withdrawSubstitution",
    ]) {
      assert.match(
        pharmacyService,
        new RegExp(`async ${method}\\(`),
        `${method} missing from the service`,
      );
    }
  });
});

/**
 * The two §3 gaps, finished on the screen rather than only in the API.
 *
 * Both were built server-side and shown nowhere — which is the same defect
 * this module keeps producing, and the reason each one is asserted here
 * against the component that has to render it.
 */
describe("company-wise stock and overstock reach a screen", () => {
  // `medicines/facets` has been counting manufacturers all along and nothing
  // read them, while the list endpoint would not accept the filter.
  test("the item list offers a company filter from real data", () => {
    const source = page("MedicineListPage");
    assert.match(source, /manufacturerFilter/);
    assert.match(source, /All Companies/);
    assert.match(source, /listMedicineFacets\(\)/);
  });

  test("a company that cannot be loaded leaves the list usable", () => {
    const source = page("MedicineListPage");
    assert.match(source, /setManufacturerOptions\(\[\]\)/);
  });

  // Somebody choosing what to buy is exactly who needs to be told they already
  // hold three times the ceiling of something else.
  test("the reorder screen shows what is already over its ceiling", () => {
    const source = page("ReorderSuggestionsPage");
    assert.match(source, /setOverstocked\(result\.overstocked/);
    assert.match(source, /above their maximum/);
  });

  // "Never" is a different answer from "a very long time", and it is the one
  // that needs a decision.
  test("overstock that is not selling says so rather than showing a number", () => {
    const source = page("ReorderSuggestionsPage");
    assert.match(source, /excessDaysOfCover === null/);
    assert.match(source, /"not selling"/);
  });
});
