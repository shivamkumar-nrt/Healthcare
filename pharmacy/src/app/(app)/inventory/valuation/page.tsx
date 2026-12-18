'use client';

import React, { Suspense, useCallback, useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { AlertTriangle, Download, Lock, Scale } from 'lucide-react';
import { useRBAC } from '@/lib/rbacStore';
import { pharmacyOptionLabel } from '@/lib/locationLabels';
import { useToast } from '@/lib/toast';
import { inventoryApi, locationMastersApi, type MedicineFacet, type Warehouse } from '@/lib/pharmacyApi';
import { inventoryStockApi } from '@/lib/api/inventoryStockApi';
import { decodeLocation, encodeLocation, sortRows } from '@/lib/inventoryStock';
import {
  closingStockCsv,
  groupClosingStockByItem,
  valuationCsv,
  VALUATION_BASES,
  VALUATION_BASIS_LABELS,
  widestBasis,
  type ClosingStockItem,
  type ClosingStockReport,
  type ValuationBasis,
  type ValuationReport,
  type ValuedItem,
} from '@/lib/inventoryStockValuation';
import { count, formatDate, money, moneyWhole, percent, showQty, todayIso } from '@/lib/format';
import { toggleSort, type SortDirections, type TableSort } from '@/lib/tableSort';
import { usePersistentSort } from '@/lib/usePersistentSort';
import { useDebouncedLoadEffect, useLoadEffect } from '@/lib/useLoadEffect';
import { usePagedRows } from '@/lib/usePagination';
import { permissionHelp } from '@/lib/permissionHelp';
import { PermissionNote } from '@/components/PermissionNote';
import { Notice, Segmented, buttonClass, inputClass } from '@/components/ui/form';
import { DataTable, DataTableFilter, DataTableToolbar } from '@/components/ui/DataTable';
import { KpiTile, StockPageHeader, StockViewsNav, saveCsv } from '../ledger/stockViewParts';

type Tab = 'valuation' | 'closing';

type ValuationColumn = 'medicineName' | 'category' | 'stockQty' | 'weightedAverageUnitCost' | ValuationBasis;

const VALUATION_SORT: SortDirections<ValuationColumn> = {
  medicineName: 'ASC',
  category: 'ASC',
  stockQty: 'DESC',
  weightedAverageUnitCost: 'DESC',
  BatchActual: 'DESC',
  WeightedAverage: 'DESC',
  Fifo: 'DESC',
  Replacement: 'DESC',
};

type ClosingColumn = 'medicineName' | 'category' | 'batchCount' | 'stockQty' | 'stockValue';

const CLOSING_SORT: SortDirections<ClosingColumn> = {
  medicineName: 'ASC',
  category: 'ASC',
  batchCount: 'DESC',
  stockQty: 'DESC',
  stockValue: 'DESC',
};

/**
 * Stock valuation - what the shelf is worth, on the four bases the API
 * computes side by side - and closing stock as it stood on a date.
 *
 * The two reads sit behind different grants: valuation is accounting or
 * costs (`reports/stock-valuation`), closing stock is the stock grant
 * (`reports/closing-stock`). Each tab says which is missing rather than the
 * whole screen refusing. Valuation can be narrowed to one counter or
 * warehouse (valued from that place's balances); closing stock follows the
 * active clinic branch.
 */
function ValuationScreen() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const { activeBranch, activeClinicBranch, branches, currentUser, hasAccess, usesCounters, stockSupplyMode } =
    useRBAC();
  const toast = useToast();
  const branchId = activeBranch.branchId ?? undefined;
  // With a branch selected the API values that branch's counters: a shared
  // warehouse belongs to no branch, so it is a separate choice below.
  const everywhereLabel = usesCounters && branchId ? "This branch's pharmacies" : 'All locations';
  // Godowns exist only in godown mode.
  const canSeeWarehouses = hasAccess('CAN_MANAGE_BRANCHES') && stockSupplyMode === 'godown';

  const canValue = hasAccess('CAN_VIEW_COSTS') || hasAccess('CAN_VIEW_ACCOUNTING');
  const canClosing = hasAccess('CAN_MANAGE_STOCK');
  // Closing stock is a stock route, but its values are costs - and the API
  // leaves them out without costs:read, whatever accounting access says.
  const canSeeClosingValues = hasAccess('CAN_VIEW_COSTS');

  const requested = searchParams.get('tab');
  const tab: Tab = requested === 'closing' || (!canValue && canClosing) ? 'closing' : 'valuation';
  const showTab = (next: Tab) => {
    const params = new URLSearchParams(searchParams.toString());
    if (next === 'closing') params.set('tab', next);
    else params.delete('tab');
    const query = params.toString();
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
  };

  // --- Valuation ----------------------------------------------------------
  const [category, setCategory] = useState('');
  // '' is every location; otherwise `pharmacy:<id>` or `warehouse:<id>`.
  const [location, setLocation] = useState('');
  const [categories, setCategories] = useState<MedicineFacet[]>([]);
  const [basis, setBasis] = useState<ValuationBasis>('BatchActual');
  const [search, setSearch] = useState('');
  const [report, setReport] = useState<ValuationReport | null>(null);
  const [isValuationLoading, setIsValuationLoading] = useState(true);
  const [valuationSort, setValuationSort] = usePersistentSort<ValuationColumn>(
    'inventory.valuation.items',
    { column: 'BatchActual', direction: 'DESC' },
    VALUATION_SORT,
  );

  // The category list is read from the item master, which takes stock, expiry
  // or dispensing - an accountant valuing stock has none of those, and gets
  // the valuation without the category filter rather than a refused request.
  const canReadFacets = hasAccess('CAN_MANAGE_INVENTORY') || hasAccess('CAN_ISSUE_STOCK');
  const loadCategories = useCallback(async () => {
    if (!canValue || !canReadFacets) return;
    const facets = await inventoryApi.medicineFacets();
    setCategories(facets?.categories ?? []);
  }, [canValue, canReadFacets]);
  useLoadEffect(loadCategories, [loadCategories]);

  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const loadWarehouses = useCallback(async () => {
    if (!canValue || !canSeeWarehouses) return;
    setWarehouses(await locationMastersApi.warehouses());
  }, [canValue, canSeeWarehouses]);
  useLoadEffect(loadWarehouses, [loadWarehouses]);

  const place = decodeLocation(location);
  const locationLabel = !place
    ? everywhereLabel
    : place.type === 'pharmacy'
      ? (branches.find((counter) => counter.id === place.id)?.name ?? 'Pharmacy')
      : (warehouses.find((warehouse) => warehouse.id === place.id)?.name ?? 'Warehouse');

  const loadValuation = useCallback(async () => {
    if (!canValue || tab !== 'valuation') return;
    setIsValuationLoading(true);
    const where = decodeLocation(location);
    setReport(
      await inventoryStockApi.stockValuation({
        category,
        ...(where?.type === 'pharmacy' ? { pharmacyId: where.id } : {}),
        ...(where?.type === 'warehouse' ? { warehouseId: where.id } : {}),
      }),
    );
    setIsValuationLoading(false);
  }, [canValue, tab, category, location]);
  useLoadEffect(loadValuation, [loadValuation]);

  const valuationRows = useMemo(() => {
    const term = search.trim().toLowerCase();
    const matching = (report?.rows ?? []).filter(
      (row) =>
        !term ||
        [row.medicineName, row.medicineCode, row.category]
          .filter(Boolean)
          .some((value) => String(value).toLowerCase().includes(term)),
    );
    return sortRows<ValuedItem>(
      matching,
      (row) =>
        (VALUATION_BASES as readonly string[]).includes(valuationSort.column)
          ? row.values[valuationSort.column as ValuationBasis]
          : row[valuationSort.column as 'medicineName' | 'category' | 'stockQty' | 'weightedAverageUnitCost'],
      valuationSort.direction,
    );
  }, [report, search, valuationSort]);
  const valuationPage = usePagedRows(
    valuationRows,
    `${category}|${location}|${search}|${valuationSort.column}:${valuationSort.direction}`,
  );
  const onValuationSort = (column: string) =>
    setValuationSort((current) => toggleSort(current, column as ValuationColumn, VALUATION_SORT));
  const pickBasis = (next: ValuationBasis) => {
    setBasis(next);
    setValuationSort({ column: next, direction: 'DESC' });
  };
  const widest = widestBasis(report?.totals);

  // --- Closing stock ------------------------------------------------------
  const [asOfDate, setAsOfDate] = useState(todayIso());
  const [closing, setClosing] = useState<ClosingStockReport | null>(null);
  const [isClosingLoading, setIsClosingLoading] = useState(true);
  const [closingSearch, setClosingSearch] = useState('');
  const [closingSort, setClosingSort] = usePersistentSort<ClosingColumn>(
    'inventory.valuation.closing',
    { column: 'stockQty', direction: 'DESC' },
    CLOSING_SORT,
  );

  const loadClosing = useCallback(async () => {
    if (!canClosing || tab !== 'closing' || !asOfDate) return;
    setIsClosingLoading(true);
    setClosing(await inventoryStockApi.closingStock(asOfDate, branchId));
    setIsClosingLoading(false);
  }, [canClosing, tab, asOfDate, branchId]);
  useDebouncedLoadEffect(loadClosing, [loadClosing], 300);

  const closingItems = useMemo(() => groupClosingStockByItem(closing?.rows ?? []), [closing]);
  const effectiveClosingSort: TableSort<ClosingColumn> =
    !canSeeClosingValues && closingSort.column === 'stockValue'
      ? { column: 'stockQty', direction: 'DESC' }
      : closingSort;
  const closingRows = useMemo(() => {
    const term = closingSearch.trim().toLowerCase();
    const matching = closingItems.filter(
      (row) =>
        !term ||
        [row.medicineName, row.medicineCode, row.category, ...row.batchNumbers]
          .filter(Boolean)
          .some((value) => String(value).toLowerCase().includes(term)),
    );
    return sortRows<ClosingStockItem>(
      matching,
      (row) => row[effectiveClosingSort.column],
      effectiveClosingSort.direction,
    );
  }, [closingItems, closingSearch, effectiveClosingSort.column, effectiveClosingSort.direction]);
  const closingPage = usePagedRows(
    closingRows,
    `${asOfDate}|${branchId ?? ''}|${closingSearch}|${effectiveClosingSort.column}:${effectiveClosingSort.direction}`,
  );
  const onClosingSort = (column: string) =>
    setClosingSort((current) => toggleSort(current, column as ClosingColumn, CLOSING_SORT));

  const categoryOptions = useMemo(
    () => [
      { value: '', label: 'All categories' },
      ...categories.map((facet) => ({ value: facet.value, label: `${facet.value} (${count(facet.count)})` })),
    ],
    [categories],
  );
  // Pharmacies, then godowns; one flat list, so each godown says what it is.
  const locationOptions = useMemo(
    () => [
      { value: '', label: everywhereLabel },
      ...branches.map((counter) => ({
        value: encodeLocation({ type: 'pharmacy', id: counter.id }),
        label: pharmacyOptionLabel(counter, stockSupplyMode),
      })),
      ...warehouses.map((warehouse) => ({
        value: encodeLocation({ type: 'warehouse', id: warehouse.id }),
        label: `${warehouse.name} (godown)`,
      })),
    ],
    [everywhereLabel, branches, warehouses, stockSupplyMode],
  );

  const isValuationFiltered = search.trim() !== '' || category !== '' || location !== '';
  const resetValuation = () => {
    setSearch('');
    setCategory('');
    setLocation('');
  };
  const isClosingFiltered = closingSearch.trim() !== '' || asOfDate !== todayIso();
  const resetClosing = () => {
    setClosingSearch('');
    setAsOfDate(todayIso());
  };

  const valuationColumns = useMemo<ColumnDef<ValuedItem>[]>(
    () => [
      {
        id: 'medicineName',
        header: 'Item',
        enableSorting: true,
        cell: ({ row: { original: row } }) => (
          <>
            <div className="font-semibold text-foreground">
              {row.medicineName}
              {row.hasUncostedStock && (
                <span
                  className="ml-2 text-[11px] text-warning-emphasis font-bold"
                  title="Some units have no batch cost; batch actual values them at zero."
                >
                  uncosted
                </span>
              )}
            </div>
            <div className="text-xs text-muted-foreground tabular-nums">{row.medicineCode}</div>
          </>
        ),
      },
      {
        id: 'category',
        header: 'Category',
        enableSorting: true,
        meta: { className: 'text-xs text-foreground' },
        cell: ({ row: { original: row } }) => row.category ?? '—',
      },
      {
        id: 'stockQty',
        header: 'Qty',
        enableSorting: true,
        meta: { align: 'right', className: 'tabular-nums font-bold text-foreground whitespace-nowrap' },
        cell: ({ row: { original: row } }) =>
          showQty(row.stockQty, { unitsPerPack: row.unitsPerPurchaseUnit, packLabel: row.purchaseUnitLabel, unitLabel: row.salesUnitLabel }),
      },
      {
        id: 'weightedAverageUnitCost',
        header: 'Avg cost',
        enableSorting: true,
        meta: { align: 'right', className: 'tabular-nums text-muted-foreground' },
        cell: ({ row: { original: row } }) => money(row.weightedAverageUnitCost),
      },
      ...VALUATION_BASES.map(
        (key): ColumnDef<ValuedItem> => ({
          id: key,
          header: VALUATION_BASIS_LABELS[key].short,
          enableSorting: true,
          meta: {
            align: 'right',
            className: `tabular-nums ${key === basis ? 'font-bold text-primary-emphasis' : 'text-foreground'}`,
          },
          cell: ({ row: { original: row } }) => money(row.values[key]),
        }),
      ),
    ],
    [basis],
  );

  const closingColumns = useMemo<ColumnDef<ClosingStockItem>[]>(() => {
    const columns: ColumnDef<ClosingStockItem>[] = [
      {
        id: 'medicineName',
        header: 'Item',
        enableSorting: true,
        cell: ({ row: { original: row } }) => (
          <>
            <div className="font-semibold text-foreground">{row.medicineName}</div>
            <div className="text-xs text-muted-foreground tabular-nums">{row.medicineCode}</div>
          </>
        ),
      },
      {
        id: 'category',
        header: 'Category',
        enableSorting: true,
        meta: { className: 'text-xs text-foreground' },
        cell: ({ row: { original: row } }) => row.category ?? '—',
      },
      {
        id: 'batchCount',
        header: 'Batches',
        enableSorting: true,
        meta: { align: 'right', className: 'tabular-nums text-muted-foreground' },
        cell: ({ row: { original: row } }) => (
          <>
            {count(row.batchCount)}
            {row.batchNumbers.length > 0 && (
              <div className="text-[11px] max-w-48 ml-auto truncate" title={row.batchNumbers.join(', ')}>
                {row.batchNumbers.join(', ')}
              </div>
            )}
          </>
        ),
      },
      {
        id: 'stockQty',
        header: 'Qty',
        enableSorting: true,
        meta: { align: 'right', className: 'tabular-nums font-bold whitespace-nowrap' },
        cell: ({ row: { original: row } }) => (
          <span className={row.stockQty < 0 ? 'text-danger-emphasis' : 'text-foreground'}>
            {showQty(row.stockQty, { unitsPerPack: row.unitsPerPurchaseUnit, packLabel: row.purchaseUnitLabel, unitLabel: row.salesUnitLabel })}
          </span>
        ),
      },
    ];
    if (canSeeClosingValues) {
      columns.push(
        {
          id: 'unitCost',
          header: 'Unit cost',
          meta: { align: 'right', className: 'tabular-nums text-muted-foreground' },
          cell: ({ row: { original: row } }) => (row.unitCost === undefined ? '—' : money(row.unitCost)),
        },
        {
          id: 'stockValue',
          header: 'Value',
          enableSorting: true,
          meta: { align: 'right', className: 'tabular-nums text-primary-emphasis font-bold' },
          cell: ({ row: { original: row } }) => (row.stockValue === undefined ? '—' : money(row.stockValue)),
        },
      );
    }
    return columns;
  }, [canSeeClosingValues]);

  if (!canValue && !canClosing) {
    return (
      <PermissionNote>
        {permissionHelp('open stock valuation', currentUser?.role, [
          'tenant:pharmacy.costs:read',
          'tenant:pharmacy.accounting:read',
          'tenant:pharmacy.inventory:stock',
        ])}
      </PermissionNote>
    );
  }

  const exportCurrent = () => {
    if (tab === 'valuation') {
      if (valuationRows.length === 0) {
        toast.info('Nothing to export.');
        return;
      }
      saveCsv(`stock-valuation-${todayIso()}.csv`, valuationCsv(valuationRows));
    } else {
      if (closingRows.length === 0) {
        toast.info('Nothing to export.');
        return;
      }
      saveCsv(`closing-stock-${asOfDate}.csv`, closingStockCsv(closingRows, { includeCosts: canSeeClosingValues }));
    }
  };

  return (
    <div className="space-y-6">
      <StockPageHeader
        icon={Scale}
        title="Stock valuation"
        subtitle="What the stock is worth on each costing basis, and closing stock as it stood on any date."
        actions={
          <button onClick={exportCurrent} className={buttonClass.secondary}>
            <Download className="w-4 h-4" /> Export CSV
          </button>
        }
      />

      <StockViewsNav />

      <div className="w-full sm:w-96">
        <Segmented<Tab>
          ariaLabel="Report"
          value={tab}
          onChange={showTab}
          options={[
            { value: 'valuation', label: 'Valuation' },
            { value: 'closing', label: 'Closing stock' },
          ]}
        />
      </div>

      {tab === 'valuation' ? (
        !canValue ? (
          <PermissionNote>
            {permissionHelp('see stock valuation', currentUser?.role, [
              'tenant:pharmacy.costs:read',
              'tenant:pharmacy.accounting:read',
            ])}
          </PermissionNote>
        ) : (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {VALUATION_BASES.map((key) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => pickBasis(key)}
                  aria-pressed={basis === key}
                  className={`text-left rounded-2xl transition-all ${
                    basis === key ? 'ring-2 ring-primary' : 'hover:ring-1 hover:ring-border'
                  }`}
                >
                  <KpiTile
                    label={VALUATION_BASIS_LABELS[key].short}
                    tone={basis === key ? 'primary' : 'foreground'}
                    value={report ? moneyWhole(report.totals[key]) : '—'}
                    hint={VALUATION_BASIS_LABELS[key].hint}
                  />
                </button>
              ))}
            </div>

            {report && (
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
                <Notice tone={report.basisSpreadPercent >= 10 ? 'warning' : 'info'} className="lg:col-span-2">
                  Bases differ by <strong className="tabular-nums">{percent(report.basisSpreadPercent, 2)}</strong> of
                  batch actual
                  {widest && widest !== 'BatchActual' ? (
                    <> - widest on {VALUATION_BASIS_LABELS[widest].short.toLowerCase()}</>
                  ) : null}
                  .{' '}
                  {report.basisSpreadPercent >= 10
                    ? 'At this spread the closing-stock figure depends on which basis the books declare.'
                    : report.basisSpreadPercent >= 1
                      ? 'Worth stating which basis the books use.'
                      : 'Under a percent: the choice of basis hardly matters here.'}
                </Notice>
                <Notice tone={report.uncostedItemCount > 0 ? 'warning' : 'muted'} icon={AlertTriangle}>
                  <span className="tabular-nums">
                    {count(report.itemCount)} items.{' '}
                    {report.uncostedItemCount > 0
                      ? `${count(report.uncostedItemCount)} carry stock with no batch cost - valued at zero on batch actual.`
                      : 'Every unit has a batch cost behind it.'}
                  </span>
                </Notice>
              </div>
            )}

            <div className="space-y-3">
              <DataTableToolbar
                search={search}
                onSearchChange={setSearch}
                searchPlaceholder="Find an item by name or code…"
                filters={
                  <>
                    <DataTableFilter
                      label="Category"
                      value={category}
                      onChange={setCategory}
                      options={categoryOptions}
                      className="w-full sm:w-52"
                    />
                    <DataTableFilter
                      label="Location"
                      value={location}
                      onChange={setLocation}
                      options={locationOptions}
                      className="w-full sm:w-52"
                    />
                  </>
                }
                isFiltered={isValuationFiltered}
                onReset={resetValuation}
                onRefresh={() => void loadValuation()}
                isRefreshing={isValuationLoading}
              />

              <DataTable
                columns={valuationColumns}
                data={valuationPage.pageRows}
                getRowId={(row) => row.medicineId}
                loading={isValuationLoading}
                loadingText="Valuing stock…"
                noun="items"
                total={valuationPage.total}
                page={valuationPage.page}
                pageSize={valuationPage.pageSize}
                onPageChange={valuationPage.setPage}
                onPageSizeChange={valuationPage.setPageSize}
                sort={valuationSort}
                onSort={onValuationSort}
                stickyLastColumn={false}
                emptyState={search.trim() || category ? 'No item matches.' : 'No stock to value.'}
                footerContent={
                  report && valuationRows.length > 0 && !search.trim() ? (
                    <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-sm font-bold text-foreground tabular-nums">
                      <span>
                        Total{category ? ` • ${category}` : ''}
                        {place ? ` • ${locationLabel}` : ''}
                      </span>
                      <span>
                        <span className="text-xs font-semibold text-muted-foreground">Units</span> {count(report.stockQty)}
                      </span>
                      {VALUATION_BASES.map((key) => (
                        <span key={key} className={key === basis ? 'text-primary-emphasis' : ''}>
                          <span className="text-xs font-semibold text-muted-foreground">
                            {VALUATION_BASIS_LABELS[key].short}
                          </span>{' '}
                          {money(report.totals[key])}
                        </span>
                      ))}
                    </div>
                  ) : undefined
                }
              />
            </div>
          </>
        )
      ) : !canClosing ? (
        <PermissionNote>
          {permissionHelp('see closing stock', currentUser?.role, ['tenant:pharmacy.inventory:stock'])}
        </PermissionNote>
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <KpiTile
              label={`Closing stock on ${formatDate(asOfDate)}`}
              tone="info"
              value={closing ? count(closing.totals.stockQty) : '—'}
              hint={branchId ? `Units, ${activeClinicBranch?.name ?? 'this branch'}` : 'Units, all locations'}
            />
            <KpiTile label="Items" value={closing ? count(closingItems.length) : '—'} hint={closing ? `${count(closing.totals.lineCount)} batch lines` : ''} />
            <KpiTile
              label="Value"
              tone="primary"
              value={
                canSeeClosingValues ? (
                  closing && closing.totals.stockValue !== undefined ? moneyWhole(closing.totals.stockValue) : '—'
                ) : (
                  <span className="inline-flex items-center gap-1.5 text-muted-foreground text-base">
                    <Lock className="w-4 h-4" /> Hidden
                  </span>
                )
              }
              hint={
                canSeeClosingValues
                  ? `At ${closing?.valuationBasis ?? 'current purchase price'} - not historic cost`
                  : 'Needs the costs permission'
              }
            />
          </div>

          <Notice tone="muted">
            Rebuilt from today&apos;s balances by reversing every movement after the date, so it is right even for
            stock older than the ledger. Values use each item&apos;s current purchase price.
          </Notice>

          <div className="space-y-3">
            <DataTableToolbar
              search={closingSearch}
              onSearchChange={setClosingSearch}
              searchPlaceholder="Find an item by name, code or batch…"
              filters={
                <label className="flex items-center gap-2 text-[13px] text-muted-foreground">
                  As at the end of
                  <input
                    type="date"
                    value={asOfDate}
                    max={todayIso()}
                    onChange={(event) => setAsOfDate(event.target.value)}
                    aria-label="As at the end of"
                    className={`${inputClass} h-9 w-40 text-[13px] tabular-nums`}
                  />
                </label>
              }
              isFiltered={isClosingFiltered}
              onReset={resetClosing}
              onRefresh={() => void loadClosing()}
              isRefreshing={isClosingLoading}
            />

            <DataTable
              columns={closingColumns}
              data={closingPage.pageRows}
              getRowId={(row) => row.medicineId}
              loading={isClosingLoading}
              loadingText="Rebuilding closing stock…"
              noun="items"
              total={closingPage.total}
              page={closingPage.page}
              pageSize={closingPage.pageSize}
              onPageChange={closingPage.setPage}
              onPageSizeChange={closingPage.setPageSize}
              sort={effectiveClosingSort}
              onSort={onClosingSort}
              stickyLastColumn={false}
              emptyState={closingSearch.trim() ? 'No item matches.' : 'No stock on hand at that date.'}
            />
          </div>
        </>
      )}
    </div>
  );
}

export default function StockValuationPage() {
  return (
    <Suspense fallback={<div className="text-xs text-muted-foreground">Loading valuation…</div>}>
      <ValuationScreen />
    </Suspense>
  );
}
