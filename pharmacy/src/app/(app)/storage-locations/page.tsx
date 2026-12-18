'use client';

import React, { useCallback, useMemo, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronRight,
  Loader2,
  Lock,
  MapPin,
  Pencil,
  Plus,
  Search,
  Snowflake,
  Trash2,
} from 'lucide-react';
import { useRBAC } from '@/lib/rbacStore';
import { useToast } from '@/lib/toast';
import { locationMastersApi, type StorageNode, type StorageNodeType } from '@/lib/pharmacyApi';
import {
  nextStorageType,
  storageCodeProblem,
  storageParentChoices,
  storageRows,
  suggestStorageCode,
  temperatureBandProblem,
  visibleStorageRows,
} from '@/lib/locationMasters';
import { useDebouncedLoadEffect } from '@/lib/useLoadEffect';
import { PermissionNote } from '@/components/PermissionNote';
import { permissionHelp } from '@/lib/permissionHelp';
import {
  Affix,
  Field,
  FormGrid,
  Modal,
  SelectBox,
  Toggle,
  buttonClass,
  inputClass,
} from '@/components/ui/form';

/**
 * Racks and locations — where on the premises each item lives.
 *
 * A tree per branch: Room › Rack › Shelf › Bin. Each row adds the level below
 * it ("+ Add rack" on a room), so nobody has to pick a type and a parent that
 * must agree. Each node carries its own short code, suggested as the next free
 * one, and the server composes the printed label (DW1-R3-S2) from the path.
 */
export default function StorageLocationsPage() {
  const { currentUser, hasAccess, activeClinicBranch } = useRBAC();
  const toast = useToast();
  const canRead = hasAccess('CAN_MANAGE_INVENTORY') || hasAccess('CAN_ISSUE_STOCK');
  const canEdit = hasAccess('CAN_MANAGE_STOCK');

  // Storage belongs to a clinic branch: the one picked in the sidebar, the
  // same branch every other screen is working in.
  const branchId = activeClinicBranch?.id ?? '';

  const [nodes, setNodes] = useState<StorageNode[]>([]);
  const [search, setSearch] = useState('');
  const [showRetired, setShowRetired] = useState(false);
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());
  const [isLoading, setIsLoading] = useState(true);
  const [editing, setEditing] = useState<StorageNode | null>(null);
  const [adding, setAdding] = useState<{ parent: StorageNode | null } | null>(null);

  const load = useCallback(async () => {
    if (!canRead || !branchId) {
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    setNodes(await locationMastersApi.storage({ branchId, includeInactive: showRetired }));
    setIsLoading(false);
  }, [canRead, branchId, showRetired]);

  useDebouncedLoadEffect(load, [load], 0);

  // The server refuses a location with anything beneath, on or logged at it.
  const remove = async (node: StorageNode) => {
    if (!window.confirm(`Delete ${node.fullCode} (${node.name})? This cannot be undone.`)) return;
    const done = await toast.run(() => locationMastersApi.deleteStorage(node.id), {
      success: `${node.fullCode} deleted.`,
      failure: 'Could not delete the location.',
    });
    if (done !== null) void load();
  };

  const toggle = (id: string) =>
    setCollapsed((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const rows = useMemo(
    () => visibleStorageRows(storageRows(nodes), collapsed, search),
    [nodes, collapsed, search],
  );

  if (!canRead) {
    return (
      <PermissionNote>
        {permissionHelp('see racks and locations', currentUser?.role, [
          'tenant:pharmacy.inventory:stock',
          'tenant:pharmacy.inventory:expiry',
          'tenant:pharmacy.dispensing:issue',
        ])}
      </PermissionNote>
    );
  }

  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold text-foreground flex items-center gap-2">
            <MapPin className="w-5 h-5 text-info" />
            Racks / Locations
          </h1>
          <p className="text-xs text-muted-foreground mt-0.5">
            Where each item sits: <strong className="text-foreground">Room › Rack › Shelf › Bin</strong>.
            Add a room first, then use <strong className="text-foreground">+ Add rack</strong> on it,
            and so on. The label (DW1-R3-S2) is built for you.
          </p>
        </div>
        {canEdit ? (
          <button
            onClick={() => setAdding({ parent: null })}
            disabled={!branchId}
            className={buttonClass.primary}
          >
            <Plus className="w-4 h-4" />
            Add a room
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
          {permissionHelp('change racks and locations', currentUser?.role, [
            'tenant:pharmacy.inventory:stock',
          ])}
        </PermissionNote>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative max-w-md flex-1">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search by label or name"
            aria-label="Search locations"
            className={`${inputClass} pl-9`}
          />
        </div>
        <label className="flex items-center gap-2 text-[13px] text-muted-foreground">
          <input
            type="checkbox"
            checked={showRetired}
            onChange={(event) => setShowRetired(event.target.checked)}
          />
          Show retired
        </label>
      </div>

      <div className="bg-card border border-border rounded-xl overflow-hidden">
        {!branchId ? (
          <p className="p-6 text-sm text-muted-foreground">
            No branch is selected, so there is nowhere to file a rack.
          </p>
        ) : isLoading ? (
          <p className="p-6 text-sm text-muted-foreground flex items-center gap-2">
            <Loader2 className="w-4 h-4 animate-spin" />
            Loading…
          </p>
        ) : nodes.length === 0 ? (
          <div className="p-8 text-center space-y-3">
            <p className="text-sm text-muted-foreground">
              No locations in this branch yet. Start with a room — for example
              &ldquo;Dispensing room&rdquo; — then add racks inside it.
            </p>
            {canEdit && (
              <button onClick={() => setAdding({ parent: null })} className={buttonClass.secondary}>
                <Plus className="w-4 h-4" />
                Add the first room
              </button>
            )}
          </div>
        ) : rows.length === 0 ? (
          <p className="p-6 text-sm text-muted-foreground">Nothing matches that search.</p>
        ) : (
          <ul className="divide-y divide-border" aria-label="Locations">
            {rows.map(({ node, depth, hasChildren, isOpen }) => {
              const next = nextStorageType(node.nodeType);
              return (
                <li
                  key={node.id}
                  className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 hover:bg-muted/40"
                >
                  <div
                    className="flex min-w-0 flex-1 items-center gap-2"
                    style={{ paddingLeft: `${depth * 1.5}rem` }}
                  >
                    {hasChildren ? (
                      <button
                        type="button"
                        onClick={() => toggle(node.id)}
                        aria-expanded={isOpen}
                        className="rounded p-0.5 text-muted-foreground hover:bg-muted"
                        aria-label={`${isOpen ? 'Collapse' : 'Expand'} ${node.fullCode}`}
                      >
                        {isOpen ? (
                          <ChevronDown className="w-4 h-4" />
                        ) : (
                          <ChevronRight className="w-4 h-4" />
                        )}
                      </button>
                    ) : (
                      <span className="w-5" aria-hidden />
                    )}
                    <span className="rounded-md bg-muted px-1.5 py-0.5 font-mono text-xs text-foreground">
                      {node.fullCode}
                    </span>
                    <span className="truncate text-sm font-medium text-foreground">{node.name}</span>
                    <span className="text-[11px] uppercase tracking-wide text-muted-foreground">
                      {node.nodeType}
                    </span>
                    {node.isRefrigerated && (
                      <span className="flex items-center gap-1 text-xs text-info">
                        <Snowflake className="w-3.5 h-3.5" />
                        {node.minCelsius !== null && node.maxCelsius !== null
                          ? `${Number(node.minCelsius)}–${Number(node.maxCelsius)} °C`
                          : 'Fridge'}
                      </span>
                    )}
                    {!node.isActive && (
                      <span className="rounded-sm bg-muted px-1.5 text-[11px] text-muted-foreground">
                        Retired
                      </span>
                    )}
                  </div>

                  {canEdit && (
                    <div className="flex items-center gap-1 whitespace-nowrap">
                      {next && node.isActive && (
                        <button
                          onClick={() => setAdding({ parent: node })}
                          className="rounded-lg px-2 py-1 text-xs font-semibold text-info hover:bg-muted"
                          title={`Add a ${next.toLowerCase()} inside ${node.fullCode}`}
                        >
                          + Add {next.toLowerCase()}
                        </button>
                      )}
                      <button
                        onClick={() => setEditing(node)}
                        className="p-1.5 rounded-lg hover:bg-muted text-muted-foreground"
                        title="Edit"
                        aria-label={`Edit ${node.fullCode}`}
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() => void remove(node)}
                        className="p-1.5 rounded-lg hover:bg-muted text-danger-emphasis"
                        title="Delete — only when nothing is inside, placed or logged here"
                        aria-label={`Delete ${node.fullCode}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {(adding || editing) && (
        <StorageForm
          branchId={branchId}
          nodes={nodes}
          record={editing}
          parent={adding?.parent ?? null}
          onClose={() => {
            setAdding(null);
            setEditing(null);
          }}
          onSaved={async () => {
            setAdding(null);
            setEditing(null);
            await load();
          }}
          toastRun={toast.run}
        />
      )}
    </div>
  );
}

const NAME_EXAMPLE: Record<StorageNodeType, string> = {
  Room: 'Dispensing room',
  Rack: 'Rack 3',
  Shelf: 'Top shelf',
  Bin: 'Bin 1',
};

/**
 * Add or edit one location. Adding, the place and the type are already fixed
 * by the button that opened it, so the form asks only for a name; the code is
 * suggested. Moving an existing node lives under "More options".
 */
function StorageForm({
  branchId,
  nodes,
  record,
  parent,
  onClose,
  onSaved,
  toastRun,
}: {
  branchId: string;
  nodes: StorageNode[];
  record: StorageNode | null;
  parent: StorageNode | null;
  onClose: () => void;
  onSaved: () => Promise<void>;
  toastRun: ReturnType<typeof useToast>['run'];
}) {
  const toast = useToast();
  const nodeType: StorageNodeType = record?.nodeType ?? nextStorageType(parent?.nodeType ?? null) ?? 'Bin';
  const [parentId, setParentId] = useState(record?.parentId ?? parent?.id ?? '');
  const [name, setName] = useState(record?.name ?? '');
  const [code, setCode] = useState(
    () => record?.code ?? suggestStorageCode(nodes, branchId, parent?.id ?? null, nodeType),
  );
  const [isRefrigerated, setIsRefrigerated] = useState(record?.isRefrigerated ?? false);
  // The API sends "2.00"; show 2.
  const [minC, setMinC] = useState(record?.minCelsius != null ? String(Number(record.minCelsius)) : '');
  const [maxC, setMaxC] = useState(record?.maxCelsius != null ? String(Number(record.maxCelsius)) : '');
  const [isActive, setIsActive] = useState(record?.isActive ?? true);
  const [notes, setNotes] = useState(record?.notes ?? '');
  const [isSaving, setIsSaving] = useState(false);

  const parentNode = nodes.find((node) => node.id === parentId) ?? null;
  const moveChoices = record ? storageParentChoices(nodes, nodeType, branchId, record.id) : [];
  const label = [parentNode?.fullCode, code.trim().toUpperCase()].filter(Boolean).join('-');
  const kind = nodeType.toLowerCase();

  const setFridge = (on: boolean) => {
    setIsRefrigerated(on);
    // The usual pharmacy fridge band, so ticking the box is usually enough.
    if (on && !minC.trim() && !maxC.trim()) {
      setMinC('2');
      setMaxC('8');
    }
  };

  const save = async () => {
    const problem =
      (!name.trim() ? `Give the ${kind} a name.` : null) ??
      storageCodeProblem(code) ??
      (nodeType !== 'Room' && !parentId ? `Choose where this ${kind} sits.` : null) ??
      (isRefrigerated ? temperatureBandProblem(minC, maxC) : null);
    if (problem) {
      toast.error(problem);
      return;
    }
    const band =
      isRefrigerated && minC.trim() && maxC.trim()
        ? { minCelsius: Number(minC), maxCelsius: Number(maxC) }
        : {};
    const body: Record<string, unknown> = {
      code: code.trim(),
      name: name.trim(),
      isRefrigerated,
      ...band,
      ...(notes.trim() ? { notes: notes.trim() } : {}),
    };
    setIsSaving(true);
    const saved = await toastRun(
      () =>
        record
          ? locationMastersApi.updateStorage(record.id, {
              ...body,
              parentId: parentId || null,
              isActive,
            })
          : locationMastersApi.createStorage({
              ...body,
              branchId,
              nodeType,
              ...(parentId ? { parentId } : {}),
            }),
      { success: record ? 'Saved.' : `${nodeType} added.`, failure: 'Could not save.' },
    );
    setIsSaving(false);
    if (saved) await onSaved();
  };

  const title = record
    ? `Edit ${record.fullCode}`
    : parent
      ? `New ${kind} in ${parent.fullCode} · ${parent.name}`
      : 'New room';

  return (
    <Modal
      title={title}
      description={
        record
          ? `${nodeType} · printed as ${label || '—'}`
          : 'Give it a name. The code is suggested — change it only if your labels use another.'
      }
      icon={MapPin}
      size="md"
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} className={buttonClass.secondary}>
            Cancel
          </button>
          <button type="button" onClick={save} disabled={isSaving} className={buttonClass.primary}>
            {isSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
            Save
          </button>
        </>
      }
    >
      <div className="space-y-5">
        <Field label="Name" required>
          <input
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder={NAME_EXAMPLE[nodeType]}
            autoFocus
            className={inputClass}
          />
        </Field>

        <Field
          label="Code"
          required
          hint={
            <>
              Printed on the label as{' '}
              <span className="font-mono font-semibold text-foreground">{label || '—'}</span>
            </>
          }
        >
          <input
            value={code}
            onChange={(event) => setCode(event.target.value)}
            maxLength={20}
            className={`${inputClass} font-mono uppercase`}
          />
        </Field>

        <div className="space-y-4">
          <Toggle label="Fridge / cold storage" on={isRefrigerated} onChange={setFridge} />
          {isRefrigerated && (
            <FormGrid columns={2}>
              <Field label="Lowest">
                <Affix suffix="°C">
                  <input value={minC} onChange={(event) => setMinC(event.target.value)} inputMode="decimal" placeholder="2" className={`${inputClass} pr-10`} />
                </Affix>
              </Field>
              <Field label="Highest">
                <Affix suffix="°C">
                  <input value={maxC} onChange={(event) => setMaxC(event.target.value)} inputMode="decimal" placeholder="8" className={`${inputClass} pr-10`} />
                </Affix>
              </Field>
              <p className="text-xs text-muted-foreground sm:col-span-2">
                Temperature readings can be logged against this location.
              </p>
            </FormGrid>
          )}
        </div>

        <details className="group rounded-xl border border-border bg-muted/20 px-4 py-2 [&[open]]:pb-4">
          <summary className="cursor-pointer select-none py-1 text-[13px] font-semibold text-foreground">
            More options
          </summary>
          <div className="mt-3 space-y-5">
            <Field label="Notes">
              <input value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Optional" className={inputClass} />
            </Field>
            {record && nodeType !== 'Room' && (
              <Field label="Move to" hint="Its label and everything inside it are re-coded.">
                <SelectBox value={parentId} onChange={setParentId}>
                  {moveChoices.map((option) => (
                    <option key={option.id} value={option.id}>
                      {option.fullCode} · {option.name}
                    </option>
                  ))}
                </SelectBox>
              </Field>
            )}
            {record && (
              <div className="flex items-center gap-3">
                <Toggle label="Active" on={isActive} onChange={setIsActive} />
                <span className="text-xs text-muted-foreground">
                  Switch off to retire it — nothing new can be placed here.
                </span>
              </div>
            )}
          </div>
        </details>
      </div>
    </Modal>
  );
}
