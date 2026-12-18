"use client";

import { CheckCircle2, PlusCircle, Stethoscope } from "lucide-react";

import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import type {
  AppointmentPatientJourneyPrescription,
  AppointmentPatientJourneyPrescriptionItem,
} from "@/services/appointments.service";

import {
  describeDaysAgo,
  describeMedicationSchedule,
  groupPrescriptionsByDay,
  normalizeMedicationName,
  type PrescriptionHistoryDay,
} from "../prescription-history.helpers";
import { formatPatientSidebarDate } from "../start-consultation-patient-sidebar.helpers";

const SECTION_LABEL =
  "text-[0.625rem] uppercase tracking-wider text-gray-400 dark:text-zinc-500";

function AddTooltip({
  label,
  onClick,
}: {
  label: string;
  onClick: () => void;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={label}
          className="h-6 w-6 shrink-0 text-gray-400 hover:text-[var(--brand-primary)]"
          onClick={onClick}
        >
          <PlusCircle className="h-3.5 w-3.5" />
        </Button>
      </TooltipTrigger>
      <TooltipContent side="left">{label}</TooltipContent>
    </Tooltip>
  );
}

function MedicationRow({
  medication,
  index,
  onAdd,
  isPrescribed,
}: {
  medication: AppointmentPatientJourneyPrescriptionItem;
  index: number;
  onAdd?: () => void;
  /** Already on this visit's prescription, so it cannot be added again. */
  isPrescribed: boolean;
}) {
  const schedule = describeMedicationSchedule(medication);
  return (
    <li className="flex items-start gap-2 py-2 first:pt-0 last:pb-0">
      <span className="mt-0.5 w-4 shrink-0 text-right text-[0.625rem] tabular-nums text-gray-400 dark:text-zinc-500">
        {index + 1}.
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-xs text-gray-900 dark:text-white">
          <span style={{ fontWeight: 600 }}>{medication.medication}</span>
          {medication.type ? (
            <span className="ml-1.5 rounded bg-gray-100 px-1 py-px text-[0.625rem] text-gray-500 dark:bg-zinc-800 dark:text-zinc-400">
              {medication.type}
            </span>
          ) : null}
        </p>
        {schedule.length ? (
          <div className="mt-1 flex flex-wrap gap-1">
            {schedule.map((part, partIndex) => (
              <span
                key={`${part}-${partIndex}`}
                className="rounded border border-gray-200 px-1.5 py-px text-[0.625rem] text-gray-600 dark:border-zinc-800 dark:text-zinc-300"
              >
                {part}
              </span>
            ))}
          </div>
        ) : null}
        {medication.instructions?.trim() ? (
          <p className="mt-1 text-[0.6875rem] italic text-gray-500 dark:text-zinc-400">
            {medication.instructions}
          </p>
        ) : null}
      </div>
      {onAdd && isPrescribed ? (
        <Tooltip>
          <TooltipTrigger asChild>
            <span
              tabIndex={0}
              aria-label="Already in this prescription"
              className="flex h-6 w-6 shrink-0 items-center justify-center text-emerald-600 dark:text-emerald-400"
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
            </span>
          </TooltipTrigger>
          <TooltipContent side="left">Already in this prescription</TooltipContent>
        </Tooltip>
      ) : onAdd ? (
        <AddTooltip label="Add to this prescription" onClick={onAdd} />
      ) : null}
    </li>
  );
}

/**
 * One prescription: its medicines, and the notes written with them.
 *
 * Only that. Diagnosis, symptoms, allergies and examination are saved on the
 * same record but are the consultation's, and have their own tabs and
 * sections — repeated here they buried the medicines.
 */
function PrescriptionBlock({
  prescription,
  isOneOfMany,
  onCopyPrescription,
  prescribedNames,
}: {
  prescription: AppointmentPatientJourneyPrescription;
  /** The day holds more than one, so each names its doctor and state. */
  isOneOfMany: boolean;
  onCopyPrescription?: (
    medications: AppointmentPatientJourneyPrescriptionItem[],
  ) => void;
  prescribedNames: ReadonlySet<string>;
}) {
  const medications = prescription.medications ?? [];
  const isPrescribed = (medication: AppointmentPatientJourneyPrescriptionItem) =>
    prescribedNames.has(normalizeMedicationName(medication.medication));
  const allPrescribed =
    medications.length > 0 && medications.every(isPrescribed);
  // Advice is the prescription's General Instructions; its notes and
  // follow-up are not shown here (27-10-2026).
  const advice = prescription.generalInstructions?.trim() ?? "";

  return (
    <div className="space-y-3">
      {isOneOfMany ? (
        <div className="flex items-center gap-2 text-[0.6875rem] text-gray-500 dark:text-zinc-400">
          <span className="flex items-center gap-1">
            <Stethoscope className="h-3 w-3" aria-hidden="true" />
            {prescription.doctorName}
          </span>
          {!prescription.isSigned ? (
            <Badge
              variant="outline"
              className="border-amber-300 px-1.5 py-0 text-[0.625rem] text-amber-700 dark:border-amber-800 dark:text-amber-400"
            >
              Draft
            </Badge>
          ) : null}
        </div>
      ) : null}

      <div>
        <div className="flex items-center justify-between gap-2">
          <p className={SECTION_LABEL}>
            Medicines{medications.length ? ` (${medications.length})` : ""}
          </p>
          {onCopyPrescription && medications.length > 1 ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-6 px-2 text-[0.625rem]"
              disabled={allPrescribed}
              onClick={() => onCopyPrescription(medications)}
            >
              {allPrescribed ? (
                <CheckCircle2 className="mr-1 h-3 w-3" />
              ) : (
                <PlusCircle className="mr-1 h-3 w-3" />
              )}
              {allPrescribed ? "All added" : "Add all"}
            </Button>
          ) : null}
        </div>
        {medications.length ? (
          <ol className="mt-1.5 divide-y divide-gray-100 dark:divide-zinc-900">
            {medications.map((medication, index) => (
              <MedicationRow
                key={`${prescription.id}-medication-${index}`}
                medication={medication}
                index={index}
                isPrescribed={isPrescribed(medication)}
                onAdd={
                  onCopyPrescription
                    ? () => onCopyPrescription([medication])
                    : undefined
                }
              />
            ))}
          </ol>
        ) : (
          <p className="mt-1 text-xs text-gray-500 dark:text-zinc-400">
            No medicines prescribed.
          </p>
        )}
      </div>

      {advice ? (
        <div>
          <p className={SECTION_LABEL}>Advice</p>
          <p className="mt-0.5 whitespace-pre-wrap text-xs text-gray-700 dark:text-zinc-300">
            {advice}
          </p>
        </div>
      ) : null}
    </div>
  );
}

function DayHeader({ day }: { day: PrescriptionHistoryDay }) {
  const ago = describeDaysAgo(day.date);
  return (
    <div className="min-w-0 flex-1">
      <p className="flex items-baseline gap-2 text-sm text-gray-900 dark:text-white">
        <span style={{ fontWeight: 600 }}>
          {day.date ? formatPatientSidebarDate(day.date) : "Date not recorded"}
        </span>
        {ago ? (
          <span className="text-[0.6875rem] font-normal text-gray-400 dark:text-zinc-500">
            {ago}
          </span>
        ) : null}
      </p>
      <div className="mt-1 flex min-w-0 flex-wrap items-center gap-1.5 text-[0.6875rem] font-normal text-gray-500 dark:text-zinc-400">
        <span className="truncate">
          {day.doctorNames.join(", ") || "Doctor not recorded"}
        </span>
        <span aria-hidden="true" className="text-gray-300 dark:text-zinc-700">
          ·
        </span>
        <span>
          {day.medicationCount} medicine{day.medicationCount === 1 ? "" : "s"}
        </span>
        {day.hasDraft ? (
          <Badge
            variant="outline"
            className="border-amber-300 px-1.5 py-0 text-[0.625rem] font-normal text-amber-700 dark:border-amber-800 dark:text-amber-400"
          >
            Draft — not signed
          </Badge>
        ) : null}
      </div>
    </div>
  );
}

/**
 * The patient's earlier prescriptions, one fold per visit day.
 *
 * The latest day opens on its own — it is what the doctor is most often
 * looking for — and the rest stay folded so a long history reads as a list of
 * dates rather than one long scroll of medicines.
 */
export function PrescriptionHistory({
  prescriptions,
  onCopyPrescription,
  prescribedMedicationNames = [],
}: {
  prescriptions: AppointmentPatientJourneyPrescription[];
  onCopyPrescription?: (
    medications: AppointmentPatientJourneyPrescriptionItem[],
  ) => void;
  /** Medicines already on this visit's prescription. */
  prescribedMedicationNames?: (string | null | undefined)[];
}) {
  const days = groupPrescriptionsByDay(prescriptions);
  const prescribedNames = new Set(
    prescribedMedicationNames.map(normalizeMedicationName).filter(Boolean),
  );
  if (!days.length) return null;

  return (
    <Accordion
      type="multiple"
      defaultValue={[days[0].key]}
      className="overflow-hidden rounded-lg border border-gray-200 bg-white dark:border-zinc-800 dark:bg-black"
    >
      {days.map((day) => (
        <AccordionItem
          key={day.key}
          value={day.key}
          className="border-gray-200 dark:border-zinc-800"
        >
          <AccordionTrigger className="items-center gap-3 rounded-none px-3 py-2.5 hover:bg-gray-50 hover:no-underline dark:hover:bg-zinc-900/50 [&>svg]:translate-y-0">
            <DayHeader day={day} />
          </AccordionTrigger>
          <AccordionContent className="space-y-4 px-3 pt-1 pb-3">
            {day.prescriptions.map((prescription, index) => (
              <div
                key={prescription.id}
                className={
                  index > 0
                    ? "border-t border-dashed border-gray-200 pt-3 dark:border-zinc-800"
                    : undefined
                }
              >
                <PrescriptionBlock
                  prescription={prescription}
                  isOneOfMany={day.prescriptions.length > 1}
                  onCopyPrescription={onCopyPrescription}
                  prescribedNames={prescribedNames}
                />
              </div>
            ))}
          </AccordionContent>
        </AccordionItem>
      ))}
    </Accordion>
  );
}
