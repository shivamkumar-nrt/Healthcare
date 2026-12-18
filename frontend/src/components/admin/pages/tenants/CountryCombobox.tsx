"use client";

import { useMemo, useState } from "react";
import { Check, ChevronsUpDown } from "lucide-react";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { countryOptionsWith, filterCountries } from "@/lib/countries";

interface CountryComboboxProps {
  id: string;
  value: string;
  onChange: (value: string) => void;
  invalid?: boolean;
}

// Searchable country picker, same Popover + Command pattern as the other
// pickers in the app, styled to match the form's Select triggers.
export function CountryCombobox({ id, value, onChange, invalid }: CountryComboboxProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const options = useMemo(() => countryOptionsWith(value), [value]);
  const visible = useMemo(() => filterCountries(options, query), [options, query]);
  const listId = `${id}-list`;

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setQuery("");
      }}
    >
      <PopoverTrigger asChild>
        <button
          id={id}
          type="button"
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-invalid={invalid ? true : undefined}
          className="border-input focus-visible:border-primary focus-visible:border-2 data-[state=open]:border-primary data-[state=open]:border-2 aria-invalid:border-destructive dark:bg-zinc-900 dark:hover:bg-zinc-800 flex h-9 w-full items-center justify-between gap-2 rounded-md border bg-input-background px-3 py-1 text-left text-sm whitespace-nowrap outline-none"
        >
          {value ? (
            <span className="min-w-0 truncate">{value}</span>
          ) : (
            <span className="text-muted-foreground">Select a country</span>
          )}
          <ChevronsUpDown className="h-4 w-4 shrink-0 text-muted-foreground opacity-50" />
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-[var(--radix-popover-trigger-width)] p-0" align="start">
        <Command shouldFilter={false}>
          <CommandInput
            value={query}
            onValueChange={setQuery}
            placeholder="Search country"
          />
          <CommandList id={listId}>
            <CommandEmpty>No country found.</CommandEmpty>
            <CommandGroup>
              {visible.map((name) => (
                <CommandItem
                  key={name}
                  value={name}
                  onSelect={() => {
                    onChange(name);
                    setOpen(false);
                    setQuery("");
                  }}
                >
                  <Check
                    className={`h-4 w-4 ${value === name ? "opacity-100" : "opacity-0"}`}
                  />
                  <span className="min-w-0 flex-1 truncate">{name}</span>
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
