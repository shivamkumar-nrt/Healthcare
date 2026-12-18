'use client';

import React from 'react';
import { Download, ListTree } from 'lucide-react';
import { Modal, buttonClass } from '@/components/ui/form';
import { toCsv } from '@/lib/accountsBooks';
import type { Voucher } from '@/lib/api/accountsApi';
import { formatDate, money } from '@/lib/format';
import { downloadCsv } from './AccountsParts';

/**
 * What the Accounts lists share now that they are DataTables: the heading a
 * Panel used to give a list, the CSV button for the list's toolbar, and the
 * voucher's ledger lines - once a row that opened under the voucher, now a
 * dialog, since the shared table has no expanding rows.
 */

/** A list's title and one-line hint, above its toolbar. */
export function SectionTitle({ title, hint }: { title: React.ReactNode; hint?: React.ReactNode }) {
  return (
    <div>
      <h3 className="font-bold text-foreground text-sm">{title}</h3>
      {hint && <p className="text-[11px] text-muted-foreground mt-0.5">{hint}</p>}
    </div>
  );
}

/** The CSV of a list, for the right-hand end of its toolbar. */
export function CsvButton({
  name,
  rows,
  columns,
}: {
  name: string;
  rows: ReadonlyArray<object>;
  columns?: ReadonlyArray<{ key: string; label: string }>;
}) {
  return (
    <button
      type="button"
      onClick={() => downloadCsv(name, toCsv(rows, columns))}
      disabled={rows.length === 0}
      className={buttonClass.secondary}
    >
      <Download className="h-4 w-4" /> CSV
    </button>
  );
}

/** One voucher's ledger lines, with its narration and any cancel / verify note. */
export function VoucherLinesModal({
  voucher,
  lineNarration = false,
  onClose,
}: {
  voucher: Voucher;
  /** Each line's own narration as a column (the registers show it). */
  lineNarration?: boolean;
  onClose: () => void;
}) {
  return (
    <Modal
      title={`${voucher.voucherNo ?? 'Draft'} — ${voucher.voucherType}`}
      description={`${formatDate(voucher.voucherDate)} · ${money(voucher.totalDebit)}`}
      icon={ListTree}
      size="lg"
      onClose={onClose}
    >
      <div className="space-y-2 text-xs">
        {voucher.narration && <p className="text-muted-foreground">{voucher.narration}</p>}
        {voucher.cancelReason && <p className="text-danger-emphasis">Cancelled: {voucher.cancelReason}</p>}
        <table className="w-full tabular-nums">
          <tbody className="divide-y divide-border">
            {voucher.lines.map((line) => (
              <tr key={line.id}>
                <td className="py-1.5 pr-3">{line.ledgerName ?? '—'}</td>
                <td className="py-1.5 pr-3 text-muted-foreground">{line.ledgerGroup ?? ''}</td>
                {lineNarration && <td className="py-1.5 pr-3 text-muted-foreground">{line.narration ?? ''}</td>}
                <td className="py-1.5 pr-3 text-right text-success-emphasis">
                  {line.debit ? `${money(line.debit)} Dr` : ''}
                </td>
                <td className="py-1.5 text-right text-warning-emphasis">
                  {line.credit ? `${money(line.credit)} Cr` : ''}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {voucher.verificationNotes && (
          <p className="text-muted-foreground">Verified: {voucher.verificationNotes}</p>
        )}
      </div>
    </Modal>
  );
}
