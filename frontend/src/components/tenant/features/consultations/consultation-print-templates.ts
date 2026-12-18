/**
 * The designs the consultation summary prints in. Kept in step with the API's
 * list (`common/constants/consultation-print-templates.ts`), which validates
 * the choice and renders each one as a PDF.
 */
export const CONSULTATION_PRINT_TEMPLATES = [
  "classic",
  "minimal",
  "rx-pad",
  "bold",
] as const;

export type ConsultationPrintTemplate =
  (typeof CONSULTATION_PRINT_TEMPLATES)[number];

export const DEFAULT_CONSULTATION_PRINT_TEMPLATE: ConsultationPrintTemplate =
  "classic";

export const CONSULTATION_PRINT_TEMPLATE_OPTIONS: ReadonlyArray<{
  value: ConsultationPrintTemplate;
  label: string;
  description: string;
}> = [
  {
    value: "classic",
    label: "Classic Letterhead",
    description:
      "Gradient rule, consultants strip, two-column sections and branch footer.",
  },
  {
    value: "minimal",
    label: "Modern Minimal",
    description:
      "Single column, generous white space, a thin brand bar and quiet labels.",
  },
  {
    value: "rx-pad",
    label: "Classic Rx Pad",
    description:
      "Doctor's name and degrees up top, patient line, a large ℞ and numbered medicines.",
  },
  {
    value: "bold",
    label: "Bold Brand Header",
    description:
      "Full brand-colour header band with tinted section cards and highlighted chips.",
  },
];

export function isConsultationPrintTemplate(
  value: unknown,
): value is ConsultationPrintTemplate {
  return (
    typeof value === "string" &&
    (CONSULTATION_PRINT_TEMPLATES as readonly string[]).includes(value)
  );
}
