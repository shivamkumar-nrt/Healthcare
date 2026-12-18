"use client";

import { useEffect, useId, useState } from "react";
import { ChevronDownIcon, Loader2 } from "lucide-react";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/components/ui/utils";
import {
  insuranceClaimsService,
  type InsuranceClaimPatientOption,
} from "@/services/insurance-claims.service";

/**
 * A searchable patient select. Looks like the form's other selects; searches
 * the clinic's patients on the server (name, patient number or phone), since a
 * clinic's patient list is far too long to load into a dropdown.
 */
export function ClaimPatientPicker({
  value,
  onSelect,
  invalid,
  id,
}: {
  value: InsuranceClaimPatientOption | null;
  onSelect: (patient: InsuranceClaimPatientOption) => void;
  invalid?: boolean;
  id?: string;
}) {
  const listId = useId();
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [options, setOptions] = useState<InsuranceClaimPatientOption[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      setLoading(true);
      setError(null);
      insuranceClaimsService
        .lookupPatients(search)
        .then((rows) => {
          if (!cancelled) setOptions(rows);
        })
        .catch((reason: unknown) => {
          if (!cancelled) {
            setError(reason instanceof Error ? reason.message : "Failed to load patients");
          }
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open, search]);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          id={id}
          type="button"
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-invalid={invalid || undefined}
          className={cn(
            "border-input dark:bg-zinc-900 dark:hover:bg-zinc-800 flex w-full h-9 items-center justify-between gap-2 rounded-md border bg-input-background px-3 py-1 text-sm whitespace-nowrap outline-none focus-visible:border-primary focus-visible:border-2 aria-invalid:border-destructive",
            open && "border-primary border-2",
          )}
        >
          <span className={cn("truncate", !value && "text-muted-foreground")}>
            {value
              ? `${value.name}${value.patientNumber ? ` (${value.patientNumber})` : ""}`
              : "Select patient"}
          </span>
          <ChevronDownIcon className="size-4 opacity-50 shrink-0" />
        </button>
      </PopoverTrigger>
      <PopoverContent
        id={listId}
        className="p-0 w-[var(--radix-popover-trigger-width)]"
        align="start"
      >
        <Command shouldFilter={false}>
          <CommandInput
            placeholder="Search by name, patient no. or phone..."
            value={search}
            onValueChange={setSearch}
          />
          <CommandList>
            {loading ? (
              <div className="flex items-center justify-center gap-2 py-6 text-sm text-gray-500">
                <Loader2 className="w-4 h-4 animate-spin" /> Searching...
              </div>
            ) : null}
            {!loading && error ? (
              <div className="py-6 text-center text-sm text-red-500">{error}</div>
            ) : null}
            {!loading && !error ? <CommandEmpty>No patients found</CommandEmpty> : null}
            {!loading && !error && options.length > 0 ? (
              <CommandGroup>
                {options.map((patient) => (
                  <CommandItem
                    key={patient.id}
                    value={patient.id}
                    onSelect={() => {
                      onSelect(patient);
                      setOpen(false);
                    }}
                  >
                    <div className="min-w-0">
                      <p className="text-sm truncate">{patient.name}</p>
                      <p className="text-[0.6875rem] text-gray-500 dark:text-zinc-500 truncate">
                        {[patient.patientNumber, patient.insuranceProvider]
                          .filter(Boolean)
                          .join(" · ") || "No insurance on record"}
                      </p>
                    </div>
                  </CommandItem>
                ))}
              </CommandGroup>
            ) : null}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
