"use client";

import {
  CalendarClock,
  Eye,
  Lightbulb,
  Lock,
  MessageSquareText,
  NotebookPen,
  Stethoscope,
  type LucideIcon,
} from "lucide-react";

import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { Badge } from "@/components/ui/badge";
import type { AppointmentPatientJourneyNote } from "@/services/appointments.service";

import {
  buildPatientNoteSections,
  type PatientNoteKind,
  type PatientNoteSection,
} from "../patient-notes.helpers";
import { describeDaysAgo } from "../prescription-history.helpers";
import {
  formatPatientSidebarDate,
  formatPatientSidebarTimeRange,
} from "../start-consultation-patient-sidebar.helpers";

/** Each kind of note keeps one icon and one colour, wherever it appears. */
const NOTE_KIND_STYLE: Record<
  PatientNoteKind,
  { icon: LucideIcon; tone: string }
> = {
  "chief-complaint": {
    icon: MessageSquareText,
    tone: "text-slate-600 dark:text-slate-300",
  },
  "follow-up": {
    icon: CalendarClock,
    tone: "text-teal-600 dark:text-teal-400",
  },
  "clinical-notes": {
    icon: NotebookPen,
    tone: "text-emerald-600 dark:text-emerald-400",
  },
  examination: {
    icon: Stethoscope,
    tone: "text-sky-600 dark:text-sky-400",
  },
  advice: {
    icon: Lightbulb,
    tone: "text-amber-600 dark:text-amber-400",
  },
  "doctor-note": {
    icon: Lock,
    tone: "text-violet-600 dark:text-violet-400",
  },
};

function NoteSection({ section }: { section: PatientNoteSection }) {
  const style = NOTE_KIND_STYLE[section.kind];
  const Icon = style.icon;
  return (
    <div className="flex gap-2">
      <Icon
        className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${style.tone}`}
        aria-hidden="true"
      />
      <div className="min-w-0 flex-1">
        <p
          className={`text-[0.625rem] uppercase tracking-wider ${style.tone}`}
          style={{ fontWeight: 600 }}
        >
          {section.label}
        </p>
        {section.text ? (
          <p className="mt-0.5 whitespace-pre-wrap text-xs text-gray-700 dark:text-zinc-300">
            {section.text}
          </p>
        ) : null}
        {section.items ? (
          <ul className="mt-0.5 list-disc space-y-0.5 pl-4 text-xs text-gray-700 marker:text-gray-300 dark:text-zinc-300 dark:marker:text-zinc-600">
            {section.items.map((item, index) => (
              <li key={`${item}-${index}`}>{item}</li>
            ))}
          </ul>
        ) : null}
      </div>
    </div>
  );
}

function VisitHeader({
  note,
  consultType,
}: {
  note: AppointmentPatientJourneyNote;
  consultType: string | null;
}) {
  // A line of the examination note, so a folded visit still shows it.
  const examinationPreview = note.examination?.trim().split(/\r?\n/)[0] ?? "";
  const ago = describeDaysAgo(note.appointmentDate);
  return (
    <div className="min-w-0 flex-1">
      <p className="flex items-baseline gap-2 text-sm text-gray-900 dark:text-white">
        <span style={{ fontWeight: 600 }}>
          {formatPatientSidebarDate(note.appointmentDate)}
        </span>
        {ago ? (
          <span className="text-[0.6875rem] font-normal text-gray-400 dark:text-zinc-500">
            {ago}
          </span>
        ) : null}
      </p>
      <p className="mt-0.5 truncate text-[0.6875rem] font-normal text-gray-500 dark:text-zinc-400">
        {[
          formatPatientSidebarTimeRange(note.startTime, note.endTime),
          note.doctorName,
          note.departmentName,
        ]
          .filter(Boolean)
          .join(" · ")}
      </p>
      <div className="mt-1 flex flex-wrap items-center gap-1">
        {consultType ? (
          <Badge
            variant="outline"
            className="px-1.5 py-0 text-[0.625rem] font-normal"
          >
            {consultType}
          </Badge>
        ) : null}
        {note.signedAt ? null : (
          <Badge
            variant="outline"
            className="border-amber-300 px-1.5 py-0 text-[0.625rem] font-normal text-amber-700 dark:border-amber-800 dark:text-amber-400"
          >
            Draft — not signed
          </Badge>
        )}
      </div>
      {examinationPreview ? (
        <p className="mt-1 flex min-w-0 items-center gap-1 text-[0.6875rem] font-normal text-sky-700 dark:text-sky-400">
          <Eye className="h-3 w-3 shrink-0" aria-hidden="true" />
          <span className="truncate">{examinationPreview}</span>
        </p>
      ) : null}
    </div>
  );
}

/** The patient's Observations - one note on their record, not per visit. */
function ObservationsNote({ text }: { text: string }) {
  return (
    <div className="rounded-lg border border-gray-200 bg-white px-3 py-2.5 dark:border-zinc-800 dark:bg-black">
      <p
        className="text-[0.625rem] uppercase tracking-wider text-gray-500 dark:text-zinc-400"
        style={{ fontWeight: 600 }}
      >
        Observations
      </p>
      <p className="mt-0.5 whitespace-pre-wrap text-xs text-gray-700 dark:text-zinc-300">
        {text}
      </p>
    </div>
  );
}

function TabHeading({ label }: { label: string }) {
  return (
    <p
      className="text-[0.625rem] uppercase tracking-wider text-gray-500 dark:text-zinc-400"
      style={{ fontWeight: 600 }}
    >
      {label}
    </p>
  );
}

/**
 * The patient's notes: their Observations once at the top, then This visit -
 * what is being written on this consultation - then Past visits, one fold
 * each, newest first, up to this consultation's date (27-10-2026). Each visit
 * shows Chief Complaint, Follow-Up Notes, Clinical Notes, Examination Note,
 * Advice and the Doctor Note the viewer may read; a folded visit previews its
 * examination note.
 */
export function PatientNotesHistory({
  notes,
  observations,
  currentVisit,
  upTo,
}: {
  notes: AppointmentPatientJourneyNote[];
  /** The patient's Observations, as written on this consultation. */
  observations?: string | null;
  /** This consultation's notes as they stand on screen. */
  currentVisit?: Parameters<typeof buildPatientNoteSections>[0] | null;
  /** The consultation's date: later visits are not shown. */
  upTo?: string;
}) {
  const observationsText = observations?.trim() ?? "";
  const currentSections = currentVisit
    ? buildPatientNoteSections(currentVisit).sections
    : [];
  const visits = notes
    .filter(
      (note, index, all) =>
        all.findIndex((other) => other.appointmentId === note.appointmentId) ===
        index,
    )
    .filter(
      (note) => !upTo || !note.appointmentDate || note.appointmentDate.slice(0, 10) <= upTo,
    )
    .map((note) => ({ note, ...buildPatientNoteSections(note) }))
    .filter((visit) => visit.sections.length > 0);

  if (!observationsText && !currentSections.length && !visits.length) {
    return notes.length ? (
      <p className="rounded-md border border-dashed border-gray-200 px-3 py-4 text-center text-xs text-gray-500 dark:border-zinc-800 dark:text-zinc-400">
        No notes were written on earlier visits.
      </p>
    ) : null;
  }

  return (
    <div className="space-y-3">
      {observationsText ? <ObservationsNote text={observationsText} /> : null}

      {currentSections.length ? (
        <div className="space-y-1.5">
          <TabHeading label="This visit" />
          <div className="space-y-3 rounded-lg border border-gray-200 bg-white px-3 py-3 dark:border-zinc-800 dark:bg-black">
            {currentSections.map((section) => (
              <NoteSection key={section.kind} section={section} />
            ))}
          </div>
        </div>
      ) : null}

      {visits.length ? (
        <div className="space-y-1.5">
          <TabHeading label="Past visits" />
          <Accordion
            type="multiple"
            defaultValue={[visits[0].note.appointmentId]}
            className="overflow-hidden rounded-lg border border-gray-200 bg-white dark:border-zinc-800 dark:bg-black"
          >
            {visits.map(({ note, consultType, sections }) => (
              <AccordionItem
                key={note.appointmentId}
                value={note.appointmentId}
                className="border-gray-200 dark:border-zinc-800"
              >
                <AccordionTrigger className="items-center gap-3 rounded-none px-3 py-2.5 hover:bg-gray-50 hover:no-underline dark:hover:bg-zinc-900/50 [&>svg]:translate-y-0">
                  <VisitHeader note={note} consultType={consultType} />
                </AccordionTrigger>
                <AccordionContent className="space-y-3 px-3 pt-1 pb-3">
                  {sections.map((section) => (
                    <NoteSection key={section.kind} section={section} />
                  ))}
                </AccordionContent>
              </AccordionItem>
            ))}
          </Accordion>
        </div>
      ) : null}
    </div>
  );
}
