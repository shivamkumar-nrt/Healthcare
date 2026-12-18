"use client";

import { Input } from "@/components/ui/input";

export interface DateRangeValue {
  from: string;
  to: string;
}

export function BloodBankDateRangeFilter({
  label,
  value,
  onChange,
}: {
  label: string;
  value: DateRangeValue;
  onChange: (next: DateRangeValue) => void;
}) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-[0.625rem] text-gray-500 dark:text-zinc-400">
        {label}
      </span>
      <div className="flex items-center gap-1.5">
        <Input
          type="date"
          aria-label={`${label} from`}
          value={value.from}
          max={value.to || undefined}
          onChange={(event) => onChange({ ...value, from: event.target.value })}
          className="h-9 text-sm w-full md:w-[9.5rem]"
        />
        <span className="text-xs text-gray-400">to</span>
        <Input
          type="date"
          aria-label={`${label} to`}
          value={value.to}
          min={value.from || undefined}
          onChange={(event) => onChange({ ...value, to: event.target.value })}
          className="h-9 text-sm w-full md:w-[9.5rem]"
        />
      </div>
    </div>
  );
}
