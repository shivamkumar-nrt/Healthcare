"use client";

import { Lightbulb, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import type {
  PrescriptionTemplate,
  PrescriptionTemplateDiagnosis,
} from "@/services/prescription-templates.service";
import { matchingTemplates } from "./prescription-templates.helpers";

/**
 * The doctor's templates saved for this consultation's diagnoses
 * (18-11-2026), offered above the medicine table. A template drops out once
 * applied; the strip can be dismissed for this consultation.
 */
export function PrescriptionTemplateSuggestion({
  templates,
  diagnoses,
  appliedIds,
  dismissed,
  onApply,
  onDismiss,
}: {
  templates: PrescriptionTemplate[];
  diagnoses: PrescriptionTemplateDiagnosis[];
  appliedIds: ReadonlySet<string>;
  dismissed: boolean;
  onApply: (template: PrescriptionTemplate) => void;
  onDismiss: () => void;
}) {
  if (dismissed) return null;
  const offered = matchingTemplates(
    templates.filter((template) => !appliedIds.has(template.id)),
    diagnoses,
  );
  if (offered.length === 0) return null;

  return (
    <div
      className="mb-3 flex items-start gap-2 rounded-md border px-3 py-2"
      style={{
        borderColor: "color-mix(in srgb, var(--brand-primary) 30%, transparent)",
        backgroundColor:
          "color-mix(in srgb, var(--brand-primary) 7%, transparent)",
      }}
    >
      <Lightbulb
        className="mt-0.5 h-4 w-4 shrink-0"
        style={{ color: "var(--brand-primary)" }}
        aria-hidden="true"
      />
      <div className="min-w-0 flex-1 space-y-1.5">
        <p className="text-xs text-gray-700 dark:text-zinc-300">
          Your templates for this diagnosis
        </p>
        <ul className="space-y-1">
          {offered.map((template) => (
            <li key={template.id} className="flex items-center gap-2">
              <span className="min-w-0 flex-1 truncate text-sm text-gray-900 dark:text-white">
                <span className="font-medium">{template.name}</span>
                <span className="text-xs text-gray-500 dark:text-zinc-400">
                  {" "}
                  · {template.items.length} medicine
                  {template.items.length === 1 ? "" : "s"}
                </span>
              </span>
              <Button
                type="button"
                size="sm"
                className="h-6 shrink-0 px-2 text-[0.6875rem]"
                onClick={() => onApply(template)}
              >
                Apply
              </Button>
            </li>
          ))}
        </ul>
      </div>
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Hide template suggestions"
        className="flex h-6 w-6 shrink-0 items-center justify-center rounded text-gray-400 hover:text-gray-600 dark:hover:text-zinc-300"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}
