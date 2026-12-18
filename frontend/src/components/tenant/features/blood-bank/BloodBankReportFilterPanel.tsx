"use client";

import type { FormEvent } from "react";
import { Filter, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { BLOOD_GROUPS } from "./blood-bank.helpers";
import { BloodBankBankSelect } from "./BloodBankBankSelect";
import { BloodBankDateRangeFilter } from "./BloodBankDateRangeFilter";
import { BloodBankMasterSelect } from "./BloodBankMasterSelect";
import type {
  ReportFilterErrors,
  ReportFilterField,
  ReportFilterKey,
  ReportFilterModel,
  ReportFilterValues,
} from "./reports.helpers";

const ALL = "all";

interface BloodBankReportFilterPanelProps {
  model: ReportFilterModel;
  values: ReportFilterValues;
  errors: ReportFilterErrors;
  busy: boolean;
  onChange: (key: ReportFilterKey, value: string) => void;
  onApply: () => void;
  onReset: () => void;
}

function FieldError({ message }: { message: string | undefined }) {
  return message ? (
    <p role="alert" className="text-[0.6875rem] text-red-600 dark:text-red-400">
      {message}
    </p>
  ) : null;
}

function Labelled({
  htmlFor,
  label,
  error,
  children,
}: {
  htmlFor: string;
  label: string;
  error?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1">
      <label
        htmlFor={htmlFor}
        className="text-[0.625rem] text-gray-500 dark:text-zinc-400"
      >
        {label}
      </label>
      {children}
      <FieldError message={error} />
    </div>
  );
}

function renderField(
  field: ReportFilterField,
  props: BloodBankReportFilterPanelProps,
) {
  const { values, errors, onChange } = props;
  if (field.control === "dateRange") {
    return (
      <div key={field.key} className="flex flex-col gap-1 md:col-span-2">
        <BloodBankDateRangeFilter
          label={field.label}
          value={{ from: values.from ?? "", to: values.to ?? "" }}
          onChange={(next) => {
            onChange("from", next.from);
            onChange("to", next.to);
          }}
        />
        <FieldError message={errors.from ?? errors.to} />
      </div>
    );
  }

  const key = field.key as ReportFilterKey;
  const id = `report-filter-${field.key}`;
  const value = values[key] ?? "";
  const error = errors[key];

  let control: React.ReactNode;
  switch (field.control) {
    case "bank":
      control = (
        <BloodBankBankSelect
          id={id}
          value={value}
          onChange={(bankId) => onChange(key, bankId)}
          allowAll
        />
      );
      break;
    case "component":
      control = (
        <BloodBankMasterSelect
          id={id}
          type="COMPONENT"
          value={value}
          onChange={(code) => onChange(key, code)}
          allowAll
          allLabel="All components"
        />
      );
      break;
    case "reason":
      control = field.masterType ? (
        <BloodBankMasterSelect
          id={id}
          type={field.masterType}
          value={value}
          onChange={(code) => onChange(key, code)}
          allowAll
          allLabel="All reasons"
        />
      ) : null;
      break;
    case "bloodGroup":
      control = (
        <Select
          value={value || ALL}
          onValueChange={(next) => onChange(key, next === ALL ? "" : next)}
        >
          <SelectTrigger id={id} className="h-9 w-full text-sm">
            <SelectValue placeholder="All blood groups" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>All blood groups</SelectItem>
            {BLOOD_GROUPS.map((group) => (
              <SelectItem key={group} value={group}>
                {group}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      );
      break;
    default:
      control = (
        <Input
          id={id}
          value={value}
          inputMode={field.control === "days" ? "numeric" : undefined}
          placeholder={field.placeholder}
          maxLength={field.maxLength}
          aria-invalid={error ? true : undefined}
          onChange={(event) => onChange(key, event.target.value)}
          className="h-9 text-sm"
        />
      );
  }
  return (
    <Labelled key={field.key} htmlFor={id} label={field.label} error={error}>
      {control}
    </Labelled>
  );
}

export function BloodBankReportFilterPanel(props: BloodBankReportFilterPanelProps) {
  const { model, busy, onApply, onReset } = props;
  if (model.fields.length === 0) {
    return (
      <Card className="p-3 text-xs text-gray-500 dark:text-zinc-400">
        This report has no filters.
      </Card>
    );
  }

  const submit = (event: FormEvent) => {
    event.preventDefault();
    onApply();
  };

  return (
    <Card className="p-4">
      <form onSubmit={submit} className="space-y-3">
        <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-4">
          {model.fields.map((field) => renderField(field, props))}
        </div>
        <div className="flex flex-wrap justify-end gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-9 gap-1.5"
            onClick={onReset}
            disabled={busy}
          >
            <RotateCcw className="h-3.5 w-3.5" /> Reset
          </Button>
          <Button type="submit" size="sm" className="h-9 gap-1.5" disabled={busy}>
            <Filter className="h-3.5 w-3.5" /> Apply filters
          </Button>
        </div>
      </form>
    </Card>
  );
}
