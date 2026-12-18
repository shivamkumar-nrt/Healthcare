import type { ReactNode } from "react";
import {
  BadgeCheck,
  Briefcase,
  Building2,
  Calendar,
  CheckCircle,
  Clock,
  GraduationCap,
  Hash,
  IndianRupee,
  Loader2,
  Mail,
  MapPin,
  Phone,
  Send,
  Shield,
  Stethoscope,
  UserCheck,
  UserX,
  PencilLine,
} from "lucide-react";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import type { UserItem } from "@/services/users.service";
import type { StaffRow } from "../staff-model";
import type { StaffScheduleDetail } from "../staff-schedule.helpers";
import {
  describeConsultations,
  describeQualifications,
  joinPresent,
  summariseWeeklySchedule,
  describeCouncilRegistration,
} from "../staff-quick-view.helpers";
import { StaffStatusBadge } from "./StaffStatusBadge";

/** The parts of the onboarding record the panel reads. */
interface OnboardingDetail {
  onboardingReviewNote?: string | null;
  onboardingReviewedByName?: string | null;
  onboardingReviewedAt?: string | null;
  employeeCode?: string | null;
  yearsInPractice?: number | null;
  qualifications?: { title: string }[];
  councilRegistrations?: {
    councilName: string;
    registrationNumber: string;
    validTill?: string | null;
  }[];
  consultationTypes?: { name: string; amount: number }[];
  schedule?: StaffScheduleDetail | null;
}

interface QuickViewStaffProps {
  staff: StaffRow | null;
  /** The full record, once loaded; the row alone is shown until then. */
  detail?: UserItem | null;
  open: boolean;
  onClose: () => void;
  onViewFull?: (staffId: string) => void;
  onResendInvite?: (staff: StaffRow) => void;
  onApprove?: (staff: StaffRow) => void;
  /** Sends a submitted onboarding back with a note of what to fix. */
  onRequestCorrection?: (staff: StaffRow) => void;
  /** Turns a submitted onboarding down, with a reason. */
  onReject?: (staff: StaffRow) => void;
  busy?: boolean;
}

function InfoRow({
  icon,
  label,
  children,
}: {
  icon: ReactNode;
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="flex items-start gap-3">
      <div className="w-8 h-8 rounded-lg bg-gray-100 dark:bg-zinc-900 flex items-center justify-center flex-shrink-0 mt-0.5 text-gray-600 dark:text-zinc-400">
        {icon}
      </div>
      <div className="flex-1 min-w-0">
        <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">{label}</p>
        <div className="text-sm font-medium text-black dark:text-white break-words">
          {children}
        </div>
      </div>
    </div>
  );
}

/**
 * The staff member at a glance, shaped by where they are. An invited member
 * has filled nothing in, so only what the clinic set is shown, with the link
 * actions; a submitted one shows what they entered, with Approve; an active
 * one shows their practice: qualifications, consultations, weekly timings.
 * Nothing is shown as "N/A": a field with no value is left out.
 */
export function QuickViewStaff({
  staff,
  detail,
  open,
  onClose,
  onViewFull,
  onResendInvite,
  onApprove,
  onRequestCorrection,
  onReject,
  busy = false,
}: QuickViewStaffProps) {
  if (!staff) return null;

  const onboarding = (detail?.staffOnboarding ??
    null) as OnboardingDetail | null;
  const isInvited = staff.status === "Invited";
  const firstName = staff.name.split(" ")[0];
  const branches =
    (detail as { branches?: { name: string; isPrimary: boolean }[] } | null)
      ?.branches ?? [];
  const branchText =
    branches.length > 0
      ? branches
          .map((branch) =>
            branch.isPrimary ? `${branch.name} (primary)` : branch.name,
          )
          .join(", ")
      : staff.branch;
  const council = onboarding?.councilRegistrations?.[0];
  const qualifications =
    describeQualifications(onboarding?.qualifications) || staff.qualification;
  const years =
    onboarding?.yearsInPractice != null
      ? `${onboarding.yearsInPractice} years in practice`
      : staff.experience;
  const consultations = describeConsultations(onboarding?.consultationTypes);
  const schedule = summariseWeeklySchedule(onboarding?.schedule);

  const staffTypeColor =
    staff.staffType === "Doctor"
      ? "bg-blue-500/10 text-blue-500 border-blue-500/20"
      : staff.staffType === "Nurse"
        ? "bg-green-500/10 text-green-500 border-green-500/20"
        : "bg-purple-500/10 text-purple-500 border-purple-500/20";

  return (
    <Sheet open={open} onOpenChange={onClose}>
      <SheetContent className="w-full sm:max-w-lg bg-white dark:bg-black border-l border-gray-200 dark:border-zinc-800 p-0 gap-0 flex flex-col h-screen">
        <SheetHeader variant="brand">
          <SheetTitle>
            {staff.name}
          </SheetTitle>
          <SheetDescription className="sr-only">
            Quick view of staff member details
          </SheetDescription>
        </SheetHeader>

        <div className="flex-1 overflow-y-auto">
          <div className="p-6 space-y-6">
            <div className="flex flex-col items-center text-center pb-6 border-b border-gray-200 dark:border-zinc-800">
              <Avatar className="w-20 h-20 mb-3">
                <AvatarFallback
                  className="text-white text-2xl"
                  style={{ backgroundColor: "var(--brand-primary)" }}
                >
                  {staff.avatar}
                </AvatarFallback>
              </Avatar>
              <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-1">
                {staff.name}
              </h3>
              {joinPresent(staff.designation, staff.department) ? (
                <p className="text-sm text-gray-600 dark:text-zinc-400 mb-1">
                  {joinPresent(staff.designation, staff.department)}
                </p>
              ) : null}
              <p className="text-xs text-gray-500 dark:text-zinc-500 mb-3">
                {staff.email}
              </p>
              <div className="flex items-center gap-2">
                <StaffStatusBadge status={staff.status} />
                <Badge className={staffTypeColor}>{staff.staffType}</Badge>
              </div>
            </div>

            {isInvited ? (
              <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-900/40 dark:bg-amber-900/10 dark:text-amber-300">
                <p className="font-medium">Onboarding link sent</p>
                <p className="mt-1 text-xs leading-relaxed">
                  Waiting for {firstName} to fill in the onboarding form and set
                  a password. Links expire after 72 hours; resending replaces
                  the old link.
                </p>
                {onResendInvite ? (
                  <Button
                    size="sm"
                    variant="outline"
                    className="mt-2 h-8"
                    disabled={busy}
                    onClick={() => onResendInvite(staff)}
                  >
                    {busy ? (
                      <Loader2 className="mr-1.5 size-3.5 animate-spin" />
                    ) : (
                      <Send className="mr-1.5 size-3.5" />
                    )}
                    Resend link
                  </Button>
                ) : null}
              </div>
            ) : null}
            {staff.status === "Awaiting approval" ? (
              <div className="rounded-lg border border-sky-200 bg-sky-50 p-3 text-sm text-sky-900 dark:border-sky-900/40 dark:bg-sky-900/10 dark:text-sky-300">
                <p className="font-medium">Onboarding submitted</p>
                <p className="mt-1 text-xs leading-relaxed">
                  {firstName} has completed the form. Review the details and
                  approve to let them sign in.
                </p>
                {onApprove ? (
                  <Button
                    size="sm"
                    className="mt-2 h-8"
                    disabled={busy}
                    onClick={() => onApprove(staff)}
                  >
                    {busy ? (
                      <Loader2 className="mr-1.5 size-3.5 animate-spin" />
                    ) : (
                      <UserCheck className="mr-1.5 size-3.5" />
                    )}
                    Approve onboarding
                  </Button>
                ) : null}
                {onRequestCorrection ? (
                  <Button
                    size="sm"
                    variant="outline"
                    className="mt-2 ml-2 h-8"
                    disabled={busy}
                    onClick={() => onRequestCorrection(staff)}
                  >
                    <PencilLine className="mr-1.5 size-3.5" />
                    Send for correction
                  </Button>
                ) : null}
                {onReject ? (
                  <Button
                    size="sm"
                    variant="outline"
                    className="mt-2 ml-2 h-8 border-red-200 text-red-700 hover:bg-red-50 dark:border-red-900/40 dark:text-red-400"
                    disabled={busy}
                    onClick={() => onReject(staff)}
                  >
                    <UserX className="mr-1.5 size-3.5" />
                    Reject
                  </Button>
                ) : null}
              </div>
            ) : null}
            {staff.status === "Correction requested" ? (
              <div className="rounded-lg border border-orange-200 bg-orange-50 p-3 text-sm text-orange-900 dark:border-orange-900/40 dark:bg-orange-900/10 dark:text-orange-300">
                <p className="font-medium">Sent back for correction</p>
                {onboarding?.onboardingReviewNote ? (
                  <p className="mt-1 text-xs leading-relaxed whitespace-pre-line">
                    {onboarding.onboardingReviewNote}
                  </p>
                ) : null}
                <p className="mt-1 text-xs leading-relaxed">
                  Waiting for {firstName} to correct and resubmit
                  {onboarding?.onboardingReviewedByName
                    ? ` · requested by ${onboarding.onboardingReviewedByName}`
                    : ""}
                  .
                </p>
                {onResendInvite ? (
                  <Button
                    size="sm"
                    variant="outline"
                    className="mt-2 h-8"
                    disabled={busy}
                    onClick={() => onResendInvite(staff)}
                  >
                    <Send className="mr-1.5 size-3.5" />
                    Resend link
                  </Button>
                ) : null}
              </div>
            ) : null}
            {staff.status === "Rejected" ? (
              <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-900 dark:border-red-900/40 dark:bg-red-900/10 dark:text-red-300">
                <p className="font-medium">Onboarding rejected</p>
                {onboarding?.onboardingReviewNote ? (
                  <p className="mt-1 text-xs leading-relaxed whitespace-pre-line">
                    {onboarding.onboardingReviewNote}
                  </p>
                ) : null}
                <p className="mt-1 text-xs leading-relaxed">
                  This account cannot sign in
                  {onboarding?.onboardingReviewedByName
                    ? ` · rejected by ${onboarding.onboardingReviewedByName}`
                    : ""}
                  .
                </p>
              </div>
            ) : null}

            {staff.status === "Inactive" ? (
              <div className="rounded-lg border border-gray-200 bg-gray-50 p-3 text-xs text-gray-700 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400">
                This account is deactivated and cannot sign in.
              </div>
            ) : null}

            <div className="space-y-4">
              <InfoRow icon={<Shield className="w-4 h-4" />} label="Role">
                {staff.role || "—"}
              </InfoRow>
              {staff.designation && isInvited ? (
                <InfoRow
                  icon={<Briefcase className="w-4 h-4" />}
                  label="Designation"
                >
                  {staff.designation}
                </InfoRow>
              ) : null}
              {staff.department && !isInvited ? (
                <InfoRow
                  icon={<Building2 className="w-4 h-4" />}
                  label="Department"
                >
                  {staff.department}
                </InfoRow>
              ) : null}
              {staff.specialization && !isInvited ? (
                <InfoRow
                  icon={<Stethoscope className="w-4 h-4" />}
                  label="Specialization"
                >
                  {staff.specialization}
                </InfoRow>
              ) : null}
              {branchText ? (
                <InfoRow
                  icon={<MapPin className="w-4 h-4" />}
                  label={branches.length > 1 ? "Branches" : "Branch"}
                >
                  {branchText}
                </InfoRow>
              ) : null}
              <InfoRow
                icon={<Mail className="w-4 h-4" />}
                label="Email Address"
              >
                <span className="break-all">{staff.email}</span>
              </InfoRow>
              {staff.phone && !isInvited ? (
                <InfoRow
                  icon={<Phone className="w-4 h-4" />}
                  label="Phone Number"
                >
                  {staff.phone}
                </InfoRow>
              ) : null}
              {onboarding?.employeeCode ? (
                <InfoRow
                  icon={<Hash className="w-4 h-4" />}
                  label="Employee Code"
                >
                  {onboarding.employeeCode}
                </InfoRow>
              ) : null}
              {qualifications && !isInvited ? (
                <InfoRow
                  icon={<GraduationCap className="w-4 h-4" />}
                  label="Qualifications"
                >
                  {qualifications}
                </InfoRow>
              ) : null}
              {(council || staff.licenseNo) && !isInvited ? (
                <InfoRow
                  icon={<BadgeCheck className="w-4 h-4" />}
                  label="Council Registration"
                >
                  {council
                    ? describeCouncilRegistration(council)
                    : staff.licenseNo}
                </InfoRow>
              ) : null}
              {years && !isInvited ? (
                <InfoRow
                  icon={<Briefcase className="w-4 h-4" />}
                  label="Experience"
                >
                  {years}
                </InfoRow>
              ) : null}
              {consultations.length > 0 ? (
                <InfoRow
                  icon={<IndianRupee className="w-4 h-4" />}
                  label="Consultations"
                >
                  {consultations.map((line) => (
                    <span key={line} className="block">
                      {line}
                    </span>
                  ))}
                </InfoRow>
              ) : null}
              {schedule.length > 0 ? (
                <InfoRow
                  icon={<Clock className="w-4 h-4" />}
                  label="Weekly Timings"
                >
                  {schedule.map((line) => (
                    <span key={line} className="block">
                      {line}
                    </span>
                  ))}
                </InfoRow>
              ) : null}
              <InfoRow
                icon={<Calendar className="w-4 h-4" />}
                label={isInvited ? "Invited On" : "Joined Date"}
              >
                {staff.joinedDate}
              </InfoRow>
              {!isInvited ? (
                <InfoRow
                  icon={<CheckCircle className="w-4 h-4" />}
                  label="Last Active"
                >
                  {staff.lastActive}
                </InfoRow>
              ) : null}
            </div>
          </div>
        </div>

        {onViewFull ? (
          <div className="flex-shrink-0 px-6 py-4 border-t border-gray-200 dark:border-zinc-800 bg-white dark:bg-black">
            <Button
              className="w-full"
              variant="outline"
              onClick={() => onViewFull(staff.id)}
            >
              {isInvited ? "Edit Invite" : "View Full Details"}
            </Button>
          </div>
        ) : null}
      </SheetContent>
    </Sheet>
  );
}
