/**
 * One control per consultation section instead of two switches (17-11-2026).
 *
 * "Enabled" and "Default open" were two switches that both read "Enabled",
 * and the second meant nothing while the first was off. They are one setting
 * with three states, stored as the same two flags so nothing saved changes.
 */
export type ConsultationSectionMode = "hidden" | "collapsed" | "open";

export const CONSULTATION_SECTION_MODE_OPTIONS: {
  value: ConsultationSectionMode;
  label: string;
}[] = [
  { value: "hidden", label: "Hidden" },
  { value: "collapsed", label: "Collapsed" },
  { value: "open", label: "Open" },
];

export function sectionModeOf(state: {
  enabled: boolean;
  defaultOpen: boolean;
}): ConsultationSectionMode {
  if (!state.enabled) return "hidden";
  return state.defaultOpen ? "open" : "collapsed";
}

/**
 * The flags for a mode. Hiding a section keeps whether it opened, so showing
 * it again brings back what the clinic had chosen.
 */
export function sectionStateForMode(
  mode: ConsultationSectionMode,
  previous: { enabled: boolean; defaultOpen: boolean },
): { enabled: boolean; defaultOpen: boolean } {
  if (mode === "hidden") return { ...previous, enabled: false };
  return { enabled: true, defaultOpen: mode === "open" };
}
