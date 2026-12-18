/**
 * Whether a press landed outside a popup, for closing it.
 *
 * A Select inside the popup draws its list in a portal on <body>, so the list is
 * not inside the popup in the DOM even though it is on screen. Counted as
 * outside, the popup closed on the press, the Select went with it, and the
 * click that would have picked the option never arrived.
 */
export function isOutsidePopup(target: Element, popup: Element | null): boolean {
  if (popup?.contains(target)) return false;
  return !target.closest?.('[role="listbox"]');
}
