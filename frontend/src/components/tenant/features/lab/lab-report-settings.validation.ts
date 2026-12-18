import { z } from "zod";

export const DEFAULT_LAB_REPORT_COLOR = "#fdc82f";

/** Header/footer colours a lab can pick from with one click. */
export const LAB_REPORT_COLOR_PRESETS = [
  { label: "Gold", value: "#fdc82f" },
  { label: "Teal", value: "#0f766e" },
  { label: "Blue", value: "#1d4ed8" },
  { label: "Maroon", value: "#9f1239" },
  { label: "Green", value: "#15803d" },
  { label: "Slate", value: "#334155" },
] as const;

/** Logo upload limit: it travels as a base64 data URL in a JSON body (1 MiB). */
export const LAB_LOGO_MAX_BYTES = 700 * 1024;
export const LAB_LOGO_TYPES = ["image/png", "image/jpeg"] as const;

export const labReportSettingsSchema = z.object({
  labName: z.string().trim().max(150, "Lab name is too long"),
  logoUrl: z.string(),
  showWatermark: z.boolean(),
  reportColor: z
    .string()
    .trim()
    .regex(/^#[0-9a-fA-F]{6}$/, "Choose a valid colour, like #fdc82f"),
  labEmail: z
    .string()
    .trim()
    .max(255, "Email is too long")
    .refine(
      (value) => value === "" || z.string().email().safeParse(value).success,
      "Enter a valid lab email address",
    ),
  labPhone: z
    .string()
    .trim()
    .refine(
      (value) => value === "" || /^[+0-9()\-\s]{6,32}$/.test(value),
      "Enter a valid lab contact number",
    ),
});

export type LabReportSettingsFormValues = z.infer<
  typeof labReportSettingsSchema
>;

export const emptyLabReportSettingsValues: LabReportSettingsFormValues = {
  reportColor: DEFAULT_LAB_REPORT_COLOR,
  labName: "",
  logoUrl: "",
  showWatermark: false,
  labEmail: "",
  labPhone: "",
};
