'use client';

import React, { useState } from 'react';
import { Loader2, Pencil } from 'lucide-react';
import type { PosPaymentMethod, PosSale } from '@/lib/pharmacyApi';
import { money } from '@/lib/format';
import {
  buttonClass,
  Field,
  inputClass,
  labelTextClass,
  ModalFooter,
  ModalHeader,
  Notice,
  Segmented,
} from '@/components/ui/form';

export interface EditSettlement {
  reason: string;
  refundMethod?: PosPaymentMethod;
  collectMethod?: PosPaymentMethod;
  collectReferenceNo?: string;
}

const TENDERS: PosPaymentMethod[] = ['Cash', 'UPI', 'Card'];
const round2 = (value: number) => Math.round(value * 100) / 100;

interface PosEditSaveModalProps {
  sale: PosSale;
  /** The edited cart's total as the counter prices it. */
  newTotal: number;
  requireReason: boolean;
  /** Whether this role may hand money back (Pharmacy Billing → Refund). */
  canRefund: boolean;
  refundHelp: string;
  /** Null when this customer may leave a due, else what to tell the operator. */
  dueBlock: string | null;
  isSaving: boolean;
  onClose: () => void;
  onConfirm: (settlement: EditSettlement) => void;
}

/**
 * Saving an edited bill: what changes hands, and why it was edited.
 *
 * The bill keeps its invoice number. A higher total is collected now or left
 * owing; a lower one is handed back, which needs the refund permission. The
 * server settles the exact difference (lines already on the bill keep the
 * price they were billed at), so the figure here is the counter's reading of
 * it and the saved bill carries the final one.
 */
export default function PosEditSaveModal({
  sale,
  newTotal,
  requireReason,
  canRefund,
  refundHelp,
  dueBlock,
  isSaving,
  onClose,
  onConfirm,
}: PosEditSaveModalProps) {
  // The stored paid figure already includes any advance the bill drew.
  const paid = Number(sale.paidAmount ?? 0);
  const difference = round2(newTotal - paid);
  const [reason, setReason] = useState('');
  const [collectNow, setCollectNow] = useState(true);
  const [method, setMethod] = useState<PosPaymentMethod>('Cash');
  const [reference, setReference] = useState('');

  const refundBlocked = difference < -0.005 && !canRefund;
  const dueChosenButBlocked = difference > 0.005 && !collectNow && dueBlock !== null;
  const reasonMissing = requireReason && !reason.trim();
  const canSave = !isSaving && !refundBlocked && !dueChosenButBlocked && !reasonMissing;

  const confirm = () => {
    if (!canSave) return;
    onConfirm({
      reason: reason.trim(),
      ...(difference < -0.005 ? { refundMethod: method } : {}),
      ...(difference > 0.005 && collectNow
        ? { collectMethod: method, collectReferenceNo: reference.trim() || undefined }
        : {}),
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-3 backdrop-blur-sm sm:p-6">
      <div
        role="dialog"
        aria-label="Save edited bill"
        onKeyDown={(event) => {
          if (event.key === 'Escape') onClose();
        }}
        className="flex max-h-[94vh] w-full max-w-md flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-2xl"
      >
        <ModalHeader
          title={<>Save changes to {sale.invoiceNumber || sale.code}</>}
          icon={Pencil}
          onClose={onClose}
        />

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-5 text-sm">
          <div className="space-y-1.5 rounded-lg border border-border bg-muted/40 px-3.5 py-3 text-[13px] tabular-nums">
            <Row label="Bill was" value={money(sale.totalAmount)} />
            <Row label="Bill is now" value={money(newTotal)} strong />
            <Row label="Already paid" value={money(paid)} />
            <Row
              label={difference > 0 ? 'To collect' : difference < 0 ? 'To hand back' : 'Difference'}
              value={money(Math.abs(difference))}
              strong
              tone={difference > 0.005 ? 'warning' : difference < -0.005 ? 'danger' : undefined}
            />
          </div>

          {difference > 0.005 && (
            <div className="space-y-2">
              <label className="flex items-center gap-2 text-[13px] font-medium text-foreground">
                <input
                  type="radio"
                  className="h-4 w-4 accent-primary"
                  checked={collectNow}
                  onChange={() => setCollectNow(true)}
                />
                Collect it now
              </label>
              <label className="flex items-center gap-2 text-[13px] font-medium text-foreground">
                <input
                  type="radio"
                  className="h-4 w-4 accent-primary"
                  checked={!collectNow}
                  onChange={() => setCollectNow(false)}
                />
                Leave it owing on the bill
              </label>
              {!collectNow && dueBlock && <Notice tone="danger">{dueBlock}</Notice>}
            </div>
          )}

          {((difference > 0.005 && collectNow) || difference < -0.005) && (
            <div>
              <span className={labelTextClass}>{difference < -0.005 ? 'Hand back by' : 'Collect by'}</span>
              <Segmented
                ariaLabel={difference < -0.005 ? 'Hand back by' : 'Collect by'}
                options={TENDERS.map((tender) => ({ value: tender, label: tender }))}
                value={method}
                onChange={setMethod}
              />
            </div>
          )}
          {difference > 0.005 && collectNow && method !== 'Cash' && (
            <Field label="Reference">
              <input
                value={reference}
                onChange={(event) => setReference(event.target.value)}
                placeholder={`${method} reference (optional)`}
                className={inputClass}
              />
            </Field>
          )}
          {refundBlocked && <Notice tone="danger">{refundHelp}</Notice>}

          <Field label="Why is the bill being changed" required={requireReason}>
            <input
              autoFocus
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') confirm();
              }}
              placeholder="e.g. wrong quantity billed"
              maxLength={500}
              className={inputClass}
            />
          </Field>

          <p className="text-xs leading-relaxed text-muted-foreground">
            The bill keeps its invoice number and the change is recorded in the audit trail. The
            saved bill shows the exact figures.
          </p>
        </div>

        <ModalFooter>
          <button onClick={onClose} className={buttonClass.secondary}>
            Keep editing
          </button>
          <button onClick={confirm} disabled={!canSave} className={buttonClass.primary}>
            {isSaving && <Loader2 className="w-4 h-4 animate-spin" />} Save bill
          </button>
        </ModalFooter>
      </div>
    </div>
  );
}

function Row({
  label,
  value,
  strong,
  tone,
}: {
  label: string;
  value: string;
  strong?: boolean;
  tone?: 'warning' | 'danger';
}) {
  const color =
    tone === 'warning' ? 'text-warning-emphasis' : tone === 'danger' ? 'text-danger-emphasis' : 'text-foreground';
  return (
    <div className="flex justify-between">
      <span className="text-muted-foreground">{label}</span>
      <span className={`${strong ? 'font-semibold' : ''} ${color}`}>{value}</span>
    </div>
  );
}
