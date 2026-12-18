"use client";

import * as React from "react";
import * as SheetPrimitive from "@radix-ui/react-dialog";
import { XIcon } from "lucide-react";

import { guardAgainstOtherLayers } from "./dialog-layers";
import {
  SHEET_BRAND_DESCRIPTION_CLASS,
  SHEET_BRAND_HEADER_CLASS,
  SHEET_BRAND_TITLE_CLASS,
} from "./sheet-styles";
import { cn } from "./utils";

function Sheet({ ...props }: React.ComponentProps<typeof SheetPrimitive.Root>) {
  return <SheetPrimitive.Root data-slot="sheet" {...props} />;
}

function SheetTrigger({
  ...props
}: React.ComponentProps<typeof SheetPrimitive.Trigger>) {
  return <SheetPrimitive.Trigger data-slot="sheet-trigger" {...props} />;
}

function SheetClose({
  ...props
}: React.ComponentProps<typeof SheetPrimitive.Close>) {
  return <SheetPrimitive.Close data-slot="sheet-close" {...props} />;
}

function SheetPortal({
  ...props
}: React.ComponentProps<typeof SheetPrimitive.Portal>) {
  return <SheetPrimitive.Portal data-slot="sheet-portal" {...props} />;
}

function SheetOverlay({
  className,
  ...props
}: React.ComponentProps<typeof SheetPrimitive.Overlay>) {
  return (
    <SheetPrimitive.Overlay
      data-slot="sheet-overlay"
      className={cn(
        "data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 fixed inset-0 z-50 bg-black/50",
        className,
      )}
      {...props}
    />
  );
}

function SheetContent({
  className,
  children,
  side = "right",
  ref,
  onEscapeKeyDown,
  onPointerDownOutside,
  onFocusOutside,
  onInteractOutside,
  ...props
}: React.ComponentProps<typeof SheetPrimitive.Content> & {
  side?: "top" | "right" | "bottom" | "left";
}) {
  // A dialog opened over this sheet owns its own events: focus moving into it
  // must not read as "focus outside" and close the sheet underneath. Same
  // guard as DialogContent (see dialog-layers.ts).
  const [own, setOwn] = React.useState<HTMLDivElement | null>(null);
  const setContentRef = React.useCallback(
    (node: HTMLDivElement | null) => {
      setOwn(node);
      if (typeof ref === "function") {
        ref(node);
      } else if (ref) {
        ref.current = node;
      }
    },
    [ref],
  );

  return (
    <SheetPortal>
      <SheetOverlay />
      <SheetPrimitive.Content
        ref={setContentRef}
        data-slot="sheet-content"
        className={cn(
          "group/sheet-content bg-background data-[state=open]:animate-in data-[state=closed]:animate-out fixed z-50 flex flex-col gap-4 shadow-lg transition ease-in-out data-[state=closed]:duration-300 data-[state=open]:duration-500",
          side === "right" &&
            "data-[state=closed]:slide-out-to-right data-[state=open]:slide-in-from-right inset-y-0 right-0 h-full w-3/4 border-l sm:max-w-sm",
          side === "left" &&
            "data-[state=closed]:slide-out-to-left data-[state=open]:slide-in-from-left inset-y-0 left-0 h-full w-3/4 border-r sm:max-w-sm",
          side === "top" &&
            "data-[state=closed]:slide-out-to-top data-[state=open]:slide-in-from-top inset-x-0 top-0 h-auto border-b",
          side === "bottom" &&
            "data-[state=closed]:slide-out-to-bottom data-[state=open]:slide-in-from-bottom inset-x-0 bottom-0 h-auto border-t",
          className,
        )}
        {...props}
        onEscapeKeyDown={guardAgainstOtherLayers(own, onEscapeKeyDown)}
        onPointerDownOutside={guardAgainstOtherLayers(
          own,
          onPointerDownOutside,
        )}
        onFocusOutside={guardAgainstOtherLayers(own, onFocusOutside)}
        onInteractOutside={guardAgainstOtherLayers(own, onInteractOutside)}
      >
        {children}
        {/* On a brand header the close button sits on the band, so it turns white. */}
        <SheetPrimitive.Close
          data-slot="sheet-close-button"
          className="ring-offset-background focus:ring-ring data-[state=open]:bg-secondary group-has-[[data-slot=sheet-header][data-variant=brand]]/sheet-content:data-[state=open]:bg-transparent group-has-[[data-slot=sheet-header][data-variant=brand]]/sheet-content:text-white group-has-[[data-slot=sheet-header][data-variant=brand]]/sheet-content:opacity-90 absolute top-4 right-4 rounded-xs opacity-70 transition-opacity hover:opacity-100 focus:ring-2 focus:ring-offset-2 focus:outline-hidden disabled:pointer-events-none"
        >
          <XIcon className="size-4" />
          <span className="sr-only">Close</span>
        </SheetPrimitive.Close>
      </SheetPrimitive.Content>
    </SheetPortal>
  );
}

/**
 * `variant="brand"` is the standard side-drawer header: the brand gradient
 * band with a white title, description and close button.
 */
function SheetHeader({
  className,
  variant = "default",
  ...props
}: React.ComponentProps<"div"> & { variant?: "default" | "brand" }) {
  return (
    <div
      data-slot="sheet-header"
      data-variant={variant}
      className={cn(
        "group/sheet-header flex flex-col gap-1.5 p-4",
        variant === "brand" && SHEET_BRAND_HEADER_CLASS,
        className,
      )}
      {...props}
    />
  );
}

function SheetFooter({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="sheet-footer"
      className={cn("mt-auto flex flex-col gap-2 p-4", className)}
      {...props}
    />
  );
}

function SheetTitle({
  className,
  ...props
}: React.ComponentProps<typeof SheetPrimitive.Title>) {
  return (
    <SheetPrimitive.Title
      data-slot="sheet-title"
      className={cn(
        "text-foreground font-semibold",
        className,
        SHEET_BRAND_TITLE_CLASS,
      )}
      {...props}
    />
  );
}

function SheetDescription({
  className,
  ...props
}: React.ComponentProps<typeof SheetPrimitive.Description>) {
  return (
    <SheetPrimitive.Description
      data-slot="sheet-description"
      className={cn(
        "text-muted-foreground text-sm",
        className,
        SHEET_BRAND_DESCRIPTION_CLASS,
      )}
      {...props}
    />
  );
}

export {
  Sheet,
  SheetTrigger,
  SheetClose,
  SheetContent,
  SheetHeader,
  SheetFooter,
  SheetTitle,
  SheetDescription,
};
