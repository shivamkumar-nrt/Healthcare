import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";

const portalRoot = import.meta.dirname;
const srcRoot = path.resolve(portalRoot, "../../../../..");

const pageSource = fs.readFileSync(
  path.join(portalRoot, "PatientPrescriptionsPage.tsx"),
  "utf8",
);
const serviceSource = fs.readFileSync(
  path.join(srcRoot, "src/services/patient-portal.service.ts"),
  "utf8",
);

describe("a patient can ask for a prescription again", () => {
  test("the service posts to the patient-scoped reorder endpoint", () => {
    assert.match(
      serviceSource,
      /export async function requestPatientPrescriptionReorder/,
    );
    assert.match(
      serviceSource,
      /`\/patient-portal\/prescriptions\/\$\{prescriptionId\}\/reorder`/,
    );
    assert.match(serviceSource, /method: "POST"/);
    // An empty note must not be sent as an empty string.
    assert.match(serviceSource, /note\?\.trim\(\) \? \{ note: note\.trim\(\) \} : \{\}/);
  });

  test("both the phone card and the desktop row carry the button", () => {
    // Phone screen and desktop register are separate blocks in this file, so
    // the button has to exist twice — once per screen.
    assert.equal(
      pageSource.match(/handleReorder\(rx\)/g)?.length,
      2,
      "reorder is missing from one of the two prescription screens",
    );
    assert.match(pageSource, /Reorder medicines/);
    assert.match(pageSource, />\s*\{isReorderRequested\(rx\)/);
  });

  test("the button settles into a requested state instead of resending", () => {
    assert.match(pageSource, /const \[reordered, setReordered\]/);
    assert.equal(
      pageSource.match(
        /disabled=\{\s*reordering === rx\.id \|\|\s*isReorderRequested\(rx\) \|\|\s*isReorderClosed\(rx\)\s*\}/g,
      )?.length,
      2,
    );
    assert.match(pageSource, /Reorder requested/);
  });

  test("a prescription with no repeat left cannot be reordered", () => {
    // The backend refuses it too; the button says why instead of sending.
    assert.match(pageSource, /!rx\.canReorder && !isReorderRequested\(rx\)/);
    assert.equal(pageSource.match(/"No repeats left"/g)?.length, 2);
    assert.match(serviceSource, /canReorder: boolean;/);
    assert.match(serviceSource, /canReorder: record\.canReorder !== false/);
  });

  test("an open request is read back from the record, so it survives a reload", () => {
    assert.match(
      pageSource,
      /Boolean\(rx\.refillRequestedAt\) \|\| reordered\.includes\(rx\.id\)/,
    );
    assert.match(serviceSource, /refillRequestedAt: string \| null;/);
  });

  test("a failed request tells the patient rather than looking sent", () => {
    const handler = pageSource.slice(
      pageSource.indexOf("const sendReorder"),
      pageSource.indexOf("const sendReorder") + 1200,
    );
    assert.match(handler, /toast\.success\(/);
    assert.match(handler, /toast\.error\(/);
    // The requested state is only recorded after the call resolves.
    assert.ok(
      handler.indexOf("await requestPatientPrescriptionReorder") <
        handler.indexOf("setReordered("),
      "the button marks itself requested before the request lands",
    );
  });
});

describe("pickup or home delivery for a refill", () => {
  test("the choice is asked only where the clinic delivers", () => {
    assert.match(pageSource, /if \(!rx\.homeDeliveryAvailable\) \{\s*void sendReorder\(rx\.id\)/);
    assert.match(pageSource, /How would you like your refill\?/);
    assert.match(serviceSource, /homeDeliveryAvailable: record\.homeDeliveryAvailable === true/);
  });

  test("a delivery sends its address, a pickup sends nothing extra", () => {
    assert.match(serviceSource, /if \(fulfilment\?\.mode === "delivery"\) \{/);
    assert.match(serviceSource, /body\.fulfilmentMode = "delivery";/);
    assert.match(serviceSource, /body\.deliveryAddress = /);
  });

  test("both screens show where the refill has got to", () => {
    assert.equal(
      pageSource.match(/<RefillStatus refill=\{rx\.latestRefill\} \/>/g)?.length,
      2,
    );
  });
});
