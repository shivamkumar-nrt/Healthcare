/**
 * The consultation screen's two columns — the workspace on the left, the
 * patient panel on the right — are split by a handle the doctor drags.
 *
 * It used to be held between 40% and 60% of the width, which on a laptop left
 * the handle almost nowhere to go. The limits now are what each side needs to
 * stay usable: the patient panel never narrower than its cards, the workspace
 * never narrower than its form. The medicine table scrolls sideways below that.
 */

export const SIDE_PANEL_DEFAULT_WIDTH = 480;
export const SIDE_PANEL_MIN_WIDTH = 300;
export const WORKSPACE_MIN_WIDTH = 480;
/** How far one arrow-key press moves the handle. */
export const SIDE_PANEL_KEY_STEP = 32;
export const SIDE_PANEL_STORAGE_KEY = "klinivate.consultation.sidePanelWidth";

/**
 * The width the patient panel may take in a split this wide. A container too
 * narrow for both minimums gives the panel its minimum and lets the workspace
 * squeeze.
 */
export function clampSidePanelWidth(next: number, containerWidth: number): number {
  const wanted = Number.isFinite(next) ? Math.round(next) : SIDE_PANEL_DEFAULT_WIDTH;
  if (!(containerWidth > 0)) {
    return Math.max(wanted, SIDE_PANEL_MIN_WIDTH);
  }
  const max = Math.max(SIDE_PANEL_MIN_WIDTH, containerWidth - WORKSPACE_MIN_WIDTH);
  return Math.min(Math.max(wanted, SIDE_PANEL_MIN_WIDTH), max);
}

/** A width saved earlier, or null when there is none worth using. */
export function readStoredSidePanelWidth(raw: string | null | undefined): number | null {
  const value = Number(raw);
  return Number.isFinite(value) && value >= SIDE_PANEL_MIN_WIDTH ? Math.round(value) : null;
}
