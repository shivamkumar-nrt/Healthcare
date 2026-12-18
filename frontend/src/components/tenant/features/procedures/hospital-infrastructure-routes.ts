/**
 * Where Hospital Infrastructure lives, and where its old addresses go.
 *
 * It was a tab of Procedure Master (`/procedure-master/room-masters/...` and
 * `/procedure-master/rooms/...`); it is its own module now. Every screen sits
 * under the module's single tab so that tab stays highlighted on all of them.
 */

export const HOSPITAL_INFRASTRUCTURE_PATH = "/hospital-infrastructure/manage";
export const HOSPITAL_INFRASTRUCTURE_ROOMS_PATH = `${HOSPITAL_INFRASTRUCTURE_PATH}/rooms`;

/**
 * The new address for an old one, given the segments after `/procedure-master/`
 * (or after `/procedures/`, its even older home). `null` for anything that was
 * never part of Hospital Infrastructure.
 *
 * The bare `/room-masters` address showed the Room Types list, so it goes there.
 */
export function legacyHospitalInfrastructurePath(segments: string[]): string | null {
  const [first, ...rest] = segments;
  if (first === "rooms") {
    return [HOSPITAL_INFRASTRUCTURE_ROOMS_PATH, ...rest].join("/");
  }
  if (first === "room-masters") {
    return rest.length > 0
      ? [HOSPITAL_INFRASTRUCTURE_PATH, ...rest].join("/")
      : `${HOSPITAL_INFRASTRUCTURE_PATH}/room-types`;
  }
  return null;
}
