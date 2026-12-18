'use client';

import React, { useCallback, useMemo, useState } from 'react';
import { Check, FileText, Loader2 } from 'lucide-react';
import { useToast } from '@/lib/toast';
import { purchaseDocsApi, type UnbilledReceipt } from '@/lib/api/purchaseApi';
import {
  billDraftFromUnbilled,
  billDraftTotals,
  buildSupplierBillPayload,
  emptyBillDraft,
  type BillDraft,
} from '@/lib/purchaseDocs';
import { formatDate, money, todayIso } from '@/lib/format';
import { useLoadEffect } from '@/lib/useLoadEffect';
import {
  Affix,
  Field,
  FormGrid,
  Modal,
  Notice,
  SelectBox,
  buttonClass,
  inputClass,
  textareaClass,
} from '@/components/ui/form';
import { SupplierSelect, errorText, type SupplierOption } from '../orders/purchaseParts';

const AMOUNT_FIELDS: Array<{ key: keyof BillDraft; label: string; hint?: string }> = [
  { key: 'discountAmount', label: 'Trade discount' },
  { key: 'cgstAmount', label: 'CGST' },
  { key: 'sgstAmount', label: 'SGST' },
  { key: 'igstAmount', label: 'IGST' },
  { key: 'cessAmount', label: 'Cess' },
  { key: 'freightAmount', label: 'Freight' },
  { key: 'otherCharges', label: 'Other charges' },
  { key: 'roundOffAmount', label: 'Round-off', hint: 'May be negative.' },
];

/**
 * Recording a supplier's invoice as a payable.
 *
 * The API has no field that links a bill to a goods receipt. A delivery
 * counts as billed when a bill from the same supplier carries the invoice
 * number the receipt was booked with, so picking the delivery here copies
 * that number across (and the order, when there is one) — and the bill
 * number is what has to stay matched. The total is recomputed on the server
 * from the parts; the figure here is the same arithmetic.
 */
export function BillForm({
  suppliers,
  initial,
  onClose,
  onSaved,
}: {
  suppliers: SupplierOption[];
  initial?: UnbilledReceipt | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const toast = useToast();
  const [draft, setDraft] = useState<BillDraft>(() =>
    initial ? billDraftFromUnbilled(initial) : emptyBillDraft(todayIso()),
  );
  const [unbilled, setUnbilled] = useState<UnbilledReceipt[]>([]);
  const [linked, setLinked] = useState<string>(initial ? `${initial.source}:${initial.id}` : '');
  const [isSaving, setIsSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const loadUnbilled = useCallback(async () => {
    try {
      setUnbilled((await purchaseDocsApi.unbilledReceipts()).rows);
    } catch {
      // The picker is a shortcut; without it the bill is still keyed by hand.
      setUnbilled([]);
    }
  }, []);
  useLoadEffect(loadUnbilled, [loadUnbilled]);

  const forSupplier = useMemo(
    () => unbilled.filter((row) => !draft.supplierId || row.supplierId === draft.supplierId),
    [unbilled, draft.supplierId],
  );

  const totals = billDraftTotals(draft);

  const patch = (next: Partial<BillDraft>) => {
    setProblem(null);
    setDraft((current) => ({ ...current, ...next }));
  };

  // A receipt names its order only in the receipt itself, so it is read to
  // carry the order onto the bill; the bill is fine without it.
  const linkDelivery = async (value: string) => {
    setLinked(value);
    const row = unbilled.find((candidate) => `${candidate.source}:${candidate.id}` === value);
    if (!row) return;
    let purchaseOrderId: string | null = null;
    if (row.source === 'receipt') {
      purchaseOrderId = await purchaseDocsApi
        .getGoodsReceipt(row.id)
        .then((receipt) => receipt.purchaseOrderId)
        .catch(() => null);
    }
    setProblem(null);
    setDraft((current) => ({
      ...billDraftFromUnbilled(row, { purchaseOrderId }),
      // Keep what was already typed into the tax lines and the due date.
      dueDate: current.dueDate,
    }));
  };

  const save = async () => {
    const built = buildSupplierBillPayload(draft);
    if (built.error !== null) {
      setProblem(built.error);
      return;
    }
    setIsSaving(true);
    try {
      const saved = await purchaseDocsApi.createSupplierBill(built.payload);
      toast.success(`Bill ${saved.supplierBillNo} recorded as ${saved.code}, ${money(saved.totalAmount)}.`);
      onSaved();
    } catch (caught) {
      setProblem(errorText(caught, 'The bill was not recorded.'));
    } finally {
      setIsSaving(false);
    }
  };

  const linkedRow = unbilled.find((row) => `${row.source}:${row.id}` === linked);
  const numberDrifted =
    linkedRow?.source === 'receipt' &&
    Boolean(linkedRow.supplierInvoiceNo) &&
    draft.supplierBillNo.trim().toLowerCase() !== (linkedRow.supplierInvoiceNo ?? '').trim().toLowerCase();

  return (
    <Modal
      title="Record a supplier bill"
      description="The supplier's own invoice, as a payable. Enter it from the paper, not from the order."
      icon={FileText}
      size="lg"
      onClose={onClose}
      footer={
        <>
          <span className="mr-auto text-[13px] text-muted-foreground tabular-nums">
            Taxable {money(totals.taxableValue)} · Total{' '}
            <span className="font-bold text-foreground">{money(totals.totalAmount)}</span>
          </span>
          <button type="button" onClick={onClose} className={buttonClass.secondary}>
            Cancel
          </button>
          <button type="button" onClick={() => void save()} disabled={isSaving} className={buttonClass.primary}>
            {isSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
            Record bill
          </button>
        </>
      }
    >
      <div className="space-y-5">
        <FormGrid columns={2}>
          <Field label="Supplier" required>
            <SupplierSelect
              value={draft.supplierId}
              onChange={(supplierId) => {
                setLinked('');
                patch({ supplierId });
              }}
              options={suppliers}
            />
          </Field>
          <Field
            label="Against delivery"
            hint={
              forSupplier.length
                ? 'A delivery with no bill yet. Picking one copies its invoice number and value.'
                : 'Every delivery from this supplier already has a bill.'
            }
          >
            <SelectBox value={linked} onChange={(value) => void linkDelivery(value)} disabled={forSupplier.length === 0}>
              <option value="">Not linked</option>
              {forSupplier.map((row) => (
                <option key={`${row.source}:${row.id}`} value={`${row.source}:${row.id}`}>
                  {row.code} · {formatDate(row.receivedOn)} · {money(row.value)}
                  {row.supplierInvoiceNo ? ` · inv ${row.supplierInvoiceNo}` : ''}
                  {draft.supplierId ? '' : ` · ${row.supplierName}`}
                </option>
              ))}
            </SelectBox>
          </Field>
          <Field
            label="Supplier bill no."
            required
            hint="Unique per supplier. A delivery clears from the unbilled list when this matches its invoice number."
          >
            <input
              value={draft.supplierBillNo}
              maxLength={120}
              onChange={(event) => patch({ supplierBillNo: event.target.value })}
              className={inputClass}
            />
          </Field>
          <FormGrid columns={2}>
            <Field label="Bill date" required>
              <input
                type="date"
                value={draft.billDate}
                onChange={(event) => patch({ billDate: event.target.value })}
                className={inputClass}
              />
            </Field>
            <Field label="Due date" hint="Blank: from the supplier's credit days.">
              <input
                type="date"
                value={draft.dueDate}
                min={draft.billDate || undefined}
                onChange={(event) => patch({ dueDate: event.target.value })}
                className={inputClass}
              />
            </Field>
          </FormGrid>
        </FormGrid>

        {numberDrifted && (
          <Notice tone="warning">
            The delivery was booked with invoice {linkedRow?.supplierInvoiceNo}. With a different bill number here,
            the delivery will still show as unbilled.
          </Notice>
        )}
        {linkedRow && !linkedRow.supplierInvoiceNo && (
          <Notice tone="warning">
            This delivery was booked without an invoice number, so no bill can clear it from the unbilled list.
          </Notice>
        )}

        <FormGrid columns={3}>
          <Field label="Goods value" required hint="Before discount and tax.">
            <Affix prefix="₹">
              <input
                inputMode="decimal"
                value={draft.subtotal}
                onChange={(event) => patch({ subtotal: event.target.value })}
                className={`${inputClass} pl-8 tabular-nums`}
              />
            </Affix>
          </Field>
          {AMOUNT_FIELDS.map((field) => (
            <Field key={field.key} label={field.label} hint={field.hint}>
              <Affix prefix="₹">
                <input
                  inputMode="decimal"
                  value={draft[field.key]}
                  placeholder="0"
                  onChange={(event) => patch({ [field.key]: event.target.value } as Partial<BillDraft>)}
                  className={`${inputClass} pl-8 tabular-nums`}
                />
              </Affix>
            </Field>
          ))}
        </FormGrid>

        <Field label="Notes">
          <textarea
            value={draft.notes}
            maxLength={2000}
            onChange={(event) => patch({ notes: event.target.value })}
            className={textareaClass}
          />
        </Field>

        {problem && <Notice tone="danger">{problem}</Notice>}
      </div>
    </Modal>
  );
}
