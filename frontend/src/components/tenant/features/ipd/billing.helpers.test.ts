import assert from "node:assert/strict";
import test from "node:test";
import type { BillDetail, ChargeLine } from "../../../../services/ipd-billing.service.ts";
import { buildBillHtml, canReverse, describeBalance, escapeHtml, formatMoney, groupCharges, issueBillState } from "./billing.helpers.ts";

const line = (overrides: Partial<ChargeLine> = {}): ChargeLine => ({
  id: "c1",
  chargeType: "Lab",
  description: "CBC",
  qty: 1,
  rate: 450,
  gstPercent: 0,
  amount: 450,
  taxAmount: 0,
  total: 450,
  serviceDate: "2026-10-07",
  status: "Posted",
  billNumber: null,
  isReversal: false,
  isReversed: false,
  isManual: true,
  postedByName: "A",
  postedAt: "2026-10-07T10:00:00.000Z",
  note: null,
  ...overrides,
});

test("money reads in rupees with Indian grouping", () => {
  assert.equal(formatMoney(1234567), "₹12,34,567");
  assert.equal(formatMoney(1008.5), "₹1,008.50");
  assert.equal(formatMoney(-250), "-₹250");
  assert.equal(formatMoney(0), "₹0");
});

test("charges are grouped in bill order with a net per group", () => {
  const groups = groupCharges([
    line({ id: "1", chargeType: "Lab", total: 1008 }),
    line({ id: "2", chargeType: "Bed", total: 15000 }),
    line({ id: "3", chargeType: "Lab", total: -1008, isReversal: true }),
    line({ id: "4", chargeType: "DoctorVisit", total: 840 }),
  ]);
  assert.deepEqual(groups.map((g) => [g.type, g.total]), [["Bed", 15000], ["DoctorVisit", 840], ["Lab", 0]]);
});

test("balance reads as owed, in credit or clear", () => {
  assert.deepEqual(describeBalance({ balance: 1500 }), { text: "₹1,500 to pay", tone: "owed" });
  assert.deepEqual(describeBalance({ balance: -200 }), { text: "₹200 in credit", tone: "credit" });
  assert.deepEqual(describeBalance({ balance: 0 }), { text: "Nothing owed", tone: "clear" });
});

test("only a manual, unbilled, un-reversed charge can be reversed", () => {
  assert.equal(canReverse(line()), true);
  assert.equal(canReverse(line({ isManual: false })), false);
  assert.equal(canReverse(line({ isReversed: true })), false);
  assert.equal(canReverse(line({ isReversal: true })), false);
  assert.equal(canReverse(line({ status: "Billed" })), false);
});

test("typed text can never become markup", () => {
  assert.equal(escapeHtml(`<img src=x onerror="alert(1)"> & 'q'`), "&lt;img src=x onerror=&quot;alert(1)&quot;&gt; &amp; &#39;q&#39;");
  const bill = {
    id: "b",
    billNumber: "BILL-2026-000001",
    billType: "Final",
    periodFrom: "2026-10-07",
    periodTo: "2026-10-09",
    subtotal: 450,
    taxTotal: 0,
    discountAmount: 50,
    discountReason: "<b>staff</b>",
    discountApprovedByName: "Dir",
    netAmount: 400,
    paid: 0,
    due: 400,
    paymentStatus: "Unpaid",
    status: "Issued",
    issuedByName: "Acc",
    issuedAt: "2026-10-09T10:00:00.000Z",
    cancelReason: null,
    lines: [line({ description: "<script>alert(1)</script>" })],
    payments: [],
    patientName: "Ravi <Kumar>",
    patientUhid: "U1",
    admissionNumber: "ADM-1",
    ward: "NICU",
    bedNumber: "B1",
    admittedOn: "2026-10-07T04:00:00.000Z",
    dischargedOn: null,
    doctorName: "Dr A",
  } as BillDetail;
  const html = buildBillHtml(bill);
  assert.ok(!html.includes("<script>alert(1)</script>"));
  assert.ok(!html.includes("<b>staff</b>"));
  assert.ok(html.includes("Ravi &lt;Kumar&gt;"));
  assert.ok(html.includes("Final bill BILL-2026-000001"));
  assert.ok(html.includes("₹400"));
  assert.ok(!html.includes("closes the account"));
  const closing = buildBillHtml({ ...bill, lines: [], subtotal: 0, discountAmount: 0, netAmount: 0, due: 0 } as BillDetail);
  assert.ok(closing.includes("Every charge for this stay is on an earlier bill. This bill closes the account."));
});

test("a final bill can close the account at ₹0; an interim bill needs something new", () => {
  const allBilled = { unbilledTotal: 0, charges: [line({ status: "Billed" })] };
  const somethingNew = { unbilledTotal: 450, charges: [line({ status: "Posted" })] };
  assert.deepEqual(issueBillState(allBilled, false), { billType: "Interim", enabled: false, closingOnly: false });
  assert.deepEqual(issueBillState(somethingNew, false), { billType: "Interim", enabled: true, closingOnly: false });
  assert.deepEqual(issueBillState(allBilled, true), { billType: "Final", enabled: true, closingOnly: true });
  assert.deepEqual(issueBillState(somethingNew, true), { billType: "Final", enabled: true, closingOnly: false });
});
