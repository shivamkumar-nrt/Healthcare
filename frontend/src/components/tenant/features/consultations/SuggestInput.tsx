"use client";

import { useId, useState, type KeyboardEvent } from "react";
import { Sparkles } from "lucide-react";
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverAnchor,
  PopoverContent,
} from "@/components/ui/popover";
import {
  filterSuggestOptions,
  type SuggestOption,
} from "./prescription-table.options";

const CELL_INPUT =
  "h-9 border-transparent bg-transparent px-2 text-sm shadow-none hover:border-gray-200 focus-visible:border-[var(--brand-primary)] focus-visible:ring-1 focus-visible:ring-[var(--brand-primary)]/30 dark:hover:border-zinc-700";

/**
 * A cell that is both a text box and a list: type anything, or pick.
 *
 * Focusing shows the whole list; typing narrows it. What is stored is the
 * option's value ("OD"); the list may show more ("Once daily (OD)"). A value
 * not on the list is kept as typed. The list is drawn in a portal: the table
 * scrolls sideways, and a list inside it would be clipped.
 */
export function SuggestInput({
  value,
  onChange,
  options,
  placeholder,
  label,
  maxLength,
  listWidthClass = "w-56",
  pinned = [],
  pinnedLabel = "Suggested",
  marked = false,
  markedTitle = "Suggested - review before saving",
}: {
  value: string;
  onChange: (value: string) => void;
  /** The suggestions for what has been typed; "" means show the full list. */
  options: (query: string) => SuggestOption[];
  placeholder: string;
  label: string;
  maxLength?: number;
  listWidthClass?: string;
  /** Shown above the usual list under their own heading (the AI's picks). */
  pinned?: SuggestOption[];
  pinnedLabel?: string;
  /** The value was filled in by a suggestion and not yet touched. */
  marked?: boolean;
  markedTitle?: string;
}) {
  const listId = useId();
  const [open, setOpen] = useState(false);
  // Narrow the list only once the doctor types; on focus, show all of it.
  const [typed, setTyped] = useState(false);
  const [active, setActive] = useState(0);
  const query = typed ? value : "";
  const pinnedList = open ? filterSuggestOptions(pinned, query) : [];
  const pinnedValues = new Set(pinnedList.map((option) => option.value));
  const list = [
    ...pinnedList,
    ...(open ? options(query) : []).filter(
      (option) => !pinnedValues.has(option.value),
    ),
  ].slice(0, 30);
  const showList = list.length > 0;

  const choose = (option: SuggestOption) => {
    onChange(option.value);
    setOpen(false);
    setTyped(false);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (!open) setOpen(true);
      else if (showList) setActive((index) => (index + 1) % list.length);
    } else if (event.key === "ArrowUp" && showList) {
      event.preventDefault();
      setActive((index) => (index - 1 + list.length) % list.length);
    } else if (event.key === "Enter" && showList) {
      event.preventDefault();
      choose(list[Math.min(active, list.length - 1)]);
    } else if (event.key === "Escape" && open) {
      event.preventDefault();
      setOpen(false);
    }
  };

  return (
    <Popover open={showList} onOpenChange={(next) => !next && setOpen(false)}>
      <PopoverAnchor asChild>
        <div className="relative">
          <Input
            value={value}
            onChange={(event) => {
              onChange(event.target.value);
              setTyped(true);
              setActive(0);
              setOpen(true);
            }}
            onFocus={() => {
              setTyped(false);
              setActive(0);
              setOpen(true);
            }}
            onClick={() => setOpen(true)}
            onBlur={() => window.setTimeout(() => setOpen(false), 120)}
            onKeyDown={onKeyDown}
            placeholder={placeholder}
            maxLength={maxLength}
            aria-label={label}
            role="combobox"
            aria-expanded={showList}
            aria-controls={listId}
            aria-autocomplete="list"
            autoComplete="off"
            title={marked ? markedTitle : undefined}
            className={`${CELL_INPUT}${marked ? " pr-6" : ""}`}
          />
          {marked ? (
            <Sparkles
              aria-hidden="true"
              className="pointer-events-none absolute right-1.5 top-1/2 h-3 w-3 -translate-y-1/2 text-[var(--brand-primary)] opacity-70"
            />
          ) : null}
        </div>
      </PopoverAnchor>
      <PopoverContent
        align="start"
        sideOffset={4}
        className={`${listWidthClass} max-h-72 overflow-y-auto p-1`}
        // The list never takes focus from the box: typing carries on.
        onOpenAutoFocus={(event) => event.preventDefault()}
        onCloseAutoFocus={(event) => event.preventDefault()}
      >
        <div id={listId} role="listbox" aria-label={label}>
          {list.map((option, index) => (
            <div key={option.value}>
              {index === 0 && pinnedList.length > 0 ? (
                <p
                  aria-hidden="true"
                  className="flex items-center gap-1 px-2.5 pb-1 pt-1.5 text-[0.625rem] font-semibold uppercase tracking-wide text-[var(--brand-primary)]"
                >
                  <Sparkles className="h-3 w-3" />
                  {pinnedLabel}
                </p>
              ) : null}
              {index === pinnedList.length && index > 0 ? (
                <div
                  aria-hidden="true"
                  className="my-1 border-t border-gray-100 dark:border-zinc-800"
                />
              ) : null}
              <button
                type="button"
                role="option"
                aria-selected={index === active}
                onMouseDown={(event) => event.preventDefault()}
                onMouseEnter={() => setActive(index)}
                onClick={() => choose(option)}
                className={`block w-full rounded px-2.5 py-1.5 text-left text-sm ${
                  index === active
                    ? "bg-slate-100 text-gray-900 dark:bg-zinc-800 dark:text-white"
                    : option.value === value
                      ? "font-semibold text-[var(--brand-primary)]"
                      : "text-gray-700 dark:text-zinc-300"
                }`}
              >
                {option.label}
              </button>
            </div>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}
