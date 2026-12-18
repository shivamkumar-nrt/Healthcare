/*
 * The report stages an order goes through once its results are final. Lab
 * Orders, Result Entry and Sample Tracking each track their own work before
 * that (collection, entry), but from here on all three show the order's
 * stage, in the same words and colours. One order read Report Sent, Verified
 * and Completed on the three tabs (27-10-2026).
 */

export const LAB_REPORT_STAGES = ["Report Ready", "Report Sent", "Delivered"] as const;
export type LabReportStage = (typeof LAB_REPORT_STAGES)[number];

export const LAB_REPORT_STAGE_STYLE: Record<LabReportStage, { color: string; bg: string }> = {
  "Report Ready": { color: "#0ea5e9", bg: "rgba(14,165,233,0.12)" },
  "Report Sent": { color: "#14b8a6", bg: "rgba(20,184,166,0.12)" },
  Delivered: { color: "#10b981", bg: "rgba(16,185,129,0.12)" },
};

/** The order's report stage, or null while its results are still in work. */
export function labReportStage(orderStatus: string | null | undefined): LabReportStage | null {
  return (LAB_REPORT_STAGES as readonly string[]).includes(orderStatus ?? "")
    ? (orderStatus as LabReportStage)
    : null;
}
