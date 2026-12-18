"use client";

import * as React from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { XIcon } from "lucide-react";

import { guardAgainstOtherLayers } from "./dialog-layers";
import { cn } from "./utils";

/**
 * The look every modal shares, taken from the Appointment Booking wizard:
 * a rounded teal band carrying the title, a one-line description and the
 * close button, over a white body, with the actions in a footer under a rule.
 *
 * Exported so a dialog that has to build its own header (a sticky header, a
 * header with extra chips or actions) can wear the same band.
 */
export const MODAL_HEADER_BAND_CLASS =
  "relative rounded-xl bg-[linear-gradient(135deg,var(--procedure),var(--consult))] px-6 py-4 pr-14 text-left text-white [&_[data-slot=dialog-description]]:text-xs [&_[data-slot=dialog-description]]:text-white/85 [&_[data-slot=alert-dialog-description]]:text-xs [&_[data-slot=alert-dialog-description]]:text-white/85";

/** The round close button that sits inside the band. */
export const MODAL_HEADER_CLOSE_CLASS =
  "absolute top-1/2 right-4 inline-flex size-8 -translate-y-1/2 items-center justify-center rounded-full border border-white/40 bg-white/15 text-white transition-colors hover:bg-white/25 focus-visible:ring-2 focus-visible:ring-white/70 focus-visible:outline-hidden disabled:pointer-events-none [&_svg]:size-4";

/**
 * Width for every large, information-heavy modal (booking, appointment and
 * procedure popups, records, detail views): the same frame as the Patient
 * Detail modal (`PATIENT_MODAL_CONTENT_CLASS`), so the big ones line up.
 * Height is a cap, not fixed - a short wide modal does not stretch.
 */
export const MODAL_WIDE_SIZE_CLASS =
  "w-[92vw] max-w-[1560px] sm:max-w-[1560px] max-h-[90dvh]";

/** The footer every modal ends with: actions on the right, under a rule. */
export const MODAL_FOOTER_CLASS =
  "flex flex-col-reverse gap-2 border-t border-border pt-4 sm:flex-row sm:items-center sm:justify-end";

function Dialog({
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Root>) {
  return <DialogPrimitive.Root data-slot="dialog" {...props} />;
}

function DialogTrigger({
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Trigger>) {
  return <DialogPrimitive.Trigger data-slot="dialog-trigger" {...props} />;
}

function DialogPortal({
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Portal>) {
  return <DialogPrimitive.Portal data-slot="dialog-portal" {...props} />;
}

function DialogClose({
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Close>) {
  return <DialogPrimitive.Close data-slot="dialog-close" {...props} />;
}

function DialogOverlay({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Overlay>) {
  return (
    <DialogPrimitive.Overlay
      data-slot="dialog-overlay"
      className={cn(
        "data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 fixed inset-0 z-50 bg-black/50 backdrop-blur-[2px]",
        className,
      )}
      {...props}
    />
  );
}

function DialogContent({
  className,
  children,
  /**
   * The built-in close button sits `absolute` in the corner with no stacking
   * context of its own, so a dialog whose content has its own sticky header
   * paints straight over it — the button is present and clickable in the
   * accessibility tree while being invisible on screen, which is worse than
   * not having one. Those dialogs turn this off and place their own.
   */
  showCloseButton = true,
  ref,
  onEscapeKeyDown,
  onPointerDownOutside,
  onFocusOutside,
  onInteractOutside,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Content> & {
  showCloseButton?: boolean;
}) {
  /*
   * A modal stacked over this one owns its own events. Radix keeps a nested
   * child dialog in order by itself, but not a sibling dialog (focus moving
   * into it reads as "focus outside" here) nor a hand-built overlay inside
   * this one (its Escape reaches this dialog). Either way the dialog
   * underneath closed with the one on top; these guards cancel such an event
   * before it can dismiss this one, or reach the caller's own callback.
   */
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
    <DialogPortal data-slot="dialog-portal">
      <DialogOverlay />
      <DialogPrimitive.Content
        ref={setContentRef}
        data-slot="dialog-content"
        data-show-close={showCloseButton ? "true" : "false"}
        className={cn(
          "group/dialog bg-background data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 fixed top-[50%] left-[50%] z-50 grid w-full grid-cols-[minmax(0,1fr)] max-w-[calc(100%-2rem)] translate-x-[-50%] translate-y-[-50%] gap-4 rounded-sm border border-stone-200 dark:border-stone-800 p-5 shadow-none duration-200 sm:max-w-lg",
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
        {/* The corner button only for dialogs without a visible header band;
            a band carries its own close button (see DialogHeader). */}
        {showCloseButton ? (
        <DialogPrimitive.Close className="ring-offset-background focus:ring-ring data-[state=open]:bg-accent data-[state=open]:text-muted-foreground absolute top-4 right-4 rounded-xs opacity-70 transition-opacity hover:opacity-100 focus:ring-2 focus:ring-offset-2 focus:outline-hidden disabled:pointer-events-none group-has-[[data-slot=dialog-header]:not(.sr-only)]/dialog:hidden [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4">
          <XIcon />
          <span className="sr-only">Close</span>
        </DialogPrimitive.Close>
        ) : null}
      </DialogPrimitive.Content>
    </DialogPortal>
  );
}

/**
 * The teal header band. It carries the dialog's close button, so the dialog's
 * corner button is hidden whenever a visible header is present; a dialog that
 * opted out of closing (`showCloseButton={false}`) gets none here either.
 */
function DialogHeader({
  className,
  children,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="dialog-header"
      className={cn("flex flex-col gap-1", MODAL_HEADER_BAND_CLASS, className)}
      {...props}
    >
      {children}
      <DialogPrimitive.Close
        className={cn(
          MODAL_HEADER_CLOSE_CLASS,
          "group-data-[show-close=false]/dialog:hidden",
        )}
      >
        <XIcon />
        <span className="sr-only">Close</span>
      </DialogPrimitive.Close>
    </div>
  );
}

function DialogFooter({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="dialog-footer"
      className={cn(MODAL_FOOTER_CLASS, className)}
      {...props}
    />
  );
}

function DialogTitle({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Title>) {
  return (
    <DialogPrimitive.Title
      data-slot="dialog-title"
      className={cn("text-lg leading-tight font-semibold tracking-tight", className)}
      {...props}
    />
  );
}

function DialogDescription({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Description>) {
  return (
    <DialogPrimitive.Description
      data-slot="dialog-description"
      className={cn("text-muted-foreground text-sm", className)}
      {...props}
    />
  );
}

export {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogOverlay,
  DialogPortal,
  DialogTitle,
  DialogTrigger,
};