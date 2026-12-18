const HEADER_PIN_PREFERENCE_KEY = "kv-tenant-header-pinned";
const APPOINTMENT_SIDEBAR_PIN_PREFERENCE_KEY =
  "kv-tenant-appointment-sidebar-pinned";
export const FILTER_PANEL_PREFERENCE_KEY = "kv-tenant-filter-panel-open";
const NAV_RAIL_PREFERENCE_KEY = "kv-tenant-nav-rail";

type StorageLike = Pick<Storage, "getItem" | "setItem">;

function readBooleanPreference(
  key: string,
  defaultValue: boolean,
  storage?: StorageLike | null,
): boolean {
  if (!storage) return false;

  try {
    const storedValue = storage.getItem(key);

    if (storedValue === null) {
      return defaultValue;
    }

    return storedValue === "true";
  } catch {
    return false;
  }
}

function writeBooleanPreference(
  key: string,
  pinned: boolean,
  storage?: StorageLike | null,
) {
  if (!storage) return;

  try {
    storage.setItem(key, String(pinned));
  } catch {
    // Ignore storage write failures so the dashboard still works in restricted browsers.
  }
}

export function readHeaderPinPreference(storage?: StorageLike | null): boolean {
  return readBooleanPreference(HEADER_PIN_PREFERENCE_KEY, true, storage);
}

export function writeHeaderPinPreference(
  pinned: boolean,
  storage?: StorageLike | null,
) {
  writeBooleanPreference(HEADER_PIN_PREFERENCE_KEY, pinned, storage);
}

export function readAppointmentSidebarPinPreference(
  storage?: StorageLike | null,
): boolean {
  return readBooleanPreference(
    APPOINTMENT_SIDEBAR_PIN_PREFERENCE_KEY,
    true,
    storage,
  );
}

export function writeAppointmentSidebarPinPreference(
  pinned: boolean,
  storage?: StorageLike | null,
) {
  writeBooleanPreference(
    APPOINTMENT_SIDEBAR_PIN_PREFERENCE_KEY,
    pinned,
    storage,
  );
}

/**
 * Whether a page's filter panel starts open. Defaults to open so filters are
 * visible without hunting for the toggle; changed from Administration →
 * General → Filters.
 */
export function readFilterPanelPreference(
  storage?: StorageLike | null,
): boolean {
  // Unlike the pin preferences, "no storage" (server render) must still yield
  // the default rather than false — otherwise the panel would render closed on
  // the server and open on hydration.
  if (!storage) return true;

  try {
    const storedValue = storage.getItem(FILTER_PANEL_PREFERENCE_KEY);
    return storedValue === null ? true : storedValue === "true";
  } catch {
    return true;
  }
}

export function writeFilterPanelPreference(
  isOpen: boolean,
  storage?: StorageLike | null,
) {
  writeBooleanPreference(FILTER_PANEL_PREFERENCE_KEY, isOpen, storage);
}

/**
 * Whether the navigation rail is on screen.
 *
 * Three values rather than a switch, because two things have an opinion: the
 * person, through the toolbar button, and the screen, when it asks for the
 * whole width (see `useFullWidthWorkspace`).
 *
 * - `auto` — the default. Visible, unless the screen showing has asked for the
 *   width, which is what lets a calendar hide it without the person losing it
 *   everywhere else.
 * - `hidden` — the person put it away. It stays away until they bring it back.
 * - `shown` — the person brought it back while a screen was asking for the
 *   width. It only outranks that screen, and lapses to `auto` when the screen
 *   goes, so the next calendar still hides it.
 */
export type NavRailPreference = "auto" | "shown" | "hidden";

export function readNavRailPreference(
  storage?: StorageLike | null,
): NavRailPreference {
  if (!storage) return "auto";

  try {
    // `shown` is deliberately not a stored value: it answers one screen's
    // request for the width, and that request does not outlive the screen.
    return storage.getItem(NAV_RAIL_PREFERENCE_KEY) === "hidden"
      ? "hidden"
      : "auto";
  } catch {
    return "auto";
  }
}

export function writeNavRailPreference(
  preference: NavRailPreference,
  storage?: StorageLike | null,
) {
  if (!storage) return;

  try {
    storage.setItem(
      NAV_RAIL_PREFERENCE_KEY,
      preference === "hidden" ? "hidden" : "auto",
    );
  } catch {
    // Ignore storage write failures so the dashboard still works in restricted browsers.
  }
}
