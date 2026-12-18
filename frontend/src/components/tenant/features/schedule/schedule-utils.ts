export function getScheduleRouteBase(pathname: string) {
  return pathname.startsWith("/administration/schedules")
    ? "/administration/schedules"
    : "/team/schedules";
}

/**
 * A doctor's OPD column colour: the one set in Settings › Appearance when there
 * is one, otherwise the colour derived from their id.
 *
 * A `var()` with the derived colour as its fallback, so the calendar page only
 * has to declare `--cal-doctor-<id>` for the doctors a clinic has coloured and
 * every place that draws the lane picks it up.
 */
export function getDoctorCalendarColor(doctorId: string) {
  const fallback = getAvatarColor(doctorId);
  return /^[0-9a-f-]+$/i.test(doctorId)
    ? `var(--cal-doctor-${doctorId.toLowerCase()}, ${fallback})`
    : fallback;
}

export function getAvatarColor(seed: string) {
  const colors = [
    "#915287",
    "#e74c8b",
    "#10b981",
    "#f59e0b",
    "#8b5cf6",
    "#ef4444",
    "#06b6d4",
    "#84cc16",
  ];

  const total = seed.split("").reduce((sum, char) => sum + char.charCodeAt(0), 0);
  return colors[total % colors.length] ?? colors[0];
}
