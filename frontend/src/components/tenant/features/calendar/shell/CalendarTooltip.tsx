"use client";

import * as React from "react";

import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/components/ui/utils";

/**
 * The calendar's tooltip for icon-only controls, in place of a native `title`.
 *
 * A disabled button fires no pointer events, so the tooltip would never open
 * on one — and that is exactly when it explains itself ("No phone number on
 * file"). So a disabled control is hung off a wrapper span instead; pass
 * `wrapperClassName` when the wrapper has to fill a grid cell or flex slot the
 * button used to fill.
 */
export function CalendarTooltip({
  label,
  children,
  side = "top",
  disabled = false,
  wrapperClassName,
}: {
  label?: React.ReactNode;
  children: React.ReactElement;
  side?: "top" | "right" | "bottom" | "left";
  disabled?: boolean;
  wrapperClassName?: string;
}) {
  if (!label) {
    return children;
  }

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        {disabled ? (
          <span tabIndex={0} className={cn("inline-flex", wrapperClassName)}>
            {children}
          </span>
        ) : (
          children
        )}
      </TooltipTrigger>
      <TooltipContent side={side}>{label}</TooltipContent>
    </Tooltip>
  );
}
