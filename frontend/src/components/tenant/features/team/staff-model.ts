import { formatDistanceToNowStrict } from "date-fns";
import type {
  StaffOnboardingStatus,
  UserItem,
  UserListEntity,
} from "@/services/users.service";

/**
 * Active / Inactive, or where an invited member is in self-onboarding: they
 * are inactive until approved, and saying only "Inactive" would hide why.
 */
export type StaffStatus =
  | "Active"
  | "Inactive"
  | "Invited"
  | "Awaiting approval"
  | "Correction requested"
  | "Rejected";

export function resolveStaffStatus(
  isActive: boolean,
  onboardingStatus?: StaffOnboardingStatus | string | null,
  /** The administrator's last answer to a submission, if any. */
  reviewOutcome?: string | null,
): StaffStatus {
  if (isActive) return "Active";
  if (onboardingStatus === "invited") {
    // Sent back after a submission: the member has a new link and a note.
    return reviewOutcome === "correction" ? "Correction requested" : "Invited";
  }
  if (onboardingStatus === "submitted") return "Awaiting approval";
  if (onboardingStatus === "rejected") return "Rejected";
  return "Inactive";
}

/**
 * Holds an open onboarding link, so Resend and the short invite form apply:
 * a fresh invite, or one sent back for correction.
 */
export function isAwaitingMemberOnboarding(status: StaffStatus): boolean {
  return status === "Invited" || status === "Correction requested";
}

export interface StaffRow {
  id: string;
  name: string;
  email: string;
  phone: string;
  role: string;
  /** On a pharmacy role: works in the pharmacy app only, never the EMR. */
  pharmacyOnly?: boolean;
  department: string;
  designation: string;
  specialization: string;
  licenseNo: string;
  status: StaffStatus;
  staffType: string;
  lastActive: string;
  joinedDate: string;
  avatar: string;
  workingDays: string;
  workingHours: string;
  consultationFee: number;
  experience: string;
  qualification: string;
  branch: string;
  bio: string;
  departmentId: string;
  branchId: string;
  roleId: string;
  emergencyContactName: string;
  emergencyContactPhone: string;
  emergencyContactRelation: string;
}

const toInitials = (fullName: string) =>
  fullName
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join("") || "NA";

const formatFullName = (
  firstName?: string | null,
  lastName?: string | null,
  fallback?: string,
) => {
  const fullName = [firstName, lastName].filter(Boolean).join(" ").trim();
  return fullName || fallback || "Unknown";
};

const formatRelative = (value?: string | Date | null) => {
  if (!value) {
    return "-";
  }

  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return "-";
  }

  return `${formatDistanceToNowStrict(parsed)} ago`;
};

/**
 * When this person was last actually here.
 *
 * "Never" rather than a dash or a borrowed date, because the distinction is the
 * whole point of the column. It used to read `updatedAt`, so a doctor created
 * this morning and never signed in reported "6 hours ago" as though they had
 * been working — which is what was reported from the clinic. A null
 * `lastLoginAt` means exactly one thing, and saying it plainly is more useful
 * to an administrator than any timestamp would be.
 */
const formatLastActive = (value?: string | Date | null) =>
  value ? formatRelative(value) : "Never";

const formatJoinedDate = (value?: string | Date | null) => {
  if (!value) {
    return "-";
  }

  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return "-";
  }

  return parsed.toLocaleDateString("en-US", {
    month: "short",
    day: "2-digit",
    year: "numeric",
  });
};

const roleToStaffType = (roleName?: string | null) => {
  const normalized = (roleName || "").toLowerCase();
  if (normalized.includes("doctor")) return "Doctor";
  if (normalized.includes("nurse")) return "Nurse";
  return "Staff";
};

export const mapUserListItemToStaffRow = (user: UserListEntity): StaffRow => {
  const name = formatFullName(
    user.profile?.firstName,
    user.profile?.lastName,
    user.email,
  );

  return {
    id: user.id,
    name,
    email: user.email,
    phone: user.profile?.phoneNumber ?? "",
    role: user.role?.name ?? "",
    pharmacyOnly: user.role?.scope === "pharmacy",
    department: user.profile?.department ?? "",
    designation: user.profile?.designation ?? user.profile?.jobRole ?? "",
    specialization: user.profile?.specialization ?? "",
    licenseNo: "",
    status: resolveStaffStatus(
      user.isActive,
      (user.profile as { onboardingStatus?: string } | null | undefined)
        ?.onboardingStatus,
      (
        user.profile as
          { onboardingReviewOutcome?: string | null } | null | undefined
      )?.onboardingReviewOutcome,
    ),
    staffType: roleToStaffType(user.role?.name),
    lastActive: formatLastActive(user.lastLoginAt),
    joinedDate: formatJoinedDate(user.createdAt),
    avatar: toInitials(name),
    workingDays: "",
    workingHours: "",
    consultationFee: 0,
    experience: "",
    qualification: "",
    branch: user.profile?.branch ?? "",
    bio: user.profile?.bio ?? "",
    departmentId: "",
    branchId: "",
    roleId: user.roleId ?? "",
    emergencyContactName: "",
    emergencyContactPhone: "",
    emergencyContactRelation: "",
  };
};

export const mapUserDetailToStaffRow = (user: UserItem): StaffRow => {
  const name =
    user.fullName || formatFullName(user.firstName, user.lastName, user.email);

  return {
    id: user.id,
    name,
    email: user.email,
    phone: user.phoneNumber ?? "",
    role: user.roleName ?? "",
    department: user.departmentName ?? "",
    designation: user.designation ?? user.username ?? "",
    specialization: user.specialization ?? "",
    licenseNo: user.licenseNo ?? "",
    status: resolveStaffStatus(
      user.isActive,
      (user.staffOnboarding as { onboardingStatus?: string } | null | undefined)
        ?.onboardingStatus,
      (
        user.staffOnboarding as
          { onboardingReviewOutcome?: string | null } | null | undefined
      )?.onboardingReviewOutcome,
    ),

    staffType: roleToStaffType(user.roleName),
    lastActive: formatLastActive(user.lastLoginAt),
    joinedDate: formatJoinedDate(user.createdAt),
    avatar: toInitials(name),
    workingDays: user.workingDays ?? "",
    workingHours: user.workingHours ?? "",
    consultationFee: user.consultationFee ?? 0,
    experience: user.experience ?? "",
    qualification: user.qualification ?? "",
    branch: user.branchName ?? "",
    bio: user.bio ?? "",
    departmentId: user.departmentId ?? "",
    branchId: user.branchId ?? "",
    roleId: user.roleId ?? "",
    emergencyContactName: user.emergencyContactName ?? "",
    emergencyContactPhone: user.emergencyContactPhone ?? "",
    emergencyContactRelation: user.emergencyContactRelation ?? "",
  };
};
