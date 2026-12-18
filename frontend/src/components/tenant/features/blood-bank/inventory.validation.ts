import { z } from "zod";

export const MAX_COMPONENTS_PER_UNIT = 10;
export const MAX_COMPONENT_VOLUME_ML = 5000;

export interface ComponentMasterOption {
  code: string;
  name: string;
  shelfLifeHours: number | null;
}

export function readShelfLifeHours(
  config: Record<string, unknown> | null | undefined,
): number | null {
  const value = config?.shelfLifeHours;
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? value
    : null;
}

export function describeShelfLife(master: ComponentMasterOption): string {
  return master.shelfLifeHours === null
    ? "No shelf life configured on the master, so it cannot be processed."
    : `Expires ${master.shelfLifeHours} hours after processing`;
}

export const quarantineSchema = z.object({
  reason: z
    .string()
    .trim()
    .min(3, "Enter a reason of at least 3 characters")
    .max(1000, "Reason must be 1000 characters or fewer"),
});
export type QuarantineFormValues = z.infer<typeof quarantineSchema>;

export interface ProcessComponentFormRow {
  componentCode: string;
  volumeMl: string;
  storageLocationId: string;
}

export interface ProcessUnitFormValues {
  unitId: string;
  components: ProcessComponentFormRow[];
}

/** Masters are passed in so the shelf-life rule mirrors what the server will enforce. */
export function buildProcessUnitSchema(masters: ComponentMasterOption[]) {
  const byCode = new Map(masters.map((master) => [master.code, master]));
  return z
    .object({
      unitId: z.string().min(1, "Select a released unit"),
      components: z
        .array(
          z.object({
            componentCode: z.string().min(1, "Select a component"),
            volumeMl: z
              .string()
              .trim()
              .refine(
                (value) =>
                  value === "" ||
                  (/^\d+$/.test(value) &&
                    Number(value) >= 1 &&
                    Number(value) <= MAX_COMPONENT_VOLUME_ML),
                `Volume must be a whole number from 1 to ${MAX_COMPONENT_VOLUME_ML} mL`,
              ),
            storageLocationId: z.string(),
          }),
        )
        .min(1, "Add at least one component")
        .max(
          MAX_COMPONENTS_PER_UNIT,
          `A unit can yield at most ${MAX_COMPONENTS_PER_UNIT} components`,
        ),
    })
    .superRefine((values, ctx) => {
      const seen = new Set<string>();
      values.components.forEach((row, index) => {
        if (!row.componentCode) return;
        if (seen.has(row.componentCode)) {
          ctx.addIssue({
            code: "custom",
            path: ["components", index, "componentCode"],
            message: "This component is already added",
          });
        }
        seen.add(row.componentCode);
        const master = byCode.get(row.componentCode);
        if (master && master.shelfLifeHours === null) {
          ctx.addIssue({
            code: "custom",
            path: ["components", index, "componentCode"],
            message: "This component has no configured shelf life",
          });
        }
      });
    });
}

export function toProcessPayload(values: ProcessUnitFormValues) {
  return {
    unitId: values.unitId,
    components: values.components.map((row) => ({
      componentCode: row.componentCode,
      ...(row.volumeMl.trim() ? { volumeMl: Number(row.volumeMl) } : {}),
      ...(row.storageLocationId
        ? { storageLocationId: row.storageLocationId }
        : {}),
    })),
  };
}
