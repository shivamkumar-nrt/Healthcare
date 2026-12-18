"use client";

import { useRef, useState, type KeyboardEvent } from "react";
import { Reorder, useDragControls } from "motion/react";
import { GripVertical, Pencil, Search, Sparkles, Trash2 } from "lucide-react";
import { Input } from "@/components/ui/input";
import { describeMedicineStock } from "./prescription-stock.helpers";
import { SuggestInput } from "./SuggestInput";
import type { DosingField, DosingFill } from "./medicine-dosing.helpers";
import type { DosingHint } from "./use-medicine-dosing-suggestions";
import {
  doseSuggestions,
  durationSuggestions,
  FREQUENCY_OPTIONS,
  frequencySuggestions,
  instructionSuggestions,
  medicineFormBadge,
  startFromSuggestions,
  timingSuggestions,
  type SuggestOption,
} from "./prescription-table.options";
import { SearchBarDropdown } from "./SearchBarDropdown";

export interface PrescriptionTableRow {
  id: string;
  medication: string;
  dosage: string;
  frequency: string;
  duration: string;
  instructions: string;
  timing?: string;
  startFrom?: string;
  type?: string;
  medicineId?: string;
  /** What a dosing suggestion filled in, per field; not saved. */
  dosingFill?: DosingFill;
}

export type PrescriptionTableField =
  | "medication"
  | "dosage"
  | "frequency"
  | "timing"
  | "duration"
  | "startFrom"
  | "instructions";

export interface PrescriptionTableMedicine {
  id: string;
  name: string;
  genericName?: string;
  strength?: string;
  strengths?: string[];
  type?: string;
  stockQty?: number | null;
  status?: string | null;
}

/** Medicine | dose | frequency | timing | duration | start | instructions | delete */
const GRID =
  "grid grid-cols-[minmax(220px,2.2fr)_minmax(120px,1fr)_minmax(130px,1.1fr)_minmax(130px,1fr)_minmax(110px,0.9fr)_minmax(100px,0.9fr)_minmax(170px,1.7fr)_40px]";

const HEADERS: Array<[string, string]> = [
  ["Medicine", "Generic"],
  ["Dose", "e.g. 1 tablet"],
  ["Frequency", "e.g. 1-0-1"],
  ["Timing", "e.g. After meal"],
  ["Duration", "e.g. 5 days"],
  ["Start from", "e.g. Day 3"],
  ["Instructions", "if any"],
  ["", ""],
];

const asOptions = (values: string[]): SuggestOption[] =>
  values.map((value) => ({ value, label: value }));

const FREQUENCY_LABELS = new Map(
  FREQUENCY_OPTIONS.map((option) => [option.value, option.label]),
);

/** A suggestion's main value and its alternatives, as the top of a cell's list. */
function pinnedOptions(
  hint: DosingHint | undefined,
  field: DosingField,
): SuggestOption[] {
  const suggestion = hint?.suggestion;
  if (!suggestion) return [];
  const alternatives =
    field === "instructions" ? [] : suggestion.alternatives[field];
  const values = [suggestion[field], ...alternatives].filter(
    (value, index, all) => value && all.indexOf(value) === index,
  );
  return values.map((value) => ({
    value,
    label:
      field === "frequency" ? (FREQUENCY_LABELS.get(value) ?? value) : value,
  }));
}

/**
 * The consultation's medicine list as a table: one row per medicine, every
 * field typed into or picked from a list, rows dragged into order, and a
 * search bar under the table that appends the next medicine.
 *
 * The row data and the catalogue search live in the page (they are shared
 * with the AI panel and the save); this only lays them out and reports edits.
 */
export function ManualPrescriptionTable({
  rows,
  findMedicine,
  onUpdate,
  onRemove,
  onReorder,
  query,
  onQueryChange,
  suggestions,
  onPickMedicine,
  onAddByName,
  dosingHints = {},
}: {
  rows: PrescriptionTableRow[];
  /** The catalogue entry a row names, for its generic and form. */
  findMedicine: (row: PrescriptionTableRow) => PrescriptionTableMedicine | null;
  onUpdate: (id: string, field: PrescriptionTableField, value: string) => void;
  onRemove: (id: string) => void;
  onReorder: (rows: PrescriptionTableRow[]) => void;
  query: string;
  onQueryChange: (value: string) => void;
  suggestions: PrescriptionTableMedicine[];
  onPickMedicine: (medicine: PrescriptionTableMedicine) => void;
  /** Enter on a name the catalogue does not have. */
  onAddByName: (name: string) => void;
  /** Dosing suggested for newly added rows, by row id. */
  dosingHints?: Record<string, DosingHint>;
}) {
  return (
    <div className="space-y-3">
      {rows.length > 0 ? (
        <div className="overflow-x-auto rounded-lg border border-gray-200 dark:border-zinc-800">
          <div className="min-w-[1100px]">
            <div
              className={`${GRID} border-b border-gray-200 bg-slate-50 text-[0.6875rem] dark:border-zinc-800 dark:bg-zinc-900/60`}
              role="row"
            >
              {HEADERS.map(([title, hint], index) => (
                <div key={index} className="px-3 py-2" role="columnheader">
                  <p className="font-semibold uppercase tracking-wide text-gray-700 dark:text-zinc-300">
                    {title}
                  </p>
                  {hint ? (
                    <p className="text-gray-400 dark:text-zinc-500">{hint}</p>
                  ) : null}
                </div>
              ))}
            </div>

            <Reorder.Group
              as="div"
              axis="y"
              values={rows}
              onReorder={onReorder}
            >
              {rows.map((row) => (
                <PrescriptionTableRowView
                  key={row.id}
                  row={row}
                  medicine={findMedicine(row)}
                  hint={dosingHints[row.id]}
                  onUpdate={onUpdate}
                  onRemove={onRemove}
                />
              ))}
            </Reorder.Group>
          </div>
        </div>
      ) : null}

      <MedicineSearchBar
        query={query}
        onQueryChange={onQueryChange}
        suggestions={suggestions}
        onPick={onPickMedicine}
        onAddByName={onAddByName}
      />
    </div>
  );
}

function PrescriptionTableRowView({
  row,
  medicine,
  hint,
  onUpdate,
  onRemove,
}: {
  row: PrescriptionTableRow;
  medicine: PrescriptionTableMedicine | null;
  hint?: DosingHint;
  onUpdate: (id: string, field: PrescriptionTableField, value: string) => void;
  onRemove: (id: string) => void;
}) {
  const dragControls = useDragControls();
  const [editingName, setEditingName] = useState(!row.medication.trim());
  const form = medicineFormBadge(row.type || medicine?.type);
  const generic = [
    medicine?.genericName,
    medicine?.strengths?.[0] || medicine?.strength,
  ]
    .filter(Boolean)
    .join(" ");
  const label = row.medication || "medicine";
  // The form, the catalogue's form and the name ("Para 650mg Tablet") all say
  // what it is dosed in; whichever names a form wins.
  const doseForm = [row.type, medicine?.type, row.medication]
    .filter(Boolean)
    .join(" ");
  const set = (field: PrescriptionTableField) => (value: string) =>
    onUpdate(row.id, field, value);
  const fromAi = hint?.source === "ai";
  // What each dosing cell carries from the suggestion: its picks on top of the
  // list, and a mark while the cell still holds the suggested value.
  const suggested = (field: DosingField) => {
    const filled = row.dosingFill?.[field];
    return {
      pinned: pinnedOptions(hint, field),
      pinnedLabel: fromAi ? "AI suggested" : `Usual for ${form || "this form"}`,
      marked: Boolean(filled) && (row[field] ?? "") === filled,
      markedTitle: fromAi
        ? "Suggested by AI - review before saving"
        : "Usual for this form - review before saving",
    };
  };

  return (
    <Reorder.Item
      as="div"
      value={row}
      dragListener={false}
      dragControls={dragControls}
      transition={{ duration: 0.18, ease: "easeInOut" }}
      whileDrag={{
        scale: 1.005,
        zIndex: 30,
        boxShadow: "0 6px 18px rgba(15,23,42,.12)",
      }}
      className={`${GRID} items-center border-b border-gray-100 bg-white last:border-b-0 dark:border-zinc-800 dark:bg-black`}
      role="row"
    >
      {/* Medicine */}
      <div className="flex min-w-0 items-center gap-1.5 px-2 py-2">
        <button
          type="button"
          aria-label={`Drag to reorder ${label}`}
          title="Drag to reorder"
          onPointerDown={(event) => {
            event.preventDefault();
            dragControls.start(event);
          }}
          className="flex h-7 w-5 shrink-0 cursor-grab touch-none items-center justify-center rounded text-gray-300 hover:text-gray-500 active:cursor-grabbing dark:text-zinc-600"
        >
          <GripVertical className="h-4 w-4" />
        </button>
        <div className="min-w-0 flex-1">
          {editingName ? (
            <Input
              autoFocus={!row.medication.trim()}
              value={row.medication}
              onChange={(event) => set("medication")(event.target.value)}
              onBlur={() => row.medication.trim() && setEditingName(false)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && row.medication.trim()) {
                  setEditingName(false);
                }
              }}
              placeholder="Medicine name"
              aria-label="Medicine name"
              className="h-8 text-sm font-semibold"
            />
          ) : (
            <div className="flex min-w-0 items-center gap-1.5">
              <span
                className="truncate text-sm font-bold text-gray-900 dark:text-white"
                title={row.medication}
              >
                {row.medication}
              </span>
              {form ? (
                <span className="shrink-0 rounded border border-gray-300 px-1.5 text-[0.625rem] leading-4 text-gray-600 dark:border-zinc-700 dark:text-zinc-400">
                  {form}
                </span>
              ) : null}
              {hint?.pending ? (
                <span
                  role="status"
                  title="AI is suggesting the dosing"
                  className="flex shrink-0 items-center text-[var(--brand-primary)]"
                >
                  <Sparkles
                    aria-hidden="true"
                    className="h-3 w-3 animate-pulse"
                  />
                  <span className="sr-only">
                    AI is suggesting the dosing for {label}
                  </span>
                </span>
              ) : null}
              <button
                type="button"
                onClick={() => setEditingName(true)}
                aria-label={`Edit name of ${label}`}
                className="ml-auto shrink-0 rounded p-1 text-gray-300 hover:bg-gray-100 hover:text-gray-600 dark:text-zinc-600 dark:hover:bg-zinc-800"
              >
                <Pencil className="h-3 w-3" />
              </button>
            </div>
          )}
          {generic ? (
            <p
              className="mt-0.5 truncate text-[0.6875rem] uppercase tracking-wide text-gray-500 dark:text-zinc-400"
              title={generic}
            >
              {generic}
            </p>
          ) : null}
        </div>
      </div>

      <div className="px-1">
        <SuggestInput
          value={row.dosage}
          onChange={set("dosage")}
          options={(query) => asOptions(doseSuggestions(query, doseForm))}
          placeholder="e.g. 1 tablet"
          label={`Dose of ${label}`}
          maxLength={120}
          {...suggested("dosage")}
        />
      </div>
      <div className="px-1">
        <SuggestInput
          value={row.frequency}
          onChange={set("frequency")}
          options={frequencySuggestions}
          placeholder="e.g. 1-0-1"
          label={`Frequency of ${label}`}
          maxLength={120}
          {...suggested("frequency")}
        />
      </div>
      <div className="px-1">
        <SuggestInput
          value={row.timing ?? ""}
          onChange={set("timing")}
          options={timingSuggestions}
          placeholder="Timing"
          label={`Timing of ${label}`}
          maxLength={60}
          {...suggested("timing")}
        />
      </div>
      <div className="px-1">
        <SuggestInput
          value={row.duration}
          onChange={set("duration")}
          options={durationSuggestions}
          placeholder="e.g. 5 Days"
          label={`Duration of ${label}`}
          maxLength={120}
          {...suggested("duration")}
        />
      </div>
      <div className="px-1">
        <SuggestInput
          value={row.startFrom ?? ""}
          onChange={set("startFrom")}
          options={startFromSuggestions}
          placeholder="Day 1"
          label={`Start of ${label}`}
          maxLength={60}
        />
      </div>
      <div className="px-1">
        <SuggestInput
          value={row.instructions}
          onChange={set("instructions")}
          options={instructionSuggestions}
          placeholder="Instructions"
          label={`Instructions for ${label}`}
          maxLength={500}
          listWidthClass="w-72"
          {...suggested("instructions")}
        />
      </div>

      {/* Delete */}
      <div className="flex justify-center">
        <button
          type="button"
          onClick={() => onRemove(row.id)}
          aria-label={`Remove ${label}`}
          className="rounded p-1.5 text-gray-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/30"
        >
          <Trash2 className="h-4 w-4" />
        </button>
      </div>
    </Reorder.Item>
  );
}

function MedicineSearchBar({
  query,
  onQueryChange,
  suggestions,
  onPick,
  onAddByName,
}: {
  query: string;
  onQueryChange: (value: string) => void;
  suggestions: PrescriptionTableMedicine[];
  onPick: (medicine: PrescriptionTableMedicine) => void;
  onAddByName: (name: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const visible = query.trim() ? suggestions.slice(0, 12) : [];

  const finish = () => {
    onQueryChange("");
    setActive(0);
    inputRef.current?.focus();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown" && visible.length) {
      event.preventDefault();
      setOpen(true);
      setActive((index) => (index + 1) % visible.length);
    } else if (event.key === "ArrowUp" && visible.length) {
      event.preventDefault();
      setActive((index) => (index - 1 + visible.length) % visible.length);
    } else if (event.key === "Enter") {
      event.preventDefault();
      const picked = visible[active];
      if (picked) {
        onPick(picked);
        finish();
      } else if (query.trim()) {
        onAddByName(query.trim());
        finish();
      }
    } else if (event.key === "Escape") {
      setOpen(false);
    }
  };

  return (
    <SearchBarDropdown
      open={open && Boolean(query.trim())}
      onClose={() => setOpen(false)}
      bar={
        <>
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
          <Input
            ref={inputRef}
            value={query}
            onChange={(event) => {
              onQueryChange(event.target.value);
              setActive(0);
              setOpen(true);
            }}
            onFocus={() => setOpen(true)}
            onBlur={() => window.setTimeout(() => setOpen(false), 150)}
            onKeyDown={onKeyDown}
            placeholder="Start typing medicines…"
            aria-label="Search medicines to add"
            role="combobox"
            aria-expanded={open && visible.length > 0}
            aria-controls="rx-table-medicine-options"
            autoComplete="off"
            className="h-10 pl-9 text-sm"
          />
        </>
      }
    >
      <div id="rx-table-medicine-options" role="listbox">
        {visible.map((medicine, index) => {
          const stock = describeMedicineStock(medicine);
          return (
            <button
              key={medicine.id}
              type="button"
              role="option"
              aria-selected={index === active}
              onMouseDown={(event) => event.preventDefault()}
              onMouseEnter={() => setActive(index)}
              onClick={() => {
                onPick(medicine);
                finish();
              }}
              className={`flex w-full items-center gap-2 px-3 py-2 text-left ${
                index === active ? "bg-slate-100 dark:bg-zinc-800" : ""
              }`}
            >
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold text-gray-900 dark:text-white">
                  {medicine.name}
                  {medicine.type ? (
                    <span className="ml-1.5 rounded border border-gray-300 px-1 text-[0.625rem] font-normal text-gray-500 dark:border-zinc-700">
                      {medicineFormBadge(medicine.type)}
                    </span>
                  ) : null}
                </p>
                <p className="truncate text-[0.6875rem] uppercase text-gray-500 dark:text-zinc-400">
                  {[
                    medicine.genericName,
                    medicine.strengths?.[0] || medicine.strength,
                  ]
                    .filter(Boolean)
                    .join(" ")}
                </p>
              </div>
              {stock ? (
                <span
                  className={`shrink-0 rounded px-1.5 py-0.5 text-[0.625rem] font-semibold tabular-nums ${
                    stock.tone === "empty"
                      ? "bg-red-500/10 text-red-600"
                      : stock.tone === "low"
                        ? "bg-amber-500/10 text-amber-700"
                        : "bg-gray-500/10 text-gray-600"
                  }`}
                >
                  <span aria-hidden="true">{stock.label}</span>
                  <span className="sr-only">{stock.srLabel}</span>
                </span>
              ) : null}
            </button>
          );
        })}
        <button
          type="button"
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => {
            onAddByName(query.trim());
            finish();
          }}
          className={`w-full px-3 py-2 text-left text-xs text-gray-500 hover:bg-slate-50 dark:hover:bg-zinc-900 ${
            visible.length
              ? "border-t border-gray-100 dark:border-zinc-800"
              : ""
          }`}
        >
          Add “{query.trim()}” as written
          {visible.length ? "" : " — not in the catalogue"}
        </button>
      </div>
    </SearchBarDropdown>
  );
}
