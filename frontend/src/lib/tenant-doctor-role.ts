// Role names that identify a clinician/doctor account across the tenant app.
// Mirrors the backend's `isTenantClinicianRoleName`
// (backend/src/common/constants/tenant-predefined-roles.ts) — the modern
// dermatology / aesthetics clinician roles, matched by exact (normalised) name —
// plus a "doctor" substring for the legacy "Doctor" role and any tenant-defined
// variant. This is the single source of truth for role-name-based doctor
// detection on the frontend (dashboard landing, calendar columns, etc.).
const DOCTOR_CLINICIAN_ROLE_NAMES = [
  "dermatologist",
  "aesthetic consultant",
  "aesthetic consultant / counsellor",
  "therapist",
];

export function isDoctorRoleName(roleName?: string | null): boolean {
  const normalized = (roleName ?? "").trim().toLowerCase();
  if (!normalized) {
    return false;
  }
  return (
    normalized.includes("doctor") ||
    DOCTOR_CLINICIAN_ROLE_NAMES.includes(normalized)
  );
}
