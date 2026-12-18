"use client";

import { useEffect, useState } from "react";
import { Loader2, Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { bloodBankInventoryService } from "@/services/blood-bank-inventory.service";
import { bloodBankUnitsService, type BloodBankUnit } from "@/services/blood-bank-units.service";
import {
  BloodBankErrorBanner,
  BloodBankStatusBadge,
  BloodGroupBadge,
} from "./blood-bank-ui";
import { buildListQuery, formatVolume, humanizeStatus } from "./blood-bank.helpers";

export interface PickedTarget {
  id: string;
  number: string;
  kind: "component" | "unit";
  bloodGroup: string;
  status: string;
  bloodBankId: string;
  volumeMl: number | null;
  componentCode: string | null;
}

/** Anything that describes a component: an inventory row or an expiry row. */
export interface ComponentSource {
  id: string;
  componentNumber: string;
  componentCode: string;
  bloodGroup: string;
  status: string;
  bloodBankId: string;
  volumeMl: number | null;
}

export function componentToTarget(item: ComponentSource): PickedTarget {
  return {
    id: item.id,
    number: item.componentNumber,
    kind: "component",
    bloodGroup: item.bloodGroup,
    status: item.status,
    bloodBankId: item.bloodBankId,
    volumeMl: item.volumeMl,
    componentCode: item.componentCode,
  };
}

function unitToTarget(unit: BloodBankUnit): PickedTarget {
  return {
    id: unit.id,
    number: unit.unitNumber,
    kind: "unit",
    bloodGroup: unit.bloodGroup,
    status: unit.status,
    bloodBankId: unit.bloodBankId,
    volumeMl: unit.volumeMl,
    componentCode: null,
  };
}

const ANY = "any";

interface TargetPickerProps {
  kind: "component" | "unit";
  value: PickedTarget | null;
  onChange: (target: PickedTarget | null) => void;
  /** Component statuses offered in the filter; omit to search stock of any status. */
  statusOptions?: readonly string[];
  defaultStatus?: string;
  disabled?: boolean;
  id?: string;
}

/**
 * Server-searched picker for one component (inventory) or one rejected unit.
 * Results come from the list endpoints; nothing is filtered in the browser.
 */
export function BloodBankDisposalTargetPicker({
  kind,
  value,
  onChange,
  statusOptions,
  defaultStatus = ANY,
  disabled,
  id,
}: TargetPickerProps) {
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState(defaultStatus);
  const [results, setResults] = useState<PickedTarget[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (value) return;
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setLoading(true);
      setError(null);
      try {
        if (kind === "component") {
          const response = await bloodBankInventoryService.list(
            buildListQuery({
              limit: 8,
              search,
              sortBy: "expiresAt:ASC",
              filters: { status },
            }),
          );
          if (!cancelled) setResults(response.data.map(componentToTarget));
        } else {
          const response = await bloodBankUnitsService.list(
            buildListQuery({
              limit: 8,
              search,
              sortBy: "createdAt:DESC",
              filters: { status: "REJECTED" },
            }),
          );
          if (!cancelled) setResults(response.data.map(unitToTarget));
        }
      } catch (caught) {
        if (!cancelled) {
          setResults([]);
          setError(caught instanceof Error ? caught.message : "Failed to load stock");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 300);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [kind, search, status, value]);

  if (value) {
    return (
      <div className="flex items-center justify-between gap-2 rounded-lg border border-gray-200 px-3 py-2 dark:border-zinc-800">
        <div className="min-w-0 space-y-0.5">
          <div className="text-sm" style={{ fontWeight: 600 }}>
            {value.number}
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-gray-500 dark:text-zinc-400">
            <BloodGroupBadge group={value.bloodGroup} />
            {value.componentCode ? <span>{value.componentCode}</span> : null}
            <span>{formatVolume(value.volumeMl)}</span>
            <BloodBankStatusBadge status={value.status} />
          </div>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-8 w-8 p-0"
          aria-label="Clear selection"
          disabled={disabled}
          onClick={() => onChange(null)}
        >
          <X className="h-4 w-4" />
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-col gap-2 sm:flex-row">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
          <Input
            id={id}
            placeholder={
              kind === "component"
                ? "Search by component or unit number..."
                : "Search rejected units by unit number..."
            }
            aria-label={kind === "component" ? "Search components" : "Search rejected units"}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            className="h-9 pl-9 text-sm"
            maxLength={60}
            disabled={disabled}
          />
        </div>
        {kind === "component" && statusOptions ? (
          <Select value={status} onValueChange={setStatus} disabled={disabled}>
            <SelectTrigger className="h-9 w-full text-sm sm:w-44" aria-label="Component status">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ANY}>Any status</SelectItem>
              {statusOptions.map((option) => (
                <SelectItem key={option} value={option}>
                  {humanizeStatus(option)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : null}
      </div>
      {error ? (
        <BloodBankErrorBanner message={error} />
      ) : (
        <div className="max-h-52 overflow-y-auto rounded-lg border border-gray-200 dark:border-zinc-800">
          {loading && results.length === 0 ? (
            <div className="flex items-center justify-center gap-2 py-5 text-xs text-gray-500">
              <Loader2 className="h-4 w-4 animate-spin" /> Searching...
            </div>
          ) : results.length === 0 ? (
            <p className="px-3 py-5 text-center text-xs text-gray-500 dark:text-zinc-400">
              {kind === "component" ? "No matching components." : "No matching rejected units."}
            </p>
          ) : (
            <ul className="divide-y divide-gray-100 dark:divide-zinc-900">
              {results.map((target) => (
                <li key={target.id}>
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => onChange(target)}
                    className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left hover:bg-gray-50 dark:hover:bg-zinc-900"
                  >
                    <span className="min-w-0">
                      <span className="block text-sm" style={{ fontWeight: 600 }}>
                        {target.number}
                      </span>
                      <span className="flex flex-wrap items-center gap-2 text-xs text-gray-500 dark:text-zinc-400">
                        <BloodGroupBadge group={target.bloodGroup} />
                        {target.componentCode ? <span>{target.componentCode}</span> : null}
                        <span>{formatVolume(target.volumeMl)}</span>
                      </span>
                    </span>
                    <BloodBankStatusBadge status={target.status} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
