// Tenant statuses the backend actually writes (tenants.status is a varchar,
// not a DB enum):
// - active / suspended: admin create + suspend/reactivate
// - inactive: legacy soft-delete marker
// - deleted: derived by the API from deletedAt
// - pending_plan_selection / pending_payment / payment_review: self-onboarding
// There is no "trial" tenant status (trial is a subscription concept).
export const TENANT_STATUS_FILTER_OPTIONS = [
  { value: "active", label: "Active" },
  { value: "pending_payment", label: "Pending payment" },
  { value: "payment_review", label: "Payment review" },
  { value: "pending_plan_selection", label: "Pending plan selection" },
  { value: "suspended", label: "Suspended" },
  { value: "inactive", label: "Inactive" },
  { value: "deleted", label: "Deleted" },
] as const;

export function tenantStatusLabel(value: string | null | undefined): string {
  if (!value) return "Inactive";
  const known = TENANT_STATUS_FILTER_OPTIONS.find((option) => option.value === value);
  if (known) return known.label;
  const spaced = value.replace(/_/g, " ");
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}
