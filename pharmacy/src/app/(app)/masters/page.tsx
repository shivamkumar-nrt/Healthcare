'use client';

import React, { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import type { ColumnDef } from '@tanstack/react-table';
import {
  AlertTriangle,
  Check,
  Combine,
  Layers,
  Loader2,
  Lock,
  Pencil,
  Plus,
  Trash2,
} from 'lucide-react';
import { useRBAC } from '@/lib/rbacStore';
import { useToast } from '@/lib/toast';
import {
  mastersApi,
  type MasterKind,
  type MasterRecord,
} from '@/lib/pharmacyApi';
import {
  GST_STATE_OPTIONS,
  detailsBody,
  detailsForm,
  detailsProblems,
  familyOf,
  fillFromGstin,
  kindFromQuery,
  childLabel,
  kindHasDetails,
  missingCommon,
  selfNests,
  likelyDuplicates,
  masterKindMeta,
  mergeTargets,
  parentKindOf,
  retireRefusal,
  type MasterDetailsField,
  type MasterDetailsForm,
} from '@/lib/masters';
import { count } from '@/lib/format';
import { phoneDigits } from '@/lib/contactFields';
import { UnitForm, UnitsList } from '@/components/masters/UnitsView';
import { HsnMasterScreen } from '@/components/masters/HsnMaster';
import { MasterTree, QuickStart } from '@/components/masters/MasterTree';
import { useDebouncedLoadEffect } from '@/lib/useLoadEffect';
import { PermissionNote } from '@/components/PermissionNote';
import { DataTable, DataTableToolbar, dateModifiedColumn } from '@/components/ui/DataTable';
import { RowActions } from '@/components/ui/RowActions';
import { permissionHelp } from '@/lib/permissionHelp';
import {
  Field,
  FormGrid,
  Modal,
  Notice,
  SelectBox,
  buttonClass,
  inputClass,
  textareaClass,
} from '@/components/ui/form';

/**
 * The catalogue masters — one screen for all ten lists.
 *
 * The Master menu opens it on one list (`?kind=brand`) and the screen shows
 * that list's family as tabs: Manufacturers with Divisions, Salt with Salt
 * groups, and so on. One screen rather than ten pages because the work is
 * identical in each:
 * find a name, correct it, retire it, or merge two that mean the same thing.
 * The only thing that differs per list is what a row can carry, and that is a
 * field or two rather than a screen.
 *
 * The merge tool is the reason this exists rather than a plain CRUD list. The
 * live data already holds "Sun Pharma" and "Sun Pharmaceutical", and no amount
 * of validation from here on fixes what is already typed.
 */
export default function MastersPage() {
  return (
    <Suspense fallback={<div className="text-xs text-muted-foreground">Loading lists…</div>}>
      <MastersRoute />
    </Suspense>
  );
}

/**
 * The address owns the list, so the menu entry and the tab agree and a reload
 * or a shared link opens the same list. Keyed on it, so moving to another list
 * starts clean: no search or open dialog carried across.
 */
function MastersRoute() {
  const raw = useSearchParams().get('kind');
  // The HSN list is dated tax rates, not a named catalogue list: its own screen.
  if (raw === 'hsn') return <HsnMasterScreen />;
  const kind = kindFromQuery(raw);
  return <MastersScreen key={kind} kind={kind} />;
}

function MastersScreen({ kind }: { kind: MasterKind }) {
  const { currentUser, hasAccess } = useRBAC();
  const toast = useToast();
  const canEdit = hasAccess('CAN_MANAGE_STOCK');
  const router = useRouter();
  const pathname = usePathname();
  const family = familyOf(kind);
  const setKind = (next: MasterKind) =>
    router.replace(`${pathname}?kind=${next}`, { scroll: false });
  const [search, setSearch] = useState('');
  const [rows, setRows] = useState<MasterRecord[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [editing, setEditing] = useState<MasterRecord | null>(null);
  const [adding, setAdding] = useState(false);
  const [merging, setMerging] = useState<MasterRecord | null>(null);
  // "+ Add sub-category" on a row: where the new record goes.
  const [addParent, setAddParent] = useState<MasterRecord | null>(null);
  // The quick-start panel, opened on request for a list that has entries.
  const [commonFor, setCommonFor] = useState<MasterKind | null>(null);

  const meta = masterKindMeta(kind);

  const load = useCallback(async () => {
    setIsLoading(true);
    try {
      const page = await mastersApi.listOrThrow(kind, {
        // A tree filters itself, so a match keeps the parents above it.
        search: selfNests(kind) ? undefined : search.trim() || undefined,
        limit: 200,
      });
      setRows(page.rows);
      setLoadFailed(false);
    } catch {
      // An empty list here would offer to add records that already exist.
      setRows([]);
      setLoadFailed(true);
    } finally {
      setIsLoading(false);
    }
  }, [kind, search]);

  useDebouncedLoadEffect(load, [load], 250);

  // The server refuses a record still in use and says what uses it.
  const remove = useCallback(
    async (row: MasterRecord) => {
      if (!window.confirm(`Delete ${row.name}? This cannot be undone.`)) return;
      const done = await toast.run(() => mastersApi.remove(row.id), {
        success: `${row.name} deleted.`,
        failure: 'Could not delete.',
      });
      if (done !== null) void load();
    },
    [toast, load],
  );

  const duplicates = useMemo(() => likelyDuplicates(rows), [rows]);

  // Units and the self-nesting lists draw their own views; the rest are a
  // plain list.
  const isFlat = kind !== 'unit' && !selfNests(kind);

  const columns = useMemo<ColumnDef<MasterRecord>[]>(() => {
    const list: ColumnDef<MasterRecord>[] = [
      {
        id: 'name',
        header: 'Name',
        meta: { className: 'font-medium text-foreground' },
        cell: ({ row: { original: row } }) => (
          <>
            {row.name}
            {row.isSystem && (
              <span className="ml-2 text-[11px] uppercase tracking-wide text-muted-foreground">built in</span>
            )}
          </>
        ),
      },
      {
        id: 'code',
        header: 'Code',
        meta: { className: 'text-muted-foreground' },
        cell: ({ row: { original: row } }) => row.code ?? '—',
      },
    ];
    if (meta.nests) {
      list.push({
        id: 'parentName',
        header: 'Under',
        meta: { className: 'text-muted-foreground' },
        cell: ({ row: { original: row } }) => row.parentName ?? '—',
      });
    }
    if (kind === 'brand') {
      list.push({
        id: 'manufacturerName',
        header: 'Manufacturer',
        meta: { className: 'text-muted-foreground' },
        cell: ({ row: { original: row } }) => row.manufacturerName ?? '—',
      });
    }
    list.push({
      id: 'itemCount',
      header: 'Items',
      meta: { align: 'right', className: 'tabular-nums text-muted-foreground' },
      cell: ({ row: { original: row } }) =>
        kind === 'salt' && row.itemCount > 0 ? (
          // Item search covers the generic name and composition.
          <Link
            href={`/inventory?view=items&search=${encodeURIComponent(row.name)}`}
            className="text-info hover:underline"
            title={`Items with ${row.name}`}
          >
            {count(row.itemCount)} →
          </Link>
        ) : (
          count(row.itemCount)
        ),
    });
    list.push(dateModifiedColumn<MasterRecord>((row) => row.updatedAt, { sortable: true }));
    if (canEdit) {
      list.push({
        id: 'actions',
        header: 'Actions',
        meta: { align: 'center' },
        cell: ({ row: { original: row } }) => (
          <RowActions
            label={`Actions for ${row.name}`}
            actions={[
              { label: 'Rename or edit', icon: Pencil, onSelect: () => setEditing(row) },
              {
                label: 'Merge into another record',
                icon: Combine,
                onSelect: () => setMerging(row),
              },
              {
                label: 'Delete',
                icon: Trash2,
                tone: 'danger',
                separatorBefore: true,
                title: 'Delete — only when nothing uses it',
                onSelect: () => void remove(row),
                hidden: row.isSystem,
              },
            ]}
          />
        ),
      });
    }
    return list;
  }, [kind, meta.nests, canEdit, remove, setEditing, setMerging]);

  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold text-foreground flex items-center gap-2">
            <Layers className="w-5 h-5 text-info" />
            {family.title}
          </h1>
          <p className="text-xs text-muted-foreground mt-0.5">
            The lists every item is filed under. Renaming one here renames it on
            every item that uses it; bills already issued are never changed.
          </p>
        </div>
        {canEdit ? (
          <button
            onClick={() => {
              setAddParent(null);
              setAdding(true);
            }}
            className={buttonClass.primary}
          >
            <Plus className="w-4 h-4" />
            Add a {meta.singular}
          </button>
        ) : (
          <span className="text-[11px] text-muted-foreground flex items-center gap-1.5">
            <Lock className="w-3.5 h-3.5" />
            Read only
          </span>
        )}
      </header>

      {!canEdit && (
        <PermissionNote>
          {permissionHelp('change these lists', currentUser?.role, [
            'tenant:pharmacy.inventory:stock',
          ])}
        </PermissionNote>
      )}

      <nav className="flex flex-wrap gap-1.5" aria-label="Master lists">
        {family.kinds.length > 1 &&
          family.kinds.map((entry) => (
            <button
              key={entry}
              onClick={() => setKind(entry)}
              aria-pressed={entry === kind}
              className={`inline-flex h-8 items-center px-3 rounded-lg text-xs font-bold border transition-colors ${
                entry === kind
                  ? 'bg-primary text-primary-foreground border-primary'
                  : 'bg-card text-muted-foreground border-border hover:text-foreground'
              }`}
            >
              {masterKindMeta(entry).title}
            </button>
          ))}
      </nav>

      <p className="text-xs text-muted-foreground">{meta.blurb}</p>

      <DataTableToolbar
        search={search}
        onSearchChange={setSearch}
        searchPlaceholder={`Search ${meta.title.toLowerCase()}…`}
        filters={
          canEdit && !isLoading && !loadFailed && rows.length > 0 && !search.trim() && commonFor !== kind &&
          missingCommon(kind, rows).length > 0 && (
            <button onClick={() => setCommonFor(kind)} className="text-xs font-semibold text-info hover:underline">
              + Add common {meta.title.toLowerCase()}
            </button>
          )
        }
        isFiltered={search.trim() !== ''}
        onReset={() => setSearch('')}
        onRefresh={() => void load()}
        isRefreshing={isLoading}
      />

      {canEdit && !isLoading && !loadFailed && !search.trim() && (rows.length === 0 || commonFor === kind) && (
        <QuickStart
          key={`${kind}-${rows.length}`}
          kind={kind}
          rows={rows}
          onAdded={async () => {
            setCommonFor(null);
            await load();
          }}
          onClose={rows.length > 0 ? () => setCommonFor(null) : undefined}
        />
      )}

      {duplicates.length > 0 && (
        <Notice tone="warning" icon={AlertTriangle}>
          <p className="font-semibold">
            {count(duplicates.length)} pair
            {duplicates.length === 1 ? '' : 's'} look like the same name typed
            twice
          </p>
          <ul className="mt-1.5 space-y-0.5 text-muted-foreground">
            {duplicates.map(([left, right]) => (
              <li key={`${left.id}-${right.id}`}>
                &ldquo;{left.name}&rdquo; and &ldquo;{right.name}&rdquo;
                {canEdit && (
                  <button
                    onClick={() => setMerging(right)}
                    className="ml-2 underline text-info"
                  >
                    merge them
                  </button>
                )}
              </li>
            ))}
          </ul>
        </Notice>
      )}

      {isFlat ? (
        <DataTable
          columns={columns}
          data={rows}
          getRowId={(row) => row.id}
          loading={isLoading}
          noun={meta.title.toLowerCase()}
          defaultSort={{ id: 'updatedAt', desc: true }}
          persistKey="masters.records"
          emptyState={
            loadFailed ? (
              <span className="text-danger-emphasis inline-flex flex-wrap items-center gap-2">
                Could not load this list.
                <button onClick={() => void load()} className="underline font-semibold">
                  Try again
                </button>
              </span>
            ) : canEdit && !search.trim() && missingCommon(kind, rows).length > 0 ? (
              `Nothing here yet — tick the common ones above, or use Add a ${meta.singular}.`
            ) : (
              'Nothing in this list yet.'
            )
          }
        />
      ) : (
        <div className="bg-card border border-border rounded-xl overflow-hidden">
          {isLoading ? (
            <p className="p-6 text-sm text-muted-foreground flex items-center gap-2">
              <Loader2 className="w-4 h-4 animate-spin" />
              Loading…
            </p>
          ) : loadFailed ? (
            <p className="p-6 text-sm text-danger-emphasis flex flex-wrap items-center gap-2">
              Could not load this list.
              <button onClick={() => void load()} className="underline font-semibold">
                Try again
              </button>
            </p>
          ) : kind === 'unit' ? (
            <UnitsList
              rows={rows}
              canEdit={canEdit}
              onEdit={setEditing}
              onMerge={setMerging}
              onDelete={(row) => void remove(row)}
            />
          ) : rows.length === 0 ? (
            <p className="p-6 text-sm text-muted-foreground">
              {canEdit && !search.trim() && missingCommon(kind, rows).length > 0
                ? `Nothing here yet — tick the common ones above, or use Add a ${meta.singular}.`
                : 'Nothing in this list yet.'}
            </p>
          ) : (
            <MasterTree
              kind={kind}
              rows={rows}
              search={search}
              canEdit={canEdit}
              onEdit={setEditing}
              onMerge={setMerging}
              onDelete={(row) => void remove(row)}
              onAddChild={(parent) => {
                setAddParent(parent);
                setAdding(true);
              }}
            />
          )}
        </div>
      )}

      {(adding || editing) && kind === 'unit' && (
        <UnitForm
          record={editing}
          onClose={() => {
            setAdding(false);
            setEditing(null);
          }}
          onSaved={async () => {
            setAdding(false);
            setEditing(null);
            await load();
          }}
        />
      )}

      {(adding || editing) && kind !== 'unit' && (
        <MasterForm
          kind={kind}
          record={editing}
          parent={editing ? null : addParent}
          onClose={() => {
            setAdding(false);
            setEditing(null);
            setAddParent(null);
          }}
          onSaved={async () => {
            setAdding(false);
            setEditing(null);
            setAddParent(null);
            await load();
          }}
        />
      )}

      {merging && (
        <MergeDialog
          record={merging}
          options={mergeTargets(merging, rows)}
          onClose={() => setMerging(null)}
          onMerged={async (itemsMoved) => {
            setMerging(null);
            toast.success(
              itemsMoved === 0
                ? 'Merged. No items were pointing at it.'
                : `Merged. ${count(itemsMoved)} item${itemsMoved === 1 ? '' : 's'} moved across.`,
            );
            await load();
          }}
        />
      )}
    </div>
  );
}

/** Add or edit one record. The fields on offer follow the list it is in. */
function MasterForm({
  kind,
  record,
  parent = null,
  onClose,
  onSaved,
}: {
  kind: MasterKind;
  record: MasterRecord | null;
  /** Adding from a row's "+ Add sub-…": the record it goes under. */
  parent?: MasterRecord | null;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const toast = useToast();
  const meta = masterKindMeta(kind);
  const parentKind = parentKindOf(kind);
  const [name, setName] = useState(record?.name ?? '');
  const [code, setCode] = useState(record?.code ?? '');
  const isTree = selfNests(kind);
  const [parentId, setParentId] = useState(record?.parentId ?? parent?.id ?? '');
  const [manufacturerId, setManufacturerId] = useState(record?.manufacturerId ?? '');
  const [parents, setParents] = useState<MasterRecord[]>([]);
  const [manufacturers, setManufacturers] = useState<MasterRecord[]>([]);
  const hasDetails = kindHasDetails(kind);
  const [details, setDetails] = useState<MasterDetailsForm>(() => detailsForm(record?.details));
  const [showDetailProblems, setShowDetailProblems] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    // Safe reads: a picker that cannot load leaves the record saveable
    // without a parent, which is always allowed.
    const live = (rows: MasterRecord[]) =>
      rows.filter((row) => row.id !== record?.id && !row.mergedIntoId);
    if (parentKind) {
      void mastersApi.list(parentKind, { limit: 200 }).then((page) => {
        if (!cancelled) setParents(live(page.rows));
      });
    }
    if (kind === 'brand') {
      void mastersApi.list('manufacturer', { limit: 200 }).then((page) => {
        if (!cancelled) setManufacturers(live(page.rows));
      });
    }
    return () => {
      cancelled = true;
    };
  }, [kind, parentKind, record?.id]);

  const refusal = record ? retireRefusal(record) : null;

  // A record cannot move under itself or anything beneath it.
  const descendants = useMemo(() => {
    const below = new Set<string>();
    if (!record) return below;
    let grew = true;
    while (grew) {
      grew = false;
      for (const option of parents) {
        if (option.parentId && (option.parentId === record.id || below.has(option.parentId)) && !below.has(option.id)) {
          below.add(option.id);
          grew = true;
        }
      }
    }
    return below;
  }, [parents, record]);

  const save = async () => {
    if (!name.trim()) {
      toast.error('A name is required.');
      return;
    }
    const body: Record<string, unknown> = {
      name: name.trim(),
      code: code.trim() || undefined,
    };
    // On an edit an emptied picker is sent as null, which clears it; on a new
    // record it is simply left out.
    const picked = (value: string) => (value ? value : record ? null : undefined);
    if (parentKind) body.parentId = picked(parentId);
    if (kind === 'brand') body.manufacturerId = picked(manufacturerId);
    if (hasDetails) {
      if (Object.keys(detailsProblems(details)).length > 0) {
        setShowDetailProblems(true);
        toast.error('Check the highlighted company details.');
        return;
      }
      // Null on an edit clears what was on file; a new record just leaves it out.
      body.details = detailsBody(details) ?? (record ? null : undefined);
    }
    setIsSaving(true);
    const saved = await toast.run(
      () =>
        record
          ? mastersApi.update(record.id, body)
          : mastersApi.create({ kind, ...body }),
      {
        success: record ? 'Saved.' : `${name.trim()} added.`,
        failure: 'Could not save.',
      },
    );
    setIsSaving(false);
    if (saved) await onSaved();
  };

  const parentLabel =
    kind === 'division'
      ? 'Manufacturer'
      : kind === 'brand'
        ? 'Division'
        : `Under another ${meta.singular}`;

  return (
    <Modal
      title={
        record
          ? `Edit ${record.name}`
          : parent
            ? `New ${childLabel(kind)} in ${parent.name}`
            : `Add a ${meta.singular}`
      }
      description={meta.blurb}
      icon={Layers}
      size={hasDetails ? 'lg' : 'md'}
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} className={buttonClass.secondary}>
            Cancel
          </button>
          <button type="button" onClick={save} disabled={isSaving} className={buttonClass.primary}>
            {isSaving ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Check className="w-4 h-4" />
            )}
            Save
          </button>
        </>
      }
    >
      <div className="space-y-5">
        <Field label={kind === 'salt' ? 'Salt name' : 'Name'} required hint={NAME_HINT[kind]}>
          <input
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder={NAME_PLACEHOLDER[kind]}
            autoFocus
            className={inputClass}
          />
        </Field>

        {kind === 'brand' && (
          <Field label="Manufacturer">
            <SelectBox value={manufacturerId} onChange={setManufacturerId}>
              <option value="">Not set</option>
              {manufacturers.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.name}
                </option>
              ))}
            </SelectBox>
          </Field>
        )}

        {/* A tree list takes its place from the "+ Add sub-…" button; only a
            division or brand, which sit under another list, is asked here. */}
        {parentKind && !isTree && (
          <Field label={parentLabel}>
            <SelectBox value={parentId} onChange={setParentId}>
              <option value="">{kind === 'brand' ? 'No division' : 'None — top level'}</option>
              {parents.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.parentName ? `${option.parentName} › ${option.name}` : option.name}
                </option>
              ))}
            </SelectBox>
          </Field>
        )}

        {hasDetails && (
          <CompanyDetailsFields
            value={details}
            onChange={setDetails}
            showProblems={showDetailProblems}
          />
        )}

        <details className="rounded-xl border border-border bg-muted/20 px-4 py-2 [&[open]]:pb-4">
          <summary className="cursor-pointer select-none py-1 text-[13px] font-semibold text-foreground">
            More options
          </summary>
          <div className="mt-3 space-y-5">
            <Field label="Short code">
              <input
                value={code}
                onChange={(event) => setCode(event.target.value)}
                placeholder="Optional"
                className={inputClass}
              />
            </Field>
            {isTree && record && (
              <Field label="Move under">
                <SelectBox value={parentId} onChange={setParentId}>
                  <option value="">Nothing — top level</option>
                  {parents
                    .filter((option) => !descendants.has(option.id))
                    .map((option) => (
                      <option key={option.id} value={option.id}>
                        {option.parentName ? `${option.parentName} › ${option.name}` : option.name}
                      </option>
                    ))}
                </SelectBox>
              </Field>
            )}
          </div>
        </details>

        {record && record.itemCount > 0 && (
          <Notice tone="muted">
            {count(record.itemCount)} item
            {record.itemCount === 1 ? '' : 's'} use this. Renaming it renames it
            on all of them.
          </Notice>
        )}
        {refusal && <Notice tone="warning">{refusal}</Notice>}
      </div>
    </Modal>
  );
}

/**
 * A manufacturer's particulars, all optional. A complete GSTIN fills in the
 * PAN and state it already contains, unless they have been typed.
 */
function CompanyDetailsFields({
  value,
  onChange,
  showProblems,
}: {
  value: MasterDetailsForm;
  onChange: (next: MasterDetailsForm) => void;
  showProblems: boolean;
}) {
  const problems = detailsProblems(value);
  const errorOf = (field: MasterDetailsField) => (showProblems ? problems[field] : undefined);
  const set = (field: MasterDetailsField) => (next: string) => {
    const updated = { ...value, [field]: next };
    onChange(field === 'gstin' ? fillFromGstin(updated) : updated);
  };
  const text = (
    field: MasterDetailsField,
    label: string,
    extra: React.InputHTMLAttributes<HTMLInputElement> = {},
  ) => (
    <Field label={label} error={errorOf(field)}>
      <input
        value={value[field]}
        onChange={(event) => set(field)(event.target.value)}
        className={inputClass}
        {...extra}
      />
    </Field>
  );
  const upper = { className: `${inputClass} uppercase placeholder:normal-case`, autoCapitalize: 'characters' as const };

  return (
    <fieldset className="space-y-5 rounded-xl border border-border bg-muted/20 px-4 pb-4 pt-2">
      <legend className="px-1.5 text-[13px] font-semibold text-foreground">
        Company details <span className="font-normal text-muted-foreground">· optional</span>
      </legend>

      {text('legalName', 'Registered name', { placeholder: 'As on the GST certificate' })}

      <FormGrid columns={2}>
        {text('gstin', 'GSTIN', { ...upper, maxLength: 15, placeholder: '24AADCS3124K1ZN' })}
        {text('pan', 'PAN', { ...upper, maxLength: 10, placeholder: 'AADCS3124K' })}
        {text('tin', 'TIN', { ...upper, maxLength: 20, placeholder: 'Pre-GST VAT TIN' })}
        {text('cin', 'CIN', { ...upper, maxLength: 21, placeholder: 'L24230GJ1993PLC019050' })}
        {text('drugLicense', 'Drug licence no.')}
        {text('contactPerson', 'Contact person')}
        {text('phone', 'Phone', {
          type: 'tel',
          inputMode: 'tel',
          onChange: (event) => set('phone')(phoneDigits(event.target.value)),
        })}
        {text('email', 'E-mail', { type: 'email' })}
      </FormGrid>

      {text('website', 'Website', { placeholder: 'www.example.com' })}

      <Field label="Address" error={errorOf('address')}>
        <textarea
          value={value.address}
          onChange={(event) => set('address')(event.target.value)}
          rows={2}
          maxLength={500}
          className={textareaClass}
        />
      </Field>

      <FormGrid columns={3}>
        {text('city', 'City')}
        <Field label="State">
          <SelectBox value={value.stateCode} onChange={set('stateCode')}>
            <option value="">Not set</option>
            {GST_STATE_OPTIONS.map((state) => (
              <option key={state.code} value={state.code}>
                {state.code} · {state.name}
              </option>
            ))}
          </SelectBox>
        </Field>
        {text('pincode', 'PIN code', { inputMode: 'numeric', maxLength: 6 })}
      </FormGrid>
    </fieldset>
  );
}


const NAME_PLACEHOLDER: Partial<Record<MasterKind, string>> = {
  category: 'Allopathic Medicine',
  'dosage-form': 'Tablet',
  'therapeutic-class': 'Antibiotic',
  salt: 'Paracetamol',
  manufacturer: 'Sun Pharma',
  brand: 'Crocin',
};

const NAME_HINT: Partial<Record<MasterKind, string>> = {
  salt: 'The generic name only, without strength: Paracetamol, not Paracetamol 500 mg. For a combination, add each salt on its own.',
  'dosage-form': 'As printed on the pack: Tablet, Syrup, Cream.',
};

/** Pick the record that survives, and say plainly what will move. */
function MergeDialog({
  record,
  options,
  onClose,
  onMerged,
}: {
  record: MasterRecord;
  options: MasterRecord[];
  onClose: () => void;
  onMerged: (itemsMoved: number) => Promise<void>;
}) {
  const toast = useToast();
  const [intoId, setIntoId] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const target = options.find((option) => option.id === intoId) ?? null;

  const merge = async () => {
    if (!intoId) {
      toast.error('Choose the record that should survive.');
      return;
    }
    setIsSaving(true);
    const result = await toast.run(() => mastersApi.merge(record.id, intoId), {
      success: 'Merged.',
      failure: 'Could not merge.',
    });
    setIsSaving(false);
    if (result) await onMerged(result.itemsMoved);
  };

  return (
    <Modal
      title={<>Merge &ldquo;{record.name}&rdquo;</>}
      description="Fold a duplicate into the record that should survive."
      icon={Combine}
      size="sm"
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} className={buttonClass.secondary}>
            Cancel
          </button>
          <button type="button" onClick={merge} disabled={isSaving || !intoId} className={buttonClass.primary}>
            {isSaving ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Combine className="w-4 h-4" />
            )}
            Merge
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Keep this one" required>
          <SelectBox value={intoId} onChange={setIntoId}>
            <option value="">Choose…</option>
            {options.map((option) => (
              <option key={option.id} value={option.id}>
                {option.name} ({count(option.itemCount)} items)
              </option>
            ))}
          </SelectBox>
        </Field>

        <Notice tone="info">
          {count(record.itemCount)} item
          {record.itemCount === 1 ? '' : 's'} will move to{' '}
          {target ? `“${target.name}”` : 'the record you pick'}.
          &ldquo;{record.name}&rdquo; stays in the list as a record of where it
          went, and nothing already billed changes.
        </Notice>
      </div>
    </Modal>
  );
}
