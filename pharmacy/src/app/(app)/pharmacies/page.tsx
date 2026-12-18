'use client';

import React, { useCallback, useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { Check, Loader2, Lock, Pencil, Plus, Store, Trash2 } from 'lucide-react';
import { useRBAC } from '@/lib/rbacStore';
import { useToast } from '@/lib/toast';
import { locationMastersApi, posApi, type PharmacyLocation } from '@/lib/pharmacyApi';
import { count } from '@/lib/format';
import { useDebouncedLoadEffect } from '@/lib/useLoadEffect';
import { PermissionNote } from '@/components/PermissionNote';
import { permissionHelp } from '@/lib/permissionHelp';
import { Field, FormGrid, Modal, Notice, SelectBox, Toggle, buttonClass, inputClass } from '@/components/ui/form';
import { DataTable, DataTableToolbar, dateModifiedColumn } from '@/components/ui/DataTable';
import { RowActions } from '@/components/ui/RowActions';
import { emailError, isMeaningfulName, phoneDigits, phoneError } from '@/lib/contactFields';

/** The API sends `updatedAt` on every pharmacy; the shared type lacks it. */
type Row = PharmacyLocation & { updatedAt?: string };

/**
 * Pharmacies: the clinic's dispensing locations (OPD, IPD, a second branch),
 * each with its own stock and counters. In Hub mode one of them is the master
 * that receives everything.
 *
 * Until now they could only be added from the EMR, whose pharmacy menu opens
 * this app instead, so a clinic had no way to add one at all - and Hub mode,
 * which needs one to name as the hub, could not be set up.
 */
export default function PharmaciesPage() {
  const { currentUser, hasAccess, hasSlug, usesCounters, stockSupplyMode } = useRBAC();
  const toast = useToast();
  const canManage = hasAccess('CAN_MANAGE_BRANCHES');
  // PATCH pharmacy/pos/settings is gated on dispensing:issue; the switch itself
  // also needs multi-location, which canManage already holds.
  const canTurnOn = hasSlug('tenant:pharmacy.dispensing:issue');

  const [rows, setRows] = useState<Row[]>([]);
  const [search, setSearch] = useState('');
  const [showInactive, setShowInactive] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [editing, setEditing] = useState<PharmacyLocation | null>(null);
  const [adding, setAdding] = useState(false);
  const [isSwitching, setIsSwitching] = useState(false);

  const load = useCallback(async () => {
    if (!canManage || !usesCounters) {
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    try {
      setRows(await locationMastersApi.pharmacies(showInactive));
      setLoadError(null);
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : 'Could not load the pharmacies.');
    } finally {
      setIsLoading(false);
    }
  }, [canManage, usesCounters, showInactive]);

  useDebouncedLoadEffect(load, [load], 0);

  const shown = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return rows;
    return rows.filter((row) =>
      [row.name, row.code, row.branchName, row.managerName, row.contactPerson]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(term)),
    );
  }, [rows, search]);

  const turnOn = async () => {
    setIsSwitching(true);
    const saved = await toast.run(() => posApi.updateSettings({ enableMultiplePharmacies: true }), {
      success: 'Multiple pharmacies is on. Your existing pharmacy is listed here; add the others.',
      failure: 'Could not turn it on.',
    });
    setIsSwitching(false);
    // Every screen reads the pharmacy picker and stock by location from here on.
    if (saved) window.location.reload();
  };

  const remove = useCallback(
    async (row: PharmacyLocation) => {
      if (!window.confirm(`Deactivate ${row.name}? It stops appearing in pickers; its history is kept.`)) return;
      const done = await toast.run(() => locationMastersApi.deletePharmacy(row.id).then(() => true), {
        success: `${row.name} deactivated.`,
        failure: 'Could not deactivate it.',
      });
      // The header's pharmacy picker reads the set on load, as after an add.
      if (done) window.location.reload();
      else await load();
    },
    [toast, load],
  );

  const isFiltered = search.trim() !== '' || showInactive;
  const resetFilters = () => {
    setSearch('');
    setShowInactive(false);
  };

  const columns = useMemo<ColumnDef<Row>[]>(
    () => [
      {
        id: 'name',
        header: 'Name',
        meta: { className: 'font-medium text-foreground' },
        cell: ({ row: { original: row } }) => (
          <>
            {row.name}
            {row.isDefault && <span className="ml-2 text-[11px] uppercase tracking-wide text-info">default</span>}
          </>
        ),
      },
      {
        id: 'code',
        header: 'Code',
        meta: { className: 'text-muted-foreground' },
        cell: ({ row: { original: row } }) => row.code,
      },
      {
        id: 'branchName',
        header: 'Branch',
        meta: { className: 'text-muted-foreground' },
        cell: ({ row: { original: row } }) => row.branchName ?? '—',
      },
      {
        id: 'supply',
        header: 'Gets stock from',
        meta: { className: 'text-muted-foreground' },
        cell: ({ row: { original: row } }) => supplyLabel(row),
      },
      {
        id: 'contact',
        header: 'Contact',
        meta: { className: 'text-muted-foreground' },
        cell: ({ row: { original: row } }) => (
          <>
            {row.contactPerson ?? row.managerName ?? '—'}
            {(row.phone || row.managerPhone) && (
              <span className="block text-[11px] tabular-nums">{row.phone || row.managerPhone}</span>
            )}
          </>
        ),
      },
      {
        id: 'stockItemCount',
        header: 'Items in stock',
        meta: { align: 'right', className: 'tabular-nums text-muted-foreground' },
        cell: ({ row: { original: row } }) => count(row.stockItemCount),
      },
      {
        id: 'totalStockQty',
        header: 'Units',
        meta: { align: 'right', className: 'tabular-nums text-muted-foreground' },
        cell: ({ row: { original: row } }) => count(row.totalStockQty),
      },
      {
        id: 'isActive',
        header: 'Status',
        meta: { className: 'text-xs' },
        cell: ({ row: { original: row } }) =>
          row.isActive ? (
            <span className="font-bold text-success">Active</span>
          ) : (
            <span className="text-muted-foreground">Inactive</span>
          ),
      },
      dateModifiedColumn<Row>((row) => row.updatedAt, { sortable: true }),
      {
        id: 'actions',
        header: 'Actions',
        meta: { align: 'center' },
        cell: ({ row: { original: row } }) =>
          // The server refuses an edit from staff posted at another pharmacy
          // or outside its branch; the list says so instead of offering one.
          row.canManage === false ? (
            <span
              title="You are posted at another pharmacy or branch, so you cannot change this one."
              className="inline-flex items-center gap-1 text-[11px] text-muted-foreground"
            >
              <Lock className="h-3 w-3" /> View only
            </span>
          ) : (
            <RowActions
              label={`Actions for ${row.name}`}
              actions={[
                { label: 'Edit', icon: Pencil, onSelect: () => setEditing(row) },
                {
                  label: 'Deactivate',
                  icon: Trash2,
                  tone: 'danger',
                  separatorBefore: true,
                  onSelect: () => void remove(row),
                  disabled: row.isDefault || !row.isActive,
                  title: row.isDefault ? 'Make another pharmacy the default first' : 'Deactivate',
                },
              ]}
            />
          ),
      },
    ],
    [remove],
  );

  if (!canManage) {
    return (
      <PermissionNote>
        {permissionHelp('manage pharmacies', currentUser?.role, ['tenant:pharmacy:multi-location'])}
      </PermissionNote>
    );
  }

  const header = (
    <header className="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h1 className="flex items-center gap-2 text-lg font-bold text-foreground">
          <Store className="h-5 w-5 text-info" />
          Pharmacies
        </h1>
        <p className="mt-0.5 text-xs text-muted-foreground">
          The places medicines are dispensed from, each with its own stock and counters.
          {stockSupplyMode === 'hub' && ' In Hub mode one of them is the master that receives all stock.'}
        </p>
      </div>
      {usesCounters && (
        <button onClick={() => setAdding(true)} className={buttonClass.primary}>
          <Plus className="h-4 w-4" />
          Add a pharmacy
        </button>
      )}
    </header>
  );

  if (!usesCounters) {
    return (
      <div className="space-y-4">
        {header}
        <div className="space-y-3 rounded-xl border border-border bg-card p-5">
          <p className="text-[13px] text-foreground">
            The clinic runs as <span className="font-semibold">one pharmacy</span>. To add a second one (an IPD
            pharmacy, another branch) or to use Hub mode, turn on multiple pharmacies.
          </p>
          <p className="text-xs text-muted-foreground">
            Your current pharmacy becomes the first on the list, existing bills are filed under it, and stock is
            then tracked per pharmacy.
          </p>
          {canTurnOn && (
            <button onClick={() => void turnOn()} disabled={isSwitching} className={buttonClass.primary}>
              {isSwitching ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
              Turn on multiple pharmacies
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {header}

      <DataTableToolbar
        search={search}
        onSearchChange={setSearch}
        searchPlaceholder="Search pharmacies…"
        filters={
          <label className="flex items-center gap-2 text-[13px] text-muted-foreground">
            <input type="checkbox" checked={showInactive} onChange={(event) => setShowInactive(event.target.checked)} />
            Show inactive
          </label>
        }
        isFiltered={isFiltered}
        onReset={resetFilters}
        onRefresh={() => void load()}
        isRefreshing={isLoading}
      />

      {loadError && <Notice tone="danger">{loadError}</Notice>}

      <DataTable
        columns={columns}
        data={shown}
        getRowId={(row) => row.id}
        loading={isLoading}
        noun="pharmacies"
        defaultSort={{ id: 'updatedAt', desc: true }}
        persistKey="pharmacies.list"
        emptyState={rows.length === 0 ? 'No pharmacies yet. Add the first one.' : 'Nothing matches that search.'}
      />

      <p className="text-xs text-muted-foreground">
        Where each pharmacy gets its stock follows Settings → Warehouse: its own purchases when warehouse
        management is off, the godown in Godown mode, the master pharmacy in Hub mode.
      </p>

      {(adding || editing) && (
        <PharmacyForm
          record={editing}
          onClose={() => {
            setAdding(false);
            setEditing(null);
          }}
          onSaved={async () => {
            setAdding(false);
            setEditing(null);
            // The header's pharmacy picker and every counter list read the new set.
            window.location.reload();
          }}
        />
      )}
    </div>
  );
}

function supplyLabel(row: PharmacyLocation): string {
  if (row.stockMode === 'hub') return 'Master (receives all stock)';
  if (row.stockMode === 'independent') return 'Buys its own stock';
  if (row.warehouseName) return row.warehouseName;
  if (row.parentPharmacyName) return row.parentPharmacyName;
  return '—';
}

type FieldKind = 'phone' | 'email';

const FIELDS: Array<{
  key: keyof PharmacyLocation;
  label: string;
  placeholder?: string;
  wide?: boolean;
  kind?: FieldKind;
}> = [
  { key: 'name', label: 'Name', placeholder: 'e.g. IPD Pharmacy', wide: true },
  { key: 'code', label: 'Short code', placeholder: 'Generated if left empty' },
  { key: 'contactPerson', label: 'Contact person' },
  { key: 'phone', label: 'Phone', placeholder: 'Printed on its bills', kind: 'phone' },
  { key: 'email', label: 'Email', placeholder: 'Printed on its bills', kind: 'email' },
  { key: 'managerName', label: 'Manager' },
  { key: 'managerPhone', label: 'Manager phone', kind: 'phone' },
  { key: 'managerEmail', label: 'Manager email', kind: 'email' },
  { key: 'description', label: 'Notes', wide: true },
];

/** What the API would refuse (the DTO's name, phone and email rules), by field. */
function pharmacyFormErrors(values: Record<string, string>): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!values.name.trim()) errors.name = 'A name is required.';
  else if (!isMeaningfulName(values.name)) errors.name = 'Enter a real name: at least 2 characters, with a letter or digit.';
  for (const field of FIELDS) {
    const value = values[field.key] ?? '';
    const problem =
      field.kind === 'phone'
        ? phoneError(value, field.label)
        : field.kind === 'email'
          ? emailError(value, field.label)
          : null;
    if (problem) errors[field.key] = problem;
  }
  return errors;
}

function PharmacyForm({
  record,
  onClose,
  onSaved,
}: {
  record: PharmacyLocation | null;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const toast = useToast();
  const { clinicBranches } = useRBAC();
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(FIELDS.map((field) => [field.key, String(record?.[field.key] ?? '')])),
  );
  const [branchId, setBranchId] = useState(record?.branchId ?? clinicBranches[0]?.id ?? '');
  const [isActive, setIsActive] = useState(record?.isActive ?? true);
  const [isDefault, setIsDefault] = useState(record?.isDefault ?? false);
  const [isSaving, setIsSaving] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const save = async () => {
    const problems = pharmacyFormErrors(values);
    setErrors(problems);
    if (Object.keys(problems).length > 0) return;
    if (!branchId) {
      toast.error('Choose the branch this pharmacy belongs to.');
      return;
    }
    // Every field is sent: an edit replaces the record, so a cleared field clears.
    const body: Record<string, unknown> = { branchId, isActive, isDefault };
    for (const field of FIELDS) body[field.key] = values[field.key].trim() || undefined;
    setIsSaving(true);
    const saved = await toast.run(
      () => (record ? locationMastersApi.updatePharmacy(record.id, body) : locationMastersApi.createPharmacy(body)),
      { success: record ? 'Saved.' : 'Pharmacy added.', failure: 'Could not save.' },
    );
    setIsSaving(false);
    if (saved) await onSaved();
  };

  return (
    <Modal
      title={record ? `Edit ${record.name}` : 'Add a pharmacy'}
      description="A place medicines are dispensed from, with its own stock and counters."
      icon={Store}
      size="md"
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} className={buttonClass.secondary}>
            Cancel
          </button>
          <button type="button" onClick={() => void save()} disabled={isSaving} className={buttonClass.primary}>
            {isSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
            Save
          </button>
        </>
      }
    >
      <div className="space-y-5">
        <FormGrid columns={2}>
          {FIELDS.map((field, index) => (
            <Field
              key={field.key}
              label={field.label}
              required={field.key === 'name'}
              span={field.wide ? 2 : undefined}
              error={errors[field.key]}
            >
              <input
                type={field.kind === 'phone' ? 'tel' : field.kind === 'email' ? 'email' : 'text'}
                inputMode={field.kind === 'phone' ? 'numeric' : undefined}
                maxLength={field.kind === 'phone' ? 12 : undefined}
                value={values[field.key]}
                onChange={(event) => {
                  // A phone field keeps digits only, as it is typed.
                  const next = field.kind === 'phone' ? phoneDigits(event.target.value) : event.target.value;
                  setValues((current) => ({ ...current, [field.key]: next }));
                }}
                placeholder={field.placeholder}
                autoFocus={index === 0}
                aria-invalid={Boolean(errors[field.key])}
                className={inputClass}
              />
            </Field>
          ))}
        </FormGrid>

        <Field label="Branch" required hint="Its bills use this branch's GSTIN, licences and invoice series.">
          <SelectBox value={branchId} onChange={setBranchId} aria-label="Branch">
            <option value="">Choose…</option>
            {clinicBranches.map((branch) => (
              <option key={branch.id} value={branch.id}>
                {branch.name}
              </option>
            ))}
          </SelectBox>
        </Field>

        <div className="flex flex-wrap gap-2">
          <Toggle label="Active" on={isActive} onChange={setIsActive} />
          <Toggle label="Default pharmacy" on={isDefault} onChange={setIsDefault} />
        </div>
        <p className="-mt-3 text-xs text-muted-foreground">
          The default pharmacy is listed first, holds bills that had no pharmacy, and can&apos;t be deactivated. One per clinic.
        </p>
      </div>
    </Modal>
  );
}
