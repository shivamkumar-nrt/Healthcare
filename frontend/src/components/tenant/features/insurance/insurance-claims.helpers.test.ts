import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  buildClaimListQuery,
  claimFormSchema,
  createStatusChangeSchema,
  EMPTY_CLAIM_FORM,
  fileNameFromContentDisposition,
  formatClaimStatus,
  formatRupeesCompact,
  guessClaimDocumentType,
  mapClaimServerError,
  prefillFromPatient,
  toClaimPayload,
  toStatusChangePayload,
  validateClaimDocumentFile,
  type ClaimFormValues,
} from "./insurance-claims.helpers.ts";

const VALID_FORM: ClaimFormValues = {
  ...EMPTY_CLAIM_FORM,
  patientId: "patient-1",
  policyNumber: " STAR-2024-78451 ",
  insurerName: "Star Health Insurance",
  claimType: "cashless",
  diagnosisCode: "i10",
  diagnosis: "Essential Hypertension",
  doctorId: "doctor-1",
  claimedAmount: "85000.50",
};

describe("claim list query", () => {
  test("defaults page, limit and newest-first sort", () => {
    const query = new URLSearchParams(buildClaimListQuery({}).slice(1));
    assert.equal(query.get("page"), "1");
    assert.equal(query.get("limit"), "10");
    assert.equal(query.get("sortBy"), "createdAt:DESC");
    assert.equal(query.get("filter.status"), null);
  });

  test("maps search, status, type and an inclusive date range", () => {
    const query = new URLSearchParams(
      buildClaimListQuery({
        search: "  CLM-2026 ",
        status: "query_raised",
        claimType: "reimbursement",
        fromDate: "2026-10-01",
        toDate: "2026-10-22",
        page: 3,
        limit: 25,
      }).slice(1),
    );
    assert.equal(query.get("search"), "CLM-2026");
    assert.equal(query.get("filter.status"), "$eq:query_raised");
    assert.equal(query.get("filter.claimType"), "$eq:reimbursement");
    assert.equal(
      query.get("filter.createdAt"),
      "$btw:2026-10-01T00:00:00,2026-10-22T23:59:59.999",
    );
    assert.equal(query.get("page"), "3");
    assert.equal(query.get("limit"), "25");
  });

  test("uses one-sided bounds and ignores junk filters", () => {
    const from = new URLSearchParams(buildClaimListQuery({ fromDate: "2026-10-01" }).slice(1));
    assert.equal(from.get("filter.createdAt"), "$gte:2026-10-01T00:00:00");
    const to = new URLSearchParams(buildClaimListQuery({ toDate: "2026-10-22" }).slice(1));
    assert.equal(to.get("filter.createdAt"), "$lte:2026-10-22T23:59:59.999");
    const junk = new URLSearchParams(
      buildClaimListQuery({ status: "all", claimType: "both", fromDate: "22/10/2026" }).slice(1),
    );
    assert.equal(junk.get("filter.status"), null);
    assert.equal(junk.get("filter.claimType"), null);
    assert.equal(junk.get("filter.createdAt"), null);
  });
});

describe("claim form schema", () => {
  test("accepts a complete claim and builds the payload", () => {
    const parsed = claimFormSchema.parse(VALID_FORM);
    const payload = toClaimPayload(parsed, true);
    assert.equal(payload.policyNumber, "STAR-2024-78451");
    assert.equal(payload.diagnosisCode, "I10");
    assert.equal(payload.claimedAmount, 85000.5);
    assert.equal(payload.tpaName, null);
    assert.equal(payload.invoiceId, null);
    assert.equal(payload.submit, true);
  });

  test("requires the fields marked with an asterisk", () => {
    const result = claimFormSchema.safeParse(EMPTY_CLAIM_FORM);
    assert.equal(result.success, false);
    const fields = new Set(result.error?.issues.map((issue) => issue.path[0]));
    for (const field of [
      "patientId",
      "policyNumber",
      "insurerName",
      "diagnosisCode",
      "diagnosis",
      "doctorId",
      "claimedAmount",
    ]) {
      assert.ok(fields.has(field), `${field} should be required`);
    }
  });

  test("rejects zero, negative and over-precise amounts", () => {
    for (const claimedAmount of ["0", "-5", "12.345", "abc"]) {
      const result = claimFormSchema.safeParse({ ...VALID_FORM, claimedAmount });
      assert.equal(result.success, false, claimedAmount);
    }
  });
});

describe("patient prefill", () => {
  test("fills only empty insurer and policy fields", () => {
    assert.deepEqual(
      prefillFromPatient(
        { insurerName: "", policyNumber: "" },
        { insuranceProvider: "Niva Bupa", policyNumber: "NB-1" },
      ),
      { insurerName: "Niva Bupa", policyNumber: "NB-1" },
    );
    assert.deepEqual(
      prefillFromPatient(
        { insurerName: "Typed", policyNumber: "" },
        { insuranceProvider: "Niva Bupa", policyNumber: null },
      ),
      {},
    );
  });
});

describe("status change schema", () => {
  const schema = createStatusChangeSchema({ claimedAmount: 85000, approvedAmount: null });
  const base = { approvedAmount: "", settledAmount: "", settlementReference: "", remarks: "" };

  test("requires a reason for rejection and a query text", () => {
    assert.equal(schema.safeParse({ ...base, status: "rejected" }).success, false);
    assert.equal(schema.safeParse({ ...base, status: "query_raised" }).success, false);
    assert.equal(
      schema.safeParse({ ...base, status: "rejected", remarks: "Not covered" }).success,
      true,
    );
  });

  test("bounds approved amounts by the claimed amount", () => {
    assert.equal(schema.safeParse({ ...base, status: "approved", approvedAmount: "90000" }).success, false);
    assert.equal(schema.safeParse({ ...base, status: "approved" }).success, true);
    assert.equal(
      schema.safeParse({ ...base, status: "partially_approved", approvedAmount: "85000" }).success,
      false,
    );
    assert.equal(
      schema.safeParse({ ...base, status: "partially_approved", approvedAmount: "60000" }).success,
      true,
    );
  });

  test("caps settlement at the approved amount", () => {
    const approved = createStatusChangeSchema({ claimedAmount: 85000, approvedAmount: 60000 });
    assert.equal(approved.safeParse({ ...base, status: "settled", settledAmount: "70000" }).success, false);
    assert.equal(approved.safeParse({ ...base, status: "settled", settledAmount: "60000" }).success, true);
  });

  test("sends only the fields that belong to the status", () => {
    assert.deepEqual(
      toStatusChangePayload({
        ...base,
        status: "settled",
        approvedAmount: "1",
        settledAmount: "60000",
        settlementReference: " UTR1 ",
      }),
      { status: "settled", settledAmount: 60000, settlementReference: "UTR1" },
    );
    assert.deepEqual(
      toStatusChangePayload({ ...base, status: "submitted", settledAmount: "5", remarks: " sent " }),
      { status: "submitted", remarks: "sent" },
    );
  });
});

describe("document upload rules", () => {
  test("accepts PDFs and images up to 10 MB", () => {
    assert.equal(validateClaimDocumentFile({ name: "bill.pdf", size: 1024, type: "application/pdf" }), null);
    assert.equal(validateClaimDocumentFile({ name: "scan.JPG", size: 1024, type: "image/jpeg" }), null);
    assert.equal(validateClaimDocumentFile({ name: "scan.png", size: 1024, type: "" }), null);
  });

  test("refuses other types, empty and oversized files", () => {
    assert.match(
      validateClaimDocumentFile({ name: "notes.docx", size: 10, type: "application/msword" }) ?? "",
      /PDF, JPG, PNG or WebP/,
    );
    assert.match(
      validateClaimDocumentFile({ name: "fake.pdf", size: 10, type: "text/html" }) ?? "",
      /PDF, JPG, PNG or WebP/,
    );
    assert.match(validateClaimDocumentFile({ name: "e.pdf", size: 0, type: "application/pdf" }) ?? "", /empty/);
    assert.match(
      validateClaimDocumentFile({ name: "big.pdf", size: 10 * 1024 * 1024 + 1, type: "application/pdf" }) ?? "",
      /10 MB/,
    );
  });

  test("guesses a document type from the file name", () => {
    assert.equal(guessClaimDocumentType("Discharge_Summary.pdf"), "discharge_summary");
    assert.equal(guessClaimDocumentType("final-bill.pdf"), "final_bill");
    assert.equal(guessClaimDocumentType("MRI report.png"), "investigation_report");
    assert.equal(guessClaimDocumentType("photo.jpg"), "other");
  });

  test("reads the download name from Content-Disposition", () => {
    assert.equal(
      fileNameFromContentDisposition("attachment; filename*=UTF-8''bill%20final.pdf", "x"),
      "bill final.pdf",
    );
    assert.equal(fileNameFromContentDisposition('inline; filename="a.pdf"', "x"), "a.pdf");
    assert.equal(fileNameFromContentDisposition(null, "fallback.pdf"), "fallback.pdf");
  });
});

describe("formatting and error mapping", () => {
  test("formats statuses and compact rupees", () => {
    assert.equal(formatClaimStatus("partially_approved"), "Partially Approved");
    assert.equal(formatClaimStatus("unknown"), "unknown");
    assert.equal(formatRupeesCompact(350000), "₹3.5L");
    assert.equal(formatRupeesCompact(85000), "₹85K");
    assert.equal(formatRupeesCompact(null), "—");
  });

  test("maps backend messages to form fields", () => {
    assert.equal(mapClaimServerError("Policy number is required.")?.field, "policyNumber");
    assert.equal(
      mapClaimServerError("The linked invoice does not belong to this patient.")?.field,
      "invoiceId",
    );
    assert.equal(mapClaimServerError("claimedAmount must not be less than 1")?.field, "claimedAmount");
    assert.equal(mapClaimServerError("Something else went wrong"), null);
  });
});

// QA 106: the patient profile checked the policy number, the claim form did not.
describe("claim policy number", () => {
  test("refuses what no insurer issues", () => {
    for (const policyNumber of ["@@@#!", ".", "---", "abc!def", "<script>"]) {
      const result = claimFormSchema.safeParse({ ...VALID_FORM, policyNumber });
      assert.equal(result.success, false, policyNumber);
    }
  });

  test("takes the formats insurers print", () => {
    for (const policyNumber of ["STAR-2024-78451", "HDFC/2026-001", "P 123.45"]) {
      const result = claimFormSchema.safeParse({ ...VALID_FORM, policyNumber });
      assert.equal(result.success, true, policyNumber);
    }
  });
});
