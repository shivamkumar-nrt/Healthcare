"use client";

import { useState } from "react";
import { toast } from "sonner";

import {
  pharmacyService,
  type PharmacyRevenueShareAgreement,
  type PharmacyRevenueShareSlab,
  type PharmacyRevenueShareStatement,
} from "@/services/pharmacy.service";

/**
 * Revenue sharing (§14), with its arithmetic on the page.
 *
 * The brief asks for revenue sharing in one line and never says on what. That
 * silence is the design problem, not a detail: a share of turnover, of
 * turnover excluding GST, of sales after returns and of margin are four
 * different numbers on the same month's trading. So this screen asks for the
 * terms rather than offering a "revenue share" figure computed from an
 * assumption nobody made.
 *
 * And it shows every step. A partner handed a single number has to take it on
 * trust; a partner handed turnover, then each deduction, then the base and
 * each band can disagree with a specific line — which is the only kind of
 * disagreement that ever gets settled.
 */

const inputClass =
  "mt-1 w-full h-8 px-2 text-xs border border-gray-200 dark:border-zinc-700 rounded-md bg-transparent text-gray-900 dark:text-zinc-100 outline-none focus:border-[var(--brand-primary)]";
const cellClass = "px-3 py-2 text-xs text-gray-700 dark:text-zinc-300";
const numClass = `${cellClass} text-right tabular-nums`;
const headClass =
  "px-3 py-2 text-left text-[0.625rem] uppercase tracking-wider text-gray-500 dark:text-zinc-400";
const headNum = `${headClass} text-right`;

const inr = (value: number) =>
  `₹${value.toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

/** A blank agreement. Every term is asked; none is guessed. */
const emptyAgreement = (): Omit<PharmacyRevenueShareAgreement, "id"> => ({
  branchId: null,
  partnerName: "",
  includeTax: false,
  netOfDiscounts: true,
  netOfReturns: true,
  deductCogs: false,
  /*
   * One open-ended band at zero, deliberately.
   *
   * A plausible-looking starting rate is the dangerous one: 10% reads as a
   * considered figure and gets saved unread, while 0% is obviously not
   * anybody's agreement and has to be typed over. The form must not put a
   * rate on an invoice that nobody negotiated.
   */
  slabs: [{ uptoAmount: null, percent: 0 }],
  slabsAreMarginal: true,
  minimumGuarantee: null,
  settlementPeriod: "Monthly",
  paymentDueDays: 15,
  effectiveFrom: new Date().toISOString().slice(0, 10),
  effectiveTo: null,
  notes: null,
  isActive: true,
});

export function RevenueSharePanel({
  agreements,
  statement,
  loading,
  canEditTerms,
  selectedAgreementId,
  onSelectAgreement,
  onSaved,
}: {
  agreements: PharmacyRevenueShareAgreement[];
  statement: PharmacyRevenueShareStatement | null;
  loading: boolean;
  canEditTerms: boolean;
  selectedAgreementId: string;
  onSelectAgreement: (id: string) => void;
  onSaved: () => void | Promise<void>;
}) {
  const [editing, setEditing] = useState<
    (Omit<PharmacyRevenueShareAgreement, "id"> & { id?: string }) | null
  >(null);
  const [saving, setSaving] = useState(false);

  const save = async () => {
    if (!editing) return;
    if (!editing.partnerName.trim()) {
      toast.error("Say who the share is payable to.");
      return;
    }
    // The server refuses these too; catching them here means the person is
    // told while the form is still in front of them.
    if (editing.slabs.length === 0) {
      toast.error("An agreement needs at least one rate.");
      return;
    }
    if (editing.slabs.filter((slab) => slab.uptoAmount === null).length > 1) {
      toast.error("Only the top band can be open-ended.");
      return;
    }

    setSaving(true);
    try {
      await pharmacyService.saveRevenueShareAgreement(editing);
      toast.success(`Terms saved for ${editing.partnerName}`);
      setEditing(null);
      await onSaved();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Could not save the terms",
      );
    } finally {
      setSaving(false);
    }
  };

  if (editing) {
    return (
      <TermsEditor
        value={editing}
        onChange={setEditing}
        onCancel={() => setEditing(null)}
        onSave={save}
        saving={saving}
      />
    );
  }

  if (agreements.length === 0) {
    return (
      <div className="rounded-lg border border-gray-200 dark:border-zinc-800 px-4 py-8 text-center">
        <p className="text-sm text-gray-700 dark:text-zinc-300">
          No revenue-sharing terms are on file.
        </p>
        <p className="mt-1 mx-auto max-w-prose text-xs text-gray-500 dark:text-zinc-400">
          {/* The honest reason there is no figure here yet. */}
          A share of turnover, of turnover excluding GST, of sales after
          returns and of margin are four different numbers on the same
          month&rsquo;s trading — so nothing is computed until the agreement
          says which one was signed.
        </p>
        {canEditTerms ? (
          <button
            type="button"
            onClick={() => setEditing(emptyAgreement())}
            className="mt-4 h-8 px-3 text-xs rounded-md bg-[var(--brand-primary)] text-white"
          >
            Record the terms
          </button>
        ) : null}
      </div>
    );
  }

  const selected = agreements.find((a) => a.id === selectedAgreementId) ?? null;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-2">
          <span className="text-xs text-gray-500 dark:text-zinc-400">
            Agreement
          </span>
          <select
            value={selectedAgreementId}
            onChange={(event) => onSelectAgreement(event.target.value)}
            className="h-8 px-2 text-xs border border-gray-200 dark:border-zinc-700 rounded-md bg-transparent text-gray-900 dark:text-zinc-100 outline-none focus:border-[var(--brand-primary)]"
          >
            {agreements.map((agreement) => (
              <option key={agreement.id} value={agreement.id}>
                {agreement.partnerName}
                {agreement.isActive ? "" : " (inactive)"}
              </option>
            ))}
          </select>
        </label>

        <div className="flex-1" />

        {canEditTerms ? (
          <>
            {selected ? (
              <button
                type="button"
                onClick={() => setEditing({ ...selected })}
                className="h-8 px-3 text-xs rounded-md border border-gray-200 dark:border-zinc-700 text-gray-600 dark:text-zinc-300"
              >
                Edit terms
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => setEditing(emptyAgreement())}
              className="h-8 px-3 text-xs rounded-md bg-[var(--brand-primary)] text-white"
            >
              New agreement
            </button>
          </>
        ) : null}
      </div>

      {loading ? (
        <p className="py-8 text-center text-sm text-gray-400 dark:text-zinc-500">
          Working out the share&hellip;
        </p>
      ) : statement ? (
        <StatementView statement={statement} />
      ) : (
        <p className="py-8 text-center text-sm text-gray-400 dark:text-zinc-500">
          Choose a period to settle.
        </p>
      )}
    </div>
  );
}

function StatementView({
  statement,
}: {
  statement: PharmacyRevenueShareStatement;
}) {
  const { statement: working, agreement, coverageNote, dueDate } = statement;

  return (
    <div className="space-y-4">
      {coverageNote ? (
        <div className="px-4 py-2.5 rounded-lg border border-amber-200 dark:border-amber-900/50 bg-amber-50 dark:bg-amber-950/30">
          <p className="text-xs text-amber-900 dark:text-amber-300">
            {/* Computed anyway — somebody comparing quarters has a reason to
                look — but never presented as if the terms covered it. */}
            {coverageNote}
          </p>
        </div>
      ) : null}

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <Stat label="Base" value={inr(working.base)} />
        <Stat label="Calculated share" value={inr(working.calculatedShare)} />
        <Stat
          label="Payable"
          value={inr(working.payable)}
          sub={working.guaranteeApplied ? "minimum guarantee" : undefined}
          color={working.guaranteeApplied ? "#f59e0b" : undefined}
        />
        <Stat
          label="Effective rate"
          value={`${working.effectivePercent}%`}
          sub={`due ${dueDate}`}
        />
      </div>

      <div className="rounded-lg border border-gray-200 dark:border-zinc-800 overflow-hidden">
        <div className="px-4 py-2.5 border-b border-gray-200 dark:border-zinc-800">
          <p className="text-xs text-gray-700 dark:text-zinc-300">
            How the base was reached
          </p>
        </div>
        <table className="w-full">
          <tbody>
            {working.baseWorking.map((line, index) => (
              <tr
                key={`${line.label}-${index}`}
                className="border-t border-gray-100 dark:border-zinc-800 first:border-t-0"
              >
                <td className={cellClass}>{line.label}</td>
                <td className={numClass}>
                  {line.effect === "deduct" ? "−" : ""}
                  {inr(line.amount)}
                </td>
              </tr>
            ))}
            <tr className="border-t border-gray-200 dark:border-zinc-700 bg-gray-50 dark:bg-zinc-900">
              <td className={cellClass} style={{ fontWeight: 600 }}>
                Base for the share
              </td>
              <td className={numClass} style={{ fontWeight: 600 }}>
                {inr(working.base)}
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <div className="rounded-lg border border-gray-200 dark:border-zinc-800 overflow-hidden">
        <div className="px-4 py-2.5 border-b border-gray-200 dark:border-zinc-800 flex items-center justify-between gap-3">
          <p className="text-xs text-gray-700 dark:text-zinc-300">
            How the rate was applied
          </p>
          <p className="text-xs text-gray-500 dark:text-zinc-400">
            {agreement.terms.slabsAreMarginal
              ? "Marginal bands"
              : "Flat rate on the whole base"}
          </p>
        </div>
        {working.slabWorking.length === 0 ? (
          <p className="px-4 py-6 text-center text-xs text-gray-500 dark:text-zinc-400">
            Nothing to charge on.
          </p>
        ) : (
          <table className="w-full">
            <thead className="bg-gray-50 dark:bg-zinc-900">
              <tr>
                <th className={headClass}>Band</th>
                <th className={headNum}>Base in band</th>
                <th className={headNum}>Rate</th>
                <th className={headNum}>Share</th>
              </tr>
            </thead>
            <tbody>
              {working.slabWorking.map((line, index) => (
                <tr
                  key={`${line.label}-${index}`}
                  className="border-t border-gray-100 dark:border-zinc-800"
                >
                  <td className={cellClass}>{line.label}</td>
                  <td className={numClass}>{inr(line.baseInBand)}</td>
                  <td className={numClass}>{line.percent}%</td>
                  <td className={numClass}>{inr(line.amount)}</td>
                </tr>
              ))}
              <tr className="border-t border-gray-200 dark:border-zinc-700 bg-gray-50 dark:bg-zinc-900">
                <td className={cellClass} colSpan={3} style={{ fontWeight: 600 }}>
                  Calculated share
                </td>
                <td className={numClass} style={{ fontWeight: 600 }}>
                  {inr(working.calculatedShare)}
                </td>
              </tr>
              {working.minimumGuarantee !== null ? (
                <tr className="border-t border-gray-100 dark:border-zinc-800">
                  <td className={cellClass} colSpan={3}>
                    {/* The higher of the two, not the sum — said on the page
                        because the other reading exists. */}
                    Minimum guarantee
                    {working.guaranteeApplied
                      ? " (higher, so this is what is owed)"
                      : " (not reached — the share was higher)"}
                  </td>
                  <td className={numClass}>{inr(working.minimumGuarantee)}</td>
                </tr>
              ) : null}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

function TermsEditor({
  value,
  onChange,
  onCancel,
  onSave,
  saving,
}: {
  value: Omit<PharmacyRevenueShareAgreement, "id"> & { id?: string };
  onChange: (
    next: Omit<PharmacyRevenueShareAgreement, "id"> & { id?: string },
  ) => void;
  onCancel: () => void;
  onSave: () => void;
  saving: boolean;
}) {
  const set = (patch: Partial<PharmacyRevenueShareAgreement>) =>
    onChange({ ...value, ...patch });

  const setSlab = (index: number, patch: Partial<PharmacyRevenueShareSlab>) =>
    set({
      slabs: value.slabs.map((slab, i) =>
        i === index ? { ...slab, ...patch } : slab,
      ),
    });

  return (
    <div className="rounded-lg border border-gray-200 dark:border-zinc-800 p-4 space-y-5">
      <div>
        <p className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
          {value.id ? "Amend the terms" : "Record the terms"}
        </p>
        <p className="mt-1 text-xs text-gray-500 dark:text-zinc-400 max-w-prose">
          {/* Why the form is this long. */}
          Each of these is a clause somebody negotiated. None of them has a
          safe default — on the same month&rsquo;s trading they change the
          answer by more than the share itself.
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <label className="block">
          <span className="text-xs text-gray-500 dark:text-zinc-400">
            Payable to
          </span>
          <input
            value={value.partnerName}
            onChange={(event) => set({ partnerName: event.target.value })}
            placeholder="The hospital, landlord or franchisor"
            className={inputClass}
          />
        </label>
        <label className="block">
          <span className="text-xs text-gray-500 dark:text-zinc-400">
            Settlement period
          </span>
          <select
            value={value.settlementPeriod}
            onChange={(event) =>
              set({
                settlementPeriod: event.target
                  .value as PharmacyRevenueShareAgreement["settlementPeriod"],
              })
            }
            className={inputClass}
          >
            <option value="Monthly">Monthly</option>
            <option value="Quarterly">Quarterly</option>
          </select>
        </label>
      </div>

      <fieldset className="space-y-2">
        <legend className="text-xs text-gray-700 dark:text-zinc-300">
          What the share is calculated on
        </legend>
        <Term
          checked={value.includeTax}
          onChange={(includeTax) => set({ includeTax })}
          label="Include GST in the base"
          note="Usually not — the tax is collected for the government and never belonged to either party. Tick it only if the agreement says a percentage of turnover and means the bill total."
        />
        <Term
          checked={value.netOfDiscounts}
          onChange={(netOfDiscounts) => set({ netOfDiscounts })}
          label="Counter discounts are shared"
          note="Untick if the pharmacy bears discounts alone, in which case the share is calculated on the price that would have been charged."
        />
        <Term
          checked={value.netOfReturns}
          onChange={(netOfReturns) => set({ netOfReturns })}
          label="Sale returns come off the period they are returned in"
          note="A credit note raised this month against last month's bill reduces this month's base."
        />
        <Term
          checked={value.deductCogs}
          onChange={(deductCogs) => set({ deductCogs })}
          label="Share the margin rather than the revenue"
          note="Deducts the cost of the stock dispensed. This is the single biggest fork in the terms — it can change the payable several times over."
        />
      </fieldset>

      <div className="space-y-2">
        <div className="flex items-center justify-between gap-3">
          <span className="text-xs text-gray-700 dark:text-zinc-300">
            Rate table
          </span>
          <button
            type="button"
            onClick={() =>
              set({ slabs: [...value.slabs, { uptoAmount: null, percent: 0 }] })
            }
            className="h-7 px-2.5 text-xs rounded-md border border-gray-200 dark:border-zinc-700 text-gray-600 dark:text-zinc-300"
          >
            Add a band
          </button>
        </div>
        {value.slabs.map((slab, index) => (
          <div key={index} className="flex items-end gap-2">
            <label className="flex-1">
              <span className="text-xs text-gray-500 dark:text-zinc-400">
                Up to (blank = no upper limit)
              </span>
              <input
                value={slab.uptoAmount === null ? "" : String(slab.uptoAmount)}
                onChange={(event) =>
                  setSlab(index, {
                    // Blank is the open-ended band, not zero.
                    uptoAmount:
                      event.target.value.trim() === ""
                        ? null
                        : Number(event.target.value),
                  })
                }
                inputMode="decimal"
                placeholder="500000"
                className={inputClass}
              />
            </label>
            <label className="w-28">
              <span className="text-xs text-gray-500 dark:text-zinc-400">
                Rate %
              </span>
              <input
                value={String(slab.percent)}
                onChange={(event) =>
                  setSlab(index, { percent: Number(event.target.value) })
                }
                inputMode="decimal"
                className={inputClass}
              />
            </label>
            <button
              type="button"
              disabled={value.slabs.length === 1}
              onClick={() =>
                set({ slabs: value.slabs.filter((_, i) => i !== index) })
              }
              className="h-8 px-2.5 text-xs rounded-md border border-gray-200 dark:border-zinc-700 text-gray-600 dark:text-zinc-300 disabled:opacity-40"
            >
              Remove
            </button>
          </div>
        ))}
        <Term
          checked={value.slabsAreMarginal}
          onChange={(slabsAreMarginal) => set({ slabsAreMarginal })}
          label="Bands are marginal"
          note="Marginal charges each band only on the part inside it, as income tax works. Unticked, the whole base is paid at the rate of the band it lands in — which puts a cliff at every boundary, and is a real term some agreements use as an incentive."
        />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <label className="block">
          <span className="text-xs text-gray-500 dark:text-zinc-400">
            Minimum guarantee (blank = none)
          </span>
          <input
            value={
              value.minimumGuarantee === null
                ? ""
                : String(value.minimumGuarantee)
            }
            onChange={(event) =>
              set({
                minimumGuarantee:
                  event.target.value.trim() === ""
                    ? null
                    : Number(event.target.value),
              })
            }
            inputMode="decimal"
            className={inputClass}
          />
          <span className="mt-1 block text-xs text-gray-500 dark:text-zinc-400">
            Paid as the higher of guarantee and share, not in addition.
          </span>
        </label>
        <label className="block">
          <span className="text-xs text-gray-500 dark:text-zinc-400">
            Payment due, days after the period
          </span>
          <input
            value={String(value.paymentDueDays)}
            onChange={(event) =>
              set({ paymentDueDays: Number(event.target.value) })
            }
            inputMode="numeric"
            className={inputClass}
          />
        </label>
        <div className="grid grid-cols-2 gap-2">
          <label className="block">
            <span className="text-xs text-gray-500 dark:text-zinc-400">
              Effective from
            </span>
            <input
              type="date"
              value={value.effectiveFrom}
              onChange={(event) => set({ effectiveFrom: event.target.value })}
              className={inputClass}
            />
          </label>
          <label className="block">
            <span className="text-xs text-gray-500 dark:text-zinc-400">
              To (blank = current)
            </span>
            <input
              type="date"
              value={value.effectiveTo ?? ""}
              onChange={(event) =>
                set({ effectiveTo: event.target.value || null })
              }
              className={inputClass}
            />
          </label>
        </div>
      </div>

      <div className="flex justify-end gap-2">
        <button
          type="button"
          onClick={onCancel}
          disabled={saving}
          className="h-8 px-3 text-xs rounded-md border border-gray-200 dark:border-zinc-700 text-gray-600 dark:text-zinc-300"
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={onSave}
          disabled={saving}
          className="h-8 px-3 text-xs rounded-md bg-[var(--brand-primary)] text-white disabled:opacity-50"
        >
          {saving ? "Saving…" : "Save terms"}
        </button>
      </div>
    </div>
  );
}

function Term({
  checked,
  onChange,
  label,
  note,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  note: string;
}) {
  return (
    <label className="flex items-start gap-2">
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        className="mt-0.5"
      />
      <span>
        <span className="block text-xs text-gray-900 dark:text-white">
          {label}
        </span>
        <span className="block text-xs text-gray-500 dark:text-zinc-400 max-w-prose">
          {note}
        </span>
      </span>
    </label>
  );
}

function Stat({
  label,
  value,
  sub,
  color,
}: {
  label: string;
  value: string;
  sub?: string;
  color?: string;
}) {
  return (
    <div className="text-center px-3 py-2.5 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800">
      <div
        className="text-lg text-gray-900 dark:text-white tabular-nums"
        style={{ fontWeight: 600, color }}
      >
        {value}
      </div>
      <div
        className="text-[0.625rem] text-gray-500 dark:text-zinc-400 uppercase tracking-wider"
        style={{ fontWeight: 500 }}
      >
        {label}
      </div>
      {sub ? (
        <div className="text-[0.625rem] text-gray-400 dark:text-zinc-500 mt-0.5">
          {sub}
        </div>
      ) : null}
    </div>
  );
}
