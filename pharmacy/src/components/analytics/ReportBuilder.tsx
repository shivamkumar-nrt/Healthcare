'use client';

import React, { useCallback, useMemo, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  AlertTriangle,
  CalendarClock,
  Download,
  FilePlus2,
  FolderOpen,
  Layers,
  ListFilter,
  Loader2,
  Play,
  Plus,
  Save,
  Share2,
  Table2,
  Trash2,
  Wand2,
  X,
} from 'lucide-react';
import { useRBAC } from '@/lib/rbacStore';
import { useToast } from '@/lib/toast';
import { ApiError } from '@/lib/http';
import { daysAgoIso, todayIso } from '@/lib/format';
import { useLoadEffect } from '@/lib/useLoadEffect';
import { permissionHelp } from '@/lib/permissionHelp';
import {
  reportBuilderApi,
  type ReportCatalogue,
  type ReportDatasetDef,
  type ReportFieldDef,
  type ReportFilterOp,
  type ReportResult,
  type ReportVisibility,
  type SavedReport,
} from '@/lib/api/reportBuilderApi';
import {
  AGGREGATE_LABELS,
  OP_LABELS,
  REPORT_BUILDER_SLUGS,
  aggregateKey,
  aggregateLabel,
  draftToSpec,
  emptyDraft,
  newFilterId,
  sortOptions,
  specToDraft,
  type AggregateDraft,
  type BuilderDraft,
  type FilterDraft,
} from '@/lib/reportBuilder';
import { describeReadError } from '@/components/analytics/useReport';
import { Panel, ReportTable, type Column } from '@/components/analytics/ReportKit';
import { PermissionNote } from '@/components/PermissionNote';
import {
  Field,
  FormGrid,
  Modal,
  Notice,
  Segmented,
  SelectBox,
  Toggle,
  buttonClass,
  compactInputClass,
  inputClass,
  smallButtonClass,
} from '@/components/ui/form';

type Row = Record<string, string | number | null>;

interface EditingReport {
  id: string;
  name: string;
  visibility: ReportVisibility;
  canEdit: boolean;
}

function formatCell(value: string | number | null, type: string): React.ReactNode {
  if (value === null || value === '') return <span className="text-muted-foreground">—</span>;
  if (type === 'number' && typeof value === 'number') {
    return value.toLocaleString('en-IN', { maximumFractionDigits: 2 });
  }
  return String(value);
}

function CostTag() {
  return (
    <span className="ml-1 rounded bg-warning/15 px-1 text-[10px] font-bold text-warning-emphasis" title="Purchase cost">
      cost
    </span>
  );
}

/**
 * Reports & Analytics → Custom Report Builder.
 *
 * Pick a dataset, the columns (or a grouping with totals), filters, a sort and
 * a period; preview it; save it private or shared. Everything offered comes
 * from the API's catalogue for this user - datasets their role may read, and
 * cost fields only with cost visibility - and the API re-checks all of it on
 * every run.
 */
export function ReportBuilder() {
  const { currentUser, hasSlug, clinicBranches, activeClinicBranch } = useRBAC();
  const toast = useToast();
  const searchParams = useSearchParams();
  const allowed = REPORT_BUILDER_SLUGS.some((slug) => hasSlug(slug));

  const [catalogue, setCatalogue] = useState<ReportCatalogue | null>(null);
  const [catalogueError, setCatalogueError] = useState<string | null>(null);
  const [draft, setDraft] = useState<BuilderDraft>(() => emptyDraft('', daysAgoIso(30), todayIso()));
  const [editing, setEditing] = useState<EditingReport | null>(null);
  const [result, setResult] = useState<{ title: string; data: ReportResult } | null>(null);
  const [runError, setRunError] = useState<string | null>(null);
  const [isRunning, setIsRunning] = useState(false);
  const [saved, setSaved] = useState<SavedReport[] | null>(null);
  const [savedError, setSavedError] = useState<string | null>(null);
  const [saveDialog, setSaveDialog] = useState<'new' | null>(null);
  const [aggregateDraft, setAggregateDraft] = useState<AggregateDraft>({ field: '*', fn: 'count' });

  const dataset: ReportDatasetDef | undefined = catalogue?.datasets.find((entry) => entry.key === draft.dataset);
  const limits = catalogue?.limits;
  const fieldByKey = useMemo(
    () => new Map((dataset?.fields ?? []).map((field) => [field.key, field])),
    [dataset],
  );

  /** Loads a saved report into the editor; keeps the dates on screen. */
  const applySaved = useCallback((report: SavedReport, datasets: readonly ReportDatasetDef[]): boolean => {
    const target = datasets.find((entry) => entry.key === report.dataset);
    if (!target) return false;
    setDraft((current) => ({
      ...specToDraft(report.spec, target),
      dateFrom: current.dateFrom,
      dateTo: current.dateTo,
    }));
    setEditing({ id: report.id, name: report.name, visibility: report.visibility, canEdit: report.canEdit });
    setResult(null);
    setRunError(null);
    return true;
  }, []);

  const loadSaved = useCallback(async () => {
    try {
      const page = await reportBuilderApi.listReports();
      setSaved(page.data);
      setSavedError(null);
      return page.data;
    } catch (error) {
      setSavedError(describeReadError(error));
      return null;
    }
  }, []);

  // `?report=<id>` opens a saved report (the schedules screen links here).
  const requestedReport = searchParams.get('report');

  const loadAll = useCallback(async () => {
    if (!allowed) return;
    const [data, reports] = await Promise.all([
      reportBuilderApi.catalogue().catch((error: unknown) => {
        setCatalogueError(describeReadError(error));
        return null;
      }),
      loadSaved(),
    ]);
    if (!data) return;
    setCatalogue(data);
    setCatalogueError(null);
    const requested = requestedReport ? reports?.find((entry) => entry.id === requestedReport) : undefined;
    if (requested && applySaved(requested, data.datasets)) return;
    setDraft((current) =>
      current.dataset || !data.datasets.length ? current : { ...current, dataset: data.datasets[0].key },
    );
  }, [allowed, applySaved, loadSaved, requestedReport]);

  useLoadEffect(loadAll, [loadAll]);

  const openSaved = (report: SavedReport) => {
    if (!applySaved(report, catalogue?.datasets ?? [])) {
      toast.error('This report uses data your role can no longer read.');
    }
  };

  if (!allowed) {
    return (
      <PermissionNote>
        {permissionHelp('use the custom report builder', currentUser?.role, [...REPORT_BUILDER_SLUGS])}
      </PermissionNote>
    );
  }

  const update = (patch: Partial<BuilderDraft>) => setDraft((current) => ({ ...current, ...patch }));

  const changeDataset = (key: string) => {
    setDraft((current) => ({ ...emptyDraft(key, current.dateFrom, current.dateTo), limit: current.limit }));
    setEditing(null);
    setResult(null);
    setRunError(null);
  };

  const toggleColumn = (key: string) =>
    setDraft((current) => {
      if (current.columns.includes(key)) {
        return { ...current, columns: current.columns.filter((entry) => entry !== key) };
      }
      if (limits && current.columns.length >= limits.maxColumns) return current;
      return { ...current, columns: [...current.columns, key] };
    });

  const toggleGroupBy = (key: string) =>
    setDraft((current) => {
      if (current.groupBy.includes(key)) {
        return { ...current, groupBy: current.groupBy.filter((entry) => entry !== key) };
      }
      if (limits && current.groupBy.length >= limits.maxGroupBy) return current;
      return { ...current, groupBy: [...current.groupBy, key] };
    });

  const addAggregate = () =>
    setDraft((current) => {
      const key = aggregateKey(aggregateDraft);
      if (current.aggregates.some((entry) => aggregateKey(entry) === key)) return current;
      if (limits && current.aggregates.length >= limits.maxAggregates) return current;
      return { ...current, aggregates: [...current.aggregates, { ...aggregateDraft }] };
    });

  const addFilter = () => {
    const first = dataset?.fields[0];
    if (!first) return;
    setDraft((current) => ({
      ...current,
      filters: [
        ...current.filters,
        { id: newFilterId(), field: first.key, op: first.filterOps[0], value: '', value2: '', values: [] },
      ],
    }));
  };

  const updateFilter = (id: string, patch: Partial<FilterDraft>) =>
    setDraft((current) => ({
      ...current,
      filters: current.filters.map((filter) => (filter.id === id ? { ...filter, ...patch } : filter)),
    }));

  const buildSpec = () => {
    if (!dataset || !limits) return null;
    const parsed = draftToSpec(draft, dataset, limits);
    if (!parsed.ok) {
      setRunError(parsed.error);
      return null;
    }
    return parsed.value;
  };

  const preview = async () => {
    const spec = buildSpec();
    if (!spec) return;
    setIsRunning(true);
    setRunError(null);
    try {
      const data = await reportBuilderApi.preview(spec);
      setResult({ title: editing?.name ?? dataset?.label ?? 'Preview', data });
    } catch (error) {
      setResult(null);
      setRunError(error instanceof ApiError ? error.message : describeReadError(error));
    } finally {
      setIsRunning(false);
    }
  };

  const saveChanges = async () => {
    if (!editing) return;
    const spec = buildSpec();
    if (!spec) return;
    const updated = await toast.run(() => reportBuilderApi.updateReport(editing.id, { spec }), {
      success: `Saved "${editing.name}".`,
      failure: 'Could not save the report.',
    });
    if (updated) await loadSaved();
  };

  const runSaved = async (report: SavedReport) => {
    setIsRunning(true);
    setRunError(null);
    try {
      const data = await reportBuilderApi.runReport(report.id, { dateFrom: draft.dateFrom, dateTo: draft.dateTo });
      setResult({ title: report.name, data });
    } catch (error) {
      setResult(null);
      setRunError(error instanceof ApiError ? error.message : describeReadError(error));
    } finally {
      setIsRunning(false);
    }
  };

  const exportSaved = async (report: SavedReport) => {
    await toast.run(
      () =>
        reportBuilderApi.exportReport(
          report.id,
          { dateFrom: draft.dateFrom, dateTo: draft.dateTo },
          `${report.name}.csv`,
        ),
      { success: (fileName) => `Downloaded ${fileName}.`, failure: 'Could not export the report.' },
    );
  };

  const deleteSaved = async (report: SavedReport) => {
    if (!window.confirm(`Delete "${report.name}"? Its email schedules are deleted with it.`)) return;
    // The API answers a delete with `data: null`, so map success to `true`
    // to tell it apart from `toast.run`'s null-on-failure.
    const done = await toast.run(() => reportBuilderApi.deleteReport(report.id).then(() => true), {
      success: `Deleted "${report.name}".`,
      failure: 'Could not delete the report.',
    });
    if (done) {
      if (editing?.id === report.id) setEditing(null);
      await loadSaved();
    }
  };

  const tableColumns: Column<Row>[] = (result?.data.columns ?? []).map((column) => ({
    key: column.key,
    label: column.label,
    align: column.type === 'number' ? 'right' : 'left',
    sortValue: (row) => row[column.key] ?? null,
    render: (row) => formatCell(row[column.key] ?? null, column.type),
  }));

  const groupableFields = (dataset?.fields ?? []).filter((field) => field.groupable);
  const aggregateField = aggregateDraft.field === '*' ? undefined : fieldByKey.get(aggregateDraft.field);
  const aggregateFns = aggregateDraft.field === '*' ? (['count'] as const) : (aggregateField?.aggregates ?? []);
  const sorts = dataset ? sortOptions(draft, dataset) : [];

  return (
    <div className="space-y-5">
      <div className="glass-panel p-4 rounded-2xl border border-border bg-card flex flex-wrap items-center gap-3">
        <span className="p-2 bg-primary rounded-xl text-primary-foreground shadow-lg">
          <Wand2 className="w-5 h-5" />
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="text-lg font-bold text-foreground">Custom report builder</h1>
          <p className="text-xs text-muted-foreground">
            Choose the data, columns, filters and totals; preview it; save it for yourself or share it with the team.
          </p>
        </div>
        <Link href="/analytics/schedules" className={smallButtonClass.secondary}>
          <CalendarClock className="w-3.5 h-3.5" /> Report schedules
        </Link>
      </div>

      {catalogueError && (
        <Notice tone="danger">{catalogueError}</Notice>
      )}
      {catalogue && catalogue.datasets.length === 0 && (
        <Notice tone="warning">
          Your role cannot read any of the report datasets. Sales, purchase, stock and payment data each need their own
          permission.
        </Notice>
      )}

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="space-y-5 min-w-0">
          {dataset && limits && (
            <Panel
              title={editing ? `Editing "${editing.name}"` : 'New report'}
              icon={Table2}
              hint={dataset.description}
              actions={
                editing && (
                  <button
                    type="button"
                    className={smallButtonClass.secondary}
                    onClick={() => {
                      setEditing(null);
                      setDraft(emptyDraft(draft.dataset, draft.dateFrom, draft.dateTo));
                      setResult(null);
                    }}
                  >
                    <FilePlus2 className="w-3.5 h-3.5" /> New report
                  </button>
                )
              }
            >
              <FormGrid columns={4}>
                <Field label="Data" span={2}>
                  <SelectBox value={draft.dataset} onChange={changeDataset} aria-label="Dataset">
                    {catalogue?.datasets.map((entry) => (
                      <option key={entry.key} value={entry.key}>
                        {entry.label}
                      </option>
                    ))}
                  </SelectBox>
                </Field>
                <Field
                  label="From"
                  hint={dataset.dateFieldLabel ? `Filters on ${dataset.dateFieldLabel.toLowerCase()}` : 'Snapshot as of now; not date-filtered'}
                >
                  <input
                    type="date"
                    value={draft.dateFrom}
                    max={draft.dateTo || undefined}
                    onChange={(event) => update({ dateFrom: event.target.value })}
                    className={`${inputClass} tabular-nums`}
                  />
                </Field>
                <Field label="To" hint={`At most ${limits.maxRangeDays} days`}>
                  <input
                    type="date"
                    value={draft.dateTo}
                    onChange={(event) => update({ dateTo: event.target.value })}
                    className={`${inputClass} tabular-nums`}
                  />
                </Field>
                {dataset.branchScoped && clinicBranches.length > 1 && (
                  <Field label="Branch" span={2}>
                    <SelectBox value={draft.branchId} onChange={(value) => update({ branchId: value })} aria-label="Branch">
                      <option value="">
                        {activeClinicBranch ? `${activeClinicBranch.name} (current)` : 'Current branch'}
                      </option>
                      {clinicBranches
                        .filter((branch) => branch.id !== activeClinicBranch?.id)
                        .map((branch) => (
                          <option key={branch.id} value={branch.id}>
                            {branch.name}
                          </option>
                        ))}
                    </SelectBox>
                  </Field>
                )}
                {!dataset.branchScoped && (
                  <div className="sm:col-span-2 self-end">
                    <Notice tone="muted">Clinic-wide data: purchasing is not recorded per branch.</Notice>
                  </div>
                )}
              </FormGrid>

              <div className="space-y-2 pt-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[13px] font-semibold text-foreground flex items-center gap-1.5">
                    <Layers className="w-4 h-4 text-primary-emphasis" /> Layout
                  </span>
                  <div className="w-72">
                    <Segmented
                      ariaLabel="Report layout"
                      value={draft.mode}
                      onChange={(mode) => update({ mode, sortKey: '' })}
                      options={[
                        { value: 'detail', label: 'Rows' },
                        { value: 'grouped', label: 'Grouped totals' },
                      ]}
                    />
                  </div>
                </div>

                {draft.mode === 'detail' ? (
                  <div>
                    <p className="text-[11px] text-muted-foreground mb-2">
                      Columns, in the order picked ({draft.columns.length}/{limits.maxColumns}).
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {dataset.fields.map((field) => (
                        <Toggle
                          key={field.key}
                          on={draft.columns.includes(field.key)}
                          onChange={() => toggleColumn(field.key)}
                          label={
                            <>
                              {field.label}
                              {field.sensitivity === 'cost' && <CostTag />}
                            </>
                          }
                        />
                      ))}
                    </div>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div>
                      <p className="text-[11px] text-muted-foreground mb-2">
                        Group by ({draft.groupBy.length}/{limits.maxGroupBy}).
                      </p>
                      <div className="flex flex-wrap gap-2">
                        {groupableFields.map((field) => (
                          <Toggle
                            key={field.key}
                            on={draft.groupBy.includes(field.key)}
                            onChange={() => toggleGroupBy(field.key)}
                            label={field.label}
                          />
                        ))}
                      </div>
                    </div>
                    <div>
                      <p className="text-[11px] text-muted-foreground mb-2">
                        Totals ({draft.aggregates.length}/{limits.maxAggregates}).
                      </p>
                      <div className="flex flex-wrap items-center gap-2">
                        <div className="w-56">
                          <SelectBox
                            compact
                            aria-label="Total of"
                            value={aggregateDraft.field}
                            onChange={(value) => {
                              const field = fieldByKey.get(value);
                              setAggregateDraft({
                                field: value,
                                fn: value === '*' ? 'count' : (field?.aggregates[0] ?? 'countDistinct'),
                              });
                            }}
                          >
                            <option value="*">Rows</option>
                            {dataset.fields
                              .filter((field) => field.aggregates.length > 0)
                              .map((field) => (
                                <option key={field.key} value={field.key}>
                                  {field.label}
                                  {field.sensitivity === 'cost' ? ' (cost)' : ''}
                                </option>
                              ))}
                          </SelectBox>
                        </div>
                        <div className="w-40">
                          <SelectBox
                            compact
                            aria-label="Total function"
                            value={aggregateDraft.fn}
                            onChange={(value) =>
                              setAggregateDraft((current) => ({ ...current, fn: value as AggregateDraft['fn'] }))
                            }
                          >
                            {aggregateFns.map((fn) => (
                              <option key={fn} value={fn}>
                                {AGGREGATE_LABELS[fn]}
                              </option>
                            ))}
                          </SelectBox>
                        </div>
                        <button type="button" className={smallButtonClass.secondary} onClick={addAggregate}>
                          <Plus className="w-3.5 h-3.5" /> Add total
                        </button>
                      </div>
                      {draft.aggregates.length > 0 && (
                        <div className="flex flex-wrap gap-2 mt-2">
                          {draft.aggregates.map((entry) => (
                            <span
                              key={aggregateKey(entry)}
                              className="inline-flex items-center gap-1.5 rounded-full border border-primary/40 bg-primary/10 px-3 py-1 text-[12px] text-primary"
                            >
                              {aggregateLabel(entry, dataset.fields)}
                              <button
                                type="button"
                                aria-label={`Remove ${aggregateLabel(entry, dataset.fields)}`}
                                onClick={() =>
                                  update({
                                    aggregates: draft.aggregates.filter(
                                      (other) => aggregateKey(other) !== aggregateKey(entry),
                                    ),
                                  })
                                }
                              >
                                <X className="w-3 h-3" />
                              </button>
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>

              <div className="space-y-2 pt-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[13px] font-semibold text-foreground flex items-center gap-1.5">
                    <ListFilter className="w-4 h-4 text-primary-emphasis" /> Filters
                  </span>
                  <button
                    type="button"
                    className={smallButtonClass.secondary}
                    onClick={addFilter}
                    disabled={draft.filters.length >= limits.maxFilters}
                  >
                    <Plus className="w-3.5 h-3.5" /> Add filter
                  </button>
                </div>
                {draft.filters.length === 0 && (
                  <p className="text-[11px] text-muted-foreground">
                    No filters - every row in the period{dataset.branchScoped ? ' and branch' : ''} is included.
                  </p>
                )}
                {draft.filters.map((filter) => (
                  <FilterRow
                    key={filter.id}
                    filter={filter}
                    fields={dataset.fields}
                    onChange={(patch) => updateFilter(filter.id, patch)}
                    onRemove={() => update({ filters: draft.filters.filter((entry) => entry.id !== filter.id) })}
                  />
                ))}
              </div>

              <div className="flex flex-wrap items-end gap-3 pt-2">
                <div className="w-56">
                  <Field label="Sort by">
                    <SelectBox compact value={draft.sortKey} onChange={(value) => update({ sortKey: value })} aria-label="Sort by">
                      <option value="">Default</option>
                      {sorts.map((option) => (
                        <option key={option.key} value={option.key}>
                          {option.label}
                        </option>
                      ))}
                    </SelectBox>
                  </Field>
                </div>
                <div className="w-40">
                  <Field label="Order">
                    <SelectBox
                      compact
                      value={draft.sortDir}
                      onChange={(value) => update({ sortDir: value === 'asc' ? 'asc' : 'desc' })}
                      aria-label="Sort order"
                    >
                      <option value="desc">Largest / latest first</option>
                      <option value="asc">Smallest / earliest first</option>
                    </SelectBox>
                  </Field>
                </div>
                <div className="w-32">
                  <Field label="Rows on screen">
                    <SelectBox
                      compact
                      value={draft.limit}
                      onChange={(value) => update({ limit: Number(value) })}
                      aria-label="Row limit"
                    >
                      {[50, 200, 500, limits.maxScreenRows].map((value) => (
                        <option key={value} value={value}>
                          {value}
                        </option>
                      ))}
                    </SelectBox>
                  </Field>
                </div>
                <div className="ml-auto flex flex-wrap items-center gap-2">
                  {editing?.canEdit && (
                    <button type="button" className={buttonClass.secondary} onClick={() => void saveChanges()}>
                      <Save className="w-4 h-4" /> Save changes
                    </button>
                  )}
                  <button
                    type="button"
                    className={buttonClass.secondary}
                    onClick={() => {
                      if (buildSpec()) setSaveDialog('new');
                    }}
                  >
                    <Save className="w-4 h-4" /> {editing ? 'Save as new' : 'Save'}
                  </button>
                  <button type="button" className={buttonClass.primary} onClick={() => void preview()} disabled={isRunning}>
                    {isRunning ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />} Preview
                  </button>
                </div>
              </div>
              {runError && (
                <p role="alert" className="text-danger-emphasis flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4" /> {runError}
                </p>
              )}
            </Panel>
          )}

          {!catalogue && !catalogueError && (
            <p className="py-6 text-center text-xs text-muted-foreground flex items-center justify-center gap-2">
              <Loader2 className="w-4 h-4 animate-spin" /> Loading report datasets…
            </p>
          )}

          {result && (
            <Panel
              title={result.title}
              icon={Table2}
              hint={`${result.data.period.from} to ${result.data.period.to} · ${result.data.rowCount} row(s)`}
            >
              {result.data.truncated && (
                <Notice tone="warning">
                  Showing the first {result.data.limit} rows; more matched. Narrow the filters, or save the report and
                  export it as CSV (up to {limits?.maxExportRows.toLocaleString('en-IN') ?? '50,000'} rows).
                </Notice>
              )}
              <ReportTable
                rows={result.data.rows}
                columns={tableColumns}
                rowKey={(_row, index) => String(index)}
                noun="rows"
                csvName={result.title}
                period={result.data.period}
                emptyText="Nothing matched this report in the period."
              />
            </Panel>
          )}
        </div>

        <Panel title="Saved reports" icon={FolderOpen} hint="Yours, and those shared with the team.">
          {savedError && <p className="text-danger-emphasis">{savedError}</p>}
          {!saved && !savedError && (
            <p className="text-muted-foreground flex items-center gap-2">
              <Loader2 className="w-4 h-4 animate-spin" /> Loading…
            </p>
          )}
          {saved && saved.length === 0 && (
            <p className="text-muted-foreground">No saved reports yet. Build one and press Save.</p>
          )}
          <ul className="space-y-2">
            {saved?.map((report) => {
              const label = catalogue?.datasets.find((entry) => entry.key === report.dataset)?.label ?? report.dataset;
              return (
                <li
                  key={report.id}
                  className={`rounded-xl border p-2.5 space-y-1.5 ${
                    editing?.id === report.id ? 'border-primary/50 bg-primary/5' : 'border-border'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-semibold text-foreground truncate">{report.name}</div>
                      <div className="text-[11px] text-muted-foreground truncate">{label}</div>
                    </div>
                    {report.visibility === 'shared' && (
                      <span className="shrink-0 inline-flex items-center gap-1 text-[10px] font-bold text-info-emphasis">
                        <Share2 className="w-3 h-3" /> Shared
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <button type="button" className={smallButtonClass.secondary} onClick={() => openSaved(report)}>
                      Open
                    </button>
                    <button
                      type="button"
                      className={smallButtonClass.secondary}
                      onClick={() => void runSaved(report)}
                      disabled={isRunning}
                      title="Run for the dates above"
                    >
                      <Play className="w-3.5 h-3.5" /> Run
                    </button>
                    <button
                      type="button"
                      className={smallButtonClass.secondary}
                      onClick={() => void exportSaved(report)}
                      title="CSV for the dates above"
                    >
                      <Download className="w-3.5 h-3.5" /> CSV
                    </button>
                    {report.canEdit && (
                      <button
                        type="button"
                        className={smallButtonClass.secondary}
                        onClick={() => void deleteSaved(report)}
                        aria-label={`Delete ${report.name}`}
                      >
                        <Trash2 className="w-3.5 h-3.5 text-danger-emphasis" />
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </Panel>
      </div>

      {saveDialog && dataset && limits && (
        <SaveReportDialog
          initialName={editing ? `${editing.name} (copy)` : ''}
          onClose={() => setSaveDialog(null)}
          onSave={async (name, visibility) => {
            const parsed = draftToSpec(draft, dataset, limits);
            if (!parsed.ok) {
              toast.error(parsed.error);
              return false;
            }
            const created = await toast.run(
              () => reportBuilderApi.createReport({ name, visibility, spec: parsed.value }),
              { success: `Saved "${name}".`, failure: 'Could not save the report.' },
            );
            if (!created) return false;
            setEditing({ id: created.id, name: created.name, visibility: created.visibility, canEdit: true });
            await loadSaved();
            return true;
          }}
        />
      )}
    </div>
  );
}

function FilterRow({
  filter,
  fields,
  onChange,
  onRemove,
}: {
  filter: FilterDraft;
  fields: readonly ReportFieldDef[];
  onChange: (patch: Partial<FilterDraft>) => void;
  onRemove: () => void;
}) {
  const field = fields.find((entry) => entry.key === filter.field);
  const inputType = field?.type === 'number' ? 'number' : field?.type === 'date' ? 'date' : 'text';
  const noValue = filter.op === 'isNull' || filter.op === 'notNull';

  return (
    <div className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-background p-2">
      <div className="w-52">
        <SelectBox
          compact
          aria-label="Filter field"
          value={filter.field}
          onChange={(value) => {
            const next = fields.find((entry) => entry.key === value);
            onChange({ field: value, op: next?.filterOps[0] ?? 'eq', value: '', value2: '', values: [] });
          }}
        >
          {fields.map((entry) => (
            <option key={entry.key} value={entry.key}>
              {entry.label}
              {entry.sensitivity === 'cost' ? ' (cost)' : ''}
            </option>
          ))}
        </SelectBox>
      </div>
      <div className="w-36">
        <SelectBox
          compact
          aria-label="Filter operator"
          value={filter.op}
          onChange={(value) => onChange({ op: value as ReportFilterOp })}
        >
          {(field?.filterOps ?? []).map((op) => (
            <option key={op} value={op}>
              {OP_LABELS[op]}
            </option>
          ))}
        </SelectBox>
      </div>

      {!noValue && field?.type === 'enum' && (filter.op === 'in' || filter.op === 'notIn') && (
        <div className="flex flex-wrap gap-1.5">
          {(field.enumValues ?? []).map((value) => (
            <Toggle
              key={value}
              label={value}
              on={filter.values.includes(value)}
              onChange={(on) =>
                onChange({
                  values: on ? [...filter.values, value] : filter.values.filter((entry) => entry !== value),
                })
              }
            />
          ))}
        </div>
      )}
      {!noValue && field?.type === 'enum' && filter.op !== 'in' && filter.op !== 'notIn' && (
        <div className="w-44">
          <SelectBox compact aria-label="Filter value" value={filter.value} onChange={(value) => onChange({ value })}>
            <option value="">Choose…</option>
            {(field.enumValues ?? []).map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </SelectBox>
        </div>
      )}
      {!noValue && field && field.type !== 'enum' && (
        <>
          <div className="w-44">
            <input
              type={inputType}
              aria-label="Filter value"
              value={filter.value}
              maxLength={200}
              placeholder={filter.op === 'in' || filter.op === 'notIn' ? 'Comma separated' : undefined}
              onChange={(event) => onChange({ value: event.target.value })}
              className={`${compactInputClass} tabular-nums`}
            />
          </div>
          {filter.op === 'between' && (
            <>
              <span className="text-muted-foreground">and</span>
              <div className="w-44">
                <input
                  type={inputType}
                  aria-label="Filter upper value"
                  value={filter.value2}
                  onChange={(event) => onChange({ value2: event.target.value })}
                  className={`${compactInputClass} tabular-nums`}
                />
              </div>
            </>
          )}
        </>
      )}
      <button
        type="button"
        onClick={onRemove}
        aria-label="Remove filter"
        className="ml-auto flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
      >
        <X className="w-4 h-4" />
      </button>
    </div>
  );
}

function SaveReportDialog({
  initialName,
  onClose,
  onSave,
}: {
  initialName: string;
  onClose: () => void;
  onSave: (name: string, visibility: ReportVisibility) => Promise<boolean>;
}) {
  const [name, setName] = useState(initialName);
  const [visibility, setVisibility] = useState<ReportVisibility>('private');
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const submit = async () => {
    const trimmed = name.trim();
    if (!trimmed) {
      setError('Give the report a name.');
      return;
    }
    if (trimmed.length > 120) {
      setError('Keep the name to 120 characters.');
      return;
    }
    setIsSaving(true);
    const done = await onSave(trimmed, visibility);
    setIsSaving(false);
    if (done) onClose();
  };

  return (
    <Modal
      title="Save report"
      description="Saved reports keep their columns, filters and grouping; the dates are chosen each time you run them."
      icon={Save}
      size="sm"
      onClose={onClose}
      footer={
        <>
          <button type="button" className={buttonClass.ghost} onClick={onClose}>
            Cancel
          </button>
          <button type="button" className={buttonClass.primary} onClick={() => void submit()} disabled={isSaving}>
            {isSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />} Save
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Name" required>
          <input
            value={name}
            maxLength={120}
            autoFocus
            onChange={(event) => {
              setName(event.target.value);
              setError(null);
            }}
            className={inputClass}
            aria-invalid={Boolean(error)}
          />
          {error && <span className="mt-1.5 block text-xs text-danger-emphasis">{error}</span>}
        </Field>
        <Field label="Who can see it">
          <Segmented
            ariaLabel="Visibility"
            value={visibility}
            onChange={setVisibility}
            options={[
              { value: 'private', label: 'Only me' },
              { value: 'shared', label: 'Shared with the team' },
            ]}
          />
        </Field>
        {visibility === 'shared' && (
          <Notice tone="info">
            Anyone who can open reports sees it. Each person still only sees the data their own role allows.
          </Notice>
        )}
      </div>
    </Modal>
  );
}
