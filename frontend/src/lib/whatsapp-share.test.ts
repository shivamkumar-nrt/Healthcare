import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { buildWhatsAppShareHref } from "./phone-format.ts";
import { WHATSAPP_DELIVERY_MODE } from "./whatsapp-share.ts";

describe("buildWhatsAppShareHref", () => {
  test("builds a wa.me link from a bare ten-digit number", () => {
    assert.equal(
      buildWhatsAppShareHref("9876543210", "Hello"),
      "https://wa.me/919876543210?text=Hello",
    );
  });

  test("keeps a number that already carries its country code", () => {
    assert.equal(
      buildWhatsAppShareHref("+91 98765 43210", "Hello"),
      "https://wa.me/919876543210?text=Hello",
    );
  });

  test("strips the formatting a display field adds", () => {
    assert.equal(
      buildWhatsAppShareHref("(98765) 43210", "Hi"),
      "https://wa.me/919876543210?text=Hi",
    );
  });

  test("percent-encodes the message so newlines and & survive", () => {
    const href = buildWhatsAppShareHref(
      "9876543210",
      "Follow-up on 12 Aug\nDr. Rao & team",
    );
    assert.ok(href);
    assert.match(href, /text=Follow-up%20on%2012%20Aug%0ADr\.%20Rao%20%26%20team$/);
    // The message must not be able to add its own query parameters.
    assert.equal(href.split("?").length, 2);
  });

  test("omits the text parameter entirely when there is no message", () => {
    assert.equal(
      buildWhatsAppShareHref("9876543210", "   "),
      "https://wa.me/919876543210",
    );
    assert.equal(
      buildWhatsAppShareHref("9876543210"),
      "https://wa.me/919876543210",
    );
  });

  test("returns null for a number WhatsApp could not reach", () => {
    // Null rather than a broken link, so callers disable the control instead of
    // opening WhatsApp on nothing.
    assert.equal(buildWhatsAppShareHref(null, "Hi"), null);
    assert.equal(buildWhatsAppShareHref("", "Hi"), null);
    assert.equal(buildWhatsAppShareHref("12345", "Hi"), null);
    assert.equal(buildWhatsAppShareHref("not a phone", "Hi"), null);
  });

  test("the delivery mode is the deep link until Meta templates are approved", () => {
    // Pins the decision rather than the code: server-side dispatch cannot be
    // switched on by editing this constant alone, because Meta refuses
    // free-form text outside a 24-hour window.
    assert.equal(WHATSAPP_DELIVERY_MODE, "deep-link");
  });
});
