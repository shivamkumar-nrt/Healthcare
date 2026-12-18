'use client';

import React, { useCallback, useState } from 'react';
import { Ban, History, IndianRupee, Loader2, Pencil, Printer, RefreshCw, RotateCcw, RotateCw } from 'lucide-react';
import { posApi, PosSale } from '@/lib/pharmacyApi';
import { money, todayIso } from '@/lib/format';
import { useLoadEffect } from '@/lib/useLoadEffect';
import { billCancelBlock, billEditBlock } from '@/lib/posCounter';

/** Bills shown: enough to find the one the customer is holding up. */
const RECENT_LIMIT = 30;
/** Bills in the billing screen's side card; F6 opens the full list. */
const COMPACT_LIMIT = 5;

interface PosRecentActivityProps {
  pharmacyId?: string;
  /** Bumped by the counter after anything that changes today's bills. */
  refreshKey: number;
  /** Whether this role may edit a bill that is already paid. */
  canEditPaid: boolean;
  /** What to tell a role that may not. */
  paidEditHelp: string;
  canReturn: boolean;
  /** Whether this role may cancel a bill (Pharmacy Billing → Refund). */
  canCancel?: boolean;
  onReprint: (sale: PosSale) => void;
  onEdit: (sale: PosSale) => void;
  onReturn: (sale: PosSale) => void;
  onCollect: (sale: PosSale) => void;
  /** Opens the cancel confirmation; absent, no Cancel action is shown. */
  onCancel?: (sale: PosSale) => void;
  /** Told why an action is not available, when it is pressed anyway. */
  onBlocked: (reason: string) => void;
  /** The billing screen's side card: the last few bills, one per row. */
  compact?: boolean;
  /** Compact only: open the full list (F6). */
  onOpenAll?: () => void;
}

/**
 * Today's bills at this counter, newest first (F6).
 *
 * The counter's most common "go back" jobs start here — reprint for a customer
 * who lost the slip, correct a bill just made, take a return, or collect what
 * a customer left owing — so each bill carries those actions, and each says
 * why when it is not available rather than failing at the server.
 */
export default function PosRecentActivity({
  pharmacyId,
  refreshKey,
  canEditPaid,
  paidEditHelp,
  canReturn,
  canCancel = false,
  onReprint,
  onEdit,
  onReturn,
  onCollect,
  onCancel,
  onBlocked,
  compact = false,
  onOpenAll,
}: PosRecentActivityProps) {
  const [sales, setSales] = useState<PosSale[] | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const load = useCallback(async () => {
    setIsLoading(true);
    const today = todayIso();
    setSales(
      await posApi.listSales({
        dateFrom: today,
        dateTo: today,
        limit: compact ? COMPACT_LIMIT : RECENT_LIMIT,
        ...(pharmacyId ? { pharmacyId } : {}),
      }),
    );
    setIsLoading(false);
  }, [pharmacyId, compact]);

  // refreshKey is the counter's "today's bills changed" signal.
  useLoadEffect(load, [load, refreshKey]);

  if (compact) {
    return (
      <section
        aria-label="Recent activity"
        className="bg-card p-3.5 rounded-xl border border-border space-y-2 text-xs"
      >
        <div className="flex justify-between items-center font-bold text-slate-700">
          <button
            type="button"
            onClick={onOpenAll}
            title="Open all of today's bills (F6)"
            className="text-xs font-bold hover:underline"
          >
            Recent activity (F6)
          </button>
          <button
            type="button"
            onClick={() => void load()}
            aria-label="Refresh recent activity"
            className="p-0.5 text-slate-400 hover:text-slate-700"
          >
            {isLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RotateCw className="w-3.5 h-3.5" />}
          </button>
        </div>

        {sales === null ? (
          <p className="py-3 text-center text-muted-foreground">Loading today&apos;s bills…</p>
        ) : sales.length === 0 ? (
          <p className="py-3 text-center text-muted-foreground">No bills yet today.</p>
        ) : (
          <ul className="space-y-2">
            {sales.map((sale) => {
              const editBlock = billEditBlock(sale, { canEditPaid, paidHelp: paidEditHelp });
              const due = Number(sale.dueAmount ?? 0);
              const time = new Date(sale.createdAt).toLocaleTimeString('en-IN', {
                hour: 'numeric',
                minute: '2-digit',
              });
              return (
                <li key={sale.id} className="p-2 bg-slate-50 border border-slate-200 rounded-lg space-y-1">
                  <div className="flex justify-between gap-2 font-mono font-bold text-slate-900">
                    <span className="truncate">{sale.invoiceNumber || sale.code}</span>
                    <span className="text-emerald-600 tabular-nums shrink-0">{money(sale.totalAmount)}</span>
                  </div>
                  <div className="text-[10px] text-slate-500 truncate">
                    {time} &bull; {sale.paymentStatus === 'Paid' ? 'Paid' : `Due ${money(due)}`}
                    {sale.customerName ? ` • ${sale.customerName}` : ''}
                    {sale.cancelledAt ? ' • Cancelled' : sale.hasCreditNotes ? ' • Returned' : ''}
                  </div>
                  <div className="flex flex-wrap gap-1 pt-1 border-t border-slate-200 text-[10px] font-semibold">
                    <CompactAction label="Reprint" onClick={() => onReprint(sale)} />
                    {!sale.cancelledAt && (canEditPaid || sale.paymentStatus !== 'Paid') && (
                      <CompactAction
                        label="Edit"
                        onClick={() => onEdit(sale)}
                        disabledReason={editBlock}
                        onBlocked={onBlocked}
                      />
                    )}
                    {canReturn && !sale.cancelledAt && <CompactAction label="Return" onClick={() => onReturn(sale)} />}
                    {due > 0 && !sale.cancelledAt && <CompactAction label="Collect" onClick={() => onCollect(sale)} />}
                    {onCancel && canCancel && !sale.cancelledAt && (
                      <CompactAction
                        label="Cancel"
                        onClick={() => onCancel(sale)}
                        disabledReason={billCancelBlock(sale, { canCancel })}
                        onBlocked={onBlocked}
                      />
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    );
  }

  return (
    <section
      id="pos-recent-activity"
      aria-label="Recent activity"
      // Focusable itself, so F6 has somewhere to land while today's bills are
      // still loading and no action button exists yet.
      tabIndex={-1}
      className="glass-panel p-4 rounded-2xl border border-border bg-card text-xs space-y-3"
    >
      <div className="flex items-center justify-between border-b border-border pb-1">
        <span className="font-bold text-muted-foreground text-[11px] flex items-center gap-1.5">
          <History className="w-3.5 h-3.5" /> Today&apos;s bills at this counter
        </span>
        <button
          onClick={() => void load()}
          aria-label="Refresh recent activity"
          className="p-1 text-muted-foreground hover:text-foreground"
        >
          {isLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
        </button>
      </div>

      {sales === null ? (
        <p className="py-4 text-center text-muted-foreground">Loading today&apos;s bills…</p>
      ) : sales.length === 0 ? (
        <p className="py-4 text-center text-muted-foreground">No bills yet today.</p>
      ) : (
        <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3">
          {sales.map((sale, index) => {
            const editBlock = billEditBlock(sale, { canEditPaid, paidHelp: paidEditHelp });
            const due = Number(sale.dueAmount ?? 0);
            const time = new Date(sale.createdAt).toLocaleTimeString('en-IN', {
              hour: 'numeric',
              minute: '2-digit',
            });
            return (
              <li key={sale.id} className="p-2 bg-background rounded-lg border border-border">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-bold text-foreground tabular-nums truncate">
                      {sale.invoiceNumber || sale.code}
                    </div>
                    <div className="text-[11px] text-muted-foreground truncate">
                      {time} &bull; {sale.customerName || 'Walk-in customer'}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="font-black tabular-nums text-foreground">{money(sale.totalAmount)}</div>
                    <StatusChip status={sale.paymentStatus} due={due} />
                  </div>
                </div>
                <div className="mt-1.5 flex flex-wrap items-center gap-1">
                  {sale.cancelledAt ? (
                    <Chip tone="danger">Cancelled</Chip>
                  ) : (
                    sale.hasCreditNotes && <Chip tone="info">Returned</Chip>
                  )}
                  {(sale.editCount ?? 0) > 0 && <Chip tone="muted">Edited</Chip>}
                  <span className="flex-1" />
                  <ActionButton
                    label="Reprint"
                    onClick={() => onReprint(sale)}
                    icon={<Printer className="w-3 h-3" />}
                    dataFirst={index === 0}
                  />
                  {/* A paid bill is only editable with Pharmacy Billing → Refund
                      (the adjust route checks it), so a role without it never sees Edit there. */}
                  {!sale.cancelledAt && (canEditPaid || sale.paymentStatus !== 'Paid') && (
                    <ActionButton
                      label="Edit"
                      onClick={() => onEdit(sale)}
                      icon={<Pencil className="w-3 h-3" />}
                      disabledReason={editBlock}
                      onBlocked={onBlocked}
                    />
                  )}
                  {canReturn && !sale.cancelledAt && (
                    <ActionButton
                      label="Return"
                      onClick={() => onReturn(sale)}
                      icon={<RotateCcw className="w-3 h-3" />}
                    />
                  )}
                  {onCancel && canCancel && !sale.cancelledAt && (
                    <ActionButton
                      label="Cancel"
                      onClick={() => onCancel(sale)}
                      icon={<Ban className="w-3 h-3" />}
                      disabledReason={billCancelBlock(sale, { canCancel })}
                      onBlocked={onBlocked}
                    />
                  )}
                  {due > 0 && !sale.cancelledAt && (
                    <ActionButton
                      label="Collect"
                      onClick={() => onCollect(sale)}
                      icon={<IndianRupee className="w-3 h-3" />}
                      tone="success"
                    />
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function CompactAction({
  label,
  onClick,
  disabledReason = null,
  onBlocked,
}: {
  label: string;
  onClick: () => void;
  disabledReason?: string | null;
  onBlocked?: (reason: string) => void;
}) {
  // Pressable while blocked, and says why — the same rule as ActionButton.
  return (
    <button
      type="button"
      onClick={() => (disabledReason ? onBlocked?.(disabledReason) : onClick())}
      aria-disabled={Boolean(disabledReason)}
      title={disabledReason ?? label}
      className="px-2 py-0.5 bg-white border border-slate-300 rounded text-[10px] font-semibold leading-normal hover:bg-slate-100 aria-disabled:opacity-40 aria-disabled:cursor-not-allowed"
    >
      {label}
    </button>
  );
}

function StatusChip({ status, due }: { status: string; due: number }) {
  if (status === 'Paid') return <Chip tone="success">Paid</Chip>;
  return <Chip tone="warning">{`Due ${money(due)}`}</Chip>;
}

function Chip({
  tone,
  children,
}: {
  tone: 'success' | 'warning' | 'info' | 'muted' | 'danger';
  children: React.ReactNode;
}) {
  const tones = {
    danger: 'bg-danger/15 text-danger-emphasis border-danger/40',
    success: 'bg-success/15 text-success-emphasis border-success/40',
    warning: 'bg-warning/15 text-warning-emphasis border-warning/40',
    info: 'bg-info/15 text-info-emphasis border-info/40',
    muted: 'bg-muted text-foreground border-border',
  };
  return (
    <span className={`inline-block px-1.5 py-0.5 rounded-sm border text-[11px] font-bold ${tones[tone]}`}>
      {children}
    </span>
  );
}

function ActionButton({
  label,
  onClick,
  icon,
  disabledReason = null,
  onBlocked,
  tone,
  dataFirst,
}: {
  label: string;
  onClick: () => void;
  icon: React.ReactNode;
  disabledReason?: string | null;
  onBlocked?: (reason: string) => void;
  tone?: 'success';
  dataFirst?: boolean;
}) {
  // Not `disabled`: a disabled button shows no tooltip in some browsers and
  // swallows the click, so the operator never learns why. It stays pressable
  // and says why instead.
  const blocked = Boolean(disabledReason);
  return (
    <button
      type="button"
      onClick={() => (disabledReason ? onBlocked?.(disabledReason) : onClick())}
      aria-disabled={blocked}
      title={disabledReason ?? label}
      data-recent-first={dataFirst ? 'true' : undefined}
      className={`px-1.5 py-0.5 rounded-md border text-[11px] font-bold flex items-center gap-1 aria-disabled:opacity-40 aria-disabled:cursor-not-allowed ${
        tone === 'success'
          ? 'bg-success/15 text-success-emphasis border-success/40 hover:bg-success/25'
          : 'bg-card text-foreground border-border hover:bg-muted'
      }`}
    >
      {icon}
      {label}
    </button>
  );
}
