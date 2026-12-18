import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { labTestFormSchema, emptyLabTestFormValues } from "./lab/test-form.validation.ts";
import { isIndianMobileNumber } from "../../../lib/phone-format.ts";

const read = (path: string) =>
  readFileSync(new URL(path, import.meta.url), "utf8");

test("#174 date of birth popover closes once a date is picked", () => {
  const source = read("./patients/CreatePatientPage.tsx");
  assert.match(source, /<Popover open=\{dobPickerOpen\} onOpenChange=\{setDobPickerOpen\}>/);
  assert.match(source, /field\.onChange\(toIsoDate\(nextDate\)\);\s*setDobPickerOpen\(false\);/);
});

test("#176 lab order never prints the raw consultation id", () => {
  const source = read("./lab/ViewLabOrderPage.tsx");
  assert.doesNotMatch(source, /value=\{order\.consultationId\}/);
  assert.match(source, /all-consultations\/\$\{order\.consultationId\}\/view/);
});

test("#117 lab order shows the patient's contact number", () => {
  const source = read("./lab/ViewLabOrderPage.tsx");
  assert.match(source, /order\.patientPhone/);
});

test("#131 the mobile number sits right after the call icon", () => {
  const source = read("./consultations/components/QuickViewConsultation.tsx");
  assert.match(source, /\[c\.patientPhone, c\.patientCode, ageGender\]/);
});

test("#129 a cleared search drops any late response", () => {
  const source = read("../dashboard/shell/SearchModal.tsx");
  const effect = source.slice(source.indexOf("const query = debouncedQuery.trim()"));
  assert.ok(
    effect.indexOf("const seq = ++dataSearchSeq.current") <
      effect.indexOf("GLOBAL_SEARCH_MIN_QUERY_LENGTH"),
  );
});

test("#139 notifications are deleted only after a confirmation", () => {
  for (const path of [
    "./notifications/NotificationsPage.tsx",
    "../dashboard/shell/NotificationSidebar.tsx",
    "../../admin/layout/NotificationSidebar.tsx",
  ]) {
    const source = read(path);
    assert.match(source, /<ConfirmDeleteDialog/, path);
    assert.doesNotMatch(source, /onClick=\{\(\) => void handleDelete\(/, path);
  }
});

test("#108 the invoice list shows what is still due", () => {
  const source = read("./billing/InvoicesListPage.tsx");
  assert.match(source, /inv\.amountDue > 0 && inv\.amountDue < inv\.total/);
});

test("#114 the invoice rate column fits a value with decimals", () => {
  const source = read("./billing/CreateInvoicePage.tsx");
  assert.doesNotMatch(source, /_60px_90px_90px_36px/);
  // Rate stays 120px; a 120px GST column follows it (04-11-2026).
  assert.equal(source.split("_60px_120px_120px_90px_36px").length - 1, 2);
});

test("#119 lab test TAT is capped at a year", () => {
  const parse = (tatHours: number) =>
    labTestFormSchema.shape.tatHours.safeParse(tatHours).success;
  assert.equal(parse(8760), true);
  assert.equal(parse(8761), false);
  assert.equal(parse(5000000000000005), false);
  assert.ok(emptyLabTestFormValues.tatHours === 0);
});

test("#171 only a real Indian mobile passes the patient check", () => {
  assert.equal(isIndianMobileNumber("9876543210"), true);
  assert.equal(isIndianMobileNumber("+91 98765 43210"), true);
  assert.equal(isIndianMobileNumber("00000 00000"), false);
  assert.equal(isIndianMobileNumber("1234567890"), false);
});

test("#122 #171 the form checks only fields this save changed", () => {
  const source = read("./patients/CreatePatientPage.tsx");
  assert.match(source, /dirtyFields\.phone && !isIndianMobileNumber\(values\.phone\)/);
  assert.match(source, /dirtyFields\.pincode &&/);
});

test("#121 the queue card shows Paid from the bill, not a fixed value", () => {
  const source = read("./consultations/ConsultationQueuePage.tsx");
  assert.doesNotMatch(source, /paymentStatus: "Pending",/);
  assert.match(source, /paymentStatus: item\.isPaid \? "Paid" : "Pending"/);
  assert.match(source, /function PaidChip/);
  assert.match(source, /<PaidChip consultation=\{/);
});
