import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";

/**
 * The note typed in Collect payment was saved on the payment and sent by the
 * API, but no screen showed it (07-12-2026). Every list of a bill's payments
 * shows it under the payment it belongs to.
 */
const features = join(process.cwd(), "src", "components", "tenant", "features");

function source(...parts: string[]): string {
  return readFileSync(join(features, ...parts), "utf8");
}

describe("the note typed at Collect payment", () => {
  test("shows in the invoice page's Payment History", () => {
    assert.match(source("billing", "ViewInvoicePage.tsx"), /\{p\.notes\}/);
  });

  test("shows in the appointment bill's Payments list", () => {
    assert.match(
      source("schedule", "AppointmentBillDialog.tsx"),
      /\{payment\.notes\}/,
    );
  });

  test("shows in the procedure invoice history", () => {
    assert.match(
      source("consultations", "components", "ProcedureInvoiceHistory.tsx"),
      /\{payment\.note\}/,
    );
  });

  test("shows in the consultation view's Payments", () => {
    assert.match(
      source("consultations", "ViewConsultationPage.tsx"),
      /\{payment\.note\}/,
    );
  });

  test("shows on the patient record's payment row", () => {
    assert.match(
      source("patients", "journey", "JourneyRegister.tsx"),
      /asString\(detail\.note\)/,
    );
  });
});
