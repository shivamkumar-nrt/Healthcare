'use client';

import React, { useCallback, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { ColumnDef } from '@tanstack/react-table';
import {
  AlertTriangle,
  ArrowLeft,
  BookOpen,
  Boxes,
  Building2,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  ClipboardList,
  Info,
  Loader2,
  Pencil,
  Search,
  Store,
  Truck,
  Users,
  Warehouse as WarehouseIcon,
} from 'lucide-react';
import { useRBAC } from '@/lib/rbacStore';
import { locationMastersApi, operationsApi, type Warehouse } from '@/lib/pharmacyApi';
import { inventoryStockApi } from '@/lib/api/inventoryStockApi';
import type { LedgerMovement, StockBalanceRow } from '@/lib/inventoryStock';
import {
  supplyApi,
  type DispatchNote,
  type Requisition,
  type WarehouseStaffMember,
} from '@/lib/api/supplyApi';
import { count, formatDate, formatDateTime, money, showQty, totalInPacks, type QtyUnits } from '@/lib/format';
import { useLoadEffect } from '@/lib/useLoadEffect';
import { usePagedRows } from '@/lib/usePagination';
import { permissionHelp } from '@/lib/permissionHelp';
import Pagination from '@/components/Pagination';
import { PermissionNote } from '@/components/PermissionNote';
import { DataTable, DataTableToolbar, dateModifiedColumn } from '@/components/ui/DataTable';
import { Notice, SelectBox, buttonClass, inputClass } from '@/components/ui/form';
import { StaffModal, WarehouseForm } from './WarehouseDialogs';

type Tab = 'inventory' | 'movements' | 'supply' | 'pharmacies' | 'details';
type StockFilter = 'all' | 'near' | 'expired' | 'reorder';

const NEAR_EXPIRY_DAYS = 90;

const todayIso = () => new Date().toISOString().slice(0, 10);

function daysUntil(expiry: string | null | undefined, today: string): number | null {
  if (!expiry) return null;
  return Math.round(
    (Date.parse(`${expiry.slice(0, 10)}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000,
  );
}

function expiryTone(days: number | null): string {
  if (days === null) return 'text-muted-foreground';
  if (days < 0) return 'text-danger-emphasis font-semibold';
  if (days <= 30) return 'text-danger-emphasis';
  if (days <= NEAR_EXPIRY_DAYS) return 'text-warning-emphasis';
  return 'text-foreground';
}

function Tile({
  label,
  value,
  tone = 'border-border bg-card',
}: {
  label: string;
  value: string;
  tone?: string;
}) {
  return (
    <div className={`rounded-xl border p-3 ${tone}`}>
      <p className="text-[11px] uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className="text-base font-bold text-foreground tabular-nums">{value}</p>
    </div>
  );
}

function DetailItem({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div>
      <dt className="text-[11px] uppercase tracking-wide text-muted-foreground">{label}</dt>
      <dd className="text-[13px] text-foreground">{value || '—'}</dd>
    </div>
  );
}

/**
 * One godown, opened from the Warehouses list: who and where it is, what it
 * holds batch by batch, every movement through it, the requisitions and
 * cartons it handles, and the pharmacies it supplies.
 */
export default function WarehouseDetail({ warehouseId }: { warehouseId: string }) {
  const { currentUser, hasAccess, stockSupplyMode } = useRBAC();
  const canManage = hasAccess('CAN_MANAGE_BRANCHES');
  const canSeeCosts = hasAccess('CAN_VIEW_COSTS');

  const [warehouse, setWarehouse] = useState<Warehouse | null>(null);
  const [balances, setBalances] = useState<StockBalanceRow[]>([]);
  const [requisitions, setRequisitions] = useState<Requisition[]>([]);
  const [dispatches, setDispatches] = useState<DispatchNote[]>([]);
  const [pharmacies, setPharmacies] = useState<Array<{ id: string; name: string; branchName: string }>>([]);
  const [staff, setStaff] = useState<WarehouseStaffMember[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [tab, setTab] = useState<Tab>('inventory');
  const [isEditing, setIsEditing] = useState(false);
  const [isStaffOpen, setIsStaffOpen] = useState(false);

  const load = useCallback(async () => {
    if (!canManage) {
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    setError(null);
    try {
      const record = await locationMastersApi.getWarehouse(warehouseId);
      setWarehouse(record);
      // The rest is best-effort: a clinic with multiple pharmacies off has no
      // supply, and a role without stock rights reads no balances.
      const [stock, reqs, notes, pharmacyRows, staffRows] = await Promise.all([
        record.isActive
          ? inventoryStockApi.stockBalances({ warehouseId, locationType: 'warehouse' })
          : Promise.resolve([] as StockBalanceRow[]),
        supplyApi.listRequisitions({ sourceWarehouseId: warehouseId }).catch(() => [] as Requisition[]),
        supplyApi.listDispatchNotes({ warehouseId }).catch(() => [] as DispatchNote[]),
        operationsApi.listPharmacies({ includeInactive: true }),
        supplyApi.listStaff(warehouseId).catch(() => [] as WarehouseStaffMember[]),
      ]);
      setBalances(stock);
      setRequisitions(reqs);
      setDispatches(notes);
      setPharmacies(
        pharmacyRows
          .filter((row) => row.warehouseId === warehouseId && row.stockMode === 'fed')
          .map((row) => ({
            id: String(row.id),
            name: String(row.name ?? row.code ?? 'Unnamed pharmacy'),
            branchName: String(row.branchName ?? ''),
          })),
      );
      setStaff(staffRows);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'This godown could not be loaded.');
    } finally {
      setIsLoading(false);
    }
  }, [canManage, warehouseId]);
  useLoadEffect(load, [load]);

  const today = todayIso();
  const held = useMemo(() => balances.filter((row) => Number(row.stockQty) !== 0), [balances]);
  const figures = useMemo(() => {
    const items = new Set(held.map((row) => row.medicineId));
    let value = 0;
    let near = 0;
    let expired = 0;
    const byItem = new Map<string, { qty: number; reorder: number }>();
    for (const row of held) {
      const qty = Number(row.stockQty);
      value += qty * Number(row.purchasePrice ?? 0);
      const days = daysUntil(row.expiryDate, today);
      if (days !== null && days < 0) expired += 1;
      else if (days !== null && days <= NEAR_EXPIRY_DAYS) near += 1;
      const item = byItem.get(row.medicineId) ?? { qty: 0, reorder: Number(row.reorderLevel ?? 0) };
      item.qty += qty;
      byItem.set(row.medicineId, item);
    }
    const belowReorder = [...byItem.values()].filter((item) => item.reorder > 0 && item.qty <= item.reorder).length;
    return { items: items.size, batches: held.length, value, near, expired, belowReorder, byItem };
  }, [held, today]);

  const openRequisitions = requisitions.filter((row) =>
    ['Submitted', 'Approved', 'Partially Dispatched'].includes(row.status),
  );
  const onTheRoad = dispatches.filter((row) => row.status === 'In Transit');

  if (stockSupplyMode !== 'godown') {
    return (
      <Notice tone="info">
        {stockSupplyMode === 'hub'
          ? 'Warehouse management runs a hub: the master pharmacy receives all stock, so there are no godowns.'
          : 'Warehouse management is off: each pharmacy receives its own stock, so there are no godowns.'}{' '}
        Change it under Settings → Warehouse management.
      </Notice>
    );
  }

  if (!canManage) {
    return (
      <PermissionNote>
        {permissionHelp('open a warehouse', currentUser?.role, ['tenant:pharmacy:multi-location'])}
      </PermissionNote>
    );
  }

  if (isLoading && !warehouse) {
    return (
      <p className="p-6 text-sm text-muted-foreground flex items-center gap-2">
        <Loader2 className="w-4 h-4 animate-spin" /> Loading godown…
      </p>
    );
  }

  if (!warehouse) {
    return (
      <div className="space-y-4">
        <BackLink />
        <Notice tone="danger">{error ?? 'This godown was not found.'}</Notice>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <Link href="/warehouses" className="hover:text-foreground hover:underline">
          Warehouses
        </Link>
        <ChevronRight className="w-3 h-3" />
        <span className="text-foreground font-semibold">{warehouse.name}</span>
      </nav>

      <header className="bg-card border border-border rounded-xl p-5 flex flex-col md:flex-row md:items-start justify-between gap-4">
        <div className="flex items-start gap-3 min-w-0">
          <div className="w-11 h-11 rounded-xl bg-info/10 text-info flex items-center justify-center shrink-0">
            <WarehouseIcon className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h1 className="text-lg font-bold text-foreground flex flex-wrap items-center gap-2">
              {warehouse.name}
              {warehouse.isDefault && (
                <span className="text-[11px] uppercase tracking-wide text-info">default</span>
              )}
              <span
                className={`text-[11px] font-semibold rounded-full px-2 py-0.5 ${
                  warehouse.isActive ? 'bg-success/10 text-success-emphasis' : 'bg-muted text-muted-foreground'
                }`}
              >
                {warehouse.isActive ? 'Active' : 'Inactive'}
              </span>
            </h1>
            <p className="text-xs text-muted-foreground mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="tabular-nums">{warehouse.code}</span>
              <span className="inline-flex items-center gap-1">
                <Building2 className="w-3 h-3" />
                {warehouse.branchName ?? 'Central (serves every branch)'}
              </span>
              {warehouse.managerName && <span>Manager: {warehouse.managerName}</span>}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button onClick={() => setIsStaffOpen(true)} className={buttonClass.secondary}>
            <Users className="w-4 h-4" /> Staff ({count(staff.length)})
          </button>
          <button onClick={() => setIsEditing(true)} className={buttonClass.secondary}>
            <Pencil className="w-4 h-4" /> Edit
          </button>
          <Link href="/supply" className={buttonClass.primary}>
            <Truck className="w-4 h-4" /> Internal supply
          </Link>
        </div>
      </header>

      {error && <Notice tone="warning">{error}</Notice>}
      {!warehouse.isActive && (
        <Notice tone="info">This godown is inactive. Its stock is not listed until it is switched back on.</Notice>
      )}

      <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-7 gap-3">
        <Tile label="Items held" value={count(figures.items)} />
        {/* Batches, not units: strips and bottles of different items add up to nothing. */}
        <Tile label="Batches held" value={count(figures.batches)} />
        <Tile label="Value at cost" value={canSeeCosts ? money(figures.value) : '—'} />
        <Tile
          label={`Expiring ≤ ${NEAR_EXPIRY_DAYS} days`}
          value={count(figures.near)}
          tone={figures.near ? 'border-warning/40 bg-warning/10' : undefined}
        />
        <Tile
          label="Expired batches"
          value={count(figures.expired)}
          tone={figures.expired ? 'border-danger/40 bg-danger/10' : undefined}
        />
        <Tile
          label="At / below reorder"
          value={count(figures.belowReorder)}
          tone={figures.belowReorder ? 'border-warning/40 bg-warning/10' : undefined}
        />
        <Tile label="Open requisitions" value={count(openRequisitions.length)} />
      </div>

      <div
        role="tablist"
        aria-label={`${warehouse.name} sections`}
        className="flex h-9 items-center gap-1 bg-background p-1 rounded-lg border border-border overflow-x-auto"
      >
        {(
          [
            { key: 'inventory', label: `Inventory (${count(figures.items)} items)`, icon: Boxes },
            { key: 'movements', label: 'Movements', icon: BookOpen },
            { key: 'supply', label: `Supply (${count(openRequisitions.length + onTheRoad.length)})`, icon: Truck },
            { key: 'pharmacies', label: `Pharmacies & staff (${count(pharmacies.length)})`, icon: Store },
            { key: 'details', label: 'Details', icon: Info },
          ] as const
        ).map((item) => {
          const active = tab === item.key;
          const Icon = item.icon;
          return (
            <button
              key={item.key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setTab(item.key)}
              className={`shrink-0 h-full px-3 rounded-md text-xs font-bold transition-all flex items-center gap-1.5 ${
                active ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <Icon className="w-3.5 h-3.5" /> {item.label}
            </button>
          );
        })}
      </div>

      {tab === 'inventory' && (
        <InventoryTab
          warehouseId={warehouse.id}
          rows={held}
          byItem={figures.byItem}
          today={today}
          canSeeCosts={canSeeCosts}
          isLoading={isLoading}
        />
      )}
      {tab === 'movements' && <MovementsTab warehouseId={warehouse.id} canSeeCosts={canSeeCosts} />}
      {tab === 'supply' && (
        <SupplyTab
          requisitions={requisitions}
          dispatches={dispatches}
          isLoading={isLoading}
          onRefresh={() => void load()}
        />
      )}
      {tab === 'pharmacies' && (
        <PharmaciesTab pharmacies={pharmacies} staff={staff} onEditStaff={() => setIsStaffOpen(true)} />
      )}
      {tab === 'details' && <DetailsTab warehouse={warehouse} />}

      {isEditing && (
        <WarehouseForm
          record={warehouse}
          onClose={() => setIsEditing(false)}
          onSaved={async () => {
            setIsEditing(false);
            await load();
          }}
        />
      )}
      {isStaffOpen && (
        <StaffModal
          warehouse={warehouse}
          onClose={() => {
            setIsStaffOpen(false);
            void load();
          }}
        />
      )}
    </div>
  );
}

function BackLink() {
  return (
    <Link href="/warehouses" className="inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground">
      <ArrowLeft className="w-3.5 h-3.5" /> Warehouses
    </Link>
  );
}

/** One batch at this godown. */
interface BatchGroup {
  row: StockBalanceRow;
  days: number | null;
}

/** One item at this godown and its batches, earliest expiry first. */
interface ItemGroup {
  medicineId: string;
  name: string;
  code: string;
  /** What `qty` counts ("Tablet"). */
  unit: string | null;
  /** The pack it is stocked in ("Strip") and the units in one. */
  packUnit: string | null;
  perPack: number;
  qty: number;
  value: number;
  reorder: number;
  nearestExpiry: string | null;
  batches: BatchGroup[];
}

/**
 * The godown's stock as a tree: item → its batches. A batch opens its own
 * page with its full history here, read a page at a time, so a batch with
 * thousands of movements never loads into this list.
 */
function InventoryTab({
  warehouseId,
  rows,
  byItem,
  today,
  canSeeCosts,
  isLoading,
}: {
  warehouseId: string;
  rows: StockBalanceRow[];
  byItem: Map<string, { qty: number; reorder: number }>;
  today: string;
  canSeeCosts: boolean;
  isLoading: boolean;
}) {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<StockFilter>('all');
  const router = useRouter();
  const [openItems, setOpenItems] = useState<Set<string>>(new Set());

  const groups = useMemo(() => {
    const term = search.trim().toLowerCase();
    const map = new Map<string, ItemGroup>();
    for (const row of rows) {
      const days = daysUntil(row.expiryDate, today);
      const item = byItem.get(row.medicineId);
      const low = Boolean(item && item.reorder > 0 && item.qty <= item.reorder);
      const matchesTerm =
        !term || `${row.medicineName} ${row.medicineCode} ${row.batchNo ?? ''}`.toLowerCase().includes(term);
      const matchesFilter =
        filter === 'all' ||
        (filter === 'expired' && days !== null && days < 0) ||
        (filter === 'near' && days !== null && days >= 0 && days <= NEAR_EXPIRY_DAYS) ||
        (filter === 'reorder' && low);
      if (!matchesTerm || !matchesFilter) continue;
      const group = map.get(row.medicineId) ?? {
        medicineId: row.medicineId,
        name: row.medicineName,
        code: row.medicineCode,
        unit: row.salesUnitLabel ?? null,
        packUnit: row.purchaseUnitLabel ?? null,
        perPack: Number(row.unitsPerPurchaseUnit) || 1,
        qty: 0,
        value: 0,
        reorder: item?.reorder ?? 0,
        nearestExpiry: null,
        batches: [],
      };
      group.qty += Number(row.stockQty);
      group.value += Number(row.stockQty) * Number(row.purchasePrice ?? 0);
      if (row.expiryDate && (!group.nearestExpiry || row.expiryDate < group.nearestExpiry)) {
        group.nearestExpiry = row.expiryDate;
      }
      group.batches.push({ row, days });
      map.set(row.medicineId, group);
    }
    const list = [...map.values()];
    for (const group of list) {
      group.batches.sort((a, b) => (a.row.expiryDate ?? '9999').localeCompare(b.row.expiryDate ?? '9999'));
    }
    return list.sort((a, b) => a.name.localeCompare(b.name));
  }, [rows, byItem, today, search, filter]);

  const paged = usePagedRows(groups);
  const allOpen = groups.length > 0 && groups.every((group) => openItems.has(group.medicineId));

  // A functional update, so two quick clicks never undo each other.
  const toggle = (key: string) => {
    setOpenItems((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const toggleAll = () => {
    if (allOpen) {
      setOpenItems(new Set());
    } else {
      setOpenItems(new Set(groups.map((group) => group.medicineId)));
    }
  };

  const columns = canSeeCosts ? 7 : 6;

  return (
    <div className="bg-card border border-border rounded-xl overflow-hidden">
      <div className="px-4 py-3 border-b border-border flex flex-wrap items-center gap-3">
        <div className="relative max-w-sm flex-1">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search item, code or batch"
            aria-label="Search this godown's stock"
            className={`${inputClass} pl-9`}
          />
        </div>
        <div className="w-56">
          <SelectBox value={filter} onChange={(value) => setFilter(value as StockFilter)} aria-label="Filter stock">
            <option value="all">All batches</option>
            <option value="near">Expiring within {NEAR_EXPIRY_DAYS} days</option>
            <option value="expired">Expired</option>
            <option value="reorder">At / below reorder level</option>
          </SelectBox>
        </div>
        <button type="button" onClick={toggleAll} className={`${buttonClass.secondary} ml-auto`}>
          {allOpen ? <ChevronsDownUp className="w-4 h-4" /> : <ChevronsUpDown className="w-4 h-4" />}
          {allOpen ? 'Collapse all' : 'Expand all'}
        </button>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-muted/40 text-[11px] uppercase tracking-wide text-muted-foreground">
            <tr>
              <th className="text-left px-4 py-2 font-medium">Item / batch</th>
              <th className="text-left px-4 py-2 font-medium">Expiry</th>
              <th className="text-right px-4 py-2 font-medium">Qty</th>
              <th className="text-right px-4 py-2 font-medium">MRP</th>
              {canSeeCosts && <th className="text-right px-4 py-2 font-medium">Value at cost</th>}
              <th className="text-left px-4 py-2 font-medium">Last movement</th>
              <th className="text-left px-4 py-2 font-medium">Batches</th>
            </tr>
          </thead>
          <tbody>
            {groups.length === 0 ? (
              <tr>
                <td colSpan={columns} className="px-4 py-10 text-center text-xs text-muted-foreground">
                  {isLoading ? 'Loading stock…' : rows.length === 0 ? 'Nothing is held in this godown.' : 'Nothing matches.'}
                </td>
              </tr>
            ) : (
              paged.pageRows.map((group) => {
                const itemOpen = openItems.has(group.medicineId);
                const low = group.reorder > 0 && group.qty <= group.reorder;
                const nearestDays = daysUntil(group.nearestExpiry, today);
                return (
                  <React.Fragment key={group.medicineId}>
                    {/* Level 1: the item */}
                    <tr
                      onClick={() => toggle(group.medicineId)}
                      className="border-t border-border bg-muted/20 hover:bg-muted/50 cursor-pointer"
                      aria-expanded={itemOpen}
                    >
                      <td className="px-4 py-2.5">
                        <div className="flex items-center gap-2">
                          <ChevronRight
                            className={`w-4 h-4 shrink-0 text-muted-foreground transition-transform ${itemOpen ? 'rotate-90' : ''}`}
                          />
                          <div>
                            <div className="font-semibold text-foreground">{group.name}</div>
                            <div className="text-[11px] text-muted-foreground">{group.code}</div>
                          </div>
                        </div>
                      </td>
                      <td className={`px-4 py-2.5 tabular-nums text-xs ${expiryTone(nearestDays)}`}>
                        {group.nearestExpiry ? (
                          <>
                            <span className="text-[10px] text-muted-foreground block">earliest</span>
                            {formatDate(group.nearestExpiry)}
                          </>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-right tabular-nums font-bold text-foreground whitespace-nowrap">
                        {showQty(group.qty, { unitsPerPack: group.perPack, packLabel: group.packUnit, unitLabel: group.unit })}
                        {low && (
                          <span className="block text-[10px] font-normal text-warning-emphasis">
                            <AlertTriangle className="inline w-3 h-3 mr-0.5" />
                            reorder {showQty(group.reorder, { unitsPerPack: group.perPack, packLabel: group.packUnit, unitLabel: group.unit })}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-2.5" />
                      {canSeeCosts && (
                        <td className="px-4 py-2.5 text-right tabular-nums text-muted-foreground">
                          {money(group.value)}
                        </td>
                      )}
                      <td className="px-4 py-2.5" />
                      <td className="px-4 py-2.5 text-xs text-muted-foreground tabular-nums">
                        {count(group.batches.length)} batch{group.batches.length === 1 ? '' : 'es'}
                      </td>
                    </tr>

                    {/* Level 2: its batches */}
                    {itemOpen &&
                      group.batches.map((batch) => {
                        const href = batch.row.batchId
                          ? `/warehouses/${encodeURIComponent(warehouseId)}/batches/${encodeURIComponent(batch.row.batchId)}`
                          : null;
                        return (
                          <React.Fragment key={batch.row.id}>
                            <tr
                              onClick={href ? () => router.push(href) : undefined}
                              className={`border-t border-border hover:bg-muted/40 ${href ? 'cursor-pointer' : ''}`}
                              title={href ? 'Open this batch\'s history at this godown' : undefined}
                            >
                              <td className="py-2 pl-12 pr-4">
                                <div className="flex items-center gap-2">
                                  <span className="text-[11px] text-muted-foreground">Batch</span>
                                  <span className="tabular-nums font-medium text-primary-emphasis">
                                    {batch.row.batchNo ?? '—'}
                                  </span>
                                </div>
                              </td>
                              <td className={`px-4 py-2 tabular-nums text-xs ${expiryTone(batch.days)}`}>
                                {batch.row.expiryDate ? formatDate(batch.row.expiryDate) : '—'}
                                {batch.days !== null && batch.days < 0 && <span className="block text-[10px]">expired</span>}
                                {batch.days !== null && batch.days >= 0 && batch.days <= NEAR_EXPIRY_DAYS && (
                                  <span className="block text-[10px]">{batch.days} days</span>
                                )}
                              </td>
                              <td className="px-4 py-2 text-right tabular-nums font-semibold text-foreground whitespace-nowrap">
                                {showQty(batch.row.stockQty, {
                                  unitsPerPack: batch.row.unitsPerPurchaseUnit,
                                  packLabel: batch.row.purchaseUnitLabel,
                                  unitLabel: batch.row.salesUnitLabel,
                                })}
                              </td>
                              <td className="px-4 py-2 text-right tabular-nums text-muted-foreground">
                                {batch.row.mrp === null || batch.row.mrp === undefined ? '—' : money(batch.row.mrp)}
                              </td>
                              {canSeeCosts && (
                                <td className="px-4 py-2 text-right tabular-nums text-muted-foreground">
                                  {batch.row.purchasePrice === null || batch.row.purchasePrice === undefined
                                    ? '—'
                                    : money(Number(batch.row.stockQty) * Number(batch.row.purchasePrice))}
                                </td>
                              )}
                              <td className="px-4 py-2 text-xs text-muted-foreground">
                                {batch.row.lastMovementAt ? (
                                  <>
                                    {batch.row.lastMovementType}
                                    <span className="block tabular-nums">{formatDateTime(batch.row.lastMovementAt)}</span>
                                  </>
                                ) : (
                                  '—'
                                )}
                              </td>
                              <td className="px-4 py-2 text-xs">
                                {href && (
                                  <Link
                                    href={href}
                                    onClick={(event) => event.stopPropagation()}
                                    className="inline-flex items-center gap-1 font-medium text-primary-emphasis hover:underline"
                                  >
                                    <BookOpen className="w-3.5 h-3.5" /> History
                                  </Link>
                                )}
                              </td>
                            </tr>
                          </React.Fragment>
                        );
                      })}
                  </React.Fragment>
                );
              })
            )}
          </tbody>
        </table>
      </div>
      <Pagination
        page={paged.page}
        pageSize={paged.pageSize}
        total={paged.total}
        onPageChange={paged.setPage}
        onPageSizeChange={paged.setPageSize}
        noun="items"
        isLoading={isLoading}
      />
    </div>
  );
}

/** Every movement at the godown itself (rows at its pharmacies are excluded). */
function MovementsTab({ warehouseId, canSeeCosts }: { warehouseId: string; canSeeCosts: boolean }) {
  const [rows, setRows] = useState<LedgerMovement[]>([]);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const pageSize = 25;

  const load = useCallback(async () => {
    setIsLoading(true);
    const result = await inventoryStockApi.ledgerPage({
      'filter.warehouseId': `$eq:${warehouseId}`,
      'filter.pharmacyId': '$null',
      sortBy: 'transactionDate:DESC',
      limit: pageSize,
      page,
    });
    setRows(result.data);
    setTotal(result.meta?.totalItems ?? result.data.length);
    setIsLoading(false);
  }, [warehouseId, page]);
  useLoadEffect(load, [load]);

  const columns = useMemo<ColumnDef<LedgerMovement>[]>(() => {
    const list: ColumnDef<LedgerMovement>[] = [
      {
        id: 'transactionDate',
        header: 'When',
        meta: { className: 'text-xs tabular-nums text-muted-foreground' },
        cell: ({ row: { original: row } }) => formatDateTime(row.transactionDate),
      },
      {
        id: 'type',
        header: 'Type',
        meta: { className: 'text-xs font-semibold text-foreground' },
        cell: ({ row: { original: row } }) => row.type,
      },
      {
        id: 'item',
        header: 'Item & batch',
        meta: { className: 'text-xs' },
        cell: ({ row: { original: row } }) => (
          <>
            <div className="text-foreground">{row.medicineName ?? '—'}</div>
            <div className="text-primary-emphasis tabular-nums">{row.batchNo ?? '—'}</div>
          </>
        ),
      },
      {
        id: 'quantity',
        header: 'Qty',
        meta: { align: 'right', className: 'tabular-nums font-bold text-foreground whitespace-nowrap' },
        cell: ({ row: { original: row } }) => showQty(row.quantity, ledgerUnits(row)),
      },
      {
        id: 'stock',
        header: 'Before → after',
        meta: { align: 'right', className: 'tabular-nums text-xs text-muted-foreground whitespace-nowrap' },
        cell: ({ row: { original: row } }) =>
          `${showQty(row.previousStock, ledgerUnits(row))} → ${showQty(row.newStock, ledgerUnits(row))}`,
      },
    ];
    if (canSeeCosts) {
      list.push({
        id: 'amount',
        header: 'Amount',
        meta: { align: 'right', className: 'tabular-nums text-xs text-muted-foreground' },
        cell: ({ row: { original: row } }) =>
          row.amount === null || row.amount === undefined ? '—' : money(row.amount),
      });
    }
    list.push({
      id: 'reference',
      header: 'Reference',
      meta: { className: 'text-xs text-muted-foreground' },
      cell: ({ row: { original: row } }) => (
        <>
          <span className="tabular-nums text-foreground">{row.referenceCode ?? '—'}</span>
          {row.reason && <span className="block">{row.reason}</span>}
        </>
      ),
    });
    return list;
  }, [canSeeCosts]);

  return (
    <div className="space-y-3">
      <DataTableToolbar onRefresh={() => void load()} isRefreshing={isLoading} />
      <DataTable
        columns={columns}
        data={rows}
        getRowId={(row) => row.id}
        loading={isLoading}
        loadingText="Loading movements…"
        noun="movements"
        total={total}
        page={page}
        pageSize={pageSize}
        onPageChange={setPage}
        emptyState="No movement at this godown yet."
      />
    </div>
  );
}

const REQUISITION_COLUMNS: ColumnDef<Requisition>[] = [
  {
    id: 'code',
    header: 'Requisition',
    meta: { className: 'text-xs font-bold text-warning-emphasis tabular-nums' },
    cell: ({ row: { original: row } }) => row.code,
  },
  {
    id: 'pharmacyName',
    header: 'Pharmacy',
    meta: { className: 'text-xs text-foreground' },
    cell: ({ row: { original: row } }) => row.pharmacyName,
  },
  {
    id: 'itemCount',
    header: 'Items',
    meta: { className: 'text-xs tabular-nums text-muted-foreground' },
    cell: ({ row: { original: row } }) => `${count(row.itemCount)} item(s)`,
  },
  {
    id: 'status',
    header: 'Status',
    meta: { className: 'text-xs' },
    cell: ({ row: { original: row } }) => row.status,
  },
  {
    id: 'createdAt',
    header: 'Raised',
    meta: { className: 'text-xs tabular-nums text-muted-foreground' },
    cell: ({ row: { original: row } }) => formatDate(row.createdAt),
  },
  dateModifiedColumn<Requisition>((row) => row.updatedAt, { sortable: true }),
];

const DISPATCH_COLUMNS: ColumnDef<DispatchNote>[] = [
  {
    id: 'code',
    header: 'Dispatch note',
    meta: { className: 'text-xs font-bold text-warning-emphasis tabular-nums' },
    cell: ({ row: { original: row } }) => row.code,
  },
  {
    id: 'route',
    header: 'From → to',
    meta: { className: 'text-xs text-foreground' },
    cell: ({ row: { original: row } }) => `${row.sourceName} → ${row.destinationName}`,
  },
  {
    id: 'totalQty',
    header: 'Qty',
    meta: { className: 'text-xs tabular-nums text-muted-foreground whitespace-nowrap' },
    // Sent, in the packs it is kept in ("5 strips").
    cell: ({ row: { original: row } }) =>
      row.items?.length ? totalInPacks(row.items.map((item) => ({ ...item, qty: item.quantity }))) : count(row.totalQty),
  },
  {
    id: 'status',
    header: 'Status',
    meta: { className: 'text-xs' },
    cell: ({ row: { original: row } }) => row.status,
  },
  {
    id: 'dispatchedAt',
    header: 'Dispatched',
    meta: { className: 'text-xs tabular-nums text-muted-foreground' },
    cell: ({ row: { original: row } }) => formatDate(row.dispatchedAt),
  },
  dateModifiedColumn<DispatchNote>((row) => row.updatedAt, { sortable: true }),
];

function SupplyTab({
  requisitions,
  dispatches,
  isLoading,
  onRefresh,
}: {
  requisitions: Requisition[];
  dispatches: DispatchNote[];
  isLoading: boolean;
  onRefresh: () => void;
}) {
  return (
    <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
      <div className="xl:col-span-2">
        <DataTableToolbar onRefresh={onRefresh} isRefreshing={isLoading} />
      </div>
      <section className="space-y-2">
        <header className="flex items-center gap-2">
          <ClipboardList className="w-3.5 h-3.5 text-muted-foreground" />
          <h3 className="text-xs font-bold text-foreground">Requisitions to this godown</h3>
          <span className="text-[11px] text-muted-foreground tabular-nums">{count(requisitions.length)}</span>
        </header>
        <DataTable
          columns={REQUISITION_COLUMNS}
          data={requisitions}
          getRowId={(row) => row.id}
          loading={isLoading}
          noun="requisitions"
          defaultSort={{ id: 'updatedAt', desc: true }}
          persistKey="warehouses.detail.requisitions"
          emptyState="None yet."
        />
      </section>
      <section className="space-y-2">
        <header className="flex items-center gap-2">
          <Truck className="w-3.5 h-3.5 text-muted-foreground" />
          <h3 className="text-xs font-bold text-foreground">Dispatch notes in and out</h3>
          <span className="text-[11px] text-muted-foreground tabular-nums">{count(dispatches.length)}</span>
        </header>
        <DataTable
          columns={DISPATCH_COLUMNS}
          data={dispatches}
          getRowId={(row) => row.id}
          loading={isLoading}
          noun="dispatch notes"
          defaultSort={{ id: 'updatedAt', desc: true }}
          persistKey="warehouses.detail.dispatches"
          emptyState="None yet."
        />
      </section>
      <p className="xl:col-span-2 text-xs text-muted-foreground">
        To approve, dispatch or receive, open{' '}
        <Link href="/supply" className="text-primary hover:underline">
          Internal supply
        </Link>
        .
      </p>
    </div>
  );
}

function PharmaciesTab({
  pharmacies,
  staff,
  onEditStaff,
}: {
  pharmacies: Array<{ id: string; name: string; branchName: string }>;
  staff: WarehouseStaffMember[];
  onEditStaff: () => void;
}) {
  return (
    <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
      <section className="bg-card border border-border rounded-xl overflow-hidden">
        <header className="flex items-center gap-2 border-b border-border bg-muted/30 px-4 py-2">
          <Store className="w-3.5 h-3.5 text-muted-foreground" />
          <h3 className="text-xs font-bold text-foreground">Pharmacies this godown supplies</h3>
          <span className="text-[11px] text-muted-foreground tabular-nums">{count(pharmacies.length)}</span>
        </header>
        {pharmacies.length === 0 ? (
          <p className="px-4 py-3 text-xs text-muted-foreground">
            No pharmacy is supplied from here. Set a pharmacy to &quot;Supplied by a godown or hub&quot; in the EMR
            to link it.
          </p>
        ) : (
          <ul className="divide-y divide-border">
            {pharmacies.map((row) => (
              <li key={row.id} className="flex items-center justify-between px-4 py-2 text-[13px]">
                <span className="text-foreground">{row.name}</span>
                <span className="text-xs text-muted-foreground">{row.branchName}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className="bg-card border border-border rounded-xl overflow-hidden">
        <header className="flex items-center gap-2 border-b border-border bg-muted/30 px-4 py-2">
          <Users className="w-3.5 h-3.5 text-muted-foreground" />
          <h3 className="text-xs font-bold text-foreground">Staff posted here</h3>
          <span className="text-[11px] text-muted-foreground tabular-nums">{count(staff.length)}</span>
          <button onClick={onEditStaff} className="ml-auto text-xs text-primary hover:underline">
            Change
          </button>
        </header>
        {staff.length === 0 ? (
          <p className="px-4 py-3 text-xs text-muted-foreground">
            No one is posted, so every user with stock rights can work this godown.
          </p>
        ) : (
          <ul className="divide-y divide-border">
            {staff.map((member) => (
              <li key={member.userId} className="flex items-center justify-between px-4 py-2 text-[13px]">
                <span className="text-foreground">{member.name}</span>
                <span className="text-xs text-muted-foreground">{member.email}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function DetailsTab({ warehouse }: { warehouse: Warehouse }) {
  return (
    <section className="bg-card border border-border rounded-xl p-5">
      <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        <DetailItem label="Name" value={warehouse.name} />
        <DetailItem label="Code" value={warehouse.code} />
        <DetailItem label="Branch" value={warehouse.branchName ?? 'Central (no branch)'} />
        <DetailItem label="Default for purchases" value={warehouse.isDefault ? 'Yes' : 'No'} />
        <DetailItem label="Status" value={warehouse.isActive ? 'Active' : 'Inactive'} />
        <DetailItem label="Contact person" value={warehouse.contactPerson} />
        <DetailItem label="Phone" value={warehouse.phone} />
        <DetailItem label="Email" value={warehouse.email} />
        <DetailItem label="Manager" value={warehouse.managerName} />
        <DetailItem label="Manager phone" value={warehouse.managerPhone} />
        <DetailItem label="Manager email" value={warehouse.managerEmail} />
        <div className="sm:col-span-2 lg:col-span-3">
          <DetailItem label="Notes" value={warehouse.description} />
        </div>
      </dl>
    </section>
  );
}

function ledgerUnits(row: LedgerMovement): QtyUnits {
  return { unitsPerPack: row.unitsPerPurchaseUnit, packLabel: row.purchaseUnitLabel, unitLabel: row.salesUnitLabel };
}
