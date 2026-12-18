"use client";

import { useEffect, useRef, useState } from "react";
import { Check, ChevronsUpDown, Loader2 } from "lucide-react";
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
  bloodBankIssuesService,
  type BloodBankStaffOption,
} from "@/services/blood-bank-issues.service";

interface Props {
  /** Staff user id; empty string means nothing selected. */
  value: string;
  onChange: (userId: string) => void;
  disabled?: boolean;
  invalid?: boolean;
  id?: string;
}

/** Async typeahead over `blood-bank/lookups/staff?search=`; names only. */
export function BloodBankIssueStaffPicker({
  value,
  onChange,
  disabled,
  invalid,
  id,
}: Props) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [options, setOptions] = useState<BloodBankStaffOption[]>([]);
  const [loading, setLoading] = useState(false);
  const [selected, setSelected] = useState<BloodBankStaffOption | null>(null);
  const requestId = useRef(0);

  useEffect(() => {
    if (!open) return;
    const current = ++requestId.current;
    const timer = window.setTimeout(() => {
      setLoading(true);
      bloodBankIssuesService
        .searchStaff(query)
        .then((data) => {
          if (current === requestId.current) setOptions(data);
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

  return (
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
          className="h-9 w-full min-w-0 justify-between text-sm font-normal"
        >
          <span className="truncate">
            {selected && selected.id === value
              ? selected.name
              : "Search staff by name"}
          </span>
          <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        className="w-[--radix-popover-trigger-width] min-w-[16rem] p-0"
        align="start"
      >
        <Command shouldFilter={false}>
          <CommandInput
            placeholder="Type a name..."
            value={query}
            onValueChange={setQuery}
          />
          <CommandList>
            {loading ? (
              <div className="flex items-center gap-2 px-3 py-4 text-xs text-gray-500">
                <Loader2 className="h-3.5 w-3.5 animate-spin" /> Searching...
              </div>
            ) : (
              <CommandEmpty>No staff found.</CommandEmpty>
            )}
            {options.map((staff) => (
              <CommandItem
                key={staff.id}
                value={staff.id}
                onSelect={() => {
                  setSelected(staff);
                  onChange(staff.id);
                  setOpen(false);
                }}
              >
                <Check
                  className={`h-4 w-4 ${staff.id === value ? "opacity-100" : "opacity-0"}`}
                />
                <span className="flex-1 truncate">{staff.name}</span>
              </CommandItem>
            ))}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
