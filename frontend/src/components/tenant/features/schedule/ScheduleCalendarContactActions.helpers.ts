export type ScheduleContactActionType = "call" | "message" | "email";

function normalizePhone(phone: string | null | undefined) {
  return (phone ?? "").replace(/[^\d+]/g, "").trim();
}

function normalizeEmail(email: string | null | undefined) {
  return (email ?? "").trim();
}

export function buildScheduleContactActionHref(
  type: ScheduleContactActionType,
  value: string | null | undefined,
) {
  if (type === "email") {
    const email = normalizeEmail(value);
    return email ? `mailto:${email}` : null;
  }

  const phone = normalizePhone(value);
  if (!phone) {
    return null;
  }

  if (type === "call") {
    return `tel:${phone}`;
  }

  return `sms:${phone}`;
}

/**
 * The text a booking hands to WhatsApp.
 *
 * Short, and free of anything clinical. It leaves over a staff member's own
 * WhatsApp and can be read by anyone who picks up that phone, so it carries the
 * appointment and nothing about why the patient is coming — no reason, no
 * notes, no diagnosis. The staff member can still type more inside WhatsApp;
 * what this must not do is put it there by default.
 */
export function buildAppointmentWhatsAppMessage(appointment: {
  patientName: string;
  date: string;
  time: string;
  doctorName: string;
}): string {
  const parsed = new Date(`${appointment.date}T00:00:00`);
  const date = Number.isNaN(parsed.getTime())
    ? appointment.date
    : parsed.toLocaleDateString("en-IN", {
        weekday: "short",
        day: "numeric",
        month: "short",
        year: "numeric",
      });

  const when = appointment.time?.trim()
    ? `${date} at ${appointment.time.trim()}`
    : date;

  return (
    `Hello ${appointment.patientName}, regarding your appointment with ` +
    `${appointment.doctorName} on ${when}.`
  );
}

export function getScheduleContactActionUnavailableMessage(
  type: ScheduleContactActionType,
) {
  if (type === "email") {
    return "Patient email is not available";
  }

  return "Patient phone number is not available";
}
