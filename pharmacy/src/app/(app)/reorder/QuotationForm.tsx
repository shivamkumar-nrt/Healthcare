'use client';

import React, { useMemo, useState } from 'react';
import { Check, FileText, Loader2 } from 'lucide-react';
import { useToast } from '@/lib/toast';
import {
  purchaseIndentApi,
  type PurchaseIndentDetail,
  type PurchaseQuotation,
} from '@/lib/api/purchaseIndentApi';
import {
  buildQuotationPayload,
  previewQuoteLine,
  quoteDraftFor,
  quoteTotals,
  type QuoteDraft,
  type QuoteDraftLine,
} from '@/lib/purchaseIndent';
import { money, showPackQty, todayIso, type QtyUnits } from '@/lib/format';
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

const CELL = `${compactInputClass} px-2! tabular-nums text-right`;

const FIELD_NAMES = {
  qty: 'Quantity',
  freeQty: 'Free quantity',
  rate: 'Rate',
  discountPercent: 'Discount %',
  gstPercent: 'GST %',
} as const;

/**
 * What one supplier quoted, typed in from their reply: rate, discount, GST
 * and any free quantity per line. The landed cost per unit beside each line
 * is the figure the comparison ranks on, computed the way the server stores
 * it, so what is seen here is what is compared.
 */
export function QuotationForm({
  indent,
  quotation,
  onClose,
  onSaved,
}: {
  indent: PurchaseIndentDetail;
  quotation: PurchaseQuotation;
  onClose: () => void;
  onSaved: (saved: PurchaseIndentDetail) => void;
}) {
  const toast = useToast();
  const [draft, setDraft] = useState<QuoteDraft>(() => quoteDraftFor(indent, quotation, todayIso()));
  const [isSaving, setIsSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const totals = useMemo(() => quoteTotals(draft.lines), [draft.lines]);

  /** What an indent line's quantities count: its pack and the loose unit in it. */
  const askedUnits = (indentItemId: string): QtyUnits => {
    const item = indent.items.find((entry) => entry.id === indentItemId);
    return { unitsPerPack: item?.unitsPerPurchaseUnit, packLabel: item?.purchaseUnitLabel, unitLabel: item?.salesUnitLabel };
  };

  const patch = (next: Partial<QuoteDraft>) => {
    setProblem(null);
    setDraft((current) => ({ ...current, ...next }));
  };

  const patchLine = (indentItemId: string, next: Partial<QuoteDraftLine>) => {
    setProblem(null);
    setDraft((current) => ({
      ...current,
      lines: current.lines.map((line) => (line.indentItemId === indentItemId ? { ...line, ...next } : line)),
    }));
  };

  const save = async () => {
    const built = buildQuotationPayload(draft);
    if (built.error !== null) {
      setProblem(built.error);
      return;
    }
    setIsSaving(true);
    const saved = await toast.run(
      () => purchaseIndentApi.recordQuotation(indent.id, quotation.id, built.payload),
      {
        success: `${quotation.supplierName}'s quotation recorded.`,
        failure: 'The quotation was not saved.',
      },
    );
    setIsSaving(false);
    if (saved) onSaved(saved);
  };

  return (
    <Modal
      title={`Quotation from ${quotation.supplierName}`}
      description={`${quotation.code} against ${indent.code}. Enter the rates as quoted; untick an item the supplier cannot supply.`}
      icon={FileText}
      size="full"
      onClose={onClose}
      footer={
        <>
          <span className="mr-auto text-[13px] text-muted-foreground tabular-nums">
            Amount {money(totals.amount)} · GST {money(totals.gstAmount)} · Total{' '}
            <span className="font-bold text-foreground">{money(totals.total)}</span>
          </span>
          <button type="button" onClick={onClose} className={buttonClass.secondary}>
            Cancel
          </button>
          <button type="button" onClick={() => void save()} disabled={isSaving} className={buttonClass.primary}>
            {isSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
            Save quotation
          </button>
        </>
      }
    >
      <div className="space-y-5">
        <FormGrid columns={4}>
          <Field label="Supplier's quotation no.">
            <input
              value={draft.supplierRef}
              maxLength={80}
              onChange={(event) => patch({ supplierRef: event.target.value })}
              className={inputClass}
            />
          </Field>
          <Field label="Quoted on">
            <input
              type="date"
              value={draft.quotedOn}
              onChange={(event) => patch({ quotedOn: event.target.value })}
              className={inputClass}
            />
          </Field>
          <Field label="Valid until">
            <input
              type="date"
              value={draft.validUntil}
              min={draft.quotedOn || undefined}
              onChange={(event) => patch({ validUntil: event.target.value })}
              className={inputClass}
            />
          </Field>
          <Field label="Delivery (days)" hint="Breaks a tie between equal offers.">
            <input
              inputMode="numeric"
              value={draft.deliveryDays}
              onChange={(event) => patch({ deliveryDays: event.target.value })}
              className={inputClass}
            />
          </Field>
          <Field label="Payment terms" span={2}>
            <input
              value={draft.paymentTerms}
              maxLength={120}
              onChange={(event) => patch({ paymentTerms: event.target.value })}
              placeholder="e.g. 30 days credit"
              className={inputClass}
            />
          </Field>
        </FormGrid>

        <div className="overflow-x-auto rounded-lg border border-border">
          <table className="w-full text-[13px]">
            <thead className="bg-muted/40 text-[11px] uppercase tracking-wide text-muted-foreground">
              <tr>
                <th className="text-left px-3 py-2 font-medium">Item</th>
                <th className="text-center px-2 py-2 font-medium w-16">Can supply</th>
                <th className="text-right px-2 py-2 font-medium w-28">Qty</th>
                <th className="text-right px-2 py-2 font-medium w-28">Free</th>
                <th className="text-right px-2 py-2 font-medium w-24">Rate</th>
                <th className="text-right px-2 py-2 font-medium w-20">Disc %</th>
                <th className="text-right px-2 py-2 font-medium w-20">GST %</th>
                <th className="text-right px-2 py-2 font-medium w-28">Landed / unit</th>
                <th className="text-right px-2 py-2 font-medium w-28">Total</th>
                <th className="text-left px-2 py-2 font-medium w-40">Remarks</th>
              </tr>
            </thead>
            <tbody>
              {draft.lines.map((line) => {
                const preview = previewQuoteLine(line);
                const off = !line.available;
                return (
                  <tr key={line.indentItemId} className={`border-t border-border ${off ? 'bg-muted/30' : ''}`}>
                    <td className="px-3 py-1.5">
                      <div className="font-medium text-foreground">{line.medicineName}</div>
                      <div className="text-[11px] text-muted-foreground">Asked {showPackQty(line.askedQty, askedUnits(line.indentItemId))}</div>
                    </td>
                    <td className="px-2 py-1.5 text-center">
                      <input
                        type="checkbox"
                        checked={line.available}
                        onChange={(event) => patchLine(line.indentItemId, { available: event.target.checked })}
                        aria-label={`${line.medicineName} can be supplied`}
                        className="w-4 h-4 accent-primary"
                      />
                    </td>
                    {(['qty', 'freeQty', 'rate', 'discountPercent', 'gstPercent'] as const).map((field) => (
                      <td key={field} className="px-2 py-1.5">
                        <QtyUnit unit={field === 'qty' || field === 'freeQty' ? line.unitLabel : null} qty={line[field]}>
                            <input
                            inputMode={field === 'qty' || field === 'freeQty' ? 'numeric' : 'decimal'}
                            value={line[field]}
                            disabled={off}
                            onChange={(event) => patchLine(line.indentItemId, { [field]: event.target.value })}
                            aria-label={`${FIELD_NAMES[field]} for ${line.medicineName}`}
                            className={CELL}
                          />
                        </QtyUnit>
                      </td>
                    ))}
                    <td className="px-2 py-1.5 text-right tabular-nums text-foreground">
                      {off ? '—' : money(preview.landedUnitCost)}
                    </td>
                    <td className="px-2 py-1.5 text-right tabular-nums font-semibold text-foreground">
                      {off ? 'Not available' : money(preview.total)}
                    </td>
                    <td className="px-2 py-1.5">
                      <input
                        value={line.remarks}
                        maxLength={255}
                        onChange={(event) => patchLine(line.indentItemId, { remarks: event.target.value })}
                        aria-label={`Remarks on ${line.medicineName}`}
                        className={compactInputClass}
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <Field label="Notes">
          <textarea
            value={draft.notes}
            onChange={(event) => patch({ notes: event.target.value })}
            maxLength={3000}
            className={textareaClass}
          />
        </Field>

        {problem && <Notice tone="danger">{problem}</Notice>}
      </div>
    </Modal>
  );
}
