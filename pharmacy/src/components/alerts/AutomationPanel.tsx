'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { ArrowUpRight, Bot, Clock, Loader2, RotateCcw, Save } from 'lucide-react';
import {
  AUTOMATIONS,
  DEFAULT_JOB_HOURS,
  automationEnabled,
  buildAlertSettingsPatch,
  describeLastRun,
  formatJobHour,
  validateAlertSettings,
  type AlertSettings,
  type AutomationDefinition,
  type JobRun,
  type ThresholdField,
} from '@/lib/alertAutomation';
import { automationApi } from '@/lib/api/automationApi';
import { permissionHelp } from '@/lib/permissionHelp';
import { useToast } from '@/lib/toast';
import { PermissionNote } from '@/components/PermissionNote';
import { Panel, PanelBody } from '@/components/analytics/ReportKit';
import { useReport } from '@/components/analytics/useReport';
import { Notice, Toggle, compactInputClass, smallButtonClass } from '@/components/ui/form';

/** The PATCH pos/settings grant: whoever may change the counter settings. */
export const AUTOMATION_EDIT_SLUG = 'tenant:pharmacy.dispensing:issue';
/** GET pharmacy/jobs/runs accepts any one of these. */
export const AUTOMATION_RUN_SLUGS = [
  'tenant:pharmacy.dispensing:issue',
  'tenant:pharmacy.inventory:stock',
  'tenant:pharmacy.accounting:read',
] as const;

const RUN_TONES = {
  success: 'text-success-emphasis',
  danger: 'text-danger-emphasis',
  muted: 'text-muted-foreground',
} as const;

function ThresholdInput({
  label,
  suffix,
  value,
  error,
  disabled,
  step,
  onChange,
}: {
  label: string;
  suffix: string;
  value: number;
  error?: string;
  disabled: boolean;
  step?: string;
  onChange: (next: number) => void;
}) {
  return (
    <label className="block text-[11px] text-muted-foreground">
      <span className="block mb-1 font-semibold">{label}</span>
      <span className="flex items-center gap-1.5">
        <input
          type="number"
          inputMode="decimal"
          step={step ?? '1'}
          value={Number.isFinite(value) ? value : ''}
          disabled={disabled}
          aria-invalid={Boolean(error)}
          onChange={(event) => onChange(event.target.value === '' ? Number.NaN : Number(event.target.value))}
          className={`${compactInputClass} w-24 tabular-nums ${error ? 'border-danger' : ''}`}
        />
        <span>{suffix}</span>
      </span>
      {error && <span className="block mt-1 text-danger-emphasis">{error}</span>}
    </label>
  );
}

/**
 * The Automation tab: every scheduled job, when it runs, whether it is on,
 * its thresholds, and what it did last. Editable for whoever may change the
 * counter settings; everyone else sees it read-only.
 */
export function AutomationPanel({
  canReadSettings,
  canReadRuns,
  canEdit,
  refreshKey,
  roleName,
}: {
  canReadSettings: boolean;
  canReadRuns: boolean;
  canEdit: boolean;
  refreshKey: number;
  roleName: string | null | undefined;
}) {
  const toast = useToast();
  const key = String(refreshKey);
  const settings = useReport(canReadSettings, () => automationApi.alertSettings(), key);
  const runs = useReport(canReadRuns, () => automationApi.jobRuns(), key);

  // Local edits are tied to the read they started from: a refresh brings a
  // new answer, and edits made against the old one are dropped with it.
  const [local, setLocal] = useState<{
    source: AlertSettings;
    saved: AlertSettings;
    draft: AlertSettings;
  } | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const base = settings.data;
  const active = local && base && local.source === base ? local : null;
  const saved = active?.saved ?? base;
  const draft = active?.draft ?? base;
  const setDraft = (next: AlertSettings | null) => {
    if (base && saved && next) setLocal({ source: base, saved, draft: next });
  };

  const runByJob = useMemo(() => new Map((runs.data ?? []).map((run) => [run.job, run])), [runs.data]);
  const errors = draft ? validateAlertSettings(draft) : {};
  const patch = saved && draft ? buildAlertSettingsPatch(saved, draft) : null;
  const hasErrors = Object.keys(errors).length > 0;
  const editable = canEdit && canReadSettings;

  const update = <K extends keyof AlertSettings>(section: K, change: Partial<AlertSettings[K]>) => {
    if (draft) setDraft({ ...draft, [section]: { ...draft[section], ...change } });
  };

  const save = async () => {
    if (!patch || hasErrors) return;
    setIsSaving(true);
    const result = await toast.run(() => automationApi.saveAlertSettings(patch), {
      success: 'Automation settings saved.',
      failure: 'Could not save the automation settings.',
      forbidden: permissionHelp('change automation settings', roleName, [AUTOMATION_EDIT_SLUG]),
    });
    setIsSaving(false);
    if (result && base) {
      setLocal({ source: base, saved: result, draft: result });
    }
  };

  const thresholds = (definition: AutomationDefinition, current: AlertSettings): React.ReactNode => {
    const disabled = !editable || isSaving;
    const err = (field: ThresholdField) => errors[field];
    if (definition.settingKey === 'customerDues') {
      return (
        <div className="flex flex-wrap gap-3">
          <ThresholdInput
            label="Owing at least"
            suffix="₹"
            step="0.01"
            value={current.customerDues.minOutstanding}
            error={err('minOutstanding')}
            disabled={disabled}
            onChange={(value) => update('customerDues', { minOutstanding: value })}
          />
          <ThresholdInput
            label="Oldest bill at least"
            suffix="days"
            value={current.customerDues.minAgeDays}
            error={err('minAgeDays')}
            disabled={disabled}
            onChange={(value) => update('customerDues', { minAgeDays: value })}
          />
        </div>
      );
    }
    if (definition.settingKey === 'supplierDues') {
      return (
        <div className="flex flex-wrap items-end gap-3">
          <ThresholdInput
            label="Due within"
            suffix="days"
            value={current.supplierDues.dueWithinDays}
            error={err('dueWithinDays')}
            disabled={disabled}
            onChange={(value) => update('supplierDues', { dueWithinDays: value })}
          />
          <Toggle
            label="Include overdue"
            on={current.supplierDues.includeOverdue}
            disabled={disabled}
            onChange={(next) => update('supplierDues', { includeOverdue: next })}
          />
        </div>
      );
    }
    if (definition.settingKey === 'transitOverdue') {
      return (
        <ThresholdInput
          label="In transit at least"
          suffix="days"
          value={current.transitOverdue.olderThanDays}
          error={err('olderThanDays')}
          disabled={disabled}
          onChange={(value) => update('transitOverdue', { olderThanDays: value })}
        />
      );
    }
    return <span className="text-[11px] text-muted-foreground">—</span>;
  };

  const renderRows = (current: AlertSettings | null) => (
    <div className="divide-y divide-border">
      {AUTOMATIONS.map((definition) => {
        const run: JobRun | undefined = runByJob.get(definition.job);
        const hour = run?.hour ?? DEFAULT_JOB_HOURS[definition.job];
        const enabled = current ? automationEnabled(definition, current) : null;
        const last = describeLastRun(run);
        return (
          <div
            key={definition.id}
            className="py-3 grid grid-cols-1 lg:grid-cols-[minmax(0,2.2fr)_minmax(0,1fr)_minmax(0,1.6fr)_minmax(0,1.4fr)] gap-3 items-start"
          >
            <div className="min-w-0 space-y-1">
              <div className="font-bold text-foreground flex items-center gap-2">
                {definition.label}
                {definition.href && (
                  <Link href={definition.href} className="text-primary-emphasis" aria-label={`Open ${definition.label}`}>
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </Link>
                )}
              </div>
              <p className="text-[11px] text-muted-foreground">{definition.description}</p>
              <p className="text-[11px] text-muted-foreground">To: {definition.audience}</p>
            </div>

            <div className="space-y-2">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-foreground tabular-nums">
                <Clock className="w-3.5 h-3.5 text-muted-foreground" /> Daily {formatJobHour(hour)}
              </span>
              <div>
                {definition.settingKey === null ? (
                  <span className="text-[11px] text-muted-foreground">Always on</span>
                ) : current && enabled !== null ? (
                  <Toggle
                    label={enabled ? 'On' : 'Off'}
                    on={enabled}
                    disabled={!editable || isSaving}
                    onChange={(next) => update(definition.settingKey as keyof AlertSettings, { enabled: next })}
                  />
                ) : (
                  <span className="text-[11px] text-muted-foreground">—</span>
                )}
              </div>
            </div>

            <div>{current ? thresholds(definition, current) : <span className="text-[11px] text-muted-foreground">—</span>}</div>

            <div className="text-[11px] space-y-0.5">
              {canReadRuns ? (
                <>
                  <div className={`font-bold ${RUN_TONES[last.tone]}`}>{last.label}</div>
                  {last.detail && <div className="text-muted-foreground">{last.detail}</div>}
                </>
              ) : (
                <span className="text-muted-foreground">—</span>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );

  const actions = editable ? (
    <>
      <button
        type="button"
        className={smallButtonClass.secondary}
        disabled={!patch || isSaving}
        onClick={() => setDraft(saved)}
      >
        <RotateCcw className="w-3.5 h-3.5" /> Reset
      </button>
      <button
        type="button"
        className={smallButtonClass.primary}
        disabled={!patch || hasErrors || isSaving}
        onClick={save}
      >
        {isSaving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />} Save
      </button>
    </>
  ) : undefined;

  return (
    <div className="space-y-3">
      {!canEdit && canReadSettings && (
        <PermissionNote>{permissionHelp('change automation settings', roleName, [AUTOMATION_EDIT_SLUG])}</PermissionNote>
      )}
      {!canReadSettings && (
        <Notice tone="muted">
          Switches and thresholds are shown to roles that can open the counter settings. The schedule and last runs are
          below.
        </Notice>
      )}
      {runs.error && <Notice tone="warning">Last runs could not be loaded: {runs.error}</Notice>}

      <Panel
        title="Automation"
        icon={Bot}
        hint="What the pharmacy does on its own each day, in clinic time. Alerts reach staff in-app and by email, as the notification settings allow."
        actions={actions}
      >
        {canReadSettings ? (
          <PanelBody state={{ data: draft, error: settings.error, isLoading: settings.isLoading }} loadingText="Loading automation settings…">
            {(current) => renderRows(current)}
          </PanelBody>
        ) : (
          renderRows(null)
        )}
      </Panel>
    </div>
  );
}
