"use client";

import { usePathname } from "next/navigation";

import { HOSPITAL_INFRASTRUCTURE_ROOMS_PATH } from "./hospital-infrastructure-routes";

/** OPD procedure rooms, managed from Procedure Master. */
export const PROCEDURE_MASTER_ROOMS_PATH = "/procedure-master/rooms";

export type RoomsSection = {
  /** True when the screen was opened from Hospital Infrastructure. */
  inHospitalInfrastructure: boolean;
  /** The rooms list of that section; every room link is built from it. */
  basePath: string;
  /** The section's name, for breadcrumbs. */
  sectionLabel: string;
  /**
   * Where a room is created and edited: always Hospital Infrastructure.
   *
   * A room sits on a floor of a building, and that hierarchy is Hospital
   * Infrastructure's, so it is the one place a room is written. Procedure
   * Master's copy of the list is for finding a room to book against, and its
   * Add and Edit links cross over to here.
   */
  managePath: string;
  /** False in Procedure Master, whose rooms list only reads. */
  canManageHere: boolean;
};

/**
 * Which of the two room sections a shared room screen is rendered in.
 *
 * The same list, form, detail and schedule screens serve OPD procedure rooms
 * (Procedure Master) and ward rooms (Hospital Infrastructure). Every link they
 * build must stay in the section it was opened from, or a user without access
 * to the other section is bounced off a screen they could use a click earlier.
 */
export function roomsSectionFor(pathname: string): RoomsSection {
  const inHospitalInfrastructure = pathname.includes("/hospital-infrastructure/");
  return {
    inHospitalInfrastructure,
    basePath: inHospitalInfrastructure
      ? HOSPITAL_INFRASTRUCTURE_ROOMS_PATH
      : PROCEDURE_MASTER_ROOMS_PATH,
    sectionLabel: inHospitalInfrastructure
      ? "Hospital Infrastructure"
      : "Procedure Master",
    managePath: HOSPITAL_INFRASTRUCTURE_ROOMS_PATH,
    canManageHere: inHospitalInfrastructure,
  };
}

export function useRoomsSection(): RoomsSection {
  return roomsSectionFor(usePathname() ?? "");
}
