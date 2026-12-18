/**
 * What a debit note (purchase return) shows as its status.
 *
 * The stored status says "Sent" for a note raised against the supplier, which
 * reads as though something was posted to them; nothing is. The screens show
 * what the note means for the money instead: still to recover, part
 * recovered, fully settled, or cancelled. An old Draft reads as Open.
 */
export type DebitNoteStatusLabel = 'Open' | 'Partly recovered' | 'Settled' | 'Cancelled';

export function debitNoteStatusLabel(row: {
  status: string;
  totalAmount: unknown;
  settledAmount: unknown;
}): DebitNoteStatusLabel {
  if (row.status === 'Cancelled') return 'Cancelled';
  const total = Number(row.totalAmount) || 0;
  const settled = Number(row.settledAmount) || 0;
  if (row.status === 'Settled' || (total > 0 && settled >= total)) return 'Settled';
  return settled > 0 ? 'Partly recovered' : 'Open';
}

/** The status filter's choices, by stored value, in the words the screens use. */
export const DEBIT_NOTE_STATUS_FILTER: ReadonlyArray<{ value: string; label: string }> = [
  { value: 'Sent', label: 'Open / partly recovered' },
  { value: 'Settled', label: 'Settled' },
  { value: 'Cancelled', label: 'Cancelled' },
];
