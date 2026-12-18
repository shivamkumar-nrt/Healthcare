'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { CheckCircle2, Loader2, Printer, RotateCcw, Search } from 'lucide-react';
import {
  CreditNoteRefundMethod,
  posApi,
  PosSale,
  RETURN_CONDITIONS,
  ReturnCondition,
  returnsApi,
} from '@/lib/pharmacyApi';
import { count, countOf, formatDateTime, money, sharedUnit, showQty, type QtyUnits } from '@/lib/format';
import { useLoadEffect } from '@/lib/useLoadEffect';
import { useToast } from '@/lib/toast';
import {
  clampReturnQty,
  defaultReturnCondition,
  dueAdjustment,
  refundMethodsFor,
  returnableQty,
  returnTotals,
  unitReturnValue,
} from '@/lib/posReturn';
import {
  buttonClass,
  compactInputClass,
  Field,
  inputClass,
  Notice,
  QtyUnit,
  SelectBox,
} from '@/components/ui/form';
import CreditNotePrintModal from './CreditNotePrintModal';

const RETURN_REASONS = [
  'Customer discontinued medication',
  'Expired or near-expiry batch',
  'Wrong item dispensed',
  'Doctor altered prescription',
  'Damaged packaging',
];

const REFUND_LABELS: Record<CreditNoteRefundMethod, string> = {
  'Adjust against due': 'Adjust against bill due',
  Cash: 'Cash refund',
  UPI: 'UPI refund',
  Card: 'Card reversal',
  Wallet: 'Credit to patient wallet',
};

type Remainder = Exclude<CreditNoteRefundMethod, 'Adjust against due'> | '';

interface PosSalesReturnProps {
  /** Opened from a bill in Recent activity: look that bill up straight away. */
  initialSearch?: string;
  /** After a credit note, so today's bills refresh. */
  onDone: () => void;
}

/**
 * Sales return against a bill (F8).
 *
 * Find the bill by invoice number, name or mobile — several matches are listed
 * to pick from, never silently the latest one. Each line offers only what
 * earlier returns left, and is credited at what the customer paid for it (net
 * of discount, with GST); the server raises the credit note on the same basis.
 * A bill that still owes money can take the credit off what it owes.
 */
export default function PosSalesReturn({ initialSearch = '', onDone }: PosSalesReturnProps) {
  const toast = useToast();
  const [search, setSearch] = useState(initialSearch);
  const [matches, setMatches] = useState<PosSale[] | null>(null);
  const [isSearching, setIsSearching] = useState(false);
  const [sale, setSale] = useState<PosSale | null>(null);
  const [qtyById, setQtyById] = useState<Record<string, number>>({});
  /** Only lines the operator changed; the rest take their default. */
  const [conditionById, setConditionById] = useState<Record<string, ReturnCondition>>({});
  const [reason, setReason] = useState(RETURN_REASONS[0]);
  const [refundMethod, setRefundMethod] = useState<CreditNoteRefundMethod>('Cash');
  const [remainder, setRemainder] = useState<Remainder>('');
  const [isSaving, setIsSaving] = useState(false);
  const [raised, setRaised] = useState<{ id: string | null; code: string; total: number } | null>(null);
  /** The credit note whose slip is open for printing. */
  const [printNoteId, setPrintNoteId] = useState<string | null>(null);

  const open = useCallback(async (picked: PosSale) => {
    const full = await posApi.getSale(picked.id).catch(() => picked);
    setSale(full);
    setMatches(null);
    setQtyById({});
    setConditionById({});
    setRaised(null);
    const methods = refundMethodsFor(full);
    setRefundMethod(methods[0]);
    setRemainder('');
  }, []);

  const find = useCallback(
    async (term: string) => {
      const wanted = term.trim();
      if (!wanted) return;
      setIsSearching(true);
      const found = await posApi.listSales({ search: wanted, limit: 10 });
      setIsSearching(false);
      const exact = found.filter(
        (row) =>
          row.code.toLowerCase() === wanted.toLowerCase() ||
          (row.invoiceNumber ?? '').toLowerCase() === wanted.toLowerCase(),
      );
      if (exact.length === 1) {
        await open(exact[0]);
      } else if (found.length === 1) {
        await open(found[0]);
      } else {
        setSale(null);
        setMatches(found);
      }
    },
    [open],
  );

  // A bill handed over from Recent activity is looked up once, on arrival.
  const lookUpInitial = useCallback(async () => {
    if (initialSearch) await find(initialSearch);
  }, [initialSearch, find]);

  useLoadEffect(lookUpInitial, [lookUpInitial]);

  // The keyboard follows the job: from a list of matches to the first one,
  // from an opened bill to its first line that can still be returned.
  const rootRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (matches && matches.length > 0) rootRef.current?.querySelector<HTMLElement>('[data-return-match]')?.focus();
  }, [matches]);
  useEffect(() => {
    if (sale) rootRef.current?.querySelector<HTMLInputElement>('[data-return-qty]:not(:disabled)')?.focus();
  }, [sale]);

  const lines = sale?.items ?? [];
  const totals = returnTotals(lines, qtyById);
  const conditionOf = (line: (typeof lines)[number]): ReturnCondition =>
    conditionById[line.id] ?? defaultReturnCondition(line.expiryDate);
  const heldLines = lines.filter(
    (line) => clampReturnQty(line, qtyById[line.id] ?? 0) > 0 && conditionOf(line) !== 'Saleable',
  ).length;
  // The unit every returned line counts in, blank when they differ.
  const returnUnit = sharedUnit(
    lines.filter((line) => (qtyById[line.id] ?? 0) > 0).map((line) => line.salesUnitLabel),
    '',
  );
  const due = Number(sale?.dueAmount ?? 0);
  const split = refundMethod === 'Adjust against due' ? dueAdjustment(totals.total, due) : null;
  const remainderMethods = sale
    ? refundMethodsFor({ patientId: sale.patientId }).filter(
        (method): method is Exclude<CreditNoteRefundMethod, 'Adjust against due'> =>
          method !== 'Adjust against due',
      )
    : [];

  const submit = async () => {
    if (!sale) return;
    const items = lines
      .map((line) => ({
        saleItemId: line.id,
        qty: clampReturnQty(line, qtyById[line.id] ?? 0),
        condition: conditionOf(line),
      }))
      .filter((line) => line.qty > 0);
    if (items.length === 0) {
      toast.error('Enter a return quantity on at least one line.');
      return;
    }
    setIsSaving(true);
    const note = await toast.run(
      () =>
        returnsApi.createCreditNote({
          saleId: sale.id,
          reason,
          refundMethod,
          ...(split && split.remainder > 0 && remainder ? { remainderRefundMethod: remainder } : {}),
          items,
        }),
      { success: 'Credit note raised.', failure: 'Could not raise the credit note.' },
    );
    setIsSaving(false);
    if (!note) return;
    const raisedNote = {
      id: typeof note.id === 'string' ? note.id : null,
      code: String(note.noteNumber ?? note.code ?? ''),
      total: Number(note.totalAmount ?? totals.total),
    };
    setQtyById({});
    setConditionById({});
    onDone();
    // Reload the bill so "already returned" reflects this note, then show the
    // note number: `open` clears it, and setting it first made the
    // confirmation flash for one fetch and vanish before it could be read.
    await open(sale);
    setRaised(raisedNote);
  };

  return (
    <div ref={rootRef} className="space-y-3">
      <div className="flex flex-wrap items-end gap-3 rounded-xl border border-danger/30 bg-danger/5 p-4 text-sm">
        <Field label="Find the bill: invoice number, customer name or mobile" className="min-w-64 flex-1">
          <span className="relative block">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input
              autoFocus
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  void find(search);
                }
              }}
              placeholder="e.g. INV/2026-27/000123 or 98765…"
              className={`${inputClass} pl-9 font-medium tabular-nums`}
            />
          </span>
        </Field>
        <button
          onClick={() => void find(search)}
          disabled={!search.trim() || isSearching}
          className={buttonClass.primary}
        >
          {isSearching ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
          Find
        </button>
      </div>

      {matches && (
        <div className="overflow-hidden rounded-xl border border-border bg-card text-[13px] shadow-xs">
          <div className="border-b border-border bg-muted/40 px-4 py-2.5 text-xs font-medium text-muted-foreground">
            {matches.length === 0
              ? `No bill matches “${search.trim()}”.`
              : `${count(matches.length)} bills match — pick one`}
          </div>
          <ul className="divide-y divide-border">
            {matches.map((row) => (
              <li key={row.id}>
                <button
                  data-return-match
                  onClick={() => void open(row)}
                  className="flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left transition-colors hover:bg-muted"
                >
                  <span className="min-w-0">
                    <span className="font-semibold text-foreground tabular-nums">
                      {row.invoiceNumber || row.code}
                    </span>
                    <span className="text-muted-foreground">
                      {' '}
                      &bull; {row.customerName} {row.customerMobile ? `• ${row.customerMobile}` : ''}
                    </span>
                  </span>
                  <span className="tabular-nums text-muted-foreground shrink-0">
                    {formatDateTime(row.createdAt)} &bull;{' '}
                    <strong className="text-foreground">{money(row.totalAmount)}</strong>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {raised && (
        <Notice tone="success" icon={CheckCircle2}>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <span className="font-semibold">
              Credit note {raised.code || 'raised'} for {money(raised.total)}.
            </span>
            {raised.id && (
              <button
                type="button"
                onClick={() => setPrintNoteId(raised.id)}
                className={buttonClass.secondary}
              >
                <Printer className="w-3.5 h-3.5" /> Print credit note
              </button>
            )}
          </div>
        </Notice>
      )}
      <CreditNotePrintModal creditNoteId={printNoteId} onClose={() => setPrintNoteId(null)} />

      {!sale ? (
        !matches && (
          <div className="rounded-2xl border border-dashed border-border bg-card p-10 text-center text-[13px] text-muted-foreground">
            Find a bill to pick the lines being returned.
          </div>
        )
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
          <div className="lg:col-span-9 overflow-hidden rounded-2xl border border-border bg-card shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3 text-[13px]">
              <div className="font-semibold text-foreground">
                {sale.invoiceNumber || sale.code} &bull; {sale.customerName}
                {sale.customerMobile ? ` • ${sale.customerMobile}` : ''}
              </div>
              <div className="tabular-nums text-muted-foreground">
                {formatDateTime(sale.createdAt)} &bull; Bill {money(sale.totalAmount)} &bull;{' '}
                {due > 0 ? (
                  <span className="text-warning-emphasis font-semibold">Due {money(due)}</span>
                ) : (
                  <span className="text-success-emphasis font-semibold">Paid</span>
                )}
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[13px]">
                <thead>
                  <tr className="border-b border-border bg-muted/40 text-xs font-medium text-muted-foreground">
                    <th className="py-2 px-3">Product</th>
                    <th className="py-2 px-3">Batch</th>
                    <th className="py-2 px-3 text-center">Sold</th>
                    <th className="py-2 px-3 text-center">Returned</th>
                    <th className="py-2 px-3 text-center">Returnable</th>
                    <th className="py-2 px-3 text-right">Paid / unit</th>
                    <th className="py-2 px-3 text-center">Return qty</th>
                    <th className="py-2 px-3">Condition</th>
                    <th className="py-2 px-3 text-right">Return value</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {lines.map((line) => {
                    const left = returnableQty(line);
                    const qty = clampReturnQty(line, qtyById[line.id] ?? 0);
                    const perUnit = unitReturnValue(line);
                    const units: QtyUnits = {
                      unitsPerPack: line.unitsPerPurchaseUnit,
                      packLabel: line.purchaseUnitLabel,
                      unitLabel: line.salesUnitLabel,
                    };
                    return (
                      <tr key={line.id} className={left === 0 ? 'text-muted-foreground' : 'text-foreground'}>
                        <td className="py-2 px-3">
                          <div className="font-semibold">{line.medicineName}</div>
                          <div className="text-xs text-muted-foreground">
                            {line.packSize ? `Pack ${line.packSize} • ` : ''}HSN {line.hsnCode || '—'} • GST{' '}
                            {Number(line.gstPercent)}%
                          </div>
                        </td>
                        <td className="py-2 px-3 tabular-nums text-primary-emphasis">{line.batchNo ?? '—'}</td>
                        <td className="py-2 px-3 text-center tabular-nums whitespace-nowrap">
                          {showQty(line.qty, units)}
                        </td>
                        <td className="py-2 px-3 text-center tabular-nums whitespace-nowrap">
                          {showQty(line.returnedQty ?? 0, units)}
                        </td>
                        <td className="py-2 px-3 text-center tabular-nums font-bold whitespace-nowrap">
                          {showQty(left, units)}
                        </td>
                        <td className="py-2 px-3 text-right tabular-nums">{money(perUnit)}</td>
                        <td className="py-2 px-3 text-center">
                          <span className="mx-auto block w-fit min-w-20">
                            <QtyUnit unit={line.salesUnitLabel} qty={qtyById[line.id] ?? ''}>
                            <input
                              type="number"
                              min={0}
                              max={left}
                              step={1}
                              disabled={left === 0}
                              data-return-qty
                              value={qtyById[line.id] ?? ''}
                              onChange={(event) =>
                                setQtyById((prev) => ({
                                  ...prev,
                                  [line.id]: clampReturnQty(line, event.target.value),
                                }))
                              }
                              aria-label={`Return quantity for ${line.medicineName}`}
                              className={`${compactInputClass} text-center font-semibold tabular-nums text-danger-emphasis!`}
                            />
                            </QtyUnit>
                          </span>
                        </td>
                        <td className="py-2 px-3">
                          <SelectBox
                            compact
                            value={conditionOf(line)}
                            disabled={left === 0}
                            onChange={(next) =>
                              setConditionById((prev) => ({ ...prev, [line.id]: next as ReturnCondition }))
                            }
                            aria-label={`Condition of returned ${line.medicineName}`}
                            className="min-w-28"
                          >
                            {RETURN_CONDITIONS.map((option) => (
                              <option key={option} value={option}>
                                {option}
                              </option>
                            ))}
                          </SelectBox>
                        </td>
                        <td className="py-2 px-3 text-right tabular-nums font-bold">
                          {qty > 0 ? money(perUnit * qty) : '—'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {heldLines > 0 && (
              <p className="border-t border-border px-3 py-2 text-xs text-warning-emphasis">
                {count(heldLines)} line{heldLines === 1 ? '' : 's'} will be held off sale (not back on the shelf), on
                a quarantined batch ending in -RTN, until written off or returned to the supplier.
              </p>
            )}
          </div>

          <div className="lg:col-span-3 space-y-4 rounded-2xl border border-border bg-card p-4 text-[13px] shadow-xs">
            <div className="space-y-1.5 tabular-nums">
              <div className="flex justify-between">
                <span className="text-muted-foreground">{returnUnit ? 'Lines / quantity' : 'Lines'}</span>
                <span className="font-semibold">
                  {count(totals.lines)}
                  {/* Lines in different units have no total quantity. */}
                  {returnUnit && <> / {countOf(totals.units, returnUnit)}</>}
                </span>
              </div>
              {totals.taxable !== null && (
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Taxable</span>
                  <span>{money(totals.taxable)}</span>
                </div>
              )}
              {totals.taxable !== null && (
                <div className="flex justify-between">
                  <span className="text-muted-foreground">GST</span>
                  <span>{money(totals.total - totals.taxable)}</span>
                </div>
              )}
              <div className="flex justify-between border-t border-border pt-2 text-base font-bold text-danger-emphasis">
                <span>Return value</span>
                <span>{money(totals.total)}</span>
              </div>
              <p className="text-xs leading-relaxed text-muted-foreground">
                At the price paid, net of discount, with GST. The credit note may round to the rupee.
              </p>
            </div>

            <Field label="Reason">
              <SelectBox value={reason} onChange={(next) => setReason(next)}>
                {RETURN_REASONS.map((option) => (
                  <option key={option}>{option}</option>
                ))}
              </SelectBox>
            </Field>

            <Field label="Money back as">
              <SelectBox
                value={refundMethod}
                onChange={(next) => setRefundMethod(next as CreditNoteRefundMethod)}
              >
                {refundMethodsFor(sale).map((method) => (
                  <option key={method} value={method}>
                    {REFUND_LABELS[method]}
                  </option>
                ))}
              </SelectBox>
            </Field>

            {split && (
              <div className="space-y-1.5 rounded-lg border border-border bg-muted/40 p-3 tabular-nums">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Off the bill&apos;s due</span>
                  <span className="font-semibold">{money(split.adjusted)}</span>
                </div>
                {split.remainder > 0 && (
                  <>
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Rest to hand back</span>
                      <span className="font-semibold">{money(split.remainder)}</span>
                    </div>
                    <SelectBox
                      compact
                      value={remainder}
                      onChange={(next) => setRemainder(next as Remainder)}
                      aria-label="How the rest goes back"
                    >
                      <option value="">Leave outstanding on the note</option>
                      {remainderMethods.map((method) => (
                        <option key={method} value={method}>
                          {REFUND_LABELS[method]}
                        </option>
                      ))}
                    </SelectBox>
                  </>
                )}
              </div>
            )}

            <button
              onClick={() => void submit()}
              disabled={isSaving || totals.units === 0}
              className={`${buttonClass.primary} w-full`}
            >
              {isSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <RotateCcw className="w-4 h-4" />}
              Raise credit note {totals.total > 0 ? money(totals.total) : ''}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
