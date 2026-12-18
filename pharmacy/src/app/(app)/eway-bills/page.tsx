'use client';

import React, { useCallback, useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { Check, Download, FileCheck2, Loader2, Truck } from 'lucide-react';
import { useRBAC } from '@/lib/rbacStore';
import { useToast } from '@/lib/toast';
import {
  DOCUMENT_LABEL,
  EWAY_TRANSPORT_MODES,
  buildPrepareForm,
  downloadEwayJson,
  ewayBillNoProblem,
  ewayBillsApi,
  type EwayBill,
  type EwayCandidate,
  type EwayTransportMode,
} from '@/lib/ewayBills';
import { formatDate, money, todayIso } from '@/lib/format';
import { useDebouncedLoadEffect } from '@/lib/useLoadEffect';
import { PermissionNote } from '@/components/PermissionNote';
import { DataTable, DataTableToolbar } from '@/components/ui/DataTable';
import { RowActions } from '@/components/ui/RowActions';
import { permissionHelp } from '@/lib/permissionHelp';
import { Field, FormGrid, Modal, Notice, SelectBox, buttonClass, inputClass } from '@/components/ui/form';

const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);

/**
 * E-way bills — purchase returns and stock transfers worth over ₹50,000.
 *
 * Each one needs an e-way bill before the goods move. This screen prepares the
 * portal's bulk-upload JSON (the clinic uploads it on ewaybillgst.gov.in) and
 * records the number the portal issues, so the register shows which moves are
 * covered.
 */
export default function EwayBillsPage() {
  const { currentUser, hasAccess } = useRBAC();
  const canUse = hasAccess('CAN_MANAGE_STOCK') || hasAccess('CAN_EDIT_PURCHASE_PTR');
  const [dateFrom, setDateFrom] = useState(daysAgo(30));
  const [dateTo, setDateTo] = useState(todayIso());
  const [rows, setRows] = useState<EwayCandidate[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [preparing, setPreparing] = useState<EwayCandidate | null>(null);
  const [recording, setRecording] = useState<EwayBill | null>(null);

  const load = useCallback(async () => {
    if (!canUse) return;
    setIsLoading(true);
    try {
      setRows(await ewayBillsApi.candidates({ dateFrom, dateTo }));
      setFailed(false);
    } catch {
      setFailed(true);
    } finally {
      setIsLoading(false);
    }
  }, [canUse, dateFrom, dateTo]);

  useDebouncedLoadEffect(load, [load], 250);

  const isFiltered = dateFrom !== daysAgo(30) || dateTo !== todayIso();
  const resetFilters = () => {
    setDateFrom(daysAgo(30));
    setDateTo(todayIso());
  };

  const columns = useMemo<ColumnDef<EwayCandidate>[]>(
    () => [
      {
        id: 'document',
        header: 'Document',
        cell: ({ row: { original: row } }) => (
          <>
            <span className="font-medium text-foreground tabular-nums">{row.documentNo}</span>
            <span className="block text-[11px] text-muted-foreground">{DOCUMENT_LABEL[row.documentType]}</span>
          </>
        ),
      },
      {
        id: 'date',
        header: 'Date',
        meta: { className: 'tabular-nums' },
        cell: ({ row: { original: row } }) => formatDate(row.documentDate),
      },
      {
        id: 'party',
        header: 'To',
        cell: ({ row: { original: row } }) => row.partyName,
      },
      {
        id: 'value',
        header: 'Value',
        meta: { align: 'right', className: 'tabular-nums' },
        cell: ({ row: { original: row } }) => money(row.consignmentValue),
      },
      {
        id: 'ewayBill',
        header: 'E-way bill',
        cell: ({ row: { original: row } }) => {
          const bill = row.ewayBill;
          return bill?.status === 'Generated' ? (
            <span className="tabular-nums">
              {bill.ewayBillNo}
              {bill.validUpto && (
                <span className="block text-[11px] text-muted-foreground">
                  valid to {formatDate(bill.validUpto)}
                </span>
              )}
            </span>
          ) : bill ? (
            <span className="text-[11px] text-warning-emphasis">File prepared · number not recorded</span>
          ) : (
            <span className="text-[11px] text-danger-emphasis">Not prepared</span>
          );
        },
      },
      {
        id: 'actions',
        header: 'Actions',
        meta: { align: 'center' },
        cell: ({ row: { original: row } }) => {
          const bill = row.ewayBill;
          return (
            <RowActions
              label={`Actions for ${row.documentNo}`}
              actions={[
                {
                  label: bill ? 'Prepare again' : 'Prepare file',
                  icon: Download,
                  onSelect: () => setPreparing(row),
                  hidden: bill?.status === 'Generated',
                },
                {
                  label: 'Record number',
                  icon: FileCheck2,
                  onSelect: () => {
                    if (bill) setRecording(bill);
                  },
                  hidden: !bill || bill.status === 'Generated',
                },
              ]}
            />
          );
        },
      },
    ],
    [],
  );

  if (!canUse) {
    return (
      <PermissionNote>
        {permissionHelp('prepare e-way bills', currentUser?.role, [
          'tenant:pharmacy.inventory:stock',
          'tenant:pharmacy.inventory:purchase',
        ])}
      </PermissionNote>
    );
  }

  const pending = rows.filter((row) => row.ewayBill?.status !== 'Generated');
  const covered = rows.filter((row) => row.ewayBill?.status === 'Generated');

  return (
    <div className="space-y-4">
      <header>
        <h1 className="text-lg font-bold text-foreground flex items-center gap-2">
          <Truck className="w-5 h-5 text-info" />
          E-Way Bills
        </h1>
        <p className="text-xs text-muted-foreground mt-0.5">
          Purchase returns and stock transfers worth over ₹50,000 need an e-way bill before the goods move. Prepare
          the file here, upload it on ewaybillgst.gov.in, then record the number the portal gives you.
        </p>
      </header>

      {/* One set of dates for both lists below. */}
      <DataTableToolbar
        filters={
          <div className="flex items-center gap-2 text-[13px] text-muted-foreground">
            From
            <input
              type="date"
              value={dateFrom}
              onChange={(event) => setDateFrom(event.target.value)}
              aria-label="From date"
              className={`${inputClass} h-9 w-36 text-[13px] tabular-nums`}
            />
            to
            <input
              type="date"
              value={dateTo}
              onChange={(event) => setDateTo(event.target.value)}
              aria-label="To date"
              className={`${inputClass} h-9 w-36 text-[13px] tabular-nums`}
            />
          </div>
        }
        isFiltered={isFiltered}
        onReset={resetFilters}
        onRefresh={() => void load()}
        isRefreshing={isLoading}
      />

      {failed && <Notice tone="danger">The documents could not be loaded. Try again in a moment.</Notice>}

      <DocumentTable
        title="Needs an e-way bill"
        empty="Nothing over ₹50,000 is waiting for an e-way bill in these dates."
        rows={pending}
        columns={columns}
        isLoading={isLoading}
      />
      <DocumentTable
        title="Covered"
        empty="No e-way bills recorded in these dates yet."
        rows={covered}
        columns={columns}
        isLoading={isLoading}
      />

      {preparing && (
        <PrepareForm
          candidate={preparing}
          onClose={() => setPreparing(null)}
          onPrepared={async () => {
            setPreparing(null);
            await load();
          }}
        />
      )}
      {recording && (
        <RecordForm
          ewayBill={recording}
          onClose={() => setRecording(null)}
          onRecorded={async () => {
            setRecording(null);
            await load();
          }}
        />
      )}
    </div>
  );
}

function DocumentTable({
  title,
  empty,
  rows,
  columns,
  isLoading,
}: {
  title: string;
  empty: string;
  rows: EwayCandidate[];
  columns: ColumnDef<EwayCandidate>[];
  isLoading: boolean;
}) {
  return (
    <section className="space-y-2">
      <h2 className="text-xs font-bold text-foreground">
        {title} <span className="font-normal text-muted-foreground">· {rows.length}</span>
      </h2>
      <DataTable
        columns={columns}
        data={rows}
        getRowId={(row) => `${row.documentType}:${row.documentId}`}
        loading={isLoading}
        noun="documents"
        emptyState={empty}
      />
    </section>
  );
}

function PrepareForm({
  candidate,
  onClose,
  onPrepared,
}: {
  candidate: EwayCandidate;
  onClose: () => void;
  onPrepared: () => Promise<void>;
}) {
  const toast = useToast();
  const previous = candidate.ewayBill;
  const [form, setForm] = useState({
    transportMode: (previous?.transportMode ?? 'Road') as EwayTransportMode,
    distanceKm: previous ? String(previous.distanceKm) : '',
    vehicleNo: previous?.vehicleNo ?? '',
    transporterName: previous?.transporterName ?? '',
    transporterId: previous?.transporterId ?? '',
  });
  const [errors, setErrors] = useState<Partial<Record<'distanceKm' | 'vehicleNo' | 'transporterId', string>>>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) => {
    setErrors({});
    setProblem(null);
    setForm((current) => ({ ...current, [key]: value }));
  };

  const prepare = async () => {
    const built = buildPrepareForm(form);
    if (!built.ok) {
      setErrors({ [built.field]: built.error });
      return;
    }
    setIsSaving(true);
    try {
      const result = await ewayBillsApi.prepare({
        documentType: candidate.documentType,
        documentId: candidate.documentId,
        ...built.payload,
      });
      downloadEwayJson(result.json, candidate.documentNo);
      toast.success('File saved. Upload it on ewaybillgst.gov.in, then record the number.');
      await onPrepared();
    } catch (error) {
      // The server lists every problem the portal would refuse, at once.
      setProblem(error instanceof Error ? error.message : 'Could not prepare the file.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Modal
      title={`E-way bill for ${candidate.documentNo}`}
      description={`${DOCUMENT_LABEL[candidate.documentType]} to ${candidate.partyName} · ${money(candidate.consignmentValue)}`}
      icon={Truck}
      size="md"
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} className={buttonClass.secondary}>
            Cancel
          </button>
          <button type="button" onClick={prepare} disabled={isSaving} className={buttonClass.primary}>
            {isSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
            Prepare file
          </button>
        </>
      }
    >
      <div className="space-y-5">
        <FormGrid columns={2}>
          <Field label="Transport">
            <SelectBox value={form.transportMode} onChange={(value) => set('transportMode', value as EwayTransportMode)}>
              {EWAY_TRANSPORT_MODES.map((mode) => (
                <option key={mode} value={mode}>
                  {mode}
                </option>
              ))}
            </SelectBox>
          </Field>
          <Field label="Distance (km)" required error={errors.distanceKm}>
            <input
              inputMode="numeric"
              value={form.distanceKm}
              onChange={(event) => set('distanceKm', event.target.value)}
              placeholder="12"
              className={`${inputClass} tabular-nums`}
            />
          </Field>
          <Field label="Vehicle number" error={errors.vehicleNo} hint="Or give the transporter ID instead.">
            <input
              value={form.vehicleNo}
              onChange={(event) => set('vehicleNo', event.target.value.toUpperCase())}
              placeholder="KA01AB1234"
              className={`${inputClass} uppercase tabular-nums`}
            />
          </Field>
          <Field label="Transporter ID" error={errors.transporterId} hint="GSTIN or TRANSIN, if a transporter carries it.">
            <input
              value={form.transporterId}
              onChange={(event) => set('transporterId', event.target.value.toUpperCase())}
              placeholder="Optional"
              className={`${inputClass} uppercase tabular-nums`}
            />
          </Field>
        </FormGrid>
        <Field label="Transporter name">
          <input
            value={form.transporterName}
            onChange={(event) => set('transporterName', event.target.value)}
            placeholder="Optional"
            className={inputClass}
          />
        </Field>
        {problem && <Notice tone="danger">{problem}</Notice>}
      </div>
    </Modal>
  );
}

function RecordForm({
  ewayBill,
  onClose,
  onRecorded,
}: {
  ewayBill: EwayBill;
  onClose: () => void;
  onRecorded: () => Promise<void>;
}) {
  const toast = useToast();
  const [ewayBillNo, setEwayBillNo] = useState('');
  const [ewayBillDate, setEwayBillDate] = useState(todayIso());
  const [validUpto, setValidUpto] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const save = async () => {
    const numberProblem = ewayBillNoProblem(ewayBillNo);
    if (numberProblem) {
      setError(numberProblem);
      return;
    }
    setIsSaving(true);
    try {
      await ewayBillsApi.record(ewayBill.id, {
        ewayBillNo: ewayBillNo.replace(/\s/g, ''),
        ewayBillDate,
        ...(validUpto ? { validUpto } : {}),
      });
      toast.success(`E-way bill recorded against ${ewayBill.documentNo}.`);
      await onRecorded();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not record the e-way bill.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Modal
      title={`Record the e-way bill for ${ewayBill.documentNo}`}
      description="The number, date and validity the portal showed after the upload."
      icon={FileCheck2}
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
        <Field label="E-way bill number" required error={error ?? undefined}>
          <input
            inputMode="numeric"
            value={ewayBillNo}
            onChange={(event) => {
              setError(null);
              setEwayBillNo(event.target.value);
            }}
            placeholder="12 digits"
            autoFocus
            className={`${inputClass} tabular-nums`}
          />
        </Field>
        <FormGrid columns={2}>
          <Field label="Issued on" required>
            <input type="date" value={ewayBillDate} onChange={(event) => setEwayBillDate(event.target.value)} className={inputClass} />
          </Field>
          <Field label="Valid up to">
            <input type="date" value={validUpto} onChange={(event) => setValidUpto(event.target.value)} className={inputClass} />
          </Field>
        </FormGrid>
      </div>
    </Modal>
  );
}
