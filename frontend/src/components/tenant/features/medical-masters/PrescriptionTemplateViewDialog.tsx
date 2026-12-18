"use client";

import { Edit, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  MODAL_HEADER_BAND_CLASS,
  MODAL_HEADER_CLOSE_CLASS,
} from "@/components/ui/dialog";
import { joinRefs } from "@/lib/display-ref";
import type { PrescriptionTemplate } from "@/services/prescription-templates.service";

const SECTION_LABEL =
  "text-[0.625rem] text-gray-500 dark:text-zinc-400 uppercase tracking-wider block mb-1";

const COLUMNS: Array<[string, keyof PrescriptionTemplate["items"][number]]> = [
  ["Medicine", "medication"],
  ["Dose", "dosage"],
  ["Frequency", "frequency"],
  ["Timing", "timing"],
  ["Duration", "duration"],
  ["Start from", "startFrom"],
  ["Instructions", "instructions"],
];

/** Read-only view of a prescription template (18-11-2026). */
export function PrescriptionTemplateViewDialog({
  template,
  canEdit,
  onEdit,
  onClose,
}: {
  template: PrescriptionTemplate | null;
  canEdit: boolean;
  onEdit: (template: PrescriptionTemplate) => void;
  onClose: () => void;
}) {
  if (!template) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      <div className="fixed inset-0 bg-black/50" onClick={onClose} />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="prescription-template-view-title"
        className="relative mx-4 flex max-h-[92vh] w-full max-w-5xl flex-col rounded-lg border border-gray-200 bg-white shadow-xl dark:border-zinc-800 dark:bg-zinc-950"
      >
        <div className={`m-5 mb-0 ${MODAL_HEADER_BAND_CLASS}`}>
          <div className="min-w-0">
            <h2
              id="prescription-template-view-title"
              className="text-lg leading-tight font-semibold tracking-tight wrap-anywhere"
            >
              {template.name}
            </h2>
            <span className="text-xs text-white/85">
              {joinRefs(["Prescription Template", template.id])}
            </span>
          </div>
          <button
            type="button"
            aria-label="Close"
            className={MODAL_HEADER_CLOSE_CLASS}
            onClick={onClose}
          >
            <X />
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto px-6 py-4">
          <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
            <div>
              <span className={SECTION_LABEL} style={{ fontWeight: 500 }}>
                Doctor
              </span>
              <span className="text-sm text-gray-900 dark:text-white">
                {template.doctorName ?? "All doctors"}
              </span>
            </div>
            <div>
              <span className={SECTION_LABEL} style={{ fontWeight: 500 }}>
                Status
              </span>
              <Badge
                variant="outline"
                className={`text-[0.625rem] px-1.5 py-0 ${
                  template.isActive
                    ? "bg-green-500/10 text-green-600 border-green-200 dark:border-green-900"
                    : "bg-gray-500/10 text-gray-600 border-gray-200 dark:border-zinc-700"
                }`}
              >
                {template.isActive ? "Active" : "Inactive"}
              </Badge>
            </div>
            <div>
              <span className={SECTION_LABEL} style={{ fontWeight: 500 }}>
                Updated
              </span>
              <span className="text-sm text-gray-900 dark:text-white">
                {template.updatedAt ? template.updatedAt.slice(0, 10) : "—"}
              </span>
            </div>
            <div>
              <span className={SECTION_LABEL} style={{ fontWeight: 500 }}>
                Last used
              </span>
              <span className="text-sm text-gray-900 dark:text-white">
                {template.lastUsedAt ? template.lastUsedAt.slice(0, 10) : "Never"}
              </span>
            </div>
          </div>

          <div>
            <span className={SECTION_LABEL} style={{ fontWeight: 500 }}>
              Diagnoses
            </span>
            {template.diagnoses.length > 0 ? (
              <div className="flex flex-wrap gap-1.5">
                {template.diagnoses.map((diagnosis) => (
                  <span
                    key={`${diagnosis.code}|${diagnosis.description}`}
                    className="inline-flex items-center gap-1 rounded-full border border-gray-200 bg-gray-50 px-2.5 py-1 text-xs text-gray-800 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
                  >
                    {diagnosis.code ? (
                      <span className="font-semibold">{diagnosis.code}</span>
                    ) : null}
                    {diagnosis.description}
                  </span>
                ))}
              </div>
            ) : (
              <p className="text-sm text-gray-500 dark:text-zinc-400">
                No diagnosis linked — the template is only offered from the
                Templates list on the consultation.
              </p>
            )}
          </div>

          <div>
            <span className={SECTION_LABEL} style={{ fontWeight: 500 }}>
              Medicines ({template.items.length})
            </span>
            <div className="overflow-x-auto rounded-lg border border-gray-200 dark:border-zinc-800">
              <table className="w-full min-w-[820px] text-sm">
                <thead className="bg-gray-50 text-left text-xs text-gray-600 dark:bg-zinc-900 dark:text-zinc-400">
                  <tr>
                    {COLUMNS.map(([label]) => (
                      <th key={label} className="px-3 py-2 font-semibold">
                        {label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {template.items.map((item, index) => (
                    <tr
                      key={`${item.medication}-${index}`}
                      className="border-t border-gray-100 dark:border-zinc-800"
                    >
                      {COLUMNS.map(([label, field]) => (
                        <td
                          key={label}
                          className={`px-3 py-2 align-top ${
                            field === "medication"
                              ? "font-semibold text-gray-900 dark:text-white"
                              : "text-gray-700 dark:text-zinc-300"
                          }`}
                        >
                          {item[field] || "—"}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div>
            <span className={SECTION_LABEL} style={{ fontWeight: 500 }}>
              General Instructions
            </span>
            <p className="text-sm text-gray-700 dark:text-zinc-300 wrap-anywhere whitespace-pre-line">
              {template.generalInstructions || "—"}
            </p>
          </div>
        </div>

        <div className="flex justify-end gap-2 border-t border-gray-200 px-6 py-4 dark:border-zinc-800">
          {canEdit ? (
            <Button variant="outline" onClick={() => onEdit(template)}>
              <Edit className="mr-1.5 h-4 w-4" />
              Edit
            </Button>
          ) : null}
          <Button variant="outline" onClick={onClose}>
            Close
          </Button>
        </div>
      </div>
    </div>
  );
}
