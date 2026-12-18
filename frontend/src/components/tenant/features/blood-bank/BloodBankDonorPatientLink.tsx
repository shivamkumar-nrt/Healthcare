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
import { getPatients, type PatientListItem } from "@/services/patients.service";

/** Optional typeahead that links a donor to an existing patient (searched server-side). */
export function BloodBankDonorPatientLink({
  linkedLabel,
  onPick,
  onClear,
  disabled,
}: {
  /** Shown while a patient is linked; null when none. */
  linkedLabel: string | null;
  onPick: (patient: PatientListItem) => void;
  onClear: () => void;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [options, setOptions] = useState<PatientListItem[]>([]);
  const [loading, setLoading] = useState(false);
  const requestId = useRef(0);

  useEffect(() => {
    if (!open) return;
    const current = ++requestId.current;
    const timer = window.setTimeout(() => {
      setLoading(true);
      getPatients({ search: query }, { page: 1, pageSize: 10 })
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

  return (
    <div className="flex items-center gap-2">
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            type="button"
            variant="outline"
            role="combobox"
            aria-expanded={open}
            disabled={disabled}
            className="h-9 flex-1 justify-between text-sm font-normal"
          >
            <span className="truncate">
              {linkedLabel ?? "Search patients by name or number"}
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
              placeholder="Type patient name or number..."
              value={query}
              onValueChange={setQuery}
            />
            <CommandList>
              {loading ? (
                <div className="flex items-center gap-2 px-3 py-4 text-xs text-gray-500">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" /> Searching...
                </div>
              ) : (
                <CommandEmpty>No patients found.</CommandEmpty>
              )}
              {options.map((patient) => (
                <CommandItem
                  key={patient.id}
                  value={patient.id}
                  onSelect={() => {
                    onPick(patient);
                    setOpen(false);
                  }}
                >
                  <Check className="h-4 w-4 opacity-0" />
                  <span className="flex-1 truncate">
                    {patient.patientNumber} · {patient.name}
                  </span>
                </CommandItem>
              ))}
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
      {linkedLabel ? (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-9 w-9 p-0"
          onClick={onClear}
          disabled={disabled}
          aria-label="Unlink patient"
        >
          <X className="h-4 w-4" />
        </Button>
      ) : null}
    </div>
  );
}
