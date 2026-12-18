'use client';

import React, { useCallback, useMemo, useState } from 'react';
import Link from 'next/link';
import type { ColumnDef } from '@tanstack/react-table';
import { AlertCircle, Check, Lock, Package, Printer, RotateCcw, X } from 'lucide-react';
import { useRBAC } from '@/lib/rbacStore';
import { useToast } from '@/lib/toast';
import { returnsApi } from '@/lib/pharmacyApi';
import { formatDate, money, showQty } from '@/lib/format';
import { paidBackText } from '@/lib/posReturn';
import { useLoadEffect } from '@/lib/useLoadEffect';
import { usePagedRows } from '@/lib/usePagination';
import { usePersistentSort } from '@/lib/usePersistentSort';
import { sortRows } from '@/lib/analyticsReports';
import { toggleSort, type SortDirections, type TableSort } from '@/lib/tableSort';
import { DataTable, DataTableToolbar, dateModifiedColumn } from '@/components/ui/DataTable';
import { RowActions } from '@/components/ui/RowActions';
import { PermissionNote } from '@/components/PermissionNote';
import { permissionHelp } from '@/lib/permissionHelp';
import { buttonClass } from '@/components/ui/form';
import CreditNotePrintModal from '@/components/CreditNotePrintModal';

// Purchase returns live under Purchase › Purchase Return, not here.
type Tab = 'SALES' | 'WRITEOFF';

/** Each list is held whole and sorted here; Date modified is the column a header click sorts by. */
type ReturnSortColumn = 'updatedAt';

const RETURN_SORT_DIRECTIONS: SortDirections<ReturnSortColumn> = { updatedAt: 'DESC' };

/** Newest change first, as on every list; a sort the operator picks is remembered. */
const RETURN_DEFAULT_SORT: TableSort<ReturnSortColumn> = { column: 'updatedAt', direction: 'DESC' };

function byModified<T extends { updatedAt?: string }>(rows: readonly T[], sort: TableSort<ReturnSortColumn>): T[] {
  return sortRows(rows, (row) => (row.updatedAt ? Date.parse(row.updatedAt) || null : null), sort.direction);
}

interface CreditNote {
  id: string;
  noteNumber: string;
  noteDate: string;
  originalInvoiceNumber: string | null;
  customerName: string;
  reason: string | null;
  taxableValue: number;
  totalAmount: number;
  refundedAmount?: number;
  /** How the money went back: Cash, UPI, Card, Wallet or Adjust against due. */
  refundMethod?: string | null;
  /** The part of the return taken off what the bill still owed. */
  adjustedAgainstDueAmount?: number;
  /** How the money paid back went, each method once (the payouts' own). */
  paidBackMethods?: string[];
  /** What came back, line by line. */
  items?: CreditNoteLine[];
  /** The entity's own column; the list returns it. */
  updatedAt?: string;
}

interface CreditNoteLine {
  id: string;
  medicineName: string;
  batchNo: string | null;
  qty: number;
  salesUnitLabel?: string | null;
  /** The pack ("Strip") and the loose units in one; 1 when there is no pack. */
  purchaseUnitLabel?: string | null;
  unitsPerPurchaseUnit?: number;
  totalAmount: number;
}

/** Lines shown in the register before "+N more"; the rest are in the tooltip. */
const RETURN_LINES_SHOWN = 3;

function returnedLineText(line: CreditNoteLine): string {
  return `${line.medicineName} × ${showQty(line.qty, { unitsPerPack: line.unitsPerPurchaseUnit, packLabel: line.purchaseUnitLabel, unitLabel: line.salesUnitLabel })}${line.batchNo ? ` (${line.batchNo})` : ''}`;
}


interface WriteOff {
  id: string;
  code: string;
  medicineName: string;
  batchNo: string;
  quantity: number;
  /** The loose unit `quantity` counts ("Tablet"). */
  salesUnitLabel?: string | null;
  /** The pack ("Strip") and the loose units in one; 1 when there is no pack. */
  purchaseUnitLabel?: string | null;
  unitsPerPurchaseUnit?: number;
  /** Absent without costs:read. */
  totalCost?: number;
  reason: string;
  status: string;
  requestedByUserId: string;
  requestedAt: string;
  notes: string | null;
  /** Why the approver said no; set only on a rejected request. */
  rejectionReason?: string | null;
  /** Who approved or rejected it. */
  approvedByName?: string | null;
  /** Last change to the record, for the Date modified column. */
  updatedAt?: string;
}

const STATUS_TONE: Record<string, string> = {
  Pending: 'bg-warning/20 text-warning-emphasis border-warning/40',
  Approved: 'bg-success/20 text-success-emphasis border-success/40',
  Rejected: 'bg-danger/20 text-danger-emphasis border-danger/40',
  Sent: 'bg-warning/20 text-warning-emphasis border-warning/40',
  Settled: 'bg-success/20 text-success-emphasis border-success/40',
};

/**
 * Everything that goes back, and everything written off.
 *
 * Three separate flows on one screen because they answer one question — what
 * left the shelf without being sold — but they settle in different places: a
 * customer refund, a supplier credit, and a loss the clinic absorbs.
 */
export default function ReturnsPage() {
  const { currentUser, hasAccess } = useRBAC();
  const toast = useToast();

  const canRefund = hasAccess('CAN_PROCESS_SALES_RETURNS');
  const canManage = hasAccess('CAN_MANAGE_INVENTORY');
  // Approving or rejecting a write-off takes stock; an expiry-only role can
  // see the list and raise one, but was refused at the decision.
  const canDecide = hasAccess('CAN_MANAGE_STOCK');
  // A write-off's loss is at purchase price; the API leaves it out without costs.
  const canSeeCosts = hasAccess('CAN_VIEW_COSTS');
  const decideHelp = permissionHelp('approve or reject write-offs', currentUser?.role, [
    'tenant:pharmacy.inventory:stock',
  ]);

  const [tab, setTab] = useState<Tab>(canRefund ? 'SALES' : 'WRITEOFF');
  const [searchTerm, setSearchTerm] = useState('');
  const [isLoading, setIsLoading] = useState(true);

  const [creditNotes, setCreditNotes] = useState<CreditNote[]>([]);
  const [writeOffs, setWriteOffs] = useState<WriteOff[]>([]);
  /** The credit note whose slip is open for printing. */
  const [printNoteId, setPrintNoteId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setIsLoading(true);
    const [notes, offs] = await Promise.all([
      canRefund ? returnsApi.listCreditNotes({}) : Promise.resolve([]),
      canManage ? returnsApi.listWriteOffs({}) : Promise.resolve([]),
    ]);
    setCreditNotes(notes as unknown as CreditNote[]);
    setWriteOffs(offs as unknown as WriteOff[]);
    setIsLoading(false);
  }, [canRefund, canManage]);

  useLoadEffect(load, [load]);

  // A one-person pharmacy approves its own write-offs; elsewhere the
  // requester waits for another stock manager.
  const [selfApproval, setSelfApproval] = useState(false);
  const loadApprovalRule = useCallback(async () => {
    if (!canDecide) return;
    setSelfApproval((await returnsApi.writeOffApprovalRule()).selfApproval);
  }, [canDecide]);
  useLoadEffect(loadApprovalRule, [loadApprovalRule]);

  const decide =useCallback(async (writeOff: WriteOff, approve: boolean) => {
    const reason = approve ? undefined : window.prompt('Why is this write-off rejected?') ?? '';
    if (!approve && !reason?.trim()) return;

    const done = await toast.run(
      () => returnsApi.decideWriteOff(writeOff.id, { approve, reason: reason || undefined }),
      {
        success: approve
          ? `${writeOff.code} approved — the stock is off the balance.`
          : `${writeOff.code} rejected.`,
        failure: 'The decision was refused.',
      },
    );
    if (done !== null) void load();
  }, [toast, load]);


  const term = searchTerm.trim().toLowerCase();
  const matches = useCallback(
    (...values: Array<string | null | undefined>) =>
      !term || values.some((value) => (value ?? '').toLowerCase().includes(term)),
    [term],
  );

  const shownNotes = useMemo(
    () =>
      creditNotes.filter((row) =>
        matches(
          row.noteNumber,
          row.customerName,
          row.originalInvoiceNumber,
          ...(row.items ?? []).map((line) => line.medicineName),
        ),
      ),
    [creditNotes, matches],
  );
  const shownWriteOffs = useMemo(
    () => writeOffs.filter((row) => matches(row.code, row.medicineName, row.batchNo)),
    [writeOffs, matches],
  );

  const [notesSort, setNotesSort] = usePersistentSort('returns.credit-notes', RETURN_DEFAULT_SORT, RETURN_SORT_DIRECTIONS);
  const [writeOffsSort, setWriteOffsSort] = usePersistentSort('returns.write-offs', RETURN_DEFAULT_SORT, RETURN_SORT_DIRECTIONS);
  const sortedNotes = useMemo(() => byModified(shownNotes, notesSort), [shownNotes, notesSort]);
  const sortedWriteOffs = useMemo(() => byModified(shownWriteOffs, writeOffsSort), [shownWriteOffs, writeOffsSort]);

  const notesPage = usePagedRows(sortedNotes, `${term}|${notesSort.direction}`);
  const writeOffsPage = usePagedRows(sortedWriteOffs, `${term}|${writeOffsSort.direction}`);

  const noteColumns = useMemo<ColumnDef<CreditNote>[]>(
    () => [
      {
        id: 'noteNumber',
        header: 'Credit note',
        meta: { className: 'text-xs tabular-nums' },
        cell: ({ row: { original: row } }) => (
          <>
            <div className="text-danger-emphasis font-bold">{row.noteNumber}</div>
            <div className="text-[11px] text-muted-foreground">{formatDate(row.noteDate)}</div>
          </>
        ),
      },
      {
        id: 'originalInvoiceNumber',
        header: 'Against invoice',
        meta: { className: 'text-xs tabular-nums text-primary-emphasis' },
        cell: ({ row: { original: row } }) => row.originalInvoiceNumber ?? '—',
      },
      {
        id: 'customerName',
        header: 'Customer',
        meta: { className: 'text-xs font-semibold text-foreground' },
        cell: ({ row: { original: row } }) => row.customerName,
      },
      {
        id: 'items',
        header: 'Items returned',
        meta: { className: 'text-xs text-foreground' },
        cell: ({ row: { original: row } }) => {
          const lines = row.items ?? [];
          if (lines.length === 0) return '—';
          const extra = lines.length - RETURN_LINES_SHOWN;
          return (
            <div title={lines.map(returnedLineText).join('\n')}>
              {lines.slice(0, RETURN_LINES_SHOWN).map((line) => (
                <div key={line.id}>{returnedLineText(line)}</div>
              ))}
              {extra > 0 && <div className="text-[11px] text-muted-foreground">+{extra} more</div>}
            </div>
          );
        },
      },
      {
        id: 'reason',
        header: 'Reason',
        meta: { className: 'text-xs text-muted-foreground' },
        cell: ({ row: { original: row } }) => row.reason ?? '—',
      },
      {
        id: 'refund',
        header: 'Refunded by',
        meta: { className: 'text-xs text-foreground' },
        cell: ({ row: { original: row } }) => {
          const offDue = Number(row.adjustedAgainstDueAmount ?? 0);
          // "₹Y paid back by UPI" when the method line says "Adjust against due".
          const paidBack = paidBackText(row);
          return (
            <>
              <div className="font-semibold">{row.refundMethod || '—'}</div>
              {offDue > 0 && <div className="text-[11px] text-muted-foreground">{money(offDue)} off the due</div>}
              {paidBack && <div className="text-[11px] text-muted-foreground">{paidBack}</div>}
            </>
          );
        },
      },
      {
        id: 'taxableValue',
        header: 'Taxable',
        meta: { align: 'right', className: 'text-xs tabular-nums text-foreground' },
        cell: ({ row: { original: row } }) => money(row.taxableValue),
      },
      {
        id: 'totalAmount',
        header: 'Total',
        meta: { align: 'right', className: 'text-xs tabular-nums font-bold text-danger-emphasis' },
        cell: ({ row: { original: row } }) => money(row.totalAmount),
      },
      dateModifiedColumn<CreditNote>((row) => row.updatedAt, { sortable: true }),
      {
        id: 'actions',
        header: 'Actions',
        meta: { align: 'center', className: 'text-xs' },
        cell: ({ row: { original: row } }) => (
          <RowActions
            label={`Actions for ${row.noteNumber}`}
            actions={[{ label: 'Print credit note', icon: Printer, onSelect: () => setPrintNoteId(row.id) }]}
          />
        ),
      },
    ],
    [],
  );


  const writeOffColumns = useMemo<ColumnDef<WriteOff>[]>(
    () => [
      {
        id: 'code',
        header: 'Reference',
        meta: { className: 'text-xs tabular-nums' },
        cell: ({ row: { original: row } }) => (
          <>
            <div className="text-primary-emphasis font-bold">{row.code}</div>
            <div className="text-[11px] text-muted-foreground">{formatDate(row.requestedAt)}</div>
          </>
        ),
      },
      {
        id: 'item',
        header: 'Item & batch',
        meta: { className: 'text-xs' },
        cell: ({ row: { original: row } }) => (
          <>
            <div className="font-semibold text-foreground flex items-center gap-1.5">
              <Package className="w-3 h-3 text-muted-foreground" />
              {row.medicineName}
            </div>
            <div className="text-[11px] text-muted-foreground tabular-nums">{row.batchNo}</div>
          </>
        ),
      },
      {
        id: 'quantity',
        header: 'Qty',
        meta: { align: 'center', className: 'text-xs tabular-nums text-foreground' },
        cell: ({ row: { original: row } }) => showQty(row.quantity, { unitsPerPack: row.unitsPerPurchaseUnit, packLabel: row.purchaseUnitLabel, unitLabel: row.salesUnitLabel }),
      },
      {
        id: 'reason',
        header: 'Reason',
        meta: { className: 'text-xs text-muted-foreground' },
        cell: ({ row: { original: row } }) => row.reason,
      },
      {
        id: 'status',
        header: 'Status',
        meta: { align: 'center', className: 'text-xs' },
        cell: ({ row: { original: row } }) => (
          <>
            <StatusBadge status={row.status} />
            {/* Why it was turned down, so whoever raised it can see. */}
            {row.status === 'Rejected' && (
              <div className="mt-1 max-w-48 text-left text-[11px] text-danger-emphasis">
                {row.rejectionReason ? `Reason: ${row.rejectionReason}` : 'No reason given'}
                {row.approvedByName && <div className="text-muted-foreground">by {row.approvedByName}</div>}
              </div>
            )}
          </>
        ),
      },
      ...(canSeeCosts
        ? [
            {
              id: 'totalCost',
              header: 'Loss',
              meta: { align: 'right', className: 'text-xs tabular-nums font-bold text-danger-emphasis' },
              cell: ({ row: { original: row } }) => (row.totalCost === undefined ? '—' : money(row.totalCost)),
            } satisfies ColumnDef<WriteOff>,
          ]
        : []),
      dateModifiedColumn<WriteOff>((row) => row.updatedAt, { sortable: true }),
      {
        id: 'actions',
        header: 'Actions',
        meta: { align: 'center', className: 'text-xs' },
        cell: ({ row: { original: row } }) =>
          row.status !== 'Pending' ? (
            <span className="text-[11px] text-muted-foreground">Decided</span>
          ) : !canDecide ? (
            <span title={decideHelp} className="text-[11px] text-muted-foreground inline-flex items-center gap-1">
              <Lock className="w-3 h-3" /> Awaiting approval
            </span>
          ) : (
            <RowActions
              label={`Decide ${row.code}`}
              actions={[
                {
                  label: 'Approve',
                  icon: Check,
                  onSelect: () => void decide(row, true),
                  disabled: row.requestedByUserId === currentUser?.id && !selfApproval,
                  title:
                    row.requestedByUserId === currentUser?.id && !selfApproval
                      ? 'You raised this write-off, so another user with the Manage stock permission has to approve it.'
                      : undefined,
                },
                {
                  label: 'Reject',
                  icon: X,
                  tone: 'danger',
                  separatorBefore: true,
                  onSelect: () => void decide(row, false),
                },
              ]}
            />
          ),
      },
    ],
    [canSeeCosts, canDecide, decideHelp, decide, currentUser?.id, selfApproval],
  );

  if (!canRefund && !canManage) {
    return (
      <div className="glass-panel p-8 rounded-2xl border border-border bg-card text-center space-y-2">
        <Lock className="w-10 h-10 mx-auto text-muted-foreground" />
        <h2 className="text-foreground font-bold">Returns are not part of your role</h2>
      </div>
    );
  }

  return (
    <div className="text-foreground font-sans space-y-5">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-card p-5 rounded-2xl border border-border backdrop-blur-md">
        <div className="flex items-center gap-3">
          <div className="p-2.5 bg-danger/10 border border-danger/30 rounded-xl text-danger-emphasis">
            <RotateCcw className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-foreground">Returns, credit notes &amp; write-offs</h1>
            <p className="text-xs text-muted-foreground mt-0.5">
              Stock that left without being sold, and where the money went.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {canRefund && (
            <Link
              href="/pos?tab=RETURN"
              className={buttonClass.primary}
            >
              New sales return
            </Link>
          )}
        </div>
      </div>

      <div className="space-y-3">
        <DataTableToolbar
          search={searchTerm}
          onSearchChange={setSearchTerm}
          searchPlaceholder="Filter…"
          filters={
            <div
              role="tablist"
              aria-label="Returns view"
              className="order-first flex h-9 items-center gap-1 bg-background p-1 rounded-lg border border-border text-xs shrink-0"
            >
              {(
                [
                  ['SALES', 'Sales returns', canRefund],
                  ['WRITEOFF', 'Write-offs', canManage],
                ] as const
              )
                .filter(([, , enabled]) => enabled)
                .map(([key, label]) => (
                  <button
                    key={key}
                    role="tab"
                    aria-selected={tab === key}
                    onClick={() => setTab(key)}
                    className={`h-full px-3 rounded-md text-xs font-bold transition-all ${
                      tab === key ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {label}
                  </button>
                ))}
            </div>
          }
          isFiltered={term !== ''}
          onReset={() => setSearchTerm('')}
          onRefresh={() => void load()}
          isRefreshing={isLoading}
        />

        {tab === 'SALES' && (
          <DataTable
            columns={noteColumns}
            data={notesPage.pageRows}
            getRowId={(row) => row.id}
            loading={isLoading}
            noun="credit notes"
            total={notesPage.total}
            page={notesPage.page}
            pageSize={notesPage.pageSize}
            onPageChange={notesPage.setPage}
            onPageSizeChange={notesPage.setPageSize}
            sort={notesSort}
            onSort={(column) =>
              setNotesSort((current) => toggleSort(current, column as ReturnSortColumn, RETURN_SORT_DIRECTIONS))
            }
            emptyState="No credit notes raised."
          />
        )}


        {tab === 'WRITEOFF' && (
          <DataTable
            columns={writeOffColumns}
            data={writeOffsPage.pageRows}
            getRowId={(row) => row.id}
            loading={isLoading}
            noun="write-offs"
            total={writeOffsPage.total}
            page={writeOffsPage.page}
            pageSize={writeOffsPage.pageSize}
            onPageChange={writeOffsPage.setPage}
            onPageSizeChange={writeOffsPage.setPageSize}
            sort={writeOffsSort}
            onSort={(column) =>
              setWriteOffsSort((current) => toggleSort(current, column as ReturnSortColumn, RETURN_SORT_DIRECTIONS))
            }
            emptyState="No write-offs requested."
          />
        )}
      </div>

      {tab === 'WRITEOFF' && (
        <p className="flex gap-1.5 text-[11px] text-muted-foreground px-1">
          <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          Stock is removed only after a write-off is approved.{' '}
          {selfApproval
            ? 'You can approve your own write-offs.'
            : 'Another pharmacy user with Manage stock permission must approve it — you cannot approve your own.'}
        </p>
      )}
      {tab === 'WRITEOFF' && !canDecide && <PermissionNote>{decideHelp}</PermissionNote>}

      <CreditNotePrintModal creditNoteId={printNoteId} onClose={() => setPrintNoteId(null)} />
    </div>
  );
}

function StatusBadge({ status }: { status: string }) {
  return (
    <span
      className={`px-2 py-0.5 rounded border text-[11px] font-black ${
        STATUS_TONE[status] ?? 'bg-muted text-foreground border-border'
      }`}
    >
      {status}
    </span>
  );
}
