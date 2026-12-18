"use client";

import { X } from "lucide-react";
import {
  DialogDescription,
  DialogTitle,
  MODAL_HEADER_BAND_CLASS,
  MODAL_HEADER_CLOSE_CLASS,
} from "@/components/ui/dialog";

/**
 * The header of a modal that hosts a whole screen (the procedure detail, the
 * procedure record): the same teal band every other modal opens with, carrying
 * the dialog's title, a one-line description and the way out.
 *
 * Sticky, because these screens are long and scroll inside the dialog — a way
 * out that scrolls off the top is not a way out. The white strip around the
 * band keeps the content scrolling underneath from showing round its corners.
 */
export function ModalHeaderBand({
  title,
  description,
  onClose,
  label = "Close",
}: {
  title: string;
  description?: string;
  onClose: () => void;
  label?: string;
}) {
  return (
    <div className="sticky top-0 z-40 shrink-0 bg-background px-5 pt-5">
      <div className={`flex flex-col gap-1 ${MODAL_HEADER_BAND_CLASS}`}>
        <DialogTitle>{title}</DialogTitle>
        {description ? (
          <DialogDescription className="text-xs font-light sm:text-xs">
            {description}
          </DialogDescription>
        ) : null}
        <button
          type="button"
          onClick={onClose}
          aria-label={label}
          title={label}
          className={MODAL_HEADER_CLOSE_CLASS}
        >
          <X />
        </button>
      </div>
    </div>
  );
}
