'use client';

import React, { useCallback, useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import Link from 'next/link';
import {
  Ban,
  CheckCircle2,
  ClipboardList,
  Download,
  FileText,
  Loader2,
  Lock,
  Mail,
  MessageCircle,
  Pencil,
  Send,
  ShoppingCart,
  Trash2,
  Trophy,
  XCircle,
} from 'lucide-react';
import { useToast } from '@/lib/toast';
import {
  purchaseIndentApi,
  type PurchaseIndentDetail,
  type PurchaseIndentItem,
  type PurchaseQuotation,
  type QuotationRequestChannel,
} from '@/lib/api/purchaseIndentApi';
import {
  buildOrdersPayload,
  describeSend,
  initialAwards,
  needsReason,
  orderableOffers,
  previewOrders,
  type AwardChoices,
} from '@/lib/purchaseIndent';
import { reasonLabel } from '@/lib/communications';
import { count, formatDate, formatDateTime, money, showPackQty, todayIso, unitWord, type QtyUnits } from '@/lib/format';
import { useLoadEffect } from '@/lib/useLoadEffect';
import {
  Field,
  FormGrid,
  Modal,
  Notice,
  Toggle,
  buttonClass,
  compactInputClass,
  inputClass,
  textareaClass,
} from '@/components/ui/form';
import { DataTable, DataTableToolbar } from '@/components/ui/DataTable';
import { RowActions } from '@/components/ui/RowActions';
import {
  StatusBadge,
  SupplierSelect,
  errorText,
  type SupplierOption,
} from '../purchase/orders/purchaseParts';
import { IndentStatusBadge } from './IndentsTab';
import { IndentForm } from './IndentForm';
import { QuotationForm } from './QuotationForm';
import { DirectOrderForm } from './DirectOrderForm';

/**
 * One purchase indent from request to order.
 *
 * Top to bottom it is the chain itself: the items needed; the suppliers asked
 * and what each quoted; the item-by-item comparison with the lowest landed
 * cost pre-picked; and the draft purchase orders raised from the choice.
 * Receiving those orders — which writes the GRN and adds the stock — is done
 * on the Purchase Order screen, as for any order.
 */
export function IndentDetail({
  indentId,
  suppliers,
  onClose,
  onChanged,
}: {
  indentId: string;
  suppliers: SupplierOption[];
  onClose: () => void;
  onChanged: () => void;
}) {
  const toast = useToast();
  const [indent, setIndent] = useState<PurchaseIndentDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [recording, setRecording] = useState<PurchaseQuotation | null>(null);
  const [sending, setSending] = useState<PurchaseQuotation | null>(null);
  const [ending, setEnding] = useState<'close' | 'cancel' | null>(null);
  const [directOrdering, setDirectOrdering] = useState(false);
  const [pickSupplier, setPickSupplier] = useState('');
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      setIndent(await purchaseIndentApi.getIndent(indentId));
    } catch (caught) {
      setError(errorText(caught, 'The indent could not be loaded.'));
    }
  }, [indentId]);

  useLoadEffect(load, [load]);

  const replace = useCallback(
    (next: PurchaseIndentDetail) => {
      setIndent(next);
      onChanged();
    },
    [onChanged],
  );

  /** Runs one change against the indent and shows the indent it returns. */
  const act = useCallback(
    async (
      key: string,
      work: () => Promise<PurchaseIndentDetail>,
      messages: { success: string; failure: string },
    ) => {
      setBusy(key);
      const saved = await toast.run(work, messages);
      setBusy(null);
      if (saved) replace(saved);
    },
    [toast, replace],
  );

  // The suppliers asked, one quotation each. The API's quotation rows carry
  // no updatedAt, so there is no Date modified column.
  const quotationColumns = useMemo<ColumnDef<PurchaseQuotation>[]>(() => {
    if (!indent) return [];
    const { actions } = indent;
    return [
      {
        id: 'supplier',
        header: 'Supplier',
        meta: { className: 'align-top' },
        cell: ({ row: { original: quotation } }) => (
          <>
            <div className="font-semibold text-foreground">{quotation.supplierName}</div>
            <div className="text-[11px] text-muted-foreground">
              {[quotation.supplierPhone, quotation.supplierEmail].filter(Boolean).join(' · ') ||
                'No phone or email on record'}
            </div>
          </>
        ),
      },
      {
        id: 'request',
        header: 'Request',
        meta: { className: 'align-top text-muted-foreground' },
        cell: ({ row: { original: quotation } }) => (
          <>
            <div className="tabular-nums text-foreground">{quotation.code}</div>
            <div className="text-[11px]">
              {quotation.sentAt
                ? `Sent ${formatDateTime(quotation.sentAt)} · ${quotation.sentVia?.replace(/,/g, ', ')}`
                : 'Not sent yet'}
            </div>
          </>
        ),
      },
      {
        id: 'quotation',
        header: 'Quotation',
        meta: { className: 'align-top text-muted-foreground text-[12px]', wrap: true },
        cell: ({ row: { original: quotation } }) =>
          quotation.status === 'Received' ? (
            <>
              {quotation.supplierRef && <div>Ref {quotation.supplierRef}</div>}
              <div>
                {formatDate(quotation.quotedOn)}
                {quotation.validUntil && ` · valid to ${formatDate(quotation.validUntil)}`}
              </div>
              {(quotation.deliveryDays !== null || quotation.paymentTerms) && (
                <div>
                  {quotation.deliveryDays !== null && `${quotation.deliveryDays}d delivery`}
                  {quotation.deliveryDays !== null && quotation.paymentTerms && ' · '}
                  {quotation.paymentTerms}
                </div>
              )}
            </>
          ) : quotation.status === 'Declined' ? (
            quotation.notes || 'Will not quote'
          ) : (
            'Awaiting reply'
          ),
      },
      {
        id: 'total',
        header: 'Quoted value',
        meta: { align: 'right', className: 'align-top tabular-nums' },
        cell: ({ row: { original: quotation } }) =>
          quotation.status === 'Received' ? (
            <>
              <div className="font-semibold text-foreground">{money(quotation.total)}</div>
              <div className="text-[11px] text-muted-foreground">
                {count(quotation.quotedLines)} of {count(indent.itemCount)} items
              </div>
            </>
          ) : (
            '—'
          ),
      },
      {
        id: 'status',
        header: 'Status',
        meta: { align: 'center', className: 'align-top' },
        cell: ({ row: { original: quotation } }) => <IndentStatusBadge status={quotation.status} />,
      },
      {
        id: 'actions',
        header: 'Actions',
        meta: { align: 'center', className: 'align-top' },
        cell: ({ row: { original: quotation } }) =>
          busy === quotation.id ? (
            <Loader2 className="inline w-4 h-4 animate-spin text-muted-foreground" />
          ) : (
            <RowActions
              label={`Actions for ${quotation.supplierName}`}
              actions={[
                {
                  label: 'Send the request',
                  icon: Send,
                  title: `Send the request to ${quotation.supplierName}`,
                  onSelect: () => setSending(quotation),
                  hidden: !(quotation.status === 'Requested' && actions.addSuppliers),
                },
                {
                  label: 'Request PDF',
                  icon: Download,
                  title: `Request PDF for ${quotation.supplierName}`,
                  onSelect: () =>
                    void toast.run(
                      () => purchaseIndentApi.downloadRequest(indent.id, quotation.code, quotation.id),
                      { success: 'Request downloaded.', failure: 'The request could not be downloaded.' },
                    ),
                },
                {
                  label: quotation.status === 'Received' ? 'Correct the quotation' : 'Enter the quotation',
                  icon: FileText,
                  title:
                    quotation.status === 'Received'
                      ? `Correct ${quotation.supplierName}'s quotation`
                      : `Enter ${quotation.supplierName}'s quotation`,
                  onSelect: () => setRecording(quotation),
                  hidden: !(actions.recordQuotes && quotation.status !== 'Declined'),
                },
                {
                  label: 'Will not quote',
                  icon: XCircle,
                  title: `${quotation.supplierName} will not quote`,
                  onSelect: () => {
                    const reason = window.prompt(
                      `Mark ${quotation.supplierName} as not quoting? Reason (optional):`,
                      '',
                    );
                    if (reason === null) return;
                    void act(
                      quotation.id,
                      () => purchaseIndentApi.declineQuotation(indent.id, quotation.id, reason.trim()),
                      { success: 'Quotation marked declined.', failure: 'Not changed.' },
                    );
                  },
                  hidden: !(actions.recordQuotes && quotation.status !== 'Declined'),
                },
                {
                  label: 'Take off the indent',
                  icon: Trash2,
                  tone: 'danger',
                  separatorBefore: true,
                  title: `Take ${quotation.supplierName} off the indent`,
                  onSelect: () => {
                    if (!window.confirm(`Take ${quotation.supplierName} off ${indent.code}?`)) return;
                    void act(
                      quotation.id,
                      () => purchaseIndentApi.removeSupplier(indent.id, quotation.id),
                      { success: 'Supplier removed.', failure: 'The supplier was not removed.' },
                    );
                  },
                  hidden: !(actions.addSuppliers && quotation.status !== 'Received'),
                },
              ]}
            />
          ),
      },
    ];
  }, [indent, busy, toast, act]);

  if (!indent) {
    return (
      <Modal title="Purchase indent" icon={ClipboardList} size="full" onClose={onClose}>
        {error ? (
          <Notice tone="danger">
            {error}{' '}
            <button type="button" onClick={() => void load()} className="font-bold underline underline-offset-2">
              Try again
            </button>
          </Notice>
        ) : (
          <div className="py-16 text-center text-muted-foreground text-xs">
            <Loader2 className="inline w-4 h-4 animate-spin mr-2" /> Loading…
          </div>
        )}
      </Modal>
    );
  }

  const { actions } = indent;
  const received = indent.quotations.filter((quotation) => quotation.status === 'Received');
  const canDirectOrder = actions.directOrder && indent.orderedCount < indent.itemCount;
  const remainingSuppliers = suppliers.filter(
    (option) => !indent.quotations.some((quotation) => quotation.supplierId === option.id),
  );

  return (
    <>
      <Modal
        title={
          <span className="inline-flex items-center gap-2">
            {indent.code} <IndentStatusBadge status={indent.status} />
          </span>
        }
        description={`Raised ${formatDate(indent.createdAt)}${indent.requiredBy ? ` · required by ${formatDate(indent.requiredBy)}` : ''}${
          indent.source === 'Reorder' ? ' · from purchase suggestions' : ''
        }`}
        icon={ClipboardList}
        size="full"
        onClose={onClose}
        footer={
          <>
            <span className="mr-auto flex flex-wrap gap-2">
              {actions.cancel && (
                <button type="button" onClick={() => setEnding('cancel')} className={buttonClass.ghost}>
                  <Ban className="w-4 h-4" /> Cancel indent
                </button>
              )}
              {actions.close && (
                <button type="button" onClick={() => setEnding('close')} className={buttonClass.ghost}>
                  <Lock className="w-4 h-4" /> Close indent
                </button>
              )}
            </span>
            <button
              type="button"
              onClick={() =>
                void toast.run(() => purchaseIndentApi.downloadRequest(indent.id, indent.code), {
                  success: 'Request downloaded.',
                  failure: 'The request could not be downloaded.',
                })
              }
              className={buttonClass.secondary}
            >
              <Download className="w-4 h-4" /> Request PDF
            </button>
            {actions.editItems && (
              <button type="button" onClick={() => setEditing(true)} className={buttonClass.secondary}>
                <Pencil className="w-4 h-4" /> Edit items
              </button>
            )}
            {canDirectOrder && (
              <button
                type="button"
                onClick={() => setDirectOrdering(true)}
                title="Skip quotations: order from a supplier at rates you enter"
                className={buttonClass.secondary}
              >
                <ShoppingCart className="w-4 h-4" /> Direct purchase order
              </button>
            )}
            <button type="button" onClick={onClose} className={buttonClass.primary}>
              Done
            </button>
          </>
        }
      >
        <div className="space-y-6">
          {indent.closeReason && (
            <Notice tone="muted">
              {indent.status === 'Cancelled' ? 'Cancelled' : 'Closed'} {formatDate(indent.closedAt)}: {indent.closeReason}
            </Notice>
          )}
          {indent.notes && <Notice tone="info">Note for suppliers: {indent.notes}</Notice>}

          {/* 1 · Suppliers and their quotations */}
          <section className="space-y-3">
            <div>
              <h4 className="text-[15px] font-semibold text-foreground">Suppliers asked</h4>
              <p className="text-[13px] text-muted-foreground">
                Send each the request, then enter their rates when they reply.
              </p>
            </div>

            <DataTableToolbar
              onRefresh={() => void load()}
              actions={
                actions.addSuppliers ? (
                  <div className="w-72">
                    <SupplierSelect
                      value={pickSupplier}
                      onChange={(supplierId) => {
                        setPickSupplier('');
                        if (!supplierId) return;
                        void act('add', () => purchaseIndentApi.addSuppliers(indent.id, [supplierId]), {
                          success: 'Supplier added.',
                          failure: 'The supplier was not added.',
                        });
                      }}
                      options={remainingSuppliers}
                      placeholder={remainingSuppliers.length ? '+ Ask another supplier…' : 'Every supplier is on it'}
                      aria-label="Ask another supplier"
                      disabled={busy === 'add'}
                    />
                  </div>
                ) : undefined
              }
            />

            <DataTable
              columns={quotationColumns}
              data={indent.quotations}
              getRowId={(quotation) => quotation.id}
              noun="suppliers"
              emptyState="No supplier asked yet. Pick one above."
            />
          </section>

          {/* 2 · Compare and order */}
          {received.length > 0 ? (
            <Comparison
              key={`${indent.id}-${indent.orderedCount}-${received.map((row) => row.receivedAt).join()}`}
              indent={indent}
              quotations={received}
              canOrder={actions.order}
              onOrdered={replace}
            />
          ) : (
            <section className="space-y-2">
              <h4 className="text-[15px] font-semibold text-foreground">Items needed</h4>
              <ItemsTable items={indent.items} />
              <p className="text-[13px] text-muted-foreground">
                The comparison appears here once a supplier&apos;s quotation is entered.
                {canDirectOrder && ' No quotation needed? Use Direct purchase order below.'}
              </p>
            </section>
          )}

          {/* 3 · Orders raised */}
          {indent.purchaseOrders.length > 0 && (
            <section className="space-y-2">
              <h4 className="text-[15px] font-semibold text-foreground">Purchase orders raised</h4>
              <div className="overflow-x-auto rounded-lg border border-border">
                <table className="w-full text-[13px]">
                  <tbody>
                    {indent.purchaseOrders.map((order) => (
                      <tr key={order.id} className="border-t border-border first:border-t-0">
                        <td className="px-3 py-2 font-semibold text-foreground tabular-nums">{order.code}</td>
                        <td className="px-3 py-2 text-foreground">{order.supplierName}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{money(order.totalAmount)}</td>
                        <td className="px-3 py-2 text-center">
                          <StatusBadge status={order.status} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="text-[13px] text-muted-foreground">
                Mark each order as ordered when it goes out, then receive the goods against it on the{' '}
                <Link href="/purchase/orders" className="font-semibold text-primary-emphasis hover:underline">
                  Purchase Order
                </Link>{' '}
                screen. Receiving writes the goods receipt and adds the stock to inventory.
              </p>
            </section>
          )}
        </div>
      </Modal>

      {editing && (
        <IndentForm
          indent={indent}
          source={indent.source === 'Reorder' ? 'Reorder' : 'Manual'}
          suppliers={suppliers}
          onClose={() => setEditing(false)}
          onSaved={(saved) => {
            setEditing(false);
            replace(saved);
          }}
        />
      )}

      {recording && (
        <QuotationForm
          indent={indent}
          quotation={recording}
          onClose={() => setRecording(null)}
          onSaved={(saved) => {
            setRecording(null);
            replace(saved);
          }}
        />
      )}

      {directOrdering && (
        <DirectOrderForm
          indent={indent}
          suppliers={suppliers}
          onClose={() => setDirectOrdering(false)}
          onSaved={(next) => {
            setDirectOrdering(false);
            replace(next);
          }}
        />
      )}

      {sending && (
        <SendDialog
          indentId={indent.id}
          quotation={sending}
          onClose={() => setSending(null)}
          onSent={(next) => {
            setSending(null);
            replace(next);
          }}
        />
      )}

      {ending && (
        <EndDialog
          mode={ending}
          indent={indent}
          onClose={() => setEnding(null)}
          onDone={(next) => {
            setEnding(null);
            replace(next);
          }}
        />
      )}
    </>
  );
}

/** What an indent line's quantities count: its pack and the loose unit in it. */
function itemUnits(item: PurchaseIndentItem): QtyUnits {
  return { unitsPerPack: item.unitsPerPurchaseUnit, packLabel: item.purchaseUnitLabel, unitLabel: item.salesUnitLabel };
}

function ItemsTable({ items }: { items: PurchaseIndentItem[] }) {
  return (
    <div className="overflow-x-auto rounded-lg border border-border">
      <table className="w-full text-[13px]">
        <thead className="bg-muted/40 text-[11px] uppercase tracking-wide text-muted-foreground">
          <tr>
            <th className="text-left px-3 py-2 font-medium">Item</th>
            <th className="text-right px-3 py-2 font-medium w-28">Qty needed</th>
            <th className="text-left px-3 py-2 font-medium">Note</th>
          </tr>
        </thead>
        <tbody>
          {items.map((item) => (
            <tr key={item.id} className="border-t border-border">
              <td className="px-3 py-2 font-medium text-foreground">{item.medicineName}</td>
              <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap">
                {showPackQty(item.qty, itemUnits(item))}
              </td>
              <td className="px-3 py-2 text-muted-foreground">{item.notes || '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * Item-wise comparison: one row per item, one column per supplier that
 * quoted. The lowest landed cost is pre-picked; picking a dearer one asks for
 * the reason, which is stored with the order line.
 */
function Comparison({
  indent,
  quotations,
  canOrder,
  onOrdered,
}: {
  indent: PurchaseIndentDetail;
  quotations: PurchaseQuotation[];
  canOrder: boolean;
  onOrdered: (next: PurchaseIndentDetail) => void;
}) {
  const toast = useToast();
  const [choices, setChoices] = useState<AwardChoices>(() => initialAwards(indent));
  const [orderDate, setOrderDate] = useState(todayIso());
  const [expectedDelivery, setExpectedDelivery] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [isOrdering, setIsOrdering] = useState(false);

  const preview = useMemo(() => previewOrders(indent, choices), [indent, choices]);

  const choose = (itemId: string, quotationItemId: string | null) => {
    setProblem(null);
    setChoices((current) => ({ ...current, [itemId]: { quotationItemId, reason: current[itemId]?.reason ?? '' } }));
  };

  const order = async () => {
    const built = buildOrdersPayload(indent, choices, orderDate, expectedDelivery);
    if (built.error !== null) {
      setProblem(built.error);
      return;
    }
    const lines = built.payload.awards.length;
    if (
      !window.confirm(
        `Raise ${preview.length} draft purchase order${preview.length === 1 ? '' : 's'} for ${lines} item${
          lines === 1 ? '' : 's'
        }? Lines ordered cannot be moved to another supplier afterwards.`,
      )
    ) {
      return;
    }
    setIsOrdering(true);
    const result = await toast.run(() => purchaseIndentApi.createPurchaseOrders(indent.id, built.payload), {
      success: ({ created }) =>
        `${count(created.length)} draft purchase order${created.length === 1 ? '' : 's'} raised: ${created
          .map((row) => row.code)
          .join(', ')}.`,
      failure: 'The purchase orders were not raised.',
    });
    setIsOrdering(false);
    if (result) onOrdered(result.indent);
  };

  return (
    <section className="space-y-3">
      <div>
        <h4 className="text-[15px] font-semibold text-foreground">Compare and choose</h4>
        <p className="text-[13px] text-muted-foreground">
          Landed cost per unit: rate less discount, plus GST, spread over free units too. The lowest is picked for
          you; choosing another asks why.
        </p>
      </div>

      <div className="overflow-x-auto rounded-lg border border-border">
        <table className="w-full text-[13px]">
          <thead className="bg-muted/40 text-[11px] uppercase tracking-wide text-muted-foreground">
            <tr>
              <th className="text-left px-3 py-2 font-medium min-w-44">Item</th>
              {quotations.map((quotation) => (
                <th key={quotation.id} className="text-left px-3 py-2 font-medium min-w-40">
                  {quotation.supplierName}
                  {quotation.deliveryDays !== null && (
                    <span className="block normal-case font-normal">{quotation.deliveryDays}d delivery</span>
                  )}
                </th>
              ))}
              <th className="text-left px-3 py-2 font-medium min-w-32">Not now</th>
            </tr>
          </thead>
          <tbody>
            {indent.items.map((item) => {
              const choice = choices[item.id];
              const ordered = Boolean(item.purchaseOrderId);
              const orderable = orderableOffers(item);
              const reasonNeeded = !ordered && needsReason(item, choice?.quotationItemId ?? null);
              return (
                <React.Fragment key={item.id}>
                  <tr className="border-t border-border align-top">
                    <td className="px-3 py-2">
                      <div className="font-medium text-foreground">{item.medicineName}</div>
                      <div className="text-[11px] text-muted-foreground">Need {showPackQty(item.qty, itemUnits(item))}</div>
                      {ordered && (
                        <div className="mt-1 inline-flex items-center gap-1 text-[11px] font-semibold text-success-emphasis">
                          <CheckCircle2 className="w-3 h-3" /> On {item.purchaseOrderCode}
                        </div>
                      )}
                    </td>
                    {quotations.map((quotation) => {
                      const offer = item.offers.find((entry) => entry.quotationId === quotation.id);
                      if (!offer || !orderable.includes(offer)) {
                        return (
                          <td key={quotation.id} className="px-3 py-2 text-muted-foreground text-[12px]">
                            {offer && !offer.available ? 'Not available' : 'Not quoted'}
                          </td>
                        );
                      }
                      const isLowest = offer.quotationItemId === item.lowestQuotationItemId;
                      const picked = ordered
                        ? item.awardedQuotationItemId === offer.quotationItemId
                        : choice?.quotationItemId === offer.quotationItemId;
                      return (
                        <td key={quotation.id} className="px-2 py-1.5">
                          <label
                            className={`block rounded-lg border px-2.5 py-1.5 ${
                              picked ? 'border-primary bg-primary/10 ring-1 ring-primary/30' : 'border-border'
                            } ${ordered || !canOrder ? '' : 'cursor-pointer hover:border-primary/60'}`}
                          >
                            <span className="flex items-center gap-1.5">
                              <input
                                type="radio"
                                name={`award-${item.id}`}
                                checked={picked}
                                disabled={ordered || !canOrder}
                                onChange={() => choose(item.id, offer.quotationItemId)}
                                className="accent-primary"
                              />
                              <span className="font-semibold tabular-nums text-foreground">
                                {money(offer.landedUnitCost)}
                              </span>
                              {isLowest && (
                                <span className="inline-flex items-center gap-0.5 rounded-full bg-success/20 px-1.5 text-[10px] font-bold text-success-emphasis">
                                  <Trophy className="w-2.5 h-2.5" /> Lowest
                                </span>
                              )}
                            </span>
                            <span className="block text-[11px] text-muted-foreground tabular-nums">
                              {showPackQty(offer.qty, itemUnits(item))}
                              {offer.freeQty > 0 && ` + ${showPackQty(offer.freeQty, itemUnits(item))} free`} @ {money(offer.rate)}
                              {item.purchaseUnitLabel ? ` / ${unitWord(item.purchaseUnitLabel, 1)}` : ''}
                              {offer.discountPercent > 0 && ` −${offer.discountPercent}%`} · GST {offer.gstPercent}%
                            </span>
                            {offer.remarks && (
                              <span className="block text-[11px] text-muted-foreground">{offer.remarks}</span>
                            )}
                          </label>
                        </td>
                      );
                    })}
                    <td className="px-2 py-1.5">
                      {!ordered && (
                        <label className="flex items-center gap-1.5 px-2.5 py-1.5 text-[12px] text-muted-foreground cursor-pointer">
                          <input
                            type="radio"
                            name={`award-${item.id}`}
                            checked={!choice?.quotationItemId}
                            disabled={!canOrder}
                            onChange={() => choose(item.id, null)}
                            className="accent-primary"
                          />
                          Leave for later
                        </label>
                      )}
                      {ordered && item.awardReason && (
                        <span className="block text-[11px] text-muted-foreground">Why: {item.awardReason}</span>
                      )}
                    </td>
                  </tr>
                  {reasonNeeded && (
                    <tr>
                      <td colSpan={quotations.length + 2} className="px-3 pb-2">
                        <input
                          value={choice?.reason ?? ''}
                          maxLength={255}
                          onChange={(event) =>
                            setChoices((current) => ({
                              ...current,
                              [item.id]: { quotationItemId: current[item.id]?.quotationItemId ?? null, reason: event.target.value },
                            }))
                          }
                          placeholder={`Why not the lowest offer for ${item.medicineName}? e.g. delivers tomorrow, better expiry`}
                          aria-label={`Reason for the chosen supplier of ${item.medicineName}`}
                          className={`${compactInputClass} border-warning/60`}
                        />
                      </td>
                    </tr>
                  )}
                </React.Fragment>
              );
            })}
          </tbody>
        </table>
      </div>

      {canOrder && (
        <div className="rounded-xl border border-border bg-muted/20 p-4 space-y-3">
          <FormGrid columns={4}>
            <Field label="Order date" required>
              <input type="date" value={orderDate} onChange={(event) => setOrderDate(event.target.value)} className={inputClass} />
            </Field>
            <Field label="Expected delivery">
              <input
                type="date"
                value={expectedDelivery}
                min={orderDate || undefined}
                onChange={(event) => setExpectedDelivery(event.target.value)}
                className={inputClass}
              />
            </Field>
            <Field label="Orders to be raised" span={2}>
              <span className="block text-[13px] text-foreground min-h-10 py-2">
                {preview.length === 0
                  ? 'No item chosen.'
                  : preview
                      .map((row) => `${row.supplierName}: ${row.lines} item${row.lines === 1 ? '' : 's'}, ${money(row.total)}`)
                      .join(' · ')}
              </span>
            </Field>
          </FormGrid>
          {problem && <Notice tone="danger">{problem}</Notice>}
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => void order()}
              disabled={isOrdering || preview.length === 0}
              className={buttonClass.primary}
            >
              {isOrdering ? <Loader2 className="w-4 h-4 animate-spin" /> : <ShoppingCart className="w-4 h-4" />}
              Create purchase order{preview.length === 1 ? '' : 's'} ({count(preview.length)})
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

/** Pick how the request goes: WhatsApp, email with the PDF, or handed over. */
function SendDialog({
  indentId,
  quotation,
  onClose,
  onSent,
}: {
  indentId: string;
  quotation: PurchaseQuotation;
  onClose: () => void;
  onSent: (next: PurchaseIndentDetail) => void;
}) {
  const toast = useToast();
  const [channels, setChannels] = useState<QuotationRequestChannel[]>(() => [
    ...(quotation.supplierPhone ? (['whatsapp'] as const) : []),
    ...(quotation.supplierEmail ? (['email'] as const) : []),
    ...(!quotation.supplierPhone && !quotation.supplierEmail ? (['manual'] as const) : []),
  ]);
  const [isSending, setIsSending] = useState(false);

  const flip = (channel: QuotationRequestChannel, on: boolean) =>
    setChannels((current) => (on ? [...current, channel] : current.filter((value) => value !== channel)));

  const send = async () => {
    setIsSending(true);
    let result: Awaited<ReturnType<typeof purchaseIndentApi.sendRequest>>;
    try {
      result = await purchaseIndentApi.sendRequest(indentId, quotation.id, channels);
    } catch (caught) {
      toast.error(errorText(caught, 'The request was not sent.'));
      return;
    } finally {
      setIsSending(false);
    }
    const words = describeSend(result, reasonLabel);
    if (words.sent) toast.success(words.sent);
    if (words.notSent) toast.error(words.notSent);
    if (result.delivered) onSent(result.indent);
  };

  return (
    <Modal
      title={`Send the request to ${quotation.supplierName}`}
      description={`${quotation.code}: the item list and quantities, with no prices.`}
      icon={Send}
      size="sm"
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} className={buttonClass.secondary}>
            Cancel
          </button>
          <button
            type="button"
            onClick={() => void send()}
            disabled={isSending || channels.length === 0}
            className={buttonClass.primary}
          >
            {isSending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />} Send
          </button>
        </>
      }
    >
      <div className="space-y-3">
        <div className="flex flex-wrap gap-2">
          <Toggle
            label={
              <span className="inline-flex items-center gap-1">
                <MessageCircle className="w-3.5 h-3.5" /> WhatsApp
              </span>
            }
            on={channels.includes('whatsapp')}
            onChange={(on) => flip('whatsapp', on)}
            disabled={!quotation.supplierPhone}
          />
          <Toggle
            label={
              <span className="inline-flex items-center gap-1">
                <Mail className="w-3.5 h-3.5" /> Email with PDF
              </span>
            }
            on={channels.includes('email')}
            onChange={(on) => flip('email', on)}
            disabled={!quotation.supplierEmail}
          />
          <Toggle label="Handed over / printed" on={channels.includes('manual')} onChange={(on) => flip('manual', on)} />
        </div>
        <p className="text-[12px] text-muted-foreground">
          {quotation.supplierPhone ? `WhatsApp to ${quotation.supplierPhone}. ` : 'No phone on the supplier. '}
          {quotation.supplierEmail ? `Email to ${quotation.supplierEmail}.` : 'No email on the supplier.'} Channels
          switched off in Notification settings are skipped and said so.
        </p>
      </div>
    </Modal>
  );
}

/** Close (stop, leaving unordered lines) or cancel (nothing ordered) an indent. */
function EndDialog({
  mode,
  indent,
  onClose,
  onDone,
}: {
  mode: 'close' | 'cancel';
  indent: PurchaseIndentDetail;
  onClose: () => void;
  onDone: (next: PurchaseIndentDetail) => void;
}) {
  const toast = useToast();
  const [reason, setReason] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const cancelling = mode === 'cancel';

  const save = async () => {
    if (cancelling && !reason.trim()) {
      setProblem('Say why the indent is being cancelled.');
      return;
    }
    setIsSaving(true);
    const saved = await toast.run(
      () =>
        cancelling
          ? purchaseIndentApi.cancelIndent(indent.id, reason.trim())
          : purchaseIndentApi.closeIndent(indent.id, reason.trim() || undefined),
      {
        success: `${indent.code} ${cancelling ? 'cancelled' : 'closed'}.`,
        failure: `${indent.code} was not ${cancelling ? 'cancelled' : 'closed'}.`,
      },
    );
    setIsSaving(false);
    if (saved) onDone(saved);
  };

  const unordered = indent.itemCount - indent.orderedCount;
  return (
    <Modal
      title={cancelling ? `Cancel ${indent.code}` : `Close ${indent.code}`}
      description={
        cancelling
          ? 'Nothing has been ordered from it. Suppliers already asked are not told automatically.'
          : `${count(unordered)} item${unordered === 1 ? '' : 's'} will be left unordered. Orders already raised are not affected.`
      }
      icon={cancelling ? Ban : Lock}
      tone={cancelling ? 'danger' : 'warning'}
      size="sm"
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} className={buttonClass.secondary}>
            Back
          </button>
          <button
            type="button"
            onClick={() => void save()}
            disabled={isSaving}
            className={cancelling ? buttonClass.danger : buttonClass.primary}
          >
            {isSaving && <Loader2 className="w-4 h-4 animate-spin" />}
            {cancelling ? 'Cancel indent' : 'Close indent'}
          </button>
        </>
      }
    >
      <div className="space-y-3">
        <Field label={cancelling ? 'Reason' : 'Reason (optional)'} required={cancelling}>
          <textarea
            value={reason}
            maxLength={500}
            onChange={(event) => {
              setProblem(null);
              setReason(event.target.value);
            }}
            className={textareaClass}
          />
        </Field>
        {problem && <Notice tone="danger">{problem}</Notice>}
      </div>
    </Modal>
  );
}
