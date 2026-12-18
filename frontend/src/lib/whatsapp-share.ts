/**
 * How an outbound WhatsApp message reaches the patient.
 *
 * `deep-link` hands the message to WhatsApp on the staff member's own device
 * with the text prefilled; they press send. It works with no configuration and
 * no Meta approval, which is why it is what ships first.
 *
 * `api` would dispatch server-side from the clinic's WhatsApp Business number
 * via `NotificationDispatchService`. It is declared but deliberately not
 * implemented, because it is not a drop-in swap: Meta's Cloud API only accepts
 * free-form text inside a 24-hour customer-service window, and a follow-up
 * reminder to a patient who has not written to the clinic today is always
 * outside it. Business-initiated messages need pre-approved *templates*, so
 * moving to `api` means approved templates first, code second.
 *
 * Anything that sends reads this constant rather than assuming a mechanism, so
 * the switch is one edit here plus the dispatch call — not a hunt through call
 * sites.
 *
 * The link itself is built by `buildWhatsAppShareHref` in `phone-format`, which
 * is where the number handling it reuses already lives.
 */
export type WhatsAppDeliveryMode = "deep-link" | "api";

export const WHATSAPP_DELIVERY_MODE: WhatsAppDeliveryMode = "deep-link";

/**
 * Opens a blank tab, synchronously, for a share link that is not ready yet.
 *
 * The caller must open the tab *inside the click* — a popup opened after an
 * `await` has lost the user gesture and browsers block it. So the flow is: open
 * a blank tab on click, record the message (which is where consent is
 * enforced), then point the tab at WhatsApp, or close it if recording was
 * refused. Consent is therefore checked before anything reaches the patient.
 *
 * `opener` is nulled rather than passing `noopener` to `window.open`, because
 * that flag makes the call return `null` and would leave no handle to redirect.
 * The security property is the same: the opened page cannot reach back into
 * this one.
 */
export function openBlankShareTab(): Window | null {
  const handle = window.open("", "_blank");
  if (handle) {
    handle.opener = null;
  }
  return handle;
}
