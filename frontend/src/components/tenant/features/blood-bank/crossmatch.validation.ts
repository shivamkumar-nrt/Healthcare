import { z } from "zod";

export const crossMatchCreateSchema = z.object({
  requestId: z.string().min(1, "Select a request"),
  componentId: z.string().min(1, "Select a component"),
  sampleReference: z
    .string()
    .trim()
    .min(1, "Patient sample reference is required")
    .max(80, "At most 80 characters"),
});
export type CrossMatchCreateValues = z.infer<typeof crossMatchCreateSchema>;

export const crossMatchResultSchema = z.object({
  status: z.enum(["COMPATIBLE", "INCOMPATIBLE"], {
    error: "Select a result",
  }),
  remarks: z.string().trim().max(2000, "At most 2000 characters"),
});
export type CrossMatchResultValues = z.infer<typeof crossMatchResultSchema>;

export const reservationCreateSchema = z.object({
  requestId: z.string().min(1, "Select a request"),
  crossMatchId: z.string().min(1, "Select a compatible cross-match"),
});
export type ReservationCreateValues = z.infer<typeof reservationCreateSchema>;
