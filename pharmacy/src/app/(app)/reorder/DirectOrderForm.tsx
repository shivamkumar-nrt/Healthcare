'use client';

import React, { useCallback, useMemo, useRef, useState } from 'react';
import { Check, Loader2, ShoppingCart } from 'lucide-react';
import { useToast } from '@/lib/toast';
import { inventoryApi, purchaseApi } from '@/lib/pharmacyApi';
import { applySupplierTerms, termsHint, type SupplierPurchaseTerms } from '@/lib/supplierTerms';
import { purchaseIndentApi, type PurchaseIndentDetail } from '@/lib/api/purchaseIndentApi';
import { packRate } from '@/lib/purchaseEntry';
import {
  buildDirectOrderPayload,
  directOrderLines,
  directOrderSupplier,
  directOrderTotals,
  type DirectOrderDraft,
  type DirectOrderLine,
} from '@/lib/purchaseIndent';
import { count, money, todayIso } from '@/lib/format';
import { useDebouncedLoadEffect, useLoadEffect } from '@/lib/useLoadEffect';
import { useSupplierCreditWarning } from '@/lib/useSupplierCredit';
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
import { SupplierSelect, type SupplierOption } from '../purchase/orders/purchaseParts';

const CELL = `${compactInputClass} px-2! tabular-nums text-right`;

/**
 * A purchase order straight from the indent, without asking suppliers for
 * quotations — for the regular distributor, or an urgent need.
 *
 * The rate starts at the item master's cost per purchase unit and GST at the
 * item's own rate, as on a hand-made order; a role that may not see costs
 * gets them blank and types the agreed rate. The lines ordered here are
 * marked ordered on the indent and drop out of any later comparison.
 */
export function DirectOrderForm({
  indent,
  suppliers,
  onClose,
  onSaved,
}: {
  indent: PurchaseIndentDetail;
  suppliers: SupplierOption[];
  onClose: () => void;
  onSaved: (next: PurchaseIndentDetail) => void;
}) {
  const toast = useToast();
  const [draft, setDraft] = useState<DirectOrderDraft>(() => ({
    supplierId: '',
    orderDate: todayIso(),
    expectedDelivery: '',
    notes: '',
    lines: directOrderLines(indent),
  }));
  const [isPricing, setIsPricing] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const medicineIdOf = useMemo(
    () => new Map(indent.items.map((item) => [item.id, item.medicineId])),
    [indent],
  );
  // Rates the form filled (not typed), per indent line: only those take the
  // supplier's contract rate when it is known.
  const autoRates = useRef<Record<string, string>>({});
  const [terms, setTerms] = useState<Map<string, SupplierPurchaseTerms>>(() => new Map());

  // Prefill rate, GST and the preferred supplier from the item master. A
  // failed read leaves the line blank to be typed, not the form unusable.
  const prefill = useCallback(async () => {
    const medicineIdOf = new Map(indent.items.map((item) => [item.id, item.medicineId]));
    const medicines = await Promise.all(
      directOrderLines(indent).map((line) =>
        inventoryApi.getMedicine(medicineIdOf.get(line.indentItemId) ?? '').catch(() => null),
      ),
    );
    // The rates the form fills, remembered outside the updater (which React
    // may run more than once) so a contract rate can later replace them.
    directOrderLines(indent).forEach((line, index) => {
      const medicine = medicines[index];
      if (!medicine) return;
      const rate = packRate(medicine.purchasePrice, medicine.unitsPerPurchaseUnit);
      if (rate > 0) autoRates.current = { ...autoRates.current, [line.indentItemId]: String(rate) };
    });
    setDraft((current) => {
      const lines = current.lines.map((line, index) => {
        const medicine = medicines[index];
        if (!medicine) return line;
        const rate = packRate(medicine.purchasePrice, medicine.unitsPerPurchaseUnit);
        const unitPrice = line.unitPrice || (rate > 0 ? String(rate) : '');
        return {
          ...line,
          unitPrice,
          gstPercent: line.gstPercent || String(medicine.gstPercent ?? 0),
        };
      });
      const preferred = directOrderSupplier(
        indent,
        medicines.map((medicine) => medicine?.supplierId),
      );
      const supplierId =
        current.supplierId || (suppliers.some((option) => option.id === preferred) ? preferred : '');
      return { ...current, lines, supplierId };
    });
    setIsPricing(false);
  }, [indent, suppliers]);

  useLoadEffect(prefill, [prefill]);

  useDebouncedLoadEffect(
    async () => {
      if (!draft.supplierId || isPricing) {
        setTerms(new Map());
        return;
      }
      const ids = [...new Set(draft.lines.map((line) => medicineIdOf.get(line.indentItemId) ?? ''))].filter(Boolean);
      if (ids.length === 0) return;
      try {
        const rows = await purchaseApi.getSupplierPurchaseTerms(draft.supplierId, ids);
        const byMedicine = new Map(rows.map((row) => [row.medicineId, row]));
        setTerms(byMedicine);
        // Pure updater (React may run it twice): read a snapshot of what was
        // filled, never the ref it then updates.
        const filled = autoRates.current;
        setDraft((current) => {
          const rated = current.lines.map((line) => ({
            ...line,
            key: line.indentItemId,
            medicineId: medicineIdOf.get(line.indentItemId) ?? '',
          }));
          const applied = applySupplierTerms(rated, byMedicine, filled);
          autoRates.current = { ...autoRates.current, ...applied.autoRates };
          if (!applied.changed) return current;
          return {
            ...current,
            lines: current.lines.map((line, index) => ({ ...line, unitPrice: applied.lines[index].unitPrice })),
          };
        });
      } catch {
        // Advice only: the item master's rates stay.
        setTerms(new Map());
      }
    },
    // The lines' prices are not a dependency: re-reading terms on every
    // keystroke would fight the buyer typing a rate.
    [draft.supplierId, isPricing, medicineIdOf],
    300,
  );

  const totals = useMemo(() => directOrderTotals(draft.lines), [draft.lines]);
  const creditWarning = useSupplierCreditWarning(draft.supplierId, totals.total);
  const ticked = draft.lines.filter((line) => line.include).length;

  const patch = (next: Partial<DirectOrderDraft>) => {
    setProblem(null);
    setDraft((current) => ({ ...current, ...next }));
  };

  const patchLine = (indentItemId: string, next: Partial<DirectOrderLine>) => {
    setProblem(null);
    setDraft((current) => ({
      ...current,
      lines: current.lines.map((line) => (line.indentItemId === indentItemId ? { ...line, ...next } : line)),
    }));
  };

  const save = async () => {
    const built = buildDirectOrderPayload(draft);
    if (built.error !== null) {
      setProblem(built.error);
      return;
    }
    setIsSaving(true);
    const result = await toast.run(() => purchaseIndentApi.createDirectOrder(indent.id, built.payload), {
      success: ({ created }) => `${created[0]?.code ?? 'Purchase order'} raised as a draft from ${indent.code}.`,
      failure: 'The purchase order was not raised.',
    });
    setIsSaving(false);
    if (result) onSaved(result.indent);
  };

  return (
    <Modal
      title={`Direct purchase order from ${indent.code}`}
      description="Skips quotations: pick the supplier and enter the agreed rates. Saved as a draft purchase order; receiving it adds the stock."
      icon={ShoppingCart}
      size="xl"
      onClose={onClose}
      footer={
        <>
          <span className="mr-auto text-[13px] text-muted-foreground tabular-nums">
            {count(ticked)} item{ticked === 1 ? '' : 's'} · Total{' '}
            <span className="font-bold text-foreground">{money(totals.total)}</span>
          </span>
          <button type="button" onClick={onClose} className={buttonClass.secondary}>
            Cancel
          </button>
          <button type="button" onClick={() => void save()} disabled={isSaving || ticked === 0} className={buttonClass.primary}>
            {isSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
            Create purchase order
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

        <div className="overflow-x-auto rounded-lg border border-border">
          <table className="w-full text-[13px]">
            <thead className="bg-muted/40 text-[11px] uppercase tracking-wide text-muted-foreground">
              <tr>
                <th className="w-10 px-3 py-2" />
                <th className="text-left px-3 py-2 font-medium">Item</th>
                <th className="text-right px-3 py-2 font-medium w-36">Qty</th>
                <th className="text-right px-3 py-2 font-medium w-28">Rate</th>
                <th className="text-right px-3 py-2 font-medium w-20">GST %</th>
                <th className="text-right px-3 py-2 font-medium w-28">Amount</th>
              </tr>
            </thead>
            <tbody>
              {draft.lines.map((line) => {
                const amount = (Number(line.qty) || 0) * (Number(line.unitPrice) || 0);
                return (
                  <tr key={line.indentItemId} className={`border-t border-border ${line.include ? '' : 'opacity-50'}`}>
                    <td className="px-3 py-1.5">
                      <input
                        type="checkbox"
                        checked={line.include}
                        onChange={(event) => patchLine(line.indentItemId, { include: event.target.checked })}
                        aria-label={`Order ${line.medicineName}`}
                        className="w-4 h-4 accent-primary"
                      />
                    </td>
                    <td className="px-3 py-1.5 font-medium text-foreground">{line.medicineName}</td>
                    <td className="px-3 py-1.5">
                      <QtyUnit unit={line.unitLabel} qty={line.qty}>
                          <input
                          inputMode="numeric"
                          value={line.qty}
                          disabled={!line.include}
                          onChange={(event) => patchLine(line.indentItemId, { qty: event.target.value })}
                          aria-label={`Quantity of ${line.medicineName}`}
                          className={CELL}
                        />
                      </QtyUnit>
                    </td>
                    <td className="px-3 py-1.5">
                      <input
                        inputMode="decimal"
                        value={line.unitPrice}
                        disabled={!line.include}
                        placeholder={isPricing ? '…' : ''}
                        onChange={(event) => patchLine(line.indentItemId, { unitPrice: event.target.value })}
                        aria-label={`Rate of ${line.medicineName}`}
                        className={CELL}
                      />
                      {termsHint(terms.get(medicineIdOf.get(line.indentItemId) ?? ''), line.unitPrice) && (
                        <div className="mt-0.5 text-right text-[11px] leading-tight text-muted-foreground">
                          {termsHint(terms.get(medicineIdOf.get(line.indentItemId) ?? ''), line.unitPrice)}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-1.5">
                      <input
                        inputMode="decimal"
                        value={line.gstPercent}
                        disabled={!line.include}
                        onChange={(event) => patchLine(line.indentItemId, { gstPercent: event.target.value })}
                        aria-label={`GST on ${line.medicineName}`}
                        className={CELL}
                      />
                    </td>
                    <td className="px-3 py-1.5 text-right tabular-nums text-foreground">
                      {line.include ? money(amount) : '—'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot className="border-t border-border bg-muted/20 text-[13px] tabular-nums">
              <tr>
                <td colSpan={5} className="px-3 py-1.5 text-right text-muted-foreground">Subtotal</td>
                <td className="px-3 py-1.5 text-right">{money(totals.subtotal)}</td>
              </tr>
              <tr>
                <td colSpan={5} className="px-3 py-1.5 text-right text-muted-foreground">GST</td>
                <td className="px-3 py-1.5 text-right">{money(totals.gstAmount)}</td>
              </tr>
              <tr>
                <td colSpan={5} className="px-3 py-1.5 text-right font-bold text-foreground">Total</td>
                <td className="px-3 py-1.5 text-right font-bold text-foreground">{money(totals.total)}</td>
              </tr>
            </tfoot>
          </table>
        </div>

        <Field label="Notes for the supplier">
          <textarea
            value={draft.notes}
            onChange={(event) => patch({ notes: event.target.value })}
            maxLength={2000}
            className={textareaClass}
          />
        </Field>

        <Notice tone="info">
          Unticked items stay on the indent, to be quoted or ordered later.
        </Notice>
        {creditWarning && <Notice tone="warning">{creditWarning}</Notice>}
        {problem && <Notice tone="danger">{problem}</Notice>}
      </div>
    </Modal>
  );
}
