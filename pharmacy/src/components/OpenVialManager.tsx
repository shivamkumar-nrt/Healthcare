'use client';

import React, { useCallback, useId, useState } from 'react';
import {
  Clock,
  FlaskConical,
  Loader2,
  Lock,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Syringe,
  Trash2,
} from 'lucide-react';
import { useRBAC } from '@/lib/rbacStore';
import { useToast } from '@/lib/toast';
import { inventoryApi, Medicine, MedicineBatch, OpenVial, operationsApi } from '@/lib/pharmacyApi';
import { describeDraw } from '@/lib/vials';
import { count, countOf, formatDate, formatDateTime, isDayPassed, showQty, toNumber } from '@/lib/format';
import { useLoadEffect } from '@/lib/useLoadEffect';
import { usePagedRows } from '@/lib/usePagination';
import Pagination from '@/components/Pagination';
import { PermissionNote } from '@/components/PermissionNote';
import {
  Field,
  Modal,
  QtyUnit,
  SelectBox,
  buttonClass,
  inputClass,
  labelTextClass,
  smallButtonClass,
} from '@/components/ui/form';
import { permissionHelp } from '@/lib/permissionHelp';
import { useTypeahead } from '@/lib/useTypeahead';

const CLOSE_REASONS = [
  'Emptied',
  'Beyond Use Date',
  'Contaminated',
  'Broken',
  'Batch Expired',
] as const;

/**
 * Vials that have been pierced.
 *
 * A pharmacy never holds 3.4 vials — it holds three sealed and one open, and
 * the open one behaves differently: it expires in days rather than months and
 * must be drawn from first. This screen is that open one.
 */
export default function OpenVialManager() {
  const { activePharmacyId, currentUser, hasAccess } = useRBAC();
  const toast = useToast();
  // What the API enforces: stock or dispensing reads the list, dispensing
  // opens and draws, expiry discards. One inventory check for all of it showed
  // each role buttons that answered "Permission denied".
  const canManage = hasAccess('CAN_VIEW_STOCK_OPERATIONS');
  const canIssue = hasAccess('CAN_ISSUE_STOCK');
  const canDiscard = hasAccess('CAN_HANDLE_EXPIRY');
  const issueHelp = permissionHelp('open or draw from vials', currentUser?.role, [
    'tenant:pharmacy.dispensing:issue',
  ]);
  const discardHelp = permissionHelp('discard vials', currentUser?.role, [
    'tenant:pharmacy.inventory:expiry',
  ]);

  const [vials, setVials] = useState<OpenVial[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [includeClosed, setIncludeClosed] = useState(false);
  const [isOpenModalVisible, setIsOpenModalVisible] = useState(false);
  const [drawing, setDrawing] = useState<OpenVial | null>(null);
  const [discarding, setDiscarding] = useState<OpenVial | null>(null);

  // Captured with the data rather than read during render: "is this vial past
  // its beyond-use date" has to be the same answer for every row on screen, and
  // reading the clock while rendering makes the component unpredictable.
  const [asOf, setAsOf] = useState(() => Date.now());

  const load = useCallback(async () => {
    if (!canManage) {
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    setVials(await operationsApi.listVials(includeClosed ? { includeClosed: true } : {}));
    setAsOf(Date.now());
    setIsLoading(false);
  }, [canManage, includeClosed]);

  useLoadEffect(load, [load]);

  const paged = usePagedRows(vials, includeClosed, 12);

  const sweepExpired = async () => {
    const done = await toast.run(() => operationsApi.sweepExpiredVials(), {
      success: 'Vials past their beyond-use date have been closed off.',
      failure: 'The sweep failed.',
    });
    if (done !== null) void load();
  };

  if (!canManage) {
    return (
      <div className="glass-panel p-8 rounded-2xl border border-border bg-card text-center space-y-2">
        <Lock className="w-10 h-10 mx-auto text-muted-foreground" />
        <h2 className="text-foreground font-bold">Vial tracking is not part of your role</h2>
        <p className="text-xs text-muted-foreground">
          {permissionHelp('see open vials', currentUser?.role, [
            'tenant:pharmacy.inventory:stock',
            'tenant:pharmacy.dispensing:issue',
          ])}
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="glass-panel p-5 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-4 border border-info/30">
        <div>
          <h1 className="text-xl font-bold text-foreground flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-info-emphasis" /> Open vials &amp; beyond-use dates
          </h1>
          <p className="text-xs text-muted-foreground mt-1">
            Fractional units drawn from a pierced vial, with the post-opening expiry that applies
            once the seal is broken.
          </p>
        </div>

        <div className="flex items-center gap-2 text-xs">
          <label className="flex items-center gap-1.5 text-[13px] font-medium text-foreground">
            <input
              type="checkbox"
              checked={includeClosed}
              onChange={(event) => setIncludeClosed(event.target.checked)}
              className="w-4 h-4 accent-primary"
            />
            Show closed
          </label>
          <button
            onClick={() => void sweepExpired()}
            disabled={!canDiscard}
            title={canDiscard ? undefined : discardHelp}
            className={`${buttonClass.secondary} text-warning-emphasis`}
          >
            Sweep expired
          </button>
          <button
            onClick={() => void load()}
            aria-label="Refresh"
            className={`${buttonClass.secondary} w-10 px-0! text-primary-emphasis`}
          >
            {isLoading ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <RefreshCw className="w-4 h-4" />
            )}
          </button>
          <button
            onClick={() => setIsOpenModalVisible(true)}
            disabled={!canIssue}
            title={canIssue ? undefined : issueHelp}
            className={buttonClass.primary}
          >
            {canIssue ? <Plus className="w-4 h-4" /> : <Lock className="w-4 h-4" />} Open a vial
          </button>
        </div>
      </div>

      {!canIssue && <PermissionNote>{issueHelp}</PermissionNote>}
      {!canDiscard && <PermissionNote>{discardHelp}</PermissionNote>}

      {vials.length === 0 ? (
        <div className="glass-panel p-12 rounded-2xl border border-border bg-card text-center text-xs text-muted-foreground">
          {isLoading ? 'Loading vials…' : 'No open vials right now.'}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {paged.pageRows.map((vial) => {
            const total = toNumber(vial.totalUnits, 1) || 1;
            const remaining = toNumber(vial.remainingUnits);
            const percentRemaining = Math.max(0, Math.min(100, Math.round((remaining / total) * 100)));
            // Usable on the beyond-use date itself, as the backend reads it.
            const budPassed = isDayPassed(vial.beyondUseDate, asOf);
            const wasted = toNumber(vial.wastedUnits);
            const unit = vial.medicine?.salesUnitLabel ?? 'units';

            return (
              <div
                key={vial.id}
                className="glass-panel p-5 rounded-2xl border border-border space-y-4 bg-card"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="font-bold text-foreground text-base truncate">
                      {vial.medicine?.name ?? 'Medicine'}
                    </h3>
                    <div className="text-xs tabular-nums text-primary-emphasis mt-0.5">
                      {vial.code} &bull; batch {vial.batch?.batchNo ?? '—'}
                    </div>
                  </div>
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold border shrink-0 ${
                      vial.isClosed
                        ? 'bg-muted text-muted-foreground border-border'
                        : budPassed
                          ? 'bg-danger/20 text-danger-emphasis border-danger/40'
                          : 'bg-success/20 text-success-emphasis border-success/30'
                    }`}
                  >
                    {vial.isClosed ? (vial.closeReason ?? 'Closed') : budPassed ? 'BUD passed' : 'Open'}
                  </span>
                </div>

                <div className="space-y-2 text-xs text-foreground">
                  <div className="flex justify-between items-center">
                    <span className="text-muted-foreground">Opened</span>
                    <span className="tabular-nums text-foreground">{formatDateTime(vial.openedAt)}</span>
                  </div>
                  <div className="flex justify-between items-center">
                    <span className="text-muted-foreground">Beyond-use date</span>
                    <span
                      className={`tabular-nums font-bold flex items-center gap-1 ${
                        budPassed ? 'text-danger-emphasis' : 'text-warning-emphasis'
                      }`}
                    >
                      <Clock className="w-3 h-3" /> {formatDate(vial.beyondUseDate)}
                    </span>
                  </div>
                  {wasted > 0 && (
                    <div className="flex justify-between items-center">
                      <span className="text-muted-foreground">Wasted</span>
                      <span className="tabular-nums text-danger-emphasis">
                        {countOf(wasted, unit)}
                      </span>
                    </div>
                  )}
                </div>

                <div className="space-y-1">
                  <div className="flex justify-between text-xs font-bold">
                    <span className="text-muted-foreground">Remaining</span>
                    <span className="text-primary-emphasis tabular-nums">
                      {count(remaining)} / {countOf(total, unit)} ({percentRemaining}%)
                    </span>
                  </div>
                  <div className="w-full bg-background h-2.5 rounded-full overflow-hidden border border-border">
                    <div
                      className="bg-info h-full transition-all duration-300"
                      style={{ width: `${percentRemaining}%` }}
                    />
                  </div>
                </div>

                {!vial.isClosed && (canIssue || canDiscard) && (
                  <div className="pt-2 border-t border-border flex items-center justify-between gap-2">
                    {canIssue && (
                      <button
                        onClick={() => setDrawing(vial)}
                        className={`${smallButtonClass.secondary} text-primary-emphasis`}
                      >
                        Draw units
                      </button>
                    )}
                    {canDiscard && (
                      <button
                        onClick={() => setDiscarding(vial)}
                        className="inline-flex h-8 items-center gap-1.5 rounded-md border border-danger/30 bg-danger/10 px-3 text-[13px] font-medium text-danger-emphasis transition-colors hover:bg-danger/20"
                      >
                        <Trash2 className="w-3.5 h-3.5" /> Discard
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
      <Pagination
        page={paged.page}
        pageSize={paged.pageSize}
        total={paged.total}
        onPageChange={paged.setPage}
        onPageSizeChange={paged.setPageSize}
        pageSizeOptions={[12, 24, 48, 96]}
        noun="vials"
        className="glass-panel rounded-2xl border border-border bg-card"
      />

      {isOpenModalVisible && canIssue && (
        <OpenVialModal
          pharmacyId={activePharmacyId}
          onClose={() => setIsOpenModalVisible(false)}
          onSaved={() => {
            setIsOpenModalVisible(false);
            void load();
          }}
        />
      )}

      {drawing && canIssue && (
        <DrawModal
          vial={drawing}
          pharmacyId={activePharmacyId}
          onClose={() => setDrawing(null)}
          onSaved={() => {
            setDrawing(null);
            void load();
          }}
        />
      )}

      {discarding && canDiscard && (
        <DiscardModal
          vial={discarding}
          onClose={() => setDiscarding(null)}
          onSaved={() => {
            setDiscarding(null);
            void load();
          }}
        />
      )}
    </div>
  );
}

function OpenVialModal({
  pharmacyId,
  onClose,
  onSaved,
}: {
  pharmacyId?: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const toast = useToast();
  const [query, setQuery] = useState('');
  const [medicine, setMedicine] = useState<Medicine | null>(null);
  const [batches, setBatches] = useState<MedicineBatch[]>([]);
  const [batchId, setBatchId] = useState('');
  const [notes, setNotes] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const formId = useId();

  // Disabled once a medicine is chosen: the box then holds that name, and
  // searching for it again would reopen the list over the batch picker.
  const { results: matches } = useTypeahead<Medicine>(
    query,
    async (term) => {
      const page = await inventoryApi.searchMedicines(term, pharmacyId ? { pharmacyId } : {});
      return page.data.slice(0, 8);
    },
    { enabled: medicine === null },
  );

  const pick = async (selected: Medicine) => {
    setMedicine(selected);
    setQuery(selected.name);
    const list = await inventoryApi.listSellableBatches(selected.id, pharmacyId);
    setBatches(list);
    setBatchId(list[0]?.id ?? '');
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!medicine || !batchId) {
      toast.error('Pick a medicine and the batch being pierced.');
      return;
    }
    setIsSaving(true);
    const created = await toast.run(
      () =>
        operationsApi.openVial({
          medicineId: medicine.id,
          batchId,
          pharmacyId,
          notes: notes.trim() || undefined,
        }),
      { success: (vial) => `Vial ${vial.code} opened.`, failure: 'Could not open the vial.' },
    );
    setIsSaving(false);
    if (created) onSaved();
  };

  return (
    <Modal
      title="Open a vial"
      description="Pierce a sealed vial and start its beyond-use clock."
      icon={FlaskConical}
      tone="info"
      size="sm"
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} className={buttonClass.ghost}>
            Cancel
          </button>
          <button type="submit" form={formId} disabled={isSaving} className={buttonClass.primary}>
            {isSaving ? 'Opening…' : 'Open vial'}
          </button>
        </>
      }
    >
      <form id={formId} onSubmit={submit} className="space-y-5">
        <div className="relative">
          <span className={labelTextClass}>
            Medicine
            <span className="text-danger-emphasis" aria-hidden="true">
              *
            </span>
          </span>
          <span className="relative block">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setMedicine(null);
              }}
              placeholder="Search…"
              aria-label="Search the formulary"
              className={`${inputClass} pl-9`}
            />
          </span>
          {matches.length > 0 && (
            <div className="absolute z-10 left-0 right-0 mt-1 bg-card border border-border rounded-xl shadow-2xl divide-y divide-border max-h-48 overflow-y-auto text-[13px]">
              {matches.map((option) => (
                <button
                  key={option.id}
                  type="button"
                  onClick={() => void pick(option)}
                  className="w-full text-left px-3 py-2 hover:bg-muted text-foreground truncate"
                >
                  {option.name}
                </button>
              ))}
            </div>
          )}
        </div>

        <Field label="Batch" required>
          <SelectBox required value={batchId} onChange={(value) => setBatchId(value)}>
            <option value="">Select a batch…</option>
            {batches.map((batch) => (
              <option key={batch.id} value={batch.id}>
                {batch.batchNo} —{' '}
                {showQty(batch.availableQty, {
                  unitsPerPack: batch.unitsPerPurchaseUnit,
                  packLabel: batch.purchaseUnitLabel,
                  unitLabel: batch.salesUnitLabel ?? medicine?.salesUnitLabel,
                })}{' '}
                available, exp {batch.expiryDate}
              </option>
            ))}
          </SelectBox>
        </Field>

        <Field label="Notes">
          <input
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            className={inputClass}
          />
        </Field>
      </form>
    </Modal>
  );
}

function DrawModal({
  vial,
  pharmacyId,
  onClose,
  onSaved,
}: {
  vial: OpenVial;
  pharmacyId?: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const toast = useToast();
  const [units, setUnits] = useState(1);
  const [isSaving, setIsSaving] = useState(false);
  const formId = useId();

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setIsSaving(true);
    const done = await toast.run(
      () =>
        operationsApi.drawFromVial({
          medicineId: vial.medicineId,
          units,
          pharmacyId,
        }),
      {
        // The backend draws from the oldest open vial first and may pierce a
        // new one, so the message names what it actually did - not the card
        // the operator happened to click.
        success: (result) => describeDraw(result, units, vial.medicine?.salesUnitLabel ?? ''),
        failure: 'The draw was refused.',
      },
    );
    setIsSaving(false);
    if (done) onSaved();
  };

  return (
    <Modal
      title={`Draw from ${vial.code}`}
      description={
        <>
          {vial.medicine?.name} &bull; {countOf(vial.remainingUnits, vial.medicine?.salesUnitLabel)} remaining. The oldest open vial
          is drawn from first.
        </>
      }
      icon={Syringe}
      size="sm"
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} className={buttonClass.ghost}>
            Cancel
          </button>
          <button type="submit" form={formId} disabled={isSaving} className={buttonClass.primary}>
            {isSaving ? 'Recording…' : 'Record draw'}
          </button>
        </>
      }
    >
      <form id={formId} onSubmit={submit}>
        <Field label="Units">
          <QtyUnit unit={vial.medicine?.salesUnitLabel} qty={units}>
            <input
              type="number"
              min={0.01}
              step="0.01"
              max={toNumber(vial.remainingUnits)}
              value={units}
              onChange={(event) => setUnits(Number(event.target.value))}
              className={`${inputClass} tabular-nums`}
            />
          </QtyUnit>
        </Field>
      </form>
    </Modal>
  );
}

function DiscardModal({
  vial,
  onClose,
  onSaved,
}: {
  vial: OpenVial;
  onClose: () => void;
  onSaved: () => void;
}) {
  const toast = useToast();
  const [reason, setReason] = useState<(typeof CLOSE_REASONS)[number]>('Beyond Use Date');
  const [notes, setNotes] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const formId = useId();

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setIsSaving(true);
    const done = await toast.run(
      () => operationsApi.discardVial(vial.id, { reason, notes: notes.trim() || undefined }),
      { success: `${vial.code} closed off.`, failure: 'Could not discard the vial.' },
    );
    setIsSaving(false);
    if (done) onSaved();
  };

  return (
    <Modal
      title={`Discard ${vial.code}`}
      description={`${vial.medicine?.salesUnitLabel ? countOf(vial.remainingUnits, vial.medicine.salesUnitLabel) : `${count(vial.remainingUnits)} unit(s)`} will be written off as residual wastage.`}
      icon={Trash2}
      tone="danger"
      size="sm"
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} className={buttonClass.ghost}>
            Cancel
          </button>
          <button type="submit" form={formId} disabled={isSaving} className={buttonClass.danger}>
            {isSaving ? 'Discarding…' : 'Confirm discard'}
          </button>
        </>
      }
    >
      <form id={formId} onSubmit={submit} className="space-y-5">
        <Field label="Reason">
          <SelectBox
            value={reason}
            onChange={(value) => setReason(value as (typeof CLOSE_REASONS)[number])}
          >
            {CLOSE_REASONS.map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </SelectBox>
        </Field>

        <Field label="Notes">
          <input
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            className={inputClass}
          />
        </Field>
      </form>
    </Modal>
  );
}
