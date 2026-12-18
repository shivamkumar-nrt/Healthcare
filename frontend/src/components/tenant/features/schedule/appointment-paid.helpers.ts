/**
 * Whether a booking's bill is paid in full (04-11-2026).
 *
 * The same rule as the Queue & Tokens card's "Paid": a free visit is raised
 * already settled, but nothing was collected there, so it is not "Paid".
 * `fee` is the bill's total when there is one.
 */
export function isPaidVisit(appointment: {
  paymentStatus?: string | null;
  fee?: number | null;
}): boolean {
  return appointment.paymentStatus === "Paid" && Number(appointment.fee) > 0;
}
