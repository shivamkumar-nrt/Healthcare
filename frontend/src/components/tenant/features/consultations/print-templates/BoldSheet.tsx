"use client";

import type { ReactNode } from "react";
import type { ConsultationSummaryView } from "@/services/appointments.service";

/**
 * "Bold Brand Header" on screen — the same layout the server's bold PDF draws:
 * a full-width band in the clinic's primary colour, tinted cards for the body
 * and a matching band at the foot of the sheet. Every word comes from the
 * summary view, and it stays a white sheet of paper in a dark theme.
 */

const INK = "#1f1b2d";
const SOFT = "#514b60";
const FAINT = "#8f899c";
const ALLERGY_BG = "#fde8ea";
const ALLERGY_INK = "#b42318";
/** Stands in for a brand colour that is not a usable hex value. */
const FALLBACK_COLOUR = "#6b6575";
const MONO =
  'ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace';

function parseHex(value: unknown): [number, number, number] | null {
  if (typeof value !== "string") {
    return null;
  }
  const raw = value.trim().replace(/^#/, "");
  const full = /^[0-9a-f]{3}$/i.test(raw)
    ? raw
        .split("")
        .map((digit) => digit + digit)
        .join("")
    : raw;
  if (!/^[0-9a-f]{6}$/i.test(full)) {
    return null;
  }
  return [0, 2, 4].map((start) => parseInt(full.slice(start, start + 2), 16)) as [
    number,
    number,
    number,
  ];
}

/**
 * Mixes a brand colour toward white, keeping `strength` of it. Mirrors the
 * server's helper so the preview's tints match the printed ones.
 */
function tint(value: unknown, strength: number): string {
  const rgb = parseHex(value) ?? (parseHex(FALLBACK_COLOUR) as [number, number, number]);
  const keep = Math.min(1, Math.max(0, strength));
  return `#${rgb
    .map((channel) =>
      Math.round(255 - (255 - channel) * keep)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
}

interface Palette {
  primary: string;
  accent: string;
  onBrand: string;
  cardFill: string;
  cardBorder: string;
  zebra: string;
  pill: string;
  severityPill: string;
  callout: string;
}

function palette(view: ConsultationSummaryView): Palette {
  const primary = tint(view.clinic.primaryColor, 1);
  const accent = tint(view.clinic.accentColor, 1);
  return {
    primary,
    accent,
    onBrand: tint(primary, 0.2),
    cardFill: tint(primary, 0.06),
    cardBorder: tint(primary, 0.18),
    zebra: tint(primary, 0.05),
    pill: tint(primary, 0.12),
    severityPill: tint(accent, 0.24),
    callout: tint(accent, 0.14),
  };
}

function TinyLabel({ colour, children }: { colour: string; children: ReactNode }) {
  return (
    <p
      className="text-[8.5px] font-bold uppercase leading-none tracking-[0.2em]"
      style={{ color: colour }}
    >
      {children}
    </p>
  );
}

function Card({
  label,
  p,
  className = "",
  children,
}: {
  label: string;
  p: Palette;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section
      className={`break-inside-avoid rounded-lg border px-3 py-3 ${className}`}
      style={{ backgroundColor: p.cardFill, borderColor: p.cardBorder }}
    >
      <TinyLabel colour={p.primary}>{label}</TinyLabel>
      <div className="mt-2 text-[11.7px] leading-snug">{children}</div>
    </section>
  );
}

function Bullets({ items, colour }: { items: string[]; colour: string }) {
  return (
    <ul className="space-y-1">
      {items.map((item, index) => (
        <li key={`${index}-${item}`} className="flex gap-2">
          <span
            className="mt-[0.4rem] h-1 w-1 shrink-0 rounded-full"
            style={{ backgroundColor: colour }}
          />
          <span>{item}</span>
        </li>
      ))}
    </ul>
  );
}

export function BoldSheet({ view }: { view: ConsultationSummaryView }) {
  const { clinic, content } = view;
  const p = palette(view);

  const left: ReactNode[] = [];
  const right: ReactNode[] = [];
  if (view.chiefComplaint) {
    left.push(
      <Card key="cc" label="Chief complaint" p={p}>
        <p className="whitespace-pre-wrap">{view.chiefComplaint}</p>
      </Card>,
    );
  }
  if (content.symptoms.length) {
    left.push(
      <Card key="sym" label="Symptoms" p={p}>
        <Bullets items={content.symptoms} colour={p.primary} />
      </Card>,
    );
  }
  if (content.examination) {
    left.push(
      <Card key="exam" label="Examination" p={p}>
        <p className="whitespace-pre-wrap">{content.examination}</p>
      </Card>,
    );
  }
  if (content.clinicalNotes) {
    left.push(
      <Card key="notes" label="Clinical notes" p={p}>
        <p className="whitespace-pre-wrap">{content.clinicalNotes}</p>
      </Card>,
    );
  }
  if (view.diagnoses.length) {
    right.push(
      <Card key="dx" label="Diagnosis" p={p}>
        <div className="flex flex-col items-start gap-1">
          {view.diagnoses.map((diagnosis) => (
            <span
              key={`${diagnosis.name}-${diagnosis.code}`}
              className="rounded-full px-2 py-0.5 text-[11.5px] font-bold"
              style={{ backgroundColor: p.pill, color: INK }}
            >
              {diagnosis.name}
              {diagnosis.code ? (
                <span
                  className="ml-1.5 text-[10px] font-normal"
                  style={{ color: FAINT, fontFamily: MONO }}
                >
                  {diagnosis.code}
                </span>
              ) : null}
            </span>
          ))}
        </div>
      </Card>,
    );
  }
  if (view.severity) {
    right.push(
      <Card key="sev" label="Severity" p={p}>
        {view.severity.headline ? (
          <span
            className="inline-block rounded-full px-2 py-0.5 text-[11.2px] font-bold"
            style={{ backgroundColor: p.severityPill, color: INK }}
          >
            {view.severity.headline}
          </span>
        ) : null}
        {view.severity.scores ? (
          <p className="mt-1 text-[10.4px]" style={{ color: FAINT, fontFamily: MONO }}>
            {view.severity.scores}
          </p>
        ) : null}
      </Card>,
    );
  }
  if (content.allergies.length) {
    right.push(
      <Card key="allergy" label="Allergies" p={p}>
        <div className="flex flex-wrap gap-1.5">
          {content.allergies.map((allergy) => (
            <span
              key={allergy}
              className="rounded-full px-2 py-0.5 text-[10.7px] font-bold"
              style={{ backgroundColor: ALLERGY_BG, color: ALLERGY_INK }}
            >
              {allergy}
            </span>
          ))}
        </div>
      </Card>,
    );
  }
  if (content.investigations.length) {
    right.push(
      <Card key="inv" label="Investigations" p={p}>
        <Bullets items={content.investigations} colour={p.primary} />
      </Card>,
    );
  }

  // A lone column takes the full width, as on the printed sheet.
  const clinical = left.length && right.length ? [left, right] : [[...left, ...right]];

  return (
    <article
      className="mx-auto flex min-h-[1123px] w-full max-w-[794px] flex-col overflow-hidden bg-white shadow-sm"
      style={{ colorScheme: "light", color: INK, fontFamily: "Helvetica, Arial, sans-serif" }}
      aria-label="Consultation summary"
    >
      {/* Brand band */}
      <header
        className="flex min-h-[133px] items-center justify-between gap-6 px-[48px] py-6"
        style={{ backgroundColor: p.primary }}
      >
        <div className="min-w-0">
          {clinic.logoUrl ? (
            <div className="mb-2 inline-block rounded-md bg-white p-2">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={clinic.logoUrl}
                alt={clinic.clinicName}
                className="max-h-[50px] max-w-[200px] object-contain"
              />
            </div>
          ) : (
            <p className="text-[26.7px] font-bold leading-tight text-white">
              {clinic.clinicName}
            </p>
          )}
          {clinic.tagline ? (
            <p
              className="mt-1 text-[9.6px] uppercase tracking-[0.16em]"
              style={{ color: p.onBrand }}
            >
              {clinic.tagline}
            </p>
          ) : null}
          {clinic.locality ? (
            <p
              className="mt-0.5 text-[9px] uppercase tracking-[0.18em]"
              style={{ color: p.onBrand }}
            >
              {clinic.locality}
            </p>
          ) : null}
        </div>
        <div className="shrink-0 text-right">
          <p className="text-[17.3px] font-bold tracking-[0.06em] text-white">{view.title}</p>
          <p className="text-[9.3px] tracking-[0.2em]" style={{ color: p.onBrand }}>
            {view.subtitle}
          </p>
          <div className="mt-2 space-y-px text-[10px] text-white" style={{ fontFamily: MONO }}>
            {view.date ? <p>{view.date}</p> : null}
            {view.reference ? <p>Ref {view.reference}</p> : null}
            {view.branchName ? <p>{view.branchName}</p> : null}
          </div>
        </div>
      </header>
      <div className="h-[5px]" style={{ backgroundColor: p.accent }} />

      <div className="flex flex-col gap-[13px] px-[48px] pt-[19px]">
        {/* Patient | Consultant */}
        <div className="grid grid-cols-2 gap-[13px]">
          <section
            className="rounded-lg border px-[13px] py-[13px]"
            style={{ backgroundColor: p.cardFill, borderColor: p.cardBorder }}
          >
            <TinyLabel colour={p.primary}>Patient</TinyLabel>
            <p className="mt-1.5 text-[18.7px] font-bold leading-tight">{view.patient.name}</p>
            {view.patient.ageGender ? (
              <p className="mt-0.5 text-[11.5px]" style={{ color: p.primary }}>
                {view.patient.ageGender}
              </p>
            ) : null}
            {view.patient.idLine ? (
              <p className="mt-1 text-[10.4px]" style={{ color: FAINT }}>
                {view.patient.idLine}
              </p>
            ) : null}
            {view.patient.vitals ? (
              <p className="mt-0.5 text-[10.4px]" style={{ color: SOFT }}>
                {view.patient.vitals}
              </p>
            ) : null}
          </section>
          <section
            className="rounded-lg border px-[13px] py-[13px]"
            style={{ backgroundColor: p.cardFill, borderColor: p.cardBorder }}
          >
            <TinyLabel colour={p.primary}>Consultant</TinyLabel>
            <p className="mt-1.5 text-[18.7px] font-bold leading-tight">{view.doctor.name}</p>
            {view.doctor.credentials ? (
              <p className="mt-0.5 text-[11.5px]" style={{ color: p.primary }}>
                {view.doctor.credentials}
              </p>
            ) : null}
            {view.doctor.visitLine ? (
              <p className="mt-1 text-[10.4px]" style={{ color: FAINT }}>
                {view.doctor.visitLine}
              </p>
            ) : null}
          </section>
        </div>

        {/* Consultants */}
        {clinic.consultants.length ? (
          <div className="flex items-start gap-3">
            <span className="mt-[5px] shrink-0">
              <TinyLabel colour={p.primary}>{clinic.consultantLabel}</TinyLabel>
            </span>
            <div className="flex flex-wrap gap-1.5">
              {clinic.consultants.map((name) => (
                <span
                  key={name}
                  className="rounded-full px-2 py-0.5 text-[10.4px]"
                  style={{ backgroundColor: p.pill, color: INK }}
                >
                  {name}
                </span>
              ))}
            </div>
          </div>
        ) : null}

        {/* Clinical cards */}
        {left.length || right.length ? (
          <div
            className={`grid items-start gap-[13px] ${clinical.length === 2 ? "grid-cols-2" : "grid-cols-1"}`}
          >
            {clinical.map((column, index) => (
              <div key={index} className="flex flex-col gap-[11px]">
                {column}
              </div>
            ))}
          </div>
        ) : null}

        {/* Prescription */}
        <section>
          <TinyLabel colour={p.primary}>Prescription</TinyLabel>
          <table data-print-sheet
            className="mt-2 w-full table-fixed border-separate border-spacing-0 text-left"
            style={{ borderBottom: `1px solid ${p.cardBorder}` }}
          >
            <colgroup>
              <col className="w-[30%]" />
              <col className="w-[12%]" />
              <col className="w-[17%]" />
              <col className="w-[12%]" />
              <col className="w-[29%]" />
            </colgroup>
            <thead>
              <tr className="text-[8.3px] uppercase tracking-[0.14em] text-white">
                {["Medicine", "Dose", "Frequency", "Duration", "Instructions"].map(
                  (label, index, labels) => (
                    <th
                      key={label}
                      className={`px-2 py-1.5 font-bold ${index === 0 ? "rounded-l-md" : ""} ${index === labels.length - 1 ? "rounded-r-md" : ""}`}
                      style={{ backgroundColor: p.primary }}
                    >
                      {label}
                    </th>
                  ),
                )}
              </tr>
            </thead>
            <tbody>
              {view.prescriptions.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-2 py-2.5 text-[11.7px] italic" style={{ color: SOFT }}>
                    No medicines prescribed
                  </td>
                </tr>
              ) : (
                view.prescriptions.map((item, index) => (
                  <tr
                    key={`${index}-${item.medicine}`}
                    className="align-top"
                    style={{ backgroundColor: index % 2 === 1 ? p.zebra : undefined }}
                  >
                    <td className="px-2 py-[7px]">
                      <p className="text-[11.7px] font-bold leading-snug" style={{ color: p.primary }}>
                        {item.medicine}
                      </p>
                      {item.subLine ? (
                        <p className="text-[9.6px]" style={{ color: FAINT }}>
                          {item.subLine}
                        </p>
                      ) : null}
                    </td>
                    <td className="px-2 py-[7px] text-[10.9px]" style={{ color: SOFT, fontFamily: MONO }}>
                      {item.dose}
                    </td>
                    <td className="px-2 py-[7px] text-[11.2px]">{item.frequency}</td>
                    <td className="px-2 py-[7px] text-[10.9px]" style={{ color: SOFT, fontFamily: MONO }}>
                      {item.duration}
                    </td>
                    <td className="px-2 py-[7px] text-[11.2px]" style={{ color: SOFT }}>
                      {item.instructions}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </section>

        {/* Procedures | Follow-up */}
        <div className="grid grid-cols-2 items-start gap-[13px]">
          <Card
            label="Procedures"
            p={p}
            className={content.followUp.length ? "" : "col-span-2"}
          >
            {content.procedures.length ? (
              <Bullets items={content.procedures} colour={p.primary} />
            ) : (
              <p className="italic" style={{ color: SOFT }}>
                No procedures recorded
              </p>
            )}
          </Card>
          {content.followUp.length ? (
            <Card label="Follow-up" p={p}>
              {content.followUp.map((line) => (
                <p key={line}>{line}</p>
              ))}
            </Card>
          ) : null}
        </div>

        {content.advice.length ? (
          <Card label="Advice" p={p}>
            <Bullets items={content.advice} colour={p.primary} />
          </Card>
        ) : null}

        {/* Complication callout */}
        <div
          className="flex items-center gap-3.5 rounded-lg px-3.5 py-3"
          style={{ backgroundColor: p.callout }}
        >
          <span
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-sm font-bold text-white"
            style={{ backgroundColor: p.accent }}
            aria-hidden="true"
          >
            !
          </span>
          <div>
            <p className="text-[9px] font-bold uppercase tracking-[0.18em]">
              Complication or reaction
            </p>
            <p className="mt-1 text-[11.2px] leading-snug" style={{ color: SOFT }}>
              {view.complicationNotice.join(" ")}
            </p>
          </div>
        </div>

        {/* Signature */}
        <div
          className="ml-auto mt-3 w-[253px] border-t pt-1.5 text-right"
          style={{ borderColor: p.cardBorder }}
        >
          <p className="text-[12.3px] font-bold">{view.doctor.name}</p>
          {view.doctor.signatureTitle ? (
            <p className="text-[10.1px]" style={{ color: SOFT }}>
              {view.doctor.signatureTitle}
            </p>
          ) : null}
        </div>
      </div>

      {/* Footer, pinned to the bottom of the sheet */}
      <footer className="mt-auto pt-8">
        <p className="px-[48px] pb-2 text-center text-[8.3px]" style={{ color: FAINT }}>
          Prescription valid for the duration stated. Medicines to be dispensed against this record only. Patient data handled in accordance with the DPDP Act, 2023.
        </p>
        <div
          className="grid min-h-[59px] grid-cols-3 items-center gap-4 px-[48px] py-3"
          style={{ backgroundColor: p.primary }}
        >
          {clinic.addresses.slice(0, 2).map((address) => (
            <div key={address.label}>
              <TinyLabel colour="#ffffff">{address.label}</TinyLabel>
              <div className="mt-1">
                {address.lines.map((line) => (
                  <p key={line} className="text-[9.6px]" style={{ color: p.onBrand }}>
                    {line}
                  </p>
                ))}
              </div>
            </div>
          ))}
          <div className="col-start-3 text-right">
            {clinic.website ? (
              <p className="text-[10.1px] font-bold text-white">{clinic.website}</p>
            ) : null}
            {clinic.legalName ? (
              <p className="mt-0.5 text-[9.6px]" style={{ color: p.onBrand }}>
                {clinic.legalName}
              </p>
            ) : null}
          </div>
        </div>
      </footer>
    </article>
  );
}
