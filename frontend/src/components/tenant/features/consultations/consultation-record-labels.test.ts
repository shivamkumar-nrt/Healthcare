import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = (path: string) =>
  readFileSync(new URL(path, import.meta.url), "utf8");

// A216: the EMR calls it "Doctor Note"; the record must use the same label
// rather than a generic "Private Notes".
test("A216 the consultation record labels the doctor's note as the EMR does", () => {
  const view = read("./ViewConsultationPage.tsx");
  const emr = read("./StartConsultationPage.tsx");
  assert.match(emr, /<SectionCard icon=\{Lock\} title="Doctor Note">/);
  assert.doesNotMatch(view, /title="Private Notes?"/);
  assert.match(view, /id="doctor-note"\s+title="Doctor Note"/);
  // The other notes keep the EMR tab names.
  assert.match(view, /<Block label="Clinical Notes">/);
  assert.match(view, /<Block label="Examination">/);
  assert.match(view, /<Block label="Advice">/);
});

// A217: the medicines table reads like the EMR's prescription table - the
// prescribed columns first, in the EMR's order and wording - and the extra
// columns (Route, Qty, Dispensed) come after them, only when they say something.
test("A217 the record's medicines table leads with the EMR's prescription columns", () => {
  const view = read("./ViewConsultationPage.tsx");
  const start = view.indexOf("const renderMedicationsTable = () => (");
  const end = view.indexOf("</thead>", start);
  assert.ok(start > -1 && end > start);
  const head = view.slice(start, end);
  const headers = [...head.matchAll(/>\s*([A-Z][A-Za-z ]+?)\s*<\/th>/g)].map(
    (match) => match[1],
  );
  assert.deepEqual(headers, [
    "Medicine",
    "Dose",
    "Frequency",
    "Timing",
    "Duration",
    "Start From",
    "Instructions",
    "Route",
    "Qty",
    "Dispensed",
  ]);
  // Route and Qty are not fields of the EMR's table; a column of dashes must
  // not sit between the prescribed fields.
  assert.match(head, /\{showRouteColumn \? \(/);
  assert.match(head, /\{showQtyColumn \? \(/);
  assert.match(
    view,
    /const showRouteColumn = prescriptions\.some\(\(item\) =>\s*Boolean\(item\.route\?\.trim\(\)\),?\s*\);/,
  );
  assert.match(
    view,
    /const showQtyColumn = prescriptions\.some\(\(item\) =>\s*Boolean\(item\.quantity\?\.trim\(\)\),?\s*\);/,
  );
});

test("A217 each row's cells follow the same order as the header", () => {
  const view = read("./ViewConsultationPage.tsx");
  const start = view.indexOf("<tbody>", view.indexOf("const renderMedicationsTable"));
  const end = view.indexOf("</tbody>", start);
  const body = view.slice(start, end);
  const order = [
    "item.medication",
    "item.dosage",
    "item.frequency",
    "item.timing",
    "item.duration",
    "item.startFrom",
    "item.instructions",
    "item.route",
    "item.quantity",
    "line.dispensedQty",
  ].map((field) => body.indexOf(field));
  assert.ok(order.every((index) => index > -1), String(order));
  assert.deepEqual([...order].sort((a, b) => a - b), order);
});

// A218: the invoice and procedure lines in the EMR's history panels were cut
// off - the fold's button would not shrink below one line of text, so the
// panel clipped it at its edge. They wrap now.
test("A218 the history folds wrap their summary line instead of clipping it", () => {
  const history = read("./components/ProcedureInvoiceHistory.tsx");
  assert.match(history, /const TRIGGER =\s*"min-w-0 /);
  assert.doesNotMatch(history, /mt-0\.5 truncate/);
  assert.equal(
    (history.match(/mt-0\.5 whitespace-normal \[overflow-wrap:anywhere\]/g) ?? [])
      .length,
    2,
  );
});
