/**
 * The frame every full-size patient dialog is drawn in.
 *
 * The patient record and the intake form open the same way, over whatever
 * screen the user was already on, and they are the same object seen two ways —
 * so they are the same size. Held as one string rather than two matching ones
 * because "the same as the detail modal" is a fact that has to survive the next
 * edit, and two numbers that merely happen to agree do not.
 *
 * What the parts are for:
 *
 * - Centring is NOT here, and must not be added. The base `DialogContent` is
 *   `fixed` at 50/50 and pulled back by half its own size, so it centres itself
 *   on both axes at any size. A margin, a `top` or an `inset` in this string
 *   would fight that and land the dialog off-centre.
 *
 * - `90dvh`, not `vh`. On a phone `vh` is measured against the viewport with
 *   the browser's toolbars *retracted*, so a dialog sized in `vh` is taller
 *   than the screen actually showing it — and the intake form's footer, which
 *   holds Save, would sit under the address bar. `dvh` follows the toolbars as
 *   they come and go.
 *
 * - The width is a cap, not a width: 92vw is what it takes on a laptop, and
 *   1560px is where it stops rather than growing into a full-screen page again
 *   on a 4K display. 1560 is `JOURNEY_LAYOUT_MAX_WIDTH.modal` — the cap the
 *   patient record puts on its own two columns when shown this way — and a test
 *   holds the two equal, because a dialog wider than the record inside it
 *   centres that record in dead gutters at both edges.
 *
 * - The cap is repeated on `sm:max-w-*` because the base `DialogContent` sets
 *   `sm:max-w-lg`, which would otherwise win at the breakpoint where it applies
 *   and snap the dialog to 32rem.
 *
 * - `overflow-hidden` keeps the dialog's own scroller as the one that moves,
 *   which is what the record's sticky identity bar and the form's sticky footer
 *   pin to; without it the content squares off the rounded corners.
 *
 * Written out in full rather than assembled from parts: Tailwind generates
 * classes by scanning source text, and a name built at runtime is never
 * emitted.
 */
export const PATIENT_MODAL_CONTENT_CLASS =
  "flex h-[90dvh] w-[92vw] max-w-[1560px] flex-col gap-0 overflow-hidden p-0 sm:max-w-[1560px]";
