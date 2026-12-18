/**
 * What a movement of a batch was, at a godown: received from a supplier, came
 * back (a carton called back, a pharmacy returning stock), corrected by hand,
 * sent out, written off, or a row that moved nothing here.
 *
 * The server classifies each row from the balance it moved and adds the
 * batch's totals up over every movement (`GET /pharmacy/supply/warehouses/
 * :id/batches/:batchId/history`); the browser only names them.
 */

export type MovementKind = 'received' | 'back' | 'adjusted' | 'sent' | 'writeoff' | 'note';

export const KIND_LABEL: Record<MovementKind, string> = {
  received: 'Received',
  back: 'Came back',
  adjusted: 'Adjusted',
  sent: 'Sent out',
  writeoff: 'Written off',
  note: 'No change here',
};
