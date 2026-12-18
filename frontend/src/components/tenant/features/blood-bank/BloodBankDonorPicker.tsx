"use client";

import { useEffect, useRef, useState } from "react";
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
import {
  bloodBankDonorsService,
  bloodBankLookupService,
  type BloodBankDonorOption,
} from "@/services/blood-bank-donors.service";
import { BloodGroupBadge } from "./blood-bank-ui";

interface BloodBankDonorPickerProps {
  /** Donor id; empty string means nothing selected. */
  value: string;
  onChange: (donorId: string, donor: BloodBankDonorOption | null) => void;
  disabled?: boolean;
  placeholder?: string;
  /** Shows a clear button while a donor is selected (for filters). */
  clearable?: boolean;
  className?: string;
  id?: string;
}

function donorLabel(donor: Pick<BloodBankDonorOption, "donorNumber" | "fullName">) {
  return `${donor.donorNumber} · ${donor.fullName}`;
}

/** Async typeahead over `blood-bank/donors?search=`; contact numbers are never shown. */
export function BloodBankDonorPicker({
  value,
  onChange,
  disabled,
  placeholder = "Search donor by number or name",
  clearable = false,
  className,
  id,
}: BloodBankDonorPickerProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [options, setOptions] = useState<BloodBankDonorOption[]>([]);
  const [loading, setLoading] = useState(false);
  const [selected, setSelected] = useState<BloodBankDonorOption | null>(null);
  const requestId = useRef(0);

  useEffect(() => {
    if (!open) return;
    const current = ++requestId.current;
    const timer = window.setTimeout(() => {
      setLoading(true);
      bloodBankLookupService
        .searchDonors(query)
        .then((response) => {
          if (current === requestId.current) setOptions(response.data);
        })
        .catch(() => {
          if (current === requestId.current) setOptions([]);
        })
        .finally(() => {
          if (current === requestId.current) setLoading(false);
        });
    }, 300);
    return () => window.clearTimeout(timer);
  }, [open, query]);

  // A preset id (for example from the URL) has no label yet; resolve it once.
  useEffect(() => {
    if (!value) {
      setSelected(null);
      return;
    }
    if (selected?.id === value) return;
    let cancelled = false;
    bloodBankDonorsService
      .get(value)
      .then((donor) => {
        if (!cancelled) setSelected(donor);
      })
      .catch(() => {
        if (!cancelled) setSelected(null);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- resolve on id change only
  }, [value]);

  return (
    <div className="flex items-center gap-1">
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          id={id}
          type="button"
          variant="outline"
          role="combobox"
          aria-expanded={open}
          disabled={disabled}
          className={
            className ?? "h-9 flex-1 min-w-0 justify-between text-sm font-normal"
          }
        >
          <span className="truncate">
            {selected && selected.id === value
              ? donorLabel(selected)
              : value
                ? "Loading donor..."
                : placeholder}
          </span>
          <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        className="w-[--radix-popover-trigger-width] min-w-[18rem] p-0"
        align="start"
      >
        <Command shouldFilter={false}>
          <CommandInput
            placeholder="Type donor number or name..."
            value={query}
            onValueChange={setQuery}
          />
          <CommandList>
            {loading ? (
              <div className="flex items-center gap-2 px-3 py-4 text-xs text-gray-500">
                <Loader2 className="h-3.5 w-3.5 animate-spin" /> Searching...
              </div>
            ) : (
              <CommandEmpty>No donors found.</CommandEmpty>
            )}
            {options.map((donor) => (
              <CommandItem
                key={donor.id}
                value={donor.id}
                onSelect={() => {
                  setSelected(donor);
                  onChange(donor.id, donor);
                  setOpen(false);
                }}
              >
                <Check
                  className={`h-4 w-4 ${donor.id === value ? "opacity-100" : "opacity-0"}`}
                />
                <span className="flex-1 truncate">{donorLabel(donor)}</span>
                <BloodGroupBadge group={donor.bloodGroup} />
              </CommandItem>
            ))}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
    {clearable && value ? (
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="h-9 w-9 p-0"
        aria-label="Clear donor"
        disabled={disabled}
        onClick={() => onChange("", null)}
      >
        <X className="h-4 w-4" />
      </Button>
    ) : null}
    </div>
  );
}
