'use client';

import React, { useCallback, useState } from 'react';
import { Ban, Loader2 } from 'lucide-react';
import { posApi, RETURN_CONDITIONS, type PosSale, type ReturnCondition } from '@/lib/pharmacyApi';
import { cancelMoney } from '@/lib/posCounter';
import { defaultReturnCondition } from '@/lib/posReturn';
import { money } from '@/lib/format';
import { useLoadEffect } from '@/lib/useLoadEffect';
import { useToast } from '@/lib/toast';
import { Field, Modal, Notice, SelectBox, buttonClass, textareaClass } from '@/components/ui/form';

const REFUND_METHODS = ['Cash', 'Card', 'UPI', 'Wallet'] as const;

/**
 * Cancel a bill (from today's bills).
 *
 * The bill keeps its number. A credit note for everything not already returned
 * puts the stock back on its batches, refunds what was paid and clears what
 * was owed — the same path as a return, so GST and the books follow.
 */
export default function PosCancelBillModal({
  sale,
  onClose,
  onCancelled,
}: {
  sale: PosSale;
  onClose: () => void;
  onCancelled: (sale: PosSale) => void;
}) {
  const toast = useToast();
  const [reason, setReason] = useState('');
  // A wallet belongs to a registered patient; a walk-in cannot be refunded to one.
  const methods = REFUND_METHODS.filter((method) => method !== 'Wallet' || Boolean(sale.patientId));
  const paidBy = (methods as readonly string[]).includes(sale.paymentMethod) ? sale.paymentMethod : 'Cash';
  const [refundMethod, setRefundMethod] = useState<string>(paidBy);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The list row has no lines; the bill is fetched for them. Until it loads
  // (or if it cannot), everything is cancelled as Saleable, as before.
  const [lines, setLines] = useState<NonNullable<PosSale['items']>>([]);
  /** Only lines the operator changed; the rest take their default. */
  const [conditionById, setConditionById] = useState<Record<string, ReturnCondition>>({});
  const loadLines = useCallback(async () => {
    const full = await posApi.getSale(sale.id).catch(() => null);
    setLines(
      (full?.items ?? []).filter((line) => Number(line.qty ?? 0) - Number(line.returnedQty ?? 0) > 0),
    );
  }, [sale.id]);
  useLoadEffect(loadLines, [loadLines]);
  const conditionOf = (line: (typeof lines)[number]): ReturnCondition =>
    conditionById[line.id] ?? defaultReturnCondition(line.expiryDate);
  const held = lines
    .filter((line) => conditionOf(line) !== 'Saleable')
    .map((line) => ({ saleItemId: line.id, condition: conditionOf(line) }));
  const amounts = cancelMoney(sale);
  const refunds = amounts === null || amounts.refund > 0;
  const label = sale.invoiceNumber || sale.code;

  const submit = async () => {
    if (reason.trim().length < 3) {
      setError('Say why the bill is being cancelled.');
      return;
    }
    setSaving(true);
    setError(null);
    const saved = await toast.run(
      () =>
        posApi.cancelSale(sale.id, {
          reason: reason.trim(),
          ...(refunds ? { refundMethod } : {}),
          ...(held.length ? { conditions: held } : {}),
        }),
      {
        success: () =>
          held.length
            ? `${label} cancelled. ${held.length} line${held.length === 1 ? ' is' : 's are'} held off sale; the rest is back on the shelf.`
            : `${label} cancelled. Stock is back on the shelf.`,
        failure: 'Could not cancel the bill.',
      },
    );
    setSaving(false);
    if (saved) onCancelled(saved);
  };

  return (
    <Modal
      title={`Cancel ${label}`}
      description={`${sale.customerName || 'Walk-in customer'} · ${money(sale.totalAmount)}`}
      icon={Ban}
      tone="danger"
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} className={buttonClass.secondary}>
            Keep the bill
          </button>
          <button type="button" disabled={saving} onClick={() => void submit()} className={buttonClass.danger}>
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Ban className="h-4 w-4" />}
            Cancel bill
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <Notice tone="warning">
          The bill keeps its number and is marked cancelled. A credit note puts the stock back
          {amounts
            ? amounts.refund > 0 && amounts.dueCleared > 0
              ? `, refunds ${money(amounts.refund)} and clears the ${money(amounts.dueCleared)} still owed.`
              : amounts.refund > 0
                ? ` and refunds ${money(amounts.refund)}.`
                : ` and clears the ${money(amounts.dueCleared)} owed. Nothing was paid, so nothing is refunded.`
            : '. Items already returned stay as they are; the rest is reversed and refunded.'}
        </Notice>
        <Field label="Why is it being cancelled?" required error={error ?? undefined}>
          <textarea
            autoFocus
            rows={3}
            maxLength={500}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            placeholder="e.g. Billed to the wrong patient"
            className={textareaClass}
          />
        </Field>
        {lines.length > 0 && (
          <Field
            label="Condition of the goods"
            hint="Saleable goes back on the shelf. Damaged, expired or quarantined goods are held off sale until written off or returned to the supplier."
          >
            <div className="divide-y divide-border rounded-lg border border-border">
              {lines.map((line) => (
                <div key={line.id} className="flex items-center gap-3 px-3 py-2 text-[13px]">
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-semibold">{line.medicineName}</div>
                    <div className="text-xs text-muted-foreground">
                      Batch {line.batchNo ?? '—'} · {Number(line.qty ?? 0) - Number(line.returnedQty ?? 0)}{' '}
                      {line.salesUnitLabel ?? 'units'}
                    </div>
                  </div>
                  <SelectBox
                    compact
                    value={conditionOf(line)}
                    onChange={(next) => setConditionById((prev) => ({ ...prev, [line.id]: next as ReturnCondition }))}
                    aria-label={`Condition of ${line.medicineName}`}
                    className="w-32"
                  >
                    {RETURN_CONDITIONS.map((option) => (
                      <option key={option} value={option}>
                        {option}
                      </option>
                    ))}
                  </SelectBox>
                </div>
              ))}
            </div>
          </Field>
        )}
        {refunds && (
          <Field label="Refund by" hint={`Paid by ${sale.paymentMethod}.`}>
            <SelectBox value={refundMethod} onChange={setRefundMethod}>
              {methods.map((method) => (
                <option key={method} value={method}>
                  {method}
                </option>
              ))}
            </SelectBox>
          </Field>
        )}
      </div>
    </Modal>
  );
}
