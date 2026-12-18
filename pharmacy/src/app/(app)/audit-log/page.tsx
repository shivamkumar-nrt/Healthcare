'use client';

import React, { useCallback, useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { AlertTriangle, Lock, ShieldAlert } from 'lucide-react';
import { useRBAC } from '@/lib/rbacStore';
import { permissionHelp } from '@/lib/permissionHelp';
import { complianceApi } from '@/lib/pharmacyApi';
import { count, daysAgoIso, formatDateTime, todayIso } from '@/lib/format';
import { useLoadEffect } from '@/lib/useLoadEffect';
import { usePagedRows } from '@/lib/usePagination';
import Pagination from '@/components/Pagination';
import { DataTable, DataTableToolbar } from '@/components/ui/DataTable';
import { Notice, inputClass } from '@/components/ui/form';

/** The most entries `GET pharmacy/reports/audit-trail` returns in one call. */
const AUDIT_TRAIL_LIMIT = 1000;

interface AuditEntry {
  id: string;
  at: string;
  actorUserId: string;
  actorName: string | null;
  action: string;
  entityType: string;
  entityId: string | null;
  changedFields: string[];
}

interface AuditTrail {
  period: { from: string; to: string };
  rows: AuditEntry[];
  truncated: boolean;
  byEntityType: Array<{ entityType: string; count: number }>;
  byActor: Array<{ actorUserId: string; actorName: string; count: number }>;
}

const EMPTY_ACTORS: AuditTrail['byActor'] = [];

const ACTION_TONE: Record<string, string> = {
  CREATE: 'bg-success/20 text-success-emphasis border-success/40',
  UPDATE: 'bg-primary/20 text-primary-emphasis border-primary/40',
  DELETE: 'bg-danger/20 text-danger-emphasis border-danger/40',
};

function toneFor(action: string): string {
  const upper = action.toUpperCase();
  const match = Object.keys(ACTION_TONE).find((key) => upper.includes(key));
  return match ? ACTION_TONE[match] : 'bg-muted text-foreground border-border';
}

const COLUMNS: ColumnDef<AuditEntry>[] = [
  {
    id: 'at',
    header: 'When',
    meta: { className: 'text-xs tabular-nums text-muted-foreground' },
    cell: ({ row: { original: row } }) => formatDateTime(row.at),
  },
  {
    id: 'actor',
    header: 'Who',
    meta: { className: 'text-xs font-semibold text-foreground' },
    cell: ({ row: { original: row } }) => row.actorName ?? 'Unknown user',
  },
  {
    id: 'action',
    header: 'Action',
    meta: { className: 'text-xs' },
    cell: ({ row: { original: row } }) => (
      <span className={`px-2 py-0.5 rounded-sm border text-[11px] font-black ${toneFor(row.action)}`}>
        {row.action}
      </span>
    ),
  },
  {
    id: 'entityType',
    header: 'Record',
    meta: { className: 'text-xs tabular-nums text-primary-emphasis' },
    cell: ({ row: { original: row } }) => row.entityType.replace(/^pharmacy_/, ''),
  },
  {
    id: 'changedFields',
    header: 'Changed',
    meta: { className: 'text-[11px] text-muted-foreground min-w-48', wrap: true },
    cell: ({ row: { original: row } }) =>
      row.changedFields.length > 0 ? row.changedFields.join(', ') : '—',
  },
];

/**
 * Who changed what, and when.
 *
 * The trail is written by the backend as a side effect of the work itself, so
 * there is nothing here to create or edit — only to read, filter and hand to
 * whoever is asking.
 */
export default function AuditLogPage() {
  const { currentUser, hasAccess } = useRBAC();
  // What the trail's route accepts. The reports permission this used to check
  // is not one of them, so a reports-only role opened the page to a 403.
  const canView = hasAccess('CAN_VIEW_AUDIT_TRAIL');

  const [trail, setTrail] = useState<AuditTrail | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [dateFrom, setDateFrom] = useState(daysAgoIso(7));
  const [dateTo, setDateTo] = useState(todayIso());
  const [entityType, setEntityType] = useState('');
  const [searchTerm, setSearchTerm] = useState('');

  const load = useCallback(async () => {
    if (!canView) {
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    // Tenant-wide: the endpoint takes no branch filter, so this is every
    // pharmacy change in the clinic, not just this counter's.
    const data = await complianceApi.auditTrail({
      dateFrom,
      dateTo,
      limit: AUDIT_TRAIL_LIMIT,
      ...(entityType ? { entityType } : {}),
    });
    setTrail((data as unknown as AuditTrail) ?? null);
    setIsLoading(false);
  }, [canView, dateFrom, dateTo, entityType]);

  useLoadEffect(load, [load]);

  const term = searchTerm.trim().toLowerCase();
  const rows = useMemo(
    () =>
      (trail?.rows ?? []).filter(
        (row) =>
          !term ||
          (row.actorName ?? '').toLowerCase().includes(term) ||
          row.action.toLowerCase().includes(term) ||
          row.entityType.toLowerCase().includes(term) ||
          row.changedFields.join(' ').toLowerCase().includes(term),
      ),
    [trail, term],
  );
  const paged = usePagedRows(rows, `${dateFrom}|${dateTo}|${entityType}|${term}`);
  const actors = usePagedRows(trail?.byActor ?? EMPTY_ACTORS, `${dateFrom}|${dateTo}|${entityType}`, 12);

  const isFiltered =
    term !== '' || entityType !== '' || dateFrom !== daysAgoIso(7) || dateTo !== todayIso();
  const resetFilters = () => {
    setSearchTerm('');
    setEntityType('');
    setDateFrom(daysAgoIso(7));
    setDateTo(todayIso());
  };

  if (!canView) {
    return (
      <div className="glass-panel p-8 rounded-2xl border border-border bg-card text-center space-y-2">
        <Lock className="w-10 h-10 mx-auto text-muted-foreground" />
        <h2 className="text-foreground font-bold">The audit trail is not part of your role</h2>
        <p className="text-xs text-muted-foreground">
          {permissionHelp('see the audit trail', currentUser?.role, [
            'tenant:pharmacy.accounting:read',
            'tenant:pharmacy.inventory:stock',
          ])}
        </p>
      </div>
    );
  }

  return (
    <div className="text-foreground font-sans space-y-5">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-card p-5 rounded-2xl border border-border backdrop-blur-md">
        <div className="flex items-center gap-3">
          <div className="p-2.5 bg-danger/10 border border-danger/30 rounded-xl text-danger-emphasis">
            <ShieldAlert className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-foreground">Pharmacy audit trail</h1>
            <p className="text-xs text-muted-foreground mt-0.5">
              Every pharmacy record change, with who made it.
            </p>
          </div>
        </div>
      </div>

      {trail?.truncated && (
        <Notice tone="warning" icon={AlertTriangle}>
          The list hit its {count(AUDIT_TRAIL_LIMIT)}-row limit — narrow the dates or the record
          type before drawing conclusions from it.
        </Notice>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-4 gap-4">
        <div className="space-y-4">
          <div className="glass-panel p-4 rounded-2xl border border-border bg-card text-xs space-y-2">
            <h3 className="font-bold text-foreground text-sm border-b border-border pb-2">
              By record type
            </h3>
            <button
              onClick={() => setEntityType('')}
              className={`w-full text-left px-2 py-1 rounded font-bold ${
                entityType === '' ? 'bg-primary/20 text-primary-emphasis' : 'text-muted-foreground'
              }`}
            >
              All types
            </button>
            {(trail?.byEntityType ?? []).map((row) => (
              <button
                key={row.entityType}
                onClick={() => setEntityType(row.entityType)}
                className={`w-full flex justify-between gap-2 px-2 py-1 rounded tabular-nums ${
                  entityType === row.entityType
                    ? 'bg-primary/20 text-primary-emphasis'
                    : 'text-foreground hover:bg-muted'
                }`}
              >
                <span className="truncate">{row.entityType.replace(/^pharmacy_/, '')}</span>
                <span className="shrink-0">{count(row.count)}</span>
              </button>
            ))}
          </div>

          <div className="glass-panel p-4 rounded-2xl border border-border bg-card text-xs space-y-2">
            <h3 className="font-bold text-foreground text-sm border-b border-border pb-2">By person</h3>
            {actors.pageRows.map((row) => (
              <div key={row.actorUserId} className="flex justify-between gap-2 tabular-nums">
                <span className="text-foreground truncate">{row.actorName}</span>
                <span className="text-primary-emphasis shrink-0">{count(row.count)}</span>
              </div>
            ))}
            <Pagination
              page={actors.page}
              pageSize={actors.pageSize}
              total={actors.total}
              onPageChange={actors.setPage}
              noun="people"
              variant="compact"
              hideWhenSinglePage
            />
          </div>
        </div>

        <div className="lg:col-span-3 space-y-3">
          <DataTableToolbar
            search={searchTerm}
            onSearchChange={setSearchTerm}
            searchPlaceholder="Filter by person, action or field…"
            filters={
              <div className="flex items-center gap-2 text-[13px] text-muted-foreground">
                <input
                  type="date"
                  value={dateFrom}
                  onChange={(event) => setDateFrom(event.target.value)}
                  aria-label="From date"
                  className={`${inputClass} h-9 w-36 text-[13px] tabular-nums`}
                />
                to
                <input
                  type="date"
                  value={dateTo}
                  onChange={(event) => setDateTo(event.target.value)}
                  aria-label="To date"
                  className={`${inputClass} h-9 w-36 text-[13px] tabular-nums`}
                />
              </div>
            }
            isFiltered={isFiltered}
            onReset={resetFilters}
            onRefresh={() => void load()}
            isRefreshing={isLoading}
          />

          <DataTable
            columns={COLUMNS}
            data={paged.pageRows}
            getRowId={(row) => row.id}
            loading={isLoading}
            loadingText="Loading the trail…"
            noun="entries"
            stickyLastColumn={false}
            total={paged.total}
            page={paged.page}
            pageSize={paged.pageSize}
            onPageChange={paged.setPage}
            onPageSizeChange={paged.setPageSize}
            emptyState="Nothing recorded in this window."
          />
        </div>
      </div>
    </div>
  );
}
