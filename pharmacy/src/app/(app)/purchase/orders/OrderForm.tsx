'use client';

import React, { useMemo, useRef, useState } from 'react';
import { Check, ClipboardList, Loader2, Pill, Search, Trash2 } from 'lucide-react';
import { useToast } from '@/lib/toast';
import { useRBAC } from '@/lib/rbacStore';
import { usesInternalSupply } from '@/lib/stockSupplyMode';
import { inventoryApi, purchaseApi, type Medicine, type PurchaseOrder } from '@/lib/pharmacyApi';
import { applySupplierTerms, termsHint, type SupplierPurchaseTerms } from '@/lib/supplierTerms';
import { useDebouncedLoadEffect } from '@/lib/useLoadEffect';
import { purchaseDocsApi } from '@/lib/api/purchaseApi';
import { packRate } from '@/lib/purchaseEntry';
import {
  buildPurchaseOrderPayload,
  draftFromPurchaseOrder,
  poDraftTotals,
  suggestedOrderPacks,
  type PoDraft,
  type PoDraftLine,
} from '@/lib/purchaseDocs';
import { useTypeahead } from '@/lib/useTypeahead';
import { useSupplierCreditWarning } from '@/lib/useSupplierCredit';
import { count, money, showQty, todayIso } from '@/lib/format';
import {
  Field,
  FormGrid,
  Modal,
  Notice,
  buttonClass,
  compactInputClass,
  inputClass,
  textareaClass,
  QtyUnit,
} from '@/components/ui/form';
import { SupplierSelect, type SupplierOption } from './purchaseParts';

const CELL = `${compactInputClass} px-2! tabular-nums text-right`;

/**
 * One order line for an item, in packs: its last cost per pack as the rate
 * (the item takes it from the latest batch received) and its own GST.
 */
function lineFor(medicine: Medicine, key: string, packs: number): PoDraftLine {
  const perPack = Math.max(1, Math.trunc(Number(medicine.unitsPerPurchaseUnit)) || 1);
  return {
    key,
    medicineId: medicine.id,
    medicineName: medicine.name,
    unitLabel: medicine.purchaseUnitLabel ?? '',
    qty: String(packs),
    unitPrice: medicine.purchasePrice !== undefined ? String(packRate(medicine.purchasePrice, perPack)) : '',
    gstPercent: String(medicine.gstPercent ?? 0),
  };
}

/**
 * A purchase order, new or being edited.
 *
 * The rate starts at the item master's cost per purchase unit (the same
 * conversion the purchase entry makes), and GST at the item's own rate; both
 * can be changed per line. Totals are the server's arithmetic — qty × rate,
 * GST on top — so the figure here is the figure the order is saved with.
 *
 * Opened by "Order now" on an item, a new order starts with that item on it,
 * enough packs to restock it, from its preferred supplier.
 */
export function OrderForm({
  order,
  suppliers,
  initialMedicine = null,
  onClose,
  onSaved,
}: {
  order: PurchaseOrder | null;
  suppliers: SupplierOption[];
  /** The item an "Order now" started this order for. */
  initialMedicine?: Medicine | null;
  onClose: () => void;
  onSaved: (saved: PurchaseOrder) => void;
}) {
  const toast = useToast();
  const { activePharmacyId, stockSupplyMode } = useRBAC();
  // With a godown or hub the delivery lands there, not at this pharmacy, so
  // the buyer needs the clinic's stock; without one this pharmacy buys for
  // its own shelf and its own stock is the figure.
  const clinicWideStock = usesInternalSupply(stockSupplyMode) || !activePharmacyId;
  // The "Order now" line, worked out once.
  const [orderNowLine] = useState<PoDraftLine | null>(() =>
    !order && initialMedicine
      ? lineFor(initialMedicine, `${initialMedicine.id}-order-now`, suggestedOrderPacks(initialMedicine))
      : null,
  );
  // Rates the form filled rather than the buyer typed, by line key.
  const autoRates = useRef<Record<string, string>>(
    orderNowLine ? { [orderNowLine.key]: orderNowLine.unitPrice } : {},
  );
  const [draft, setDraft] = useState<PoDraft>(() =>
    order
      ? draftFromPurchaseOrder(order)
      : {
          supplierId: initialMedicine?.supplierId ?? '',
          orderDate: todayIso(),
          expectedDelivery: '',
          notes: '',
          lines: orderNowLine ? [orderNowLine] : [],
        },
  );
  const [term, setTerm] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const { results, isSearching } = useTypeahead<Medicine>(term, async (value) => {
    const page = await inventoryApi.searchMedicines(value, {
      limit: 10,
      ...(clinicWideStock ? {} : { pharmacyId: activePharmacyId }),
    });
    return page.data;
  });

  const totals = useMemo(() => poDraftTotals(draft.lines), [draft.lines]);
  const creditWarning = useSupplierCreditWarning(draft.supplierId, totals.totalAmount);

  // The supplier's agreed terms (§7 Rate & Discount Master). A rate the form
  // filled is repriced to the contract rate once the supplier is known; a rate
  // the buyer typed is never touched. `autoRates` remembers what was filled.
  const [terms, setTerms] = useState<Map<string, SupplierPurchaseTerms>>(() => new Map());
  const medicineKey = useMemo(
    () => [...new Set(draft.lines.map((line) => line.medicineId))].sort().join(','),
    [draft.lines],
  );
  useDebouncedLoadEffect(
    async () => {
      if (!draft.supplierId || !medicineKey) {
        setTerms(new Map());
        return;
      }
      try {
        const rows = await purchaseApi.getSupplierPurchaseTerms(draft.supplierId, medicineKey.split(','));
        const byMedicine = new Map(rows.map((row) => [row.medicineId, row]));
        setTerms(byMedicine);
        // The updater must stay pure — React may run it twice — so it reads a
        // snapshot of what was filled, never the ref it then updates.
        const filled = autoRates.current;
        setDraft((current) => {
          const applied = applySupplierTerms(current.lines, byMedicine, filled);
          autoRates.current = { ...autoRates.current, ...applied.autoRates };
          return applied.changed ? { ...current, lines: applied.lines } : current;
        });
      } catch {
        // Advice only: without it the rates stay as filled from the item master.
        setTerms(new Map());
      }
    },
    [draft.supplierId, medicineKey],
    300,
  );

  const patch = (next: Partial<PoDraft>) => {
    setProblem(null);
    setDraft((current) => ({ ...current, ...next }));
  };

  const patchLine = (key: string, next: Partial<PoDraftLine>) => {
    setProblem(null);
    setDraft((current) => ({
      ...current,
      lines: current.lines.map((line) => (line.key === key ? { ...line, ...next } : line)),
    }));
  };

  // Picking an item already on the order adds one more rather than a second
  // line for the same thing, which the supplier would read as two items.
  const addMedicine = (medicine: Medicine) => {
    setTerm('');
    setProblem(null);
    const fresh = lineFor(medicine, `${medicine.id}-${Date.now()}`, 1);
    // Filled, not typed: the supplier's contract rate may replace it. Written
    // here rather than in the updater, which React may run more than once.
    autoRates.current = { ...autoRates.current, [fresh.key]: fresh.unitPrice };
    setDraft((current) => {
      const existing = current.lines.find((line) => line.medicineId === medicine.id);
      if (existing) {
        return {
          ...current,
          lines: current.lines.map((line) =>
            line.key === existing.key ? { ...line, qty: String((Number(line.qty) || 0) + 1) } : line,
          ),
        };
      }
      return { ...current, lines: [...current.lines, fresh] };
    });
  };

  const save = async () => {
    const built = buildPurchaseOrderPayload(draft);
    if (built.error !== null) {
      setProblem(built.error);
      return;
    }
    // A rate left at 0 or blank is "on the bill": nothing is booked at an
    // order's rate, and receiving it asks for the bill's rate.
    setIsSaving(true);
    const saved = await toast.run(
      () =>
        order
          ? purchaseDocsApi.updatePurchaseOrder(order.id, built.payload)
          : purchaseDocsApi.createPurchaseOrder(built.payload),
      {
        success: (result) => (order ? `${result.code} saved.` : `${result.code} created as a draft.`),
        failure: 'The order was not saved.',
      },
    );
    setIsSaving(false);
    if (saved) onSaved(saved);
  };

  return (
    <Modal
      title={order ? `Edit ${order.code}` : 'New purchase order'}
      description={
        order
          ? 'Changing the lines replaces them. Only a draft or ordered PO can be edited.'
          : 'Saved as a draft. Mark it as ordered once it has gone to the supplier.'
      }
      icon={ClipboardList}
      size="xl"
      onClose={onClose}
      footer={
        <>
          <span className="mr-auto text-[13px] text-muted-foreground tabular-nums">
            {count(draft.lines.length)} item{draft.lines.length === 1 ? '' : 's'} · Total{' '}
            <span className="font-bold text-foreground">{money(totals.totalAmount)}</span>
          </span>
          <button type="button" onClick={onClose} className={buttonClass.secondary}>
            Cancel
          </button>
          <button type="button" onClick={() => void save()} disabled={isSaving} className={buttonClass.primary}>
            {isSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
            {order ? 'Save changes' : 'Create draft'}
          </button>
        </>
      }
    >
      <div className="space-y-5">
        <FormGrid columns={3}>
          <Field label="Supplier" required>
            <SupplierSelect value={draft.supplierId} onChange={(supplierId) => patch({ supplierId })} options={suppliers} />
          </Field>
          <Field label="Order date" required>
            <input
              type="date"
              value={draft.orderDate}
              onChange={(event) => patch({ orderDate: event.target.value })}
              className={inputClass}
            />
          </Field>
          <Field label="Expected delivery">
            <input
              type="date"
              value={draft.expectedDelivery}
              min={draft.orderDate || undefined}
              onChange={(event) => patch({ expectedDelivery: event.target.value })}
              className={inputClass}
            />
          </Field>
        </FormGrid>

        <div className="space-y-2">
          <div className="relative">
            <Search className="pointer-events-none w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <input
              value={term}
              onChange={(event) => setTerm(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && results[0]) {
                  event.preventDefault();
                  addMedicine(results[0]);
                }
              }}
              placeholder="Add an item: type two letters of its name or code…"
              aria-label="Add an item to the order"
              className={`${inputClass} pl-10 pr-10`}
            />
            {isSearching && (
              <Loader2 className="w-4 h-4 animate-spin text-primary-emphasis absolute right-3.5 top-1/2 -translate-y-1/2" />
            )}
          </div>
          {results.length > 0 && (
            <ul className="max-h-56 overflow-y-auto divide-y divide-border rounded-lg border border-border text-[13px]">
              {results.map((medicine) => (
                <li key={medicine.id}>
                  <button
                    type="button"
                    onClick={() => addMedicine(medicine)}
                    className="w-full text-left px-3 py-2 hover:bg-muted flex items-center justify-between gap-3"
                  >
                    <span className="min-w-0">
                      <span className="block font-semibold text-foreground truncate">{medicine.name}</span>
                      <span className="block text-xs text-muted-foreground truncate">
                        {medicine.code} • {medicine.manufacturer} • {medicine.packSize}
                      </span>
                    </span>
                    <span className="text-xs text-muted-foreground tabular-nums shrink-0">
                      {showQty(medicine.stockQty, {
                        unitsPerPack: medicine.unitsPerPurchaseUnit,
                        packLabel: medicine.purchaseUnitLabel,
                        unitLabel: medicine.salesUnitLabel,
                      })}{' '}
                      {clinicWideStock ? 'across all locations' : 'at this pharmacy'}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="overflow-x-auto rounded-lg border border-border">
          <table className="w-full text-[13px]">
            <thead className="bg-muted/40 text-[11px] uppercase tracking-wide text-muted-foreground">
              <tr>
                <th className="text-left px-3 py-2 font-medium">Item</th>
                <th className="text-right px-3 py-2 font-medium w-36">Qty</th>
                <th className="text-right px-3 py-2 font-medium w-28">Rate</th>
                <th className="text-right px-3 py-2 font-medium w-20">GST %</th>
                <th className="text-right px-3 py-2 font-medium w-28">Amount</th>
                <th className="w-10" />
              </tr>
            </thead>
            <tbody>
              {draft.lines.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-3 py-10 text-center text-muted-foreground">
                    <Pill className="w-5 h-5 mx-auto mb-2 opacity-60" />
                    No items yet. Search above to add one.
                  </td>
                </tr>
              ) : (
                draft.lines.map((line) => {
                  const amount = (Number(line.qty) || 0) * (Number(line.unitPrice) || 0);
                  return (
                    <tr key={line.key} className="border-t border-border">
                      <td className="px-3 py-1.5 font-medium text-foreground">{line.medicineName}</td>
                      <td className="px-3 py-1.5">
                        <QtyUnit unit={line.unitLabel} qty={line.qty}>
                            <input
                            inputMode="numeric"
                            value={line.qty}
                            onChange={(event) => patchLine(line.key, { qty: event.target.value })}
                            aria-label={`Quantity of ${line.medicineName}`}
                            className={CELL}
                          />
                        </QtyUnit>
                      </td>
                      <td className="px-3 py-1.5">
                        <input
                          inputMode="decimal"
                          value={line.unitPrice}
                          onChange={(event) => patchLine(line.key, { unitPrice: event.target.value })}
                          placeholder="On bill"
                          aria-label={`Rate of ${line.medicineName}`}
                          className={CELL}
                        />
                        {termsHint(terms.get(line.medicineId), line.unitPrice) && (
                          <div className="mt-0.5 text-[11px] leading-tight text-muted-foreground">
                            {termsHint(terms.get(line.medicineId), line.unitPrice)}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-1.5">
                        <input
                          inputMode="decimal"
                          value={line.gstPercent}
                          onChange={(event) => patchLine(line.key, { gstPercent: event.target.value })}
                          aria-label={`GST on ${line.medicineName}`}
                          className={CELL}
                        />
                      </td>
                      <td className="px-3 py-1.5 text-right tabular-nums text-foreground">{money(amount)}</td>
                      <td className="px-2 py-1.5 text-right">
                        <button
                          type="button"
                          onClick={() =>
                            setDraft((current) => ({
                              ...current,
                              lines: current.lines.filter((candidate) => candidate.key !== line.key),
                            }))
                          }
                          aria-label={`Remove ${line.medicineName}`}
                          className="p-1.5 rounded-lg hover:bg-muted text-muted-foreground"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
            {draft.lines.length > 0 && (
              <tfoot className="border-t border-border bg-muted/20 text-[13px] tabular-nums">
                <tr>
                  <td colSpan={4} className="px-3 py-1.5 text-right text-muted-foreground">Subtotal</td>
                  <td className="px-3 py-1.5 text-right">{money(totals.subtotal)}</td>
                  <td />
                </tr>
                <tr>
                  <td colSpan={4} className="px-3 py-1.5 text-right text-muted-foreground">GST</td>
                  <td className="px-3 py-1.5 text-right">{money(totals.gstAmount)}</td>
                  <td />
                </tr>
                <tr>
                  <td colSpan={4} className="px-3 py-1.5 text-right font-bold text-foreground">Total</td>
                  <td className="px-3 py-1.5 text-right font-bold text-foreground">{money(totals.totalAmount)}</td>
                  <td />
                </tr>
              </tfoot>
            )}
          </table>
        </div>

        <Field label="Notes for the supplier">
          <textarea
            value={draft.notes}
            onChange={(event) => patch({ notes: event.target.value })}
            maxLength={3000}
            className={textareaClass}
          />
        </Field>

        {initialMedicine && !initialMedicine.supplierId && !draft.supplierId && (
          <Notice tone="info">
            {initialMedicine.name} has no preferred supplier — pick one above. Set it on the item to have it filled
            next time.
          </Notice>
        )}
        {creditWarning && <Notice tone="warning">{creditWarning}</Notice>}
        {problem && <Notice tone="danger">{problem}</Notice>}
      </div>
    </Modal>
  );
}
