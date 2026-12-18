"use client";

import * as React from "react";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "./alert-dialog";
import { createConfirmStore, type ConfirmOptions } from "./confirm-store";
import { cn } from "./utils";

/**
 * One confirmation box for the whole app. Any action that deletes, cancels,
 * deactivates or otherwise cannot simply be undone asks first:
 *
 *   if (!(await confirmAction({ title: `Delete room ${name}?` }))) return;
 */
const store = createConfirmStore();
let mountedHosts = 0;

export function confirmAction(options: ConfirmOptions): Promise<boolean> {
  if (mountedHosts === 0 && typeof window !== "undefined") {
    // No host on this page (should not happen): never act without asking.
    return Promise.resolve(window.confirm(options.title));
  }
  return store.request(options);
}

/** Hook form of `confirmAction`, for components that prefer hooks. */
export function useConfirm() {
  return confirmAction;
}

/** Rendered once, in the root layout. */
export function ConfirmHost() {
  const options = React.useSyncExternalStore(store.subscribe, store.current, () => null);

  React.useEffect(() => {
    mountedHosts += 1;
    return () => {
      mountedHosts -= 1;
    };
  }, []);

  return (
    <AlertDialog
      open={options !== null}
      onOpenChange={(open) => {
        if (!open) store.answer(false);
      }}
    >
      {options ? (
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{options.title}</AlertDialogTitle>
            {options.description ? (
              <AlertDialogDescription>{options.description}</AlertDialogDescription>
            ) : null}
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => store.answer(false)}>
              {options.cancelLabel}
            </AlertDialogCancel>
            <AlertDialogAction
              className={cn(
                options.destructive &&
                  "bg-red-600 text-white hover:bg-red-700 focus-visible:ring-red-600/40",
              )}
              onClick={() => store.answer(true)}
            >
              {options.confirmLabel}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      ) : null}
    </AlertDialog>
  );
}
