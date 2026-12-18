"use client";

import type { ReactNode } from "react";
import type { ConsultationSummaryView } from "@/services/appointments.service";

/**
 * "Classic Rx Pad" — the consultation summary as a traditional doctor's
 * prescription pad, laid out like its PDF (rx-pad.pdf.ts on the server): the
 * doctor heads the page, the clinic sits to the right, and the medicines
 * follow a large Rx mark as a numbered list. Every word comes from the summary
 * view, and it stays a white sheet in a dark theme.
 */

const INK = "#1f1d24";
const INK_SOFT = "#4b4757";
const INK_FAINT = "#8d8899";
const HAIRLINE = "#dcd8e2";
const ALERT = "#b42318";
const SERIF = 'Georgia, "Times New Roman", serif';
const MONO = 'ui-monospace, "Courier New", Courier, monospace';

const LEGAL_LINE =
  "Prescription valid for the duration stated. Medicines to be dispensed against this record only. Patient data handled in accordance with the DPDP Act, 2023.";

function DoubleRule({ colour, thin = false }: { colour: string; thin?: boolean }) {
  return (
    <div aria-hidden className={thin ? "space-y-[2px]" : "space-y-[3px]"}>
      <div className={thin ? "h-[1.5px]" : "h-[3px]"} style={{ backgroundColor: colour }} />
      <div className={thin ? "h-[0.5px]" : "h-px"} style={{ backgroundColor: colour }} />
    </div>
  );
}

function Label({ colour, children }: { colour: string; children: ReactNode }) {
  return (
    <p
      className="mb-1 text-[0.625rem] font-bold uppercase tracking-[0.12em]"
      style={{ color: colour }}
    >
      {children}
    </p>
  );
}

function Bullets({ items, colour }: { items: string[]; colour: string }) {
  return (
    <ul className="space-y-0.5">
      {items.map((item, index) => (
        <li key={`${index}-${item}`} className="flex gap-2">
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
      <Label colour={colour}>{label}</Label>
      <div className="text-xs leading-snug">{children}</div>
    </section>
  );
}

/** Credentials and title under the signature, each once. */
function signatureLines(view: ConsultationSummaryView): string[] {
  const seen = new Set<string>();
  return [view.doctor.credentials, view.doctor.signatureTitle].filter((line) => {
    const key = line.trim().toLowerCase();
    if (!key || seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  });
}

export function RxPadSheet({ view }: { view: ConsultationSummaryView }) {
  const { clinic, content } = view;
  const colour = clinic.primaryColor;
  const firstAddress = clinic.addresses[0];

  const strip = [
    { label: "Name", value: view.patient.name, flex: 25, bold: true },
    { label: "Age / Sex", value: view.patient.ageGender, flex: 13 },
    { label: "Patient", value: view.patient.idLine, flex: 34 },
    { label: "Date", value: view.date, flex: 15 },
    { label: "Ref", value: view.reference ?? "", flex: 13 },
  ].filter((field) => field.value);

  const left: ReactNode[] = [];
  const right: ReactNode[] = [];
  if (view.chiefComplaint || content.symptoms.length) {
    left.push(
      <Block key="complaints" label="Complaints" colour={colour}>
        {view.chiefComplaint ? (
          <p className="whitespace-pre-wrap">{view.chiefComplaint}</p>
        ) : null}
        {content.symptoms.length ? (
          <div className={view.chiefComplaint ? "mt-1" : undefined}>
            <Bullets items={content.symptoms} colour={colour} />
          </div>
        ) : null}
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
  if (view.diagnoses.length) {
    right.push(
      <Block key="dx" label="Diagnosis" colour={colour}>
        {view.diagnoses.map((diagnosis) => (
          <p key={`${diagnosis.name}-${diagnosis.code}`} className="font-bold">
            {diagnosis.name}
            {diagnosis.code ? (
              <span
                className="ml-2 text-[0.6875rem] font-normal"
                style={{ color: INK_FAINT, fontFamily: MONO }}
              >
                {diagnosis.code}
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
          <p className="text-[0.6875rem]" style={{ color: INK_FAINT, fontFamily: MONO }}>
            {view.severity.scores}
          </p>
        ) : null}
      </Block>,
    );
  }
  if (content.allergies.length) {
    right.push(
      <Block key="allergy" label="Allergies" colour={colour}>
        <p className="font-bold" style={{ color: ALERT }}>
          Allergy: {content.allergies.join(", ")}
        </p>
      </Block>,
    );
  }
  if (content.investigations.length) {
    right.push(
      <Block key="inv" label="Investigations" colour={colour}>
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

  const addressLine = clinic.addresses
    .map((address) => {
      const body = address.lines.filter(Boolean).join(", ");
      return address.label && body ? `${address.label}: ${body}` : address.label || body;
    })
    .filter(Boolean)
    .join("  |  ");

  return (
    <article
      className="mx-auto flex min-h-[1123px] w-full max-w-[794px] flex-col bg-white px-[44px] pb-6 pt-[40px] shadow-sm"
      style={{ colorScheme: "light", color: INK, fontFamily: "Helvetica, Arial, sans-serif" }}
      aria-label="Consultation summary — prescription pad"
    >
      {/* Header: doctor left, clinic right */}
      <header className="flex items-start justify-between gap-6">
        <div className="min-w-0">
          <p
            className="text-[1.75rem] font-bold leading-tight"
            style={{ color: colour, fontFamily: SERIF }}
          >
            {view.doctor.name}
          </p>
          {view.doctor.credentials ? (
            <p className="mt-0.5 text-xs" style={{ color: INK_SOFT }}>
              {view.doctor.credentials}
            </p>
          ) : null}
          {view.doctor.visitLine ? (
            <p className="mt-0.5 text-[0.6875rem]" style={{ color: INK_FAINT }}>
              {view.doctor.visitLine}
            </p>
          ) : null}
        </div>
        <div className="flex max-w-[45%] shrink-0 flex-col items-end text-right">
          {clinic.logoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={clinic.logoUrl}
              alt={clinic.clinicName}
              className="mb-1 max-h-[54px] max-w-[220px] object-contain"
            />
          ) : (
            <p className="text-base font-bold leading-tight">{clinic.clinicName}</p>
          )}
          {clinic.tagline ? (
            <p className="mt-0.5 text-[0.6875rem]" style={{ color: INK_SOFT }}>
              {clinic.tagline}
            </p>
          ) : null}
          {firstAddress?.lines.map((line) => (
            <p key={line} className="text-[0.625rem] leading-snug" style={{ color: INK_FAINT }}>
              {line}
            </p>
          ))}
          {clinic.website ? (
            <p className="text-[0.625rem]" style={{ color: colour }}>
              {clinic.website}
            </p>
          ) : null}
        </div>
      </header>
      <div className="mt-3">
        <DoubleRule colour={colour} />
      </div>

      {/* Patient strip */}
      {strip.length ? (
        <div
          className="mt-3 flex flex-wrap gap-x-3 gap-y-2 rounded-md border px-3 py-2.5"
          style={{ borderColor: HAIRLINE }}
        >
          {strip.map((field) => (
            <div key={field.label} className="min-w-[70px]" style={{ flex: `${field.flex} 1 0%` }}>
              <p
                className="text-[0.5rem] font-bold uppercase tracking-[0.12em]"
                style={{ color: INK_FAINT }}
              >
                {field.label}
              </p>
              <p className={`text-[0.8125rem] leading-snug ${field.bold ? "font-bold" : ""}`}>
                {field.value}
              </p>
            </div>
          ))}
        </div>
      ) : null}
      {view.patient.vitals ? (
        <p className="mt-1.5 px-0.5 text-[0.6875rem]" style={{ color: INK_SOFT }}>
          <span className="font-bold">Vitals: </span>
          {view.patient.vitals}
        </p>
      ) : null}

      {/* Clinical notes, two columns */}
      {left.length || right.length ? (
        <div className="mt-4 grid grid-cols-2 gap-x-7">
          <div className="space-y-2.5">{left}</div>
          <div className="space-y-2.5">{right}</div>
        </div>
      ) : null}

      {/* The Rx */}
      <section className="mt-5 flex gap-2">
        <span
          aria-hidden
          className="w-[54px] shrink-0 text-[2.6rem] font-bold italic leading-none"
          style={{ color: colour, fontFamily: SERIF }}
        >
          ℞
        </span>
        <div className="min-w-0 flex-1 pt-2">
          {view.prescriptions.length === 0 ? (
            <p className="text-xs italic" style={{ color: INK_SOFT }}>
              No medicines prescribed
            </p>
          ) : (
            <ol className="space-y-2">
              {view.prescriptions.map((item, index) => {
                const regimen = [item.dose, item.frequency, item.duration]
                  .filter(Boolean)
                  .join(" — ");
                return (
                  <li key={`${index}-${item.medicine}`} className="flex text-xs leading-snug">
                    <span className="w-6 shrink-0 text-[0.8125rem] font-bold">{index + 1}.</span>
                    <div className="min-w-0">
                      <p>
                        <span className="text-[0.8125rem] font-bold uppercase">{item.medicine}</span>
                        {item.subLine ? (
                          <span className="ml-2 text-[0.625rem]" style={{ color: INK_FAINT }}>
                            {item.subLine}
                          </span>
                        ) : null}
                      </p>
                      {regimen ? <p>{regimen}</p> : null}
                      {item.instructions ? (
                        <p className="text-[0.6875rem] italic" style={{ color: INK_SOFT }}>
                          {item.instructions}
                        </p>
                      ) : null}
                    </div>
                  </li>
                );
              })}
            </ol>
          )}
        </div>
      </section>

      {content.procedures.length ? (
        <div className="mt-4">
          <Block label="Procedures" colour={colour}>
            <Bullets items={content.procedures} colour={colour} />
          </Block>
        </div>
      ) : null}
      {content.advice.length ? (
        <div className="mt-3">
          <Block label="Advice" colour={colour}>
            <Bullets items={content.advice} colour={colour} />
          </Block>
        </div>
      ) : null}

      {content.followUp.length ? (
        <p
          className="mt-3 rounded px-3 py-1.5 text-[0.8125rem] font-bold"
          style={{ backgroundColor: `color-mix(in srgb, ${colour} 10%, white)` }}
        >
          <span style={{ color: colour }}>Next visit: </span>
          {content.followUp.join(" · ")}
        </p>
      ) : null}

      {/* Complication or reaction */}
      <div className="mt-3 rounded border px-3 py-2" style={{ borderColor: HAIRLINE }}>
        <p
          className="text-[0.5625rem] font-bold uppercase tracking-[0.14em]"
          style={{ color: colour }}
        >
          Complication or reaction
        </p>
        <p className="mt-0.5 text-[0.6875rem] leading-relaxed" style={{ color: INK_SOFT }}>
          {view.complicationNotice.join(" ")}
        </p>
      </div>

      {/* Signature: room for a wet signature above the line */}
      <div className="ml-auto mt-12 w-[266px] border-t pt-1.5 text-right" style={{ borderColor: HAIRLINE }}>
        <p className="text-[0.8125rem] font-bold">{view.doctor.name}</p>
        {signatureLines(view).map((line) => (
          <p key={line} className="text-[0.6875rem]" style={{ color: INK_SOFT }}>
            {line}
          </p>
        ))}
      </div>

      {/* Footer, pinned to the bottom of the sheet */}
      <footer className="mt-auto pt-8 text-center" style={{ color: INK_FAINT }}>
        <DoubleRule colour={colour} thin />
        {addressLine ? <p className="mt-2 text-[0.625rem]">{addressLine}</p> : null}
        {clinic.consultants.length ? (
          <p className="text-[0.625rem]">Consultants: {clinic.consultants.join(" · ")}</p>
        ) : null}
        <p className="mt-2 text-[0.5625rem]">{LEGAL_LINE}</p>
      </footer>
    </article>
  );
}
