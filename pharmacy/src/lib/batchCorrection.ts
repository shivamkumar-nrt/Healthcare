/**
 * Batch corrections: a batch's number, expiry or manufacture date put right
 * through a request another user approves. The batch keeps its id; bills
 * already issued keep the number they were printed with.
 */

export const BATCH_CORRECTION_REASONS = [
  'Typing error at purchase',
  'Supplier corrected the bill',
  'Label on the pack differs',
  'Other',
] as const;
export type BatchCorrectionReason = (typeof BATCH_CORRECTION_REASONS)[number];

export interface BatchCorrection {
  id: string;
  code: string;
  medicineId: string;
  medicineName: string;
  batchId: string;
  oldBatchNo: string;
  oldExpiryDate: string | null;
  oldMfgDate: string | null;
  newBatchNo: string;
  newExpiryDate: string | null;
  newMfgDate: string | null;
  reasonCode: BatchCorrectionReason;
  notes: string | null;
  status: 'Pending' | 'Approved' | 'Rejected';
  requestedByUserId: string;
  requestedAt: string;
  decidedByUserId: string | null;
  decidedAt: string | null;
  selfApproved: boolean;
  rejectionReason: string | null;
}

export interface BatchCorrectionInput {
  batchId: string;
  batchNo?: string;
  expiryDate?: string;
  mfgDate?: string;
  reasonCode: BatchCorrectionReason;
  notes?: string;
  approveNow?: boolean;
}

const day = (value: string | null | undefined) => String(value ?? '').slice(0, 10);

/**
 * What the form sends: only the fields that differ from the batch, or the
 * reason nothing can be sent yet.
 */
export function batchCorrectionPayload(
  batch: { id: string; batchNo: string; expiryDate: string | null },
  form: { batchNo: string; expiryDate: string; mfgDate: string; reasonCode: string; notes: string },
): { ok: true; payload: BatchCorrectionInput } | { ok: false; reason: string } {
  if (!(BATCH_CORRECTION_REASONS as readonly string[]).includes(form.reasonCode)) {
    return { ok: false, reason: 'Choose why the batch is being corrected.' };
  }
  if (form.reasonCode === 'Other' && !form.notes.trim()) {
    return { ok: false, reason: 'Say what happened: a note is needed when the reason is Other.' };
  }
  const batchNo = form.batchNo.trim();
  if (!batchNo) return { ok: false, reason: 'The batch number cannot be empty.' };

  const payload: BatchCorrectionInput = {
    batchId: batch.id,
    reasonCode: form.reasonCode as BatchCorrectionReason,
  };
  if (batchNo !== batch.batchNo) payload.batchNo = batchNo;
  if (form.expiryDate && day(form.expiryDate) !== day(batch.expiryDate)) payload.expiryDate = day(form.expiryDate);
  if (form.mfgDate) payload.mfgDate = day(form.mfgDate);
  if (form.notes.trim()) payload.notes = form.notes.trim();

  if (!payload.batchNo && !payload.expiryDate && !payload.mfgDate) {
    return { ok: false, reason: 'Change the batch number, expiry or manufacture date first.' };
  }
  return { ok: true, payload };
}

/** "B24O5 → B2405 · expiry 30 Jun 2027 → 31 Dec 2027", for the list and the toast. */
export function describeBatchCorrection(
  correction: Pick<
    BatchCorrection,
    'oldBatchNo' | 'newBatchNo' | 'oldExpiryDate' | 'newExpiryDate' | 'oldMfgDate' | 'newMfgDate'
  >,
  formatDate: (value: string | null) => string,
): string[] {
  const parts: string[] = [];
  if (correction.oldBatchNo !== correction.newBatchNo) {
    parts.push(`Batch ${correction.oldBatchNo} → ${correction.newBatchNo}`);
  }
  if (day(correction.oldExpiryDate) !== day(correction.newExpiryDate)) {
    parts.push(`Expiry ${formatDate(correction.oldExpiryDate)} → ${formatDate(correction.newExpiryDate)}`);
  }
  if (day(correction.oldMfgDate) !== day(correction.newMfgDate)) {
    parts.push(`Mfg ${formatDate(correction.oldMfgDate)} → ${formatDate(correction.newMfgDate)}`);
  }
  return parts;
}
