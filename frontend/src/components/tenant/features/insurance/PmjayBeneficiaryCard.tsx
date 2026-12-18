"use client";

import { Button } from "@/components/ui/button";
import type { PmjayBisBeneficiary } from "@/services/insurance-masters.service";
import { displayRef } from "@/lib/display-ref";

function initials(name: string) {
  return name
    .split(" ")
    .map((part) => part[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();
}

function formatDate(value: string) {
  try {
    return new Date(`${value}T00:00:00Z`).toLocaleDateString("en-IN", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    });
  } catch {
    return value;
  }
}

/** A deterministic block pattern standing in for a QR code — a visual cue, not a scannable one. */
function qrPattern(seed: string) {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  const cells: boolean[] = [];
  for (let i = 0; i < 25; i += 1) {
    cells.push(((hash >> i % 24) & 1) === 1);
  }
  return cells;
}

/**
 * Renders a beneficiary record in the same card layout as the physical
 * Ayushman Bharat PM-JAY "Golden Card": tricolour header band, National
 * Health Authority byline, photo box, PMJAY ID in a highlighted strip, and a
 * QR-style corner — so a simulated record reads like the document staff
 * already recognise. The "SIMULATED" ribbon and the QR block's own caption
 * keep the fact that this is demo/mock data (no live NHA connection, and no
 * scannable code) honestly visible rather than letting the card be mistaken
 * for a genuine one.
 */
export function PmjayBeneficiaryCard({
  beneficiary,
  onUse,
}: {
  beneficiary: PmjayBisBeneficiary;
  onUse?: () => void;
}) {
  const qr = qrPattern(beneficiary.pmjayId);

  return (
    <div className="relative overflow-hidden rounded-xl border border-amber-300/70 dark:border-amber-700/50 shadow-md max-w-md">
      <div className="absolute top-3 -right-9 rotate-45 bg-red-600 text-white text-[0.6rem] font-semibold px-10 py-0.5 shadow z-10">
        SIMULATED
      </div>

      {/* Tricolour strip, matching the card's official header band */}
      <div className="h-1.5 flex">
        <div className="flex-1 bg-orange-500" />
        <div className="flex-1 bg-white" />
        <div className="flex-1 bg-green-600" />
      </div>

      <div className="bg-gradient-to-r from-amber-500 via-yellow-500 to-amber-500 px-4 py-2 flex items-center justify-between">
        <div>
          <p className="text-white text-[0.95rem] leading-tight" style={{ fontWeight: 800, letterSpacing: "0.01em" }}>
            आयुष्मान भारत · Ayushman Bharat
          </p>
          <p className="text-white/90 text-[0.625rem] leading-tight">
            Pradhan Mantri Jan Arogya Yojana (PM-JAY) · National Health Authority
          </p>
        </div>
        <span
          className={`text-[0.625rem] px-2 py-0.5 rounded-full whitespace-nowrap ${
            beneficiary.cardStatus === "ISSUED"
              ? "bg-emerald-600 text-white"
              : "bg-red-700 text-white"
          }`}
        >
          {beneficiary.cardStatus === "ISSUED" ? "Card Issued" : "e-KYC Pending"}
        </span>
      </div>

      <div className="bg-white dark:bg-zinc-950 p-4">
        <div className="flex gap-3">
          <div className="w-16 h-16 rounded-md border-2 border-amber-400 bg-amber-50 dark:bg-amber-900/30 text-amber-700 dark:text-amber-300 flex items-center justify-center text-lg flex-shrink-0" style={{ fontWeight: 700 }}>
            {initials(beneficiary.beneficiaryName)}
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-sm text-gray-900 dark:text-white truncate" style={{ fontWeight: 700 }}>
              {beneficiary.beneficiaryName}
            </p>
            <p className="text-xs text-gray-500 dark:text-zinc-400">
              {beneficiary.gender} · {beneficiary.age} yrs · {beneficiary.category === "RURAL" ? "Rural" : "Urban"} Household
            </p>
            <p className="text-xs text-gray-500 dark:text-zinc-400">
              {beneficiary.district}, {beneficiary.state}
            </p>
          </div>
          <div className="flex-shrink-0 flex flex-col items-center">
            <div className="grid grid-cols-5 gap-[1px] w-10 h-10 bg-gray-900 dark:bg-zinc-200 p-1 rounded-sm">
              {qr.map((on, index) => (
                <span
                  key={index}
                  className={on ? "bg-white dark:bg-zinc-900" : "bg-gray-900 dark:bg-zinc-200"}
                />
              ))}
            </div>
            <span className="text-[0.5rem] text-gray-400 dark:text-zinc-600 mt-0.5">demo QR</span>
          </div>
        </div>

        <div className="mt-3 rounded-md bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 px-3 py-2">
          <p className="text-[0.625rem] text-amber-700 dark:text-amber-400 uppercase tracking-wide" style={{ fontWeight: 600 }}>
            PM-JAY Beneficiary ID
          </p>
          <p className="text-sm text-gray-900 dark:text-white font-mono" style={{ fontWeight: 700, letterSpacing: "0.03em" }}>
            {displayRef(beneficiary.pmjayId)}
          </p>
        </div>

        <div className="mt-2 grid grid-cols-2 gap-x-3 gap-y-0.5 text-[0.6875rem] text-gray-600 dark:text-zinc-400">
          <span>
            Family ID: <span className="text-gray-900 dark:text-white font-mono">{displayRef(beneficiary.familyId)}</span>
          </span>
          <span>Valid till: {formatDate(beneficiary.validTill)}</span>
          <span className="col-span-2">Scheme: {beneficiary.schemeName}</span>
        </div>

        {onUse && (
          <Button type="button" size="sm" className="w-full h-8 mt-3" onClick={onUse}>
            Use This Beneficiary
          </Button>
        )}
      </div>
    </div>
  );
}
