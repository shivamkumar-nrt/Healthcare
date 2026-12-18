'use client';

import React, { useCallback, useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import {
  AlertTriangle,
  Building2,
  ClipboardList,
  Loader2,
  Lock,
  PackageCheck,
  RefreshCw,
  ShoppingCart,
} from 'lucide-react';
import { useRBAC } from '@/lib/rbacStore';
import { permissionHelp } from '@/lib/permissionHelp';
import { useToast } from '@/lib/toast';
import {
  describeDraftedOrders,
  describeSkippedOrders,
  inventoryApi,
  ReorderReport,
  ReorderSuggestion,
} from '@/lib/pharmacyApi';
import { clampDays, count, money, moneyWhole, showPackQty, showQty, type QtyUnits } from '@/lib/format';
import { lowPharmacyNote, onOrderLabel } from '@/lib/stockCare';
import { useLoadEffect } from '@/lib/useLoadEffect';
import { usePagedRows } from '@/lib/usePagination';
import Pagination from '@/components/Pagination';
import { DataTable, DataTableToolbar } from '@/components/ui/DataTable';
import { buttonClass, inputClass } from '@/components/ui/form';

/** What a row's quantities count: its pack and the loose unit in it. */
function unitsOf(row: ReorderSuggestion): QtyUnits {
  return { unitsPerPack: row.unitsPerPurchaseUnit, packLabel: row.purchaseUnitLabel, unitLabel: row.salesUnitLabel };
}

/** The settings the suggestions open on, and Reset returns to. */
const DEFAULT_WINDOW_DAYS = 30;
const DEFAULT_LEAD_TIME_DAYS = 7;
const DEFAULT_COVER_DAYS = 14;

const URGENCY_TONE: Record<ReorderSuggestion['urgency'], string> = {
  critical: 'bg-danger/20 text-danger-emphasis border-danger/40',
  due: 'bg-warning/20 text-warning-emphasis border-warning/40',
  watch: 'bg-primary/20 text-primary-emphasis border-primary/40',
};

const NO_GROUPS: ReorderReport['groups'] = [];

/**
 * What to buy, and why that number.
 *
 * Two triggers, because either alone gets it wrong: a level-only list misses
 * the fast mover that is above its level but empty by Thursday, and a
 * velocity-only list misses the slow item the clinic must never be out of.
 *
 * The ticked rows go one of two ways: straight onto draft purchase orders at
 * the item master's rate, or onto a purchase indent that asks suppliers for
 * their rates first.
 */
export default function SuggestionsTab({
  onCreateIndent,
}: {
  onCreateIndent: (rows: ReorderSuggestion[]) => void;
}) {
  const { currentUser, hasAccess } = useRBAC();
  const toast = useToast();
  // The suggestions and the orders raised from them are both purchase routes;
  // gating on inventory opened this screen to a 403 for a stock-only role.
  const canManage = hasAccess('CAN_EDIT_PURCHASE_PTR');
  const canOrder = hasAccess('CAN_EDIT_PURCHASE_PTR');

  const [report, setReport] = useState<ReorderReport | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [windowDays, setWindowDays] = useState(DEFAULT_WINDOW_DAYS);
  const [leadTimeDays, setLeadTimeDays] = useState(DEFAULT_LEAD_TIME_DAYS);
  const [coverDays, setCoverDays] = useState(DEFAULT_COVER_DAYS);
  const [isOrdering, setIsOrdering] = useState(false);

  const load = useCallback(async () => {
    if (!canManage) {
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    const data = await inventoryApi.reorderSuggestions({
      windowDays,
      leadTimeDays,
      coverDays,
      groupBySupplier: true,
    });
    setReport(data);
    setSelected(new Set(data.suggestions.map((row) => row.medicineId)));
    setIsLoading(false);
  }, [canManage, windowDays, leadTimeDays, coverDays]);

  useLoadEffect(load, [load]);

  const rows = useMemo(() => {
    const all = report?.suggestions ?? [];
    const term = searchTerm.trim().toLowerCase();
    return term ? all.filter((row) => row.medicineName.toLowerCase().includes(term)) : all;
  }, [report, searchTerm]);

  const paged = usePagedRows(
    rows,
    `${windowDays}|${leadTimeDays}|${coverDays}|${searchTerm.trim()}`,
  );
  const groups = usePagedRows(
    report?.groups ?? NO_GROUPS,
    `${windowDays}|${leadTimeDays}|${coverDays}`,
    10,
  );

  const selectedRows = rows.filter((row) => selected.has(row.medicineId));
  const selectedValue = selectedRows.reduce((sum, row) => sum + row.estimatedCost, 0);

  const toggle = useCallback(
    (medicineId: string) =>
      setSelected((prev) => {
        const next = new Set(prev);
        if (next.has(medicineId)) next.delete(medicineId);
        else next.add(medicineId);
        return next;
      }),
    [],
  );

  const generatePurchaseOrders = async () => {
    if (selectedRows.length === 0) {
      toast.error('Select at least one item.');
      return;
    }
    setIsOrdering(true);
    const created = await toast.run(
      () =>
        inventoryApi.createPurchaseOrdersFromSuggestions({
          medicineIds: selectedRows.map((row) => row.medicineId),
          windowDays,
          leadTimeDays,
          coverDays,
        }),
      {
        success: (result) => describeDraftedOrders(result),
        failure: 'Could not draft the purchase orders.',
      },
    );
    setIsOrdering(false);
    // Items the server skipped (no supplier on record) are said out loud: the
    // success toast alone would imply they were ordered too.
    const notOrdered = describeSkippedOrders(created);
    if (notOrdered) toast.error(notOrdered);
    if (created) void load();
  };

  const isFiltered =
    searchTerm.trim() !== '' ||
    windowDays !== DEFAULT_WINDOW_DAYS ||
    leadTimeDays !== DEFAULT_LEAD_TIME_DAYS ||
    coverDays !== DEFAULT_COVER_DAYS;
  const resetFilters = () => {
    setSearchTerm('');
    setWindowDays(DEFAULT_WINDOW_DAYS);
    setLeadTimeDays(DEFAULT_LEAD_TIME_DAYS);
    setCoverDays(DEFAULT_COVER_DAYS);
  };

  // Worked out from movement, not stored: no Date modified column.
  const columns = useMemo<ColumnDef<ReorderSuggestion>[]>(
    () => [
      {
        id: 'pick',
        header: () => <span className="sr-only">Include</span>,
        meta: { className: 'w-8', headerClassName: 'w-8' },
        cell: ({ row: { original: row } }) => (
          <input
            type="checkbox"
            checked={selected.has(row.medicineId)}
            onChange={() => toggle(row.medicineId)}
            aria-label={`Include ${row.medicineName}`}
            className="w-4 h-4 accent-primary"
          />
        ),
      },
      {
        id: 'medicineName',
        header: 'Medicine',
        cell: ({ row: { original: row } }) => (
          <>
            <div className="font-bold text-foreground">{row.medicineName}</div>
            <span
              className={`inline-block mt-0.5 px-1.5 py-0.5 rounded border text-[11px] font-black ${
                URGENCY_TONE[row.urgency]
              }`}
            >
              {row.urgency}
            </span>
            {lowPharmacyNote(row) && (
              <span className="block mt-0.5 text-[11px] text-warning-emphasis">{lowPharmacyNote(row)}</span>
            )}
          </>
        ),
      },
      {
        id: 'onHandQty',
        header: 'On hand',
        meta: { align: 'center', className: 'tabular-nums' },
        cell: ({ row: { original: row } }) => showQty(row.onHandQty, unitsOf(row)),
      },
      {
        id: 'onOrder',
        header: 'On order',
        meta: { align: 'center', className: 'tabular-nums text-muted-foreground' },
        // Open orders count packs already.
        cell: ({ row: { original: row } }) => onOrderLabel(report?.onOrder, row),
      },
      {
        id: 'reorderLevel',
        header: 'Reorder at',
        meta: { align: 'center', className: 'tabular-nums text-muted-foreground' },
        cell: ({ row: { original: row } }) => showQty(row.reorderLevel, unitsOf(row)),
      },
      {
        id: 'dailyVelocity',
        header: 'Daily use',
        meta: { align: 'center', className: 'tabular-nums' },
        cell: ({ row: { original: row } }) =>
          `${showQty(Math.round(row.dailyVelocity * 10) / 10, unitsOf(row))}/day`,
      },
      {
        id: 'daysOfCover',
        header: 'Cover',
        meta: { align: 'center', className: 'tabular-nums' },
        cell: ({ row: { original: row } }) =>
          row.daysOfCover === null ? '—' : `${count(Math.round(row.daysOfCover))}d`,
      },
      {
        id: 'suggestedQty',
        header: 'Suggested',
        meta: { align: 'center', className: 'tabular-nums font-black text-primary-emphasis' },
        // Ordered in whole packs; older servers send only the loose figure.
        cell: ({ row: { original: row } }) =>
          row.suggestedPacks !== undefined && row.purchaseUnitLabel
            ? showPackQty(row.suggestedPacks, unitsOf(row))
            : showQty(row.suggestedQty, unitsOf(row)),
      },
      {
        id: 'estimatedCost',
        header: 'Cost',
        meta: { align: 'right', className: 'tabular-nums' },
        cell: ({ row: { original: row } }) => money(row.estimatedCost),
      },
      {
        id: 'reason',
        header: 'Why',
        meta: { className: 'text-[11px] text-muted-foreground min-w-56', wrap: true },
        cell: ({ row: { original: row } }) => row.reason,
      },
    ],
    [selected, toggle, report],
  );

  if (!canManage) {
    return (
      <div className="glass-panel p-8 rounded-2xl border border-border bg-card text-center space-y-2">
        <Lock className="w-10 h-10 mx-auto text-muted-foreground" />
        <h2 className="text-foreground font-bold">Reordering is not part of your role</h2>
        <p className="text-xs text-muted-foreground">
          {permissionHelp('raise reorders', currentUser?.role, [
            'tenant:pharmacy.inventory:purchase',
          ])}
        </p>
      </div>
    );
  }

  return (
    <div className="text-foreground font-sans space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-card p-5 rounded-2xl border border-border backdrop-blur-md">
        <div className="flex items-center gap-3">
          <div className="p-2.5 bg-primary/10 border border-primary/30 rounded-xl text-primary-emphasis">
            <RefreshCw className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-foreground">Reorder suggestions</h1>
            <p className="text-xs text-muted-foreground mt-0.5">
              {report
                ? `Sales from ${report.period.from} to ${report.period.to} (${count(report.period.windowDays)} days)`
                : 'Computed from actual movement, not from a fixed level alone.'}
            </p>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
        <div className="glass-card p-4 rounded-2xl border border-border bg-card">
          <div className="text-[11px] font-semibold text-muted-foreground">Items to buy</div>
          <div className="text-lg font-black text-foreground mt-1 tabular-nums">{count(rows.length)}</div>
        </div>
        <div className="glass-card p-4 rounded-2xl border border-border bg-card">
          <div className="text-[11px] font-semibold text-muted-foreground">Critical</div>
          <div className="text-lg font-black text-danger-emphasis mt-1 tabular-nums">
            {count(rows.filter((row) => row.urgency === 'critical').length)}
          </div>
        </div>
        <div className="glass-card p-4 rounded-2xl border border-border bg-card">
          <div className="text-[11px] font-semibold text-muted-foreground">Selected value</div>
          <div className="text-lg font-black text-primary-emphasis mt-1 tabular-nums">
            {moneyWhole(selectedValue)}
          </div>
        </div>
      </div>

      <div className="space-y-3">
        <DataTableToolbar
          search={searchTerm}
          onSearchChange={setSearchTerm}
          searchPlaceholder="Filter by medicine…"
          filters={
            <div className="flex flex-wrap items-center gap-2">
              <label className="flex items-center gap-1.5 text-[13px] font-normal text-muted-foreground">
                window
                <input
                  type="number"
                  min={1}
                  max={365}
                  value={windowDays}
                  onChange={(event) => setWindowDays(clampDays(event.target.value, 1, 365, DEFAULT_WINDOW_DAYS))}
                  aria-label="Sales window in days"
                  className={`${inputClass} h-9 w-16 text-center text-[13px] tabular-nums`}
                />
              </label>
              <label className="flex items-center gap-1.5 text-[13px] font-normal text-muted-foreground">
                lead
                <input
                  type="number"
                  min={0}
                  max={120}
                  value={leadTimeDays}
                  onChange={(event) => setLeadTimeDays(clampDays(event.target.value, 0, 120, 0))}
                  aria-label="Supplier lead time in days"
                  className={`${inputClass} h-9 w-14 text-center text-[13px] tabular-nums`}
                />
              </label>
              <label className="flex items-center gap-1.5 text-[13px] font-normal text-muted-foreground">
                cover
                <input
                  type="number"
                  min={1}
                  max={365}
                  value={coverDays}
                  onChange={(event) => setCoverDays(clampDays(event.target.value, 0, 365, DEFAULT_COVER_DAYS))}
                  aria-label="Days of cover to buy"
                  className={`${inputClass} h-9 w-14 text-center text-[13px] tabular-nums`}
                />
              </label>
            </div>
          }
          isFiltered={isFiltered}
          onReset={resetFilters}
          onRefresh={() => void load()}
          isRefreshing={isLoading}
          actions={
            canOrder ? (
              <>
                <button
                  type="button"
                  onClick={() => onCreateIndent(selectedRows)}
                  disabled={selectedRows.length === 0}
                  className={buttonClass.secondary}
                >
                  <ClipboardList className="w-4 h-4" />
                  Create indent ({count(selectedRows.length)})
                </button>
                <button
                  onClick={() => void generatePurchaseOrders()}
                  disabled={isOrdering || selectedRows.length === 0}
                  className={buttonClass.primary}
                >
                  {isOrdering ? <Loader2 className="w-4 h-4 animate-spin" /> : <ShoppingCart className="w-4 h-4" />}
                  Draft purchase orders ({count(selectedRows.length)})
                </button>
              </>
            ) : undefined
          }
        />

        <DataTable
          columns={columns}
          data={paged.pageRows}
          getRowId={(row) => row.medicineId}
          loading={isLoading}
          loadingText="Working out what to buy…"
          noun="items"
          total={paged.total}
          page={paged.page}
          pageSize={paged.pageSize}
          onPageChange={paged.setPage}
          onPageSizeChange={paged.setPageSize}
          stickyLastColumn={false}
          emptyState="Nothing needs ordering on these settings."
        />
      </div>

      {(report?.groups?.length ?? 0) > 0 && (
        <div className="glass-panel p-4 rounded-2xl border border-border bg-card text-xs space-y-2">
          <h3 className="font-bold text-foreground text-sm border-b border-border pb-2 flex items-center gap-2">
            <Building2 className="w-4 h-4 text-primary-emphasis" /> Grouped by supplier
          </h3>
          {groups.pageRows.map((group, index) => {
            // The server already totals and rounds each group; re-summing here only
            // risks disagreeing with the figure the purchase order is raised on.
            return (
              <div
                key={group.supplierId ?? `ungrouped-${groups.page}-${index}`}
                className="flex items-center justify-between gap-2 py-1.5 border-b border-border"
              >
                <span className="font-bold text-foreground flex items-center gap-1.5">
                  <PackageCheck className="w-3.5 h-3.5 text-muted-foreground" />
                  {group.supplierName}
                </span>
                <span className="tabular-nums text-muted-foreground">
                  {count(group.items.length)} items
                </span>
                <span className="tabular-nums text-primary-emphasis font-bold">
                  {money(group.estimatedCost)}
                </span>
              </div>
            );
          })}
          <Pagination
            page={groups.page}
            pageSize={groups.pageSize}
            total={groups.total}
            onPageChange={groups.setPage}
            noun="suppliers"
            variant="compact"
            hideWhenSinglePage
          />
          {report?.groups.some((group) => !group.supplierId) && (
            <p className="flex gap-1.5 text-[11px] text-warning-emphasis pt-1">
              <AlertTriangle className="w-3 h-3 shrink-0 mt-0.5" />
              Items with no preferred supplier cannot be turned into a purchase order — set one on
              the item first.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
