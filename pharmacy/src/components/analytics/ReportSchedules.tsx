'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import type { ColumnDef } from '@tanstack/react-table';
import {
  CalendarClock,
  History,
  Loader2,
  Mail,
  Pencil,
  Play,
  Plus,
  Trash2,
  Wand2,
} from 'lucide-react';
import { useRBAC } from '@/lib/rbacStore';
import { useToast } from '@/lib/toast';
import { formatDateTime } from '@/lib/format';
import { useLoadEffect } from '@/lib/useLoadEffect';
import { permissionHelp } from '@/lib/permissionHelp';
import {
  reportBuilderApi,
  type ReportRun,
  type ReportSchedule,
  type SavedReport,
  type ScheduleFrequency,
  type ScheduleRangePreset,
} from '@/lib/api/reportBuilderApi';
import {
  FREQUENCY_LABELS,
  RANGE_PRESET_LABELS,
  REPORT_BUILDER_SLUGS,
  RUN_STATUS_TONES,
  WEEKDAYS,
  describeRunReason,
  describeSchedule,
  hourLabel,
  parseRecipients,
} from '@/lib/reportBuilder';
import { describeReadError } from '@/components/analytics/useReport';
import { Panel } from '@/components/analytics/ReportKit';
import { PermissionNote } from '@/components/PermissionNote';
import { DataTable, DataTableToolbar, dateModifiedColumn } from '@/components/ui/DataTable';
import { RowActions } from '@/components/ui/RowActions';
import {
  Field,
  FormGrid,
  Modal,
  Notice,
  Segmented,
  SelectBox,
  Toggle,
  buttonClass,
  smallButtonClass,
  textareaClass,
} from '@/components/ui/form';

const STATUS_CLASSES = {
  success: 'bg-success/15 text-success-emphasis',
  warning: 'bg-warning/15 text-warning-emphasis',
  danger: 'bg-danger/15 text-danger-emphasis',
  muted: 'bg-muted text-muted-foreground',
} as const;

/**
 * Reports & Analytics → Report Scheduler.
 *
 * A saved report emailed as CSV on a timetable. The schedule runs as the
 * person who set it up, with their access checked on every run, so the list
 * shows your own schedules (and everyone's to an accounting reader).
 */
export function ReportSchedules() {
  const { currentUser, hasSlug } = useRBAC();
  const toast = useToast();
  const allowed = REPORT_BUILDER_SLUGS.some((slug) => hasSlug(slug));

  const [schedules, setSchedules] = useState<ReportSchedule[] | null>(null);
  const [reports, setReports] = useState<SavedReport[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<{ schedule: ReportSchedule | null } | null>(null);
  const [history, setHistory] = useState<ReportSchedule | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  const load = useCallback(async () => {
    if (!allowed) return;
    setIsLoading(true);
    try {
      const [schedulePage, reportPage] = await Promise.all([
        reportBuilderApi.listSchedules(),
        reportBuilderApi.listReports(),
      ]);
      setSchedules(schedulePage.data);
      setReports(reportPage.data);
      setError(null);
    } catch (loadError) {
      setError(describeReadError(loadError));
    } finally {
      setIsLoading(false);
    }
  }, [allowed]);

  useLoadEffect(load, [load]);

  const toggleEnabled = useCallback(async (schedule: ReportSchedule) => {
    setBusyId(schedule.id);
    const updated = await toast.run(
      () => reportBuilderApi.updateSchedule(schedule.id, { enabled: !schedule.enabled }),
      {
        success: schedule.enabled ? 'Schedule paused.' : 'Schedule switched on.',
        failure: 'Could not change the schedule.',
      },
    );
    setBusyId(null);
    if (updated) await load();
  }, [toast, load]);

  const runNow = useCallback(async (schedule: ReportSchedule) => {
    if (!window.confirm(`Build "${schedule.reportName ?? 'this report'}" and email it now?`)) return;
    setBusyId(schedule.id);
    const run = await toast.run(() => reportBuilderApi.runScheduleNow(schedule.id), {
      success: (result) =>
        result.status === 'SENT'
          ? `Sent to ${result.recipientCount} recipient(s).`
          : `Run finished: ${result.status.toLowerCase()}. ${describeRunReason(result.failureReason)}`,
      failure: 'Could not run the schedule.',
    });
    setBusyId(null);
    if (run) await load();
  }, [toast, load]);

  const remove = useCallback(async (schedule: ReportSchedule) => {
    if (!window.confirm('Delete this schedule? No more emails will be sent for it.')) return;
    setBusyId(schedule.id);
    const done = await toast.run(() => reportBuilderApi.deleteSchedule(schedule.id).then(() => true), {
      success: 'Schedule deleted.',
      failure: 'Could not delete the schedule.',
    });
    setBusyId(null);
    if (done) await load();
  }, [toast, load]);

  const columns = useMemo<ColumnDef<ReportSchedule>[]>(
    () => [
      {
        id: 'report',
        header: 'Report',
        meta: { className: 'text-xs font-semibold text-foreground' },
        cell: ({ row: { original: schedule } }) => (
          <Link
            href={`/analytics/builder?report=${encodeURIComponent(schedule.reportDefinitionId)}`}
            className="hover:underline"
          >
            {schedule.reportName ?? 'Deleted report'}
          </Link>
        ),
      },
      {
        id: 'when',
        header: 'When',
        meta: { className: 'text-xs text-foreground' },
        cell: ({ row: { original: schedule } }) => describeSchedule(schedule),
      },
      {
        id: 'covers',
        header: 'Covers',
        meta: { className: 'text-xs text-foreground' },
        cell: ({ row: { original: schedule } }) => RANGE_PRESET_LABELS[schedule.rangePreset],
      },
      {
        id: 'recipients',
        header: 'Recipients',
        meta: { className: 'text-xs text-foreground' },
        cell: ({ row: { original: schedule } }) => (
          <span title={schedule.recipients.join(', ')}>
            {schedule.recipients[0]}
            {schedule.recipients.length > 1 && (
              <span className="text-muted-foreground"> +{schedule.recipients.length - 1}</span>
            )}
          </span>
        ),
      },
      {
        id: 'nextRunAt',
        header: 'Next run',
        meta: { className: 'text-xs tabular-nums text-foreground' },
        cell: ({ row: { original: schedule } }) =>
          schedule.enabled ? formatDateTime(schedule.nextRunAt) : 'Paused',
      },
      {
        id: 'lastRunAt',
        header: 'Last run',
        meta: { className: 'text-xs tabular-nums text-foreground' },
        cell: ({ row: { original: schedule } }) => formatDateTime(schedule.lastRunAt, 'Never'),
      },
      {
        id: 'enabled',
        header: 'On',
        meta: { className: 'text-xs' },
        cell: ({ row: { original: schedule } }) => (
          <Toggle
            label={schedule.enabled ? 'On' : 'Off'}
            on={schedule.enabled}
            disabled={!schedule.canEdit || busyId === schedule.id}
            onChange={() => void toggleEnabled(schedule)}
          />
        ),
      },
      dateModifiedColumn<ReportSchedule>((schedule) => schedule.updatedAt, { sortable: true }),
      {
        id: 'actions',
        header: 'Actions',
        meta: { align: 'center' },
        // While a run, pause or delete is in flight the menu gives way to a
        // spinner, as the Run now button used to.
        cell: ({ row: { original: schedule } }) =>
          busyId === schedule.id ? (
            <Loader2 className="mx-auto w-4 h-4 animate-spin text-muted-foreground" aria-label="Working…" />
          ) : (
            <RowActions
              label={`Actions for ${schedule.reportName ?? 'this schedule'}`}
              actions={[
                { label: 'Run now', icon: Play, onSelect: () => void runNow(schedule) },
                { label: 'Run history', icon: History, onSelect: () => setHistory(schedule) },
                {
                  label: 'Edit schedule',
                  icon: Pencil,
                  onSelect: () => setDialog({ schedule }),
                  hidden: !schedule.canEdit,
                },
                {
                  label: 'Delete schedule',
                  icon: Trash2,
                  tone: 'danger',
                  separatorBefore: true,
                  onSelect: () => void remove(schedule),
                  hidden: !schedule.canEdit,
                },
              ]}
            />
          ),
      },
    ],
    [busyId, toggleEnabled, runNow, remove],
  );

  if (!allowed) {
    return (
      <PermissionNote>
        {permissionHelp('schedule pharmacy reports', currentUser?.role, [...REPORT_BUILDER_SLUGS])}
      </PermissionNote>
    );
  }

  return (
    <div className="space-y-5">
      <div className="glass-panel p-4 rounded-2xl border border-border bg-card flex flex-wrap items-center gap-3">
        <span className="p-2 bg-primary rounded-xl text-primary-foreground shadow-lg">
          <CalendarClock className="w-5 h-5" />
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="text-lg font-bold text-foreground">Report schedules</h1>
          <p className="text-xs text-muted-foreground">
            Email a saved report as a CSV every day, week or month. Times are clinic time (IST).
          </p>
        </div>
        <Link href="/analytics/builder" className={smallButtonClass.secondary}>
          <Wand2 className="w-3.5 h-3.5" /> Report builder
        </Link>
      </div>

      <Notice tone="info" icon={Mail}>
        A schedule runs with the access of the person who created it, checked on every run - if they lose access to the
        report, the email stops and the run is marked skipped. Email must be on for &ldquo;Pharmacy Scheduled
        Report&rdquo; in the clinic&rsquo;s notification settings.
      </Notice>

      <Panel
        title="Schedules"
        icon={CalendarClock}
        actions={
          <button
            type="button"
            className={smallButtonClass.primary}
            onClick={() => setDialog({ schedule: null })}
            disabled={reports.length === 0}
            title={reports.length === 0 ? 'Save a report in the builder first' : undefined}
          >
            <Plus className="w-3.5 h-3.5" /> New schedule
          </button>
        }
      >
        <div className="space-y-3">
          <DataTableToolbar onRefresh={() => void load()} isRefreshing={isLoading} />
          <DataTable
            columns={columns}
            data={error ? [] : (schedules ?? [])}
            getRowId={(schedule) => schedule.id}
            loading={!schedules && !error}
            loadingText="Loading schedules…"
            noun="schedules"
            defaultSort={{ id: 'updatedAt', desc: true }}
            persistKey="analytics.schedules"
            emptyState={
              error ? (
                <span className="text-danger-emphasis">{error}</span>
              ) : reports.length === 0 ? (
                <>
                  No saved reports to schedule yet.{' '}
                  <Link href="/analytics/builder" className="text-primary-emphasis underline">
                    Build and save one first.
                  </Link>
                </>
              ) : (
                'No schedules yet. Press New schedule to email a saved report automatically.'
              )
            }
          />
        </div>
      </Panel>

      {dialog && (
        <ScheduleDialog
          schedule={dialog.schedule}
          reports={reports}
          onClose={() => setDialog(null)}
          onSaved={async () => {
            setDialog(null);
            await load();
          }}
        />
      )}
      {history && <RunHistoryDialog schedule={history} onClose={() => setHistory(null)} />}
    </div>
  );
}

function ScheduleDialog({
  schedule,
  reports,
  onClose,
  onSaved,
}: {
  schedule: ReportSchedule | null;
  reports: SavedReport[];
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const toast = useToast();
  const [reportId, setReportId] = useState(schedule?.reportDefinitionId ?? reports[0]?.id ?? '');
  const [frequency, setFrequency] = useState<ScheduleFrequency>(schedule?.frequency ?? 'daily');
  const [hour, setHour] = useState(schedule?.hour ?? 8);
  const [dayOfWeek, setDayOfWeek] = useState(schedule?.dayOfWeek ?? 1);
  const [dayOfMonth, setDayOfMonth] = useState(schedule?.dayOfMonth ?? 1);
  const [rangePreset, setRangePreset] = useState<ScheduleRangePreset>(schedule?.rangePreset ?? 'yesterday');
  const [recipientText, setRecipientText] = useState((schedule?.recipients ?? []).join(', '));
  const [enabled, setEnabled] = useState(schedule?.enabled ?? true);
  const [errors, setErrors] = useState<{ report?: string; recipients?: string }>({});
  const [isSaving, setIsSaving] = useState(false);

  const submit = async () => {
    const { emails, invalid } = parseRecipients(recipientText);
    const next: typeof errors = {};
    if (!schedule && !reportId) next.report = 'Choose a saved report.';
    if (invalid.length) next.recipients = `Not an email address: ${invalid.slice(0, 3).join(', ')}`;
    else if (emails.length === 0) next.recipients = 'Add at least one email address.';
    else if (emails.length > 10) next.recipients = 'At most 10 recipients.';
    setErrors(next);
    if (next.report || next.recipients) return;

    const timing = {
      frequency,
      hour,
      dayOfWeek: frequency === 'weekly' ? dayOfWeek : null,
      dayOfMonth: frequency === 'monthly' ? dayOfMonth : null,
      rangePreset,
      recipients: emails,
      enabled,
    };
    setIsSaving(true);
    const saved = await toast.run(
      () =>
        schedule
          ? reportBuilderApi.updateSchedule(schedule.id, timing)
          : reportBuilderApi.createSchedule({ reportDefinitionId: reportId, ...timing }),
      { success: schedule ? 'Schedule saved.' : 'Schedule created.', failure: 'Could not save the schedule.' },
    );
    setIsSaving(false);
    if (saved) await onSaved();
  };

  return (
    <Modal
      title={schedule ? 'Edit schedule' : 'New schedule'}
      description="The report is built for the period below and emailed as a CSV attachment."
      icon={CalendarClock}
      size="lg"
      onClose={onClose}
      footer={
        <>
          <button type="button" className={buttonClass.ghost} onClick={onClose}>
            Cancel
          </button>
          <button type="button" className={buttonClass.primary} onClick={() => void submit()} disabled={isSaving}>
            {isSaving && <Loader2 className="w-4 h-4 animate-spin" />} Save schedule
          </button>
        </>
      }
    >
      <div className="space-y-5">
        <FormGrid columns={2}>
          <Field label="Report" required span={2}>
            {schedule ? (
              <p className="text-sm font-semibold text-foreground">{schedule.reportName ?? 'Deleted report'}</p>
            ) : (
              <SelectBox value={reportId} onChange={setReportId} aria-label="Report">
                {reports.map((report) => (
                  <option key={report.id} value={report.id}>
                    {report.name}
                  </option>
                ))}
              </SelectBox>
            )}
            {errors.report && <span className="mt-1.5 block text-xs text-danger-emphasis">{errors.report}</span>}
          </Field>
          <Field label="How often" span={2}>
            <Segmented
              ariaLabel="Frequency"
              value={frequency}
              onChange={setFrequency}
              options={(Object.keys(FREQUENCY_LABELS) as ScheduleFrequency[]).map((value) => ({
                value,
                label: FREQUENCY_LABELS[value],
              }))}
            />
          </Field>
          {frequency === 'weekly' && (
            <Field label="Day of the week">
              <SelectBox value={dayOfWeek} onChange={(value) => setDayOfWeek(Number(value))} aria-label="Day of the week">
                {WEEKDAYS.map((day, index) => (
                  <option key={day} value={index}>
                    {day}
                  </option>
                ))}
              </SelectBox>
            </Field>
          )}
          {frequency === 'monthly' && (
            <Field label="Day of the month" hint="1 to 28, so every month has it.">
              <SelectBox value={dayOfMonth} onChange={(value) => setDayOfMonth(Number(value))} aria-label="Day of the month">
                {Array.from({ length: 28 }, (_, index) => index + 1).map((day) => (
                  <option key={day} value={day}>
                    {day}
                  </option>
                ))}
              </SelectBox>
            </Field>
          )}
          <Field label="Time (IST)">
            <SelectBox value={hour} onChange={(value) => setHour(Number(value))} aria-label="Hour">
              {Array.from({ length: 24 }, (_, index) => index).map((value) => (
                <option key={value} value={value}>
                  {hourLabel(value)}
                </option>
              ))}
            </SelectBox>
          </Field>
          <Field label="Period covered">
            <SelectBox
              value={rangePreset}
              onChange={(value) => setRangePreset(value as ScheduleRangePreset)}
              aria-label="Period covered"
            >
              {(Object.keys(RANGE_PRESET_LABELS) as ScheduleRangePreset[]).map((value) => (
                <option key={value} value={value}>
                  {RANGE_PRESET_LABELS[value]}
                </option>
              ))}
            </SelectBox>
          </Field>
          <Field
            label="Email to"
            required
            span={2}
            hint="Up to 10 addresses, separated by commas or new lines. The attachment carries the report's data - send it only to people who may see it."
          >
            <textarea
              value={recipientText}
              onChange={(event) => {
                setRecipientText(event.target.value);
                setErrors((current) => ({ ...current, recipients: undefined }));
              }}
              className={textareaClass}
              aria-invalid={Boolean(errors.recipients)}
              placeholder="owner@clinic.in, accounts@clinic.in"
            />
            {errors.recipients && (
              <span className="mt-1.5 block text-xs text-danger-emphasis">{errors.recipients}</span>
            )}
          </Field>
        </FormGrid>
        <Toggle label={enabled ? 'Schedule is on' : 'Schedule is paused'} on={enabled} onChange={setEnabled} />
      </div>
    </Modal>
  );
}

function RunHistoryDialog({ schedule, onClose }: { schedule: ReportSchedule; onClose: () => void }) {
  const [runs, setRuns] = useState<ReportRun[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reloads, setReloads] = useState(0);
  const [isRefreshing, setIsRefreshing] = useState(false);

  useEffect(() => {
    let live = true;
    reportBuilderApi
      .listRuns(schedule.id)
      .then((page) => {
        if (!live) return;
        setRuns(page.data);
        setError(null);
      })
      .catch((loadError: unknown) => {
        if (live) setError(describeReadError(loadError));
      })
      .finally(() => {
        if (live) setIsRefreshing(false);
      });
    return () => {
      live = false;
    };
  }, [schedule.id, reloads]);

  const columns = useMemo<ColumnDef<ReportRun>[]>(
    () => [
      {
        id: 'startedAt',
        header: 'Started',
        meta: { className: 'text-xs tabular-nums text-foreground' },
        cell: ({ row: { original: run } }) => formatDateTime(run.startedAt),
      },
      {
        id: 'status',
        header: 'Status',
        meta: { className: 'text-xs' },
        cell: ({ row: { original: run } }) => (
          <span
            className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${STATUS_CLASSES[RUN_STATUS_TONES[run.status]]}`}
          >
            {run.status}
          </span>
        ),
      },
      {
        id: 'rowCount',
        header: 'Rows',
        meta: { align: 'right', className: 'text-xs tabular-nums text-foreground' },
        cell: ({ row: { original: run } }) => run.rowCount,
      },
      {
        id: 'recipientCount',
        header: 'Sent to',
        meta: { align: 'right', className: 'text-xs tabular-nums text-foreground' },
        cell: ({ row: { original: run } }) => run.recipientCount,
      },
      {
        id: 'triggeredBy',
        header: 'Trigger',
        meta: { className: 'text-xs text-foreground' },
        cell: ({ row: { original: run } }) => (run.triggeredBy === 'manual' ? 'Run now' : 'Schedule'),
      },
      {
        id: 'note',
        header: 'Note',
        meta: { className: 'text-xs text-muted-foreground', wrap: true },
        cell: ({ row: { original: run } }) => describeRunReason(run.failureReason),
      },
    ],
    [],
  );

  return (
    <Modal
      title="Run history"
      description={`${schedule.reportName ?? 'Report'} Â· ${describeSchedule(schedule)}`}
      icon={History}
      size="lg"
      onClose={onClose}
    >
      <div className="space-y-3">
        <DataTableToolbar
          onRefresh={() => {
            setIsRefreshing(true);
            setReloads((count) => count + 1);
          }}
          isRefreshing={isRefreshing}
        />
        <DataTable
          columns={columns}
          data={error ? [] : (runs ?? [])}
          getRowId={(run) => run.id}
          loading={!runs && !error}
          loadingText="Loading runsâ€¦"
          noun="runs"
          // A log, not a list of things to act on: nothing to freeze.
          stickyLastColumn={false}
          emptyState={error ? <span className="text-danger-emphasis">{error}</span> : 'No runs yet.'}
        />
      </div>
    </Modal>
  );
}
