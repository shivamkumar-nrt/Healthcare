"use client";

import { useEffect, useMemo, useState, type KeyboardEvent } from "react";
import { Reorder, useDragControls } from "motion/react";
import { GripVertical, Loader2, Search, Trash2 } from "lucide-react";
import { Input } from "@/components/ui/input";
import { medicalMastersService } from "@/services/medical-masters.service";
import { SuggestInput } from "./SuggestInput";
import {
  filterSuggestOptions,
  type SuggestOption,
} from "./prescription-table.options";
import {
  parseSymptomEntry,
  symptomName,
  updateSymptomEntry,
} from "./consultation-symptoms.helpers";
import { SearchBarDropdown } from "./SearchBarDropdown";

/** Symptom | location | duration | delete */
const GRID =
  "grid grid-cols-[minmax(200px,1.5fr)_minmax(170px,1fr)_minmax(170px,1fr)_40px]";

export interface SymptomSuggestion {
  name: string;
  description?: string | null;
}

/**
 * The consultation's symptoms as a table: each symptom with where it is and
 * how long it has been there, picked from the clinic's Medical Masters
 * (symptoms, symptom locations, symptom durations) or typed. A search bar
 * under the table adds the next symptom.
 */
export function ConsultationSymptomsTable({
  value,
  onChange,
  query,
  onQueryChange,
  onSearchOpen,
  suggestions,
  isLoading,
  onAdd,
}: {
  value: string[];
  onChange: (next: string[]) => void;
  query: string;
  onQueryChange: (value: string) => void;
  /** Called when the search box opens, so the page loads suggestions. */
  onSearchOpen: () => void;
  suggestions: SymptomSuggestion[];
  isLoading: boolean;
  onAdd: (name: string) => void;
}) {
  const [locations, setLocations] = useState<SuggestOption[]>([]);
  const [durations, setDurations] = useState<SuggestOption[]>([]);

  // The two short lists are fetched once and filtered here as the doctor types.
  useEffect(() => {
    let cancelled = false;
    const load = async (
      endpoint: "symptom-locations" | "symptom-durations",
      set: (options: SuggestOption[]) => void,
    ) => {
      try {
        const items = await medicalMastersService.lookupNamedMaster(endpoint, {
          search: "",
          limit: 100,
        });
        if (!cancelled) {
          set(items.map((item) => ({ value: item.name, label: item.name })));
        }
      } catch {
        // No list: the cells still take typed text.
      }
    };
    void load("symptom-locations", setLocations);
    void load("symptom-durations", setDurations);
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div className="space-y-3">
      {value.length > 0 ? (
        <div className="overflow-x-auto rounded-lg border border-gray-200 dark:border-zinc-800">
          <div className="min-w-[600px]">
            <div
              className={`${GRID} border-b border-gray-200 bg-slate-50 text-[0.6875rem] font-semibold uppercase tracking-wide text-gray-700 dark:border-zinc-800 dark:bg-zinc-900/60 dark:text-zinc-300`}
              role="row"
            >
              <div className="px-3 py-2 pl-9" role="columnheader">
                Symptom
              </div>
              <div className="px-3 py-2" role="columnheader">
                Location
              </div>
              <div className="px-3 py-2" role="columnheader">
                Duration
              </div>
              <div role="columnheader" />
            </div>
            <Reorder.Group
              as="div"
              axis="y"
              values={value}
              onReorder={onChange}
            >
              {value.map((text, index) => (
                <SymptomRow
                  // The name, not the whole text: the text changes as a
                  // location is typed, and a new key would drop the focus.
                  key={symptomName(text).toLowerCase()}
                  text={text}
                  locations={locations}
                  durations={durations}
                  onChange={(field, next) =>
                    onChange(updateSymptomEntry(value, index, field, next))
                  }
                  onRemove={() => onChange(value.filter((_, i) => i !== index))}
                />
              ))}
            </Reorder.Group>
          </div>
        </div>
      ) : null}

      <SymptomSearchBar
        query={query}
        onQueryChange={onQueryChange}
        onOpen={onSearchOpen}
        suggestions={suggestions}
        isLoading={isLoading}
        onAdd={onAdd}
      />
    </div>
  );
}

function SymptomRow({
  text,
  locations,
  durations,
  onChange,
  onRemove,
}: {
  text: string;
  locations: SuggestOption[];
  durations: SuggestOption[];
  onChange: (field: "location" | "duration", value: string) => void;
  onRemove: () => void;
}) {
  const dragControls = useDragControls();
  const entry = useMemo(() => parseSymptomEntry(text), [text]);

  return (
    <Reorder.Item
      as="div"
      value={text}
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
          aria-label={`Drag to reorder ${entry.name}`}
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
          title={entry.name}
        >
          {entry.name}
        </span>
      </div>
      <div className="px-1">
        <SuggestInput
          value={entry.location}
          onChange={(next) => onChange("location", next)}
          options={(search) => filterSuggestOptions(locations, search)}
          placeholder="Location"
          label={`Location of ${entry.name}`}
          maxLength={120}
        />
      </div>
      <div className="px-1">
        <SuggestInput
          value={entry.duration}
          onChange={(next) => onChange("duration", next)}
          options={(search) => filterSuggestOptions(durations, search)}
          placeholder="Duration"
          label={`Duration of ${entry.name}`}
          maxLength={120}
        />
      </div>
      <div className="flex justify-center">
        <button
          type="button"
          onClick={onRemove}
          aria-label={`Remove ${entry.name}`}
          className="rounded p-1.5 text-gray-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/30"
        >
          <Trash2 className="h-4 w-4" />
        </button>
      </div>
    </Reorder.Item>
  );
}

/** "Search symptoms…" — the symptoms master, or a symptom typed as written. */
function SymptomSearchBar({
  query,
  onQueryChange,
  onOpen,
  suggestions,
  isLoading,
  onAdd,
}: {
  query: string;
  onQueryChange: (value: string) => void;
  onOpen: () => void;
  suggestions: SymptomSuggestion[];
  isLoading: boolean;
  onAdd: (name: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const visible = open ? suggestions.slice(0, 12) : [];

  const add = (name: string) => {
    onAdd(name);
    setActive(0);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown" && visible.length) {
      event.preventDefault();
      setActive((index) => (index + 1) % visible.length);
    } else if (event.key === "ArrowUp" && visible.length) {
      event.preventDefault();
      setActive((index) => (index - 1 + visible.length) % visible.length);
    } else if (event.key === "Enter") {
      event.preventDefault();
      const picked = visible[active];
      if (picked) add(picked.name);
      else if (query.trim()) add(query.trim());
    } else if (event.key === "Escape") {
      setOpen(false);
    }
  };

  return (
    <SearchBarDropdown
      open={open && (visible.length > 0 || Boolean(query.trim()) || isLoading)}
      onClose={() => setOpen(false)}
      bar={
        <>
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
          <Input
            value={query}
            onChange={(event) => {
              onQueryChange(event.target.value);
              setActive(0);
              setOpen(true);
              onOpen();
            }}
            onFocus={() => {
              setOpen(true);
              onOpen();
            }}
            onBlur={() => window.setTimeout(() => setOpen(false), 150)}
            onKeyDown={onKeyDown}
            placeholder="Search symptoms…"
            aria-label="Search symptoms to add"
            role="combobox"
            aria-expanded={
              open && (visible.length > 0 || Boolean(query.trim()))
            }
            autoComplete="off"
            className="h-10 pl-9 text-sm"
          />
        </>
      }
    >
      <div role="listbox">
        {isLoading && visible.length === 0 ? (
          <p className="flex items-center gap-2 px-3 py-2 text-xs text-gray-500">
            <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />{" "}
            Searching…
          </p>
        ) : null}
        {visible.map((item, index) => (
          <button
            key={item.name}
            type="button"
            role="option"
            aria-selected={index === active}
            onMouseDown={(event) => event.preventDefault()}
            onMouseEnter={() => setActive(index)}
            onClick={() => add(item.name)}
            className={`block w-full px-3 py-2 text-left text-sm text-gray-900 dark:text-white ${
              index === active ? "bg-slate-100 dark:bg-zinc-800" : ""
            }`}
          >
            {item.name}
          </button>
        ))}
        {query.trim() ? (
          <button
            type="button"
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => add(query.trim())}
            className={`w-full px-3 py-2 text-left text-xs text-gray-500 hover:bg-slate-50 dark:hover:bg-zinc-900 ${
              visible.length
                ? "border-t border-gray-100 dark:border-zinc-800"
                : ""
            }`}
          >
            Add “{query.trim()}” as written
          </button>
        ) : null}
      </div>
    </SearchBarDropdown>
  );
}
