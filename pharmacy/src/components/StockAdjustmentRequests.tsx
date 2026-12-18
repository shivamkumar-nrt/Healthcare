'use client';

import React, { useCallback, useState } from 'react';
import { Check, Loader2, X } from 'lucide-react';
import { inventoryApi, returnsApi } from '@/lib/pharmacyApi';
import { count, formatDateTime } from '@/lib/format';
import { useLoadEffect } from '@/lib/useLoadEffect';
import { useToast } from '@/lib/toast';
import {
  ADJUSTMENT_REASONS,
  approveBlock,
  type AdjustmentReason,
  type StockAdjustmentRequest,
} from '@/lib/stockAdjustmentRequest';
import { Field, Modal, SelectBox, buttonClass, smallButtonClass, textareaClass } from '@/components/ui/form';

/**
 * Whether the caller approves their own adjustments: true only when nobody
 * else holds Manage stock (a one-person pharmacy). Same rule as write-offs.
 */
export function useAdjustmentSelfApproval(): boolean {
  const [selfApproval, setSelfApproval] = useState(false);
  const load = useCallback(async () => {
    setSelfApproval((await returnsApi.writeOffApprovalRule()).selfApproval);
  }, []);
  useLoadEffect(load, [load]);
  return selfApproval;
}

/** The coded reason and the note an adjustment request carries. */
export function AdjustmentReasonFields({
  reasonCode,
  onReasonCode,
  notes,
  onNotes,
}: {
  reasonCode: AdjustmentReason;
  onReasonCode: (next: AdjustmentReason) => void;
  notes: string;
  onNotes: (next: string) => void;
}) {
  return (
    <>
      <Field label="Reason" required>
        <SelectBox value={reasonCode} onChange={(next) => onReasonCode(next as AdjustmentReason)} aria-label="Reason">
          {ADJUSTMENT_REASONS.map((reason) => (
            <option key={reason} value={reason}>
              {reason}
            </option>
          ))}
        </SelectBox>
      </Field>
      <Field label="Note" required={reasonCode === 'Other'} hint="What happened, for whoever approves it.">
        <textarea
          rows={2}
          maxLength={500}
          value={notes}
          onChange={(event) => onNotes(event.target.value)}
          placeholder={reasonCode === 'Other' ? 'Required when the reason is Other' : 'Optional'}
          className={textareaClass}
        />
      </Field>
    </>
  );
}

/**
 * Adjustments waiting for a decision. A stock manager approves (stock moves
 * then) or refuses; the requester may withdraw their own.
 */
export function PendingAdjustments({
  refreshKey,
  userId,
  canStock,
  onDecided,
}: {
  /** Changes when a request is raised elsewhere on the page. */
  refreshKey: number;
  userId: string | null | undefined;
  canStock: boolean;
  onDecided: () => void;
}) {
  const toast = useToast();
  const selfApproval = useAdjustmentSelfApproval();
  const [rows, setRows] = useState<StockAdjustmentRequest[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [refusing, setRefusing] = useState<StockAdjustmentRequest | null>(null);

  const load = useCallback(async () => {
    setRows(await inventoryApi.listAdjustmentRequests({ status: 'Pending' }));
    // refreshKey is a trigger, not an input.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshKey]);
  useLoadEffect(load, [load]);

  const decide = async (request: StockAdjustmentRequest, approve: boolean, reason?: string) => {
    setBusyId(request.id);
    const done = await toast.run(() => inventoryApi.decideAdjustmentRequest(request.id, { approve, reason }), {
      success: approve ? `${request.code} approved. Stock adjusted.` : `${request.code} refused. No stock moved.`,
      failure: 'Could not record the decision.',
    });
    setBusyId(null);
    if (!done) return;
    setRefusing(null);
    await load();
    onDecided();
  };

  if (rows.length === 0) return null;

  return (
    <div className="rounded-2xl border border-warning/40 bg-warning/5 p-4 space-y-3">
      <div className="text-sm font-semibold text-warning-emphasis">
        {count(rows.length)} adjustment{rows.length === 1 ? '' : 's'} waiting for approval
        <span className="ml-2 font-normal text-muted-foreground">Stock does not change until approved.</span>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-[13px]">
          <thead>
            <tr className="border-b border-border text-xs font-medium text-muted-foreground">
              <th className="py-2 px-2">Request</th>
              <th className="py-2 px-2">Item / batch</th>
              <th className="py-2 px-2 text-right">Change</th>
              <th className="py-2 px-2">Reason</th>
              <th className="py-2 px-2">Raised</th>
              <th className="py-2 px-2 text-right">Decision</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {rows.map((row) => {
              const mine = row.requestedByUserId === userId;
              const blocked = approveBlock(row, { userId, canStock, selfApproval });
              const unit = row.medicine?.salesUnitLabel ?? '';
              return (
                <tr key={row.id}>
                  <td className="py-2 px-2 font-semibold tabular-nums">{row.code}</td>
                  <td className="py-2 px-2">
                    <div className="font-semibold">{row.medicineName}</div>
                    <div className="text-xs text-muted-foreground">Batch {row.batchNo}</div>
                  </td>
                  <td
                    className={`py-2 px-2 text-right font-bold tabular-nums ${
                      row.direction === 'increase' ? 'text-success-emphasis' : 'text-danger-emphasis'
                    }`}
                  >
                    {row.direction === 'increase' ? '+' : '−'}
                    {count(row.quantity)} {unit}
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
                      {(canStock || mine) && (
                        <button
                          type="button"
                          disabled={busyId === row.id || !canStock}
                          onClick={() => setRefusing(row)}
                          title={!canStock ? 'Refusing needs Pharmacy Inventory → Manage stock.' : undefined}
                          className={smallButtonClass.secondary}
                        >
                          <X className="h-3.5 w-3.5" />
                          {mine ? 'Withdraw' : 'Refuse'}
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={busyId === row.id || Boolean(blocked)}
                        title={blocked ?? undefined}
                        onClick={() => void decide(row, true)}
                        className={smallButtonClass.primary}
                      >
                        {busyId === row.id ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Check className="h-3.5 w-3.5" />
                        )}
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
      {refusing && (
        <RefuseAdjustmentModal
          request={refusing}
          mine={refusing.requestedByUserId === userId}
          busy={busyId === refusing.id}
          onClose={() => setRefusing(null)}
          onRefuse={(reason) => void decide(refusing, false, reason)}
        />
      )}
    </div>
  );
}

function RefuseAdjustmentModal({
  request,
  mine,
  busy,
  onClose,
  onRefuse,
}: {
  request: StockAdjustmentRequest;
  mine: boolean;
  busy: boolean;
  onClose: () => void;
  onRefuse: (reason: string) => void;
}) {
  const [reason, setReason] = useState('');
  return (
    <Modal
      title={`${mine ? 'Withdraw' : 'Refuse'} ${request.code}`}
      description={`${request.medicineName} · batch ${request.batchNo}. No stock moves.`}
      icon={X}
      size="sm"
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} className={buttonClass.ghost}>
            Back
          </button>
          <button type="button" disabled={busy} onClick={() => onRefuse(reason.trim())} className={buttonClass.danger}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <X className="h-4 w-4" />}
            {mine ? 'Withdraw' : 'Refuse'}
          </button>
        </>
      }
    >
      <Field label="Why?" hint="Optional, but it is what the requester reads.">
        <textarea
          autoFocus
          rows={3}
          maxLength={500}
          value={reason}
          onChange={(event) => setReason(event.target.value)}
          className={textareaClass}
        />
      </Field>
    </Modal>
  );
}
