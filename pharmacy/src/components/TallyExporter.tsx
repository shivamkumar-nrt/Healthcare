'use client';

import React, { useCallback, useState } from 'react';
import { Download, FileCode, Loader2, Lock, Save, Settings } from 'lucide-react';
import { useRBAC } from '@/lib/rbacStore';
import { useToast } from '@/lib/toast';
import { financeApi, TallyExport, TallyLedgerMap } from '@/lib/pharmacyApi';
import { count, startOfMonthIso, todayIso } from '@/lib/format';
import { useLoadEffect } from '@/lib/useLoadEffect';
import { permissionHelp } from '@/lib/permissionHelp';
import { PermissionNote } from '@/components/PermissionNote';
import { Field, FormGrid, SelectBox, buttonClass, inputClass, smallButtonClass } from '@/components/ui/form';
import { TALLY_LEDGER_FIELDS } from '@/lib/tallyLedgerMap';

function saveText(name: string, text: string, type: string) {
  const blob = new Blob([text], { type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

/**
 * Tally hand-off.
 *
 * The vouchers are built by the backend from the same figures the books hold,
 * so nothing is re-derived here — this screen chooses the period and the
 * granularity, and names the ledgers the accountant actually uses.
 */
export default function TallyExporter() {
  const { activeBranch, currentUser, gstProfile, hasAccess } = useRBAC();
  const toast = useToast();
  // The file carries purchase vouchers and write-off values, so the API gives
  // it to the books or cost readers - not to every tax-report reader.
  const canExport = hasAccess('CAN_VIEW_ACCOUNTING') || hasAccess('CAN_VIEW_COSTS');
  // Reading the mapping comes with the export; changing it takes stock.
  const canSaveMap = hasAccess('CAN_MANAGE_STOCK');
  const saveMapHelp = permissionHelp('change the Tally ledger names', currentUser?.role, [
    'tenant:pharmacy.inventory:stock',
  ]);

  const [dateFrom, setDateFrom] = useState(startOfMonthIso());
  const [dateTo, setDateTo] = useState(todayIso());
  const [mode, setMode] = useState<'summary' | 'invoice'>('summary');
  // Defaults to the legal name on the GST profile until the accountant types
  // a different one - derived rather than copied in by an effect, so a profile
  // that loads late still fills the field.
  const [companyOverride, setCompanyOverride] = useState<string | null>(null);
  const companyName = companyOverride ?? gstProfile.legalName ?? '';
  const setCompanyName = (value: string) => setCompanyOverride(value);

  const [map, setMap] = useState<TallyLedgerMap | null>(null);
  const [showConfig, setShowConfig] = useState(false);
  const [isSavingMap, setIsSavingMap] = useState(false);

  const [preview, setPreview] = useState<TallyExport | null>(null);
  const [isExporting, setIsExporting] = useState(false);

  const loadMap = useCallback(async () => {
    if (!canExport) return;
    setMap(await financeApi.tallyLedgerMap());
  }, [canExport]);

  useLoadEffect(loadMap, [loadMap]);

  const runExport = async () => {
    setIsExporting(true);
    try {
      const result = await financeApi.tallyExport({
        dateFrom,
        dateTo,
        mode,
        ...(companyName.trim() ? { companyName: companyName.trim() } : {}),
        ...(activeBranch.branchId ? { branchId: activeBranch.branchId } : {}),
      });
      setPreview(result);
      if (!result || result.voucherCount === 0) {
        toast.info('No vouchers in that period.');
      } else {
        toast.success(`${result.voucherCount} voucher(s) ready.`);
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Export failed.');
    } finally {
      setIsExporting(false);
    }
  };

  const saveMap = async () => {
    if (!map) return;
    setIsSavingMap(true);
    const saved = await toast.run(() => financeApi.updateTallyLedgerMap(map), {
      success: 'Ledger mapping saved.',
      failure: 'Could not save the mapping.',
    });
    setIsSavingMap(false);
    if (saved) setMap(saved);
  };

  if (!canExport) {
    return (
      <div className="glass-panel p-8 rounded-2xl border border-border bg-card text-center space-y-2">
        <Lock className="w-10 h-10 mx-auto text-muted-foreground" />
        <h2 className="text-foreground font-bold">Tally export is not part of your role</h2>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="glass-panel p-5 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-4 border border-primary/30">
        <div>
          <h1 className="text-xl font-bold text-foreground flex items-center gap-2">
            <FileCode className="w-5 h-5 text-primary-emphasis" /> Tally voucher export
          </h1>
          <p className="text-xs text-muted-foreground mt-1">
            Sales, credit notes, purchases, receipts and write-offs as Tally Prime XML — no manual
            re-entry.
          </p>
        </div>

        <button
          onClick={() => setShowConfig(!showConfig)}
          className={buttonClass.secondary}
        >
          <Settings className="w-4 h-4" /> Ledger mapping
        </button>
      </div>

      <div className="glass-panel p-5 rounded-2xl border border-border space-y-4 bg-card">
        <FormGrid columns={4}>
          <Field label="From">
            <input
              type="date"
              value={dateFrom}
              onChange={(event) => setDateFrom(event.target.value)}
              className={`${inputClass} tabular-nums`}
            />
          </Field>
          <Field label="To">
            <input
              type="date"
              value={dateTo}
              onChange={(event) => setDateTo(event.target.value)}
              className={`${inputClass} tabular-nums`}
            />
          </Field>
          <Field label="Granularity">
            <SelectBox value={mode} onChange={(value) => setMode(value as 'summary' | 'invoice')}>
              <option value="summary">One voucher per day (recommended)</option>
              <option value="invoice">One voucher per invoice</option>
            </SelectBox>
          </Field>
          <Field label="Tally company">
            <input
              value={companyName}
              onChange={(event) => setCompanyName(event.target.value)}
              placeholder="Must match the open company"
              className={inputClass}
            />
          </Field>
        </FormGrid>

        <div className="pt-3 border-t border-border flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-muted-foreground">
            Scope: <strong className="text-primary-emphasis">{activeBranch.name}</strong>
            {preview && (
              <>
                {' '}
                &bull; Ready:{' '}
                <strong className="text-foreground">{count(preview.voucherCount)} vouchers</strong>
              </>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => void runExport()}
              disabled={isExporting}
              className={buttonClass.secondary}
            >
              {isExporting && <Loader2 className="w-4 h-4 animate-spin" />} Build vouchers
            </button>
            <button
              onClick={() =>
                preview &&
                saveText(
                  `tally-vouchers-${dateFrom}-to-${dateTo}.xml`,
                  preview.xml,
                  'application/xml',
                )
              }
              disabled={!preview}
              className={buttonClass.primary}
            >
              <Download className="w-4 h-4" /> Download XML
            </button>
            <button
              onClick={() =>
                preview &&
                saveText(`tally-vouchers-${dateFrom}-to-${dateTo}.csv`, preview.csv, 'text/csv')
              }
              disabled={!preview}
              className={buttonClass.secondary}
            >
              CSV
            </button>
          </div>
        </div>

        {preview && Object.keys(preview.totals ?? {}).length > 0 && (
          <div className="grid grid-cols-2 md:grid-cols-4 gap-2 text-xs pt-3 border-t border-border">
            {Object.entries(preview.totals).map(([label, value]) => (
              <div key={label} className="p-3 bg-background rounded-xl border border-border">
                <div className="text-[11px] text-muted-foreground font-bold">{tallyTotalLabel(label)}</div>
                {/* Document counts, not rupees: the API counts what went into the vouchers. */}
                <div className="tabular-nums font-black text-foreground mt-0.5">{count(value)}</div>
              </div>
            ))}
          </div>
        )}
      </div>

      {showConfig && map && (
        <div className="glass-panel p-5 rounded-2xl border border-border bg-card space-y-5">
          <div className="flex items-center justify-between">
            <h3 className="font-bold text-foreground text-sm flex items-center gap-2">
              <Settings className="w-4 h-4 text-primary-emphasis" /> Ledger names as they appear in Tally
            </h3>
            <button
              onClick={() => void saveMap()}
              disabled={isSavingMap || !canSaveMap}
              title={canSaveMap ? undefined : saveMapHelp}
              className={smallButtonClass.primary}
            >
              {canSaveMap ? <Save className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}{' '}
              {isSavingMap ? 'Saving…' : 'Save mapping'}
            </button>
          </div>

          {!canSaveMap && <PermissionNote>{saveMapHelp}</PermissionNote>}

          <div>
            <div className="mb-3 text-[13px] font-semibold text-muted-foreground">
              Sales ledger by GST rate
            </div>
            <FormGrid columns={2}>
              {Object.entries(map.salesByRate).map(([rate, ledger]) => (
                <Field key={rate} label={`${rate}%`}>
                  <input
                    value={ledger}
                    onChange={(event) =>
                      setMap({
                        ...map,
                        salesByRate: { ...map.salesByRate, [rate]: event.target.value },
                      })
                    }
                    className={inputClass}
                  />
                </Field>
              ))}
            </FormGrid>
          </div>

          <div>
            <div className="mb-3 text-[13px] font-semibold text-muted-foreground">Other ledgers</div>
            <FormGrid columns={2}>
              {TALLY_LEDGER_FIELDS.map(({ key, label, hint }) => (
                <Field key={key} label={label} hint={hint}>
                  <input
                    value={map[key] ?? ''}
                    onChange={(event) => setMap({ ...map, [key]: event.target.value })}
                    className={inputClass}
                  />
                </Field>
              ))}
            </FormGrid>
          </div>
        </div>
      )}
    </div>
  );
}

const TALLY_TOTAL_LABELS: Record<string, string> = {
  invoices: 'Sale invoices',
  creditNotes: 'Credit notes',
  purchases: 'Purchase bills',
  debitNotes: 'Debit notes',
  receipts: 'Receipts',
  payments: 'Payments',
  writeOffs: 'Write-offs',
};

/** "creditNotes" as a person would read it. */
function tallyTotalLabel(key: string): string {
  return (
    TALLY_TOTAL_LABELS[key] ??
    key.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, (c) => c.toUpperCase())
  );
}
