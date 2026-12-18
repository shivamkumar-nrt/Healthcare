"use client";

import { useEffect, useState } from "react";
import { Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  bloodBankDisposalService,
  type BloodBankDisposal,
} from "@/services/blood-bank-disposal.service";
import { BloodBankStatusBadge } from "./blood-bank-ui";
import { buildPlainListQuery } from "./blood-bank.helpers";

export interface LinkedDisposal {
  id: string;
  disposalNumber: string;
  status: string;
}

interface Props {
  value: LinkedDisposal | null;
  onChange: (disposal: LinkedDisposal | null) => void;
  disabled?: boolean;
}

/** Optional link from a wastage record to an existing disposal, searched by number on the server. */
export function BloodBankWastageDisposalLink({ value, onChange, disabled }: Props) {
  const [search, setSearch] = useState("");
  const [results, setResults] = useState<BloodBankDisposal[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (value || search.trim().length < 2) return;
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setLoading(true);
      try {
        const response = await bloodBankDisposalService.list(
          buildPlainListQuery({ limit: 5, search, sortBy: "requestedAt:DESC" }),
        );
        if (!cancelled) setResults(response.data);
      } catch {
        if (!cancelled) setResults([]);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 300);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [search, value]);

  if (value) {
    return (
      <div className="flex items-center justify-between gap-2 rounded-lg border border-gray-200 px-3 py-2 dark:border-zinc-800">
        <div className="flex items-center gap-2 text-sm" style={{ fontWeight: 600 }}>
          {value.disposalNumber}
          <BloodBankStatusBadge status={value.status} />
        </div>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-8 w-8 p-0"
          aria-label="Remove the linked disposal"
          disabled={disabled}
          onClick={() => onChange(null)}
        >
          <X className="h-4 w-4" />
        </Button>
      </div>
    );
  }

  const shown = search.trim().length >= 2 ? results : [];
  return (
    <div className="space-y-2">
      <div className="relative">
        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
        <Input
          placeholder="Type a disposal number to link (optional)..."
          aria-label="Search disposals to link"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          className="h-9 pl-9 text-sm"
          maxLength={60}
          disabled={disabled}
        />
      </div>
      {search.trim().length >= 2 ? (
        <div className="rounded-lg border border-gray-200 dark:border-zinc-800">
          {loading && shown.length === 0 ? (
            <p className="px-3 py-3 text-center text-xs text-gray-500">Searching...</p>
          ) : shown.length === 0 ? (
            <p className="px-3 py-3 text-center text-xs text-gray-500 dark:text-zinc-400">
              No disposal matches.
            </p>
          ) : (
            <ul className="divide-y divide-gray-100 dark:divide-zinc-900">
              {shown.map((disposal) => (
                <li key={disposal.id}>
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() =>
                      onChange({
                        id: disposal.id,
                        disposalNumber: disposal.disposalNumber,
                        status: disposal.status,
                      })
                    }
                    className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left hover:bg-gray-50 dark:hover:bg-zinc-900"
                  >
                    <span className="text-sm" style={{ fontWeight: 600 }}>
                      {disposal.disposalNumber}
                    </span>
                    <BloodBankStatusBadge status={disposal.status} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}
    </div>
  );
}
