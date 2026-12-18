'use client';

import React, { useCallback, useMemo, useState } from 'react';
import { Check, Loader2, Users, Warehouse as WarehouseIcon } from 'lucide-react';
import { useRBAC } from '@/lib/rbacStore';
import { useToast } from '@/lib/toast';
import { locationMastersApi, type Warehouse } from '@/lib/pharmacyApi';
import { supplyApi } from '@/lib/api/supplyApi';
import { useLoadEffect } from '@/lib/useLoadEffect';
import { Field, FormGrid, Modal, SelectBox, Toggle, buttonClass, inputClass } from '@/components/ui/form';

/**
 * The godown dialogs shared by the Warehouses list and a godown's own page:
 * add / edit, and the staff posted at it.
 */

const FIELDS: Array<{ key: keyof Warehouse; label: string; placeholder?: string; wide?: boolean }> = [
  { key: 'name', label: 'Name', wide: true },
  { key: 'code', label: 'Short code', placeholder: 'Generated if left empty' },
  { key: 'contactPerson', label: 'Contact person' },
  { key: 'phone', label: 'Phone' },
  { key: 'email', label: 'Email' },
  { key: 'managerName', label: 'Manager' },
  { key: 'managerPhone', label: 'Manager phone' },
  { key: 'managerEmail', label: 'Manager email' },
  { key: 'description', label: 'Notes', wide: true },
];

export function WarehouseForm({
  record,
  onClose,
  onSaved,
}: {
  record: Warehouse | null;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const toast = useToast();
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(FIELDS.map((field) => [field.key, String(record?.[field.key] ?? '')])),
  );
  const { clinicBranches } = useRBAC();
  // '' is a central godown; a branch godown counts in that branch's stock.
  const [branchId, setBranchId] = useState(record?.branchId ?? '');
  const [isActive, setIsActive] = useState(record?.isActive ?? true);
  const [isDefault, setIsDefault] = useState(record?.isDefault ?? false);
  const [isSaving, setIsSaving] = useState(false);

  const save = async () => {
    if (!values.name.trim()) {
      toast.error('A name is required.');
      return;
    }
    // Empty text fields are left out, so an edit never writes "" over a value.
    const body: Record<string, unknown> = { isActive, isDefault, branchId: branchId || null };
    for (const field of FIELDS) {
      const value = values[field.key].trim();
      if (value) body[field.key] = value;
    }
    setIsSaving(true);
    const saved = await toast.run(
      () =>
        record
          ? locationMastersApi.updateWarehouse(record.id, body)
          : locationMastersApi.createWarehouse(body),
      { success: record ? 'Saved.' : 'Warehouse added.', failure: 'Could not save.' },
    );
    setIsSaving(false);
    if (saved) await onSaved();
  };

  return (
    <Modal
      title={record ? `Edit ${record.name}` : 'Add a warehouse'}
      description="A store that stock is received into and transferred out of."
      icon={WarehouseIcon}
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
        <FormGrid columns={2}>
          {FIELDS.map((field, index) => (
            <Field key={field.key} label={field.label} required={field.key === 'name'} span={field.wide ? 2 : undefined}>
              <input
                value={values[field.key]}
                onChange={(event) =>
                  setValues((current) => ({ ...current, [field.key]: event.target.value }))
                }
                placeholder={field.placeholder}
                autoFocus={index === 0}
                className={inputClass}
              />
            </Field>
          ))}
        </FormGrid>

        <Field label="Branch" hint="Central serves every branch; a branch godown counts in that branch's stock and reports.">
          <SelectBox value={branchId} onChange={setBranchId} aria-label="Branch">
            <option value="">Central (no branch)</option>
            {clinicBranches.map((branch) => (
              <option key={branch.id} value={branch.id}>
                {branch.name}
              </option>
            ))}
          </SelectBox>
        </Field>

        <div className="flex flex-wrap gap-2">
          <Toggle label="Active" on={isActive} onChange={setIsActive} />
          <Toggle label="Default for purchases" on={isDefault} onChange={setIsDefault} />
        </div>
      </div>
    </Modal>
  );
}


/**
 * The users posted at a godown. With staff posted, only they (and whoever
 * manages pharmacy locations) dispatch from, receive into or write off its
 * stock; with none posted the godown stays open as before.
 */
export function StaffModal({ warehouse, onClose }: { warehouse: Warehouse; onClose: () => void }) {
  const { usersList } = useRBAC();
  const toast = useToast();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [filter, setFilter] = useState('');

  const load = useCallback(async () => {
    setIsLoading(true);
    try {
      const staff = await supplyApi.listStaff(warehouse.id);
      setSelected(new Set(staff.map((member) => member.userId)));
    } finally {
      setIsLoading(false);
    }
  }, [warehouse.id]);
  useLoadEffect(load, [load]);

  const users = useMemo(() => {
    const term = filter.trim().toLowerCase();
    return usersList
      .filter((user) => user.isActive)
      .filter((user) => !term || `${user.name} ${user.email}`.toLowerCase().includes(term));
  }, [usersList, filter]);

  const toggle = (userId: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(userId)) next.delete(userId);
      else next.add(userId);
      return next;
    });
  };

  const save = async () => {
    setIsSaving(true);
    const done = await toast.run(() => supplyApi.setStaff(warehouse.id, [...selected]), {
      success: selected.size
        ? `${selected.size} user(s) posted at ${warehouse.name}.`
        : `${warehouse.name} is open to every stock user again.`,
      failure: 'Could not save the staff list.',
    });
    setIsSaving(false);
    if (done) onClose();
  };

  return (
    <Modal
      title={`Staff at ${warehouse.name}`}
      description="Posted staff work this godown's stock. Leave everyone unticked to keep it open to all stock users."
      icon={Users}
      size="md"
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} className={buttonClass.secondary}>
            Cancel
          </button>
          <button type="button" onClick={() => void save()} disabled={isSaving || isLoading} className={buttonClass.primary}>
            {isSaving ? 'Saving…' : 'Save staff'}
          </button>
        </>
      }
    >
      <div className="space-y-3">
        <input
          value={filter}
          onChange={(event) => setFilter(event.target.value)}
          placeholder="Search users…"
          aria-label="Search users"
          className={inputClass}
        />
        {isLoading ? (
          <Loader2 className="w-4 h-4 animate-spin text-muted-foreground" />
        ) : (
          <ul className="max-h-80 overflow-y-auto divide-y divide-border rounded-lg border border-border">
            {users.map((user) => (
              <li key={user.id}>
                <label className="flex items-center gap-3 px-3 py-2 text-[13px] cursor-pointer hover:bg-muted">
                  <input type="checkbox" checked={selected.has(user.id)} onChange={() => toggle(user.id)} />
                  <span className="flex-1 text-foreground">{user.name}</span>
                  <span className="text-xs text-muted-foreground">{user.email}</span>
                </label>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Modal>
  );
}
