import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

/**
 * Two gaps in vendor payments, both of the same shape.
 *
 * Settling a purchase return was already possible and was its own event, with
 * nothing joining it to paying the bill — so a clinic that returned expired
 * stock worth ten thousand and then paid the bill in full held two records
 * that each looked right against a ledger that was out by ten thousand.
 *
 * And the ageing report answered "how late am I", which is the supplier's
 * question. Nothing answered the clinic's: what falls due this week, to whom,
 * and how much has to be in the account.
 */

const dir = import.meta.dirname;
const read = (...parts: string[]) =>
  fs.readFileSync(path.join(dir, ...parts), "utf8");

const page = read("PayablesPage.tsx");
const ui = read("pharmacy-payables-ui.tsx");
const service = read("..", "..", "..", "..", "services", "pharmacy.service.ts");

test("a debit note can be set off while paying, on the same form", () => {
  // A list of credits on another screen is what created the gap in the first
  // place; the set-off has to be where the cheque is decided.
  assert.match(ui, /openCredits/);
  assert.match(ui, /Set off debit notes/);
  assert.match(ui, /debitNotes: debitNotes\.length \? debitNotes : undefined/);
  assert.match(service, /debitNotes\?: Array<\{ purchaseReturnId: string; amount: number \}>/);
});

test("cash and credit stay two different numbers", () => {
  // `amount` is what left the bank. A payment that reports money which never
  // moved is a bank reconciliation nobody can finish.
  assert.match(ui, /const settleable =/);
  assert.match(ui, /const creditApplied = debitNotes\.reduce/);
  assert.match(ui, /overAllocated = manual && allocatedTotal > settleable/);
});

test("a credit cannot be applied for more than is left on it", () => {
  assert.match(ui, /const overCredited = openCredits\.some/);
  assert.match(ui, /applied > note\.outstandingAmount/);
  assert.match(ui, /amountValid && !overAllocated && !overCredited/);
});

test("only this supplier's credits are offered", () => {
  // A credit from one distributor cannot pay another's bill, however
  // convenient that would be for the person keying it.
  assert.match(page, /note\.supplierId === payingSupplier\.supplierId/);
});

test("a debit note's remaining value is visible to the client at all", () => {
  // The API has always sent this; the client type never carried it, so the one
  // number that says whether a claim is still worth anything was invisible.
  assert.match(service, /settledAmount\?: number;/);
  assert.match(page, /note\.totalAmount - \(note\.settledAmount \?\? 0\)/);
});

test("the forward-looking payment plan is reachable", () => {
  assert.match(page, /\["plan", "Payment plan"\]/);
  assert.match(page, /pharmacyService\.buildSupplierDueSchedule\(/);
  assert.match(service, /async buildSupplierDueSchedule\(/);
  assert.match(ui, /export function DueScheduleTable\(/);
  assert.match(page, /<DueScheduleTable/);
});

test("changing the horizon actually rebuilds the plan", () => {
  // Without the dependency the selector moves and the figures do not, which
  // reads as "nothing falls due" rather than "the screen did not reload".
  assert.match(page, /\}, \[dateFrom, dateTo, horizonDays, statusFilter, supplierFilter, view\]\);/);
});

test("the plan nets credit and never asks for negative cash", () => {
  // Credit worth more than the bills does not turn into money coming back.
  assert.match(ui, /row\.cashRequired/);
  assert.match(ui, /availableCredit > 0/);
  assert.match(service, /cashRequired: number;/);
});

/**
 * The document the whole chain hangs off, which nothing could create.
 *
 * `createSupplierBill` existed on the service and on the server, and no screen
 * had ever called it. So the bill list, the ageing, the statement, the payment
 * plan and the payment dialog were all built, all reachable, and all
 * permanently empty — a clinic could see what it owed, plan what to pay and
 * record a payment, against bills it had no way to enter. Every zero on those
 * screens was truthful and none of them was the real answer.
 */
test("a supplier bill can actually be entered", () => {
  assert.match(page, /pharmacyService\.createSupplierBill\(/);
  // Word-boundaried: a prefix match would pass for <RecordBillDialogXX.
  assert.match(page, /<RecordBillDialog\b/);
  assert.match(page, /label: "Record bill"/);
  assert.match(ui, /export function RecordBillDialog\(/);
  assert.match(service, /async createSupplierBill\(/);
});

test("the bill total is computed, never typed", () => {
  // A form that accepts a typed total will eventually be given one that does
  // not match its own parts, and the supplier ledger inherits the difference.
  assert.match(ui, /const total =/);
  assert.match(ui, /Goods \{formatInr\(goods\)\} \+ tax/);
  assert.doesNotMatch(ui, /totalAmount: num\(/);
});

test("a bill cannot carry both tax splits, or fall due before it is raised", () => {
  // IGST beside CGST+SGST is not a rounding problem — it is a bill keyed into
  // the wrong boxes, and it would flow straight into the GST return.
  assert.match(ui, /const taxSplitWrong =/);
  assert.match(ui, /const dateOrderWrong =/);
  assert.match(ui, /!taxSplitWrong &&/);
  assert.match(ui, /!dateOrderWrong &&/);
});

/**
 * The join that was never made: goods in, no bill.
 *
 * A payable is born when stock is received, not when somebody remembers to key
 * the invoice — and nothing connected the two. A clinic could take in lakhs of
 * rupees of stock while its ageing, its statement and its payment plan all
 * read zero. Every figure truthful; the answer to "what do we owe" completely
 * wrong, and no screen able to say why.
 */
test("deliveries with no bill are surfaced on the payables screen", () => {
  assert.match(page, /pharmacyService\.findUnbilledReceipts\(\)/);
  assert.match(service, /async findUnbilledReceipts\(/);
  // Whitespace-tolerant: this phrase sits inside JSX, so a later edit that
  // reflows the line must not read as the warning having been deleted.
  assert.match(page, /not\s+on\s+any\s+bill/);
  // The button that turns the warning into the missing document.
  assert.match(page, /Enter bill/);
  assert.match(page, /setBillFrom\(row\)/);
});

test("the bill is never generated from our own paperwork", () => {
  /*
   * Only what a delivery can honestly supply is carried across: who it came
   * from, when, and the invoice number if one was captured. The money stays
   * blank — what was received and what was billed are different figures, and
   * prefilling the value is how a receipt total quietly becomes a bill nobody
   * checked against the paper.
   */
  assert.match(page, /prefillInvoiceNo=\{billFrom\?\.supplierInvoiceNo \?\? ""\}/);
  assert.doesNotMatch(page, /prefillSubtotal|prefillValue|subtotal: billFrom/);
});

test("a delivery leaves the strip once its bill exists", () => {
  // Otherwise the warning outlives the thing it was warning about, and people
  // stop reading it.
  assert.match(page, /await Promise\.all\(\[load\(\), loadUnbilled\(\)\]\)/);
});
