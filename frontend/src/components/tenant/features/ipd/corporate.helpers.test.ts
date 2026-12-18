import assert from "node:assert/strict";
import test from "node:test";
import type { BillDetail, BillSummary } from "../../../../services/ipd-billing.service.ts";
import type { Corporate, Sponsor } from "../../../../services/ipd-corporate.service.ts";
import { buildBillHtml } from "./billing.helpers.ts";
import {
  corporateFormPayload,
  corporateFormProblem,
  corporateToForm,
  coverText,
  describeSponsor,
  emptyCorporateForm,
  emptySponsorForm,
  payerChoices,
  receivableAge,
  sponsorFormPayload,
  sponsorFormProblem,
} from "./corporate.helpers.ts";

const corporate = (overrides: Partial<Corporate> = {}): Corporate => ({
  id: "c1",
  code: "TATA",
  name: "Tata Steel Ltd",
  gstin: "27AAACT2727Q1ZW",
  billingAddress: "Bombay House",
  contactName: null,
  contactEmail: null,
  contactPhone: null,
  creditDays: 45,
  isActive: true,
  timesUsed: 2,
  outstanding: 0,
  ...overrides,
});

const sponsor = (overrides: Partial<Sponsor> = {}): Sponsor => ({
  id: "s1",
  corporateId: "c1",
  corporateName: "Tata Steel Ltd",
  corporateGstin: null,
  billingAddress: null,
  creditDays: 45,
  employeeId: "EMP-1",
  employeeName: null,
  relation: "Self",
  authorisationRef: null,
  coverLimit: null,
  status: "Active",
  linkedByName: "Desk",
  linkedAt: "2026-12-10T05:00:00.000Z",
  removedByName: null,
  removedAt: null,
  removeReason: null,
  ...overrides,
});

const bill = (overrides: Partial<BillSummary> = {}): BillSummary => ({
  id: "b1",
  billNumber: "BILL-1",
  billType: "Interim",
  periodFrom: "2026-12-08",
  periodTo: "2026-12-10",
  subtotal: 10000,
  taxTotal: 0,
  discountAmount: 0,
  discountReason: null,
  discountApprovedByName: null,
  netAmount: 10000,
  paid: 0,
  due: 10000,
  paymentStatus: "Unpaid",
  status: "Issued",
  issuedByName: "Desk",
  issuedAt: "2026-12-10T06:00:00.000Z",
  cancelReason: null,
  payerType: "Patient",
  billToName: null,
  billToGstin: null,
  billToAddress: null,
  employeeId: null,
  authorisationRef: null,
  corporateShare: 0,
  patientShare: 10000,
  corporatePaid: 0,
  patientPaid: 0,
  corporateDue: 0,
  patientDue: 10000,
  corporateDueDate: null,
  ...overrides,
});

test("a company form is checked the way the server checks it", () => {
  const ok = { ...emptyCorporateForm(), code: "TATA", name: "Tata Steel Ltd" };
  assert.equal(corporateFormProblem(ok), null);
  assert.equal(corporateFormProblem({ ...ok, gstin: "27aaact2727q1zw" }), null);
  assert.match(corporateFormProblem({ ...ok, code: "T" }) ?? "", /2 to 30/);
  assert.match(corporateFormProblem({ ...ok, code: "TA TA" }) ?? "", /letters/);
  assert.match(corporateFormProblem({ ...ok, gstin: "27AAACT2727Q1Z" }) ?? "", /GSTIN/);
  assert.match(corporateFormProblem({ ...ok, contactEmail: "nope" }) ?? "", /email/);
  assert.match(corporateFormProblem({ ...ok, contactPhone: "abc" }) ?? "", /phone/);
  assert.match(corporateFormProblem({ ...ok, creditDays: "" }) ?? "", /Credit days/);
  assert.match(corporateFormProblem({ ...ok, creditDays: "400" }) ?? "", /Credit days/);
});

test("a company payload drops empty fields and keeps the id on edit", () => {
  assert.deepEqual(corporateFormPayload({ ...emptyCorporateForm(), code: " infy ", name: " Infosys ", gstin: " 29abcde1234f1z5 " }), {
    code: "INFY",
    name: "Infosys",
    creditDays: 30,
    isActive: true,
    gstin: "29ABCDE1234F1Z5",
  });
  const edited = corporateFormPayload(corporateToForm(corporate()));
  assert.equal(edited.id, "c1");
  assert.equal(edited.billingAddress, "Bombay House");
  assert.equal(edited.creditDays, 45);
});

test("a sponsor form needs the employee for a dependant and a sane limit", () => {
  const ok = { ...emptySponsorForm(), corporateId: "c1", employeeId: "EMP-1" };
  assert.equal(sponsorFormProblem(ok), null);
  assert.match(sponsorFormProblem({ ...ok, corporateId: "" }) ?? "", /company/);
  assert.match(sponsorFormProblem({ ...ok, employeeId: " " }) ?? "", /employee id/);
  assert.match(sponsorFormProblem({ ...ok, relation: "Spouse" }) ?? "", /dependant/);
  assert.match(sponsorFormProblem({ ...ok, coverLimit: "0" }) ?? "", /cover limit/);
  assert.equal(sponsorFormProblem({ ...ok, coverLimit: "50,000" }), null);
});

test("the sponsor payload sends only what applies", () => {
  assert.deepEqual(
    sponsorFormPayload({ ...emptySponsorForm(), corporateId: "c1", employeeId: " E1 ", employeeName: "ignored", coverLimit: "50,000" }),
    { corporateId: "c1", employeeId: "E1", relation: "Self", coverLimit: 50000 },
  );
  assert.deepEqual(
    sponsorFormPayload({ ...emptySponsorForm(), corporateId: "c1", employeeId: "E1", relation: "Child", employeeName: "R. Mehta", authorisationRef: "AUTH-7" }),
    { corporateId: "c1", employeeId: "E1", relation: "Child", employeeName: "R. Mehta", authorisationRef: "AUTH-7" },
  );
});

test("the sponsor reads as who the patient is to the employee", () => {
  assert.equal(describeSponsor(sponsor()), "Employee EMP-1");
  assert.equal(describeSponsor(sponsor({ relation: "Spouse", employeeName: "R. Mehta" })), "Spouse of R. Mehta (EMP-1)");
  assert.equal(describeSponsor(sponsor({ relation: "Other", employeeName: "R. Mehta" })), "Dependant of R. Mehta (EMP-1)");
});

test("the cover reads as what is billed and what is left", () => {
  assert.equal(coverText({ active: sponsor(), billedToCompany: 0, limitLeft: null }), "No limit: the company pays every bill in full.");
  assert.equal(coverText({ active: sponsor(), billedToCompany: 12000, limitLeft: null }), "No limit. ₹12,000 billed to the company so far.");
  assert.equal(
    coverText({ active: sponsor({ coverLimit: 50000 }), billedToCompany: 30000, limitLeft: 20000 }),
    "₹30,000 billed of a ₹50,000 limit; ₹20,000 left.",
  );
  assert.match(coverText({ active: sponsor({ coverLimit: 50000 }), billedToCompany: 50000, limitLeft: 0 }), /used up/);
  assert.equal(coverText({ active: null, billedToCompany: 0, limitLeft: null }), "");
});

test("each side is offered only what it still owes", () => {
  assert.deepEqual(payerChoices(bill()), [{ payer: "Patient", label: "Patient", due: 10000 }]);
  assert.deepEqual(payerChoices(bill({ due: 0 })), []);
  const company = bill({
    payerType: "Corporate",
    billToName: "Tata Steel Ltd",
    corporateShare: 8000,
    patientShare: 2000,
    corporateDue: 8000,
    patientDue: 500,
  });
  assert.deepEqual(payerChoices(company), [
    { payer: "Corporate", label: "Tata Steel Ltd", due: 8000 },
    { payer: "Patient", label: "Patient", due: 500 },
  ]);
  assert.deepEqual(payerChoices({ ...company, corporateDue: 0 }).map((c) => c.payer), ["Patient"]);
});

test("a receivable reads as its age", () => {
  assert.equal(receivableAge({ dueDate: "2026-12-01", daysOverdue: 9 }, "2026-12-10"), "9 days overdue");
  assert.equal(receivableAge({ dueDate: "2026-12-09", daysOverdue: 1 }, "2026-12-10"), "1 day overdue");
  assert.equal(receivableAge({ dueDate: "2026-12-10", daysOverdue: 0 }, "2026-12-10"), "Due today");
  assert.equal(receivableAge({ dueDate: "2027-01-09", daysOverdue: 0 }, "2026-12-10"), "Due 09 Jan 2027");
});

test("a company bill prints who it is addressed to and the split, escaped", () => {
  const detail = {
    ...bill({
      payerType: "Corporate",
      billToName: "Tata <Steel>",
      billToGstin: "27AAACT2727Q1ZW",
      billToAddress: "Bombay House",
      employeeId: "EMP-1",
      authorisationRef: "AUTH-7",
      corporateShare: 8000,
      patientShare: 2000,
      corporateDue: 8000,
      patientDue: 2000,
      corporateDueDate: "2027-01-24",
    }),
    lines: [],
    payments: [],
    patientName: "Asha Rao",
    patientUhid: null,
    admissionNumber: "IPD-1",
    ward: "General",
    bedNumber: "G1",
    admittedOn: "2026-12-08T04:00:00.000Z",
    dischargedOn: null,
    doctorName: "Dr A",
  } as BillDetail;
  const html = buildBillHtml(detail);
  assert.ok(html.includes("Bill to:</b> Tata &lt;Steel&gt;"));
  assert.ok(html.includes("GSTIN 27AAACT2727Q1ZW"));
  assert.ok(html.includes("Authorisation AUTH-7"));
  assert.ok(html.includes("Company share (due 2027-01-24)"));
  assert.ok(html.includes("Patient share"));
  const own = buildBillHtml({ ...detail, payerType: "Patient" });
  assert.ok(!own.includes("Bill to:"));
  assert.ok(!own.includes("Company share"));
});
