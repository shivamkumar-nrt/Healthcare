'use client';

import React, { useCallback, useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { BookOpen, Download, Lock, MapPin, PackageSearch } from 'lucide-react';
import { useRBAC } from '@/lib/rbacStore';
import { rackStockApi } from '@/lib/api/rackStockApi';
import {
  filterRackRows,
  placedByLabel,
  rackCsvFileName,
  rackItemsCsv,
  rackNodesCsv,
  rackStockRows,
  type RackStockItem,
  type RackStockNode,
  type RackStockReport,
  type RackStockRow,
} from '@/lib/rackStock';
import { count, moneyWhole, showQty } from '@/lib/format';
import { useDebouncedLoadEffect } from '@/lib/useLoadEffect';
import { permissionHelp } from '@/lib/permissionHelp';
import { PermissionNote } from '@/components/PermissionNote';
import { ItemShelvesModal } from '@/components/ItemShelvesModal';
import { splitLabel } from '@/lib/itemPlacements';
import { buttonClass } from '@/components/ui/form';
import { DataTable, DataTableToolbar } from '@/components/ui/DataTable';
import { RowActions } from '@/components/ui/RowActions';
import { KpiTile, StockPageHeader, StockViewsNav, saveCsv } from '../ledger/stockViewParts';

type Selection = { kind: 'node'; node: RackStockNode } | { kind: 'unplaced' } | null;

/** A cost figure, or a dash when the API withheld it. */
function costCell(value: number | undefined): string {
  return value === undefined ? '—' : moneyWhole(value);
}

/**
 * Rack / Location stock: what stands on each room, rack, shelf and bin of the
 * branch, rolled up so a rack shows everything on its shelves.
 *
 * Placement is per item and branch: each branch shelves its own stock, and a
 * branch can keep an item on several shelves (one primary). Stock is not
 * counted per shelf, so such an item shows the branch's whole stock on each
 * of its shelves, flagged as split, and racks above count it once. The
 * unplaced tile is the list of what nobody can be sent to fetch.
 *
 * Read on the same grants as the storage tree; the value column needs the
 * costs permission and is absent - not zero - without it.
 */
export default function RackStockPage() {
  const { currentUser, hasAccess, activeClinicBranch, usesCounters } = useRBAC();
  const canRead = hasAccess('CAN_MANAGE_INVENTORY') || hasAccess('CAN_ISSUE_STOCK');
  const canSeeCosts = hasAccess('CAN_VIEW_COSTS');
  // Same grant as editing the storage tree (tenant:pharmacy.inventory:stock).
  const canPlace = hasAccess('CAN_MANAGE_STOCK');
  const branchId = activeClinicBranch?.id ?? '';
  const [shelvesFor, setShelvesFor] = useState<RackStockItem | null>(null);

  const [report, setReport] = useState<RackStockReport | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [withStockOnly, setWithStockOnly] = useState(false);
  const [search, setSearch] = useState('');

  const [selection, setSelection] = useState<Selection>(null);
  const [items, setItems] = useState<RackStockItem[]>([]);
  const [isItemsLoading, setIsItemsLoading] = useState(false);

  const load = useCallback(async () => {
    if (!canRead || !branchId) {
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    setReport(await rackStockApi.stock({ branchId, withStockOnly }));
    setIsLoading(false);
  }, [canRead, branchId, withStockOnly]);

  useDebouncedLoadEffect(load, [load], 0);

  const loadItems = useCallback(async () => {
    if (!canRead || !branchId || !selection) {
      setItems([]);
      return;
    }
    setIsItemsLoading(true);
    const data =
      selection.kind === 'node'
        ? await rackStockApi.stock({ branchId, storageLocationId: selection.node.id, withStockOnly })
        : await rackStockApi.stock({ branchId, includeUnplaced: true, withStockOnly: true });
    setItems((selection.kind === 'node' ? data?.items : data?.unplaced.items) ?? []);
    setIsItemsLoading(false);
  }, [canRead, branchId, selection, withStockOnly]);

  useDebouncedLoadEffect(loadItems, [loadItems], 0);

  const allRows = useMemo(() => rackStockRows(report?.nodes ?? []), [report]);
  const rows = useMemo(() => filterRackRows(allRows, search), [allRows, search]);

  const isFiltered = search.trim() !== '' || withStockOnly;
  const resetFilters = () => {
    setSearch('');
    setWithStockOnly(false);
  };

  const nodeColumns = useMemo<ColumnDef<RackStockRow>[]>(() => {
    const columns: ColumnDef<RackStockRow>[] = [
      {
        id: 'location',
        header: 'Location',
        cell: ({ row: { original: { node, depth } } }) => (
          <div style={{ paddingLeft: `${depth * 1.25}rem` }}>
            <button
              type="button"
              onClick={() => setSelection({ kind: 'node', node })}
              className="font-mono text-xs font-semibold text-foreground hover:text-primary-emphasis text-left"
            >
              {node.fullCode}
            </button>
            <div className="text-[11px] text-muted-foreground">
              {node.name}
              {!node.isActive && <span className="ml-1.5 uppercase tracking-wide">retired</span>}
            </div>
          </div>
        ),
      },
      {
        id: 'nodeType',
        header: 'Type',
        meta: { className: 'text-xs text-muted-foreground' },
        cell: ({ row: { original: { node } } }) => node.nodeType,
      },
      {
        id: 'itemCount',
        header: 'Items',
        meta: { align: 'right', className: 'tabular-nums' },
        cell: ({ row: { original: { node } } }) => count(node.itemCount),
      },
      {
        id: 'stockQty',
        header: 'Units',
        meta: { align: 'right', className: 'tabular-nums font-bold text-foreground' },
        cell: ({ row: { original: { node } } }) => count(node.stockQty),
      },
    ];
    if (canSeeCosts) {
      columns.push({
        id: 'stockValue',
        header: 'At cost',
        meta: { align: 'right', className: 'tabular-nums text-primary-emphasis' },
        cell: ({ row: { original: { node } } }) => costCell(node.stockValue),
      });
    }
    return columns;
  }, [canSeeCosts]);

  const isUnplaced = selection?.kind === 'unplaced';
  const itemColumns = useMemo<ColumnDef<RackStockItem>[]>(() => {
    const columns: ColumnDef<RackStockItem>[] = [
      {
        id: 'name',
        header: 'Item',
        cell: ({ row: { original: row } }) => (
          <>
            <div className="font-semibold text-foreground">{row.name}</div>
            <div className="text-[11px] text-muted-foreground">{[row.code, row.strength].filter(Boolean).join(' · ')}</div>
          </>
        ),
      },
      {
        id: 'location',
        header: isUnplaced ? 'Typed rack' : 'Location',
        cell: ({ row: { original: row } }) =>
          isUnplaced ? (
            <span className="text-xs text-muted-foreground">{row.rackLocation || '—'}</span>
          ) : (
            <>
              <div className="font-mono text-xs text-foreground">{row.storageFullCode ?? '—'}</div>
              {row.placedBy === 'rackText' && (
                <div className="text-[11px] text-warning-emphasis">{placedByLabel(row.placedBy)}</div>
              )}
              {splitLabel(row) && (
                <div
                  className="text-[11px] text-info"
                  title="Units are the branch's whole stock of this item, shown on each of its shelves"
                >
                  {splitLabel(row)}
                  {row.isPrimaryShelf ? ' · primary' : ''}
                </div>
              )}
            </>
          ),
      },
      {
        id: 'batches',
        header: 'Batches',
        meta: { align: 'right', className: 'tabular-nums' },
        cell: ({ row: { original: row } }) => count(row.batches),
      },
      {
        id: 'stockQty',
        header: 'Stock',
        meta: { align: 'right', className: 'tabular-nums font-bold text-foreground whitespace-nowrap' },
        cell: ({ row: { original: row } }) =>
          showQty(row.stockQty, { unitsPerPack: row.unitsPerPurchaseUnit, packLabel: row.purchaseUnitLabel, unitLabel: row.salesUnitLabel }),
      },
    ];
    if (canSeeCosts) {
      columns.push({
        id: 'stockValue',
        header: 'At cost',
        meta: { align: 'right', className: 'tabular-nums text-primary-emphasis' },
        cell: ({ row: { original: row } }) => costCell(row.stockValue),
      });
    }
    columns.push({
      id: 'actions',
      header: 'Actions',
      meta: { align: 'center' },
      cell: ({ row: { original: row } }) => (
        <RowActions
          label={`Actions for ${row.name}`}
          actions={[
            {
              label: 'Shelves',
              icon: MapPin,
              title: `Shelves for ${row.name} in this branch`,
              onSelect: () => setShelvesFor(row),
              hidden: !canPlace,
            },
            {
              label: 'Ledger',
              icon: BookOpen,
              title: `Stock ledger for ${row.name}`,
              href: `/inventory/ledger?medicineId=${encodeURIComponent(row.medicineId)}`,
            },
          ]}
        />
      ),
    });
    return columns;
  }, [canSeeCosts, canPlace, isUnplaced]);

  if (!canRead) {
    return (
      <PermissionNote>
        {permissionHelp('see stock by rack', currentUser?.role, [
          'tenant:pharmacy.inventory:stock',
          'tenant:pharmacy.inventory:expiry',
          'tenant:pharmacy.dispensing:issue',
        ])}
      </PermissionNote>
    );
  }

  const unplaced = report?.unplaced;
  const selectionLabel =
    selection?.kind === 'node'
      ? `${selection.node.fullCode} · ${selection.node.name}`
      : selection?.kind === 'unplaced'
        ? 'Unplaced items'
        : null;
  return (
    <div className="space-y-6">
      <StockPageHeader
        icon={MapPin}
        title="Rack / Location stock"
        subtitle={
          <>
            What stands on each room, rack, shelf and bin of{' '}
            {activeClinicBranch?.name ?? 'this branch'}. A rack&apos;s figures include every shelf in it.
          </>
        }
        actions={
          <button
            onClick={() => saveCsv(rackCsvFileName(null), rackNodesCsv(rows, { includeCosts: canSeeCosts }))}
            disabled={rows.length === 0}
            className={buttonClass.secondary}
          >
            <Download className="w-4 h-4" /> Export locations
          </button>
        }
      />

      <StockViewsNav />

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiTile
          label="Items on shelves"
          value={report ? count(report.totals.itemCount) : '—'}
          hint={report ? `${count(report.nodes.length)} locations` : isLoading ? 'Loading…' : ''}
        />
        <KpiTile
          label="Units on shelves"
          tone="info"
          value={report ? count(report.totals.stockQty) : '—'}
          hint={usesCounters ? "This branch's pharmacies" : "The whole pharmacy"}
        />
        <KpiTile
          label="Value on shelves (at cost)"
          tone="primary"
          value={
            canSeeCosts ? (
              report ? costCell(report.totals.stockValue) : '—'
            ) : (
              <span className="inline-flex items-center gap-1.5 text-muted-foreground text-base">
                <Lock className="w-4 h-4" /> Hidden
              </span>
            )
          }
          hint={canSeeCosts ? 'Batch purchase price × units' : 'Needs the costs permission'}
        />
        <button
          type="button"
          onClick={() => setSelection({ kind: 'unplaced' })}
          aria-pressed={selection?.kind === 'unplaced'}
          className={`block text-left rounded-2xl hover:opacity-90 ${
            selection?.kind === 'unplaced' ? 'ring-2 ring-warning' : ''
          }`}
        >
          <KpiTile
            label="Unplaced"
            tone="warning"
            value={unplaced ? `${count(unplaced.itemCount)} items` : '—'}
            hint={
              unplaced
                ? `${
                    canSeeCosts && unplaced.stockValue !== undefined ? `${moneyWhole(unplaced.stockValue)} • ` : ''
                  }on no shelf here`
                : ''
            }
          />
        </button>
      </div>

      <DataTableToolbar
        search={search}
        onSearchChange={setSearch}
        searchPlaceholder="Search by code or name…"
        filters={
          <label className="flex h-9 items-center gap-2 text-[13px] text-muted-foreground">
            <input
              type="checkbox"
              checked={withStockOnly}
              onChange={(event) => setWithStockOnly(event.target.checked)}
            />
            In stock only
          </label>
        }
        isFiltered={isFiltered}
        onReset={resetFilters}
        onRefresh={() => {
          void load();
          void loadItems();
        }}
        isRefreshing={isLoading || isItemsLoading}
      />

      <div className="grid grid-cols-1 xl:grid-cols-5 gap-6">
        {/* Locations - a row click shows what stands on it. */}
        <section className="xl:col-span-2 space-y-3">
          <div>
            <h2 className="text-sm font-bold text-foreground flex items-center gap-2">
              <MapPin className="w-4 h-4 text-primary-emphasis" /> Locations
            </h2>
            <p className="text-[11px] text-muted-foreground mt-0.5">Pick one to see what stands on it.</p>
          </div>
          <DataTable
            columns={nodeColumns}
            data={branchId ? rows : []}
            getRowId={(row) => row.node.id}
            onRowClick={(row) => setSelection({ kind: 'node', node: row.node })}
            rowClassName={(row) =>
              selection?.kind === 'node' && selection.node.id === row.node.id ? 'bg-primary/10' : ''
            }
            loading={isLoading}
            noun="locations"
            stickyLastColumn={false}
            emptyState={
              !branchId
                ? 'No branch is selected, so there are no racks to show.'
                : allRows.length === 0
                  ? 'No racks or shelves in this branch yet. Lay them out under Masters › Racks / Locations.'
                  : 'Nothing matches that search.'
            }
          />
        </section>

        {/* Items on the selection */}
        <section className="xl:col-span-3 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-foreground flex items-center gap-2">
                <PackageSearch className="w-4 h-4 text-primary-emphasis" />
                {selectionLabel ?? 'Items'}
              </h2>
              <p className="text-[11px] text-muted-foreground mt-0.5">
                {selection?.kind === 'unplaced'
                  ? 'In stock here but on no shelf of this branch - including items shelved only in another branch.'
                  : selection
                    ? 'Everything on this location and the ones inside it.'
                    : 'Pick a location, or the Unplaced tile.'}
              </p>
            </div>
            {selection && (
              <button
                onClick={() =>
                  saveCsv(
                    rackCsvFileName(selection.kind === 'node' ? selection.node.fullCode : 'unplaced'),
                    rackItemsCsv(items, { includeCosts: canSeeCosts }),
                  )
                }
                disabled={items.length === 0}
                className={buttonClass.secondary}
              >
                <Download className="w-4 h-4" /> Export items
              </button>
            )}
          </div>
          <DataTable
            columns={itemColumns}
            data={selection ? items : []}
            getRowId={(row) => `${row.medicineId}|${row.storageLocationId ?? ''}`}
            loading={isItemsLoading}
            noun="items"
            emptyState={
              !selection
                ? 'Nothing selected.'
                : selection.kind === 'unplaced'
                  ? 'Every item in stock has a shelf.'
                  : 'Nothing stands here.'
            }
          />
        </section>
      </div>

      {shelvesFor && branchId && (
        <ItemShelvesModal
          medicineId={shelvesFor.medicineId}
          medicineName={shelvesFor.name}
          branchId={branchId}
          branchName={activeClinicBranch?.name ?? 'this branch'}
          onClose={() => setShelvesFor(null)}
          onSaved={async () => {
            setShelvesFor(null);
            await Promise.all([load(), loadItems()]);
          }}
        />
      )}
    </div>
  );
}
