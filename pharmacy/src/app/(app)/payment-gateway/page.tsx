'use client';

import React, { useCallback, useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Copy,
  CreditCard,
  Link2,
  Loader2,
  RefreshCw,
  XCircle,
} from 'lucide-react';
import { useRBAC } from '@/lib/rbacStore';
import { useToast } from '@/lib/toast';
import { useLoadEffect, useDebouncedLoadEffect } from '@/lib/useLoadEffect';
import { usePageState } from '@/lib/usePagination';
import { usePersistentSort } from '@/lib/usePersistentSort';
import { sortParam, toggleSort, type SortDirections, type TableSort } from '@/lib/tableSort';
import { permissionHelp } from '@/lib/permissionHelp';
import { count, formatDateTime, money } from '@/lib/format';
import type { PaginationMeta } from '@/lib/http';
import { paymentGatewayApi } from '@/lib/api/paymentGatewayApi';
import {
  GATEWAY_EVENT_STATUSES,
  GATEWAY_READ_SLUGS,
  PAYMENT_LINK_STATUSES,
  canReconcileLink,
  eventStatusTone,
  gatewayAccess,
  gatewayReasonLabel,
  linkStatusLabel,
  linkStatusTone,
  needsReview,
  platformKeysWarning,
  readinessChecks,
  type GatewayEventRow,
  type GatewayEventStatus,
  type GatewayStatus,
  type PaymentLinkFilters,
  type PaymentLinkRow,
} from '@/lib/paymentGateway';
import { PermissionNote } from '@/components/PermissionNote';
import { DataTable, DataTableFilter, DataTableToolbar, dateModifiedColumn } from '@/components/ui/DataTable';
import { RowActions } from '@/components/ui/RowActions';
import { Notice, compactInputClass } from '@/components/ui/form';
import { errorText, KpiTile, PageHeader, StatusChip, TabBar } from '../sales/invoices/_parts';

type Tab = 'LINKS' | 'EVENTS';

/** The link columns a header click can sort by - exactly the API's `sortableColumns`. */
type LinkSortColumn = 'createdAt' | 'amount' | 'status' | 'paidAt' | 'updatedAt';

const LINK_SORT_DIRECTIONS: SortDirections<LinkSortColumn> = {
  createdAt: 'DESC',
  amount: 'DESC',
  status: 'ASC',
  paidAt: 'DESC',
  updatedAt: 'DESC',
};

/** Newest change first, as on every list; a sort the operator picks is remembered. */
const LINK_DEFAULT_SORT: TableSort<LinkSortColumn> = { column: 'updatedAt', direction: 'DESC' };

const TABS = [
  { value: 'LINKS' as const, label: 'Payment links', icon: Link2 },
  { value: 'EVENTS' as const, label: 'Gateway events', icon: Activity },
];

const ROW_ACTION =
  'p-1.5 rounded-lg border border-border bg-muted text-primary-emphasis hover:border-primary disabled:opacity-40';

/**
 * Payment Gateway: is Razorpay set up for payment links, where it should send
 * its events, every link the pharmacy has raised, and what the gateway told
 * us about them.
 *
 * Nothing secret reaches this screen: the status is booleans and a URL built
 * by the server from its own configuration. The keys themselves are entered
 * under Settings → Payment Gateway in the EMR.
 */
export default function PaymentGatewayPage() {
  const { currentUser, hasSlug } = useRBAC();
  const access = useMemo(() => gatewayAccess(hasSlug), [hasSlug]);
  const [tab, setTab] = useState<Tab>('LINKS');
  const [refreshKey, setRefreshKey] = useState(0);
  // The list toolbar's Refresh reads the gateway status again as well.
  const refresh = () => setRefreshKey((key) => key + 1);

  if (!access.canRead) {
    return (
      <PermissionNote>
        {permissionHelp('open the payment gateway', currentUser?.role, [...GATEWAY_READ_SLUGS])}
      </PermissionNote>
    );
  }

  return (
    <div className="space-y-5">
      <PageHeader
        icon={CreditCard}
        title="Payment Gateway"
        subtitle="Razorpay payment links, and every payment the gateway reported."
        actions={<TabBar tabs={TABS} value={tab} onChange={setTab} />}
      />
      <StatusPanel refreshKey={refreshKey} />
      {tab === 'LINKS' && (
        <LinksTab refreshKey={refreshKey} canReconcile={access.canReconcile} onRefresh={refresh} />
      )}
      {tab === 'EVENTS' && <EventsTab refreshKey={refreshKey} onRefresh={refresh} />}
    </div>
  );
}

function StatusPanel({ refreshKey }: { refreshKey: number }) {
  const toast = useToast();
  const [status, setStatus] = useState<GatewayStatus | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setIsLoading(true);
    try {
      setStatus(await paymentGatewayApi.status());
      setError(null);
    } catch (err) {
      setStatus(null);
      setError(errorText(err, 'The gateway status could not be loaded.'));
    } finally {
      setIsLoading(false);
    }
    // refreshKey is a dependency on purpose: the page's Refresh button.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshKey]);

  useLoadEffect(load, [load]);

  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success('Webhook URL copied.');
    } catch {
      toast.info(text);
    }
  };

  if (isLoading && !status) {
    return (
      <div className="glass-panel p-4 rounded-2xl border border-border bg-card text-xs text-muted-foreground inline-flex items-center gap-2">
        <Loader2 className="w-4 h-4 animate-spin" /> Checking the gateway…
      </div>
    );
  }
  if (error || !status) {
    return <Notice tone="warning">{error ?? 'The gateway status could not be loaded.'}</Notice>;
  }

  const checks = readinessChecks(status);
  const keysWarning = platformKeysWarning(status);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
      {keysWarning && (
        <Notice tone="warning" className="lg:col-span-3">
          {keysWarning}
        </Notice>
      )}
      <div className="glass-panel p-4 rounded-2xl border border-border bg-card space-y-3 text-xs">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-semibold text-muted-foreground">Razorpay</span>
          <StatusChip
            tone={
              status.ready
                ? 'border-success/40 bg-success/10 text-success-emphasis'
                : 'border-warning/40 bg-warning/10 text-warning-emphasis'
            }
          >
            {status.ready ? 'Ready' : 'Not ready'}
          </StatusChip>
        </div>
        <ul className="space-y-2">
          {checks.map((check) => (
            <li key={check.key} className="flex items-start gap-2">
              {check.ok ? (
                <CheckCircle2 className="w-4 h-4 text-success-emphasis shrink-0" />
              ) : (
                <XCircle className="w-4 h-4 text-danger-emphasis shrink-0" />
              )}
              <div>
                <div className="font-semibold text-foreground">{check.label}</div>
                {!check.ok && <div className="text-muted-foreground">{check.hint}</div>}
              </div>
            </li>
          ))}
        </ul>
      </div>

      <KpiTile
        label="Mode"
        value={status.testMode ? 'Test' : 'Live'}
        tone={status.testMode ? 'text-warning-emphasis' : 'text-success-emphasis'}
        hint={
          status.testMode
            ? 'Links take test payments only - no real money moves.'
            : `Links collect real payments, in ${status.currency}.`
        }
      />

      <div className="glass-panel p-4 rounded-2xl border border-border bg-card space-y-2 text-xs">
        <div className="text-[11px] font-semibold text-muted-foreground">Webhook URL for the Razorpay dashboard</div>
        {status.webhookUrl ? (
          <div className="flex gap-2">
            <input readOnly value={status.webhookUrl} aria-label="Webhook URL" className={compactInputClass} />
            <button
              type="button"
              onClick={() => void copy(status.webhookUrl as string)}
              className={ROW_ACTION}
              aria-label="Copy webhook URL"
              title="Copy"
            >
              <Copy className="w-3.5 h-3.5" />
            </button>
          </div>
        ) : (
          <div className="space-y-1">
            <code className="block break-all rounded-md bg-muted px-2 py-1 text-foreground">{status.webhookPath}</code>
            <p className="text-muted-foreground">
              This server has no public address configured, so only the path is shown. Put your clinic&apos;s web
              address in front of it (for example https://yourclinic.example.com{status.webhookPath}), or ask your
              administrator to set PAYMENT_WEBHOOK_PUBLIC_BASE_URL.
            </p>
          </div>
        )}
        <p className="text-muted-foreground">
          In Razorpay: Settings → Webhooks → Add. Use the same secret you saved as the webhook secret, and tick{' '}
          {status.webhookEvents.map((event, index) => (
            <React.Fragment key={event}>
              {index > 0 ? ', ' : ''}
              <code>{event}</code>
            </React.Fragment>
          ))}
          .
        </p>
      </div>
    </div>
  );
}

const LINK_STATUS_OPTIONS = [
  { value: '', label: 'Any status' },
  ...PAYMENT_LINK_STATUSES.map((status) => ({ value: status, label: linkStatusLabel(status) })),
];

const SUBJECT_OPTIONS = [
  { value: '', label: 'Bills and holds' },
  { value: 'sale', label: 'Bills' },
  { value: 'reservation', label: 'Reservations' },
];

const EVENT_STATUS_OPTIONS = [
  { value: '', label: 'Any outcome' },
  ...GATEWAY_EVENT_STATUSES.map((value) => ({ value, label: value[0].toUpperCase() + value.slice(1) })),
];

const NO_LINK_FILTERS: PaymentLinkFilters = { status: '', subjectType: '', search: '' };

function LinksTab({
  refreshKey,
  canReconcile,
  onRefresh,
}: {
  refreshKey: number;
  canReconcile: boolean;
  /** Reads the gateway status and this list again. */
  onRefresh: () => void;
}) {
  const toast = useToast();
  const [filters, setFilters] = useState<PaymentLinkFilters>(NO_LINK_FILTERS);
  const [sort, setSort] = usePersistentSort('payment-gateway.links', LINK_DEFAULT_SORT, LINK_SORT_DIRECTIONS);
  const pageState = usePageState(
    `${filters.status}|${filters.subjectType}|${filters.search.trim()}|${sortParam(sort)}`,
  );
  const [rows, setRows] = useState<PaymentLinkRow[]>([]);
  const [meta, setMeta] = useState<PaginationMeta | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reconciling, setReconciling] = useState<string | null>(null);

  const load = useCallback(async () => {
    setIsLoading(true);
    try {
      const page = await paymentGatewayApi.links(filters, pageState.page, pageState.pageSize, sortParam(sort));
      setRows(page.data);
      setMeta(page.meta);
      setError(null);
    } catch (err) {
      setRows([]);
      setMeta(null);
      setError(errorText(err, 'The payment links could not be loaded.'));
    } finally {
      setIsLoading(false);
    }
    // refreshKey is a dependency on purpose: the toolbar's Refresh button.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filters, sort, pageState.page, pageState.pageSize, refreshKey]);

  useDebouncedLoadEffect(load, [load], 250);

  const reconcile = useCallback(
    async (row: PaymentLinkRow) => {
      setReconciling(row.id);
      const result = await toast.run(() => paymentGatewayApi.reconcile(row.id), {
        success: (outcome) => outcome.message,
        failure: 'Razorpay could not be asked about this link.',
      });
      setReconciling(null);
      if (result) await load();
    },
    [toast, load],
  );

  const copy = useCallback(
    async (url: string) => {
      try {
        await navigator.clipboard.writeText(url);
        toast.success('Payment link copied.');
      } catch {
        toast.info(url);
      }
    },
    [toast],
  );

  const isFiltered = filters.status !== '' || filters.subjectType !== '' || filters.search.trim() !== '';

  const columns = useMemo<ColumnDef<PaymentLinkRow>[]>(
    () => [
      {
        id: 'createdAt',
        header: 'Raised',
        enableSorting: true,
        meta: { className: 'text-xs tabular-nums text-foreground' },
        cell: ({ row: { original: row } }) => formatDateTime(row.createdAt),
      },
      {
        id: 'subject',
        header: 'For',
        meta: { className: 'text-xs text-foreground' },
        cell: ({ row: { original: row } }) => (
          <>
            <div className="font-semibold tabular-nums">{row.subjectLabel ?? '—'}</div>
            <div className="text-[11px] text-muted-foreground">
              {row.subjectType === 'sale' ? 'Bill due' : 'Reservation'}
              {row.testMode ? ' • test' : ''}
            </div>
          </>
        ),
      },
      {
        id: 'amount',
        header: 'Amount',
        enableSorting: true,
        meta: { align: 'right', className: 'text-xs tabular-nums font-bold text-foreground' },
        cell: ({ row: { original: row } }) => money(row.amount),
      },
      {
        id: 'status',
        header: 'Status',
        enableSorting: true,
        meta: { className: 'text-xs' },
        cell: ({ row: { original: row } }) => (
          <StatusChip tone={linkStatusTone(row.status)}>{linkStatusLabel(row.status)}</StatusChip>
        ),
      },
      {
        id: 'paidAt',
        header: 'Paid',
        enableSorting: true,
        meta: { className: 'text-xs tabular-nums text-foreground' },
        cell: ({ row: { original: row } }) => (row.paidAt ? formatDateTime(row.paidAt) : '—'),
      },
      {
        id: 'expiresAt',
        header: 'Payable until',
        meta: { className: 'text-xs tabular-nums text-foreground' },
        cell: ({ row: { original: row } }) => (
          <>
            {row.expiresAt ? formatDateTime(row.expiresAt) : '—'}
            {row.lastCheckedAt && (
              <div className="text-[11px] text-muted-foreground">Checked {formatDateTime(row.lastCheckedAt)}</div>
            )}
          </>
        ),
      },
      dateModifiedColumn<PaymentLinkRow>((row) => row.updatedAt, { sortable: true }),
      {
        id: 'actions',
        header: 'Actions',
        meta: { align: 'center' },
        cell: ({ row: { original: row } }) => (
          <RowActions
            label={`Actions for ${row.subjectLabel ?? 'this link'}`}
            actions={[
              {
                label: 'Copy link',
                icon: Copy,
                onSelect: () => void copy(row.shortUrl as string),
                hidden: !(row.shortUrl && row.status === 'created'),
              },
              {
                label: reconciling === row.id ? 'Reconciling…' : 'Reconcile',
                icon: RefreshCw,
                title: 'Ask Razorpay whether this link was paid',
                onSelect: () => void reconcile(row),
                disabled: reconciling === row.id,
                hidden: !(canReconcile && canReconcileLink(row)),
              },
            ]}
          />
        ),
      },
    ],
    [canReconcile, reconciling, reconcile, copy],
  );

  return (
    <div className="space-y-3">
      <DataTableToolbar
        search={filters.search}
        onSearchChange={(value) => setFilters((current) => ({ ...current, search: value }))}
        searchPlaceholder="Invoice number or reservation code…"
        filters={
          <>
            <DataTableFilter
              label="Link status"
              value={filters.status}
              onChange={(value) =>
                setFilters((current) => ({ ...current, status: value as PaymentLinkFilters['status'] }))
              }
              options={LINK_STATUS_OPTIONS}
            />
            <DataTableFilter
              label="Raised for"
              value={filters.subjectType}
              onChange={(value) =>
                setFilters((current) => ({ ...current, subjectType: value as PaymentLinkFilters['subjectType'] }))
              }
              options={SUBJECT_OPTIONS}
              className="w-full sm:w-36"
            />
          </>
        }
        isFiltered={isFiltered}
        onReset={() => setFilters(NO_LINK_FILTERS)}
        onRefresh={onRefresh}
        isRefreshing={isLoading}
      />

      <DataTable
        columns={columns}
        data={rows}
        getRowId={(row) => row.id}
        loading={isLoading}
        noun="links"
        sort={sort}
        onSort={(column) =>
          setSort((current) => toggleSort(current, column as LinkSortColumn, LINK_SORT_DIRECTIONS))
        }
        total={meta?.totalItems ?? rows.length}
        page={pageState.page}
        pageSize={pageState.pageSize}
        onPageChange={pageState.setPage}
        onPageSizeChange={pageState.setPageSize}
        emptyState={
          error ? (
            <span className="inline-flex items-center gap-2 text-danger-emphasis">
              <AlertTriangle className="w-4 h-4" /> {error}
            </span>
          ) : (
            'No payment links match. Links are raised from Invoices, Dues and Online Orders.'
          )
        }
      />
    </div>
  );
}

function EventsTab({ refreshKey, onRefresh }: { refreshKey: number; onRefresh: () => void }) {
  const [status, setStatus] = useState<GatewayEventStatus | ''>('');
  const pageState = usePageState(status);
  const [rows, setRows] = useState<GatewayEventRow[]>([]);
  const [meta, setMeta] = useState<PaginationMeta | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setIsLoading(true);
    try {
      const page = await paymentGatewayApi.events(status, pageState.page, pageState.pageSize);
      setRows(page.data);
      setMeta(page.meta);
      setError(null);
    } catch (err) {
      setRows([]);
      setMeta(null);
      setError(errorText(err, 'The gateway events could not be loaded.'));
    } finally {
      setIsLoading(false);
    }
    // refreshKey is a dependency on purpose: the toolbar's Refresh button.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, pageState.page, pageState.pageSize, refreshKey]);

  useLoadEffect(load, [load]);

  // Event rows are mapped field by field and carry no `updatedAt`.
  const columns = useMemo<ColumnDef<GatewayEventRow>[]>(
    () => [
      {
        id: 'receivedAt',
        header: 'Received',
        meta: { className: 'text-xs tabular-nums text-foreground' },
        cell: ({ row: { original: row } }) => formatDateTime(row.receivedAt),
      },
      {
        id: 'eventType',
        header: 'Event',
        meta: { className: 'text-xs text-foreground' },
        cell: ({ row: { original: row } }) => (
          <>
            <div className="font-semibold">{row.eventType}</div>
            <div className="text-[11px] text-muted-foreground tabular-nums">{row.eventRef}</div>
          </>
        ),
      },
      {
        id: 'entityRef',
        header: 'Link',
        meta: { className: 'text-xs tabular-nums text-foreground' },
        cell: ({ row: { original: row } }) => row.entityRef ?? '—',
      },
      {
        id: 'status',
        header: 'Outcome',
        meta: { className: 'text-xs' },
        cell: ({ row: { original: row } }) => (
          <StatusChip tone={eventStatusTone(row.status)}>{row.status}</StatusChip>
        ),
      },
      {
        id: 'reason',
        header: 'Detail',
        meta: { className: 'text-xs' },
        cell: ({ row: { original: row } }) => (
          <span className={needsReview(row.reason) ? 'text-warning-emphasis font-semibold' : 'text-foreground'}>
            {gatewayReasonLabel(row.reason)}
          </span>
        ),
      },
      {
        id: 'attempts',
        header: 'Attempts',
        meta: { align: 'right', className: 'text-xs tabular-nums text-foreground' },
        cell: ({ row: { original: row } }) => count(row.attempts),
      },
    ],
    [],
  );

  return (
    <div className="space-y-3">
      <DataTableToolbar
        filters={
          <DataTableFilter
            label="Event outcome"
            value={status}
            onChange={(value) => setStatus(value as GatewayEventStatus | '')}
            options={EVENT_STATUS_OPTIONS}
          />
        }
        isFiltered={status !== ''}
        onReset={() => setStatus('')}
        onRefresh={onRefresh}
        isRefreshing={isLoading}
      />

      <DataTable
        columns={columns}
        data={rows}
        getRowId={(row) => row.id}
        loading={isLoading}
        noun="events"
        total={meta?.totalItems ?? rows.length}
        page={pageState.page}
        pageSize={pageState.pageSize}
        onPageChange={pageState.setPage}
        onPageSizeChange={pageState.setPageSize}
        emptyState={
          error ? (
            <span className="inline-flex items-center gap-2 text-danger-emphasis">
              <AlertTriangle className="w-4 h-4" /> {error}
            </span>
          ) : (
            'Razorpay has not sent any events yet. Check the webhook URL and secret above.'
          )
        }
        footerContent={
          <p className="text-[11px] text-muted-foreground">Ids are shortened; payment details are never stored.</p>
        }
      />
    </div>
  );
}
