'use client';

import React, { useState } from 'react';
import { AlertTriangle, ArrowDown, ArrowUp, ChevronsUpDown, Loader2, Mail, MessageCircle, Send } from 'lucide-react';
import { useToast } from '@/lib/toast';
import { ariaSort, type TableSort } from '@/lib/tableSort';
import { describeSendResult, invoiceNumberOf } from '@/lib/salesDelivery';
import { salesDeliveryApi, type InvoiceChannel } from '@/lib/api/salesDeliveryApi';
import { saleInvoicePdfFile } from '@/lib/invoicePdf';
import type { PosSale } from '@/lib/pharmacyApi';
import { Modal, Notice, Segmented, buttonClass, labelTextClass } from '@/components/ui/form';

/**
 * The pieces the Sales and Delivery & Online screens share: the header card,
 * the figure tiles, a sortable column header, a status chip, the table's
 * loading / error / empty line, and the send-invoice dialog.
 *
 * Kept beside the invoice list rather than in `components/`, because these
 * four screens are their only users; a fifth would be the time to move them.
 */

export function PageHeader({
  icon: Icon,
  title,
  subtitle,
  actions,
}: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  subtitle: React.ReactNode;
  actions?: React.ReactNode;
}) {
  return (
    <div className="glass-panel p-4 rounded-2xl border border-border bg-card flex flex-col md:flex-row md:items-center justify-between gap-4">
      <div className="flex items-center gap-2">
        <span className="p-2 bg-primary rounded-xl text-primary-foreground shadow-lg">
          <Icon className="w-5 h-5" />
        </span>
        <div>
          <h1 className="text-lg font-bold text-foreground">{title}</h1>
          <p className="text-xs text-muted-foreground">{subtitle}</p>
        </div>
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function KpiTile({
  label,
  value,
  tone = 'text-foreground',
  hint,
}: {
  label: string;
  value: React.ReactNode;
  tone?: string;
  hint?: React.ReactNode;
}) {
  return (
    <div className="glass-card p-4 rounded-2xl border border-border bg-card">
      <div className="text-[11px] font-semibold text-muted-foreground">{label}</div>
      <div className={`text-lg font-black mt-1 tabular-nums ${tone}`}>{value}</div>
      {hint && <div className="text-[11px] text-muted-foreground mt-0.5">{hint}</div>}
    </div>
  );
}

/** Tabs across the top of a screen, in the Sales logs style. */
export function TabBar<T extends string>({
  tabs,
  value,
  onChange,
}: {
  tabs: ReadonlyArray<{ value: T; label: string; icon: React.ComponentType<{ className?: string }> }>;
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <div role="tablist" className="flex h-9 items-center gap-1 bg-background p-1 rounded-lg border border-border">
      {tabs.map((tab) => {
        const Icon = tab.icon;
        return (
          <button
            key={tab.value}
            role="tab"
            aria-selected={value === tab.value}
            onClick={() => onChange(tab.value)}
            className={`shrink-0 h-full px-3 rounded-md text-xs font-bold transition-all flex items-center gap-1.5 ${
              value === tab.value
                ? 'bg-primary text-primary-foreground shadow-sm'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            <Icon className="w-4 h-4" /> {tab.label}
          </button>
        );
      })}
    </div>
  );
}

export function SortHeader<Column extends string>({
  column,
  label,
  sort,
  onSort,
  align = 'left',
}: {
  column: Column;
  label: string;
  sort: TableSort<Column>;
  onSort: (column: Column) => void;
  align?: 'left' | 'right';
}) {
  const isActive = sort.column === column;
  const Icon = !isActive ? ChevronsUpDown : sort.direction === 'ASC' ? ArrowUp : ArrowDown;
  return (
    <th aria-sort={ariaSort(sort, column)} className={`py-2.5 px-3 ${align === 'right' ? 'text-right' : 'text-left'}`}>
      <button
        type="button"
        onClick={() => onSort(column)}
        title={`Sort by ${label.toLowerCase()}`}
        className={`inline-flex items-center gap-1 hover:text-foreground transition-colors ${
          isActive ? 'text-foreground' : ''
        }`}
      >
        {label}
        <Icon aria-hidden className={`w-3 h-3 ${isActive ? 'text-primary-emphasis' : 'opacity-40'}`} />
      </button>
    </th>
  );
}

export function StatusChip({ tone, children }: { tone: string; children: React.ReactNode }) {
  return (
    <span className={`inline-block px-2 py-0.5 rounded border text-[11px] font-black whitespace-nowrap ${tone}`}>
      {children}
    </span>
  );
}

/**
 * The one row a table shows instead of rows: loading, the error that stopped
 * it, or why it is empty. An error is never shown as "nothing here".
 */
export function TableStateRow({
  colSpan,
  isLoading,
  error,
  empty,
}: {
  colSpan: number;
  isLoading: boolean;
  error: string | null;
  empty: string;
}) {
  return (
    <tr>
      <td colSpan={colSpan} className="py-14 px-4 text-center text-muted-foreground">
        {isLoading ? (
          <span className="inline-flex items-center gap-2">
            <Loader2 className="w-4 h-4 animate-spin" /> Loading…
          </span>
        ) : error ? (
          <span className="inline-flex items-center gap-2 text-danger-emphasis">
            <AlertTriangle className="w-4 h-4" /> {error}
          </span>
        ) : (
          empty
        )}
      </td>
    </tr>
  );
}

/** The message from a failed read, for the error row. */
export function errorText(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

type ChannelChoice = 'auto' | InvoiceChannel;

const CHANNEL_OPTIONS: ReadonlyArray<{ value: ChannelChoice; label: string }> = [
  { value: 'auto', label: 'Any channel' },
  { value: 'whatsapp', label: 'WhatsApp only' },
  { value: 'email', label: 'Email only' },
];

/**
 * Sends a bill to its customer. The server decides the recipient from the
 * patient record and never tries a channel the patient has not consented to;
 * the answer says which channel was used or why none was.
 */
export function SendInvoiceModal({ sale, onClose }: { sale: PosSale; onClose: () => void }) {
  const toast = useToast();
  const [choice, setChoice] = useState<ChannelChoice>('auto');
  const [isSending, setIsSending] = useState(false);
  const [outcome, setOutcome] = useState<{ sent: boolean; text: string } | null>(null);

  const send = async () => {
    setIsSending(true);
    try {
      // The bill as the counter prints it, for the e-mail to carry. WhatsApp
      // goes as text, so a WhatsApp-only send skips drawing it; if drawing
      // fails, the message still goes, without the attachment.
      const pdf =
        choice === 'whatsapp'
          ? undefined
          : await saleInvoicePdfFile({ saleId: sale.id, fileName: invoiceNumberOf(sale).replace(/[^A-Za-z0-9._-]+/g, '-') }).catch(
              () => undefined,
            );
      const result = await salesDeliveryApi.sendInvoice(sale.id, choice === 'auto' ? undefined : [choice], pdf);
      const text = describeSendResult(result);
      setOutcome({ sent: Boolean(result?.sentChannel), text });
      if (result?.sentChannel) toast.success(text);
    } catch (error) {
      setOutcome({ sent: false, text: errorText(error, 'The invoice could not be sent.') });
    } finally {
      setIsSending(false);
    }
  };

  return (
    <Modal
      title={`Send ${invoiceNumberOf(sale)}`}
      description={`${sale.customerName}${sale.customerMobile ? ` • ${sale.customerMobile}` : ''}`}
      icon={Send}
      size="sm"
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} className={buttonClass.secondary}>
            Close
          </button>
          <button type="button" onClick={() => void send()} disabled={isSending} className={buttonClass.primary}>
            {isSending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
            Send
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <div>
          <span className={labelTextClass}>Send on</span>
          <Segmented ariaLabel="Send on" options={CHANNEL_OPTIONS} value={choice} onChange={setChoice} />
        </div>
        <Notice tone="muted" icon={choice === 'email' ? Mail : MessageCircle}>
          Sent to the number and email on the patient record, the patient&apos;s preferred channel
          first. A walk-in bill goes on WhatsApp to the mobile typed at billing. A channel the
          patient has not consented to is skipped, and the answer says so.
        </Notice>
        {outcome && <Notice tone={outcome.sent ? 'success' : 'warning'}>{outcome.text}</Notice>}
      </div>
    </Modal>
  );
}
