import assert from "node:assert/strict";
import test from "node:test";

import {
  buildLegalDocument,
  buildPrivacyPolicy,
  buildTermsOfUse,
  resolveLegalClinicName,
} from "./legal-content";
import {
  isKnownPatientPortalPath,
  isPatientAuthPortalPath,
  isPatientPublicPortalPath,
} from "./patient-portal-paths";
import { isTenantPublicClinicPath } from "./tenant-public-paths";

const allText = (doc: ReturnType<typeof buildPrivacyPolicy>) =>
  [
    doc.summary,
    ...doc.sections.flatMap((s) => [
      s.heading,
      ...s.paragraphs,
      ...(s.bullets ?? []),
    ]),
  ].join("\n");

test("privacy policy names the clinic and the DPDP Act", () => {
  const text = allText(buildPrivacyPolicy("Twacha Skin Clinic"));
  assert.match(text, /Twacha Skin Clinic/);
  assert.match(text, /Digital Personal Data Protection Act, 2023/);
  assert.match(text, /Data Fiduciary/);
  assert.match(text, /Data Protection Board of India/);
  assert.doesNotMatch(text, /your clinic/i);
});

test("without a clinic name the text reads 'your clinic'", () => {
  assert.equal(resolveLegalClinicName("  "), "your clinic");
  assert.equal(resolveLegalClinicName(null), "your clinic");
  const text = allText(buildPrivacyPolicy());
  assert.match(text, /your clinic/);
  // Sentences that start with the clinic are capitalised.
  assert.match(text, /Your clinic provides your medical care/);
});

test("terms cover emergencies, payments and Indian law", () => {
  const text = allText(buildTermsOfUse("Demo Clinic"));
  assert.match(text, /112/);
  assert.match(text, /Telemedicine Practice Guidelines/);
  assert.match(text, /laws of India/);
  assert.match(text, /Demo Clinic/);
});

test("buildLegalDocument picks the right document", () => {
  assert.equal(buildLegalDocument("privacy").title, "Privacy Policy");
  assert.equal(buildLegalDocument("terms").title, "Terms of Use");
  for (const kind of ["privacy", "terms"] as const) {
    const headings = buildLegalDocument(kind).sections.map((s) => s.heading);
    assert.equal(new Set(headings).size, headings.length, "unique headings");
  }
});

test("legal pages are public on the patient host and on clinic sites", () => {
  assert.equal(isPatientPublicPortalPath("/privacy"), true);
  assert.equal(isPatientPublicPortalPath("/terms"), true);
  assert.equal(isPatientPublicPortalPath("/patient/terms"), true);
  assert.equal(isPatientPublicPortalPath("/support"), false);
  // Public, but not an auth page: a signed-in patient is not bounced away.
  assert.equal(isPatientAuthPortalPath("/privacy"), false);
  assert.equal(isKnownPatientPortalPath("/privacy"), true);

  assert.equal(isTenantPublicClinicPath("/privacy"), true);
  assert.equal(isTenantPublicClinicPath("/terms"), true);
  assert.equal(isTenantPublicClinicPath("/tenant/privacy"), true);
});
