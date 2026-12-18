'use client';

import React, { useCallback, useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { AlertTriangle, Check, Loader2, Pencil, Plus, Power, Stethoscope } from 'lucide-react';
import { useToast } from '@/lib/toast';
import { outsideDoctorsApi, type OutsideDoctor, type OutsideDoctorInput } from '@/lib/pharmacyApi';
import { count, formatDate } from '@/lib/format';
import { useDebouncedLoadEffect } from '@/lib/useLoadEffect';
import { DataTable, DataTableToolbar, dateModifiedColumn } from '@/components/ui/DataTable';
import { RowActions } from '@/components/ui/RowActions';
import { Field, FormGrid, Modal, Toggle, buttonClass, inputClass, textareaClass } from '@/components/ui/form';

/**
 * Doctors › Outside doctors: prescribers outside the clinic, kept once so the
 * counter picks them instead of typing a name, and the H1 register reads the
 * registration number on file.
 */
export function OutsideDoctorsPanel({ canEdit }: { canEdit: boolean }) {
  const toast = useToast();
  const [search, setSearch] = useState('');
  const [showInactive, setShowInactive] = useState(false);
  const [rows, setRows] = useState<OutsideDoctor[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<OutsideDoctor | 'new' | null>(null);

  const load = useCallback(async () => {
    setIsLoading(true);
    try {
      setRows(await outsideDoctorsApi.list({ search, includeInactive: showInactive }));
      setError(null);
    } catch (caught) {
      setRows([]);
      setError(caught instanceof Error ? caught.message : 'Could not load outside doctors.');
    } finally {
      setIsLoading(false);
    }
  }, [search, showInactive]);

  useDebouncedLoadEffect(load, [load], 250);

  const setActive = useCallback(
    async (doctor: OutsideDoctor, isActive: boolean) => {
      const done = await toast.run(() => outsideDoctorsApi.update(doctor.id, { isActive }), {
        success: `${doctor.name} ${isActive ? 'switched on' : 'switched off'}.`,
        failure: 'Could not change the doctor.',
      });
      if (done) void load();
    },
    [toast, load],
  );

  const columns = useMemo<ColumnDef<OutsideDoctor>[]>(() => {
    const list: ColumnDef<OutsideDoctor>[] = [
      {
        id: 'name',
        header: 'Doctor',
        meta: { className: 'font-semibold text-foreground' },
        cell: ({ row: { original: row } }) => (
          <>
            {row.name}
            {!row.isActive && (
              <span className="ml-2 text-[11px] uppercase tracking-wide text-muted-foreground">off</span>
            )}
            {row.qualification && (
              <span className="block text-[11px] font-normal text-muted-foreground">{row.qualification}</span>
            )}
          </>
        ),
      },
      {
        id: 'registrationNo',
        header: 'Reg. no.',
        meta: { className: 'tabular-nums' },
        cell: ({ row: { original: row } }) =>
          row.registrationNo ?? <span className="text-warning-emphasis">Not on file</span>,
      },
      {
        id: 'clinicName',
        header: 'Clinic',
        meta: { className: 'text-muted-foreground' },
        cell: ({ row: { original: row } }) => row.clinicName ?? '—',
      },
      {
        id: 'phone',
        header: 'Phone',
        meta: { className: 'tabular-nums text-muted-foreground' },
        cell: ({ row: { original: row } }) => row.phone ?? '—',
      },
      {
        id: 'bills',
        header: 'Bills',
        meta: { align: 'right', className: 'tabular-nums' },
        cell: ({ row: { original: row } }) => count(row.bills),
      },
      {
        id: 'lastBillOn',
        header: 'Last bill',
        meta: { className: 'tabular-nums text-muted-foreground' },
        cell: ({ row: { original: row } }) => formatDate(row.lastBillOn),
      },
      dateModifiedColumn<OutsideDoctor>((row) => row.updatedAt, { sortable: true }),
    ];
    if (canEdit) {
      list.push({
        id: 'actions',
        header: 'Actions',
        meta: { align: 'center' },
        cell: ({ row: { original: row } }) => (
          <RowActions
            label={`Actions for ${row.name}`}
            actions={[
              { label: 'Edit', icon: Pencil, onSelect: () => setEditing(row) },
              {
                label: row.isActive ? 'Switch off' : 'Switch on',
                icon: Power,
                tone: row.isActive ? 'danger' : undefined,
                separatorBefore: true,
                title: row.isActive ? 'Hidden from the counter; bills already issued are unchanged' : undefined,
                onSelect: () => void setActive(row, !row.isActive),
              },
            ]}
          />
        ),
      });
    }
    return list;
  }, [canEdit, setActive]);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-muted-foreground">
          Doctors outside the clinic whose prescriptions you fill. Picked at the counter, so every bill and the H1
          register carry their registration number.
        </p>
        {canEdit && (
          <button onClick={() => setEditing('new')} className={buttonClass.primary}>
            <Plus className="w-4 h-4" />
            Add an outside doctor
          </button>
        )}
      </div>
      <DataTableToolbar
        search={search}
        onSearchChange={setSearch}
        searchPlaceholder="Name, registration no., phone or clinic…"
        filters={<Toggle label="Show switched off" on={showInactive} onChange={setShowInactive} />}
        isFiltered={search.trim() !== '' || showInactive}
        onReset={() => {
          setSearch('');
          setShowInactive(false);
        }}
        onRefresh={() => void load()}
        isRefreshing={isLoading}
      />
      <DataTable
        columns={columns}
        data={rows}
        getRowId={(row) => row.id}
        loading={isLoading}
        noun="doctors"
        defaultSort={{ id: 'updatedAt', desc: true }}
        persistKey="doctors.outside"
        emptyState={
          error ? (
            <span className="inline-flex items-center gap-2 text-danger-emphasis">
              <AlertTriangle className="w-4 h-4" /> {error}
            </span>
          ) : search.trim() ? (
            'No outside doctor matches.'
          ) : (
            'No outside doctors yet. Add one here, or from the counter when you bill their prescription.'
          )
        }
      />
      {editing && (
        <OutsideDoctorForm
          record={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={async () => {
            setEditing(null);
            await load();
          }}
        />
      )}
    </div>
  );
}

/**
 * Add or correct an outside doctor. Also opened from the counter's doctor box,
 * with the typed name filled in, so the doctor is kept the first time they are
 * billed.
 */
export function OutsideDoctorForm({
  record,
  initialName = '',
  onClose,
  onSaved,
}: {
  record: OutsideDoctor | null;
  initialName?: string;
  onClose: () => void;
  onSaved: (saved: OutsideDoctor) => Promise<void> | void;
}) {
  const toast = useToast();
  const [form, setForm] = useState<Required<OutsideDoctorInput>>(() => ({
    name: record?.name ?? initialName,
    registrationNo: record?.registrationNo ?? '',
    qualification: record?.qualification ?? '',
    phone: record?.phone ?? '',
    clinicName: record?.clinicName ?? '',
    notes: record?.notes ?? '',
  }));
  const [showErrors, setShowErrors] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const set = (key: keyof OutsideDoctorInput, value: string) => setForm((current) => ({ ...current, [key]: value }));
  const nameError = form.name.trim() ? undefined : 'Enter the doctor’s name.';

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (nameError) {
      setShowErrors(true);
      return;
    }
    setIsSaving(true);
    const body = {
      name: form.name.trim(),
      registrationNo: form.registrationNo.trim(),
      qualification: form.qualification.trim(),
      phone: form.phone.trim(),
      clinicName: form.clinicName.trim(),
      notes: form.notes.trim(),
    };
    const saved = await toast.run(
      () => (record ? outsideDoctorsApi.update(record.id, body) : outsideDoctorsApi.create(body)),
      {
        success: record ? `${body.name} saved.` : `${body.name} added.`,
        failure: 'Could not save the doctor.',
      },
    );
    setIsSaving(false);
    if (saved) await onSaved(saved);
  };

  return (
    <Modal
      title={record ? `Edit ${record.name}` : 'Add an outside doctor'}
      description="A doctor outside the clinic. The registration number goes on the Schedule H1 register."
      icon={Stethoscope}
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} className={buttonClass.secondary}>
            Cancel
          </button>
          <button type="submit" form="outside-doctor-form" disabled={isSaving} className={buttonClass.primary}>
            {isSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
            Save
          </button>
        </>
      }
    >
      <form id="outside-doctor-form" onSubmit={submit} noValidate>
        <FormGrid columns={2}>
          <Field label="Name" required error={showErrors ? nameError : undefined}>
            <input
              value={form.name}
              onChange={(event) => set('name', event.target.value)}
              placeholder="Dr. Meera Iyer"
              autoFocus
              className={inputClass}
            />
          </Field>
          <Field label="Registration no." hint="Medical council number, as on the prescription.">
            <input
              value={form.registrationNo}
              onChange={(event) => set('registrationNo', event.target.value)}
              placeholder="KMC/45678"
              className={`${inputClass} tabular-nums`}
            />
          </Field>
          <Field label="Qualification">
            <input
              value={form.qualification}
              onChange={(event) => set('qualification', event.target.value)}
              placeholder="MBBS, MD (Dermatology)"
              className={inputClass}
            />
          </Field>
          <Field label="Phone">
            <input
              value={form.phone}
              onChange={(event) => set('phone', event.target.value)}
              inputMode="tel"
              placeholder="+91 98450 12345"
              className={`${inputClass} tabular-nums`}
            />
          </Field>
          <Field label="Clinic / hospital" span={2}>
            <input
              value={form.clinicName}
              onChange={(event) => set('clinicName', event.target.value)}
              placeholder="Skin Care Clinic, Jayanagar"
              className={inputClass}
            />
          </Field>
          <Field label="Notes" span={2}>
            <textarea
              value={form.notes}
              onChange={(event) => set('notes', event.target.value)}
              rows={2}
              className={textareaClass}
            />
          </Field>
        </FormGrid>
      </form>
    </Modal>
  );
}
