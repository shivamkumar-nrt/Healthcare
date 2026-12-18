import type {
  PharmacyInvoiceChannel,
  PharmacyInvoiceDispatchResult,
} from "@/services/pharmacy.service";

/**
 * Telling the pharmacist why the bill did not go out.
 *
 * "Failed to send" is useless at a counter: the patient never consented to
 * WhatsApp, the patient has no email on file, and the provider is down all
 * look identical, and only one of them is worth pressing send again for. The
 * API answers per channel; this turns that into the one sentence the toast has
 * room for.
 */

const CHANNEL_LABELS: Record<PharmacyInvoiceChannel, string> = {
  whatsapp: "WhatsApp",
  email: "email",
};

/**
 * Reasons worth naming, in the order they are worth naming them.
 *
 * Consent leads because it is the only one the counter cannot fix by
 * retrying — it is fixed by asking the patient.
 */
const REASON_TEXT: Record<string, string> = {
  no_consent: "the patient has not consented to WhatsApp",
  missing_recipient: "there is no address on file",
  channel_disabled: "the channel is switched off in notification settings",
  notification_settings_missing: "messaging has not been set up yet",
  missing_phone_recipient: "there is no mobile number on file",
  missing_email_recipient: "there is no email address on file",
  channel_not_requested: "it was not selected",
};

export function describeInvoiceDispatchFailure(
  result: PharmacyInvoiceDispatchResult,
): string {
  if (result.sentChannel) {
    return `Invoice ${result.invoiceNumber} sent on ${
      CHANNEL_LABELS[result.sentChannel]
    }`;
  }

  // A channel nobody asked for is not a reason the send failed; saying so
  // would send the pharmacist looking for a problem that is not there.
  const relevant = result.attempts.filter(
    (attempt) => attempt.reason !== "channel_not_requested",
  );

  if (relevant.length === 0) {
    return `Invoice ${result.invoiceNumber} was not sent — no channel was available.`;
  }

  const parts = relevant.map((attempt) => {
    const channel = CHANNEL_LABELS[attempt.channel] ?? attempt.channel;
    const reason = attempt.reason
      ? (REASON_TEXT[attempt.reason] ?? attempt.reason)
      : "the send did not complete";
    return `${channel}: ${reason}`;
  });

  return `Invoice ${result.invoiceNumber} was not sent — ${parts.join("; ")}.`;
}
