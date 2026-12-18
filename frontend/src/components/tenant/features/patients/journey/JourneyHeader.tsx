"use client";

import type { ReactNode } from "react";
import { Star, Users } from "lucide-react";
import type { JourneyHeader as JourneyHeaderData } from "@/services/patient-journey.service";
import { normalizeAssetUrl } from "@/lib/asset-url";

/** `2026-03-14` → `Mar 2026`. Month precision is all this line is for. */
function formatRegisteredSince(value: string): string {
  const date = new Date(`${value.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) {
    return value;
  }
  return date.toLocaleDateString("en-GB", {
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

function initials(name: string): string {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part.charAt(0).toUpperCase())
      .join("") || "?"
  );
}

/**
 * A consent chip on the gradient bar. Never colour alone — the tick/cross and
 * the label carry the state too.
 */
function Chip({
  children,
  tone = "plain",
}: {
  children: React.ReactNode;
  tone?: "plain" | "ok" | "warn" | "gold";
}) {
  const tones: Record<string, string> = {
    plain: "bg-white/15 border-white/30",
    ok: "bg-[rgba(102,187,140,.25)] border-[rgba(150,220,180,.55)]",
    warn: "bg-[rgba(220,120,110,.28)] border-[rgba(255,170,160,.55)]",
    gold: "bg-[rgba(201,162,75,.35)] border-[rgba(240,215,150,.6)]",
  };
  return (
    <span
      className={`whitespace-nowrap rounded-full border px-2.5 py-1 text-[0.6875rem] ${tones[tone]}`}
    >
      {children}
    </span>
  );
}

export function JourneyHeader({
  header,
  hasActivePackage,
  actions,
  maxWidthClassName = "max-w-[1280px]",
}: {
  header: JourneyHeaderData;
  hasActivePackage: boolean;
  /**
   * Controls placed at the right of the band. The Patient Detail modal puts
   * View Profile and its close button here, so the band is the modal's header
   * instead of sitting under a second, white one.
   */
  actions?: ReactNode;
  /** Matches the body below it, which is wider in the modal. */
  maxWidthClassName?: string;
}) {
  const ageSex = [header.age === null ? null : `${header.age} y`, header.gender]
    .filter(Boolean)
    .join(" · ");

  return (
    <header className="sticky top-0 z-50 bg-[linear-gradient(105deg,var(--journey-plum-dark),var(--journey-plum)_55%,var(--journey-slate))] px-4 py-4 text-white shadow-[0_2px_14px_rgba(60,40,70,.18)] sm:px-7">
      <div
        className={`mx-auto flex ${maxWidthClassName} flex-wrap items-center gap-4`}
      >
        <div className="journey-display relative flex h-[50px] w-[50px] shrink-0 items-center justify-center overflow-hidden rounded-full border-[2.5px] border-white/65 bg-[var(--gold)] text-[1.125rem] font-bold text-[var(--journey-plum-dark)]">
          {initials(header.fullName)}
          {/* The patient's own photo over the initials; if it cannot load,
              the initials underneath still show. */}
          {header.avatar ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={normalizeAssetUrl(header.avatar)}
              alt={header.fullName}
              className="absolute inset-0 h-full w-full object-cover"
              onError={(event) => {
                event.currentTarget.style.display = "none";
              }}
            />
          ) : null}
        </div>

        <div className="min-w-0">
          <h1 className="text-[1.1875rem] font-semibold">{header.fullName}</h1>
          <div className="mt-0.5 flex flex-wrap gap-x-3 gap-y-1 text-[0.75rem] opacity-85">
            <span className="journey-mono">UHID {header.uhid}</span>
            {ageSex ? <span>{ageSex}</span> : null}
            <span>
              {header.phone ?? "No phone on record"}
              {header.phoneFamilyShared ? (
                <span
                  className="ml-1 inline-flex items-center gap-1"
                  title="Another patient is registered on this number — check who you are writing to before sending anything."
                >
                  <Users className="h-3 w-3" aria-hidden />
                  shared
                </span>
              ) : null}
            </span>
            {/* How long the patient has been with the clinic. Added from the
                updated mockup; the consent chips and Message/Book buttons
                beside it there stay removed, per the note below. */}
            {header.registeredSince ? (
              <span>Since {formatRegisteredSince(header.registeredSince)}</span>
            ) : null}
          </div>
        </div>

        {/* Consent chips, channel/language and the Message and Book buttons
            were removed at the client's request: this record is for reading a
            patient's clinical history, and the marketing-consent state was
            taking the most prominent space on it. The package chip stays —
            that is clinical context, not a communication preference. */}
        {hasActivePackage || actions ? (
          <div className="ml-auto flex flex-wrap items-center gap-[7px]">
            {hasActivePackage ? (
              <Chip tone="gold">
                <Star className="mr-0.5 inline h-3 w-3" aria-hidden />
                Package
              </Chip>
            ) : null}
            {actions}
          </div>
        ) : null}
      </div>
    </header>
  );
}
