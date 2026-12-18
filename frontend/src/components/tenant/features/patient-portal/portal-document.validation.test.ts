import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  portalDocumentErrorField,
  portalDocumentSchema,
} from "./portal-document.validation";

const read = (path: string) =>
  readFileSync(new URL(path, import.meta.url), "utf8");

// 30-11-2026: patients could not add or delete documents on their profile.
// They now add their own (filed at a clinic they choose) and delete only those.

test("a document needs the clinic it is filed with", () => {
  assert.equal(
    portalDocumentSchema.safeParse({ tenantId: "", title: "Scan" }).success,
    false,
  );
  const ok = portalDocumentSchema.safeParse({
    tenantId: "tenant-1",
    title: "  Blood test  ",
  });
  assert.equal(ok.success, true);
  assert.equal(ok.success && ok.data.title, "Blood test");
});

test("the title is optional and kept to 255 characters", () => {
  assert.equal(
    portalDocumentSchema.safeParse({ tenantId: "tenant-1", title: "" }).success,
    true,
  );
  assert.equal(
    portalDocumentSchema.safeParse({
      tenantId: "tenant-1",
      title: "x".repeat(256),
    }).success,
    false,
  );
});

test("server refusals land on the matching field", () => {
  assert.equal(
    portalDocumentErrorField("Choose the clinic to send the document to."),
    "tenantId",
  );
  assert.equal(portalDocumentErrorField("Clinic not found"), "tenantId");
  assert.equal(
    portalDocumentErrorField("Upload the document as a PDF, JPG, PNG or WebP."),
    "file",
  );
  assert.equal(portalDocumentErrorField("Attach the document."), "file");
  assert.equal(portalDocumentErrorField("Something else broke"), null);
});

test("the portal service sends and removes documents on the portal routes", () => {
  const service = read("../../../../services/patient-portal.service.ts");
  assert.match(
    service,
    /export async function uploadPatientPortalDocument[\s\S]*?"\/patient-portal\/documents"[\s\S]*?method: "POST"/,
  );
  assert.match(
    service,
    /export async function deletePatientPortalDocument[\s\S]*?`\/patient-portal\/documents\/\$\{encodeURIComponent\(documentId\)\}`[\s\S]*?method: "DELETE"/,
  );
  // The record list keeps what the delete button needs.
  assert.match(
    service,
    /documentId:\s*typeof record\.documentId === "string"\s*\?\s*record\.documentId/,
  );
  assert.match(service, /canDelete:\s*record\.canDelete === true/);
});

test("the profile's Documents card adds documents and deletes only the patient's own", () => {
  const page = read("./PatientProfilePage.tsx");
  assert.match(page, /<PortalDocumentUpload\b/);
  assert.match(page, /document\.canDelete && document\.documentId \?/);
  assert.match(page, /confirmAction\(\{[\s\S]*?title: "Delete this document\?"/);
  assert.match(page, /deletePatientPortalDocument\(/);
});
