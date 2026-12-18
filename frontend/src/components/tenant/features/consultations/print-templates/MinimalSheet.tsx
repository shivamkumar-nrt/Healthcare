"use client";

import type { ReactNode } from "react";
import type { ConsultationSummaryView } from "@/services/appointments.service";

/**
 * "Modern Minimal" — the on-screen twin of minimal.pdf.ts. Neutral type on
 * white, hairline rules and one column of label/content rows; the brand colour
 * appears only as the header bar, the complication bar and bullet dots.
 *
 * Sizes are the PDF's points converted to CSS pixels (x 4/3) so the preview and
 * the printed sheet sit the same way on the page. It is a sheet of paper, so it
 * stays light in a dark theme.
 */

const INK = "#1f2328";
const SOFT = "#4b5563";
const GREY = "#6b7280";
const FAINT = "#9ca3af";
const HAIRLINE = "#e5e7eb";
const ALERT = "#dc2626";
const MONO =
  'ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace';

const LEGAL_LINE =
  "Prescription valid for the duration stated. Medicines to be dispensed against this record only. Patient data handled in accordance with the DPDP Act, 2023.";

function Label({ children, colour = GREY }: { children: ReactNode; colour?: string }) {
  return (
    <p
      className="text-[8.5px] font-bold uppercase leading-tight tracking-[0.19em]"
      style={{ color: colour }}
    >
      {children}
    </p>
  );
}

function Bullets({ items, colour }: { items: string[]; colour: string }) {
  return (
    <ul className="space-y-1">
      {items.map((item, index) => (
        <li key={`${index}-${item}`} className="flex gap-3">
          <span
            className="mt-[0.45em] h-1 w-1 shrink-0 rounded-full"
            style={{ backgroundColor: colour }}
          />
          <span>{item}</span>
        </li>
      ))}
    </ul>
  );
}

/** A body row: label in the left gutter, content to its right, hairline below. */
function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <section
      className="flex break-inside-avoid border-b py-3"
      style={{ borderColor: HAIRLINE }}
    >
      <div className="w-[147px] shrink-0 pr-4 pt-[3px]">
        <Label>{label}</Label>
      </div>
      <div className="min-w-0 flex-1 text-[12.3px] leading-[1.3]">{children}</div>
    </section>
  );
}

export function MinimalSheet({ view }: { view: ConsultationSummaryView }) {
  const { clinic, content } = view;
  const colour = clinic.primaryColor;

  const addressLine = [
    ...clinic.addresses.map((address) =>
      [address.label, address.lines.filter(Boolean).join(", ")]
        .filter(Boolean)
        .join(": "),
    ),
    clinic.website ?? "",
    clinic.legalName ?? "",
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <article
      className="mx-auto flex min-h-[1123px] w-full max-w-[794px] flex-col bg-white px-[64px] pb-[64px] pt-[64px] shadow-sm"
      style={{ colorScheme: "light", color: INK, fontFamily: "Helvetica, Arial, sans-serif" }}
      aria-label="Consultation summary"
    >
      {/* Header, with the slim brand bar in the left margin */}
      <header className="relative">
        <span
          aria-hidden
          className="absolute -left-[24px] bottom-[2px] top-0 w-[4px]"
          style={{ backgroundColor: colour }}
        />
        <div className="flex items-start justify-between gap-6">
          <div className="min-w-0 max-w-[55%]">
            {clinic.logoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={clinic.logoUrl}
                alt={clinic.clinicName}
                className="mb-1 max-h-[53px] max-w-[213px] object-contain"
              />
            ) : (
              <p className="text-[24px] font-bold leading-tight">{clinic.clinicName}</p>
            )}
            {clinic.tagline ? (
              <p className="mt-0.5 text-[10.4px]" style={{ color: GREY }}>
                {clinic.tagline}
              </p>
            ) : null}
            {clinic.locality ? (
              <p className="text-[9.6px]" style={{ color: FAINT }}>
                {clinic.locality}
              </p>
            ) : null}
          </div>
          <div
            className="w-[240px] shrink-0 space-y-px pt-0.5 text-right text-[10.4px]"
            style={{ color: GREY }}
          >
            {view.date ? <p>{view.date}</p> : null}
            {view.reference ? <p>Ref {view.reference}</p> : null}
            {view.branchName ? <p>{view.branchName}</p> : null}
          </div>
        </div>
        <div className="mt-[26px]">
          <Label>{view.title}</Label>
          <h1 className="mt-[6px] text-[26.5px] font-normal leading-tight">
            Consultation summary
          </h1>
        </div>
      </header>
      <div className="mt-[16px] h-px" style={{ backgroundColor: HAIRLINE }} />

      {/* Patient / Doctor / Visit */}
      <div
        className="grid grid-cols-3 gap-x-[32px] border-b pb-[16px] pt-[19px]"
        style={{ borderColor: HAIRLINE }}
      >
        <div>
          <Label colour={FAINT}>Patient</Label>
          <p className="mt-[6px] text-[14px] font-bold leading-snug">{view.patient.name}</p>
          <div className="mt-0.5 space-y-px text-[10.7px] leading-snug" style={{ color: SOFT }}>
            {view.patient.ageGender ? <p>{view.patient.ageGender}</p> : null}
            {view.patient.idLine ? <p>{view.patient.idLine}</p> : null}
            {view.patient.vitals ? <p>{view.patient.vitals}</p> : null}
          </div>
        </div>
        <div>
          <Label colour={FAINT}>Doctor</Label>
          <p className="mt-[6px] text-[14px] font-bold leading-snug">{view.doctor.name}</p>
          {view.doctor.credentials ? (
            <p className="mt-0.5 text-[10.7px] leading-snug" style={{ color: SOFT }}>
              {view.doctor.credentials}
            </p>
          ) : null}
        </div>
        <div>
          <Label colour={FAINT}>Visit</Label>
          {view.doctor.visitLine ? (
            <p className="mt-[6px] text-[10.7px] leading-snug" style={{ color: SOFT }}>
              {view.doctor.visitLine}
            </p>
          ) : null}
        </div>
      </div>

      {/* Clinical rows */}
      {view.chiefComplaint ? (
        <Row label="Chief complaint">
          <p className="whitespace-pre-wrap">{view.chiefComplaint}</p>
        </Row>
      ) : null}
      {content.symptoms.length ? (
        <Row label="Symptoms">
          <Bullets items={content.symptoms} colour={colour} />
        </Row>
      ) : null}
      {content.examination ? (
        <Row label="Examination">
          <p className="whitespace-pre-wrap">{content.examination}</p>
        </Row>
      ) : null}
      {view.diagnoses.length ? (
        <Row label="Diagnosis">
          {view.diagnoses.map((diagnosis) => (
            <p key={`${diagnosis.name}-${diagnosis.code}`}>
              {diagnosis.name}
              {diagnosis.code ? (
                <span className="ml-3 text-[10.7px]" style={{ color: FAINT, fontFamily: MONO }}>
                  {diagnosis.code}
                </span>
              ) : null}
            </p>
          ))}
        </Row>
      ) : null}
      {view.severity ? (
        <Row label="Severity">
          {view.severity.headline ? <p>{view.severity.headline}</p> : null}
          {view.severity.scores ? (
            <p className="mt-0.5 text-[10.7px]" style={{ color: FAINT, fontFamily: MONO }}>
              {view.severity.scores}
            </p>
          ) : null}
        </Row>
      ) : null}
      {content.allergies.length ? (
        <Row label="Allergies">
          <ul className="flex flex-wrap gap-x-[21px] gap-y-1">
            {content.allergies.map((allergy) => (
              <li key={allergy} className="flex items-center gap-[7px]">
                <span
                  className="h-[5px] w-[5px] shrink-0 rounded-full"
                  style={{ backgroundColor: ALERT }}
                />
                {allergy}
              </li>
            ))}
          </ul>
        </Row>
      ) : null}
      {content.investigations.length ? (
        <Row label="Investigations">
          <Bullets items={content.investigations} colour={colour} />
        </Row>
      ) : null}
      {content.clinicalNotes ? (
        <Row label="Clinical notes">
          <p className="whitespace-pre-wrap">{content.clinicalNotes}</p>
        </Row>
      ) : null}

      {/* Prescription */}
      <section className="mt-[21px]">
        <Label>Prescription</Label>
        <table data-print-sheet className="mt-[10px] w-full table-fixed border-collapse text-left">
          <colgroup>
            <col className="w-[30%]" />
            <col className="w-[13%]" />
            <col className="w-[18%]" />
            <col className="w-[12%]" />
            <col className="w-[27%]" />
          </colgroup>
          <thead>
            <tr
              className="border-b text-[8.5px] uppercase tracking-[0.19em]"
              style={{ borderColor: HAIRLINE, color: FAINT }}
            >
              <th className="pb-[5px] font-bold">Medicine</th>
              <th className="pb-[5px] font-bold">Dose</th>
              <th className="pb-[5px] font-bold">Frequency</th>
              <th className="pb-[5px] font-bold">Duration</th>
              <th className="pb-[5px] font-bold">Instructions</th>
            </tr>
          </thead>
          <tbody>
            {view.prescriptions.length === 0 ? (
              <tr className="border-b" style={{ borderColor: HAIRLINE }}>
                <td colSpan={5} className="py-[10px] text-[12.3px] italic" style={{ color: GREY }}>
                  No medicines prescribed
                </td>
              </tr>
            ) : (
              view.prescriptions.map((item, index) => (
                <tr
                  key={`${index}-${item.medicine}`}
                  className="border-b align-top text-[11.5px] leading-[1.3]"
                  style={{ borderColor: HAIRLINE }}
                >
                  <td className="py-[9px] pr-3">
                    <p className="text-[12px] font-bold">{item.medicine}</p>
                    {item.subLine ? (
                      <p className="text-[10px]" style={{ color: FAINT }}>
                        {item.subLine}
                      </p>
                    ) : null}
                  </td>
                  <td className="py-[9px] pr-3">{item.dose}</td>
                  <td className="py-[9px] pr-3">{item.frequency}</td>
                  <td className="py-[9px] pr-3">{item.duration}</td>
                  <td className="py-[9px] pr-3" style={{ color: SOFT }}>
                    {item.instructions}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </section>

      <Row label="Procedures">
        {content.procedures.length ? (
          <Bullets items={content.procedures} colour={colour} />
        ) : (
          <p className="italic" style={{ color: GREY }}>
            No procedures recorded
          </p>
        )}
      </Row>
      {content.followUp.length ? (
        <Row label="Follow-up">
          {content.followUp.map((line) => (
            <p key={line}>{line}</p>
          ))}
        </Row>
      ) : null}
      {content.advice.length ? (
        <Row label="Advice">
          <Bullets items={content.advice} colour={colour} />
        </Row>
      ) : null}

      {/* If something goes wrong */}
      <div className="mt-[24px] border-l-[3px] pl-[16px]" style={{ borderColor: colour }}>
        <Label>If something goes wrong</Label>
        <p className="mt-[4px] text-[11.5px] leading-[1.35]" style={{ color: SOFT }}>
          {view.complicationNotice.join(" ")}
        </p>
      </div>

      {/* Signature */}
      <div
        className="ml-auto mt-[40px] w-[267px] border-t pt-[8px] text-right"
        style={{ borderColor: HAIRLINE }}
      >
        <p className="text-[12.3px] font-bold">{view.doctor.name}</p>
        {view.doctor.signatureTitle ? (
          <p className="text-[10px]" style={{ color: GREY }}>
            {view.doctor.signatureTitle}
          </p>
        ) : null}
      </div>

      {/* Footer, pinned to the bottom of the sheet */}
      <div className="mt-auto pt-[32px]">
        <footer
          className="space-y-[4px] border-t pt-[12px] text-[9px] leading-snug"
          style={{ borderColor: HAIRLINE, color: GREY }}
        >
          {addressLine ? <p>{addressLine}</p> : null}
          {clinic.consultants.length ? (
            <p>Consultants: {clinic.consultants.join(" · ")}</p>
          ) : null}
          <p className="text-[8.3px]" style={{ color: FAINT }}>
            {LEGAL_LINE}
          </p>
        </footer>
      </div>
    </article>
  );
}
