'use client';

import React, { useCallback, useMemo, useState } from 'react';
import Link from 'next/link';
import type { ColumnDef } from '@tanstack/react-table';
import { AlertTriangle, Globe2, Loader2, Save, ShoppingBag, Store } from 'lucide-react';
import { useRBAC } from '@/lib/rbacStore';
import { useToast } from '@/lib/toast';
import { count, formatDateTime, money, moneyWhole, showQty } from '@/lib/format';
import { useDebouncedLoadEffect } from '@/lib/useLoadEffect';
import { usePageState } from '@/lib/usePagination';
import { usePersistentSort } from '@/lib/usePersistentSort';
import { sortParam, toggleSort, type SortDirections, type TableSort } from '@/lib/tableSort';
import { permissionHelp } from '@/lib/permissionHelp';
import {
  storefrontApi,
  type StorefrontCatalogueItem,
  type StorefrontOrder,
  type StorefrontOrderSummary,
  type StorefrontSettings,
} from '@/lib/api/storefrontApi';
import {
  buildSettingsPayload,
  CATALOGUE_FILTER_LABEL,
  CATALOGUE_FILTERS,
  catalogueQuery,
  splitListable,
  toSettingsDraft,
  type CatalogueFilter,
  type StorefrontSettingsDraft,
} from '@/lib/storefront';
import { reservationStatusTone } from '@/lib/salesDelivery';
import type { Reservation } from '@/lib/api/salesDeliveryApi';
import { PermissionNote } from '@/components/PermissionNote';
import {
  DataTable,
  DataTableFilter,
  DataTableToolbar,
  dateModifiedColumn,
} from '@/components/ui/DataTable';
import { strengthSuffix } from '@/lib/productName';
import {
  Affix,
  Field,
  FormGrid,
  FormSection,
  Notice,
  SelectBox,
  Toggle,
  inputClass,
  smallButtonClass,
  textareaClass,
} from '@/components/ui/form';
import { errorText, KpiTile, PageHeader, StatusChip } from '../sales/invoices/_parts';

const PAGE_SIZE = 25;

/** The catalogue columns a header click can sort by - all in the API's `sortableColumns`. */
type CatalogueSortColumn = 'name' | 'schedule' | 'mrp' | 'sellingPrice' | 'updatedAt';

const CATALOGUE_SORT_DIRECTIONS: SortDirections<CatalogueSortColumn> = {
  name: 'ASC',
  schedule: 'ASC',
  mrp: 'DESC',
  sellingPrice: 'DESC',
  updatedAt: 'DESC',
};

/** Newest change first, as on every list; a sort the operator picks is remembered. */
const CATALOGUE_DEFAULT_SORT: TableSort<CatalogueSortColumn> = { column: 'updatedAt', direction: 'DESC' };

const CATALOGUE_FILTER_OPTIONS = CATALOGUE_FILTERS.map((value) => ({
  value,
  label: CATALOGUE_FILTER_LABEL[value],
}));

/**
 * E-commerce: the patient-portal storefront's back office.
 *
 * Three jobs on one screen - the storefront's terms, which items are sold
 * online, and a look at what patients have ordered. Orders themselves are
 * worked on Online Orders, where they arrive as stock holds; this screen only
 * summarises them and links there.
 *
 * Online ordering is OTC-only. Prescription items are shown with the reason
 * they cannot be listed and cannot be ticked; the server refuses them anyway.
 */
export default function ECommercePage() {
  const { currentUser, hasAccess } = useRBAC();
  // pharmacy-storefront.controller.ts: reads take inventory:stock or
  // dispensing:issue; settings and listing writes take inventory:stock.
  const canManage = hasAccess('CAN_MANAGE_STOCK');
  const canView = canManage || hasAccess('CAN_CREATE_POS_BILL');

  if (!canView) {
    return (
      <PermissionNote>
        {permissionHelp('manage the online storefront', currentUser?.role, [
          'tenant:pharmacy.inventory:stock',
          'tenant:pharmacy.dispensing:issue',
        ])}
      </PermissionNote>
    );
  }

  return (
    <div className="space-y-5">
      <PageHeader
        icon={Globe2}
        title="E-commerce"
        subtitle="Let patients order over-the-counter medicines from the patient portal. Orders arrive as holds on Online Orders."
        actions={
          <Link href="/online-orders" className={smallButtonClass.secondary}>
            <ShoppingBag className="w-3.5 h-3.5" /> Open Online Orders
          </Link>
        }
      />
      <OrderSummary />
      <SettingsSection canManage={canManage} />
      <CatalogueSection canManage={canManage} />
      <RecentOrdersSection />
    </div>
  );
}

function OrderSummary() {
  const [summary, setSummary] = useState<StorefrontOrderSummary | null>(null);
  const load = useCallback(async () => {
    try {
      setSummary(await storefrontApi.orderSummary());
    } catch {
      setSummary(null);
    }
  }, []);
  useDebouncedLoadEffect(load, [load], 0);

  return (
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
      <KpiTile label="Online orders held" value={summary ? count(summary.held) : '—'} tone="text-info-emphasis" />
      <KpiTile
        label="Paid, awaiting pickup or delivery"
        value={summary ? count(summary.paid) : '—'}
        tone="text-success-emphasis"
      />
      <KpiTile label="Open order value" value={summary ? moneyWhole(summary.openValue) : '—'} tone="text-primary-emphasis" />
      <KpiTile
        label="Completed"
        value={summary ? count(summary.collected) : '—'}
        hint={summary ? `${count(summary.released + summary.expired)} cancelled or lapsed` : undefined}
      />
    </div>
  );
}

function SettingsSection({ canManage }: { canManage: boolean }) {
  const toast = useToast();
  const { allCounters, clinicBranches } = useRBAC();
  const [settings, setSettings] = useState<StorefrontSettings | null>(null);
  const [draft, setDraft] = useState<StorefrontSettingsDraft | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      const loaded = await storefrontApi.getSettings();
      setSettings(loaded);
      setDraft(toSettingsDraft(loaded));
      setLoadError(null);
    } catch (err) {
      setLoadError(errorText(err, 'The storefront settings could not be loaded.'));
    }
  }, []);
  useDebouncedLoadEffect(load, [load], 0);

  const set = <K extends keyof StorefrontSettingsDraft>(key: K, value: StorefrontSettingsDraft[K]) =>
    setDraft((current) => (current ? { ...current, [key]: value } : current));

  const built = draft && settings ? buildSettingsPayload(draft, { multiplePharmacies: settings.multiplePharmacies }) : null;

  const save = async () => {
    if (!built?.payload) return;
    const payload = built.payload;
    setIsSaving(true);
    const saved = await toast.run(() => storefrontApi.saveSettings(payload), {
      success: (row) => (row.enabled ? 'Storefront saved - patients can order.' : 'Storefront saved - online ordering is off.'),
      failure: 'Could not save the storefront settings.',
      forbidden: permissionHelp('change the storefront', undefined, ['tenant:pharmacy.inventory:stock']),
    });
    setIsSaving(false);
    if (saved) {
      setSettings(saved);
      setDraft(toSettingsDraft(saved));
    }
  };

  return (
    <FormSection
      icon={Store}
      title="Storefront settings"
      hint="Which counter fulfils online orders, and on what terms."
      actions={
        canManage && draft ? (
          <button
            type="button"
            onClick={() => void save()}
            disabled={isSaving || Boolean(built?.problem)}
            className={smallButtonClass.primary}
          >
            {isSaving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />} Save
          </button>
        ) : null
      }
    >
      {loadError ? (
        <Notice tone="danger">{loadError}</Notice>
      ) : !draft || !settings ? (
        <span className="inline-flex items-center gap-2 text-muted-foreground text-sm">
          <Loader2 className="w-4 h-4 animate-spin" /> Loading…
        </span>
      ) : (
        <fieldset disabled={!canManage || isSaving} className="space-y-5">
          <div className="flex flex-wrap gap-2">
            <Toggle label="Online ordering on" on={draft.enabled} onChange={(value) => set('enabled', value)} />
            <Toggle label="Pickup at the counter" on={draft.allowPickup} onChange={(value) => set('allowPickup', value)} />
            <Toggle
              label="Home delivery"
              on={draft.allowHomeDelivery}
              onChange={(value) => set('allowHomeDelivery', value)}
            />
          </div>

          <FormGrid columns={3}>
            {settings.multiplePharmacies ? (
              <Field label="Fulfilment pharmacy" required={draft.enabled} hint="Stock for online orders is held at this pharmacy.">
                <SelectBox value={draft.fulfilmentPharmacyId} onChange={(value) => set('fulfilmentPharmacyId', value)}>
                  <option value="">Choose a pharmacy</option>
                  {allCounters.map((counter) => (
                    <option key={counter.id} value={counter.id}>
                      {counter.name}
                    </option>
                  ))}
                </SelectBox>
              </Field>
            ) : (
              <Field label="Fulfilment branch" hint="The branch online orders are billed under.">
                <SelectBox value={draft.fulfilmentBranchId} onChange={(value) => set('fulfilmentBranchId', value)}>
                  <option value="">Clinic default</option>
                  {clinicBranches.map((branch) => (
                    <option key={branch.id} value={branch.id}>
                      {branch.name}
                    </option>
                  ))}
                </SelectBox>
              </Field>
            )}
            <Field label="Hold orders for" required hint="Hours an unpaid order keeps its stock before it lapses.">
              <Affix suffix="hrs">
                <input
                  type="number"
                  min={1}
                  max={720}
                  step={1}
                  value={draft.holdHours}
                  onChange={(event) => set('holdHours', event.target.value)}
                  className={`${inputClass} pr-12 tabular-nums`}
                />
              </Affix>
            </Field>
            <Field label="Minimum order">
              <Affix prefix="₹">
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={draft.minOrderValue}
                  onChange={(event) => set('minOrderValue', event.target.value)}
                  className={`${inputClass} pl-8 tabular-nums`}
                />
              </Affix>
            </Field>
            <Field label="Delivery charge">
              <Affix prefix="₹">
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={draft.deliveryCharge}
                  onChange={(event) => set('deliveryCharge', event.target.value)}
                  className={`${inputClass} pl-8 tabular-nums`}
                />
              </Affix>
            </Field>
            <Field label="Free delivery at or above" hint="Leave blank to always charge delivery.">
              <Affix prefix="₹">
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={draft.freeDeliveryAbove}
                  onChange={(event) => set('freeDeliveryAbove', event.target.value)}
                  className={`${inputClass} pl-8 tabular-nums`}
                />
              </Affix>
            </Field>
            <Field label="Delivers to PIN codes" hint="Comma or space separated. Leave blank to deliver anywhere.">
              <input
                value={draft.pincodes}
                onChange={(event) => set('pincodes', event.target.value)}
                placeholder="560001, 560002"
                className={inputClass}
              />
            </Field>
          </FormGrid>

          <Field label="Note shown to patients" hint="Timings, pickup instructions, anything patients should know.">
            <textarea
              value={draft.notes}
              onChange={(event) => set('notes', event.target.value)}
              maxLength={1000}
              className={textareaClass}
            />
          </Field>

          {built?.problem && <Notice tone="warning">{built.problem}</Notice>}
          {!canManage && (
            <Notice tone="muted">
              {permissionHelp('change the storefront', undefined, ['tenant:pharmacy.inventory:stock'])}
            </Notice>
          )}
          <Notice tone="info">
            Online ordering is limited to OTC items. The delivery charge is quoted to the patient and collected with the
            delivery; a payment link, when the clinic has a gateway, covers the medicines.
          </Notice>
        </fieldset>
      )}
    </FormSection>
  );
}

function CatalogueSection({ canManage }: { canManage: boolean }) {
  const toast = useToast();
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<CatalogueFilter>('all');
  const [sort, setSort] = usePersistentSort('e-commerce.catalogue', CATALOGUE_DEFAULT_SORT, CATALOGUE_SORT_DIRECTIONS);
  const { page, pageSize, setPage, setPageSize } = usePageState(
    `${search.trim()}|${filter}|${sortParam(sort)}`,
    PAGE_SIZE,
  );
  const [rows, setRows] = useState<StorefrontCatalogueItem[]>([]);
  const [total, setTotal] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [isSaving, setIsSaving] = useState(false);

  const load = useCallback(async () => {
    setIsLoading(true);
    try {
      const result = await storefrontApi.listCatalogue({
        ...catalogueQuery({ page, limit: pageSize, search, filter }),
        sortBy: sortParam(sort),
      });
      setRows(result.data);
      setTotal(result.meta.totalItems);
      setError(null);
    } catch (err) {
      setRows([]);
      setTotal(0);
      setError(errorText(err, 'The catalogue could not be loaded.'));
    } finally {
      setIsLoading(false);
    }
  }, [page, pageSize, search, filter, sort]);

  useDebouncedLoadEffect(load, [load], 250);

  const selectedRows = useMemo(() => rows.filter((row) => selected.has(row.id)), [rows, selected]);
  const selectableRows = useMemo(
    () => rows.filter((row) => !row.notListableReason || row.onlineListed),
    [rows],
  );
  const allSelected = selectableRows.length > 0 && selectableRows.every((row) => selected.has(row.id));

  const toggle = (id: string) =>
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const onSort = (column: string) =>
    setSort((current) => toggleSort(current, column as CatalogueSortColumn, CATALOGUE_SORT_DIRECTIONS));

  const isFiltered = search.trim() !== '' || filter !== 'all';
  const resetFilters = () => {
    setSearch('');
    setFilter('all');
  };

  const apply = async (listed: boolean) => {
    const { listable, refused } = splitListable(selectedRows);
    const ids = (listed ? listable : selectedRows).map((row) => row.id);
    if (!ids.length) {
      toast.info(listed ? 'Only OTC items can be listed online.' : 'Tick the items to unlist.');
      return;
    }
    setIsSaving(true);
    const result = await toast.run(() => storefrontApi.setListing(ids, listed), {
      success: (res) =>
        `${count(res.updated)} item${res.updated === 1 ? '' : 's'} ${listed ? 'listed' : 'unlisted'}` +
        (listed && refused.length ? `; ${count(refused.length)} prescription item(s) left off.` : '.'),
      failure: listed ? 'Could not list the items.' : 'Could not unlist the items.',
      forbidden: permissionHelp('change what is sold online', undefined, ['tenant:pharmacy.inventory:stock']),
    });
    setIsSaving(false);
    if (result) {
      setSelected(new Set());
      await load();
    }
  };

  // Catalogue rows are built field by field and carry no `updatedAt`, so
  // there is no Date modified column.
  const columns = useMemo<ColumnDef<StorefrontCatalogueItem>[]>(
    () => [
      {
        id: 'select',
        header: () =>
          canManage ? (
            <input
              type="checkbox"
              aria-label="Tick every listable item on this page"
              checked={allSelected}
              onChange={() =>
                setSelected((current) => {
                  const next = new Set(current);
                  for (const row of selectableRows) {
                    if (allSelected) next.delete(row.id);
                    else next.add(row.id);
                  }
                  return next;
                })
              }
            />
          ) : null,
        meta: { headerClassName: 'w-8', className: 'w-8' },
        cell: ({ row: { original: row } }) => (
          // A prescription item that is somehow listed can still be
          // ticked, so it can be unlisted; it can never be listed.
          <input
            type="checkbox"
            aria-label={`Tick ${row.name}`}
            disabled={!canManage || (Boolean(row.notListableReason) && !row.onlineListed)}
            checked={selected.has(row.id)}
            onChange={() => toggle(row.id)}
          />
        ),
      },
      {
        id: 'name',
        header: 'Item',
        enableSorting: true,
        meta: { className: 'text-xs text-foreground' },
        cell: ({ row: { original: row } }) => (
          <>
            <div className="font-semibold">
              {row.name}
              {strengthSuffix(row.name, row.strength) ? (
                <span className="text-muted-foreground font-normal"> {strengthSuffix(row.name, row.strength)}</span>
              ) : null}
            </div>
            <div className="text-[11px] text-muted-foreground">
              {[row.code, row.dosageForm, row.packSize, row.manufacturer].filter(Boolean).join(' • ')}
            </div>
          </>
        ),
      },
      {
        id: 'schedule',
        header: 'Schedule',
        enableSorting: true,
        meta: { className: 'text-xs text-foreground' },
        cell: ({ row: { original: row } }) => (
          <>
            <div className={row.otc ? 'text-success-emphasis font-semibold' : 'font-semibold'}>{row.schedule}</div>
            {row.notListableReason && (
              <div className="text-[11px] text-muted-foreground max-w-48 truncate" title={row.notListableReason}>
                {row.notListableReason}
              </div>
            )}
          </>
        ),
      },
      {
        id: 'mrp',
        header: 'MRP',
        enableSorting: true,
        meta: { align: 'right', className: 'text-xs tabular-nums text-foreground' },
        cell: ({ row: { original: row } }) => money(row.mrp),
      },
      {
        id: 'sellingPrice',
        header: 'Selling price',
        enableSorting: true,
        meta: { align: 'right', className: 'text-xs tabular-nums font-semibold text-foreground' },
        cell: ({ row: { original: row } }) => money(row.sellingPrice),
      },
      // The sellable figure at the fulfilment counter, not the tenant-wide
      // `stockQty` the API sorts by, so this column does not sort.
      {
        id: 'availableQty',
        header: 'Pharmacy stock',
        meta: { align: 'right', className: 'text-xs tabular-nums' },
        cell: ({ row: { original: row } }) => (
          <span className={row.availableQty > 0 ? 'text-foreground' : 'text-danger-emphasis'}>
            {showQty(row.availableQty, { unitsPerPack: row.unitsPerPurchaseUnit, packLabel: row.purchaseUnitLabel, unitLabel: row.salesUnitLabel })}
          </span>
        ),
      },
      {
        id: 'onlineListed',
        header: 'Online',
        meta: { align: 'center', className: 'text-xs' },
        cell: ({ row: { original: row } }) =>
          row.onlineListed ? (
            <StatusChip tone="bg-success/15 text-success-emphasis border-success/40">Listed</StatusChip>
          ) : (
            <StatusChip tone="bg-muted text-muted-foreground border-border">Not listed</StatusChip>
          ),
      },
      dateModifiedColumn<StorefrontCatalogueItem>((item) => item.updatedAt, { sortable: true }),
    ],
    [canManage, allSelected, selectableRows, selected],
  );

  return (
    <FormSection
      icon={ShoppingBag}
      title="Online catalogue"
      hint="Tick OTC items to sell them on the patient portal. Stock is what the fulfilment counter can sell now."
      actions={
        canManage ? (
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void apply(true)}
              disabled={isSaving || selectedRows.length === 0}
              className={smallButtonClass.primary}
            >
              List online
            </button>
            <button
              type="button"
              onClick={() => void apply(false)}
              disabled={isSaving || selectedRows.length === 0}
              className={smallButtonClass.secondary}
            >
              Unlist
            </button>
          </div>
        ) : null
      }
    >
      <div className="space-y-3">
        <DataTableToolbar
          search={search}
          onSearchChange={setSearch}
          searchPlaceholder="Name, generic, code or manufacturer…"
          filters={
            <>
              <DataTableFilter
                label="Filter"
                value={filter}
                onChange={(value) => setFilter(value as CatalogueFilter)}
                options={CATALOGUE_FILTER_OPTIONS}
              />
              {selectedRows.length > 0 && (
                <span className="text-[13px] text-muted-foreground">{count(selectedRows.length)} ticked</span>
              )}
            </>
          }
          isFiltered={isFiltered}
          onReset={resetFilters}
          onRefresh={() => void load()}
          isRefreshing={isLoading}
        />

        <DataTable
          columns={columns}
          data={rows}
          getRowId={(row) => row.id}
          rowClassName={(row) => (row.notListableReason ? 'opacity-70' : '')}
          loading={isLoading}
          noun="items"
          total={total}
          page={page}
          pageSize={pageSize}
          onPageChange={setPage}
          onPageSizeChange={setPageSize}
          sort={sort}
          onSort={onSort}
          emptyState={
            error ? (
              <span className="inline-flex items-center gap-2 text-danger-emphasis">
                <AlertTriangle className="w-4 h-4" /> {error}
              </span>
            ) : search || filter !== 'all' ? (
              'No item matches.'
            ) : (
              'No items in the catalogue.'
            )
          }
        />
      </div>
    </FormSection>
  );
}

function RecentOrdersSection() {
  const [rows, setRows] = useState<StorefrontOrder[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setIsLoading(true);
    try {
      const result = await storefrontApi.listOrders({ page: 1, limit: 10, sortBy: 'createdAt:DESC' });
      setRows(result.data);
      setError(null);
    } catch (err) {
      setRows([]);
      setError(errorText(err, 'Online orders could not be loaded.'));
    } finally {
      setIsLoading(false);
    }
  }, []);
  useDebouncedLoadEffect(load, [load], 0);

  // The ten newest orders, sorted here: last changed first unless the operator picks another column.
  const columns = useMemo<ColumnDef<StorefrontOrder>[]>(
    () => [
      {
        id: 'code',
        header: 'Order',
        meta: { className: 'text-xs tabular-nums align-top' },
        cell: ({ row: { original: row } }) => (
          <>
            <div className="text-primary-emphasis font-bold">{row.code}</div>
            <div className="text-[11px] text-muted-foreground">{formatDateTime(row.createdAt)}</div>
          </>
        ),
      },
      {
        id: 'customerName',
        header: 'Patient',
        meta: { className: 'text-xs font-semibold text-foreground align-top' },
        cell: ({ row: { original: row } }) => row.customerName ?? '—',
      },
      {
        id: 'fulfilment',
        header: 'Fulfilment',
        meta: { className: 'text-xs text-foreground align-top min-w-48 max-w-72', wrap: true },
        cell: ({ row: { original: row } }) =>
          row.fulfilment === 'delivery' ? (
            <>
              <div>Home delivery{row.pincode ? ` • ${row.pincode}` : ''}</div>
              {row.deliveryAddress && (
                <div className="text-[11px] text-muted-foreground line-clamp-2">{row.deliveryAddress}</div>
              )}
            </>
          ) : (
            'Pickup'
          ),
      },
      {
        id: 'totalAmount',
        header: 'Total',
        meta: { align: 'right', className: 'text-xs tabular-nums font-bold text-foreground align-top' },
        cell: ({ row: { original: row } }) => (
          <>
            {money(row.totalAmount)}
            {row.deliveryCharge > 0 && (
              <div className="text-[11px] text-muted-foreground font-normal">
                incl. {money(row.deliveryCharge)} delivery
              </div>
            )}
          </>
        ),
      },
      {
        id: 'status',
        header: 'Status',
        meta: { align: 'center', className: 'text-xs align-top' },
        cell: ({ row: { original: row } }) => (
          <StatusChip tone={reservationStatusTone(row.status as Reservation['status'])}>{row.status}</StatusChip>
        ),
      },
      dateModifiedColumn<StorefrontOrder>((order) => order.updatedAt ?? order.createdAt, { sortable: true }),
    ],
    [],
  );

  return (
    <FormSection
      icon={ShoppingBag}
      title="Latest patient orders"
      hint="The ten most recent orders from the portal. Collect, release or take payment on Online Orders."
      actions={
        <Link href="/online-orders" className={smallButtonClass.secondary}>
          Work orders
        </Link>
      }
    >
      <div className="space-y-3">
        <DataTableToolbar onRefresh={() => void load()} isRefreshing={isLoading} />
        <DataTable
          columns={columns}
          data={error ? [] : rows}
          getRowId={(row) => row.id}
          loading={isLoading}
          noun="orders"
          defaultSort={{ id: 'updatedAt', desc: true }}
          persistKey="e-commerce.recent-orders"
          emptyState={
            error ? (
              <span className="inline-flex items-center gap-2 text-danger-emphasis">
                <AlertTriangle className="w-4 h-4" /> {error}
              </span>
            ) : (
              'No patient has ordered online yet.'
            )
          }
        />
      </div>
      <p className="mt-2 text-[11px] text-muted-foreground">
        <Link href="/online-orders" className="text-primary-emphasis font-semibold">
          See every order on Online Orders →
        </Link>
      </p>
    </FormSection>
  );
}
