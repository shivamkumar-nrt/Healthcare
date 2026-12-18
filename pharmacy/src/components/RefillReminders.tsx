'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Calendar, Clock, Loader2, Lock, MessageSquare, Save } from 'lucide-react';
import { useRBAC } from '@/lib/rbacStore';
import { useToast } from '@/lib/toast';
import { complianceApi } from '@/lib/pharmacyApi';
import { apiGetSafe, apiPut } from '@/lib/http';
import { clampDays, count, formatDate, todayIso } from '@/lib/format';
import { useLoadEffect } from '@/lib/useLoadEffect';
import { usePagedRows } from '@/lib/usePagination';
import Pagination from '@/components/Pagination';
import {
  Field,
  SelectBox,
  compactInputClass,
  inputClass,
  smallButtonClass,
  textareaClass,
} from '@/components/ui/form';

const TEMPLATE_KEYS = [
  { key: 'refill_reminder', label: 'Refill reminder' },
  { key: 'course_review', label: 'Course review' },
  { key: 'batch_recall', label: 'Batch recall' },
  { key: 'invoice', label: 'Invoice' },
] as const;

interface RefillRow {
  prescriptionId: string;
  consultationId: string;
  patientId: string | null;
  patientName: string | null;
  medicineId: string;
  medicineName: string | null;
  dispensedOn: string;
  dispensedQty: number;
  runOutDate: string;
  daysUntilRunOut: number;
  interpretation: string;
  refillsAuthorised: number | null;
  refillsUsed: number;
  validUntil: string | null;
  blockedReason?: string;
  requiresReviewAppointment?: boolean;
}

interface RefillWorklist {
  asOf: string;
  remindDaysBefore: number;
  due: RefillRow[];
  blocked: RefillRow[];
}

interface MessageTemplate {
  templateKey: string;
  language: string;
  title: string;
  body: string;
  isActive?: boolean;
  placeholders?: string[];
}

/**
 * Who is running out, and who is running out without a repeat left.
 *
 * The two lists are kept apart on purpose. A patient whose refills are
 * exhausted needs a review appointment, not a reminder to collect medication
 * the doctor has not authorised.
 */
export default function RefillReminders() {
  const { activeBranch, hasAccess } = useRBAC();
  const toast = useToast();
  const canDispense = hasAccess('CAN_CREATE_POS_BILL');

  const [worklist, setWorklist] = useState<RefillWorklist | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [remindDaysBefore, setRemindDaysBefore] = useState(3);
  const [asOf, setAsOf] = useState(todayIso());

  const [templates, setTemplates] = useState<MessageTemplate[]>([]);
  const [templateKey, setTemplateKey] =
    useState<(typeof TEMPLATE_KEYS)[number]['key']>('refill_reminder');
  const [language, setLanguage] = useState<'en' | 'hi'>('en');
  // Unsaved edits, keyed by template and language, so switching between them
  // does not lose what has been typed - and so the stored wording does not
  // have to be copied into state every time the list reloads.
  const [edits, setEdits] = useState<Record<string, { title: string; body: string }>>({});
  const [isSavingTemplate, setIsSavingTemplate] = useState(false);

  const load = useCallback(async () => {
    if (!canDispense) {
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    const data = await complianceApi.refillWorklist({
      remindDaysBefore,
      asOf,
      ...(activeBranch.branchId ? { branchId: activeBranch.branchId } : {}),
    });
    setWorklist((data as unknown as RefillWorklist) ?? null);
    setIsLoading(false);
  }, [canDispense, remindDaysBefore, asOf, activeBranch.branchId]);

  useLoadEffect(load, [load]);

  useEffect(() => {
    if (!canDispense) return;
    void (async () => {
      const data = await apiGetSafe<MessageTemplate[] | { templates?: MessageTemplate[] }>(
        '/pharmacy/message-templates',
        [],
      );
      const rows = Array.isArray(data) ? data : (data?.templates ?? []);
      setTemplates(rows);
    })();
  }, [canDispense]);

  const draftKey = `${templateKey}:${language}`;
  const stored = templates.find(
    (template) => template.templateKey === templateKey && template.language === language,
  );
  const draft = edits[draftKey] ?? { title: stored?.title ?? '', body: stored?.body ?? '' };
  const setDraft = (next: { title: string; body: string }) =>
    setEdits((prev) => ({ ...prev, [draftKey]: next }));

  const saveTemplate = async () => {
    // Checked here because the API's answer to a blank title is "A message
    // cannot be empty", which reads as if the body were the problem.
    if (!draft.title.trim()) {
      toast.error('Give the message a title.');
      return;
    }
    setIsSavingTemplate(true);
    const saved = await toast.run(
      () =>
        apiPut<MessageTemplate>('/pharmacy/message-templates', {
          templateKey,
          language,
          title: draft.title.trim(),
          body: draft.body,
          isActive: true,
        }),
      { success: 'Message wording saved.', failure: 'Could not save the wording.' },
    );
    setIsSavingTemplate(false);
    if (saved) {
      setTemplates((prev) => [
        ...prev.filter(
          (template) =>
            !(template.templateKey === templateKey && template.language === language),
        ),
        saved,
      ]);
      setEdits((prev) => {
        const next = { ...prev };
        delete next[draftKey];
        return next;
      });
    }
  };

  if (!canDispense) {
    return (
      <div className="glass-panel p-8 rounded-2xl border border-border bg-card text-center space-y-2">
        <Lock className="w-10 h-10 mx-auto text-muted-foreground" />
        <h2 className="text-foreground font-bold">Refill reminders are not part of your role</h2>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="glass-panel p-5 rounded-2xl flex flex-col lg:flex-row lg:items-center justify-between gap-4 border border-success/30">
        <div>
          <h1 className="text-xl font-bold text-foreground flex items-center gap-2">
            <MessageSquare className="w-5 h-5 text-success-emphasis" /> Refill worklist
          </h1>
          <p className="text-xs text-muted-foreground mt-1">
            Computed from what was actually dispensed and how it was to be taken — not from a
            reminder somebody remembered to set.
          </p>
        </div>

        <div className="flex items-center gap-2 text-xs">
          <label className="flex items-center gap-1.5 text-[13px] font-normal text-muted-foreground">
            <span>Remind</span>
            <input
              type="number"
              min={0}
              max={60}
              value={remindDaysBefore}
              // Held to the API's 0-60: a larger value was refused, and the
              // refusal showed as an empty list.
              onChange={(event) => setRemindDaysBefore(clampDays(event.target.value, 0, 60, 3))}
              aria-label="Days before run-out"
              className={`${compactInputClass} w-16! text-center tabular-nums`}
            />
            <span>days before</span>
          </label>
          <input
            type="date"
            value={asOf}
            onChange={(event) => setAsOf(event.target.value)}
            aria-label="As of date"
            className={`${compactInputClass} w-auto! tabular-nums`}
          />
          {isLoading && <Loader2 className="w-4 h-4 animate-spin text-primary-emphasis" />}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <RefillList
          title="Due for a refill"
          tone="emerald"
          rows={worklist?.due ?? []}
          isLoading={isLoading}
          empty="Nobody is due in this window."
        />
        <RefillList
          title="Due, but not authorised"
          tone="rose"
          rows={worklist?.blocked ?? []}
          isLoading={isLoading}
          empty="No blocked repeats."
        />
      </div>

      {/* Message wording */}
      <div className="glass-panel p-5 rounded-2xl border border-border space-y-3 bg-card">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-bold text-foreground text-sm">Patient message wording</h3>
          <div className="flex items-center gap-2 text-xs">
            <SelectBox
              compact
              value={templateKey}
              onChange={(value) => setTemplateKey(value as (typeof TEMPLATE_KEYS)[number]['key'])}
              aria-label="Template"
            >
              {TEMPLATE_KEYS.map((template) => (
                <option key={template.key} value={template.key}>
                  {template.label}
                </option>
              ))}
            </SelectBox>
            <SelectBox
              compact
              value={language}
              onChange={(value) => setLanguage(value as 'en' | 'hi')}
              aria-label="Language"
            >
              <option value="en">English</option>
              <option value="hi">हिन्दी</option>
            </SelectBox>
            <button
              onClick={() => void saveTemplate()}
              disabled={isSavingTemplate || !draft.body.trim()}
              className={smallButtonClass.primary}
            >
              <Save className="w-3.5 h-3.5" /> {isSavingTemplate ? 'Saving…' : 'Save'}
            </button>
          </div>
        </div>

        <Field label="Title" required>
          <input
            value={draft.title}
            onChange={(event) => setDraft({ ...draft, title: event.target.value })}
            placeholder="Subject / title"
            aria-label="Message title"
            className={inputClass}
          />
        </Field>
        <Field label="Message">
          <textarea
            value={draft.body}
            onChange={(event) => setDraft({ ...draft, body: event.target.value })}
            rows={4}
            placeholder="Message body — placeholders such as {{patientName}} are filled in when it is sent."
            aria-label="Message body"
            className={`${textareaClass} tabular-nums`}
          />
        </Field>
      </div>
    </div>
  );
}

function RefillList({
  title,
  tone,
  rows,
  isLoading,
  empty,
}: {
  title: string;
  tone: 'emerald' | 'rose';
  rows: RefillRow[];
  isLoading: boolean;
  empty: string;
}) {
  const border = tone === 'emerald' ? 'border-success/30' : 'border-danger/30';
  const accent = tone === 'emerald' ? 'text-success-emphasis' : 'text-danger-emphasis';
  const Icon = tone === 'emerald' ? Clock : AlertTriangle;
  const paged = usePagedRows(rows, null, 10);

  return (
    <div className={`glass-panel rounded-2xl border ${border} bg-card overflow-hidden`}>
      <div className="px-4 py-3 border-b border-border flex items-center justify-between">
        <h3 className={`font-bold text-sm flex items-center gap-2 ${accent}`}>
          <Icon className="w-4 h-4" /> {title}
        </h3>
        <span className="text-xs tabular-nums text-muted-foreground">{count(rows.length)}</span>
      </div>

      {rows.length === 0 ? (
        <p className="py-10 text-center text-xs text-muted-foreground">
          {isLoading ? 'Loading…' : empty}
        </p>
      ) : (
        <div className="divide-y divide-border max-h-96 overflow-y-auto text-xs">
          {paged.pageRows.map((row) => (
            <div key={`${row.prescriptionId}-${row.medicineId}`} className="p-3 space-y-1">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-bold text-foreground truncate">
                    {row.patientName ?? 'Unnamed patient'}
                  </div>
                  <div className="text-foreground truncate">{row.medicineName ?? '—'}</div>
                </div>
                <span
                  className={`px-2 py-0.5 rounded border text-[11px] font-black shrink-0 ${
                    row.daysUntilRunOut <= 0
                      ? 'bg-danger/20 text-danger-emphasis border-danger/40'
                      : 'bg-warning/20 text-warning-emphasis border-warning/40'
                  }`}
                >
                  {row.daysUntilRunOut <= 0
                    ? 'Run out'
                    : `${count(row.daysUntilRunOut)}d left`}
                </span>
              </div>

              <div className="text-[11px] text-muted-foreground tabular-nums flex flex-wrap gap-x-3">
                <span className="flex items-center gap-1">
                  <Calendar className="w-3 h-3" /> runs out {formatDate(row.runOutDate)}
                </span>
                <span>dispensed {formatDate(row.dispensedOn)}</span>
                <span>
                  refills {count(row.refillsUsed)}/
                  {row.refillsAuthorised === null ? '—' : count(row.refillsAuthorised)}
                </span>
              </div>

              {row.blockedReason && (
                <div className="text-[11px] font-bold text-danger-emphasis">
                  {row.blockedReason}
                  {row.requiresReviewAppointment ? ' — book a review appointment.' : ''}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
      <Pagination
        page={paged.page}
        pageSize={paged.pageSize}
        total={paged.total}
        onPageChange={paged.setPage}
        noun="patients"
        variant="compact"
        hideWhenSinglePage
        className="px-4 pb-3 border-t border-border"
      />
    </div>
  );
}
