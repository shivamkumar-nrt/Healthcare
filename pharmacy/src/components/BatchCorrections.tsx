'use client';

import React, { useCallback, useId, useState } from 'react';
import { Check, Loader2, PencilLine, X } from 'lucide-react';
import { inventoryApi } from '@/lib/pharmacyApi';
import { count, formatDate, formatDateTime } from '@/lib/format';
import { useLoadEffect } from '@/lib/useLoadEffect';
import { useToast } from '@/lib/toast';
import {
  BATCH_CORRECTION_REASONS,
  batchCorrectionPayload,
  describeBatchCorrection,
  type BatchCorrection,
} from '@/lib/batchCorrection';
import { Field, Modal, Notice, SelectBox, buttonClass, inputClass, smallButtonClass, textareaClass } from '@/components/ui/form';

/** True when nobody else may change batches: the caller approves their own. */
function useBatchSelfApproval(): boolean {
  const [selfApproval, setSelfApproval] = useState(false);
  const load = useCallback(async () => {
    setSelfApproval((await inventoryApi.batchCorrectionRule()).selfApproval);
  }, []);
  useLoadEffect(load, [load]);
  return selfApproval;
}

const shownDate = (value: string | null) => (value ? formatDate(value) : 'none');

/**
 * Correct one batch's number, expiry or manufacture date. The batch keeps its
 * stock and history; bills already printed keep the old number.
 */
export function BatchCorrectionModal({
  batch,
  onClose,
  onSaved,
}: {
  batch: { id: string; medicineName: string; batchNo: string; expiryDate: string | null };
  onClose: () => void;
  onSaved: () => void;
}) {
  const toast = useToast();
  const formId = useId();
  const selfApproval = useBatchSelfApproval();
  const [batchNo, setBatchNo] = useState(batch.batchNo);
  const [expiryDate, setExpiryDate] = useState(String(batch.expiryDate ?? '').slice(0, 10));
  const [mfgDate, setMfgDate] = useState('');
  const [reasonCode, setReasonCode] = useState<string>(BATCH_CORRECTION_REASONS[0]);
  const [notes, setNotes] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    const built = batchCorrectionPayload(batch, { batchNo, expiryDate, mfgDate, reasonCode, notes });
    if (!built.ok) {
      toast.error(built.reason);
      return;
    }
    setIsSaving(true);
    const saved = await toast.run(
      () => inventoryApi.requestBatchCorrection({ ...built.payload, ...(selfApproval ? { approveNow: true } : {}) }),
      {
        success: (result) =>
          result.status === 'Approved'
            ? `Batch corrected (${result.code}).`
            : `${result.code} sent for approval. The batch changes once another user approves it.`,
        failure: 'Could not save the correction.',
      },
    );
    setIsSaving(false);
    if (saved) onSaved();
  };

  return (
    <Modal
      title="Correct batch"
      description={`${batch.medicineName} · batch ${batch.batchNo}`}
      icon={PencilLine}
      size="sm"
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} className={buttonClass.ghost}>
            Cancel
          </button>
          <button type="submit" form={formId} disabled={isSaving} className={buttonClass.primary}>
            {isSaving && <Loader2 className="h-4 w-4 animate-spin" />}
            {selfApproval ? 'Correct batch' : 'Send for approval'}
          </button>
        </>
      }
    >
      <form id={formId} onSubmit={submit} className="space-y-4">
        <Notice tone="info">
          The batch keeps its stock and history. Bills already printed keep the old number.
          {selfApproval ? '' : ' Another user who may change batches has to approve the correction.'}
        </Notice>
        <Field label="Batch number" required>
          <input
            required
            maxLength={120}
            value={batchNo}
            onChange={(event) => setBatchNo(event.target.value)}
            className={`${inputClass} font-semibold tabular-nums`}
          />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Expiry">
            <input
              type="date"
              value={expiryDate}
              onChange={(event) => setExpiryDate(event.target.value)}
              className={`${inputClass} tabular-nums`}
            />
          </Field>
          <Field label="Manufactured" hint="Leave empty to keep it.">
            <input
              type="date"
              value={mfgDate}
              onChange={(event) => setMfgDate(event.target.value)}
              className={`${inputClass} tabular-nums`}
            />
          </Field>
        </div>
        <Field label="Reason" required>
          <SelectBox value={reasonCode} onChange={setReasonCode} aria-label="Reason">
            {BATCH_CORRECTION_REASONS.map((reason) => (
              <option key={reason} value={reason}>
                {reason}
              </option>
            ))}
          </SelectBox>
        </Field>
        <Field label="Note" required={reasonCode === 'Other'}>
          <textarea
            rows={2}
            maxLength={500}
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            placeholder={reasonCode === 'Other' ? 'Required when the reason is Other' : 'Optional'}
            className={textareaClass}
          />
        </Field>
      </form>
    </Modal>
  );
}

/**
 * Batch corrections waiting for a decision. A user who may change batches
 * approves (the batch changes then) or refuses; the requester may withdraw.
 */
export function PendingBatchCorrections({
  refreshKey,
  userId,
  canCorrect,
  onDecided,
}: {
  refreshKey: number;
  userId: string | null | undefined;
  canCorrect: boolean;
  onDecided: () => void;
}) {
  const toast = useToast();
  const selfApproval = useBatchSelfApproval();
  const [rows, setRows] = useState<BatchCorrection[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setRows(await inventoryApi.listBatchCorrections({ status: 'Pending' }));
    // refreshKey is a trigger, not an input.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshKey]);
  useLoadEffect(load, [load]);

  const decide = async (row: BatchCorrection, approve: boolean) => {
    const reason = approve ? undefined : (window.prompt(`Why refuse ${row.code}? (optional)`) ?? null);
    if (reason === null) return;
    setBusyId(row.id);
    const done = await toast.run(
      () => inventoryApi.decideBatchCorrection(row.id, { approve, ...(reason ? { reason } : {}) }),
      {
        success: approve ? `${row.code} approved. Batch corrected.` : `${row.code} refused. Nothing changed.`,
        failure: 'Could not record the decision.',
      },
    );
    setBusyId(null);
    if (!done) return;
    await load();
    onDecided();
  };

  if (rows.length === 0) return null;

  return (
    <div className="rounded-2xl border border-warning/40 bg-warning/5 p-4 space-y-3">
      <div className="text-sm font-semibold text-warning-emphasis">
        {count(rows.length)} batch correction{rows.length === 1 ? '' : 's'} waiting for approval
        <span className="ml-2 font-normal text-muted-foreground">The batch does not change until approved.</span>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-[13px]">
          <thead>
            <tr className="border-b border-border text-xs font-medium text-muted-foreground">
              <th className="py-2 px-2">Request</th>
              <th className="py-2 px-2">Item</th>
              <th className="py-2 px-2">Change</th>
              <th className="py-2 px-2">Reason</th>
              <th className="py-2 px-2">Raised</th>
              <th className="py-2 px-2 text-right">Decision</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {rows.map((row) => {
              const mine = row.requestedByUserId === userId;
              const blocked = !canCorrect
                ? 'Approving needs Pharmacy → Pharmacy Batches → Update.'
                : mine && !selfApproval
                  ? 'You asked for this one; another user who may change batches has to approve it.'
                  : null;
              return (
                <tr key={row.id}>
                  <td className="py-2 px-2 font-semibold tabular-nums">{row.code}</td>
                  <td className="py-2 px-2 font-semibold">{row.medicineName}</td>
                  <td className="py-2 px-2 tabular-nums">
                    {describeBatchCorrection(row, shownDate).map((part) => (
                      <div key={part}>{part}</div>
                    ))}
                  </td>
                  <td className="py-2 px-2">
                    <div className="font-medium">{row.reasonCode}</div>
                    {row.notes && <div className="text-xs text-muted-foreground">{row.notes}</div>}
                  </td>
                  <td className="py-2 px-2 text-xs text-muted-foreground">
                    {formatDateTime(row.requestedAt)}
                    {mine ? ' · by you' : ''}
                  </td>
                  <td className="py-2 px-2">
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        disabled={busyId === row.id || !canCorrect}
                        onClick={() => void decide(row, false)}
                        className={smallButtonClass.secondary}
                      >
                        <X className="h-3.5 w-3.5" />
                        {mine ? 'Withdraw' : 'Refuse'}
                      </button>
                      <button
                        type="button"
                        disabled={busyId === row.id || Boolean(blocked)}
                        title={blocked ?? undefined}
                        onClick={() => void decide(row, true)}
                        className={smallButtonClass.primary}
                      >
                        {busyId === row.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
                        Approve
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
