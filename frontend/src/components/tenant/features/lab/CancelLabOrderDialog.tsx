"use client";

import { useState } from "react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { joinRefs } from "@/lib/display-ref";

/**
 * "Are you sure?" before a lab order is cancelled.
 *
 * Cancel sat in the row menu and the order's header as a single click that
 * changed the status straight away, so a slip of the mouse cancelled an
 * active order — samples, results and billing with it. Cancelling cannot be
 * undone from the screen, so it is asked once, naming the order.
 */
export function CancelLabOrderDialog({
  order,
  onOpenChange,
  onConfirm,
}: {
  /** The order to cancel; null keeps the dialog closed. */
  order: { id: string; patientName?: string | null } | null;
  onOpenChange: (open: boolean) => void;
  /** Cancels the order; the dialog stays open until it settles. */
  onConfirm: (orderId: string) => Promise<unknown>;
}) {
  const [isCancelling, setIsCancelling] = useState(false);

  return (
    <AlertDialog
      open={Boolean(order)}
      onOpenChange={(open) => {
        if (!isCancelling) onOpenChange(open);
      }}
    >
      <AlertDialogContent className="dark:bg-zinc-950 dark:border-zinc-800">
        <AlertDialogHeader>
          <AlertDialogTitle>{joinRefs(["Cancel lab order", order?.id], " ")}?</AlertDialogTitle>
          <AlertDialogDescription>
            {order?.patientName ? `${order.patientName}'s order` : "This order"}{" "}
            will be marked Cancelled and its tests will not be processed. This
            cannot be undone here.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={isCancelling}>Keep order</AlertDialogCancel>
          <AlertDialogAction
            disabled={isCancelling}
            className="bg-red-600 text-white hover:bg-red-700"
            onClick={async (event) => {
              // Kept open until the request settles, so a failure is not
              // mistaken for a cancellation.
              event.preventDefault();
              if (!order) return;
              setIsCancelling(true);
              try {
                await onConfirm(order.id);
                onOpenChange(false);
              } finally {
                setIsCancelling(false);
              }
            }}
          >
            {isCancelling ? "Cancelling…" : "Yes, cancel order"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
