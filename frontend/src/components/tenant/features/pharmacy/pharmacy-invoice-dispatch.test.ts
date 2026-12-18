import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { describeInvoiceDispatchFailure } from "./pharmacy-invoice-dispatch.ts";
import type { PharmacyInvoiceDispatchResult } from "@/services/pharmacy.service";

const result = (
  overrides: Partial<PharmacyInvoiceDispatchResult>,
): PharmacyInvoiceDispatchResult => ({
  saleId: "sale-1",
  invoiceNumber: "PSL/2026-27/000042",
  sentChannel: null,
  attempts: [],
  ...overrides,
});

describe("describeInvoiceDispatchFailure", () => {
  it("reports a successful send by channel", () => {
    assert.equal(
      describeInvoiceDispatchFailure(result({ sentChannel: "whatsapp" })),
      "Invoice PSL/2026-27/000042 sent on WhatsApp",
    );
  });

  // The distinction the counter actually needs: this one is fixed by asking
  // the patient, not by pressing send again.
  it("names a missing consent in words a pharmacist can act on", () => {
    const message = describeInvoiceDispatchFailure(
      result({
        attempts: [
          { channel: "whatsapp", status: "SKIPPED", reason: "no_consent" },
          {
            channel: "email",
            status: "SKIPPED",
            reason: "missing_recipient",
          },
        ],
      }),
    );

    assert.match(message, /WhatsApp: the patient has not consented/);
    assert.match(message, /email: there is no address on file/);
  });

  it("translates a provider-side reason", () => {
    assert.match(
      describeInvoiceDispatchFailure(
        result({
          attempts: [
            {
              channel: "whatsapp",
              status: "SKIPPED",
              reason: "channel_disabled",
            },
          ],
        }),
      ),
      /switched off in notification settings/,
    );
  });

  // A channel nobody asked for is not a reason the send failed.
  it("ignores channels that were simply not requested", () => {
    const message = describeInvoiceDispatchFailure(
      result({
        attempts: [
          {
            channel: "whatsapp",
            status: "SKIPPED",
            reason: "channel_not_requested",
          },
          { channel: "email", status: "FAILED", reason: "provider timeout" },
        ],
      }),
    );

    assert.doesNotMatch(message, /WhatsApp/);
    assert.match(message, /email: provider timeout/);
  });

  it("passes an unrecognised reason through rather than hiding it", () => {
    assert.match(
      describeInvoiceDispatchFailure(
        result({
          attempts: [
            { channel: "email", status: "FAILED", reason: "smtp 550" },
          ],
        }),
      ),
      /email: smtp 550/,
    );
  });

  it("still says something when a channel failed without a reason", () => {
    assert.match(
      describeInvoiceDispatchFailure(
        result({
          attempts: [{ channel: "email", status: "FAILED", reason: null }],
        }),
      ),
      /email: the send did not complete/,
    );
  });

  it("handles a result with nothing attempted at all", () => {
    assert.equal(
      describeInvoiceDispatchFailure(result({})),
      "Invoice PSL/2026-27/000042 was not sent — no channel was available.",
    );
  });
});
