"use client";

import { useEffect, useState } from "react";
import { FlaskConical, Loader2, Search, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  ipdOrdersService,
  type IpdOrderPriority,
  type LabTestOption,
} from "@/services/ipd-orders.service";
import { formatMoney } from "./billing.helpers";
import { SetupRequiredNotice } from "./SetupRequiredNotice";
import { IPD_SETUP_LINKS } from "./setup-links";

export interface LabDraft {
  tests: LabTestOption[];
  priority: IpdOrderPriority;
  clinicalInfo: string;
}

/** Picks laboratory tests from the lab's own list; the total is what the bill will carry. */
export function LabOrderForm({ onChange }: { onChange: (draft: LabDraft) => void }) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<LabTestOption[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [tests, setTests] = useState<LabTestOption[]>([]);
  const [priority, setPriority] = useState<IpdOrderPriority>("Routine");
  const [clinicalInfo, setClinicalInfo] = useState("");

  useEffect(() => {
    onChange({ tests, priority, clinicalInfo });
  }, [tests, priority, clinicalInfo, onChange]);

  useEffect(() => {
    const term = query.trim();
    if (term.length < 2) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      setIsSearching(true);
      ipdOrdersService
        .searchLabTests(term)
        .then((rows) => !cancelled && setResults(rows))
        .catch((error) => {
          console.error("Lab test search failed", error);
          if (!cancelled) setResults([]);
        })
        .finally(() => !cancelled && setIsSearching(false));
    }, 300);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query]);

  const total = tests.reduce((sum, t) => sum + t.price, 0);
  const shown = query.trim().length >= 2 ? results : [];
  const available = shown.filter((r) => !tests.some((t) => t.id === r.id));

  return (
    <div className="space-y-4">
      <div>
        <Label className="mb-1.5 block text-xs">Tests</Label>
        <div className="relative">
          <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-gray-400" />
          <Input className="pl-8" placeholder="Type at least 2 letters, e.g. CBC or liver" value={query} onChange={(e) => setQuery(e.target.value)} />
          {isSearching && <Loader2 className="absolute right-2.5 top-2.5 h-4 w-4 animate-spin text-gray-400" />}
        </div>
        {available.length > 0 && (
          <ul className="mt-1 max-h-48 overflow-y-auto rounded-md border border-gray-200 dark:border-zinc-800">
            {available.map((row) => (
              <li key={row.id}>
                <button
                  type="button"
                  className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-gray-50 dark:hover:bg-zinc-900"
                  onClick={() => {
                    setTests((current) => [...current, row]);
                    setQuery("");
                  }}
                >
                  <FlaskConical className="h-3.5 w-3.5 shrink-0 text-sky-500" />
                  <span className="flex-1 truncate text-gray-900 dark:text-white">{row.name}</span>
                  <span className="hidden text-xs text-gray-500 sm:block">{row.sampleType}{row.fastingRequired ? " · fasting" : ""}</span>
                  <span className="text-xs text-gray-700 dark:text-zinc-300">{formatMoney(row.price)}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {query.trim().length >= 2 && !isSearching && shown.length === 0 && (
          <SetupRequiredNotice
            compact
            className="mt-1"
            message="No matching test in the lab test list. It has to be in the lab's test catalogue before it can be ordered."
            link={IPD_SETUP_LINKS.labTests}
          />
        )}
      </div>

      {tests.length > 0 && (
        <div className="rounded-md border border-gray-200 dark:border-zinc-800">
          {tests.map((t) => (
            <div key={t.id} className="flex items-center gap-2 border-b border-gray-100 px-3 py-2 text-sm last:border-b-0 dark:border-zinc-800/60">
              <FlaskConical className="h-3.5 w-3.5 text-sky-500" />
              <span className="flex-1 text-gray-900 dark:text-white">{t.name}</span>
              {t.fastingRequired && <span className="text-[0.6875rem] text-amber-600 dark:text-amber-400">Fasting</span>}
              <span className="text-xs text-gray-700 dark:text-zinc-300">{formatMoney(t.price)}</span>
              <button type="button" title="Remove" className="text-gray-400 hover:text-red-600" onClick={() => setTests((current) => current.filter((c) => c.id !== t.id))}>
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
          <div className="flex justify-between px-3 py-2 text-sm" style={{ fontWeight: 600 }}>
            <span>Charged to the bill</span>
            <span>{formatMoney(total)}</span>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div>
          <Label className="mb-1.5 block text-xs">Priority</Label>
          <Select value={priority} onValueChange={(v) => setPriority(v as IpdOrderPriority)}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="Routine">Routine</SelectItem>
              <SelectItem value="Urgent">Urgent</SelectItem>
              <SelectItem value="STAT">STAT</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="sm:col-span-2">
          <Label className="mb-1.5 block text-xs">Clinical information for the lab (optional)</Label>
          <Textarea rows={2} maxLength={1000} value={clinicalInfo} onChange={(e) => setClinicalInfo(e.target.value)} placeholder="e.g. Fever for 3 days, rule out sepsis" />
        </div>
      </div>
    </div>
  );
}
