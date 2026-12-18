"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  bloodBankIssuesService,
  type BloodBankIssue,
} from "@/services/blood-bank-issues.service";
import { useComponentRefs, useRequestRefs } from "./BloodBankIssueRefs";

interface Props {
  value: string;
  onChange: (issueId: string, issue: BloodBankIssue | null) => void;
  disabled?: boolean;
  invalid?: boolean;
  id?: string;
  /** Hide units that can no longer be returned (already transfused). */
  returnableOnly?: boolean;
}

/** ISSUED issues from the server (newest first); a preset id outside the first page is fetched on its own. */
export function BloodBankIssuePicker({ value, onChange, disabled, invalid, id, returnableOnly }: Props) {
  const [issues, setIssues] = useState<BloodBankIssue[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [extra, setExtra] = useState<BloodBankIssue | null>(null);

  useEffect(() => {
    let cancelled = false;
    bloodBankIssuesService
      .listIssuedIssues(returnableOnly)
      .then((page) => {
        if (!cancelled) setIssues(page.data);
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setLoadError(error instanceof Error ? error.message : "Failed to load issued units");
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [returnableOnly]);

  const missingPreset = Boolean(value) && !loading && !issues.some((i) => i.id === value);
  useEffect(() => {
    if (!missingPreset) return;
    let cancelled = false;
    bloodBankIssuesService
      .get(value)
      .then((issue) => {
        if (!cancelled && issue.status === "ISSUED") setExtra(issue);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [missingPreset, value]);

  const options = useMemo(
    () => (extra && !issues.some((i) => i.id === extra.id) ? [extra, ...issues] : issues),
    [extra, issues],
  );
  const components = useComponentRefs(options.map((issue) => issue.componentId));
  const requests = useRequestRefs(options.map((issue) => issue.requestId));

  const label = (issue: BloodBankIssue) => {
    const component = components[issue.componentId];
    const request = requests[issue.requestId];
    return [
      issue.issueNumber,
      component ? `${component.componentNumber} · ${component.bloodGroup}` : null,
      request ? `request ${request.requestNumber}` : null,
    ]
      .filter(Boolean)
      .join(" · ");
  };

  return (
    <div className="space-y-1">
      <Select
        value={value}
        onValueChange={(next) =>
          onChange(next, options.find((issue) => issue.id === next) ?? null)
        }
        disabled={disabled || loading}
      >
        <SelectTrigger id={id} aria-invalid={invalid} className="h-9 text-sm w-full">
          <SelectValue placeholder={loading ? "Loading..." : "Select an issued unit"} />
        </SelectTrigger>
        <SelectContent>
          {options.map((issue) => (
            <SelectItem key={issue.id} value={issue.id}>
              {label(issue)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {loadError ? <p className="text-xs text-red-600">{loadError}</p> : null}
      {!loading && !loadError && options.length === 0 ? (
        <p className="text-xs text-gray-500 dark:text-zinc-400">
          There are no issued units at the moment.
        </p>
      ) : null}
    </div>
  );
}
