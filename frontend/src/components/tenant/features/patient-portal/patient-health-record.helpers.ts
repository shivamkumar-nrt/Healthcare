import type { PatientPortalAdvisedPlan } from "@/services/patient-portal.service";

/** The plan's status in the patient's words. */
export function advisedPlanStatusLabel(status: string): string {
  switch (status) {
    case "ADVISED":
      return "Advised";
    case "CONVERTED":
      return "Booked";
    case "EXPIRED":
      return "Quote expired";
    default:
      return status.charAt(0) + status.slice(1).toLowerCase();
  }
}

/** Sittings × rate across the plan, less its discount; tax is added at billing. */
export function advisedPlanEstimate(
  plan: Pick<PatientPortalAdvisedPlan, "items" | "discountPercent">,
): { subtotal: number; discountPercent: number; total: number } {
  const subtotal = plan.items.reduce(
    (sum, item) => sum + (Number(item.sessions) || 0) * (Number(item.rate) || 0),
    0,
  );
  const discount = Math.min(Math.max(Number(plan.discountPercent) || 0, 0), 100);
  return {
    subtotal,
    discountPercent: discount,
    total: Math.round(subtotal * (1 - discount / 100)),
  };
}

/** "every 3 weeks" / "every 10 days"; nothing for a single sitting. */
export function describeSittingInterval(
  item: Pick<
    PatientPortalAdvisedPlan["items"][number],
    "sessions" | "intervalWeeks" | "intervalDays"
  >,
): string {
  if (item.sessions <= 1) return "";
  if (item.intervalDays) {
    return `every ${item.intervalDays} day${item.intervalDays === 1 ? "" : "s"}`;
  }
  if (item.intervalWeeks) {
    return `every ${item.intervalWeeks} week${item.intervalWeeks === 1 ? "" : "s"}`;
  }
  return "";
}
