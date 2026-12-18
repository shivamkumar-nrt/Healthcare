"use client";

import type { CSSProperties, ReactNode } from "react";
import type { ConsultationSummaryView } from "@/services/appointments.service";

/**
 * The consultation summary on screen, laid out like the printed PDF.
 *
 * Every word comes from the server's summary view — the same object the PDF is
 * drawn from — so this page and the sheet that prints cannot disagree. It is a
 * sheet of paper, so it stays light in a dark theme.
 */

const INK = "#2f2b36";
const INK_SOFT = "#6b6575";
const INK_FAINT = "#9a94a4";
const HAIRLINE = "#e6e2ea";
const CALLOUT_BG = "#f7f2f6";
const CHIP_BG = "#fdeef0";
const CHIP_INK = "#a83f52";
const MONO =
  'ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace';

function SectionLabel({ colour, children }: { colour: string; children: ReactNode }) {
  return (
    <div className="mb-1.5 flex items-center gap-2.5">
      <span
        className="shrink-0 text-[0.625rem] font-bold uppercase tracking-[0.14em]"
        style={{ color: colour }}
      >
        {children}
      </span>
      <span className="h-px flex-1" style={{ backgroundColor: HAIRLINE }} />
    </div>
  );
}

function Bullets({ items, colour }: { items: string[]; colour: string }) {
  return (
    <ul className="space-y-1">
      {items.map((item, index) => (
        <li key={`${index}-${item}`} className="flex gap-2 text-[0.8125rem] leading-snug">
          <span
            className="mt-[0.45rem] h-1 w-1 shrink-0 rounded-full"
            style={{ backgroundColor: colour }}
          />
          <span>{item}</span>
        </li>
      ))}
    </ul>
  );
}

function Block({
  label,
  colour,
  children,
}: {
  label: string;
  colour: string;
  children: ReactNode;
}) {
  return (
    <section className="break-inside-avoid">
      <SectionLabel colour={colour}>{label}</SectionLabel>
      <div className="text-[0.8125rem] leading-snug">{children}</div>
    </section>
  );
}

export function ClassicSheet({ view }: { view: ConsultationSummaryView }) {
  const { clinic, content } = view;
  const colour = clinic.primaryColor;
  const rule: CSSProperties = {
    backgroundImage: `linear-gradient(90deg, ${clinic.primaryColor}, ${clinic.accentColor} 55%, ${clinic.secondaryColor})`,
  };

  const left: ReactNode[] = [];
  const right: ReactNode[] = [];
  if (view.chiefComplaint) {
    left.push(
      <Block key="cc" label="Chief complaint" colour={colour}>
        <p className="whitespace-pre-wrap">{view.chiefComplaint}</p>
      </Block>,
    );
  }
  if (content.symptoms.length) {
    left.push(
      <Block key="sym" label="Symptoms" colour={colour}>
        <Bullets items={content.symptoms} colour={colour} />
      </Block>,
    );
  }
  if (content.examination) {
    left.push(
      <Block key="exam" label="Examination" colour={colour}>
        <p className="whitespace-pre-wrap">{content.examination}</p>
      </Block>,
    );
  }
  if (content.allergies.length) {
    left.push(
      <Block key="allergy" label="Allergy alerts" colour={colour}>
        <div className="flex flex-wrap gap-1.5">
          {content.allergies.map((allergy) => (
            <span
              key={allergy}
              className="rounded px-2 py-0.5 text-xs font-semibold"
              style={{ backgroundColor: CHIP_BG, color: CHIP_INK }}
            >
              {allergy}
            </span>
          ))}
        </div>
      </Block>,
    );
  }
  if (view.diagnoses.length) {
    right.push(
      <Block key="dx" label="Diagnosis" colour={colour}>
        {view.diagnoses.map((diagnosis) => (
          <p key={`${diagnosis.name}-${diagnosis.code}`}>
            {diagnosis.name}
            {diagnosis.code ? (
              <span className="ml-2 text-[0.6875rem]" style={{ color: INK_FAINT, fontFamily: MONO }}>
                ({diagnosis.code})
              </span>
            ) : null}
          </p>
        ))}
      </Block>,
    );
  }
  if (view.severity) {
    right.push(
      <Block key="sev" label="Severity" colour={colour}>
        {view.severity.headline ? <p>{view.severity.headline}</p> : null}
        {view.severity.scores ? (
          <p className="mt-0.5 text-[0.6875rem]" style={{ color: INK_FAINT, fontFamily: MONO }}>
            {view.severity.scores}
          </p>
        ) : null}
      </Block>,
    );
  }
  if (content.investigations.length) {
    right.push(
      <Block key="inv" label="Investigations advised" colour={colour}>
        <Bullets items={content.investigations} colour={colour} />
      </Block>,
    );
  }
  if (content.clinicalNotes) {
    right.push(
      <Block key="notes" label="Clinical notes" colour={colour}>
        <p className="whitespace-pre-wrap">{content.clinicalNotes}</p>
      </Block>,
    );
  }

  return (
    <article
      className="mx-auto flex min-h-[1123px] w-full max-w-[794px] flex-col bg-white px-[44px] pb-6 pt-[40px] shadow-sm"
      style={{ colorScheme: "light", color: INK, fontFamily: "Helvetica, Arial, sans-serif" }}
      aria-label="Consultation summary"
    >
      {/* Letterhead */}
      <header className="flex items-start justify-between gap-6">
        <div className="min-w-0">
          {clinic.logoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={clinic.logoUrl}
              alt={clinic.clinicName}
              className="mb-1 max-h-[46px] max-w-[190px] object-contain"
            />
          ) : (
            <p className="text-[1.6rem] font-bold leading-tight" style={{ color: colour }}>
              {clinic.clinicName}
            </p>
          )}
          {clinic.tagline ? (
            <p className="mt-1 text-[0.625rem] uppercase tracking-[0.16em]" style={{ color: INK_SOFT }}>
              {clinic.tagline}
            </p>
          ) : null}
          {clinic.locality ? (
            <p className="mt-0.5 text-[0.5625rem] uppercase tracking-[0.18em]" style={{ color: INK_FAINT }}>
              {clinic.locality}
            </p>
          ) : null}
        </div>
        <div className="shrink-0 text-right">
          <p className="text-[0.95rem] font-bold tracking-[0.12em]" style={{ color: colour }}>
            {view.title}
          </p>
          <p className="text-[0.625rem] tracking-[0.2em]" style={{ color: INK_SOFT }}>
            {view.subtitle}
          </p>
          <div className="mt-2 space-y-px text-[0.6875rem]" style={{ color: INK_SOFT, fontFamily: MONO }}>
            {view.date ? <p>{view.date}</p> : null}
            {view.reference ? <p>Ref {view.reference}</p> : null}
            {view.branchName ? <p>{view.branchName}</p> : null}
          </div>
        </div>
      </header>
      <div className="mt-4 h-[5px]" style={rule} />

      {/* Consultants */}
      {clinic.consultants.length ? (
        <div
          className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 rounded border px-3 py-2"
          style={{ borderColor: HAIRLINE }}
        >
          <span className="text-[0.5625rem] font-bold uppercase tracking-[0.16em]" style={{ color: colour }}>
            {clinic.consultantLabel}
          </span>
          {clinic.consultants.map((name, index) => (
            <span key={name} className="flex items-center gap-3 text-xs" style={{ color: INK_SOFT }}>
              {index > 0 ? <span style={{ color: clinic.accentColor }}>•</span> : null}
              {name}
            </span>
          ))}
        </div>
      ) : null}

      {/* Patient | Doctor */}
      <div className="mt-4 grid grid-cols-2 gap-x-7">
        <div className="pr-1">
          <p className="text-[1.15rem] font-bold">{view.patient.name}</p>
          {view.patient.ageGender ? (
            <p className="text-xs" style={{ color: colour }}>{view.patient.ageGender}</p>
          ) : null}
          {view.patient.idLine ? (
            <p className="mt-0.5 text-[0.6875rem]" style={{ color: INK_FAINT }}>{view.patient.idLine}</p>
          ) : null}
          {view.patient.vitals ? (
            <p className="mt-0.5 text-[0.6875rem]" style={{ color: INK_SOFT }}>{view.patient.vitals}</p>
          ) : null}
        </div>
        <div className="border-l pl-6" style={{ borderColor: HAIRLINE }}>
          <p className="text-[1.15rem] font-bold">{view.doctor.name}</p>
          {view.doctor.credentials ? (
            <p className="text-xs" style={{ color: colour }}>{view.doctor.credentials}</p>
          ) : null}
          {view.doctor.visitLine ? (
            <p className="mt-0.5 text-[0.6875rem]" style={{ color: INK_FAINT }}>{view.doctor.visitLine}</p>
          ) : null}
        </div>
      </div>

      {/* Clinical sections, two columns */}
      {left.length || right.length ? (
        <div className="mt-4 grid grid-cols-2 gap-x-7">
          <div className="space-y-3">{left}</div>
          <div className="space-y-3">{right}</div>
        </div>
      ) : null}

      {/* Prescription */}
      <section className="mt-4">
        <SectionLabel colour={colour}>Prescription</SectionLabel>
        <table data-print-sheet className="w-full table-fixed border-collapse text-left">
          <colgroup>
            <col className="w-[30%]" />
            <col className="w-[12%]" />
            <col className="w-[17%]" />
            <col className="w-[12%]" />
            <col className="w-[29%]" />
          </colgroup>
          <thead>
            <tr className="border-b text-[0.5625rem] uppercase tracking-[0.14em]" style={{ borderColor: HAIRLINE, color: INK_FAINT }}>
              <th className="pb-1.5 font-bold">Medicine</th>
              <th className="pb-1.5 font-bold">Dose</th>
              <th className="pb-1.5 font-bold">Frequency</th>
              <th className="pb-1.5 font-bold">Duration</th>
              <th className="pb-1.5 font-bold">Instructions</th>
            </tr>
          </thead>
          <tbody>
            {view.prescriptions.length === 0 ? (
              <tr>
                <td colSpan={5} className="py-2 text-[0.8125rem] italic" style={{ color: INK_SOFT }}>
                  No medicines prescribed
                </td>
              </tr>
            ) : (
              view.prescriptions.map((item, index) => (
                <tr key={`${index}-${item.medicine}`} className="border-b align-top" style={{ borderColor: HAIRLINE }}>
                  <td className="py-2 pr-2">
                    <p className="text-[0.8125rem] font-bold leading-snug" style={{ color: colour }}>
                      {item.medicine}
                    </p>
                    {item.subLine ? (
                      <p className="text-[0.6875rem]" style={{ color: INK_FAINT }}>{item.subLine}</p>
                    ) : null}
                  </td>
                  <td className="py-2 pr-2 text-xs" style={{ color: INK_SOFT, fontFamily: MONO }}>{item.dose}</td>
                  <td className="py-2 pr-2 text-[0.8125rem]">{item.frequency}</td>
                  <td className="py-2 pr-2 text-xs" style={{ color: INK_SOFT, fontFamily: MONO }}>{item.duration}</td>
                  <td className="py-2 text-[0.8125rem]" style={{ color: INK_SOFT }}>{item.instructions}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </section>

      {/* Procedures | Follow-up */}
      <div className="mt-4 grid grid-cols-2 gap-x-7">
        <Block label="Procedures" colour={colour}>
          {content.procedures.length ? (
            <Bullets items={content.procedures} colour={colour} />
          ) : (
            <p className="italic">No procedures recorded</p>
          )}
        </Block>
        {content.followUp.length ? (
          <Block label="Follow-up" colour={colour}>
            {content.followUp.map((line) => (
              <p key={line}>{line}</p>
            ))}
          </Block>
        ) : (
          <div />
        )}
      </div>

      {content.advice.length ? (
        <div className="mt-4">
          <Block label="Advice" colour={colour}>
            <Bullets items={content.advice} colour={colour} />
          </Block>
        </div>
      ) : null}

      {/* Complication callout */}
      <div
        className="mt-5 border-l-[3px] px-5 py-3"
        style={{ backgroundColor: CALLOUT_BG, borderColor: colour }}
      >
        <p className="text-[0.5625rem] font-bold uppercase tracking-[0.16em]" style={{ color: colour }}>
          Complication or reaction
        </p>
        <p className="mt-1 text-xs leading-relaxed" style={{ color: INK_SOFT }}>
          {view.complicationNotice.join(" ")}
        </p>
      </div>

      {/* Signature */}
      <div className="ml-auto mt-5 w-[240px] border-t pt-1.5 text-right" style={{ borderColor: HAIRLINE }}>
        <p className="text-[0.8125rem] font-bold">{view.doctor.name}</p>
        {view.doctor.signatureTitle ? (
          <p className="text-[0.6875rem]" style={{ color: INK_SOFT }}>{view.doctor.signatureTitle}</p>
        ) : null}
      </div>

      {/* Footer, pinned to the bottom of the sheet */}
      <footer className="mt-auto pt-8">
        <div className="h-[5px]" style={rule} />
        <div className="mt-3 grid grid-cols-3 gap-3">
          {clinic.addresses.map((address) => (
            <div key={address.label}>
              <p className="text-[0.5625rem] font-bold uppercase tracking-[0.14em]" style={{ color: colour }}>
                {address.label}
              </p>
              {address.lines.map((line) => (
                <p key={line} className="text-[0.6875rem]" style={{ color: INK_SOFT }}>{line}</p>
              ))}
            </div>
          ))}
          <div className="col-start-3 text-right">
            <p className="text-[0.5625rem] font-bold uppercase tracking-[0.14em]" style={{ color: colour }}>
              Appointments
            </p>
            {[clinic.website, clinic.legalName].filter(Boolean).map((line) => (
              <p key={line} className="text-[0.6875rem]" style={{ color: INK_SOFT }}>{line}</p>
            ))}
          </div>
        </div>
        <p className="mt-3 text-center text-[0.5625rem]" style={{ color: INK_FAINT }}>
          Prescription valid for the duration stated. Medicines to be dispensed against this record only. Patient data handled in accordance with the DPDP Act, 2023.
        </p>
      </footer>
    </article>
  );
}
