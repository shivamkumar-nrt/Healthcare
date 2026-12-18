"use client";

import { useRef, type ReactNode } from "react";
import {
  Popover,
  PopoverAnchor,
  PopoverContent,
} from "@/components/ui/popover";

/**
 * The results list under a consultation search bar ("Search symptoms…",
 * "Start typing medicines…", "Start typing a procedure…").
 *
 * Drawn in a portal, as wide as the bar: the consultation sections hide
 * overflow, and a list inside them was cut off at the section's edge. With no
 * room below the bar the list opens above it, and it is never taller than the
 * space it has.
 */
export function SearchBarDropdown({
  open,
  onClose,
  bar,
  children,
}: {
  open: boolean;
  onClose: () => void;
  /** The search icon and input. */
  bar: ReactNode;
  /** The options. */
  children: ReactNode;
}) {
  const anchorRef = useRef<HTMLDivElement>(null);

  return (
    <Popover open={open} onOpenChange={(next) => !next && onClose()}>
      <PopoverAnchor asChild>
        <div ref={anchorRef} className="relative">
          {bar}
        </div>
      </PopoverAnchor>
      <PopoverContent
        align="start"
        sideOffset={4}
        className="w-[var(--radix-popover-trigger-width)] max-h-[min(20rem,var(--radix-popover-content-available-height))] overflow-y-auto rounded-lg border-gray-200 bg-white p-0 py-1 shadow-lg dark:border-zinc-800 dark:bg-zinc-950"
        // The list never takes focus from the bar: typing carries on.
        onOpenAutoFocus={(event) => event.preventDefault()}
        onCloseAutoFocus={(event) => event.preventDefault()}
        // A click back in the bar is not "outside".
        onInteractOutside={(event) => {
          if (anchorRef.current?.contains(event.target as Node))
            event.preventDefault();
        }}
      >
        {children}
      </PopoverContent>
    </Popover>
  );
}
