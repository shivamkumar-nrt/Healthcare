import type { SortingState } from "@tanstack/react-table";
import { z } from "zod";
import type { ConfirmOptions } from "@/components/ui/confirm-store";
import type {
  AppointmentReferralItem,
  AppointmentReferralsFilters,
} from "@/services/appointments.service";

/** The API keeps a decline's reason in `feedbackNotes`, up to 4000 characters. */
export const REFERRAL_DECLINE_REASON_MAX = 4000;

/**
 * A referral is declined only with a reason (QA A220): it is stored on the
 * referral and goes to the referring doctor with the status notice.
 */
export const referralDeclineSchema = z.object({
  reason: z
    .string()
    .trim()
    .min(1, "Enter the reason for declining")
    .max(
      REFERRAL_DECLINE_REASON_MAX,
      `Keep the reason under ${REFERRAL_DECLINE_REASON_MAX} characters`,
    ),
});

export type ReferralDeclineValues = z.infer<typeof referralDeclineSchema>;

/**
 * What the confirmation box asks before a status change. Accept and Complete
 * ask too (QA A227, A228); only Cancel is shown as destructive. A decline asks
 * for its reason in its own dialog instead.
 */
export function referralStatusConfirmation(
  status: "Accepted" | "Completed" | "Cancelled",
  patientName: string | null | undefined,
): ConfirmOptions {
  const subject = patientName
    ? `the referral for ${patientName}`
    : "this referral";
  if (status === "Accepted") {
    return {
      title: `Accept ${subject}?`,
      description: "The referral is marked as accepted.",
      confirmLabel: "Accept",
      cancelLabel: "Go back",
      destructive: false,
    };
  }
  if (status === "Completed") {
    return {
      title: `Complete ${subject}?`,
      description:
        "The referral is marked as completed and cannot be changed afterwards.",
      confirmLabel: "Complete",
      cancelLabel: "Go back",
      destructive: false,
    };
  }
  return {
    title: `Cancel ${subject}?`,
    description: "The referral is cancelled.",
    confirmLabel: "Cancel referral",
    cancelLabel: "Go back",
  };
}

const DEFAULT_SORT: Required<
  Pick<AppointmentReferralsFilters, "sortBy" | "sortOrder">
> = {
  sortBy: "referralDate",
  sortOrder: "DESC",
};

export function hasPermissionSlug(
  permissionSlugs: Set<string>,
  requiredPermission: string,
): boolean {
  if (permissionSlugs.has(requiredPermission)) {
    return true;
  }

  for (const slug of permissionSlugs) {
    if (slug.endsWith(`:${requiredPermission}`)) {
      return true;
    }
  }

  return false;
}

export function mapReferralsSortingToApi(
  sorting: SortingState,
): Required<Pick<AppointmentReferralsFilters, "sortBy" | "sortOrder">> {
  const primary = sorting[0];
  if (!primary) {
    return DEFAULT_SORT;
  }

  const sortOrder = primary.desc ? "DESC" : "ASC";
  if (primary.id === "referralDate") {
    return { sortBy: "referralDate", sortOrder };
  }
  if (primary.id === "status") {
    return { sortBy: "status", sortOrder };
  }
  if (primary.id === "urgency") {
    return { sortBy: "urgency", sortOrder };
  }

  return DEFAULT_SORT;
}

export function isReferralsColumnServerSortable(columnId: string): boolean {
  return (
    columnId === "referralDate" || columnId === "status" || columnId === "urgency"
  );
}

export function getReferralActionVisibility(input: {
  status: string;
  canManageReferrals: boolean;
  canRunWorkflow: boolean;
  /** The signed-in user, and the doctor who made the referral. */
  viewerUserId?: string | null;
  sourceDoctorId?: string | null;
}) {
  // Accepting or declining is the receiving side's answer; the doctor who
  // referred the patient cannot answer their own referral (they can cancel).
  const isReferrer =
    Boolean(input.viewerUserId) && input.viewerUserId === input.sourceDoctorId;
  const isPending = input.status === "Pending";
  const isAccepted = input.status === "Accepted";
  const isTerminal =
    input.status === "Completed" ||
    input.status === "Declined" ||
    input.status === "Cancelled" ||
    input.status === "No Show";

  return {
    canView: input.canManageReferrals || input.canRunWorkflow,
    canAccept: input.canRunWorkflow && isPending && !isReferrer,
    canDecline: input.canRunWorkflow && isPending && !isReferrer,

    canComplete: input.canRunWorkflow && isAccepted,
    canCancel: input.canRunWorkflow && !isTerminal,
  };
}

/** "Nobita · 46 yrs · Female", leaving out whatever the record does not have. */
export function formatReferralPatient(
  referral: Pick<AppointmentReferralItem, "patientName" | "patientAge" | "patientGender">,
) {
  return [
    referral.patientName,
    referral.patientAge != null ? `${referral.patientAge} yrs` : null,
    referral.patientGender,
  ]
    .filter(Boolean)
    .join(" · ");
}

/**
 * A `YYYY-MM-DD` date as "16 Sept 2026".
 *
 * Read from its parts rather than through `new Date(value)`, which takes a bare
 * date as UTC midnight and shows the day before anywhere west of Greenwich.
 */
export function formatReferralDate(value: string | null | undefined) {
  if (!value) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  const date = match
    ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
    : new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}
