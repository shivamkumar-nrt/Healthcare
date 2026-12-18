import { z } from "zod";

/**
 * Checkout rules for the portal's OTC storefront.
 *
 * These mirror the backend's `CreatePatientOnlineOrderDto` so a patient hears
 * about a bad PIN code before the round trip, but they are a convenience only:
 * the server re-checks everything, including the things this schema cannot
 * know (serviceable PIN codes, stock, the OTC gate, prices).
 */

/** Indian PIN code: six digits, never starting with 0. */
export const PHARMACY_PINCODE_REGEX = /^[1-9][0-9]{5}$/;

export const PATIENT_PHARMACY_MAX_LENGTHS = {
  address: 500,
  notes: 300,
} as const;

export const PHARMACY_FULFILMENTS = ["pickup", "delivery"] as const;
export type PharmacyFulfilment = (typeof PHARMACY_FULFILMENTS)[number];

export const patientPharmacyCheckoutSchema = z
  .object({
    fulfilment: z.enum(PHARMACY_FULFILMENTS, {
      message: "Choose pickup or home delivery",
    }),
    address: z
      .string()
      .trim()
      .max(
        PATIENT_PHARMACY_MAX_LENGTHS.address,
        `Address must be at most ${PATIENT_PHARMACY_MAX_LENGTHS.address} characters`,
      ),
    pincode: z.string().trim(),
    notes: z
      .string()
      .trim()
      .max(
        PATIENT_PHARMACY_MAX_LENGTHS.notes,
        `Notes must be at most ${PATIENT_PHARMACY_MAX_LENGTHS.notes} characters`,
      ),
  })
  .superRefine((values, ctx) => {
    if (values.fulfilment !== "delivery") {
      return;
    }
    if (!values.address) {
      ctx.addIssue({
        code: "custom",
        path: ["address"],
        message: "Delivery address is required",
      });
    }
    if (!PHARMACY_PINCODE_REGEX.test(values.pincode)) {
      ctx.addIssue({
        code: "custom",
        path: ["pincode"],
        message: "Enter a valid 6-digit PIN code",
      });
    }
  });

export type PatientPharmacyCheckoutValues = z.infer<
  typeof patientPharmacyCheckoutSchema
>;

export const EMPTY_PHARMACY_CHECKOUT: PatientPharmacyCheckoutValues = {
  fulfilment: "pickup",
  address: "",
  pincode: "",
  notes: "",
};

/**
 * The backend prefixes field-level refusals with the field name
 * (`pincode: the pharmacy does not deliver to …`). Anything that is not about
 * one of the form's fields — stock, the OTC gate, the minimum order — returns
 * null and is shown as a toast against the cart instead.
 */
export function resolvePatientPharmacyServerErrorField(
  message: string,
): keyof PatientPharmacyCheckoutValues | null {
  const lowered = message.trim().toLowerCase();
  if (lowered.startsWith("pincode") || lowered.includes("pin code")) {
    return "pincode";
  }
  if (lowered.startsWith("address")) {
    return "address";
  }
  if (lowered.startsWith("fulfilment")) {
    return "fulfilment";
  }
  if (lowered.startsWith("notes")) {
    return "notes";
  }
  return null;
}

/** Strips the "field: " prefix the backend uses, for display. */
export function stripServerFieldPrefix(message: string): string {
  const match = /^(pincode|address|fulfilment|notes|items):\s*/i.exec(message);
  if (!match) {
    return message;
  }
  const rest = message.slice(match[0].length);
  return rest.charAt(0).toUpperCase() + rest.slice(1);
}

export interface PatientPharmacyOrderPayload {
  items: Array<{ medicineId: string; qty: number }>;
  fulfilment: PharmacyFulfilment;
  address?: string;
  pincode?: string;
  notes?: string;
}

/**
 * The request body. Ids and quantities only — never a price, which the
 * server computes — and no address or PIN for a pickup order, which the
 * backend's whitelist would otherwise have to ignore.
 */
export function buildPatientPharmacyOrderPayload(
  values: PatientPharmacyCheckoutValues,
  cart: ReadonlyArray<{ medicineId: string; qty: number }>,
): PatientPharmacyOrderPayload {
  const payload: PatientPharmacyOrderPayload = {
    items: cart.map((line) => ({ medicineId: line.medicineId, qty: line.qty })),
    fulfilment: values.fulfilment,
  };
  if (values.fulfilment === "delivery") {
    payload.address = values.address.trim();
    payload.pincode = values.pincode.trim();
  }
  if (values.notes.trim()) {
    payload.notes = values.notes.trim();
  }
  return payload;
}
