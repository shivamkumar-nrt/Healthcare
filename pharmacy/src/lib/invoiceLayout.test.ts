import assert from "node:assert/strict";
import test from "node:test";

import {
  amountInWords,
  buildInvoicePrintModel,
  gstSummaryByRate,
  hsnSummaryRows,
  invoiceColumns,
  lineQtyText,
  packQtyText,
  totalQtyText,
  packParts,
  pageRule,
  plain2,
  PAPER,
  spreadLine,
  summaryTotal,
  THERMAL_LINE_CHARS,
  thermalItemLines,
  toReceiptFormat,
  truncateText,
  wrapText,
  type InvoiceLineJson,
  invoiceTitle,
  paymentModeRows,
  showsRateColumn,
  taxAddedOnTop,
  paymentSummary,
  gstStatementLines,
  modernColumns,
  retailColumns,
  tintHex,
  templateHasHsnSummary,
  toInvoiceTemplate,
  toShowHsnSummary,
  upiPayUri,
  sampleInvoiceJson,
} from "./invoiceLayout";

/**
 * The counter's printed GST bill.
 *
 * The receipt used to print Item/Qty/Rate/Amount and one GST figure, so the
 * rate-wise tax and the HSN a GST bill has to show were nowhere on it; and it
 * printed 80 mm whatever paper Settings named. These pin the sums, the words
 * and the layout arithmetic the three paper sizes are drawn from.
 */

const line = (overrides: InvoiceLineJson = {}): InvoiceLineJson => ({
  serial: 1,
  medicineName: "Daivobet Ointment 50mcg + 0.5mg per g",
  packSize: "30 g",
  batchNo: "DVB26B591",
  expiryDate: "2027-08-06",
  hsnCode: "3004",
  qty: 1,
  mrp: 700,
  rate: 658,
  discountAmount: 0,
  taxableValue: 658,
  gstPercent: 12,
  cgstAmount: 39.48,
  sgstAmount: 39.48,
  igstAmount: 0,
  cessAmount: 0,
  totalAmount: 736.96,
  ...overrides,
});

const sample = {
  invoiceNumber: "INV/2026-27/000010",
  code: "PSL-000020",
  invoiceDate: "2026-09-18",
  issuedAt: "2026-09-18T06:12:00Z",
  supplier: {
    legalName: "Twacha Skin Care Pvt Ltd",
    tradeName: "Twacha Pharmacy",
    gstin: "07AABCT1234F1Z5",
    stateCode: "07",
    address: "Plot 3, Hauz Khas, New Delhi, 110016",
    drugLicenses: ["DL-20B-123456", "", "DL-21B-123456"],
  },
  buyer: { name: "Rahul Sharma", mobile: "9810234501", placeOfSupplyStateCode: null },
  prescriber: { name: "Dr. Mehta", registrationNo: "DMC-1234" },
  lines: [
    line({ serial: 1 }),
    // Numerics as Postgres sends them.
    line({
      serial: 2,
      medicineName: "Cetirizine 10mg Tablet",
      packSize: null,
      hsnCode: "3004",
      gstPercent: "5",
      qty: "2",
      rate: "50.00",
      mrp: "50.00",
      discountAmount: "5.00",
      taxableValue: "95.00",
      cgstAmount: "2.38",
      sgstAmount: "2.37",
      totalAmount: "99.75",
    }),
    line({
      serial: 3,
      medicineName: "Sunscreen SPF 50",
      hsnCode: "3304",
      gstPercent: 18,
      qty: 1,
      rate: 400,
      taxableValue: 400,
      cgstAmount: 36,
      sgstAmount: 36,
      totalAmount: 472,
    }),
  ],
  totals: {
    grossAmount: "1158.00",
    discountAmount: "5.00",
    taxableValue: "1153.00",
    cgstAmount: "77.86",
    sgstAmount: "77.85",
    igstAmount: "0",
    cessAmount: "0",
    taxAmount: "155.71",
    roundOffAmount: "0.29",
    invoiceTotal: "1309.00",
  },
  payment: { method: "Cash", paidAmount: "1309", dueAmount: "0", status: "Paid" },
  isInterState: false,
};

const close = (actual: number, expected: number) =>
  assert.ok(Math.abs(actual - expected) < 0.005, `${actual} != ${expected}`);

test("the GST and HSN summaries add up to the lines they summarise", () => {
  const model = buildInvoicePrintModel(sample);
  assert.equal(model.lines.length, 3);
  // Strings arrived; numbers came out.
  assert.equal(model.lines[1].qty, 2);
  assert.equal(model.lines[1].gstPercent, 5);

  assert.deepEqual(
    model.gstSummary.map((row) => row.ratePercent),
    [5, 12, 18],
  );
  for (const summary of [model.gstSummary, model.hsnSummary]) {
    const total = summaryTotal(summary);
    close(total.taxable, model.lines.reduce((s, l) => s + l.taxable, 0));
    close(total.cgst, model.lines.reduce((s, l) => s + l.cgst, 0));
    close(total.sgst, model.lines.reduce((s, l) => s + l.sgst, 0));
    close(total.totalTax, model.lines.reduce((s, l) => s + l.cgst + l.sgst + l.igst + l.cess, 0));
  }
  const twelve = model.gstSummary.find((row) => row.ratePercent === 12)!;
  assert.deepEqual(twelve, {
    ratePercent: 12,
    taxable: 658,
    cgst: 39.48,
    sgst: 39.48,
    igst: 0,
    cess: 0,
    totalTax: 78.96,
  });

  // Computed here (the sample sent none): one row per HSN and rate.
  assert.deepEqual(
    model.hsnSummary.map((row) => [row.hsnCode, row.ratePercent, row.qty]),
    [
      ["3004", 5, 2],
      ["3004", 12, 1],
      ["3304", 18, 1],
    ],
  );
});

test("the invoice's own HSN summary is used when it sends one", () => {
  const rows = hsnSummaryRows(
    [
      {
        hsnCode: "3004",
        ratePercent: "12",
        qty: "3",
        taxableValue: "300.10",
        cgst: "18.01",
        sgst: "18.01",
        igst: "0",
        cessAmount: "0",
        totalAmount: "336.12",
      },
      { hsnCode: "UNCLASSIFIED", ratePercent: 0, qty: 1, taxableValue: 10, cgst: 0, sgst: 0, igst: 0 },
    ],
    [],
  );
  assert.equal(rows.length, 2);
  assert.equal(rows[0].taxable, 300.1);
  assert.equal(rows[0].totalTax, 36.02);
  // The backend's placeholder prints as a blank HSN, like any other missing one.
  assert.equal(rows[1].hsnCode, null);
});

test("an inter-state bill carries IGST, not CGST and SGST", () => {
  const model = buildInvoicePrintModel({
    ...sample,
    isInterState: true,
    lines: [
      line({ cgstAmount: 0, sgstAmount: 0, igstAmount: 78.96 }),
      line({ serial: 2, gstPercent: 5, taxableValue: 100, cgstAmount: 0, sgstAmount: 0, igstAmount: 5, totalAmount: 105 }),
    ],
    totals: null,
  });
  assert.equal(model.isInterState, true);
  assert.deepEqual(
    model.gstSummary.map((row) => [row.ratePercent, row.cgst, row.sgst, row.igst, row.totalTax]),
    [
      [5, 0, 0, 5, 5],
      [12, 0, 0, 78.96, 78.96],
    ],
  );
  // No stored totals: the line sums stand in.
  assert.equal(model.totals.igst, 83.96);
  assert.equal(model.totals.cgst, 0);
  assert.equal(model.totals.net, 841.96);

  // The tax split is a summary, never a per-row column, on either supply.
  const a4 = invoiceColumns("A4", { isInterState: true }).map((c) => c.key);
  assert.ok(!a4.some((key) => ["igst", "cgst", "sgst", "taxable"].includes(key)));
});

test("stored totals win over the line sums, round-off and all", () => {
  const model = buildInvoicePrintModel(sample);
  assert.equal(model.totals.net, 1309);
  assert.equal(model.totals.roundOff, 0.29);
  assert.equal(model.totals.gross, 1158);
  assert.equal(model.totals.itemCount, 3);
  assert.equal(model.totals.unitCount, 4);
  assert.equal(model.amountInWords, "Rupees One Thousand Three Hundred Nine Only");
});

test("the header reads from the GST profile, and survives an empty payload", () => {
  const model = buildInvoicePrintModel(sample);
  assert.equal(model.reference, "INV/2026-27/000010");
  assert.equal(model.invoiceDate, "18/09/2026");
  assert.equal(model.seller.name, "Twacha Pharmacy");
  assert.equal(model.seller.legalName, "Twacha Skin Care Pvt Ltd");
  assert.deepEqual(model.seller.drugLicences, ["DL-20B-123456", "DL-21B-123456"]);
  assert.equal(model.placeOfSupply, "07-Delhi");
  assert.equal(model.doctor, "Dr. Mehta (Reg. DMC-1234)");
  assert.equal(model.lines[0].expiry, "08/27");
  assert.equal(model.lines[0].packSize, "30 g");

  const empty = buildInvoicePrintModel(null, { fallbackSellerName: "Twacha Clinic" });
  assert.equal(empty.seller.name, "Twacha Clinic");
  assert.equal(empty.buyer.name, "Walk-in customer");
  assert.deepEqual(empty.lines, []);
  assert.equal(empty.amountInWords, "Rupees Zero Only");
});

test("amounts are spelled out in lakh and crore, rupees and paise", () => {
  assert.equal(amountInWords(0), "Rupees Zero Only");
  assert.equal(amountInWords(5), "Rupees Five Only");
  assert.equal(amountInWords(19), "Rupees Nineteen Only");
  assert.equal(amountInWords(100), "Rupees One Hundred Only");
  assert.equal(amountInWords(162.4), "Rupees One Hundred Sixty Two and Forty Paise Only");
  assert.equal(amountInWords(100000), "Rupees One Lakh Only");
  assert.equal(
    amountInWords(12345678.9),
    "Rupees One Crore Twenty Three Lakh Forty Five Thousand Six Hundred Seventy Eight and Ninety Paise Only",
  );
  assert.equal(amountInWords("1000000000"), "Rupees One Hundred Crore Only");
  assert.equal(amountInWords("737.00"), "Rupees Seven Hundred Thirty Seven Only");
});

test("paise are rounded half-up before they are spelled", () => {
  // 1.005 is 1.00499… in binary; it is still a rupee and one paisa on a bill.
  assert.equal(amountInWords(1.005), "Rupees One and One Paise Only");
  // Rounding carries into the rupees rather than printing a hundred paise.
  assert.equal(amountInWords(99.999), "Rupees One Hundred Only");
  assert.equal(amountInWords(0.5), "Fifty Paise Only");
  assert.equal(amountInWords(10.994), "Rupees Ten and Ninety Nine Paise Only");
});

test("each sheet's item table is exactly its printable width", () => {
  for (const format of ["A4", "A5"] as const) {
    for (const isInterState of [false, true]) {
      const columns = invoiceColumns(format, { isInterState });
      const total = columns.reduce((s, c) => s + c.widthMm, 0);
      assert.ok(Math.abs(total - PAPER[format].contentWidthMm) < 1e-9, `${format} ${total}`);
      const product = columns.find((c) => c.key === "product")!;
      // The name gets a real share of the row, not the leftovers.
      assert.ok(product.widthMm >= (format === "A4" ? 35 : 28), `${format} product ${product.widthMm}mm`);
    }
  }
  // MRP x Qty - Disc = Net Amount: no taxable or CGST/SGST columns, which read
  // as tax added on top of an MRP that already holds it.
  const a4 = invoiceColumns("A4", { isInterState: false }).map((c) => c.key);
  assert.deepEqual(a4, [
    "serial", "product", "pack", "hsn", "batch", "expiry", "qty", "mrp",
    "discount", "gstPercent", "amount",
  ]);
  assert.equal(invoiceColumns("A4", { isInterState: false }).at(-1)?.label, "Net Amount");
  // Rate only when a line went below its MRP, so the row still adds up.
  const withRate = invoiceColumns("A4", { isInterState: false, showRate: true });
  assert.ok(withRate.some((c) => c.key === "rate"));
  assert.ok(Math.abs(withRate.reduce((s, c) => s + c.widthMm, 0) - PAPER.A4.contentWidthMm) < 1e-9);
  const a5 = invoiceColumns("A5", { isInterState: false, taxLabel: "GST" }).map((c) => c.key);
  assert.ok(!a5.some((key) => ["cgst", "sgst", "taxable", "gstAmount", "rate"].includes(key)));
  // An 8-digit HSN fits its column.
  const hsn = invoiceColumns("A4", { isInterState: false }).find((c) => c.key === "hsn");
  assert.ok((hsn?.widthMm ?? 0) >= 14);
});

test("a Rate column appears only for a line sold below its MRP", () => {
  assert.equal(showsRateColumn([{ mrp: 789, rate: 789 }, { mrp: 466, rate: 466 }]), false);
  assert.equal(showsRateColumn([{ mrp: 180, rate: 170 }]), true);
  // No MRP on the item: nothing to compare against.
  assert.equal(showsRateColumn([{ mrp: 0, rate: 50 }]), false);
});

test("tax rows show in the totals only when GST was added on top", () => {
  const totals = { gross: 2404, discount: 182.95, net: 2221.05, roundOff: 0, delivery: 0 };
  assert.equal(taxAddedOnTop({ totals } as never), false);
  // 100 + 12% GST on top.
  assert.equal(taxAddedOnTop({ totals: { gross: 100, discount: 0, net: 112, roundOff: 0, delivery: 0 } } as never), true);
  // A rupee round-off is not tax.
  assert.equal(taxAddedOnTop({ totals: { gross: 12.5, discount: 0, net: 13, roundOff: 0.5, delivery: 0 } } as never), false);
});

test("the page rule follows the paper, and a roll is as long as its receipt", () => {
  assert.equal(pageRule("A4"), "@page { size: A4 portrait; margin: 8mm; }");
  assert.equal(pageRule("A5"), "@page { size: A5 portrait; margin: 6mm; }");
  assert.equal(pageRule("THERMAL_80", 143.2), "@page { size: 80mm 154mm; margin: 0; }");
  assert.equal(pageRule("THERMAL_80", 20), "@page { size: 80mm 80mm; margin: 0; }");
  assert.equal(pageRule("THERMAL_80", null), "@page { size: 80mm 297mm; margin: 0; }");
  assert.equal(toReceiptFormat("a5"), "A5");
  assert.equal(toReceiptFormat(undefined), "THERMAL_80");
  assert.equal(toReceiptFormat("LETTER", "A4"), "A4");
});

test("80 mm text wraps at words, cuts only what cannot fit, and never overruns", () => {
  assert.deepEqual(wrapText("Daivobet Ointment 50mcg + 0.5mg per g", 16), [
    "Daivobet",
    "Ointment 50mcg +",
    "0.5mg per g",
  ]);
  // A word longer than a line is split rather than pushed off the paper.
  assert.deepEqual(wrapText("ABCDEFGHIJKL", 5), ["ABCDE", "FGHIJ", "KL"]);
  assert.deepEqual(wrapText("one two three four", 7, 2), ["one two", "three."]);
  assert.equal(truncateText("Paracetamol", 6), "Parac.");
  assert.deepEqual(packParts(["HSN 30049099", "B.AB12", "Exp 08/27"], 20), ["HSN 30049099  B.AB12", "Exp 08/27"]);
  assert.equal(truncateText("Short", 10), "Short");
  assert.deepEqual(spreadLine("Paid", "737.00", 20), ["Paid          737.00"]);
  // Too long together: the figure keeps its own line, whole.
  assert.deepEqual(spreadLine("A long label here", "12,345.67", 20), [
    "A long label here",
    "           12,345.67",
  ]);
});

test("an item on the roll is name, batch detail and figures within 42 characters", () => {
  const model = buildInvoicePrintModel({
    ...sample,
    lines: [
      line({ discountAmount: 12.5 }),
      line({
        serial: 12,
        medicineName: "Hydroxychloroquine Sulphate 400mg Film Coated Tablet With An Extremely Long Name",
        packSize: "1x15",
        batchNo: "HCQ-2026-BATCH-000123",
        qty: 30,
        rate: 1234.56,
        mrp: 1234.56,
        discountAmount: 123.45,
        totalAmount: 41234.56,
      }),
    ],
  });
  const first = thermalItemLines(model.lines[0], { indent: 4 });
  assert.equal(first.title[0], "1.  Daivobet Ointment 50mcg + 0.5mg per g");
  assert.equal(first.title[1], "    (30 g)");
  // The MRP moves whole to its own line rather than splitting from its figure.
  assert.deepEqual(first.detail, ["    HSN 3004  B.DVB26B591  Exp 08/27", "    MRP 700.00"]);
  assert.match(first.figures[0], /^ {4}1 x 658\.00 {2}Disc 12\.50 {2}12% +736\.96$/);

  const long = thermalItemLines(model.lines[1], { indent: 4 });
  assert.equal(long.title.length, 3);
  assert.ok(long.title[0].startsWith("12. "));
  // MRP equal to the rate is not repeated.
  assert.ok(!long.detail.join(" ").includes("MRP"));
  for (const item of [first, long]) {
    for (const text of [...item.title, ...item.detail, ...item.figures]) {
      assert.ok(text.length <= THERMAL_LINE_CHARS, `${text.length}: ${text}`);
    }
  }
  assert.ok(long.figures.join(" ").includes("41,234.56"));
});

test("item-table figures drop the grouping a narrow column cannot spare", () => {
  assert.equal(plain2(12345.678), "12345.68");
  assert.equal(plain2("1.005"), "1.01");
  assert.equal(plain2(null), "0.00");
});

test("gstSummaryByRate on no lines is empty, not a zero row", () => {
  assert.deepEqual(gstSummaryByRate([]), []);
});

test("a storefront delivery charge reaches the printed totals, and a counter bill has none", () => {
  const withDelivery = buildInvoicePrintModel({
    ...sample,
    totals: { ...sample.totals, deliveryCharge: "40.00", invoiceTotal: "1349.00" },
  });
  assert.equal(withDelivery.totals.delivery, 40);
  assert.equal(withDelivery.totals.net, 1349);
  assert.equal(buildInvoicePrintModel(sample).totals.delivery, 0);
  assert.equal(withDelivery.totals.deliveryGst, 0);
});

test("a taxed delivery prints the GST inside it, and the total does not change", () => {
  const taxed = buildInvoicePrintModel({
    ...sample,
    totals: {
      ...sample.totals,
      deliveryCharge: "59.00",
      deliveryGstPercent: "18.00",
      deliveryGstAmount: "9.00",
      invoiceTotal: "1368.00",
    },
  });
  assert.equal(taxed.totals.delivery, 59);
  assert.equal(taxed.totals.deliveryGst, 9);
  assert.equal(taxed.totals.deliveryGstPercent, 18);
  assert.equal(taxed.totals.net, 1368);
});

test("a bill paid several ways names each method with its amount", () => {
  const rupees = (amount: number) => `Rs ${amount.toFixed(2)}`;
  const split = {
    payment: {
      method: "Cash + UPI + Card",
      paid: 20.16,
      due: 0,
      status: "Paid",
      tenders: [
        { method: "Cash", amount: 12.16 },
        { method: "UPI", amount: 5 },
        { method: "Card", amount: 3 },
      ],
    },
  };
  assert.equal(paymentSummary(split, rupees), "Cash Rs 12.16 + UPI Rs 5.00 + Card Rs 3.00");
  assert.deepEqual(paymentModeRows(split), [
    { label: "Payment mode: Cash", amount: 12.16 },
    { label: "Payment mode: UPI", amount: 5 },
    { label: "Payment mode: Card", amount: 3 },
  ]);

  const single = { payment: { ...split.payment, method: "Cash", tenders: [{ method: "UPI", amount: 20.16 }] } };
  assert.equal(paymentSummary(single, rupees), "UPI");
  assert.deepEqual(paymentModeRows(single), [{ label: "Payment mode: UPI", amount: 20.16 }]);

  const legacy = { payment: { ...split.payment, method: "Cash", tenders: [] } };
  assert.deepEqual(paymentModeRows(legacy), [{ label: "Payment mode: Cash", amount: 20.16 }]);
});

// The sale row keeps a method even when nothing was tendered, so a credit
// bill printed "Payment Cash · Pending" for money nobody handed over.
test("a bill with nothing tendered and an amount due reads as credit", () => {
  const rupees = (amount: number) => `Rs ${amount.toFixed(2)}`;
  const credit = {
    payment: { method: "Cash", paid: 0, due: 447, status: "Pending", tenders: [] },
  };
  assert.equal(paymentSummary(credit, rupees), "Credit");
  assert.deepEqual(paymentModeRows(credit), [{ label: "Payment mode: Credit", amount: 0 }]);

  const partPaid = {
    payment: { ...credit.payment, paid: 100, due: 347, tenders: [{ method: "Cash", amount: 100 }] },
  };
  assert.equal(paymentSummary(partPaid, rupees), "Cash");
});

// A branch with no GST profile still bills; it must not head the document
// "TAX INVOICE" with no GSTIN on it.
test("only a seller with a GSTIN issues a tax invoice", () => {
  assert.equal(invoiceTitle({ seller: { gstin: "29AABCK1234L1Z5" } } as never), "TAX INVOICE");
  assert.equal(invoiceTitle({ seller: { gstin: null } } as never), "INVOICE");
});


test("an unknown or missing template reads as classic", () => {
  assert.equal(toInvoiceTemplate("retail"), "retail");
  assert.equal(toInvoiceTemplate(" MODERN "), "modern");
  assert.equal(toInvoiceTemplate(undefined), "classic");
  assert.equal(toInvoiceTemplate("fancy"), "classic");
  assert.equal(toShowHsnSummary(false), false);
  assert.equal(toShowHsnSummary(true), true);
  assert.equal(toShowHsnSummary(undefined), true);
  assert.equal(templateHasHsnSummary("classic"), true);
  assert.equal(templateHasHsnSummary("modern"), true);
  assert.equal(templateHasHsnSummary("retail"), false);
});

test("the Retail and Modern tables fill each sheet exactly", () => {
  for (const format of ["A4", "A5"] as const) {
    for (const showRate of [false, true]) {
      const retail = retailColumns(format, { showRate });
      assert.ok(Math.abs(retail.reduce((s, c) => s + c.widthMm, 0) - PAPER[format].contentWidthMm) < 1e-9);
      assert.ok(retail.find((c) => c.key === "product")!.widthMm >= 25, `${format} retail product`);
    }
    for (const isInterState of [false, true]) {
      const modern = modernColumns(format, { isInterState });
      assert.ok(Math.abs(modern.reduce((s, c) => s + c.widthMm, 0) - PAPER[format].contentWidthMm) < 1e-9);
      assert.ok(modern.find((c) => c.key === "item")!.widthMm >= 25, `${format} modern item`);
    }
  }
  // Retail: amount before discount, the discount as a percentage, then net.
  const keys = retailColumns("A4", {}).map((c) => c.key);
  assert.deepEqual(keys.slice(-4), ["gstPercent", "gross", "discountPercent", "amount"]);
  assert.deepEqual(
    modernColumns("A4", { isInterState: false }).map((c) => c.key),
    ["serial", "item", "batchExpiry", "qty", "rate", "discount", "taxable", "gstPercent", "cgst", "sgst", "amount"],
  );
});

test("the Retail GST statement reads as the chemist's one-liner", () => {
  const rupees = (amount: number) => amount.toFixed(2);
  const lines = gstStatementLines(
    {
      isInterState: false,
      gstSummary: [{ ratePercent: 5, taxable: 2115.27, cgst: 52.89, sgst: 52.89, igst: 0, cess: 0, totalTax: 105.78 }],
    },
    rupees,
  );
  assert.deepEqual(lines, ["GST 5%: 2115.27 × 2.5% + 2.5% = CGST 52.89 + SGST 52.89"]);
});

test("licences print with the form each is under", () => {
  const model = buildInvoicePrintModel({
    supplier: {
      tradeName: "Twacha Skin Clinic & Dispensary",
      legalName: "Maxdermcare Skin & Laser Pvt Ltd",
      drugLicenses: ["DL-DWR-118780", "DL-DWR-118781"],
      drugLicenceForms: [
        { form: "20", number: "DL-DWR-118780" },
        { form: "21B", number: "DL-DWR-118781" },
      ],
      email: "pharmacy@twacha.in",
      cin: "U85320DL2017PTC322727",
      brandColor: "#9a4e8b",
    },
  });
  assert.deepEqual(model.seller.drugLicences, ["DL-DWR-118780 (20)", "DL-DWR-118781 (21B)"]);
  assert.equal(model.seller.email, "pharmacy@twacha.in");
  assert.equal(model.seller.cin, "U85320DL2017PTC322727");
  assert.equal(model.seller.brandColor, "#9a4e8b");
  assert.equal(buildInvoicePrintModel({ supplier: { brandColor: "red" } }).seller.brandColor, null);
});

test("brand tints mix toward white", () => {
  assert.equal(tintHex("#000000", 0), "#ffffff");
  assert.equal(tintHex("#000000", 1), "#000000");
  assert.equal(tintHex("#1d4e89", 0.12), "#e4eaf1");
  assert.equal(tintHex("nope", 0.5), "#f3f4f6");
});

test("the UPI QR pays the seller, asks for the balance due and notes the bill", () => {
  const paid = buildInvoicePrintModel({ ...sample, supplier: { ...sample.supplier, upiId: "twacha@okhdfcbank" } });
  assert.equal(
    upiPayUri(paid),
    "upi://pay?pa=twacha%40okhdfcbank&pn=Twacha%20Pharmacy&cu=INR&tn=Bill%20INV%2F2026-27%2F000010",
  );
  const due = buildInvoicePrintModel({
    ...sample,
    supplier: { ...sample.supplier, upiId: "twacha@okhdfcbank" },
    payment: { method: "Cash", paidAmount: "1000", dueAmount: "309", status: "Partial" },
  });
  assert.ok(upiPayUri(due)?.includes("&am=309.00&"));
  assert.equal(upiPayUri(buildInvoicePrintModel(sample)), null);
});

test("the Settings sample bill adds up and carries the clinic's details", () => {
  const model = buildInvoicePrintModel(
    sampleInvoiceJson({
      legalName: "Twacha Skin Care Pvt Ltd",
      gstin: "07AABCT1234F1Z5",
      upiId: "twacha@okhdfcbank",
      drugLicenceForms: [{ form: "20", number: "DL-1" }, { form: "21", number: "" }],
      invoiceNumber: "INV/2026-27/000001",
      invoiceDate: "2026-10-07",
    }),
  );
  assert.equal(model.seller.upiId, "twacha@okhdfcbank");
  assert.deepEqual(model.seller.drugLicences, ["DL-1 (20)"]);
  const lineTotal = model.lines.reduce((total, line) => total + line.amount, 0);
  close(lineTotal + model.totals.roundOff, model.totals.net);
  for (const line of model.lines) close(line.taxable + line.cgst + line.sgst, line.amount);
  assert.equal(model.amountInWords, "Rupees Four Hundred Sixty Seven Only");
});

test("a line's quantity says what it counts, on the roll and under the name", () => {
  const model = buildInvoicePrintModel({
    ...sample,
    lines: [
      line({ salesUnitLabel: "Tablet", qty: 10 }),
      line({ salesUnitLabel: "Strip", qty: 1 }),
      line({ qty: 3 }),
      line({ salesUnitLabel: "Tablet", qty: 30, rate: 1234.56, discountAmount: 123.45, totalAmount: 41234.56 }),
    ],
  });
  assert.equal(model.lines[0].unitLabel, "Tablet");
  assert.equal(lineQtyText(model.lines[0]), "10 tablets");
  assert.equal(lineQtyText(model.lines[1]), "1 strip");
  // No unit on the bill: the bare count, as before.
  assert.equal(model.lines[2].unitLabel, null);
  assert.equal(lineQtyText(model.lines[2]), "3");
  // Lines in different units print no total quantity.
  assert.equal(model.totals.unitsMixed, true);
  assert.equal(totalQtyText(model.totals), null);
  const tablets = buildInvoicePrintModel({ ...sample, lines: [line({ salesUnitLabel: "Tablet", qty: 10 })] });
  assert.equal(totalQtyText(tablets.totals), "10 tablets");

  const fits = thermalItemLines(model.lines[0], { indent: 4 });
  assert.match(fits.figures[0], /^ {4}10 tablets x 658\.00 {2}12% +\S+$/);
  assert.ok(!fits.detail.join(" ").includes("Qty"));

  const bare = thermalItemLines(model.lines[2], { indent: 4 });
  assert.match(bare.figures[0], /^ {4}3 x 658\.00/);
  assert.ok(!bare.detail.join(" ").includes("Qty"));

  // Too wide with the unit: the figures keep the bare count, and the count is
  // not printed a second time on a line of its own (QA P5/P6).
  const wide = thermalItemLines(model.lines[3], { indent: 4 });
  assert.match(wide.figures[0], /^ {4}30 x 1,234\.56 +Disc 123\.45 +12%/);
  assert.ok(!wide.detail.join(" ").includes("Qty"));
  for (const item of [fits, bare, wide]) {
    for (const text of [...item.title, ...item.detail, ...item.figures]) {
      assert.ok(text.length <= THERMAL_LINE_CHARS, `${text.length}: ${text}`);
    }
  }
});

test("the quantity under an item's name is printed only when it is in packs (QA P5)", () => {
  const model = buildInvoicePrintModel({
    ...sample,
    lines: [
      line({ salesUnitLabel: "Piece", qty: 15 }),
      line({ salesUnitLabel: "Tablet", purchaseUnitLabel: "Strip", unitsPerPurchaseUnit: 10, qty: 25 }),
      line({ salesUnitLabel: "Tablet", purchaseUnitLabel: "Strip", unitsPerPurchaseUnit: 10, qty: 5 }),
      line({ qty: 3 }),
      line({ salesUnitLabel: "Tablet", qty: 1500 }),
    ],
  });
  // "15 pieces" is the Qty column's 15 again: printed twice it read as two quantities.
  assert.equal(packQtyText(model.lines[0]), null);
  // Strips and tablets say what the bare 25 in the Qty column cannot.
  assert.equal(packQtyText(model.lines[1]), "2 strips + 5 tablets");
  assert.equal(packQtyText(model.lines[2]), null);
  assert.equal(packQtyText(model.lines[3]), null);
  // A loose count in four figures is still just the count, whatever its grouping.
  assert.equal(packQtyText(model.lines[4]), null);
});

test("an 80 mm item is three rows, under the three-row header, with the count once (QA P6)", () => {
  // The bill in the QA screenshot: the unit does not fit beside the amount.
  const model = buildInvoicePrintModel({
    ...sample,
    lines: [
      line({
        medicineName: "RENSA AS BODY SPRAY",
        packSize: "80ML",
        salesUnitLabel: "Piece",
        hsnCode: "33049930",
        batchNo: "5555",
        qty: 15,
        mrp: 525,
        rate: 525,
        discountAmount: 78.75,
        gstPercent: 18,
        totalAmount: 7796.25,
      }),
      line({
        serial: 2,
        medicineName: "ANAPHASE SHAMPOO",
        packSize: "200ML",
        salesUnitLabel: "Piece",
        hsnCode: "3305",
        batchNo: "1111",
        qty: 20,
        mrp: 1850,
        rate: 1850,
        discountAmount: 1110,
        gstPercent: 5,
        totalAmount: 35890,
      }),
    ],
  });
  const spray = thermalItemLines(model.lines[0], { indent: 3 });
  assert.deepEqual(spray.title, ["1. RENSA AS BODY SPRAY (80ML)"]);
  assert.deepEqual(spray.detail, ["   HSN 33049930  B.5555  Exp 08/27"]);
  assert.deepEqual(spray.figures, ["   15 x 525.00  Disc 78.75  18%   7,796.25"]);

  // The amount needs its own row anyway, so the unit goes back beside the
  // count, and the row keeps the two-space gaps of every other item.
  const shampoo = thermalItemLines(model.lines[1], { indent: 3 });
  assert.deepEqual(shampoo.detail, ["   HSN 3305  B.1111  Exp 08/27"]);
  assert.deepEqual(shampoo.figures, [
    "   20 pieces x 1,850.00  Disc 1,110.00  5%",
    `   ${"35,890.00".padStart(THERMAL_LINE_CHARS - 3)}`,
  ]);
  for (const item of [spray, shampoo]) {
    for (const text of [...item.title, ...item.detail, ...item.figures]) {
      assert.ok(text.length <= THERMAL_LINE_CHARS, `${text.length}: ${text}`);
    }
  }
});

test("a label that fits keeps its spacing when the figure drops to the next row", () => {
  assert.deepEqual(spreadLine("20 x 1,850.00  Disc 1,110.00  5%", "35,890.00", 39), [
    "20 x 1,850.00  Disc 1,110.00  5%",
    "35,890.00".padStart(39),
  ]);
});

test("the counter's remark reaches the printed bill, and none prints nothing", () => {
  assert.equal(buildInvoicePrintModel({ remark: "  Take after food  " }).remark, "Take after food");
  assert.equal(buildInvoicePrintModel({ remark: "   " }).remark, null);
  assert.equal(buildInvoicePrintModel({}).remark, null);
});

test("a line kept in packs prints its quantity in strips and tablets; the total stays in tablets", () => {
  const model = buildInvoicePrintModel({
    ...sample,
    lines: [
      line({ salesUnitLabel: "Tablet", purchaseUnitLabel: "Strip", unitsPerPurchaseUnit: 10, qty: 25 }),
      line({ salesUnitLabel: "Tablet", purchaseUnitLabel: "Strip", unitsPerPurchaseUnit: 10, qty: 5 }),
    ],
  });
  assert.equal(lineQtyText(model.lines[0]), "2 strips + 5 tablets");
  assert.equal(lineQtyText(model.lines[1]), "5 tablets");
  assert.equal(totalQtyText(model.totals), "30 tablets");

  // The figures multiply the loose count by the per-tablet rate; the packs go up with the detail.
  const packed = thermalItemLines(model.lines[0], { indent: 4 });
  assert.match(packed.figures[0], /^ {4}25 tablets x 658\.00/);
  assert.ok(packed.detail.join(" ").includes("Qty 2 strips + 5 tablets"));
  const loose = thermalItemLines(model.lines[1], { indent: 4 });
  assert.ok(!loose.detail.join(" ").includes("Qty"));
});
