'use client';

import React, { useCallback, useState } from 'react';
import { AlertTriangle, Loader2, Lock, Plus, Stethoscope } from 'lucide-react';
import { Affix, Field, FormGrid, Modal, SelectBox, Toggle, buttonClass, compactInputClass, inputClass } from '@/components/ui/form';
import { useRBAC } from '@/lib/rbacStore';
import { useToast } from '@/lib/toast';
import { financeApi } from '@/lib/pharmacyApi';
import { formatDate, money, percent, startOfMonthIso, todayIso } from '@/lib/format';
import { useLoadEffect } from '@/lib/useLoadEffect';
import { permissionHelp } from '@/lib/permissionHelp';
import { PermissionNote } from '@/components/PermissionNote';

interface Slab {
  uptoAmount: number | null;
  percent: number;
}

interface Agreement {
  id: string;
  partnerName: string;
  branchId: string | null;
  includeTax: boolean;
  netOfDiscounts: boolean;
  netOfReturns: boolean;
  deductCogs: boolean;
  slabs: Slab[];
  slabsAreMarginal: boolean;
  minimumGuarantee: number | null;
  settlementPeriod: 'Monthly' | 'Quarterly';
  paymentDueDays: number;
  effectiveFrom: string;
  effectiveTo: string | null;
  isActive: boolean;
}

interface Statement {
  agreement: { id: string; partnerName: string; settlementPeriod: string; paymentDueDays: number };
  period: { from: string; to: string };
  dueDate: string;
  figures: {
    grossAmount: number;
    discountAmount: number;
    taxableValue: number;
    taxAmount: number;
    netAmount: number;
    /** Not read here; optional so a cost-redacted payload still fits. */
    cogs?: number;
    returnAmount: number;
    returnTaxableValue: number;
  };
  statement: {
    /**
     * `base`, `effectivePercent` and each band's `baseInBand` are withheld from
     * a role without cost access when the agreement deducts cost of goods: the
     * cost is one subtraction away from them. The payable always comes back.
     */
    base?: number;
    /** `amount` is always positive; `effect` says whether it adds or comes off. */
    baseWorking: Array<{ label: string; amount: number; effect: 'add' | 'deduct' }>;
    /** `amount` is the share earned in the band; `baseInBand` is what it was earned on. */
    slabWorking: Array<{ label: string; baseInBand?: number; percent: number; amount: number }>;
    calculatedShare: number;
    minimumGuarantee: number | null;
    guaranteeApplied: boolean;
    payable: number;
    effectivePercent?: number;
  };
  coverageNote: string | null;
}

/**
 * Revenue share with prescribing partners.
 *
 * The whole point of the working shown on the statement is that the partner
 * can check it: every step from turnover to the base they are paid on is
 * listed, rather than a single number nobody can reproduce.
 */
/** A figure the server may withhold from a role without cost access. */
function optionalMoney(value: number | undefined): string {
  return value === undefined ? '—' : money(value);
}

export default function DoctorCommissionsPage() {
  const { currentUser, hasAccess } = useRBAC();
  const canView = hasAccess('CAN_VIEW_ACCOUNTING');
  // Reading a statement and setting up what a partner is owed are separate grants.
  const canCreate = hasAccess('CAN_RECORD_PAYMENTS');
  const createHelp = permissionHelp('set up a revenue-share agreement', currentUser?.role, [
    'tenant:pharmacy.billing:payment',
  ]);

  const [agreements, setAgreements] = useState<Agreement[]>([]);
  const [selectedId, setSelectedId] = useState('');
  const [dateFrom, setDateFrom] = useState(startOfMonthIso());
  const [dateTo, setDateTo] = useState(todayIso());
  const [statement, setStatement] = useState<Statement | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isBuilding, setIsBuilding] = useState(false);
  const [isCreateOpen, setIsCreateOpen] = useState(false);

  const load = useCallback(async () => {
    if (!canView) {
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    const rows = (await financeApi.revenueShareAgreements({})) as unknown as Agreement[];
    setAgreements(rows);
    setSelectedId((prev) => prev || rows[0]?.id || '');
    setIsLoading(false);
  }, [canView]);

  useLoadEffect(load, [load]);

  const buildStatement = useCallback(async () => {
    if (!selectedId) {
      setStatement(null);
      return;
    }
    setIsBuilding(true);
    const data = await financeApi.revenueShareStatement({
      agreementId: selectedId,
      dateFrom,
      dateTo,
    });
    setStatement((data as unknown as Statement) ?? null);
    setIsBuilding(false);
  }, [selectedId, dateFrom, dateTo]);

  useLoadEffect(buildStatement, [buildStatement]);

  if (!canView) {
    return (
      <div className="glass-panel p-8 rounded-2xl border border-border bg-card text-center space-y-2">
        <Lock className="w-10 h-10 mx-auto text-muted-foreground" />
        <h2 className="text-foreground font-bold">Revenue share is not part of your role</h2>
      </div>
    );
  }

  const selected = agreements.find((agreement) => agreement.id === selectedId);

  return (
    <div className="text-foreground font-sans space-y-5">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-card p-5 rounded-2xl border border-border backdrop-blur-md">
        <div className="flex items-center gap-3">
          <div className="p-2.5 bg-info/10 border border-info/30 rounded-xl text-info-emphasis">
            <Stethoscope className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-foreground">Partner revenue share</h1>
            <p className="text-xs text-muted-foreground mt-0.5">
              What is owed to a prescribing partner, and the working behind it.
            </p>
          </div>
        </div>

        <button
          onClick={() => setIsCreateOpen(true)}
          disabled={!canCreate}
          title={canCreate ? undefined : createHelp}
          className={buttonClass.primary}
        >
          {canCreate ? <Plus className="w-4 h-4" /> : <Lock className="w-4 h-4" />} New agreement
        </button>
      </div>

      {!canCreate && <PermissionNote>{createHelp}</PermissionNote>}

      <div className="glass-panel p-3 rounded-2xl border border-border bg-card flex flex-wrap items-center gap-2 text-xs">
        <div className="w-60">
          <SelectBox compact value={selectedId} onChange={setSelectedId} aria-label="Agreement">
            <option value="">Select an agreement…</option>
            {agreements.map((agreement) => (
              <option key={agreement.id} value={agreement.id}>
                {agreement.partnerName}
                {agreement.isActive ? '' : ' (inactive)'}
              </option>
            ))}
          </SelectBox>
        </div>
        <div className="w-36">
          <input
            type="date"
            value={dateFrom}
            onChange={(event) => setDateFrom(event.target.value)}
            aria-label="From date"
            className={`${compactInputClass} tabular-nums`}
          />
        </div>
        <span className="text-muted-foreground">to</span>
        <div className="w-36">
          <input
            type="date"
            value={dateTo}
            onChange={(event) => setDateTo(event.target.value)}
            aria-label="To date"
            className={`${compactInputClass} tabular-nums`}
          />
        </div>
        {(isLoading || isBuilding) && <Loader2 className="w-4 h-4 animate-spin text-primary-emphasis" />}
      </div>

      {!selected ? (
        <div className="glass-panel p-12 rounded-2xl border border-border bg-card text-center text-xs text-muted-foreground">
          {isLoading ? 'Loading agreements…' : 'No revenue-share agreement yet.'}
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <div className="glass-panel p-5 rounded-2xl border border-border bg-card text-xs space-y-2">
            <h3 className="font-bold text-foreground text-sm border-b border-border pb-2">Terms</h3>
            <Row label="Partner" value={selected.partnerName} />
            <Row label="Settlement" value={selected.settlementPeriod} />
            <Row label="Payment due" value={`${selected.paymentDueDays} days`} />
            <Row label="Effective from" value={formatDate(selected.effectiveFrom)} />
            <Row label="Effective to" value={formatDate(selected.effectiveTo, 'open')} />
            <Row label="GST in base" value={selected.includeTax ? 'yes' : 'no'} />
            <Row label="Net of discounts" value={selected.netOfDiscounts ? 'yes' : 'no'} />
            <Row label="Net of returns" value={selected.netOfReturns ? 'yes' : 'no'} />
            <Row label="Share on margin" value={selected.deductCogs ? 'yes' : 'no'} />
            <Row
              label="Minimum guarantee"
              value={selected.minimumGuarantee === null ? '—' : money(selected.minimumGuarantee)}
            />
            <div className="pt-2 border-t border-border">
              <div className="text-[11px] text-muted-foreground font-bold mb-1">
                Rate slabs ({selected.slabsAreMarginal ? 'marginal' : 'flat'})
              </div>
              {selected.slabs.map((slab, index) => (
                <div key={index} className="flex justify-between tabular-nums">
                  <span className="text-muted-foreground">
                    {slab.uptoAmount === null ? 'above' : `up to ${money(slab.uptoAmount)}`}
                  </span>
                  <span className="text-primary-emphasis font-bold">{percent(slab.percent)}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="lg:col-span-2 space-y-4">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
              <Stat label="Base" value={optionalMoney(statement?.statement.base)} />
              <Stat
                label="Calculated share"
                value={statement ? money(statement.statement.calculatedShare) : '—'}
              />
              <Stat
                label="Effective rate"
                value={
                  statement?.statement.effectivePercent === undefined
                    ? '—'
                    : percent(statement.statement.effectivePercent)
                }
              />
              <Stat
                label="Payable"
                value={statement ? money(statement.statement.payable) : '—'}
                accent="text-success-emphasis"
              />
            </div>

            {statement?.statement.guaranteeApplied && (
              <div className="glass-panel p-3 rounded-xl border border-warning/40 bg-warning/5 text-xs flex gap-2">
                <AlertTriangle className="w-4 h-4 text-warning-emphasis shrink-0 mt-0.5" />
                <span className="text-warning-emphasis">
                  The minimum guarantee paid more than trading did this period — the payable is the
                  guarantee, not the guarantee plus the share.
                </span>
              </div>
            )}

            {statement?.coverageNote && (
              <div className="glass-panel p-3 rounded-xl border border-border bg-background text-xs text-foreground">
                {statement.coverageNote}
              </div>
            )}

            <div className="glass-panel p-4 rounded-2xl border border-border bg-card text-xs space-y-2">
              <h3 className="font-bold text-foreground text-sm border-b border-border pb-2">
                How the base was reached
              </h3>
              {(statement?.statement.baseWorking ?? []).length === 0 ? (
                <p className="py-6 text-center text-muted-foreground">
                  {isBuilding ? 'Building the statement…' : 'No trading in this period.'}
                </p>
              ) : (
                <div className="space-y-1 tabular-nums">
                  {statement?.statement.baseWorking.map((line, index) => (
                    <div
                      key={`${line.label}-${index}`}
                      className="flex justify-between gap-2 py-1 border-b border-border"
                    >
                      <span className="text-foreground">{line.label}</span>
                      <span className={line.effect === 'deduct' ? 'text-danger-emphasis' : 'text-foreground'}>
                        {line.effect === 'deduct' ? `− ${money(line.amount)}` : money(line.amount)}
                      </span>
                    </div>
                  ))}
                  <div className="flex justify-between gap-2 pt-1 font-black text-primary-emphasis">
                    <span>Base</span>
                    <span>{optionalMoney(statement?.statement.base)}</span>
                  </div>
                </div>
              )}
            </div>

            {(statement?.statement.slabWorking ?? []).length > 0 && (
              <div className="glass-panel p-4 rounded-2xl border border-border bg-card text-xs space-y-2">
                <h3 className="font-bold text-foreground text-sm border-b border-border pb-2">
                  Slab working
                </h3>
                <div className="space-y-1 tabular-nums">
                  {statement?.statement.slabWorking.map((line, index) => (
                    <div
                      key={`${line.label}-${index}`}
                      className="flex justify-between gap-2 py-1 border-b border-border"
                    >
                      <span className="text-foreground">{line.label}</span>
                      <span className="text-muted-foreground">{optionalMoney(line.baseInBand)}</span>
                      <span className="text-muted-foreground">{percent(line.percent)}</span>
                      <span className="text-primary-emphasis font-bold">{money(line.amount)}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {statement && (
              <div className="text-[11px] text-muted-foreground px-1 tabular-nums">
                Period {statement.period.from} to {statement.period.to} &bull; due{' '}
                {formatDate(statement.dueDate)}
              </div>
            )}
          </div>
        </div>
      )}

      {isCreateOpen && canCreate && (
        <AgreementModal
          onClose={() => setIsCreateOpen(false)}
          onSaved={() => {
            setIsCreateOpen(false);
            void load();
          }}
        />
      )}
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-2 tabular-nums">
      <span className="text-muted-foreground">{label}</span>
      <span className="text-foreground font-bold text-right">{value}</span>
    </div>
  );
}

function Stat({ label, value, accent }: { label: string; value: string; accent?: string }) {
  return (
    <div className="glass-card p-4 rounded-2xl border border-border bg-card">
      <div className="text-[11px] font-semibold text-muted-foreground">{label}</div>
      <div className={`text-lg font-black mt-1 tabular-nums ${accent ?? 'text-foreground'}`}>{value}</div>
    </div>
  );
}

function AgreementModal({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const { activeBranch } = useRBAC();
  const [isSaving, setIsSaving] = useState(false);
  const [form, setForm] = useState({
    partnerName: '',
    percentRate: 10,
    includeTax: false,
    netOfDiscounts: true,
    netOfReturns: true,
    deductCogs: false,
    minimumGuarantee: '',
    settlementPeriod: 'Monthly' as 'Monthly' | 'Quarterly',
    paymentDueDays: 15,
    effectiveFrom: todayIso(),
  });

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setIsSaving(true);
    const saved = await toast.run(
      () =>
        financeApi.createRevenueShareAgreement({
          partnerName: form.partnerName.trim(),
          branchId: activeBranch.branchId ?? null,
          includeTax: form.includeTax,
          netOfDiscounts: form.netOfDiscounts,
          netOfReturns: form.netOfReturns,
          deductCogs: form.deductCogs,
          slabs: [{ uptoAmount: null, percent: form.percentRate }],
          slabsAreMarginal: false,
          minimumGuarantee: form.minimumGuarantee.trim()
            ? Number(form.minimumGuarantee)
            : null,
          settlementPeriod: form.settlementPeriod,
          paymentDueDays: form.paymentDueDays,
          effectiveFrom: form.effectiveFrom,
          isActive: true,
        }),
      { success: 'Agreement saved.', failure: 'Could not save the agreement.' },
    );
    setIsSaving(false);
    if (saved) onSaved();
  };

  return (
    <Modal
      title="New revenue-share agreement"
      description="What a prescribing partner is paid, and on what base."
      icon={Stethoscope}
      tone="info"
      size="md"
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} className={buttonClass.secondary}>
            Cancel
          </button>
          <button type="submit" form="agreement-form" disabled={isSaving} className={buttonClass.primary}>
            {isSaving ? 'Saving…' : 'Save agreement'}
          </button>
        </>
      }
    >
      <form id="agreement-form" onSubmit={submit} className="space-y-5">
        <FormGrid columns={2}>
          <Field label="Partner name" required span={2}>
            <input
              required
              value={form.partnerName}
              onChange={(event) => setForm({ ...form, partnerName: event.target.value })}
              className={inputClass}
            />
          </Field>
          <Field label="Share">
            <Affix suffix="%">
              <input
                type="number"
                min={0}
                max={100}
                step="0.01"
                value={form.percentRate}
                onChange={(event) => setForm({ ...form, percentRate: Number(event.target.value) })}
                className={`${inputClass} pr-8 tabular-nums`}
              />
            </Affix>
          </Field>
          <Field label="Minimum guarantee">
            <Affix prefix="₹">
              <input
                type="number"
                min={0}
                value={form.minimumGuarantee}
                onChange={(event) => setForm({ ...form, minimumGuarantee: event.target.value })}
                placeholder="none"
                className={`${inputClass} pl-8 tabular-nums`}
              />
            </Affix>
          </Field>
          <Field label="Settlement">
            <SelectBox
              value={form.settlementPeriod}
              onChange={(value) =>
                setForm({
                  ...form,
                  settlementPeriod: value as 'Monthly' | 'Quarterly',
                })
              }
            >
              <option value="Monthly">Monthly</option>
              <option value="Quarterly">Quarterly</option>
            </SelectBox>
          </Field>
          <Field label="Payment due (days)">
            <input
              type="number"
              min={0}
              value={form.paymentDueDays}
              onChange={(event) =>
                setForm({ ...form, paymentDueDays: Number(event.target.value) })
              }
              className={`${inputClass} tabular-nums`}
            />
          </Field>
          <Field label="Effective from">
            <input
              type="date"
              value={form.effectiveFrom}
              onChange={(event) => setForm({ ...form, effectiveFrom: event.target.value })}
              className={`${inputClass} tabular-nums`}
            />
          </Field>
        </FormGrid>

        <div className="flex flex-wrap gap-2 border-t border-border pt-4">
          {(
            [
              ['includeTax', 'GST is part of the base'],
              ['netOfDiscounts', 'Counter discounts come off the base'],
              ['netOfReturns', 'Sale returns are netted off the period'],
              ['deductCogs', 'Share on margin rather than revenue'],
            ] as const
          ).map(([key, label]) => (
            <Toggle
              key={key}
              label={label}
              on={form[key]}
              onChange={(next) => setForm({ ...form, [key]: next })}
            />
          ))}
        </div>
      </form>
    </Modal>
  );
}
