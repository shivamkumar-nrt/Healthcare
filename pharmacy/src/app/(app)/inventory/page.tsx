'use client';

import React, { Suspense, useCallback, useId, useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import {
  ArrowUpRight,
  Calendar,
  Layers,
  Lock,
  Pill,
  Plus,
  Pencil,
  PencilLine,
  ShoppingCart,
  SlidersHorizontal,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useRBAC } from '@/lib/rbacStore';
import { useToast } from '@/lib/toast';
import { AdjustmentReasonFields, useAdjustmentSelfApproval } from '@/components/StockAdjustmentRequests';
import { BatchCorrectionModal } from '@/components/BatchCorrections';
import { adjustmentReasonError, adjustmentSavedMessage, type AdjustmentReason } from '@/lib/stockAdjustmentRequest';
import {
  BatchRegister,
  BatchRegisterRow,
  inventoryApi,
  Medicine,
  MedicineFacets,
  MedicineSummary,
  purchaseApi,
  stockAlertFilter,
} from '@/lib/pharmacyApi';
import { hasBatchesInView, itemStockLine, type ItemStockLine } from '@/lib/itemStock';
import { count, countOf, expiryTone, formatDate, formatDateTime, money, moneyWhole, showQty } from '@/lib/format';
import { useDebouncedLoadEffect, useLoadEffect } from '@/lib/useLoadEffect';
import { pageCount } from '@/lib/pagination';
import { usePageState } from '@/lib/usePagination';
import Pagination from '@/components/Pagination';
import {
  DataTable,
  DataTableFilter,
  DataTableToolbar,
  dateModifiedColumn,
} from '@/components/ui/DataTable';
import { RowActions } from '@/components/ui/RowActions';
import { HoverInfo, InfoRow } from '@/components/ui/HoverInfo';
import { sortParam, toggleSort, type SortDirections, type TableSort } from '@/lib/tableSort';
import { readStoredSort, storeSort } from '@/lib/usePersistentSort';
import { PermissionNote } from '@/components/PermissionNote';
import { ItemFormModal } from '@/components/ItemFormModal';
import { ItemsImport } from '@/components/ItemsImport';
import { Field, Modal, QtyUnit, Segmented, buttonClass, inputClass } from '@/components/ui/form';
import { permissionHelp } from '@/lib/permissionHelp';

interface StockTransactionRow {
  id: string;
  code: string;
  type: string;
  quantity: number;
  previousStock: number;
  newStock: number;
  batchNo: string | null;
  referenceCode: string | null;
  reason: string | null;
  transactionDate: string;
}

const EMPTY_REGISTER: BatchRegister = {
  rows: [],
  summary: [],
  totalCount: 0,
  truncated: false,
};

/**
 * Two views of one catalogue. `batches` is the stock register - only batches
 * with stock at the selected counter. `items` is the item master - every
 * active item, including one just created with no stock, or with its stock
 * still in the warehouse. The menu's Master → Items opens `items`. `import`
 * loads items and opening stock from the old billing software's file.
 */
type InventoryView = 'batches' | 'items' | 'import';

const ITEM_STATUS_TONE: Record<string, string> = {
  'In Stock': 'bg-success/20 text-success-emphasis border-success/40',
  'Low Stock': 'bg-warning/20 text-warning-emphasis border-warning/40',
  'Near Expiry': 'bg-warning/20 text-warning-emphasis border-warning/40',
  'Out of Stock': 'bg-danger/20 text-danger-emphasis border-danger/40',
  Expired: 'bg-danger/20 text-danger-emphasis border-danger/40',
};

/** The item columns the API sorts by (`PHARMACY_MEDICINE_PAGINATION_CONFIG`). */
type ItemSortColumn = 'name' | 'category' | 'stockQty' | 'mrp' | 'status' | 'expiryDate' | 'updatedAt';

const ITEM_SORT_DIRECTIONS: SortDirections<ItemSortColumn> = {
  name: 'ASC',
  category: 'ASC',
  stockQty: 'DESC',
  mrp: 'DESC',
  status: 'ASC',
  expiryDate: 'ASC',
  updatedAt: 'DESC',
};

/** Where the item list's sort choice is remembered (see `usePersistentSort`). */
const ITEM_SORT_KEY = 'inventory.items';

const ITEM_STATUS_OPTIONS = [
  { value: 'all', label: 'All statuses' },
  ...Object.keys(ITEM_STATUS_TONE).map((status) => ({ value: status, label: status })),
];

/** The register's `bucket` filter, in the order the shelf is worked. */
const BUCKET_OPTIONS = [
  { value: 'all', label: 'All expiry' },
  { value: 'expired', label: 'Expired' },
  { value: 'within30', label: 'Within 30 days' },
  { value: 'within60', label: 'Within 60 days' },
  { value: 'within90', label: 'Within 90 days' },
  { value: 'within180', label: 'Within 180 days' },
  { value: 'healthy', label: 'Healthy' },
];

/** Stock-screen filters beyond status / expiry. 'all' (or '') means no filter. */
interface StockFilters {
  manufacturer: string;
  category: string;
  supplier: string;
  schedule: string;
  itemType: string;
  narcotic: string;
  rack: string;
  tax: string;
  unit: string;
  /** Loose units in one pack, exact. */
  pack: string;
  negative: string;
  /** Days without a sale or issue; 'all' is off. */
  dump: string;
}

const NO_STOCK_FILTERS: StockFilters = {
  manufacturer: 'all',
  category: 'all',
  supplier: 'all',
  schedule: 'all',
  itemType: 'all',
  narcotic: 'all',
  rack: '',
  tax: 'all',
  unit: '',
  pack: '',
  negative: 'all',
  dump: 'all',
};

const TAX_FILTER_OPTIONS = [
  { value: 'all', label: 'All tax %' },
  ...['0', '5', '12', '18', '28'].map((rate) => ({ value: rate, label: `GST ${rate}%` })),
];

const NEGATIVE_FILTER_OPTIONS = [
  { value: 'all', label: 'Stock: all' },
  { value: 'true', label: 'Negative stock' },
];

const DUMP_FILTER_OPTIONS = [
  { value: 'all', label: 'Dump stock: off' },
  ...['30', '60', '90', '180', '365'].map((days) => ({ value: days, label: `No sale ${days} days` })),
];

/** Filters the server reads as plain query parameters on both lists. */
function extraStockParams(f: StockFilters): Record<string, string> {
  const params: Record<string, string> = {};
  if (f.tax !== 'all') params.gstPercent = f.tax;
  if (f.unit.trim()) params.unit = f.unit.trim();
  if (/^\d+$/.test(f.pack.trim())) {
    params.conversionMin = f.pack.trim();
    params.conversionMax = f.pack.trim();
  }
  if (f.negative === 'true') params.negativeStock = 'true';
  if (f.dump !== 'all') params.dumpDays = f.dump;
  return params;
}

const SCHEDULE_FILTER_OPTIONS = [
  { value: 'all', label: 'All schedules' },
  { value: 'G', label: 'Schedule G' },
  { value: 'H', label: 'Schedule H' },
  { value: 'H1', label: 'Schedule H1' },
  { value: 'X', label: 'Schedule X' },
];

const ITEM_TYPE_FILTER_OPTIONS = [
  { value: 'all', label: 'All item types' },
  { value: 'Rx medicine', label: 'Rx medicine' },
  { value: 'OTC', label: 'OTC' },
];

const NARCOTIC_FILTER_OPTIONS = [
  { value: 'all', label: 'Narcotic: all' },
  { value: 'true', label: 'Narcotic only' },
  { value: 'false', label: 'Non-narcotic' },
];

/** The item list's filters, in nestjs-paginate's `filter.<column>` form. */
function itemFilterParams(f: StockFilters): Record<string, string> {
  const params: Record<string, string> = {};
  if (f.manufacturer !== 'all') params['filter.manufacturer'] = `$eq:${f.manufacturer}`;
  if (f.category !== 'all') params['filter.category'] = `$eq:${f.category}`;
  if (f.supplier !== 'all') params['filter.supplierId'] = `$eq:${f.supplier}`;
  if (f.schedule !== 'all') params['filter.schedule'] = `$eq:${f.schedule}`;
  if (f.itemType !== 'all') params['filter.itemCategory'] = `$eq:${f.itemType}`;
  if (f.narcotic !== 'all') params['filter.isNarcotic'] = `$eq:${f.narcotic}`;
  if (f.rack.trim()) params['filter.rackLocation'] = `$ilike:${f.rack.trim()}`;
  return { ...params, ...extraStockParams(f) };
}

/** The batch register's filters, as that endpoint names them. */
function batchFilterParams(f: StockFilters): Record<string, string> {
  const params: Record<string, string> = {};
  if (f.manufacturer !== 'all') params.manufacturer = f.manufacturer;
  if (f.category !== 'all') params.category = f.category;
  if (f.supplier !== 'all') params.supplierId = f.supplier;
  if (f.schedule !== 'all') params.schedule = f.schedule;
  if (f.itemType !== 'all') params.itemCategory = f.itemType;
  if (f.narcotic !== 'all') params.narcotic = f.narcotic;
  if (f.rack.trim()) params.rack = f.rack.trim();
  return { ...params, ...extraStockParams(f) };
}

const TYPE_TONE: Record<string, string> = {
  'Stock In': 'text-success-emphasis',
  Returned: 'text-success-emphasis',
  'Stock Out': 'text-danger-emphasis',
  Dispensed: 'text-warning-emphasis',
  'Write Off': 'text-danger-emphasis',
  'Expired Removal': 'text-danger-emphasis',
  Adjustment: 'text-primary-emphasis',
};

function InventoryScreen() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const { activePharmacyId, branches, currentUser, hasAccess, stockSupplyMode } = useRBAC();
  const toast = useToast();

  const canManage = hasAccess('CAN_MANAGE_INVENTORY');
  // The screen opens on stock or expiry, but adding an item and reading the
  // movement ledger take stock alone, and an adjustment takes stock or
  // dispensing: an expiry-only role was shown all three and refused at each.
  const canStock = hasAccess('CAN_MANAGE_STOCK');
  // Raising a purchase order: the same right the purchase orders screen asks.
  const canPurchase = hasAccess('CAN_EDIT_PURCHASE_PTR');
  const canAdjust = canStock || hasAccess('CAN_ISSUE_STOCK');
  const canCorrectBatch = hasAccess('CAN_CORRECT_BATCH');
  // With more than one counter, an adjustment is posted at one of them: the
  // consolidated view names none, and the API refused it for that.
  const mustPickCounter = branches.length > 1 && !activePharmacyId;
  const stockHelp = permissionHelp('add items or open the stock ledger', currentUser?.role, [
    'tenant:pharmacy.inventory:stock',
  ]);
  const canSeeCosts = hasAccess('CAN_VIEW_COSTS');

  const [searchQuery, setSearchQuery] = useState(searchParams.get('search') ?? '');
  // A new `?search=` (the top bar's search, opened while already on this
  // screen) replaces what is in the box; typing here does not touch the URL.
  const urlSearch = searchParams.get('search') ?? '';
  const [seenUrlSearch, setSeenUrlSearch] = useState(urlSearch);
  if (urlSearch !== seenUrlSearch) {
    setSeenUrlSearch(urlSearch);
    setSearchQuery(urlSearch);
  }
  const [register, setRegister] = useState<BatchRegister>(EMPTY_REGISTER);
  const [summary, setSummary] = useState<MedicineSummary | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const [ledgerRow, setLedgerRow] = useState<BatchRegisterRow | null>(null);
  const [ledger, setLedger] = useState<StockTransactionRow[]>([]);
  const [ledgerTotal, setLedgerTotal] = useState(0);
  const [isLedgerLoading, setIsLedgerLoading] = useState(false);

  const [isAddOpen, setIsAddOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<Medicine | null>(null);
  const [adjusting, setAdjusting] = useState<BatchRegisterRow | null>(null);
  const [correcting, setCorrecting] = useState<BatchRegisterRow | null>(null);

  // In the URL, so the menu's Master → Items link can open the item list and the
  // back button returns to whichever view was on screen.
  // `filter=alerts` is where the bell lands: the items it counted. It implies
  // the item list, so an older `/inventory?filter=alerts` link works too.
  const alertsOnly = searchParams.get('filter') === 'alerts';
  const requestedView = searchParams.get('view');
  const view: InventoryView = alertsOnly
    ? 'items'
    : requestedView === 'items' || requestedView === 'import'
      ? requestedView
      : 'batches';
  const replaceQuery = (patch: Record<string, string | null>) => {
    const params = new URLSearchParams(searchParams.toString());
    for (const [key, value] of Object.entries(patch)) {
      if (value === null) params.delete(key);
      else params.set(key, value);
    }
    const query = params.toString();
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
  };
  // Changing view drops the alert filter: the batch view has no such filter,
  // and coming back to the item list should show every item.
  const showView = (next: InventoryView) =>
    replaceQuery({ view: next === 'batches' ? null : next, filter: null });
  const clearAlerts = () => replaceQuery({ filter: null });

  const [items, setItems] = useState<Medicine[]>([]);
  const [itemTotal, setItemTotal] = useState(0);
  const [isItemsLoading, setIsItemsLoading] = useState(false);
  const [itemsVersion, setItemsVersion] = useState(0);
  const [itemStatus, setItemStatus] = useState('all');
  const [bucket, setBucket] = useState('all');
  const [stockFilters, setStockFilters] = useState<StockFilters>(NO_STOCK_FILTERS);
  const setStockFilter = (key: keyof StockFilters) => (value: string) =>
    setStockFilters((current) => ({ ...current, [key]: value }));
  const stockFilterKey = JSON.stringify(stockFilters);
  const [facets, setFacets] = useState<MedicineFacets | null>(null);
  const [supplierChoices, setSupplierChoices] = useState<Array<{ id: string; name: string }>>([]);
  useLoadEffect(async () => {
    const [facetData, suppliers] = await Promise.all([
      inventoryApi.medicineFacets(),
      purchaseApi.supplierOptions().catch(() => []),
    ]);
    setFacets(facetData);
    setSupplierChoices(suppliers);
  }, []);
  const companyOptions = useMemo(
    () => [
      { value: 'all', label: 'All companies' },
      ...(facets?.manufacturers ?? []).map((facet) => ({ value: facet.value, label: facet.value })),
    ],
    [facets],
  );
  const categoryOptions = useMemo(
    () => [
      { value: 'all', label: 'All categories' },
      ...(facets?.categories ?? []).map((facet) => ({ value: facet.value, label: facet.value })),
    ],
    [facets],
  );
  const supplierOptions = useMemo(
    () => [
      { value: 'all', label: 'All suppliers' },
      ...supplierChoices.map((supplier) => ({ value: supplier.id, label: supplier.name })),
    ],
    [supplierChoices],
  );
  // Null until a header is clicked: alerts open soonest-to-expire first, the
  // full list last-modified first. A header click is remembered in this
  // browser (Reset forgets it again).
  const [itemSortChoice, setItemSortChoiceState] = useState<TableSort<ItemSortColumn> | null>(() => {
    const stored = readStoredSort(ITEM_SORT_KEY);
    return stored && stored.id in ITEM_SORT_DIRECTIONS
      ? { column: stored.id as ItemSortColumn, direction: stored.desc ? 'DESC' : 'ASC' }
      : null;
  });
  const setItemSortChoice = (choice: TableSort<ItemSortColumn> | null) => {
    setItemSortChoiceState(choice);
    storeSort(ITEM_SORT_KEY, choice ? { id: choice.column, desc: choice.direction === 'DESC' } : null);
  };
  const itemSort = useMemo<TableSort<ItemSortColumn>>(
    () =>
      itemSortChoice ??
      (alertsOnly ? { column: 'expiryDate', direction: 'ASC' } : { column: 'updatedAt', direction: 'DESC' }),
    [itemSortChoice, alertsOnly],
  );
  const sortItems = (column: string) =>
    setItemSortChoice(toggleSort(itemSort, column as ItemSortColumn, ITEM_SORT_DIRECTIONS));

  const scope = useMemo(
    () => (activePharmacyId ? { pharmacyId: activePharmacyId } : {}),
    [activePharmacyId],
  );

  // The server pages the register: it can run to thousands of batches, and
  // the bucket totals above the table are computed over all of them anyway.
  // A new search or counter starts again at page 1.
  const registerPage = usePageState(
    `${activePharmacyId ?? ''}|${searchQuery.trim()}|${bucket}|${stockFilterKey}`,
  );
  const { page: registerPageNo, pageSize: registerPageSize, setPage: setRegisterPage } =
    registerPage;

  const load = useCallback(async () => {
    if (!canManage) {
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    const [registerData, summaryData] = await Promise.all([
      inventoryApi.batchRegister({
        ...scope,
        ...(searchQuery.trim() ? { search: searchQuery.trim() } : {}),
        ...(bucket !== 'all' ? { bucket } : {}),
        ...batchFilterParams(stockFilters),
        limit: registerPageSize,
        page: registerPageNo,
      }),
      inventoryApi.summary(),
    ]);
    // The register shrank under this page (stock adjusted to zero, say): step
    // back to the last page that has rows instead of showing an empty one.
    const lastPage = pageCount(registerData.totalCount, registerPageSize);
    if (registerData.rows.length === 0 && registerPageNo > lastPage) {
      setRegisterPage(lastPage);
      return;
    }
    setRegister(registerData ?? EMPTY_REGISTER);
    setSummary(summaryData);
    setIsLoading(false);
  }, [canManage, scope, searchQuery, bucket, stockFilters, registerPageNo, registerPageSize, setRegisterPage]);

  useDebouncedLoadEffect(load, [load], 300);

  // The item master, paged on the server like the register. Scoped to the
  // same counter, so "at this counter" and "all locations" can sit side by
  // side on each row.
  const itemsPage = usePageState(
    `${activePharmacyId ?? ''}|${searchQuery.trim()}|${alertsOnly}|${itemStatus}|${stockFilterKey}|${sortParam(itemSort)}`,
  );
  const { page: itemsPageNo, pageSize: itemsPageSize, setPage: setItemsPage } = itemsPage;

  const loadItems = useCallback(async () => {
    if (!canManage || view !== 'items') return;
    setIsItemsLoading(true);
    const params = {
      ...scope,
      ...(alertsOnly
        ? stockAlertFilter()
        : itemStatus !== 'all'
          ? { 'filter.status': itemStatus }
          : {}),
      ...itemFilterParams(stockFilters),
      limit: itemsPageSize,
      page: itemsPageNo,
    };
    const sortBy = sortParam(itemSort);
    const term = searchQuery.trim();
    const result = term
      ? await inventoryApi.searchMedicines(term, { ...params, sortBy })
      : await inventoryApi.listMedicines({ ...params, sortBy });
    const lastPage = pageCount(result.meta.totalItems, itemsPageSize);
    if (result.data.length === 0 && itemsPageNo > lastPage) {
      setItemsPage(lastPage);
      return;
    }
    setItems(result.data);
    setItemTotal(result.meta.totalItems);
    setIsItemsLoading(false);
  }, [canManage, view, alertsOnly, itemStatus, stockFilters, itemSort, scope, searchQuery, itemsPageNo, itemsPageSize, setItemsPage]);

  useDebouncedLoadEffect(loadItems, [loadItems, itemsVersion], 300);

  // The server refuses an item that still holds stock and says how much.
  // Sales and purchases already made keep naming it.
  const removeItem = async (item: Medicine) => {
    if (!window.confirm(`Delete ${item.name}? It will no longer appear for billing or purchase.`)) {
      return;
    }
    const done = await toast.run(() => inventoryApi.deleteMedicine(item.id), {
      success: `${item.name} deleted.`,
      failure: 'Could not delete the item.',
    });
    if (done !== null) setItemsVersion((version) => version + 1);
  };

  // The movement ledger pages on the server as well: a fast-moving batch has
  // more movements than one screen, and the first 50 used to be all it showed.
  const ledgerPage = usePageState(ledgerRow?.id ?? null);
  const { page: ledgerPageNo, pageSize: ledgerPageSize } = ledgerPage;

  const loadLedger = useCallback(async () => {
    if (!ledgerRow) {
      setLedger([]);
      setLedgerTotal(0);
      return;
    }
    setIsLedgerLoading(true);
    // Filters go in nestjs-paginate's `filter.<column>` form: a bare
    // `pharmacyId` is not a filter on this endpoint and was silently ignored,
    // so every location's movements were mixed into the selected counter's.
    const page = await inventoryApi.stockTransactions({
      'filter.batchId': ledgerRow.id,
      ...(activePharmacyId ? { 'filter.pharmacyId': activePharmacyId } : {}),
      limit: ledgerPageSize,
      page: ledgerPageNo,
      sortBy: 'transactionDate:DESC',
    });
    setLedger(page.data as unknown as StockTransactionRow[]);
    setLedgerTotal(page.meta.totalItems);
    setIsLedgerLoading(false);
  }, [ledgerRow, activePharmacyId, ledgerPageNo, ledgerPageSize]);

  useLoadEffect(loadLedger, [loadLedger]);

  const openLedger = (row: BatchRegisterRow) => {
    setLedger([]);
    setLedgerTotal(0);
    setLedgerRow(row);
  };

  const isFiltered =
    searchQuery.trim() !== '' ||
    stockFilterKey !== JSON.stringify(NO_STOCK_FILTERS) ||
    (view === 'items' ? alertsOnly || itemStatus !== 'all' : bucket !== 'all');
  const resetFilters = () => {
    setSearchQuery('');
    setStockFilters(NO_STOCK_FILTERS);
    setItemStatus('all');
    setBucket('all');
    setItemSortChoice(null);
    if (alertsOnly) clearAlerts();
  };

  // Where an item's stock is, behind the figures in the item list: the cells
  // show one number each, the split and the next step open on hover.
  const stockCard = (stock: ItemStockLine, item: Medicine) => {
    const inPacks = (qty: number) =>
      showQty(qty, { unitsPerPack: item.unitsPerPurchaseUnit, packLabel: item.purchaseUnitLabel, unitLabel: stock.unit || item.salesUnitLabel });
    return (
    <>
      {stock.here !== null && <InfoRow label="At this pharmacy" value={inPacks(stock.here)} />}
      {stockSupplyMode === 'godown' && <InfoRow label="Godown" value={inPacks(stock.warehouse)} />}
      {/* The other pharmacies only: this one has its own line above, so the
          lines add up to the total instead of counting this shelf twice. */}
      {stock.here !== null ? (
        <InfoRow label="Other pharmacies" value={inPacks(Math.max(0, stock.counters - stock.here))} />
      ) : (
        <InfoRow label="Pharmacies" value={inPacks(stock.counters)} />
      )}
      <InfoRow label="Total on hand" value={inPacks(stock.total)} strong />
      {stock.note && <p className="mt-2 text-warning-emphasis leading-snug">{stock.note}</p>}
    </>
    );
  };

  // Stock as the pharmacy shows quantities ("16 strips + 5 tablets").
  const stockFigure = (qty: number, item: Medicine) => (
    <span className="block">
      {showQty(qty, { unitsPerPack: item.unitsPerPurchaseUnit, packLabel: item.purchaseUnitLabel, unitLabel: item.salesUnitLabel })}
    </span>
  );

  const itemColumns = useMemo<ColumnDef<Medicine>[]>(() => {
    const columns: ColumnDef<Medicine>[] = [
      {
        id: 'name',
        header: 'Medicine',
        enableSorting: true,
        cell: ({ row: { original: item } }) => (
          <>
            <Link
              href={`/inventory/item?id=${item.id}`}
              className="font-semibold text-foreground hover:text-primary-emphasis hover:underline"
            >
              {item.name}
            </Link>
            <div className="text-xs text-muted-foreground tabular-nums">
              {item.code}
              {item.strength ? ` • ${item.strength}` : ''}
              {item.hsnCode ? ` • HSN ${item.hsnCode}` : ''}
            </div>
          </>
        ),
      },
      // The pack and what it holds: "Strip · 15 tablets" — a strip of 15 is
      // counted as 15 on the shelf. A carton label adds only what this does
      // not already say ("30 g", "100 ml"); a "1x15" one would just repeat it.
      {
        id: 'pack',
        header: 'Pack',
        meta: { className: 'text-foreground text-xs' },
        cell: ({ row: { original: item } }) => {
          const units = Number(item.unitsPerPurchaseUnit) || 1;
          const label = item.packSize?.trim() ?? '';
          const extra = label && !/^1\s*[x×*]\s*\d+$/i.test(label) ? label : '';
          return (
            <>
              {item.purchaseUnitLabel || 'Pack'}
              {units > 1 && (
                <span className="tabular-nums">
                  {' · '}
                  {countOf(units, item.salesUnitLabel || 'unit')}
                </span>
              )}
              {extra && <span className="ml-1 text-muted-foreground">({extra})</span>}
            </>
          );
        },
      },
      {
        id: 'category',
        header: 'Category',
        enableSorting: true,
        meta: { className: 'text-foreground text-xs' },
        cell: ({ row: { original: item } }) => item.category || '—',
      },
    ];
    if (activePharmacyId) {
      columns.push({
        id: 'here',
        header: 'At this pharmacy',
        meta: { align: 'center', className: 'whitespace-nowrap tabular-nums font-bold text-foreground' },
        cell: ({ row: { original: item } }) => {
          const stock = itemStockLine(item, true);
          return (
            <HoverInfo content={stockCard(stock, item)} className={stock.note ? 'text-warning-emphasis' : ''}>
              {stockFigure(stock.here ?? 0, item)}
            </HoverInfo>
          );
        },
      });
    }
    columns.push(
      {
        // Sorts by the item's total on hand, the figure in bold here.
        id: 'stockQty',
        header: 'All locations',
        enableSorting: true,
        meta: { align: 'center', className: 'whitespace-nowrap tabular-nums text-foreground' },
        cell: ({ row: { original: item } }) => {
          const stock = itemStockLine(item, Boolean(activePharmacyId));
          return (
            <HoverInfo content={stockCard(stock, item)} className="font-bold">
              {stockFigure(stock.total, item)}
            </HoverInfo>
          );
        },
      },
      {
        id: 'mrp',
        header: 'MRP',
        enableSorting: true,
        meta: { align: 'right', className: 'whitespace-nowrap' },
        // Per pack, as printed and as the item form takes it; per unit
        // underneath when the pack holds several.
        cell: ({ row: { original: item } }) => <PackPrice item={item} perUnit={item.mrp} strong />,
      },
      ...(canSeeCosts
        ? [
            {
              id: 'cost',
              header: 'Cost',
              meta: { align: 'right', className: 'whitespace-nowrap' },
              cell: ({ row: { original: item } }) =>
                item.purchasePrice === undefined ? '—' : <PackPrice item={item} perUnit={item.purchasePrice} />,
            } satisfies ColumnDef<Medicine>,
          ]
        : []),
      {
        id: 'status',
        header: 'Status',
        enableSorting: true,
        meta: { align: 'center' },
        cell: ({ row: { original: item } }) => (
          <span
            className={`px-2 py-0.5 rounded-sm border text-[11px] font-black whitespace-nowrap ${
              ITEM_STATUS_TONE[item.status] ?? 'bg-muted text-foreground border-border'
            }`}
          >
            {item.status}
          </span>
        ),
      },
      dateModifiedColumn<Medicine>((item) => item.updatedAt, { sortable: true }),
      {
        id: 'actions',
        header: 'Actions',
        meta: { align: 'center' },
        cell: ({ row: { original: item } }) => (
          <RowActions
            label={`Actions for ${item.name}`}
            actions={[
              {
                label: 'Batches',
                icon: Layers,
                onSelect: () => {
                  setSearchQuery(item.code);
                  showView('batches');
                },
                hidden: !hasBatchesInView(itemStockLine(item, Boolean(activePharmacyId))),
              },
              {
                label: 'Purchase entry',
                icon: ShoppingCart,
                title: 'Enter a supplier bill for this item, from its preferred supplier',
                onSelect: () => router.push(`/purchase?medicine=${encodeURIComponent(item.id)}`),
                hidden: !canPurchase,
              },
              {
                label: 'Edit',
                icon: Pencil,
                onSelect: () => setEditingItem(item),
                hidden: !canStock,
              },
              {
                label: 'Delete',
                icon: Trash2,
                tone: 'danger',
                separatorBefore: true,
                title: 'Delete — only when it holds no stock',
                onSelect: () => void removeItem(item),
                hidden: !canStock,
              },
            ]}
          />
        ),
      },
    );
    return columns;
    // showView and removeItem are rebuilt every render; what they act on is
    // covered by the deps below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activePharmacyId, canSeeCosts, canStock, canPurchase, router, stockSupplyMode, searchParams]);

  const batchColumns = useMemo<ColumnDef<BatchRegisterRow>[]>(() => {
    const columns: ColumnDef<BatchRegisterRow>[] = [
      {
        id: 'medicine',
        header: 'Medicine',
        cell: ({ row: { original: item } }) => (
          <>
            <div className="font-semibold text-foreground">{item.medicineName}</div>
            <div className="text-xs text-muted-foreground tabular-nums">
              {item.medicineCode}
              {item.strength ? ` • ${item.strength}` : ''}
            </div>
          </>
        ),
      },
      {
        id: 'category',
        header: 'Category',
        meta: { className: 'text-foreground text-xs' },
        cell: ({ row: { original: item } }) => item.category ?? '—',
      },
      {
        id: 'batch',
        header: 'Batch & expiry',
        meta: { className: 'text-xs tabular-nums' },
        cell: ({ row: { original: item } }) => (
          <>
            <div className="text-primary-emphasis font-bold">{item.batchNo}</div>
            <div className="text-muted-foreground flex items-center gap-1 mt-0.5">
              <Calendar className="w-3 h-3 text-muted-foreground" />
              {formatDate(item.expiryDate)}
            </div>
          </>
        ),
      },
      {
        id: 'bucket',
        header: 'Bucket',
        meta: { align: 'center' },
        cell: ({ row: { original: item } }) => (
          <span
            className={`px-2 py-0.5 rounded-sm border text-[11px] font-black ${expiryTone(item.daysToExpiry).className}`}
          >
            {item.bucket}
          </span>
        ),
      },
      {
        id: 'stock',
        header: 'Stock',
        meta: { align: 'center', className: 'tabular-nums font-bold text-foreground whitespace-nowrap' },
        cell: ({ row: { original: item } }) => (
          <>
            {showQty(item.stockQty, { unitsPerPack: item.unitsPerPurchaseUnit, packLabel: item.purchaseUnitLabel, unitLabel: item.salesUnitLabel })}
            <div className="text-[11px] text-muted-foreground font-normal">{item.status}</div>
          </>
        ),
      },
    ];
    if (canSeeCosts) {
      columns.push({
        id: 'value',
        header: 'Value',
        meta: { align: 'right', className: 'tabular-nums text-info-emphasis' },
        cell: ({ row: { original: item } }) =>
          item.stockValue === undefined ? '—' : money(item.stockValue),
      });
    }
    columns.push(
      {
        id: 'mrp',
        header: `MRP${canSeeCosts ? ' / cost' : ''}`,
        meta: { align: 'right' },
        cell: ({ row: { original: item } }) => (
          <>
            <div className="font-bold text-primary-emphasis">{money(item.mrp)}</div>
            {canSeeCosts && item.purchasePrice !== undefined && (
              <div className="text-xs text-muted-foreground tabular-nums">
                cost {money(item.purchasePrice)}
              </div>
            )}
          </>
        ),
      },
      dateModifiedColumn<BatchRegisterRow>((item) => item.updatedAt),
      {
        id: 'actions',
        header: 'Actions',
        meta: { align: 'center' },
        cell: ({ row: { original: item } }) => (
          <RowActions
            label={`Actions for ${item.medicineName} ${item.batchNo}`}
            actions={[
              {
                label: 'Movement ledger',
                icon: Layers,
                onSelect: () => openLedger(item),
                hidden: !canStock,
              },
              {
                label: 'Adjust stock',
                icon: SlidersHorizontal,
                onSelect: () => setAdjusting(item),
                disabled: mustPickCounter,
                title: mustPickCounter
                  ? 'Pick a pharmacy in the location switcher first: an adjustment is posted at one place.'
                  : undefined,
                hidden: !canAdjust,
              },
              {
                label: 'Correct batch',
                icon: PencilLine,
                onSelect: () => setCorrecting(item),
                hidden: !canCorrectBatch,
              },
            ]}
          />
        ),
      },
    );
    return columns;
  }, [canSeeCosts, canStock, canAdjust, canCorrectBatch, mustPickCounter]);

  if (!canManage) {
    return (
      <div className="glass-panel p-8 rounded-2xl border border-border bg-card text-center space-y-2">
        <Lock className="w-10 h-10 mx-auto text-muted-foreground" />
        <h2 className="text-foreground font-bold">Inventory is not part of your role</h2>
        <p className="text-xs text-muted-foreground">
          Stock and expiry permissions are needed to open this screen.
        </p>
      </div>
    );
  }

  const rows = register.rows;
  const bucketTotals = register.summary;
  // Opened from Master › Products: the catalogue itself, without the stock
  // dashboard that belongs to Inventory.
  const isCatalogue = (view === 'items' && !alertsOnly) || view === 'import';

  // One path, two pages: Batch stock (Inventory › Batch Stock) and Products /
  // Medicines (Master), each with its own menu entry and heading. A tab that
  // crosses to the other carries that page's name and the leave-arrow.
  const onBatchPage = view === 'batches';
  const viewTabs = (
    <div
      role="tablist"
      aria-label="Inventory view"
      className="order-first flex h-9 items-center gap-1 bg-background p-1 rounded-lg border border-border text-xs shrink-0"
    >
      {(
        onBatchPage
          ? ([
              ['batches', 'Batch stock', false],
              ['items', 'Products / Medicines', true],
            ] as const)
          : ([
              ['batches', 'Batch stock', true],
              ['items', 'All items', false],
              ...(canStock ? ([['import', 'Import', false]] as const) : []),
            ] as const)
      ).map(([key, label, leaves]) => (
        <button
          key={key}
          role="tab"
          aria-selected={view === key}
          onClick={() => showView(key)}
          className={`h-full px-3 rounded-md text-xs font-bold transition-all inline-flex items-center gap-1 ${
            view === key
              ? 'bg-primary text-primary-foreground'
              : 'text-muted-foreground hover:text-foreground'
          }`}
        >
          {label}
          {leaves && <ArrowUpRight className="w-3 h-3 opacity-70" aria-label="opens another page" />}
        </button>
      ))}
    </div>
  );

  return (
    <div className="space-y-6 relative">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 glass-panel p-5 rounded-2xl">
        <div>
          <h1 className="text-xl font-bold text-foreground flex items-center gap-2">
            <Pill className="w-5 h-5 text-primary-emphasis" />
            {onBatchPage ? 'Batch stock' : 'Products / Medicines'}
          </h1>
          <p className="text-xs text-muted-foreground mt-1">
            {!onBatchPage
              ? 'Every item you stock. Add one with New item, open one to edit it, or delete one nothing uses.'
              : 'Live batch register with expiry buckets, valuation and the movement ledger behind every item.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            onClick={() =>
              void toast.run(() => inventoryApi.exportMedicines(scope), {
                success: (name) => `Exported ${name}.`,
                failure: 'Export failed.',
              })
            }
            className={`${buttonClass.secondary} whitespace-nowrap`}
          >
            Export CSV
          </button>
          <button
            onClick={() => showView('import')}
            disabled={!canStock}
            title={
              canStock
                ? `Items and opening stock from your old billing software${onBatchPage ? ' (opens Products / Medicines)' : ''}`
                : stockHelp
            }
            className={`${buttonClass.secondary} whitespace-nowrap`}
          >
            {canStock ? <Upload className="w-4 h-4" /> : <Lock className="w-4 h-4" />} Import
            {onBatchPage && canStock && <ArrowUpRight className="w-3.5 h-3.5 opacity-70" aria-label="opens another page" />}
          </button>
          <button
            onClick={() => setIsAddOpen(true)}
            disabled={!canStock}
            title={canStock ? undefined : stockHelp}
            className={`${buttonClass.primary} whitespace-nowrap`}
          >
            {canStock ? <Plus className="w-4 h-4 stroke-[2.5]" /> : <Lock className="w-4 h-4" />} New item
          </button>
        </div>
      </div>

      {!canStock && <PermissionNote>{stockHelp}</PermissionNote>}

      {/* Summary */}
      {!isCatalogue && (
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="glass-card p-4 rounded-2xl border border-border">
          <div className="text-[11px] font-semibold text-muted-foreground">
            Stock value (at current purchase price)
          </div>
          <div className="text-xl font-black text-primary-emphasis mt-1 tabular-nums">
            {canSeeCosts && summary && summary.inventoryValue !== undefined ? moneyWhole(summary.inventoryValue) : '—'}
          </div>
          <div className="text-[11px] text-muted-foreground mt-1">
            {/* No units total: different items' quantities add up to nothing. */}
            {summary ? (summary.branchId ? 'This branch' : 'All locations') : ''}
          </div>
        </div>

        <div className="glass-card p-4 rounded-2xl border border-border">
          <div className="text-[11px] font-semibold text-muted-foreground">Catalogue</div>
          <div className="text-xl font-black text-foreground mt-1 tabular-nums">
            {summary ? count(summary.total) : '—'}
          </div>
          <div className="text-[11px] text-success-emphasis mt-1 font-bold">
            {summary ? `${count(summary.inStock)} in stock` : ''}
          </div>
        </div>

        <div className="glass-card p-4 rounded-2xl border border-border">
          <div className="text-[11px] font-semibold text-muted-foreground">Batches listed</div>
          <div className="text-xl font-black text-info-emphasis mt-1 tabular-nums">
            {count(register.totalCount)}
          </div>
          <div className="text-[11px] text-info-emphasis mt-1 font-bold tabular-nums">
            {register.truncated
              ? `Page ${count(registerPage.page)} of ${count(pageCount(register.totalCount, registerPage.pageSize))}`
              : 'All on one page'}
          </div>
        </div>

        <div className="glass-card p-4 rounded-2xl border border-border">
          <div className="text-[11px] font-semibold text-muted-foreground">Alerts</div>
          <div className="text-xl font-black text-warning-emphasis mt-1 tabular-nums">
            {summary ? `${count(summary.lowStock)} low / ${count(summary.nearExpiry)} expiring` : '—'}
          </div>
          <div className="text-[11px] text-danger-emphasis mt-1 font-bold">
            {summary
              ? `${count(summary.outOfStock)} out of stock · ${count(summary.expired ?? 0)} expired`
              : ''}
          </div>
        </div>
      </div>

      )}

      {/* Expiry buckets */}
      {!isCatalogue && bucketTotals.length > 0 && (
        <div className="glass-panel p-4 rounded-2xl border border-border bg-card">
          <div className="text-[11px] font-bold text-muted-foreground mb-3">
            {canSeeCosts ? 'Value at risk by expiry bucket' : 'Stock at risk by expiry bucket'}
          </div>
          <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-2 text-xs">
            {bucketTotals.map((bucket) => (
              <div key={bucket.bucket} className="p-3 rounded-xl bg-background border border-border">
                <div className="text-[11px] text-muted-foreground font-bold">{bucket.bucket}</div>
                <div className="tabular-nums font-black text-foreground mt-1">
                  {canSeeCosts && bucket.stockValue !== undefined
                    ? moneyWhole(bucket.stockValue)
                    : `${count(bucket.batchCount)} batches`}
                </div>
                {canSeeCosts && bucket.stockValue !== undefined && (
                  <div className="text-[11px] text-muted-foreground tabular-nums">{count(bucket.batchCount)} batches</div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {view === 'import' && canStock && (
        <div className="space-y-3">
          <div className="flex">{viewTabs}</div>
          <ItemsImport
            onImported={() => {
              setItemsVersion((version) => version + 1);
              void load();
            }}
          />
        </div>
      )}

      {/* Lists */}
      {view !== 'import' && (
      <div className="space-y-3">
        <DataTableToolbar
          search={searchQuery}
          onSearchChange={setSearchQuery}
          searchPlaceholder={
            view === 'items'
              ? 'Search name, salt, company or code…'
              : 'Search medicine name, code or batch number…'
          }
          filters={
            <>
              {viewTabs}
              {view === 'items' ? (
                alertsOnly ? (
                  <span className="h-9 px-3 rounded-lg border bg-warning/20 text-warning-emphasis border-warning/40 text-xs font-bold inline-flex items-center gap-1.5">
                    Alerts only
                    <button
                      onClick={clearAlerts}
                      aria-label="Show all items"
                      className="hover:text-foreground"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </span>
                ) : (
                  <DataTableFilter
                    label="Item status"
                    value={itemStatus}
                    onChange={setItemStatus}
                    options={ITEM_STATUS_OPTIONS}
                  />
                )
              ) : (
                <DataTableFilter
                  label="Expiry bucket"
                  value={bucket}
                  onChange={setBucket}
                  options={BUCKET_OPTIONS}
                />
              )}
              <DataTableFilter label="Company" value={stockFilters.manufacturer} onChange={setStockFilter('manufacturer')} options={companyOptions} />
              <DataTableFilter label="Category" value={stockFilters.category} onChange={setStockFilter('category')} options={categoryOptions} />
              <DataTableFilter label="Supplier" value={stockFilters.supplier} onChange={setStockFilter('supplier')} options={supplierOptions} />
              <DataTableFilter label="Schedule" value={stockFilters.schedule} onChange={setStockFilter('schedule')} options={SCHEDULE_FILTER_OPTIONS} />
              <DataTableFilter label="Item type" value={stockFilters.itemType} onChange={setStockFilter('itemType')} options={ITEM_TYPE_FILTER_OPTIONS} />
              <DataTableFilter label="Narcotic" value={stockFilters.narcotic} onChange={setStockFilter('narcotic')} options={NARCOTIC_FILTER_OPTIONS} />
              <input
                value={stockFilters.rack}
                onChange={(event) => setStockFilter('rack')(event.target.value)}
                placeholder="Rack no."
                aria-label="Rack no."
                className={`${inputClass} w-full sm:w-28`}
              />
              <DataTableFilter label="Tax %" value={stockFilters.tax} onChange={setStockFilter('tax')} options={TAX_FILTER_OPTIONS} />
              <input
                value={stockFilters.unit}
                onChange={(event) => setStockFilter('unit')(event.target.value)}
                placeholder="Unit (Strip…)"
                aria-label="Unit"
                className={`${inputClass} w-full sm:w-32`}
              />
              <input
                value={stockFilters.pack}
                onChange={(event) => setStockFilter('pack')(event.target.value.replace(/\D/g, ''))}
                placeholder="Units / pack"
                aria-label="Units per pack (conversion)"
                inputMode="numeric"
                className={`${inputClass} w-full sm:w-28`}
              />
              <DataTableFilter label="Negative stock" value={stockFilters.negative} onChange={setStockFilter('negative')} options={NEGATIVE_FILTER_OPTIONS} />
              <DataTableFilter label="Dump stock" value={stockFilters.dump} onChange={setStockFilter('dump')} options={DUMP_FILTER_OPTIONS} className="w-full sm:w-44" />
            </>
          }
          isFiltered={isFiltered}
          onReset={resetFilters}
          onRefresh={() => {
            void load();
            void loadItems();
          }}
          isRefreshing={view === 'items' ? isItemsLoading : isLoading}
        />

        {/* Item master */}
        {view === 'items' && (
          <DataTable
            columns={itemColumns}
            data={items}
            getRowId={(item) => item.id}
            loading={isItemsLoading}
            loadingText="Loading items…"
            noun={alertsOnly ? 'items needing attention' : 'items'}
            total={itemTotal}
            page={itemsPage.page}
            pageSize={itemsPage.pageSize}
            onPageChange={itemsPage.setPage}
            onPageSizeChange={itemsPage.setPageSize}
            sort={itemSort}
            onSort={sortItems}
            emptyState={
              alertsOnly
                ? 'No alerts — nothing is low, out of stock, near expiry or expired.'
                : 'No items match this search.'
            }
          />
        )}

        {/* Register - nearest expiry first, as the server sends it. */}
        {view === 'batches' && (
          <DataTable
            columns={batchColumns}
            data={rows}
            getRowId={(row) => row.id}
            loading={isLoading}
            loadingText="Loading stock…"
            noun="batches"
            total={register.totalCount}
            page={registerPage.page}
            pageSize={registerPage.pageSize}
            onPageChange={registerPage.setPage}
            onPageSizeChange={registerPage.setPageSize}
            emptyState="No batches match this filter."
          />
        )}
      </div>
      )}

      {isAddOpen && canStock && (
        <ItemFormModal
          onClose={() => setIsAddOpen(false)}
          onSaved={(created) => {
            setIsAddOpen(false);
            // Straight to the item list, on the item just made: it is there
            // even with no stock, or with its stock still in the warehouse -
            // the two cases that kept it out of the batch view.
            setSearchQuery(created.code);
            showView('items');
            setItemsVersion((version) => version + 1);
            void load();
          }}
        />
      )}

      {editingItem && canStock && (
        <ItemFormModal
          record={editingItem}
          onClose={() => setEditingItem(null)}
          onSaved={() => {
            setEditingItem(null);
            setItemsVersion((version) => version + 1);
            void load();
          }}
        />
      )}

      {correcting && canCorrectBatch && (
        <BatchCorrectionModal
          batch={correcting}
          onClose={() => setCorrecting(null)}
          onSaved={() => {
            setCorrecting(null);
            void load();
          }}
        />
      )}

      {adjusting && canAdjust && !mustPickCounter && (
        <StockAdjustmentModal
          row={adjusting}
          pharmacyId={activePharmacyId}
          onClose={() => setAdjusting(null)}
          onSaved={() => {
            setAdjusting(null);
            void load();
          }}
        />
      )}

      {/* Movement ledger */}
      {ledgerRow && canStock && (
        <Modal
          title={`Stock movement — ${ledgerRow.medicineName}`}
          description={
            <span className="tabular-nums">
              Batch {ledgerRow.batchNo} &bull;{' '}
              {showQty(ledgerRow.stockQty, { unitsPerPack: ledgerRow.unitsPerPurchaseUnit, packLabel: ledgerRow.purchaseUnitLabel, unitLabel: ledgerRow.salesUnitLabel })}{' '}
              in stock
            </span>
          }
          icon={Layers}
          size="xl"
          onClose={() => setLedgerRow(null)}
          bodyClassName="space-y-4"
        >
          <div className="overflow-x-auto max-h-96 rounded-lg border border-border">
            <table className="w-full text-left text-[13px]">
              <thead className="bg-muted text-xs text-muted-foreground font-semibold sticky top-0">
                <tr>
                  <th className="py-2.5 px-3">When</th>
                  <th className="py-2.5 px-3">Type</th>
                  <th className="py-2.5 px-3">Batch</th>
                  <th className="py-2.5 px-3">Reference</th>
                  <th className="py-2.5 px-3 text-right">Qty</th>
                  <th className="py-2.5 px-3 text-right">Balance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border tabular-nums text-foreground">
                {isLedgerLoading ? (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-muted-foreground">
                      Loading movements…
                    </td>
                  </tr>
                ) : ledger.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-muted-foreground">
                      No recorded movement for this item yet.
                    </td>
                  </tr>
                ) : (
                  ledger.map((entry) => (
                    <tr key={entry.id} className="hover:bg-muted">
                      <td className="py-2.5 px-3 text-muted-foreground">
                        {formatDateTime(entry.transactionDate)}
                      </td>
                      <td className="py-2.5 px-3">
                        <span className={`font-bold ${TYPE_TONE[entry.type] ?? 'text-foreground'}`}>
                          {entry.type}
                        </span>
                      </td>
                      <td className="py-2.5 px-3">{entry.batchNo ?? '—'}</td>
                      <td className="py-2.5 px-3">{entry.referenceCode ?? entry.code}</td>
                      <td className="py-2.5 px-3 text-right font-bold whitespace-nowrap">
                        {entry.newStock >= entry.previousStock ? '+' : ''}
                        {showQty(entry.newStock - entry.previousStock, { unitsPerPack: ledgerRow.unitsPerPurchaseUnit, packLabel: ledgerRow.purchaseUnitLabel, unitLabel: ledgerRow.salesUnitLabel })}
                      </td>
                      <td className="py-2.5 px-3 text-right font-bold text-foreground whitespace-nowrap">
                        {showQty(entry.newStock, { unitsPerPack: ledgerRow.unitsPerPurchaseUnit, packLabel: ledgerRow.purchaseUnitLabel, unitLabel: ledgerRow.salesUnitLabel })}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          <Pagination
            page={ledgerPage.page}
            pageSize={ledgerPage.pageSize}
            total={ledgerTotal}
            onPageChange={ledgerPage.setPage}
            onPageSizeChange={ledgerPage.setPageSize}
            noun="movements"
            isLoading={isLedgerLoading}
            className="px-0 pb-0"
          />
        </Modal>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------


function StockAdjustmentModal({
  row,
  pharmacyId,
  onClose,
  onSaved,
}: {
  row: BatchRegisterRow;
  pharmacyId?: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const toast = useToast();
  const [direction, setDirection] = useState<'increase' | 'decrease'>('increase');
  const [quantity, setQuantity] = useState(1);
  const [reasonCode, setReasonCode] = useState<AdjustmentReason>('Counting Error');
  const [notes, setNotes] = useState('');
  const selfApproval = useAdjustmentSelfApproval();
  const [isSaving, setIsSaving] = useState(false);
  const formId = useId();

  // No FEFO reason is asked for here, and none is sent: a correction names the
  // batch it is correcting, so the API skips the expiry-order check entirely
  // for a named batch. Asking would make a recount on a later-expiring batch
  // borrow a dispensing reason that is then thrown away.

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    const reasonError = adjustmentReasonError(reasonCode, notes);
    if (reasonError) {
      toast.error(reasonError);
      return;
    }
    setIsSaving(true);
    const done = await toast.run(
      () =>
        inventoryApi.requestAdjustment({
          medicineId: row.medicineId,
          batchId: row.id,
          direction,
          quantity: Math.abs(quantity),
          reasonCode,
          ...(notes.trim() ? { notes: notes.trim() } : {}),
          ...(selfApproval ? { approveNow: true } : {}),
          ...(pharmacyId ? { pharmacyId } : {}),
        }),
      { success: adjustmentSavedMessage, failure: 'Adjustment refused.' },
    );
    setIsSaving(false);
    if (done) onSaved();
  };

  return (
    <Modal
      title="Adjust stock"
      description={
        <span className="tabular-nums">
          {row.medicineName} &bull; batch {row.batchNo} &bull;{' '}
          {showQty(row.stockQty, { unitsPerPack: row.unitsPerPurchaseUnit, packLabel: row.purchaseUnitLabel, unitLabel: row.salesUnitLabel })} on hand
        </span>
      }
      icon={SlidersHorizontal}
      size="sm"
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} className={buttonClass.ghost}>
            Cancel
          </button>
          <button type="submit" form={formId} disabled={isSaving} className={buttonClass.primary}>
            {isSaving ? 'Saving…' : selfApproval ? 'Post adjustment' : 'Send for approval'}
          </button>
        </>
      }
    >
      <form id={formId} onSubmit={submit} className="space-y-5">
        <Segmented
          ariaLabel="Direction"
          options={[
            { value: 'increase', label: 'Increase' },
            { value: 'decrease', label: 'Decrease' },
          ]}
          value={direction}
          onChange={setDirection}
        />

        <Field label="Quantity" required>
          <QtyUnit unit={row.salesUnitLabel} qty={quantity}>
            <input
              required
              type="number"
              min={1}
              value={quantity}
              onChange={(event) => setQuantity(Number(event.target.value))}
              className={`${inputClass} tabular-nums font-semibold`}
            />
          </QtyUnit>
        </Field>

        <AdjustmentReasonFields
          reasonCode={reasonCode}
          onReasonCode={setReasonCode}
          notes={notes}
          onNotes={setNotes}
        />
      </form>
    </Modal>
  );
}

export default function InventoryPage() {
  return (
    <Suspense fallback={<div className="text-xs text-muted-foreground">Loading inventory…</div>}>
      <InventoryScreen />
    </Suspense>
  );
}

/**
 * A price per pack, with the per-unit price underneath when the pack holds
 * several: "₹1,400.00 / strip" over "₹280.00 / capsule".
 */
function PackPrice({ item, perUnit, strong = false }: { item: Medicine; perUnit: number; strong?: boolean }) {
  const units = Math.max(1, Number(item.unitsPerPurchaseUnit) || 1);
  return (
    <>
      <div className={`tabular-nums ${strong ? 'font-bold text-primary-emphasis' : 'font-semibold text-foreground'}`}>
        {money(perUnit * units)}
        {units > 1 && (
          <span className="font-normal text-muted-foreground"> / {(item.purchaseUnitLabel || 'pack').toLowerCase()}</span>
        )}
      </div>
      {units > 1 && (
        <div className="text-xs text-muted-foreground tabular-nums">
          {money(perUnit)} / {(item.salesUnitLabel || 'unit').toLowerCase()}
        </div>
      )}
    </>
  );
}
