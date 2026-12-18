/**
 * Which modal layer an event belongs to, so a dialog underneath never reacts
 * to something that happened in a dialog stacked over it.
 *
 * Radix already keeps nested dialogs (one rendered as a React child of the
 * other) in order: Escape reaches only the top layer and a click in a child is
 * not "outside" its parent. Two gaps remain, and both closed the dialog
 * underneath along with the one on top:
 *
 * - A dialog opened as a sibling rather than a child: moving focus into it is
 *   a "focus outside" for the dialog below, which then dismisses itself.
 * - A hand-built overlay (`role="dialog"`, `fixed inset-0`) inside a dialog:
 *   Radix does not know it is a layer, so Escape pressed in it closes the
 *   Radix dialog it sits in.
 *
 * Both are the same question — is the event's target inside a dialog layer
 * other than this one? — answered here without touching the DOM APIs beyond
 * `closest`, so it is testable without a browser.
 */
export const DIALOG_LAYER_SELECTOR = [
  '[data-slot="dialog-content"]',
  '[data-slot="alert-dialog-content"]',
  '[data-slot="sheet-content"]',
  '[role="dialog"]',
  '[role="alertdialog"]',
].join(",");

type ClosestCapable = {
  closest: (selector: string) => unknown;
};

function canClosest(value: unknown): value is ClosestCapable {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as { closest?: unknown }).closest === "function"
  );
}

/**
 * True when `target` sits inside a dialog layer that is not `own` — that is,
 * in another modal stacked over (or beside) this one. Such an event belongs
 * to that modal; the dialog underneath must ignore it.
 *
 * A target in no dialog at all (the page behind, `document.body` while
 * nothing is focused) is a real outside interaction and returns false, as
 * does one inside `own` itself.
 */
export function isEventInOtherDialogLayer(
  target: unknown,
  own: unknown,
): boolean {
  if (!canClosest(target)) return false;
  const layer = target.closest(DIALOG_LAYER_SELECTOR);
  if (!layer) return false;
  return layer !== own;
}

/** The event shapes Radix hands to the outside / Escape callbacks. */
type PreventableEvent = {
  target: EventTarget | null;
  defaultPrevented: boolean;
  preventDefault: () => void;
};

/**
 * Wraps a dialog's own outside / Escape callback: an event from another
 * layer is cancelled before the caller's callback sees it, so this dialog
 * stays open; anything else goes to the caller unchanged.
 */
export function guardAgainstOtherLayers<E extends PreventableEvent>(
  /** This dialog's content element (null before it mounts). */
  own: unknown,
  handler: ((event: E) => void) | undefined,
): (event: E) => void {
  return (event) => {
    if (isEventInOtherDialogLayer(event.target, own)) {
      event.preventDefault();
      return;
    }
    handler?.(event);
  };
}
