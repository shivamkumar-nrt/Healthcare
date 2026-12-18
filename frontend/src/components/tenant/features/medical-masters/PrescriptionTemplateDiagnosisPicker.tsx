"use client";

import { useEffect, useState, type KeyboardEvent } from "react";
import { Search, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { diagnosisKey } from "@/components/tenant/features/consultations/start-consultation-diagnosis.helpers";
import { medicalMastersService } from "@/services/medical-masters.service";
import type { PrescriptionTemplateDiagnosis } from "@/services/prescription-templates.service";

/**
 * The diagnoses a prescription template is suggested for (18-11-2026). Picked
 * from the diagnosis master, or typed free-hand as on the consultation, so a
 * template matches the same diagnoses the consultation carries.
 */
export function PrescriptionTemplateDiagnosisPicker({
  value,
  onChange,
  invalid = false,
}: {
  value: PrescriptionTemplateDiagnosis[];
  onChange: (next: PrescriptionTemplateDiagnosis[]) => void;
  invalid?: boolean;
}) {
  const [query, setQuery] = useState("");
  const [debounced, setDebounced] = useState("");
  const [options, setOptions] = useState<PrescriptionTemplateDiagnosis[]>([]);
  const [open, setOpen] = useState(false);
  const [highlight, setHighlight] = useState(0);

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(query.trim()), 250);
    return () => clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    if (!debounced) return;
    let active = true;
    medicalMastersService
      .lookupDiagnoses({ search: debounced, limit: 10 })
      .then((items) => {
        if (!active) return;
        setOptions(
          items.map((item) => ({
            code: item.code,
            description: item.description,
          })),
        );
        setHighlight(0);
      })
      .catch(() => {
        if (active) setOptions([]);
      });
    return () => {
      active = false;
    };
  }, [debounced]);

  // Only results for what is in the box right now (not a search still
  // catching up with typing), minus the diagnoses already picked.
  const taken = new Set(value.map(diagnosisKey));
  const shown =
    debounced && debounced === query.trim()
      ? options.filter((option) => !taken.has(diagnosisKey(option)))
      : [];

  const add = (diagnosis: PrescriptionTemplateDiagnosis) => {
    const key = diagnosisKey(diagnosis);
    if (value.some((item) => diagnosisKey(item) === key)) return;
    onChange([...value, diagnosis]);
    setQuery("");
    setOptions([]);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown" && shown.length > 0) {
      event.preventDefault();
      setHighlight((index) => (index + 1) % shown.length);
    } else if (event.key === "ArrowUp" && shown.length > 0) {
      event.preventDefault();
      setHighlight((index) => (index - 1 + shown.length) % shown.length);
    } else if (event.key === "Enter") {
      // Enter must not submit the template form from inside the search.
      event.preventDefault();
      const picked = shown[highlight];
      if (picked) {
        add(picked);
      } else if (query.trim()) {
        add({ code: "", description: query.trim() });
      }
    } else if (event.key === "Escape") {
      setOpen(false);
    }
  };

  return (
    <div className="space-y-2">
      {value.length > 0 ? (
        <div className="flex flex-wrap gap-1.5">
          {value.map((diagnosis) => (
            <span
              key={diagnosisKey(diagnosis)}
              className="inline-flex max-w-full items-center gap-1 rounded-full border border-gray-200 bg-gray-50 px-2.5 py-1 text-xs text-gray-800 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
            >
              {diagnosis.code ? (
                <span className="font-semibold">{diagnosis.code}</span>
              ) : null}
              <span className="truncate">{diagnosis.description}</span>
              <button
                type="button"
                aria-label={`Remove ${diagnosis.description || diagnosis.code}`}
                className="ml-0.5 rounded-full p-0.5 text-gray-400 hover:bg-gray-200 hover:text-gray-700 dark:hover:bg-zinc-800"
                onClick={() =>
                  onChange(
                    value.filter(
                      (item) => diagnosisKey(item) !== diagnosisKey(diagnosis),
                    ),
                  )
                }
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          ))}
        </div>
      ) : null}

      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
        <Input
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 150)}
          onKeyDown={onKeyDown}
          placeholder="Search diagnosis by name or ICD code, Enter to add"
          aria-label="Search diagnoses"
          aria-invalid={invalid}
          className="h-9 pl-9 text-sm"
        />
        {open && shown.length > 0 ? (
          <ul
            role="listbox"
            className="absolute z-20 mt-1 max-h-60 w-full overflow-y-auto rounded-md border border-gray-200 bg-white py-1 shadow-lg dark:border-zinc-800 dark:bg-zinc-950"
          >
            {shown.map((option, index) => (
              <li key={diagnosisKey(option)} role="option" aria-selected={index === highlight}>
                <button
                  type="button"
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => add(option)}
                  onMouseEnter={() => setHighlight(index)}
                  className={`flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm ${
                    index === highlight
                      ? "bg-gray-100 dark:bg-zinc-800"
                      : ""
                  }`}
                >
                  {option.code ? (
                    <span className="shrink-0 text-xs font-semibold text-gray-500 dark:text-zinc-400">
                      {option.code}
                    </span>
                  ) : null}
                  <span className="truncate text-gray-900 dark:text-white">
                    {option.description}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </div>
  );
}
