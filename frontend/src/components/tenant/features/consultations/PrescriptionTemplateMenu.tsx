"use client";

import { useMemo, useState } from "react";
import { ChevronDown, FileStack, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import type { PrescriptionTemplate } from "@/services/prescription-templates.service";

/**
 * Every template the consultation can select, searchable by name or diagnosis
 * (18-11-2026), for when the suggestion strip does not offer the one wanted.
 * Select only: templates are created, edited and deleted in Medical Masters.
 */
export function PrescriptionTemplateMenu({
  templates,
  isLoading,
  loadError,
  onApply,
  disabled = false,
}: {
  templates: PrescriptionTemplate[];
  isLoading: boolean;
  loadError: string | null;
  onApply: (template: PrescriptionTemplate) => void;
  /** While the saved prescription loads, applying would be overwritten. */
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");

  const visible = useMemo(() => {
    const wanted = query.trim().toLowerCase();
    if (!wanted) return templates;
    return templates.filter(
      (template) =>
        template.name.toLowerCase().includes(wanted) ||
        template.diagnoses.some(
          (diagnosis) =>
            diagnosis.code.toLowerCase().includes(wanted) ||
            diagnosis.description.toLowerCase().includes(wanted),
        ),
    );
  }, [templates, query]);

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setQuery("");
      }}
    >
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-6 text-[0.6875rem] px-2"
          disabled={disabled}
        >
          <FileStack className="w-3 h-3 mr-1" />
          Templates
          {templates.length > 0 ? ` (${templates.length})` : ""}
          <ChevronDown className="w-3 h-3 ml-0.5" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 p-2">
        <div className="relative mb-2">
          <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-gray-400" />
          <Input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search templates or diagnoses"
            aria-label="Search templates"
            className="h-8 pl-7 text-sm"
          />
        </div>

        <div className="max-h-72 overflow-y-auto">
          {isLoading ? (
            <p className="px-2 py-3 text-xs text-gray-500 dark:text-zinc-500">
              Loading templates…
            </p>
          ) : loadError ? (
            <p className="px-2 py-3 text-xs text-red-600">{loadError}</p>
          ) : templates.length === 0 ? (
            <p className="px-2 py-3 text-xs text-gray-500 dark:text-zinc-500">
              No templates for this doctor yet. Create them in Medical
              Masters &rarr; Prescription Templates.
            </p>
          ) : visible.length === 0 ? (
            <p className="px-2 py-3 text-xs text-gray-500 dark:text-zinc-500">
              No template matches &ldquo;{query.trim()}&rdquo;.
            </p>
          ) : (
            <ul className="space-y-0.5">
              {visible.map((template) => (
                <li
                  key={template.id}
                  className="group rounded-md hover:bg-gray-100 dark:hover:bg-zinc-800"
                >
                  <button
                    type="button"
                    onClick={() => {
                      onApply(template);
                      setOpen(false);
                      setQuery("");
                    }}
                    className="flex w-full min-w-0 items-center gap-2 px-2 py-1.5 text-left"
                  >
                    <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-gray-900 dark:text-white">
                      {template.name}
                    </span>
                    <span className="block truncate text-xs text-gray-500 dark:text-zinc-400">
                      {template.items.length} medicine
                      {template.items.length === 1 ? "" : "s"}
                      {template.diagnoses.length > 0
                        ? ` · ${template.diagnoses
                            .map((diagnosis) => diagnosis.code || diagnosis.description)
                            .join(", ")}`
                        : ""}
                    </span>
                    </span>
                    <span
                      className="shrink-0 rounded px-1.5 py-0.5 text-[0.6875rem] font-semibold"
                      style={{ color: "var(--brand-primary)" }}
                    >
                      Apply
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
