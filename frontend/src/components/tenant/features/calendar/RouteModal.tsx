"use client";

import { ShieldAlert, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ModalBottomSpacer } from "@/components/tenant/dashboard/components/ModalCloseBar";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  MODAL_HEADER_BAND_CLASS,
  MODAL_HEADER_CLOSE_CLASS,
  MODAL_WIDE_SIZE_CLASS,
} from "@/components/ui/dialog";
import { useAuth } from "@/contexts/AuthContext";
import { canAccessTenantPath } from "@/lib/tenant-permissions";

/**
 * A screen that has a route, opened over the screen you were already on.
 *
 * Add, view and edit used to be full-page navigations. Each one threw away the
 * list, its filters and the scroll position, and coming back was a separate
 * act — so a receptionist adding three rooms navigated six times to do it.
 *
 * The permission is not passed in. It is read from the manifest's own rule for
 * the path, which is the same rule the router enforces on that URL and the same
 * one the API enforces behind it. Passing it separately would create a fourth
 * place to state the same fact, and the fourth place is always the one that
 * goes stale — a modal still opening for a role that lost the permission is
 * exactly the failure this indirection removes.
 *
 * A refusal is shown rather than the modal simply not opening. Nothing offers a
 * control the user cannot use — the hosts hide those — so arriving here means
 * something unusual has happened (a permission changed mid-session, a stale
 * tab, a deep link), and silence would read as a broken button.
 */
export function RouteModal({
  open,
  onOpenChange,
  /** The route this modal stands in for, e.g. `/hospital-infrastructure/manage/rooms/add`. */
  path,
  title,
  description,
  /** Wider for a form with two columns; the default suits a single column. */
  size = "default",
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  path: string;
  title: string;
  description?: string;
  size?: "default" | "wide";
  children: React.ReactNode;
}) {
  const { navigationManifest, permissionSlugs, planFeatureSlugs } = useAuth();

  const allowed = canAccessTenantPath(
    navigationManifest,
    path,
    permissionSlugs,
    planFeatureSlugs,
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton={false}
        /*
         * These screens are forms, and half of them are long. A stray click on
         * the page behind — or a hand resting on Escape — used to throw the
         * whole thing away without asking, which is a poor trade for a
         * convenience nobody asked for. Leaving is now a deliberate act: the
         * close button, or a Cancel inside the screen.
         */
        onInteractOutside={(event) => event.preventDefault()}
        onEscapeKeyDown={(event) => event.preventDefault()}
        className={
          size === "wide"
            ? `flex ${MODAL_WIDE_SIZE_CLASS} flex-col gap-0 overflow-y-auto p-0`
            : "flex max-h-[90dvh] w-[min(880px,96vw)] max-w-none flex-col gap-0 overflow-y-auto p-0 sm:max-w-none"
        }
      >
        <DialogTitle className="sr-only">{title}</DialogTitle>
        <DialogDescription className="sr-only">
          {description ?? title}
        </DialogDescription>
        {allowed ? (
          children
        ) : (
          /* A refusal has no screen, so no header to put the close in — it
             carries the modal band itself, on top of its own Close button. */
          <>
            <div className={`m-4 mb-0 ${MODAL_HEADER_BAND_CLASS}`}>
              <p aria-hidden className="text-lg font-semibold tracking-tight">
                {title}
              </p>
              <button
                type="button"
                onClick={() => onOpenChange(false)}
                aria-label="Close"
                title="Close"
                className={MODAL_HEADER_CLOSE_CLASS}
              >
                <X />
              </button>
            </div>
            <div className="flex flex-col items-center gap-3 px-6 py-12 text-center">
              <ShieldAlert className="h-8 w-8 text-amber-500" />
              <div>
                <p
                  className="text-sm text-gray-900 dark:text-white"
                  style={{ fontWeight: 600 }}
                >
                  You do not have access to {title.toLowerCase()}
                </p>
                <p className="mt-1 text-xs text-gray-500 dark:text-zinc-400">
                  Ask an administrator to grant it on your role.
                </p>
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={() => onOpenChange(false)}
              >
                Close
              </Button>
            </div>
          </>
        )}
        <ModalBottomSpacer />
      </DialogContent>
    </Dialog>
  );
}

/**
 * Whether a control that opens a `RouteModal` should be offered at all.
 *
 * The modal refuses on its own, but a button that always opens a refusal is
 * still a button that lies. Hosts use this to hide or disable the control, and
 * the modal's own check remains as the thing that actually enforces it.
 */
export function useCanOpenRoute(path: string): boolean {
  const { navigationManifest, permissionSlugs, planFeatureSlugs } = useAuth();
  return canAccessTenantPath(
    navigationManifest,
    path,
    permissionSlugs,
    planFeatureSlugs,
  );
}
