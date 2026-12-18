import { z } from "zod";
import { MAX_TRANSFER_ITEMS, type ReceiveDecision } from "./transfer.helpers";

export const transferFormSchema = z
  .object({
    sourceBloodBankId: z.string().min(1, "Choose the source blood bank"),
    destinationBloodBankId: z.string().min(1, "Choose the destination blood bank"),
    reason: z.string().trim().max(60, "Reason must be at most 60 characters"),
    remarks: z.string().trim().max(2000, "Remarks must be at most 2000 characters"),
    componentIds: z
      .array(z.string().min(1))
      .min(1, "Add at least one component to transfer")
      .max(
        MAX_TRANSFER_ITEMS,
        `A transfer can carry at most ${MAX_TRANSFER_ITEMS} components`,
      )
      .refine(
        (ids) => new Set(ids).size === ids.length,
        "A component can be added only once",
      ),
  })
  .refine(
    (values) =>
      !values.sourceBloodBankId ||
      !values.destinationBloodBankId ||
      values.sourceBloodBankId !== values.destinationBloodBankId,
    {
      path: ["destinationBloodBankId"],
      message: "Source and destination blood banks must be different",
    },
  );

export type TransferFormValues = z.infer<typeof transferFormSchema>;

export const emptyTransferFormValues: TransferFormValues = {
  sourceBloodBankId: "",
  destinationBloodBankId: "",
  reason: "",
  remarks: "",
  componentIds: [],
};

export function toTransferCreatePayload(values: TransferFormValues) {
  return {
    sourceBloodBankId: values.sourceBloodBankId,
    destinationBloodBankId: values.destinationBloodBankId,
    componentIds: values.componentIds,
    ...(values.reason ? { reason: values.reason } : {}),
    ...(values.remarks ? { remarks: values.remarks } : {}),
  };
}

/** The source bank cannot change on a draft, so it is not part of the update. */
export function toTransferUpdatePayload(values: TransferFormValues) {
  return {
    destinationBloodBankId: values.destinationBloodBankId,
    componentIds: values.componentIds,
    ...(values.reason ? { reason: values.reason } : {}),
    remarks: values.remarks,
  };
}

export const receiveFormSchema = z
  .object({
    storageLocationId: z.string(),
    items: z.array(
      z.object({
        componentId: z.string().min(1),
        accept: z.boolean(),
      }),
    ),
  })
  .refine((values) => values.items.length > 0, {
    path: ["items"],
    message: "This transfer has no items to receive",
  })
  .refine(
    (values) =>
      !values.items.some((item) => item.accept) ||
      values.storageLocationId.length > 0,
    {
      path: ["storageLocationId"],
      message: "Choose a storage location for the items you accept",
    },
  );

export type ReceiveFormValues = z.infer<typeof receiveFormSchema>;

export function toReceivePayload(values: ReceiveFormValues): {
  storageLocationId?: string;
  items: ReceiveDecision[];
} {
  return {
    ...(values.storageLocationId
      ? { storageLocationId: values.storageLocationId }
      : {}),
    items: values.items,
  };
}
