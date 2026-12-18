"use client";

import { useId, useRef, useState, type KeyboardEvent } from "react";
import { Reorder, useDragControls } from "motion/react";
import {
  CalendarDays,
  Check,
  GripVertical,
  Search,
  Trash2,
} from "lucide-react";
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverAnchor,
  PopoverContent,
} from "@/components/ui/popover";
import {
  addAdvisedProcedure,
  filterProcedureOptions,
  formatPlannedDate,
  isAdvised,
  plannedDateSuggestions,
  removeAdvisedProcedure,
  resolvePlannedDate,
  setAdvisedDate,
  setAdvisedInstruction,
  type AdvisedProcedureDraft,
  type AdvisedProcedureOption,
} from "./consultation-advised-procedures.helpers";
import { SearchBarDropdown } from "./SearchBarDropdown";

/** Procedure | date | note | delete */
const GRID =
  "grid grid-cols-[minmax(200px,1.4fr)_minmax(170px,0.9fr)_minmax(200px,2fr)_40px]";

const CELL_INPUT =
  "h-9 border-transparent bg-transparent px-2 text-sm shadow-none hover:border-gray-200 focus-visible:border-[var(--brand-primary)] focus-visible:ring-1 focus-visible:ring-[var(--brand-primary)]/30 dark:hover:border-zinc-700";

/**
 * Procedures advised in this consultation, as a table: the procedure, the day
 * it should be done, and a note — rows dragged into order, and a search bar
 * under the table that adds the next one from the catalogue.
 *
 * Deliberately no doctor, time, room or consent here — this records what
 * should be done and when, not the booked slot. Booking happens on the
 * procedures calendar.
 */
export function ConsultationAdvisedProcedures({
  value,
  onChange,
  options,
  baseDate,
  isLoading = false,
  disabled = false,
}: {
  value: AdvisedProcedureDraft[];
  onChange: (next: AdvisedProcedureDraft[]) => void;
  options: AdvisedProcedureOption[];
  /** The consultation's day (YYYY-MM-DD), which "Tomorrow" counts from. */
  baseDate?: string | null;
  isLoading?: boolean;
  disabled?: boolean;
}) {
  // Reorder needs a stable identity per row; the catalogue id, or the name.
  const keyOf = (item: AdvisedProcedureDraft) =>
    item.procedureId ?? `name:${item.name}`;

  return (
    <div className="space-y-3">
      {value.length > 0 ? (
        <div className="overflow-x-auto rounded-lg border border-gray-200 dark:border-zinc-800">
          <div className="min-w-[640px]">
            <div
              className={`${GRID} border-b border-gray-200 bg-slate-50 text-[0.6875rem] font-semibold uppercase tracking-wide text-gray-700 dark:border-zinc-800 dark:bg-zinc-900/60 dark:text-zinc-300`}
              role="row"
            >
              <div className="px-3 py-2 pl-9" role="columnheader">
                Procedure
              </div>
              <div className="px-3 py-2" role="columnheader">
                Date
              </div>
              <div className="px-3 py-2" role="columnheader">
                Note
              </div>
              <div role="columnheader" />
            </div>
            <Reorder.Group
              as="div"
              axis="y"
              values={value}
              onReorder={(order) => onChange(order)}
            >
              {value.map((item, index) => (
                <AdvisedProcedureRow
                  key={keyOf(item)}
                  item={item}
                  baseDate={baseDate}
                  disabled={disabled}
                  onDate={(date) =>
                    onChange(setAdvisedDate(value, index, date))
                  }
                  onNote={(note) =>
                    onChange(setAdvisedInstruction(value, index, note))
                  }
                  onRemove={() =>
                    onChange(removeAdvisedProcedure(value, index))
                  }
                />
              ))}
            </Reorder.Group>
          </div>
        </div>
      ) : null}

      <ProcedureSearchBar
        value={value}
        options={options}
        isLoading={isLoading}
        disabled={disabled}
        onPick={(option) => onChange(addAdvisedProcedure(value, option))}
      />
    </div>
  );
}

function AdvisedProcedureRow({
  item,
  baseDate,
  disabled,
  onDate,
  onNote,
  onRemove,
}: {
  item: AdvisedProcedureDraft;
  baseDate?: string | null;
  disabled: boolean;
  onDate: (date: string) => void;
  onNote: (note: string) => void;
  onRemove: () => void;
}) {
  const dragControls = useDragControls();

  return (
    <Reorder.Item
      as="div"
      value={item}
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
      <div className="flex min-w-0 items-center gap-1.5 px-2 py-2">
        <button
          type="button"
          aria-label={`Drag to reorder ${item.name}`}
          title="Drag to reorder"
          onPointerDown={(event) => {
            event.preventDefault();
            dragControls.start(event);
          }}
          className="flex h-7 w-5 shrink-0 cursor-grab touch-none items-center justify-center rounded text-gray-300 hover:text-gray-500 active:cursor-grabbing dark:text-zinc-600"
        >
          <GripVertical className="h-4 w-4" />
        </button>
        <span
          className="truncate text-sm font-semibold text-gray-900 dark:text-white"
          title={item.name}
        >
          {item.name}
        </span>
      </div>

      <div className="px-1">
        <PlannedDateInput
          value={item.date}
          baseDate={baseDate}
          disabled={disabled}
          label={`Date for ${item.name}`}
          onChange={onDate}
        />
      </div>

      <div className="px-1">
        <Input
          value={item.instruction}
          onChange={(event) => onNote(event.target.value)}
          disabled={disabled}
          maxLength={2000}
          placeholder="Note"
          aria-label={`Note for ${item.name}`}
          className={CELL_INPUT}
        />
      </div>

      <div className="flex justify-center">
        <button
          type="button"
          onClick={onRemove}
          disabled={disabled}
          aria-label={`Remove ${item.name}`}
          className="rounded p-1.5 text-gray-400 hover:bg-red-50 hover:text-red-600 disabled:opacity-40 dark:hover:bg-red-950/30"
        >
          <Trash2 className="h-4 w-4" />
        </button>
      </div>
    </Reorder.Item>
  );
}

/**
 * The date cell: shows the chosen day ("8th Oct 26"); type "tomorrow",
 * "3" or "after 2 weeks", pick a suggestion, or open the calendar. Whatever is
 * typed is turned into a calendar day counted from the consultation; text that
 * is not a day leaves the date as it was.
 */
function PlannedDateInput({
  value,
  baseDate,
  disabled,
  label,
  onChange,
}: {
  value: string;
  baseDate?: string | null;
  disabled: boolean;
  label: string;
  onChange: (iso: string) => void;
}) {
  const listId = useId();
  const pickerRef = useRef<HTMLInputElement>(null);
  const [text, setText] = useState("");
  const [editing, setEditing] = useState(false);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  // While typing, what was typed; otherwise the stored day, formatted.
  const shown = editing ? text : formatPlannedDate(value);

  const suggestions = open ? plannedDateSuggestions(editing ? text : "") : [];
  const showList = suggestions.length > 0;

  const commit = (raw: string) => {
    if (!raw.trim()) {
      onChange("");
    } else {
      const resolved = resolvePlannedDate(raw, baseDate);
      if (resolved) onChange(resolved);
    }
    setEditing(false);
    setOpen(false);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown" && showList) {
      event.preventDefault();
      setActive((index) => (index + 1) % suggestions.length);
    } else if (event.key === "ArrowUp" && showList) {
      event.preventDefault();
      setActive(
        (index) => (index - 1 + suggestions.length) % suggestions.length,
      );
    } else if (event.key === "Enter") {
      event.preventDefault();
      commit(
        showList && editing
          ? suggestions[Math.min(active, suggestions.length - 1)]
          : text,
      );
    } else if (event.key === "Escape") {
      setOpen(false);
      setEditing(false);
    }
  };

  return (
    <div className="relative flex items-center gap-1">
      <Popover open={showList} onOpenChange={(next) => !next && setOpen(false)}>
        <PopoverAnchor asChild>
          <Input
            value={shown}
            onChange={(event) => {
              setText(event.target.value);
              setEditing(true);
              setActive(0);
              setOpen(true);
            }}
            onFocus={() => {
              setActive(0);
              setOpen(true);
            }}
            onBlur={() =>
              window.setTimeout(() => {
                if (editing) commit(text);
                setOpen(false);
              }, 120)
            }
            onKeyDown={onKeyDown}
            disabled={disabled}
            placeholder="e.g. After 3 Days"
            aria-label={label}
            role="combobox"
            aria-expanded={showList}
            aria-controls={listId}
            autoComplete="off"
            className={`${CELL_INPUT} min-w-0 flex-1`}
          />
        </PopoverAnchor>
        <PopoverContent
          align="start"
          sideOffset={4}
          className="w-52 p-1"
          onOpenAutoFocus={(event) => event.preventDefault()}
          onCloseAutoFocus={(event) => event.preventDefault()}
        >
          <div id={listId} role="listbox" aria-label={label}>
            {suggestions.map((option, index) => (
              <button
                key={option}
                type="button"
                role="option"
                aria-selected={index === active}
                onMouseDown={(event) => event.preventDefault()}
                onMouseEnter={() => setActive(index)}
                onClick={() => commit(option)}
                className={`block w-full rounded px-2.5 py-1.5 text-left text-sm ${
                  index === active
                    ? "bg-slate-100 text-gray-900 dark:bg-zinc-800 dark:text-white"
                    : "text-gray-700 dark:text-zinc-300"
                }`}
              >
                {option}
              </button>
            ))}
          </div>
        </PopoverContent>
      </Popover>
      <button
        type="button"
        disabled={disabled}
        aria-label={`Pick ${label.toLowerCase()} from a calendar`}
        onClick={() => {
          const picker = pickerRef.current;
          if (!picker) return;
          try {
            picker.showPicker();
          } catch {
            picker.focus();
          }
        }}
        className="flex h-8 w-8 shrink-0 items-center justify-center rounded border border-gray-200 text-gray-400 hover:text-gray-600 disabled:opacity-40 dark:border-zinc-700"
      >
        <CalendarDays className="h-4 w-4" />
      </button>
      {/* The browser's own calendar, opened by the button beside the box. */}
      <input
        ref={pickerRef}
        type="date"
        tabIndex={-1}
        aria-hidden="true"
        value={value}
        min={baseDate ?? undefined}
        onChange={(event) => onChange(event.target.value)}
        className="pointer-events-none absolute bottom-0 right-0 h-0 w-0 opacity-0"
      />
    </div>
  );
}

/** "Start typing a procedure…" — adds the next one from the catalogue. */
function ProcedureSearchBar({
  value,
  options,
  isLoading,
  disabled,
  onPick,
}: {
  value: AdvisedProcedureDraft[];
  options: AdvisedProcedureOption[];
  isLoading: boolean;
  disabled: boolean;
  onPick: (option: AdvisedProcedureOption) => void;
}) {
  const listId = useId();
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const visible = open
    ? filterProcedureOptions(options, query).slice(0, 20)
    : [];

  const pick = (option: AdvisedProcedureOption) => {
    if (!isAdvised(value, option)) onPick(option);
    setQuery("");
    setActive(0);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown" && visible.length) {
      event.preventDefault();
      setActive((index) => (index + 1) % visible.length);
    } else if (event.key === "ArrowUp" && visible.length) {
      event.preventDefault();
      setActive((index) => (index - 1 + visible.length) % visible.length);
    } else if (event.key === "Enter" && visible.length) {
      event.preventDefault();
      pick(visible[Math.min(active, visible.length - 1)]);
    } else if (event.key === "Escape") {
      setOpen(false);
    }
  };

  return (
    <SearchBarDropdown
      open={open && !isLoading}
      onClose={() => setOpen(false)}
      bar={
        <>
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
          <Input
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setActive(0);
              setOpen(true);
            }}
            onFocus={() => setOpen(true)}
            onBlur={() => window.setTimeout(() => setOpen(false), 150)}
            onKeyDown={onKeyDown}
            disabled={disabled || isLoading}
            placeholder={
              isLoading ? "Loading procedures…" : "Start typing a procedure…"
            }
            aria-label="Search procedures to add"
            role="combobox"
            aria-expanded={open && visible.length > 0}
            aria-controls={listId}
            autoComplete="off"
            className="h-10 pl-9 text-sm"
          />
        </>
      }
    >
      <div id={listId} role="listbox">
        {visible.length === 0 ? (
          <p className="px-3 py-2 text-xs text-gray-500">
            {options.length === 0
              ? "No procedures in the catalogue you can see."
              : "No procedure matches."}
          </p>
        ) : (
          visible.map((option, index) => {
            const added = isAdvised(value, option);
            return (
              <button
                key={option.id}
                type="button"
                role="option"
                aria-selected={index === active}
                aria-disabled={added}
                onMouseDown={(event) => event.preventDefault()}
                onMouseEnter={() => setActive(index)}
                onClick={() => pick(option)}
                className={`flex w-full items-center gap-2 px-3 py-2 text-left text-sm ${
                  index === active ? "bg-slate-100 dark:bg-zinc-800" : ""
                } ${added ? "text-gray-400" : "text-gray-900 dark:text-white"}`}
              >
                <span className="min-w-0 flex-1 truncate">{option.name}</span>
                {option.code ? (
                  <span className="shrink-0 text-[0.6875rem] text-gray-400">
                    {option.code}
                  </span>
                ) : null}
                {added ? (
                  <span className="flex shrink-0 items-center gap-1 text-[0.6875rem] text-[var(--brand-primary)]">
                    <Check className="h-3 w-3" aria-hidden="true" /> Added
                  </span>
                ) : null}
              </button>
            );
          })
        )}
      </div>
    </SearchBarDropdown>
  );
}
