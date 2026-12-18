"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Loader2, Plus, Search, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  bloodBankInventoryService,
  type BloodBankInventoryItem,
} from "@/services/blood-bank-inventory.service";
import { BloodBankErrorBanner, BloodGroupBadge } from "./blood-bank-ui";
import { buildListQuery, describeTimeLeft, formatDateTime } from "./blood-bank.helpers";
import {
  addPickedComponents,
  MAX_TRANSFER_ITEMS,
  removePickedComponent,
} from "./transfer.helpers";

export interface PickedComponent {
  id: string;
  componentNumber: string | null;
  componentCode: string | null;
  bloodGroup: string | null;
  expiresAt: string | null;
}

function toPicked(item: BloodBankInventoryItem): PickedComponent {
  return {
    id: item.id,
    componentNumber: item.componentNumber,
    componentCode: item.componentCode,
    bloodGroup: item.bloodGroup,
    expiresAt: item.expiresAt,
  };
}

interface ItemPickerProps {
  sourceBloodBankId: string;
  picked: PickedComponent[];
  onChange: (next: PickedComponent[]) => void;
  disabled?: boolean;
}

const PAGE_SIZE = 8;

/**
 * Lists AVAILABLE components of the source bank (filtered and searched by the
 * server) and lets the user add them to the transfer. Components already picked
 * are hidden from the results, so one bag cannot be added twice.
 */
export function BloodBankTransferItemPicker({
  sourceBloodBankId,
  picked,
  onChange,
  disabled,
}: ItemPickerProps) {
  const [search, setSearch] = useState("");
  const [debounced, setDebounced] = useState("");
  const [page, setPage] = useState(1);
  const [results, setResults] = useState<BloodBankInventoryItem[]>([]);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebounced(search);
      setPage(1);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [search]);

  // A different source bank means a different stock; start from the first page.
  useEffect(() => {
    const timer = window.setTimeout(() => setPage(1), 0);
    return () => window.clearTimeout(timer);
  }, [sourceBloodBankId]);

  const load = useCallback(async () => {
    if (!sourceBloodBankId) return;
    setLoading(true);
    setError(null);
    try {
      const response = await bloodBankInventoryService.list(
        buildListQuery({
          page,
          limit: PAGE_SIZE,
          search: debounced,
          sortBy: "expiresAt:ASC",
          filters: { bloodBankId: sourceBloodBankId, status: "AVAILABLE" },
        }),
      );
      setResults(response.data);
      setTotalPages(response.meta.totalPages ?? 1);
      setNow(new Date());
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : "Failed to load stock";
      setError(message);
      toast.error(message);
    } finally {
      setLoading(false);
    }
  }, [sourceBloodBankId, page, debounced]);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  const pickedIds = useMemo(() => new Set(picked.map((item) => item.id)), [picked]);
  const available = results.filter((item) => !pickedIds.has(item.id));
  const atLimit = picked.length >= MAX_TRANSFER_ITEMS;

  return (
    <div className="space-y-4">
      <div>
        <div className="mb-2 text-xs text-gray-600 dark:text-zinc-400" style={{ fontWeight: 600 }}>
          Selected components ({picked.length})
        </div>
        {picked.length === 0 ? (
          <p className="rounded-lg border border-dashed border-gray-300 px-3 py-4 text-center text-xs text-gray-500 dark:border-zinc-700 dark:text-zinc-400">
            Nothing selected yet. Add available components from the list below.
          </p>
        ) : (
          <ul className="divide-y divide-gray-100 rounded-lg border border-gray-200 dark:divide-zinc-900 dark:border-zinc-800">
            {picked.map((item) => (
              <li key={item.id} className="flex items-center justify-between gap-3 px-3 py-2">
                <div className="min-w-0">
                  <div className="text-sm" style={{ fontWeight: 600 }}>
                    {item.componentNumber}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-gray-500 dark:text-zinc-400">
                    <BloodGroupBadge group={item.bloodGroup} />
                    <span>{item.componentCode}</span>
                    <span>{describeTimeLeft(item.expiresAt, now)}</span>
                  </div>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-8 w-8 p-0 text-red-600"
                  aria-label={`Remove ${item.componentNumber ?? "component"}`}
                  disabled={disabled}
                  onClick={() => onChange(removePickedComponent(picked, item.id))}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="space-y-2">
        <div className="relative">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
          <Input
            placeholder="Search available stock by component number..."
            aria-label="Search available stock"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            className="h-9 pl-9 text-sm"
            maxLength={60}
            disabled={disabled || !sourceBloodBankId}
          />
        </div>
        {!sourceBloodBankId ? (
          <p className="text-xs text-gray-500 dark:text-zinc-400">
            Choose the source blood bank to see its available stock.
          </p>
        ) : error ? (
          <BloodBankErrorBanner message={error} />
        ) : (
          <div className="rounded-lg border border-gray-200 dark:border-zinc-800">
            {loading && results.length === 0 ? (
              <div className="flex items-center justify-center gap-2 py-6 text-xs text-gray-500">
                <Loader2 className="h-4 w-4 animate-spin" /> Loading stock...
              </div>
            ) : available.length === 0 ? (
              <p className="px-3 py-6 text-center text-xs text-gray-500 dark:text-zinc-400">
                {results.length > 0
                  ? "Every component on this page is already selected."
                  : "No available components found in the source blood bank."}
              </p>
            ) : (
              <ul className="divide-y divide-gray-100 dark:divide-zinc-900">
                {available.map((item) => (
                  <li key={item.id} className="flex items-center justify-between gap-3 px-3 py-2">
                    <div className="min-w-0">
                      <div className="text-sm" style={{ fontWeight: 600 }}>
                        {item.componentNumber}
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-gray-500 dark:text-zinc-400">
                        <BloodGroupBadge group={item.bloodGroup} />
                        <span>{item.componentCode}</span>
                        <span>Expires {formatDateTime(item.expiresAt)}</span>
                      </div>
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-8 gap-1"
                      disabled={disabled || atLimit}
                      onClick={() => onChange(addPickedComponents(picked, [toPicked(item)]))}
                    >
                      <Plus className="h-3.5 w-3.5" /> Add
                    </Button>
                  </li>
                ))}
              </ul>
            )}
            {totalPages > 1 ? (
              <div className="flex items-center justify-between border-t border-gray-100 px-3 py-2 text-xs dark:border-zinc-900">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={page <= 1 || loading}
                  onClick={() => setPage((current) => current - 1)}
                >
                  Previous
                </Button>
                <span>
                  Page {page} of {totalPages}
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={page >= totalPages || loading}
                  onClick={() => setPage((current) => current + 1)}
                >
                  Next
                </Button>
              </div>
            ) : null}
          </div>
        )}
        {atLimit ? (
          <p className="text-xs text-amber-600">
            A transfer can carry at most {MAX_TRANSFER_ITEMS} components.
          </p>
        ) : null}
      </div>
    </div>
  );
}
