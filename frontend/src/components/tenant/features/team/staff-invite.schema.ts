import { z } from "zod";

/**
 * What an administrator fills in to invite a staff member. Everything else on
 * the staff record is completed by the member from the emailed link.
 */
export const staffInviteSchema = z.object({
  fullName: z.string().trim().min(2, "Enter the staff member's full name"),
  email: z.string().trim().email("Enter a valid work email"),
  roleId: z.string().min(1, "Choose a role"),
  designation: z.string().trim().max(120).optional(),
  primaryBranchId: z.string().min(1, "Choose the primary branch"),
  departmentId: z.string().optional(),
});

export type StaffInviteValues = z.infer<typeof staffInviteSchema>;

export const emptyStaffInviteValues: StaffInviteValues = {
  fullName: "",
  email: "",
  roleId: "",
  designation: "",
  primaryBranchId: "",
  departmentId: "",
};

/**
 * Department is required for a doctor, as on submit; the member's onboarding
 * form no longer asks for it, so the clinic sets it here (16-10-2026).
 */
export function getStaffInviteDepartmentError(
  values: Pick<StaffInviteValues, "departmentId">,
  isDoctor: boolean,
): string | null {
  return isDoctor && !values.departmentId?.trim()
    ? "Department is required for doctors"
    : null;
}

/**
 * Designation is required for a doctor: the server asks for it when the
 * member submits, and the member's form does not let them set it.
 */
export function getStaffInviteDesignationError(
  values: Pick<StaffInviteValues, "designation">,
  isDoctor: boolean,
): string | null {
  return isDoctor && !values.designation?.trim()
    ? "Designation is required for doctors"
    : null;
}

/** Which invite field a server refusal is about, so it can be shown there. */
export function resolveStaffInviteErrorField(
  message: string,
): keyof StaffInviteValues | null {
  const lowered = message.toLowerCase();
  if (lowered.includes("email")) return "email";
  if (lowered.includes("role")) return "roleId";
  if (lowered.includes("branch")) return "primaryBranchId";
  if (lowered.includes("designation")) return "designation";
  if (lowered.includes("department")) return "departmentId";

  if (lowered.includes("name")) return "fullName";
  return null;
}
