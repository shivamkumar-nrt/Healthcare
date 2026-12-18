"use client";

import { X } from "lucide-react";

/**
 * The way out of a modal that hosts a whole screen.
 *
 * Where the screen has a header of its own, the button belongs *in* that header
 * beside the screen's own actions — one bar carrying the title, the actions and
 * the close, rather than a strip of chrome stacked on top of a second one. That
 * is what `ModalCloseButton` is for, and `PageHeader` renders it when it finds
 * itself inside a route modal.
 *
 * `ModalCloseBar` is the fallback for the cases with no such header to join —
 * a permission refusal, or a screen that draws its own layout — so a dialog is
 * never left without a way out.
 */

export function ModalCloseButton({
  onClose,
  label = "Close",
}: {
  onClose: () => void;
  label?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClose}
      aria-label={label}
      title={label}
      /*
       * Red on hover. Closing is the one destructive thing here — on a
       * half-filled form it discards the lot — so it should stop looking like
       * every other neutral icon button the moment the pointer is on it.
       */
      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-gray-500 transition-colors hover:bg-red-50 hover:text-red-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-primary)] dark:text-zinc-400 dark:hover:bg-red-500/10 dark:hover:text-red-400"
    >
      <X className="h-4 w-4" />
    </button>
  );
}

export function ModalCloseBar({
  onClose,
  label = "Close",
}: {
  onClose: () => void;
  label?: string;
}) {
  return (
    <div className="sticky top-0 z-40 flex h-9 shrink-0 items-center justify-end border-b border-gray-200 bg-white px-2 dark:border-zinc-800 dark:bg-black">
      <ModalCloseButton onClose={onClose} label={label} />
    </div>
  );
}

/**
 * Breathing room under the last thing in a scrolling modal.
 *
 * A real element rather than `pb-*` on the dialog: bottom padding on a scroll
 * container is not reliably added to its scrollable overflow — it produced a
 * gap in one of these modals and none at all in another, whose content sits in
 * a `min-h-full` wrapper. A spacer scrolls like any other content, so it always
 * lands under the final row of buttons.
 */
export function ModalBottomSpacer() {
  return <div aria-hidden className="h-4 shrink-0" />;
}
