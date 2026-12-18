'use client';

import React, { useState } from 'react';
import { IndianRupee, Loader2 } from 'lucide-react';
import { posApi, PosPaymentMethod, PosSale } from '@/lib/pharmacyApi';
import { money } from '@/lib/format';
import { useToast } from '@/lib/toast';
import {
  Affix,
  buttonClass,
  Field,
  inputClass,
  labelTextClass,
  ModalFooter,
  ModalHeader,
  Notice,
  Segmented,
} from '@/components/ui/form';

const TENDERS: PosPaymentMethod[] = ['Cash', 'UPI', 'Card'];

/**
 * Money received later against a bill that was left owing.
 *
 * Up to what the bill still owes: over-collecting would record money the
 * clinic has to hand back. The collection is dated today, so it lands in
 * today's drawer and not on the day of the bill.
 */
export default function PosCollectDueModal({
  sale,
  onClose,
  onDone,
}: {
  sale: PosSale;
  onClose: () => void;
  onDone: (updated: PosSale) => void;
}) {
  const toast = useToast();
  const due = Number(sale.dueAmount ?? 0);
  const [amount, setAmount] = useState(due.toFixed(2));
  const [method, setMethod] = useState<PosPaymentMethod>('Cash');
  const [reference, setReference] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  const value = Math.round(Number(amount) * 100) / 100;
  const problem =
    !Number.isFinite(value) || value <= 0
      ? 'Enter the amount received.'
      : value > due + 0.005
        ? `The bill owes only ${money(due)}.`
        : null;

  const submit = async () => {
    if (problem) return;
    setIsSaving(true);
    const updated = await toast.run(
      () =>
        posApi.collectDue(sale.id, {
          payments: [{ method, amount: value, referenceNo: reference.trim() || undefined }],
        }),
      {
        success: `${money(value)} received against ${sale.invoiceNumber || sale.code}.`,
        failure: 'Could not record the payment.',
      },
    );
    setIsSaving(false);
    if (updated) onDone(updated);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-3 backdrop-blur-sm sm:p-6">
      <div
        role="dialog"
        aria-label="Collect due"
        onKeyDown={(event) => {
          if (event.key === 'Escape') onClose();
        }}
        className="flex max-h-[94vh] w-full max-w-md flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-2xl"
      >
        <ModalHeader
          title="Collect due"
          icon={IndianRupee}
          tone="success"
          onClose={onClose}
        />
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-5 text-sm">
          <p className="text-foreground">
            {sale.invoiceNumber || sale.code} &bull; {sale.customerName} owes{' '}
            <strong className="tabular-nums">{money(due)}</strong>.
          </p>
          <Field label="Amount received" required>
            <Affix prefix="₹">
              <input
                autoFocus
                aria-label="Amount received"
                type="number"
                min={0.01}
                step="0.01"
                value={amount}
                onChange={(event) => setAmount(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') void submit();
                }}
                className={`${inputClass} pl-8 font-semibold tabular-nums`}
              />
            </Affix>
          </Field>
          <div>
            <span className={labelTextClass}>Received by</span>
            <Segmented
              ariaLabel="Received by"
              options={TENDERS.map((tender) => ({ value: tender, label: tender }))}
              value={method}
              onChange={setMethod}
            />
          </div>
          {method !== 'Cash' && (
            <Field label="Reference">
              <input
                aria-label="Reference"
                value={reference}
                onChange={(event) => setReference(event.target.value)}
                placeholder={`${method} reference (optional)`}
                className={inputClass}
              />
            </Field>
          )}
          {problem && <Notice tone="danger">{problem}</Notice>}
        </div>
        <ModalFooter>
          <button
            onClick={() => void submit()}
            disabled={Boolean(problem) || isSaving}
            className={buttonClass.primary}
          >
            {isSaving && <Loader2 className="w-4 h-4 animate-spin" />} Record {Number.isFinite(value) ? money(value) : ''}
          </button>
        </ModalFooter>
      </div>
    </div>
  );
}
