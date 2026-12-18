'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { CheckCircle2, Loader2, Lock, Save, Send, Settings2 } from 'lucide-react';
import { useToast } from '@/lib/toast';
import { count, daysAgoIso, formatDateTime, todayIso } from '@/lib/format';
import { useLoadEffect } from '@/lib/useLoadEffect';
import { usePageState } from '@/lib/usePagination';
import { permissionHelp } from '@/lib/permissionHelp';
import {
  COMM_CHANNEL_LABELS,
  COMM_SLUGS,
  LOG_EVENT_OPTIONS,
  MESSAGE_STATUSES,
  channelHeadline,
  channelStateFor,
  eventLabel,
  providerLabel,
  reasonLabel,
  templatesForChannel,
  testRecipientError,
  type ChannelStatus,
  type CommAccess,
  type MessageLogFilters,
  type MessageLogRow,
  type MessageStatus,
  type MessageSummary,
  type MessageTemplateRow,
  type MessagingChannel,
} from '@/lib/communications';
import { communicationsApi } from '@/lib/api/communicationsApi';
import type { PaginationMeta } from '@/lib/http';
import { DataTable, DataTableFilter, DataTableToolbar } from '@/components/ui/DataTable';
import { PermissionNote } from '@/components/PermissionNote';
import { Field, Notice, SelectBox, inputClass, smallButtonClass, textareaClass, buttonClass } from '@/components/ui/form';

const STATUS_CHIP: Record<MessageStatus, string> = {
  SENT: 'bg-success/15 text-success-emphasis border-success/40',
  SKIPPED: 'bg-warning/15 text-warning-emphasis border-warning/40',
  FAILED: 'bg-danger/15 text-danger-emphasis border-danger/40',
};

const STATUS_LABEL: Record<MessageStatus, string> = {
  SENT: 'Sent',
  SKIPPED: 'Skipped',
  FAILED: 'Failed',
};

const EVENT_OPTIONS = [{ value: '', label: 'Any event' }, ...LOG_EVENT_OPTIONS];

const HEADLINE_TONE = {
  success: 'success',
  warning: 'warning',
  danger: 'danger',
  muted: 'muted',
} as const;

/**
 * One messaging channel: is it working, what did the pharmacy send on it,
 * and in what words.
 *
 * Configuration is not here and not meant to be - providers, tokens and the
 * event matrix live in the EMR's Settings → Notifications, and this screen
 * only ever receives the secret-free status the pharmacy API builds.
 */
export default function ChannelPanel({
  channel,
  access,
  status,
  statusLoading,
  roleName,
  refreshKey,
}: {
  channel: MessagingChannel;
  access: CommAccess;
  status: ChannelStatus | null;
  statusLoading: boolean;
  roleName: string | null | undefined;
  refreshKey: number;
}) {
  return (
    <div className="space-y-5">
      {access.canReadChannels ? (
        <ChannelStatusCard
          channel={channel}
          status={status}
          isLoading={statusLoading}
          canSendTest={access.canSendTest}
          roleName={roleName}
        />
      ) : null}

      {access.canReadLog ? (
        <>
          <MessageLog channel={channel} refreshKey={refreshKey} />
          <ChannelTemplates channel={channel} status={status} canEdit={access.canEditTemplates} />
        </>
      ) : (
        <PermissionNote>
          {permissionHelp(
            `see what the pharmacy sent by ${COMM_CHANNEL_LABELS[channel]}`,
            roleName,
            [COMM_SLUGS.dispensing],
          )}
        </PermissionNote>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Status
// ---------------------------------------------------------------------------

function ChannelStatusCard({
  channel,
  status,
  isLoading,
  canSendTest,
  roleName,
}: {
  channel: MessagingChannel;
  status: ChannelStatus | null;
  isLoading: boolean;
  canSendTest: boolean;
  roleName: string | null | undefined;
}) {
  const state = channelStateFor(status, channel);
  const headline = channelHeadline(status, channel);
  const label = COMM_CHANNEL_LABELS[channel];

  return (
    <div className="glass-panel p-5 rounded-2xl border border-border bg-card space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="font-bold text-foreground text-sm flex items-center gap-2">
            <Settings2 className="w-4 h-4 text-info" /> {label} channel
          </h3>
          <p className="text-xs text-muted-foreground mt-0.5">
            Providers, sender details and which events use this channel are set by an admin in the EMR,
            under Settings → Notifications. This page only reads them.
          </p>
        </div>
        {isLoading && <Loader2 className="w-4 h-4 animate-spin text-primary-emphasis" />}
      </div>

      {!isLoading && <Notice tone={HEADLINE_TONE[headline.tone]}>{headline.text}</Notice>}

      {state && (
        <dl className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
          <StatusFact label="Switched on" value={state.enabled ? 'Yes' : 'No'} good={state.enabled} />
          <StatusFact label="Set up" value={state.configured ? 'Yes' : 'No'} good={state.configured} />
          <StatusFact label="Provider" value={providerLabel(state.provider)} />
          <StatusFact label="Used by pharmacy" value={state.pharmacySends ? 'Yes' : 'No'} good={state.pharmacySends} />
        </dl>
      )}

      {state && state.events.length > 0 && (
        <div>
          <p className="text-[11px] uppercase tracking-wide text-muted-foreground mb-1.5">Pharmacy events on {label}</p>
          <div className="flex flex-wrap gap-1.5">
            {state.events.map((event) => (
              <span
                key={event.eventId}
                className={`px-2 py-0.5 rounded-full border text-[11px] font-medium ${
                  event.on
                    ? 'bg-success/10 text-success-emphasis border-success/30'
                    : 'bg-muted text-muted-foreground border-border'
                }`}
              >
                {eventLabel(event.eventId)} · {event.on ? 'on' : 'off'}
              </span>
            ))}
          </div>
        </div>
      )}

      {canSendTest ? (
        <TestSend channel={channel} disabled={!state?.enabled || !state?.configured} />
      ) : (
        <p className="text-[11px] text-muted-foreground flex items-center gap-1.5">
          <Lock className="w-3 h-3" />
          {permissionHelp(`send a test ${label} message`, roleName, [COMM_SLUGS.settingsUpdate])}
        </p>
      )}
    </div>
  );
}

function StatusFact({ label, value, good }: { label: string; value: string; good?: boolean }) {
  return (
    <div className="rounded-lg border border-border bg-background/40 px-3 py-2">
      <dt className="text-[11px] text-muted-foreground">{label}</dt>
      <dd
        className={`font-bold ${
          good === undefined ? 'text-foreground' : good ? 'text-success-emphasis' : 'text-danger-emphasis'
        }`}
      >
        {value}
      </dd>
    </div>
  );
}

function TestSend({ channel, disabled }: { channel: MessagingChannel; disabled: boolean }) {
  const toast = useToast();
  const [recipient, setRecipient] = useState('');
  const [isSending, setIsSending] = useState(false);
  const error = testRecipientError(channel, recipient);

  const send = async () => {
    if (error) return;
    setIsSending(true);
    await toast.run(() => communicationsApi.sendTest(channel, recipient), {
      success: `Test ${COMM_CHANNEL_LABELS[channel]} message sent.`,
      failure: `The test ${COMM_CHANNEL_LABELS[channel]} message could not be sent.`,
    });
    setIsSending(false);
  };

  return (
    <div className="flex flex-wrap items-end gap-2 pt-1 border-t border-border">
      <div className="w-72 max-w-full pt-3">
        <Field
          label={channel === 'email' ? 'Send a test to (email)' : 'Send a test to (mobile)'}
          hint={error ?? 'Leave blank to send to the clinic’s own sender address.'}
        >
          <input
            value={recipient}
            onChange={(event) => setRecipient(event.target.value)}
            placeholder={channel === 'email' ? 'name@example.com' : '+91 98765 43210'}
            aria-label="Test recipient"
            aria-invalid={Boolean(error)}
            className={inputClass}
          />
        </Field>
      </div>
      <button
        type="button"
        onClick={() => void send()}
        disabled={isSending || Boolean(error) || disabled}
        title={disabled ? 'Switch the channel on and set it up in the EMR first.' : undefined}
        className={`${buttonClass.secondary} mb-6`}
      >
        {isSending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
        Send test
      </button>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Log
// ---------------------------------------------------------------------------

function MessageLog({ channel, refreshKey }: { channel: MessagingChannel; refreshKey: number }) {
  const [filters, setFilters] = useState<MessageLogFilters>(() => ({
    status: '',
    eventId: '',
    dateFrom: daysAgoIso(30),
    dateTo: todayIso(),
  }));
  const resetKey = `${channel}|${filters.status}|${filters.eventId}|${filters.dateFrom}|${filters.dateTo}`;
  const pageState = usePageState(resetKey);
  const [rows, setRows] = useState<MessageLogRow[]>([]);
  const [meta, setMeta] = useState<PaginationMeta | null>(null);
  const [summary, setSummary] = useState<MessageSummary | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const [page, totals] = await Promise.all([
        communicationsApi.log(channel, filters, pageState.page, pageState.pageSize),
        communicationsApi.summary(filters.dateFrom, filters.dateTo).catch(() => null),
      ]);
      setRows(page.data);
      setMeta(page.meta);
      setSummary(totals);
    } catch (error) {
      setRows([]);
      setMeta(null);
      setLoadError(error instanceof Error ? error.message : 'Could not load the message log.');
    } finally {
      setIsLoading(false);
    }
    // refreshKey is a dependency on purpose: the page's Refresh button.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [channel, filters, pageState.page, pageState.pageSize, refreshKey]);

  useLoadEffect(load, [load]);

  const counts = summary?.byChannel.find((row) => row.channel === channel) ?? null;
  const setFilter = <K extends keyof MessageLogFilters>(key: K, value: MessageLogFilters[K]) =>
    setFilters((current) => ({ ...current, [key]: value }));

  const isFiltered =
    filters.status !== '' ||
    filters.eventId !== '' ||
    filters.dateFrom !== daysAgoIso(30) ||
    filters.dateTo !== todayIso();
  const resetFilters = () =>
    setFilters({ status: '', eventId: '', dateFrom: daysAgoIso(30), dateTo: todayIso() });

  const columns = useMemo<ColumnDef<MessageLogRow>[]>(
    () => [
      {
        id: 'createdAt',
        header: 'When',
        meta: { className: 'text-muted-foreground tabular-nums' },
        cell: ({ row: { original: row } }) => formatDateTime(row.createdAt),
      },
      {
        id: 'eventId',
        header: 'Event',
        meta: { className: 'text-foreground' },
        cell: ({ row: { original: row } }) => eventLabel(row.eventId),
      },
      {
        id: 'recipient',
        header: 'Recipient',
        meta: { className: 'text-muted-foreground tabular-nums' },
        cell: ({ row: { original: row } }) => row.recipientMasked ?? '—',
      },
      {
        id: 'status',
        header: 'Outcome',
        cell: ({ row: { original: row } }) => (
          <span
            className={`px-2 py-0.5 rounded-full border text-[11px] font-bold ${
              STATUS_CHIP[row.status] ?? 'bg-muted text-muted-foreground border-border'
            }`}
          >
            {STATUS_LABEL[row.status] ?? row.status}
          </span>
        ),
      },
      {
        id: 'reason',
        header: 'Reason',
        meta: { className: 'text-xs text-muted-foreground' },
        cell: ({ row: { original: row } }) => reasonLabel(row.reason) || '—',
      },
      {
        id: 'triggeredBy',
        header: 'Sent by',
        meta: { className: 'text-xs text-muted-foreground' },
        cell: ({ row: { original: row } }) => (row.triggeredBy === 'scheduler' ? 'Scheduled job' : 'Staff'),
      },
    ],
    [],
  );

  return (
    <div className="bg-card border border-border rounded-xl overflow-hidden">
      <div className="px-4 py-3 border-b border-border flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-bold text-sm text-foreground">Message log</h3>
          <p className="text-[11px] text-muted-foreground">
            Every attempt the pharmacy made on {COMM_CHANNEL_LABELS[channel]}, including the ones that were skipped or
            failed. Recipients are masked and message text is never kept.
          </p>
        </div>
        {counts && (
          <div className="flex items-center gap-1.5 text-[11px] tabular-nums">
            <span className={`px-2 py-0.5 rounded-full border ${STATUS_CHIP.SENT}`}>{count(counts.sent)} sent</span>
            <span className={`px-2 py-0.5 rounded-full border ${STATUS_CHIP.SKIPPED}`}>
              {count(counts.skipped)} skipped
            </span>
            <span className={`px-2 py-0.5 rounded-full border ${STATUS_CHIP.FAILED}`}>
              {count(counts.failed)} failed
            </span>
          </div>
        )}
      </div>

      <div className="px-4 py-3 border-b border-border">
        <DataTableToolbar
          filters={
            <>
              <div className="flex items-center gap-1" role="group" aria-label="Filter by outcome">
                {(['', ...MESSAGE_STATUSES] as const).map((value) => {
                  const active = filters.status === value;
                  return (
                    <button
                      key={value || 'all'}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setFilter('status', value)}
                      className={`inline-flex h-8 items-center px-3 rounded-full border text-xs font-bold transition-colors ${
                        active
                          ? value
                            ? STATUS_CHIP[value]
                            : 'bg-info/15 text-info border-info/40'
                          : 'bg-card text-muted-foreground border-border hover:text-foreground'
                      }`}
                    >
                      {value ? STATUS_LABEL[value] : 'All'}
                    </button>
                  );
                })}
              </div>
              <DataTableFilter
                label="Filter by event"
                value={filters.eventId}
                onChange={(value) => setFilter('eventId', value)}
                options={EVENT_OPTIONS}
                className="w-full sm:w-44"
              />
              <div className="flex items-center gap-2 text-[13px] text-muted-foreground">
                <input
                  type="date"
                  value={filters.dateFrom}
                  max={filters.dateTo || undefined}
                  onChange={(event) => setFilter('dateFrom', event.target.value)}
                  aria-label="From date"
                  className={`${inputClass} h-9 w-36 text-[13px] tabular-nums`}
                />
                to
                <input
                  type="date"
                  value={filters.dateTo}
                  min={filters.dateFrom || undefined}
                  onChange={(event) => setFilter('dateTo', event.target.value)}
                  aria-label="To date"
                  className={`${inputClass} h-9 w-36 text-[13px] tabular-nums`}
                />
              </div>
            </>
          }
          isFiltered={isFiltered}
          onReset={resetFilters}
          onRefresh={() => void load()}
          isRefreshing={isLoading}
        />
      </div>

      {loadError && (
        <div className="p-4">
          <Notice tone="danger">{loadError}</Notice>
        </div>
      )}

      <DataTable
        columns={columns}
        data={rows}
        getRowId={(row) => row.id}
        loading={isLoading}
        noun="attempts"
        noBorder
        stickyLastColumn={false}
        total={meta?.totalItems ?? rows.length}
        page={pageState.page}
        pageSize={pageState.pageSize}
        onPageChange={pageState.setPage}
        onPageSizeChange={pageState.setPageSize}
        emptyState={
          loadError
            ? 'The message log could not be loaded.'
            : `No ${COMM_CHANNEL_LABELS[channel]} attempts in this period${
                filters.status || filters.eventId ? ' match these filters' : ''
              }.`
        }
      />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Templates
// ---------------------------------------------------------------------------

function ChannelTemplates({
  channel,
  status,
  canEdit,
}: {
  channel: MessagingChannel;
  status: ChannelStatus | null;
  canEdit: boolean;
}) {
  const toast = useToast();
  const [templates, setTemplates] = useState<MessageTemplateRow[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [language, setLanguage] = useState<'en' | 'hi'>('en');
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState({ title: '', body: '' });
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    let active = true;
    void (async () => {
      setIsLoading(true);
      setLoadError(null);
      try {
        const rows = await communicationsApi.templates();
        if (active) setTemplates(rows);
      } catch (error) {
        if (active) setLoadError(error instanceof Error ? error.message : 'Could not load the message wording.');
      } finally {
        if (active) setIsLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const shown = useMemo(
    () => templatesForChannel(templates, channel, status).filter((row) => row.language === language),
    [templates, channel, status, language],
  );

  const startEdit = (templateKey: string) => {
    const row = shown.find((template) => template.templateKey === templateKey);
    setEditing(templateKey);
    setDraft({ title: row?.title ?? '', body: row?.body ?? '' });
  };

  const save = async (templateKey: string) => {
    if (!draft.title.trim()) {
      toast.error('Give the message a title.');
      return;
    }
    setIsSaving(true);
    const saved = await toast.run(
      () =>
        communicationsApi.saveTemplate({
          templateKey,
          language,
          title: draft.title.trim(),
          body: draft.body,
          isActive: true,
        }),
      { success: 'Message wording saved.', failure: 'Could not save the wording.' },
    );
    setIsSaving(false);
    if (saved) {
      setTemplates((current) => [
        ...current.filter((row) => !(row.templateKey === templateKey && row.language === language)),
        { ...saved, isCustom: true },
      ]);
      setEditing(null);
    }
  };

  if (channel === 'sms') {
    return (
      <Notice tone="muted">
        Pharmacy messages go by WhatsApp and email only, so there is no SMS wording to edit here.
      </Notice>
    );
  }

  return (
    <div className="glass-panel p-5 rounded-2xl border border-border bg-card space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-bold text-foreground text-sm">Patient message wording</h3>
          <p className="text-[11px] text-muted-foreground">
            The same wording is used on WhatsApp and email. Placeholders such as {'{{patientName}}'} are filled in when
            the message is sent.
          </p>
        </div>
        <div className="w-32">
          <SelectBox compact value={language} onChange={(value) => setLanguage(value as 'en' | 'hi')} aria-label="Language">
            <option value="en">English</option>
            <option value="hi">हिन्दी</option>
          </SelectBox>
        </div>
      </div>

      {loadError && <Notice tone="danger">{loadError}</Notice>}
      {isLoading ? (
        <p className="text-xs text-muted-foreground flex items-center gap-2">
          <Loader2 className="w-3.5 h-3.5 animate-spin" /> Loading…
        </p>
      ) : shown.length === 0 && !loadError ? (
        <p className="text-xs text-muted-foreground">No wording is available for this channel.</p>
      ) : (
        <div className="divide-y divide-border">
          {shown.map((template) => {
            const isEditing = editing === template.templateKey;
            return (
              <div key={`${template.templateKey}:${template.language}`} className="py-3 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-sm text-foreground">
                      {template.label ?? eventLabel(template.eventId)}
                    </span>
                    <span className="text-[11px] text-muted-foreground">
                      {template.isCustom ? 'Clinic wording' : 'Built-in wording'}
                    </span>
                    {template.eventOn !== null && (
                      <span
                        className={`px-2 py-0.5 rounded-full border text-[11px] ${
                          template.eventOn
                            ? 'bg-success/10 text-success-emphasis border-success/30'
                            : 'bg-muted text-muted-foreground border-border'
                        }`}
                      >
                        {template.eventOn ? `On for ${COMM_CHANNEL_LABELS[channel]}` : `Off for ${COMM_CHANNEL_LABELS[channel]}`}
                      </span>
                    )}
                  </div>
                  {canEdit && !isEditing && (
                    <button type="button" onClick={() => startEdit(template.templateKey)} className={smallButtonClass.secondary}>
                      Edit
                    </button>
                  )}
                </div>

                {isEditing ? (
                  <div className="space-y-2">
                    <Field label="Title" required>
                      <input
                        value={draft.title}
                        onChange={(event) => setDraft({ ...draft, title: event.target.value })}
                        aria-label="Message title"
                        maxLength={200}
                        className={inputClass}
                      />
                    </Field>
                    <Field
                      label="Message"
                      hint={template.placeholders?.length ? `Placeholders: ${template.placeholders.map((p) => `{{${p}}}`).join(', ')}` : undefined}
                    >
                      <textarea
                        value={draft.body}
                        onChange={(event) => setDraft({ ...draft, body: event.target.value })}
                        rows={4}
                        maxLength={4000}
                        aria-label="Message body"
                        className={textareaClass}
                      />
                    </Field>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void save(template.templateKey)}
                        disabled={isSaving || !draft.body.trim()}
                        className={smallButtonClass.primary}
                      >
                        <Save className="w-3.5 h-3.5" /> {isSaving ? 'Saving…' : 'Save'}
                      </button>
                      <button type="button" onClick={() => setEditing(null)} className={smallButtonClass.secondary}>
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="rounded-lg border border-border bg-background/40 px-3 py-2 text-xs space-y-1">
                    <div className="font-bold text-foreground flex items-center gap-1.5">
                      <CheckCircle2 className="w-3 h-3 text-muted-foreground" /> {template.title}
                    </div>
                    <p className="text-muted-foreground whitespace-pre-wrap">{template.body}</p>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
