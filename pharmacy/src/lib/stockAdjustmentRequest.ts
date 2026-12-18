/**
 * Stock adjustment requests: a hand correction to one batch, with a coded
 * reason, that moves stock only once a stock manager approves it.
 */

/** The same coded list a stock-take variance uses, so the two aggregate. */
export const ADJUSTMENT_REASONS = [
  'Damage',
  'Breakage',
  'Sampling',
  'Counting Error',
  'Theft',
  'Expiry',
  'Other',
] as const;
export type AdjustmentReason = (typeof ADJUSTMENT_REASONS)[number];

export type AdjustmentRequestStatus = 'Pending' | 'Approved' | 'Rejected';

export interface StockAdjustmentRequest {
  id: string;
  code: string;
  medicineId: string;
  medicineName: string;
  batchId: string;
  batchNo: string;
  direction: 'increase' | 'decrease';
  quantity: number;
  reasonCode: AdjustmentReason;
  notes: string | null;
  status: AdjustmentRequestStatus;
  requestedByUserId: string;
  requestedAt: string;
  decidedByUserId: string | null;
  decidedAt: string | null;
  selfApproved: boolean;
  rejectionReason: string | null;
  warehouseId: string | null;
  pharmacyId: string | null;
  medicine?: { salesUnitLabel?: string | null } | null;
}

export interface StockAdjustmentRequestInput {
  medicineId: string;
  batchId: string;
  direction: 'increase' | 'decrease';
  quantity: number;
  reasonCode: AdjustmentReason;
  notes?: string;
  warehouseId?: string;
  pharmacyId?: string;
  /** Post it now: only for a pharmacy whose one stock manager is the caller. */
  approveNow?: boolean;
}

/** Why the reason cannot be sent yet, or null. "Other" needs a note. */
export function adjustmentReasonError(reasonCode: string, notes: string): string | null {
  if (!(ADJUSTMENT_REASONS as readonly string[]).includes(reasonCode)) return 'Choose a reason.';
  if (reasonCode === 'Other' && !notes.trim()) return 'Say what happened: a note is needed when the reason is Other.';
  return null;
}

/** What the operator is told once the request is saved. */
export function adjustmentSavedMessage(saved: Pick<StockAdjustmentRequest, 'code' | 'status'>): string {
  return saved.status === 'Approved'
    ? `Stock adjusted (${saved.code}).`
    : `${saved.code} sent for approval. Stock changes once a stock manager approves it.`;
}

/**
 * Whether this user may approve the request, and if not, why. The requester
 * cannot approve their own unless nobody else holds Manage stock.
 */
export function approveBlock(
  request: Pick<StockAdjustmentRequest, 'requestedByUserId' | 'status'>,
  viewer: { userId: string | null | undefined; canStock: boolean; selfApproval: boolean },
): string | null {
  if (request.status !== 'Pending') return `Already ${request.status.toLowerCase()}.`;
  if (!viewer.canStock) return 'Approving needs Pharmacy Inventory → Manage stock.';
  if (request.requestedByUserId === viewer.userId && !viewer.selfApproval) {
    return 'You raised this one; another stock manager has to approve it.';
  }
  return null;
}
