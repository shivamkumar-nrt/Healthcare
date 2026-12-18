import { z } from "zod";
import type { ProcedureInventoryPurchaseOrder } from "@/services/procedure-inventory.service";

export type ProcedurePurchaseOrderStatus =
  ProcedureInventoryPurchaseOrder["status"];

export const receivePurchaseOrderSchema = z
  .object({
    receivedDate: z.string().trim().optional().or(z.literal("")),
    items: z.array(
      z.object({
        itemId: z.string().trim().min(1, "Item is required"),
        receivedQty: z
          .string()
          .trim()
          .min(1, "Quantity is required")
          .refine((value) => Number.isInteger(Number(value)), {
            message: "Quantity must be a whole number",
          })
          .refine((value) => Number(value) >= 0, {
            message: "Quantity cannot be negative",
          }),
        maxReceivableQty: z.number().int().min(0),
      }),
    ),
  })
  .superRefine((values, context) => {
    const totalReceived = values.items.reduce(
      (sum, item) => sum + Number(item.receivedQty || 0),
      0,
    );

    if (totalReceived <= 0) {
      context.addIssue({
        code: "custom",
        path: ["items"],
        message: "Enter at least one quantity to receive",
      });
    }

    values.items.forEach((item, index) => {
      if (Number(item.receivedQty || 0) > item.maxReceivableQty) {
        context.addIssue({
          code: "custom",
          path: ["items", index, "receivedQty"],
          message: `Cannot receive more than ${item.maxReceivableQty}`,
        });
      }
    });
  });

export type ReceivePurchaseOrderFormValues = z.infer<
  typeof receivePurchaseOrderSchema
>;

export function canPlaceProcedurePurchaseOrder(
  status: ProcedurePurchaseOrderStatus,
) {
  return status === "Draft";
}

export function canReceiveProcedurePurchaseOrder(
  status: ProcedurePurchaseOrderStatus,
) {
  return status === "Ordered" || status === "Partially Received";
}

export function canCancelProcedurePurchaseOrder(
  status: ProcedurePurchaseOrderStatus,
) {
  return status !== "Received" && status !== "Cancelled";
}

export function buildReceivePurchaseOrderDefaultValues(
  order: ProcedureInventoryPurchaseOrder,
): ReceivePurchaseOrderFormValues {
  return {
    receivedDate: new Date().toISOString().slice(0, 10),
    items: order.items.map((item) => {
      const remainingQty = Math.max(item.qty - item.receivedQty, 0);
      return {
        itemId: item.id,
        receivedQty: String(remainingQty),
        maxReceivableQty: remainingQty,
      };
    }),
  };
}

export function buildReceivePurchaseOrderPayload(
  values: ReceivePurchaseOrderFormValues,
) {
  return {
    receivedDate: values.receivedDate || undefined,
    items: values.items
      .map((item) => ({
        itemId: item.itemId,
        receivedQty: Number(item.receivedQty || 0),
      }))
      .filter((item) => item.receivedQty > 0),
  };
}
