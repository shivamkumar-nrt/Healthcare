"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Check, ChevronsUpDown, Loader2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Command,
  CommandEmpty,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";

interface BloodBankSearchPickerProps<T> {
  /** Text shown on the trigger once something is chosen; null when nothing is. */
  selectedLabel: string | null;
  placeholder: string;
  searchPlaceholder?: string;
  emptyText?: string;
  /** Server-side search; called (debounced) each time the popover is open and the text changes. */
  load: (search: string) => Promise<T[]>;
  /** Change this to reload the options when an outside input (for example a request) changes. */
  loadKey?: string;
  getKey: (item: T) => string;
  renderOption: (item: T) => ReactNode;
  isDisabled?: (item: T) => boolean;
  onPick: (item: T) => void;
  onClear?: () => void;
  disabled?: boolean;
  id?: string;
  invalid?: boolean;
}

/** Typeahead popover whose options always come from the server (never filtered in the browser). */
export function BloodBankSearchPicker<T>({
  selectedLabel,
  placeholder,
  searchPlaceholder = "Type to search...",
  emptyText = "Nothing found.",
  load,
  loadKey = "",
  getKey,
  renderOption,
  isDisabled,
  onPick,
  onClear,
  disabled,
  id,
  invalid,
}: BloodBankSearchPickerProps<T>) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [options, setOptions] = useState<T[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const requestId = useRef(0);
  const loadRef = useRef(load);

  useEffect(() => {
    loadRef.current = load;
  });

  useEffect(() => {
    if (!open) return;
    const current = ++requestId.current;
    const timer = window.setTimeout(() => {
      setLoading(true);
      setError(null);
      loadRef
        .current(query)
        .then((rows) => {
          if (current === requestId.current) setOptions(rows);
        })
        .catch((caught: unknown) => {
          if (current !== requestId.current) return;
          setOptions([]);
          setError(caught instanceof Error ? caught.message : "Failed to load options");
        })
        .finally(() => {
          if (current === requestId.current) setLoading(false);
        });
    }, 300);
    return () => window.clearTimeout(timer);
  }, [open, query, loadKey]);

  return (
    <div className="flex items-center gap-2">
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            id={id}
            type="button"
            variant="outline"
            role="combobox"
            aria-expanded={open}
            aria-invalid={invalid}
            disabled={disabled}
            className={`h-9 flex-1 justify-between text-sm font-normal ${
              invalid ? "border-red-500" : ""
            }`}
          >
            <span className="truncate">{selectedLabel ?? placeholder}</span>
            <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
          </Button>
        </PopoverTrigger>
        <PopoverContent
          className="w-[--radix-popover-trigger-width] min-w-[18rem] p-0"
          align="start"
        >
          <Command shouldFilter={false}>
            <CommandInput
              placeholder={searchPlaceholder}
              value={query}
              onValueChange={setQuery}
            />
            <CommandList>
              {loading ? (
                <div className="flex items-center gap-2 px-3 py-4 text-xs text-gray-500">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" /> Searching...
                </div>
              ) : error ? (
                <div className="px-3 py-4 text-xs text-red-600">{error}</div>
              ) : (
                <CommandEmpty>{emptyText}</CommandEmpty>
              )}
              {!loading && !error
                ? options.map((item) => (
                    <CommandItem
                      key={getKey(item)}
                      value={getKey(item)}
                      disabled={isDisabled?.(item)}
                      onSelect={() => {
                        onPick(item);
                        setOpen(false);
                      }}
                    >
                      <Check className="h-4 w-4 opacity-0" />
                      <span className="flex-1 min-w-0">{renderOption(item)}</span>
                    </CommandItem>
                  ))
                : null}
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
      {selectedLabel && onClear ? (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-9 w-9 p-0"
          onClick={onClear}
          disabled={disabled}
          aria-label="Clear selection"
        >
          <X className="h-4 w-4" />
        </Button>
      ) : null}
    </div>
  );
}
