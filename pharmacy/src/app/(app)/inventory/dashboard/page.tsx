'use client';

import React, { useCallback, useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import Link from 'next/link';
import {
  ArrowLeftRight,
  ArrowRight,
  BookOpen,
  Building2,
  Factory,
  Layers,
  LayoutDashboard,
  Lock,
  MapPin,
  Pill,
  RefreshCw,
  Scale,
  SlidersHorizontal,
} from 'lucide-react';
import { useRBAC } from '@/lib/rbacStore';
import {
  inventoryApi,
  locationMastersApi,
  operationsApi,
  stockAlertCount,
  type MedicineSummary,
  type StockTransferRow,
} from '@/lib/pharmacyApi';
import { inventoryStockApi } from '@/lib/api/inventoryStockApi';
import {
  sortRows,
  summariseStockByLocation,
  type CompanyStockRow,
  type CompanyWiseStock,
  type LocationStock,
} from '@/lib/inventoryStock';
import { count, formatDateTime, moneyWhole } from '@/lib/format';
import { toggleSort, type SortDirections, type TableSort } from '@/lib/tableSort';
import { usePersistentSort } from '@/lib/usePersistentSort';
import { useDebouncedLoadEffect, useLoadEffect } from '@/lib/useLoadEffect';
import { usePagedRows } from '@/lib/usePagination';
import { permissionHelp } from '@/lib/permissionHelp';
import { PermissionNote } from '@/components/PermissionNote';
import { buttonClass } from '@/components/ui/form';
import { DataTable, DataTableToolbar } from '@/components/ui/DataTable';
import {
  KpiTile,
  StockPageHeader,
  StockViewsNav,
  TableMessageRow,
  tdClass,
  thClass,
} from '../ledger/stockViewParts';

const LOCATION_TYPE_LABEL: Record<string, string> = {
  pharmacy: 'Pharmacy',
  warehouse: 'Godown',
  department: 'Department store',
};

type CompanyColumn = 'manufacturer' | 'itemCount' | 'stockQty' | 'stockValue' | 'retailValue' | 'lowStockCount';

const COMPANY_SORT: SortDirections<CompanyColumn> = {
  manufacturer: 'ASC',
  itemCount: 'DESC',
  stockQty: 'DESC',
  stockValue: 'DESC',
  retailValue: 'DESC',
  lowStockCount: 'DESC',
};

const QUICK_LINKS = [
  { href: '/inventory/ledger', label: 'Stock ledger', hint: 'Every movement, filtered and exported', icon: BookOpen },
  { href: '/inventory/adjustments', label: 'Adjustments & stock take', hint: 'Corrections and physical counts', icon: SlidersHorizontal },
  { href: '/inventory/valuation', label: 'Stock valuation', hint: 'Four cost bases and closing stock', icon: Scale },
  { href: '/inventory', label: 'Batch stock', hint: 'Batches in stock with expiry buckets', icon: Pill },
  // Pharmacy-to-pharmacy transfers with warehouses off; internal supply with a godown or hub.
  { href: '/transfers', label: 'Transfers', hint: 'Dispatch and receive between pharmacies', icon: ArrowLeftRight, modes: ['off'] },
  { href: '/supply', label: 'Internal supply', hint: 'Requisitions to the godown or hub, and what they send', icon: ArrowLeftRight, modes: ['godown', 'hub'] },
  { href: '/batch-tracking', label: 'Batch tracking', hint: 'One batch from bill to patient', icon: Layers },
] as const;

/**
 * Stock dashboard: what is on hand, where it is, whose range it is, and what
 * is on the road - with the way into each of the other stock views.
 *
 * Every read here is a stock route (`tenant:pharmacy.inventory:stock`), so
 * the screen is gated on that one grant. The catalogue summary and
 * company-wise figures are tenant-wide - the endpoints take no location - and
 * the tiles say so rather than implying they belong to the counter.
 */
export default function StockDashboardPage() {
  const { activePharmacyId, activeBranch, activeClinicBranch, branches, currentUser, hasAccess, stockSupplyMode } =
    useRBAC();
  const canStock = hasAccess('CAN_MANAGE_STOCK');
  const canSeeCosts = hasAccess('CAN_VIEW_COSTS');

  const [summary, setSummary] = useState<MedicineSummary | null>(null);
  const [locations, setLocations] = useState<LocationStock[]>([]);
  // Godowns that belong to the branch being worked in; any other godown is
  // shared (central) or another branch's, and is not this branch's stock.
  const [branchGodownIds, setBranchGodownIds] = useState<Set<string>>(new Set());
  const [incoming, setIncoming] = useState<StockTransferRow[]>([]);
  const [outgoing, setOutgoing] = useState<StockTransferRow[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  const counterIds = useMemo(() => branches.map((counter) => counter.id), [branches]);

  const load = useCallback(async () => {
    if (!canStock) return;
    setIsLoading(true);
    const [summaryData, balances, arriving, leaving, godowns] = await Promise.all([
      inventoryApi.summary(),
      inventoryStockApi.stockBalances(),
      operationsApi.inTransitTransfers(activePharmacyId ? { destinationPharmacyId: activePharmacyId } : {}),
      activePharmacyId
        ? operationsApi.inTransitTransfers({ sourcePharmacyId: activePharmacyId })
        : Promise.resolve([]),
      stockSupplyMode === 'godown' ? locationMastersApi.warehouses(true) : Promise.resolve([]),
    ]);
    setSummary(summaryData);
    setLocations(summariseStockByLocation(balances, counterIds));
    setBranchGodownIds(
      new Set(
        godowns
          .filter((godown) => activeClinicBranch && godown.branchId === activeClinicBranch.id)
          .map((godown) => godown.id),
      ),
    );
    setIncoming(arriving);
    setOutgoing(leaving);
    setIsLoading(false);
  }, [canStock, activePharmacyId, counterIds, stockSupplyMode, activeClinicBranch]);

  useLoadEffect(load, [load]);

  // Company-wise has its own search, so typing does not refetch the rest.
  const [companySearch, setCompanySearch] = useState('');
  const [companies, setCompanies] = useState<CompanyWiseStock | null>(null);
  const [isCompaniesLoading, setIsCompaniesLoading] = useState(true);
  const [companySort, setCompanySort] = usePersistentSort<CompanyColumn>(
    'inventory.dashboard.companies',
    { column: 'stockValue', direction: 'DESC' },
    COMPANY_SORT,
  );

  const loadCompanies = useCallback(async () => {
    if (!canStock) return;
    setIsCompaniesLoading(true);
    setCompanies(await inventoryStockApi.companyWiseStock(companySearch));
    setIsCompaniesLoading(false);
  }, [canStock, companySearch]);

  useDebouncedLoadEffect(loadCompanies, [loadCompanies], 300);

  // Without the costs grant the value column is not there to sort by.
  const effectiveCompanySort: TableSort<CompanyColumn> =
    !canSeeCosts && companySort.column === 'stockValue'
      ? { column: 'retailValue', direction: 'DESC' }
      : companySort;
  const sortedCompanies = useMemo(
    () =>
      sortRows<CompanyStockRow>(
        companies?.companies ?? [],
        (row) => row[effectiveCompanySort.column],
        effectiveCompanySort.direction,
      ),
    [companies, effectiveCompanySort.column, effectiveCompanySort.direction],
  );
  const companyPage = usePagedRows(sortedCompanies, `${companySearch}|${effectiveCompanySort.column}`, 10);
  const onCompanySort = (column: string) =>
    setCompanySort((current) => toggleSort(current, column as CompanyColumn, COMPANY_SORT));

  const companyColumns = useMemo<ColumnDef<CompanyStockRow>[]>(() => {
    const columns: ColumnDef<CompanyStockRow>[] = [
      {
        id: 'manufacturer',
        header: 'Company',
        enableSorting: true,
        meta: { className: 'font-semibold text-foreground' },
        cell: ({ row: { original: row } }) => row.manufacturer,
      },
      {
        id: 'itemCount',
        header: 'Items',
        enableSorting: true,
        meta: { align: 'right', className: 'tabular-nums' },
        cell: ({ row: { original: row } }) => count(row.itemCount),
      },
    ];
    if (canSeeCosts) {
      columns.push({
        id: 'stockValue',
        header: 'At cost',
        enableSorting: true,
        meta: { align: 'right', className: 'tabular-nums text-primary-emphasis' },
        cell: ({ row: { original: row } }) => (row.stockValue === undefined ? '—' : moneyWhole(row.stockValue)),
      });
    }
    columns.push(
      {
        id: 'retailValue',
        header: 'At selling price',
        enableSorting: true,
        meta: { align: 'right', className: 'tabular-nums' },
        cell: ({ row: { original: row } }) => moneyWhole(row.retailValue),
      },
      {
        id: 'lowStockCount',
        header: 'Low / out',
        enableSorting: true,
        meta: { align: 'right', className: 'tabular-nums text-xs' },
        cell: ({ row: { original: row } }) => (
          <>
            <span className={row.lowStockCount > 0 ? 'text-warning-emphasis font-bold' : 'text-muted-foreground'}>
              {count(row.lowStockCount)}
            </span>
            {' / '}
            <span className={row.outOfStockCount > 0 ? 'text-danger-emphasis font-bold' : 'text-muted-foreground'}>
              {count(row.outOfStockCount)}
            </span>
          </>
        ),
      },
    );
    return columns;
  }, [canSeeCosts]);

  if (!canStock) {
    return (
      <PermissionNote>
        {permissionHelp('open the stock dashboard', currentUser?.role, ['tenant:pharmacy.inventory:stock'])}
      </PermissionNote>
    );
  }

  const alerts = stockAlertCount(summary);
  // Items, not units: transfers of different medicines add up to no one count.
  const inTransitItems = new Set(incoming.map((row) => row.medicine?.id ?? row.code)).size;
  // With a branch picked, the figures are that branch's own stock (as the tiles
  // above): its pharmacies, its own godowns and department stores. A godown
  // that serves every branch is listed apart and not counted, or every
  // branch's totals would be the godown's.
  const branchScoped = Boolean(summary?.branchId);
  const isShared = (row: LocationStock) =>
    branchScoped && row.locationType === 'warehouse' && !branchGodownIds.has(row.locationId ?? '');
  const ownLocations = locations.filter((row) => !isShared(row));
  const sharedLocations = locations.filter(isShared);
  // Batches and value, not units: strips and bottles of different items add
  // up to nothing. Share is by value where costs show, else by batches.
  const locationBatches = ownLocations.reduce((sum, row) => sum + row.batchCount, 0);
  const batchesWhere = (type: string) =>
    ownLocations.filter((row) => row.locationType === type).reduce((sum, row) => sum + row.batchCount, 0);
  const valueShare = canSeeCosts && ownLocations.every((row) => row.stockValue !== undefined);
  const locationValue = ownLocations.reduce((sum, row) => sum + (row.stockValue ?? 0), 0);
  const shareOf = (row: LocationStock) =>
    valueShare
      ? locationValue > 0 ? ((row.stockValue ?? 0) / locationValue) * 100 : 0
      : locationBatches > 0 ? (row.batchCount / locationBatches) * 100 : 0;

  return (
    <div className="space-y-6">
      <StockPageHeader
        icon={LayoutDashboard}
        title="Stock dashboard"
        subtitle="What is on hand, where it sits, whose range it is and what is still on the road."
        actions={
          <button
            onClick={() => {
              void load();
              void loadCompanies();
            }}
            className={buttonClass.secondary}
          >
            <RefreshCw className="w-4 h-4" /> Refresh
          </button>
        }
      />

      <StockViewsNav />

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        <KpiTile
          label="Catalogue"
          value={summary ? count(summary.total) : '—'}
          hint={summary ? `${count(summary.inStock)} in stock · ${summary.branchId ? 'this branch' : 'all locations'}` : isLoading ? 'Loading…' : ''}
        />
        <KpiTile
          label="Batches on hand"
          tone="info"
          value={isLoading ? '—' : count(locationBatches)}
          hint={
            isLoading
              ? ''
              : stockSupplyMode === 'godown'
                ? summary?.branchId
                  ? `pharmacies ${count(batchesWhere('pharmacy'))} • branch godowns ${count(batchesWhere('warehouse'))} · shared godowns not counted`
                  : `godown ${count(batchesWhere('warehouse'))} • pharmacies ${count(batchesWhere('pharmacy'))}`
                : `pharmacies ${count(batchesWhere('pharmacy'))}`
          }
        />
        <KpiTile
          label="Stock value (at current purchase price)"
          tone="primary"
          value={
            canSeeCosts ? (
              summary && summary.inventoryValue !== undefined ? moneyWhole(summary.inventoryValue) : '—'
            ) : (
              <span className="inline-flex items-center gap-1.5 text-muted-foreground text-base">
                <Lock className="w-4 h-4" /> Hidden
              </span>
            )
          }
          hint={
            canSeeCosts
              ? `Current purchase price × units · ${summary?.branchId ? 'this branch' : 'all locations'}`
              : 'Needs the costs permission'
          }
        />
        <Link href="/inventory?filter=alerts" className="block hover:opacity-90">
          <KpiTile
            label="Alerts"
            tone="warning"
            value={alerts === null ? '—' : count(alerts)}
            hint={
              summary
                ? `${count(summary.lowStock)} low • ${count(summary.outOfStock)} out • ${count(summary.nearExpiry)} expiring • ${count(summary.expired ?? 0)} expired`
                : ''
            }
          />
        </Link>
        <Link href="/transfers" className="block hover:opacity-90">
          <KpiTile
            label={activePharmacyId ? `In transit to ${activeBranch.name}` : 'In transit'}
            tone="info"
            value={isLoading ? '—' : `${count(incoming.length)} transfers`}
            hint={
              isLoading
                ? ''
                : `${count(inTransitItems)} item${inTransitItems === 1 ? '' : 's'}${activePharmacyId ? ` • ${count(outgoing.length)} sent from here` : ''}`
            }
          />
        </Link>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-5 gap-6">
        {/* Stock by location */}
        <section className="xl:col-span-3 glass-panel rounded-2xl overflow-hidden border border-border">
          <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-border">
            <div>
              <h2 className="text-sm font-bold text-foreground flex items-center gap-2">
                <MapPin className="w-4 h-4 text-primary-emphasis" /> Stock by location
              </h2>
              <p className="text-[11px] text-muted-foreground mt-0.5">
                {stockSupplyMode !== 'godown'
                  ? "This branch's pharmacies and department stores."
                  : branchScoped
                    ? "This branch's pharmacies, its own godowns and department stores. Shared godowns are listed apart."
                    : 'Every pharmacy, godown and department store.'}
              </p>
            </div>
            <span className="text-xs text-muted-foreground tabular-nums">
              <span className="font-bold text-foreground">{count(locationBatches)}</span> batches
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="text-xs font-semibold text-muted-foreground bg-card border-b border-border tracking-wider">
                  <th className={thClass}>Location</th>
                  <th className={`${thClass} text-right`}>Items</th>
                  <th className={`${thClass} text-right`}>Batches</th>
                  <th className={`${thClass} text-right`}>Share</th>
                  <th className={thClass}>Last movement</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border text-sm">
                {ownLocations.length === 0 ? (
                  <TableMessageRow
                    colSpan={5}
                    isLoading={isLoading}
                    empty={
                      sharedLocations.length > 0
                        ? 'Nothing is held in this branch yet; its stock comes from the shared godown below.'
                        : 'No stock is recorded against any location yet.'
                    }
                  />
                ) : (
                  ownLocations.map((row) => {
                    const share = shareOf(row);
                    const isHere = row.locationType === 'pharmacy' && row.locationId === activePharmacyId;
                    return (
                      <tr key={row.key} className="hover:bg-muted transition-all">
                        <td className={tdClass}>
                          <div className="font-semibold text-foreground">
                            {row.label}
                            {isHere && (
                              <span className="ml-2 text-[11px] uppercase tracking-wide text-info-emphasis">
                                this pharmacy
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-muted-foreground">
                            {LOCATION_TYPE_LABEL[row.locationType] ?? row.locationType}
                          </div>
                        </td>
                        <td className={`${tdClass} text-right tabular-nums`}>{count(row.itemCount)}</td>
                        <td className={`${tdClass} text-right tabular-nums font-bold text-foreground`}>
                          {count(row.batchCount)}
                        </td>
                        <td className={`${tdClass} text-right`}>
                          <div className="flex items-center justify-end gap-2">
                            <div className="w-16 h-1.5 rounded-full bg-muted overflow-hidden" aria-hidden>
                              <div className="h-full bg-primary" style={{ width: `${Math.min(100, share)}%` }} />
                            </div>
                            <span className="text-xs tabular-nums text-muted-foreground w-10">
                              {share.toFixed(0)}%
                            </span>
                          </div>
                        </td>
                        <td className={`${tdClass} text-xs text-muted-foreground tabular-nums`}>
                          {formatDateTime(row.lastMovementAt)}
                        </td>
                      </tr>
                    );
                  })
                )}
                {sharedLocations.length > 0 && (
                  <tr className="bg-muted/40">
                    <td colSpan={5} className="px-5 py-2 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                      Shared godowns · serve every branch, not in this branch&apos;s totals
                    </td>
                  </tr>
                )}
                {sharedLocations.map((row) => (
                  <tr key={row.key} className="text-muted-foreground hover:bg-muted transition-all">
                    <td className={tdClass}>
                      <div className="font-semibold">{row.label}</div>
                      <div className="text-[11px]">Shared godown</div>
                    </td>
                    <td className={`${tdClass} text-right tabular-nums`}>{count(row.itemCount)}</td>
                    <td className={`${tdClass} text-right tabular-nums`}>{count(row.batchCount)}</td>
                    <td className={`${tdClass} text-right text-xs`}>—</td>
                    <td className={`${tdClass} text-xs tabular-nums`}>{formatDateTime(row.lastMovementAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* Quick links */}
        <section className="xl:col-span-2 glass-panel rounded-2xl border border-border p-5 space-y-3">
          <h2 className="text-sm font-bold text-foreground flex items-center gap-2">
            <Building2 className="w-4 h-4 text-primary-emphasis" /> Stock views
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-1 gap-2">
            {QUICK_LINKS.filter(
              (link) => !('modes' in link) || (link.modes as readonly string[]).includes(stockSupplyMode),
            ).map((link) => (
              <Link
                key={link.href}
                href={link.href}
                className="group flex items-center gap-3 p-3 rounded-xl border border-border bg-background hover:border-primary transition-colors"
              >
                <span className="w-9 h-9 rounded-lg bg-primary/10 flex items-center justify-center shrink-0">
                  <link.icon className="w-4 h-4 text-primary-emphasis" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold text-foreground">{link.label}</span>
                  <span className="block text-[11px] text-muted-foreground">{link.hint}</span>
                </span>
                <ArrowRight className="w-4 h-4 text-muted-foreground group-hover:text-primary-emphasis" />
              </Link>
            ))}
          </div>
        </section>
      </div>

      {/* Company-wise */}
      <section className="space-y-3">
        <div>
          <h2 className="text-sm font-bold text-foreground flex items-center gap-2">
            <Factory className="w-4 h-4 text-primary-emphasis" /> Company-wise stock
          </h2>
          <p className="text-[11px] text-muted-foreground mt-0.5">
            Grouped by manufacturer, all locations.{' '}
            {companies && (
              <span className="tabular-nums">
                {count(companies.totalCompanies)} companies • {count(companies.totalItems)} items •{' '}
                {canSeeCosts && companies.totalStockValue !== undefined && (
                  <>{moneyWhole(companies.totalStockValue)} at cost • </>
                )}
                {moneyWhole(companies.totalRetailValue)} at selling price
              </span>
            )}
          </p>
        </div>

        <DataTableToolbar
          search={companySearch}
          onSearchChange={setCompanySearch}
          searchPlaceholder="Search a company…"
          isFiltered={companySearch.trim() !== ''}
          onReset={() => setCompanySearch('')}
          onRefresh={() => void loadCompanies()}
          isRefreshing={isCompaniesLoading}
        />

        <DataTable
          columns={companyColumns}
          data={companyPage.pageRows}
          getRowId={(row) => row.manufacturer}
          loading={isCompaniesLoading}
          noun="companies"
          total={companyPage.total}
          page={companyPage.page}
          pageSize={companyPage.pageSize}
          onPageChange={companyPage.setPage}
          onPageSizeChange={companyPage.setPageSize}
          sort={effectiveCompanySort}
          onSort={onCompanySort}
          stickyLastColumn={false}
          emptyState={companySearch.trim() ? 'No company matches that search.' : 'No stock to group yet.'}
        />
      </section>
    </div>
  );
}
