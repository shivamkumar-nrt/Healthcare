"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  bloodBankLookupService,
  type BloodBankMasterOption,
  type BloodBankMasterType,
} from "@/services/blood-bank-donors.service";

const ALL = "all";
const NONE = "__none__";

interface BloodBankMasterSelectProps {
  type: BloodBankMasterType;
  /** Master code; empty string means nothing selected. */
  value: string;
  onChange: (code: string, master: BloodBankMasterOption | null) => void;
  disabled?: boolean;
  placeholder?: string;
  /** Adds a leading "all" entry whose value is the empty string (for filters). */
  allowAll?: boolean;
  allLabel?: string;
  /** Adds a leading "none" entry for optional fields; also maps to the empty string. */
  allowNone?: boolean;
  className?: string;
  id?: string;
}

export function BloodBankMasterSelect({
  type,
  value,
  onChange,
  disabled,
  placeholder = "Select",
  allowAll = false,
  allLabel = "All",
  allowNone = false,
  className,
  id,
}: BloodBankMasterSelectProps) {
  const [options, setOptions] = useState<BloodBankMasterOption[]>([]);
  const [loadedType, setLoadedType] = useState<string | null>(null);
  const loading = loadedType !== type;

  useEffect(() => {
    let cancelled = false;
    bloodBankLookupService
      .listMasters(type)
      .then((response) => {
        if (!cancelled) setOptions(response.data);
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          toast.error(
            error instanceof Error ? error.message : "Failed to load options",
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoadedType(type);
      });
    return () => {
      cancelled = true;
    };
  }, [type]);

  const emptyValue = allowAll ? ALL : allowNone ? NONE : "";

  return (
    <Select
      value={value || emptyValue}
      onValueChange={(next) =>
        onChange(
          next === ALL || next === NONE ? "" : next,
          options.find((option) => option.code === next) ?? null,
        )
      }
      disabled={disabled || loading}
    >
      <SelectTrigger id={id} className={className ?? "h-9 text-sm w-full"}>
        <SelectValue placeholder={loading ? "Loading..." : placeholder} />
      </SelectTrigger>
      <SelectContent>
        {allowAll ? <SelectItem value={ALL}>{allLabel}</SelectItem> : null}
        {allowNone ? <SelectItem value={NONE}>None</SelectItem> : null}
        {options.map((option) => (
          <SelectItem key={option.code} value={option.code}>
            {option.name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
