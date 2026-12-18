/**
 * Where each master list that an IPD step depends on is filled in.
 *
 * A new clinic meets IPD with empty lists: no beds, no doctors on the branch,
 * no pharmacy, no theatre. An empty dropdown says nothing about why, so every
 * IPD screen that finds one empty shows a notice naming the screen to fix it,
 * with a link for those allowed in (`SetupRequiredNotice`). Keeping the
 * destinations here means one place to change when a master moves.
 */
export type SetupLink = {
  /** Button text, e.g. "Add a pharmacy". */
  label: string;
  /** Tenant path of the screen where the data is added. */
  path: string;
  /** Menu trail shown to someone who cannot open it, e.g. "Pharmacy → Pharmacies". */
  where: string;
};

export const IPD_SETUP_LINKS = {
  hospitalInfrastructure: {
    label: "Set up beds",
    path: "/hospital-infrastructure/manage",
    where: "Hospital Infrastructure",
  },
  wards: {
    label: "Add a ward",
    path: "/hospital-infrastructure/manage/wards",
    where: "Hospital Infrastructure → Wards",
  },
  otRoom: {
    label: "Add an OT room",
    path: "/hospital-infrastructure/manage/rooms/add",
    where: "Hospital Infrastructure → Rooms (type OT)",
  },
  staff: {
    label: "Add staff",
    path: "/administration/staff",
    where: "Administration → Staff",
  },
  departments: {
    label: "Add a department",
    path: "/administration/departments",
    where: "Administration → Departments",
  },
  pharmacies: {
    label: "Add a pharmacy",
    path: "/pharmacy/pharmacies",
    where: "Pharmacy → Pharmacies",
  },
  medicines: {
    label: "Add a medicine",
    path: "/pharmacy/medicines",
    where: "Pharmacy → Medicines",
  },
  stationStores: {
    label: "Set up a station store",
    path: "/pharmacy/indents",
    where: "Pharmacy → Indents (department stores)",
  },
  labTests: {
    label: "Add a lab test",
    path: "/lab/tests",
    where: "Lab → Tests",
  },
  insuranceLinks: {
    label: "Link a policy",
    path: "/insurance/patient-links",
    where: "Insurance → Patient Links",
  },
} as const satisfies Record<string, SetupLink>;

/** What someone without access to the setup screen is told instead of a link. */
export function setupFallbackText(link: SetupLink): string {
  return `Ask an administrator to add it under ${link.where}.`;
}

/** "for Chirayu-1" when a branch is selected, "for this branch" otherwise. */
export function forBranch(branchName: string | null | undefined): string {
  const name = branchName?.trim();
  return name ? `for ${name}` : "for this branch";
}
