"use client";

import { useEffect } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  procedureInventoryService,
  type ProcedureInventoryPurchaseOrder,
} from "@/services/procedure-inventory.service";
import {
  buildReceivePurchaseOrderDefaultValues,
  buildReceivePurchaseOrderPayload,
  receivePurchaseOrderSchema,
  type ReceivePurchaseOrderFormValues,
} from "./procedure-purchase-orders.helpers";
import { mapProcedureInventoryServerError } from "./procedure-inventory-ui";

interface ProcedurePurchaseOrderReceiveDialogProps {
  order: ProcedureInventoryPurchaseOrder | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onReceived: (order: ProcedureInventoryPurchaseOrder) => void;
}

export function ProcedurePurchaseOrderReceiveDialog({
  order,
  open,
  onOpenChange,
  onReceived,
}: ProcedurePurchaseOrderReceiveDialogProps) {
  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<ReceivePurchaseOrderFormValues>({
    resolver: zodResolver(receivePurchaseOrderSchema),
    defaultValues: order
      ? buildReceivePurchaseOrderDefaultValues(order)
      : { receivedDate: "", items: [] },
  });

  useEffect(() => {
    if (order && open) {
      reset(buildReceivePurchaseOrderDefaultValues(order));
    }
  }, [open, order, reset]);

  const onSubmit = async (values: ReceivePurchaseOrderFormValues) => {
    if (!order) {
      return;
    }

    try {
      const updated = await procedureInventoryService.receivePurchaseOrder(
        order.id,
        buildReceivePurchaseOrderPayload(values),
      );
      toast.success(`Purchase order "${updated.code}" received`);
      onReceived(updated);
      onOpenChange(false);
    } catch (error) {
      const message = mapProcedureInventoryServerError(
        error,
        ["receivedDate", "items"],
        setError,
      );
      toast.error(message);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        /* Receiving stock is a form with typed quantities in it. Consistent
           with every other procedure dialog, only the close button and Cancel
           leave it — a click on the list behind must not discard the counts. */
        onInteractOutside={(event) => event.preventDefault()}
        onEscapeKeyDown={(event) => event.preventDefault()}
        className="sm:max-w-2xl bg-white dark:bg-black border-gray-200 dark:border-zinc-800"
      >
        <DialogHeader>
          <DialogTitle>Receive Purchase Order</DialogTitle>
          <DialogDescription>
            Enter received quantities for this delivery.
          </DialogDescription>
        </DialogHeader>

        {order ? (
          <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
            {errors.root?.message ? (
              <p className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-600 dark:border-red-900/60 dark:bg-red-950/30">
                {errors.root.message}
              </p>
            ) : null}

            <div>
              <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                Received Date
              </Label>
              <Input type="date" {...register("receivedDate")} />
              {errors.receivedDate?.message ? (
                <p className="mt-1 text-xs text-red-500">
                  {errors.receivedDate.message}
                </p>
              ) : null}
            </div>

            <div className="overflow-x-auto rounded-lg border border-gray-200 dark:border-zinc-800">
              <table className="min-w-full text-sm">
                <thead className="bg-gray-50 dark:bg-zinc-900/60 text-xs text-gray-500 dark:text-zinc-400">
                  <tr>
                    <th className="px-4 py-3 text-left font-medium">Consumable</th>
                    <th className="px-4 py-3 text-right font-medium">Ordered</th>
                    <th className="px-4 py-3 text-right font-medium">Received</th>
                    <th className="px-4 py-3 text-right font-medium">This Delivery</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-200 dark:divide-zinc-800">
                  {order.items.map((line, index) => {
                    const remainingQty = Math.max(line.qty - line.receivedQty, 0);
                    return (
                      <tr key={line.id}>
                        <td className="px-4 py-3 text-gray-900 dark:text-white">
                          {line.consumableName}
                          <input
                            type="hidden"
                            {...register(`items.${index}.itemId`)}
                          />
                          <input
                            type="hidden"
                            value={remainingQty}
                            {...register(`items.${index}.maxReceivableQty`, {
                              valueAsNumber: true,
                            })}
                          />
                        </td>
                        <td className="px-4 py-3 text-right text-gray-600 dark:text-zinc-300">
                          {line.qty}
                          {line.unit ? ` ${line.unit}` : ""}
                        </td>
                        <td className="px-4 py-3 text-right text-gray-600 dark:text-zinc-300">
                          {line.receivedQty}
                          {line.unit ? ` ${line.unit}` : ""}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <Input
                            type="number"
                            min="0"
                            max={remainingQty}
                            className="ml-auto h-8 w-24 text-right"
                            {...register(`items.${index}.receivedQty`)}
                          />
                          {errors.items?.[index]?.receivedQty?.message ? (
                            <p className="mt-1 text-xs text-red-500">
                              {errors.items[index]?.receivedQty?.message}
                            </p>
                          ) : null}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {typeof errors.items?.message === "string" ? (
              <p className="text-xs text-red-500">{errors.items.message}</p>
            ) : null}

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => onOpenChange(false)}
                disabled={isSubmitting}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={isSubmitting}>
                Receive
              </Button>
            </DialogFooter>
          </form>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
