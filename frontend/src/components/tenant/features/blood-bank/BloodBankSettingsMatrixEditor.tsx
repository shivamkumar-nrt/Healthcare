"use client";

import { Checkbox } from "@/components/ui/checkbox";
import { Switch } from "@/components/ui/switch";
import { BloodGroupBadge } from "./blood-bank-ui";
import { BLOOD_GROUPS } from "./blood-bank.helpers";
import {
  emptyMatrix,
  recipientsWithoutDonors,
  toggleMatrixCell,
  type CompatibilityMatrix,
} from "./settings.helpers";

/**
 * Recipient group (row) to accepted donor groups (columns). `null` means the
 * matrix is not enforced, so no compatibility is checked automatically.
 */
export function BloodBankMatrixEditor({
  value,
  onChange,
  disabled,
}: {
  value: CompatibilityMatrix | null;
  onChange: (next: CompatibilityMatrix | null) => void;
  disabled?: boolean;
}) {
  const enforced = value !== null;
  const empty = value ? recipientsWithoutDonors(value) : [];

  return (
    <div className="space-y-3">
      <label className="flex items-center gap-3 text-sm text-gray-900 dark:text-white">
        <Switch
          checked={enforced}
          disabled={disabled}
          onCheckedChange={(checked) => onChange(checked ? emptyMatrix() : null)}
          aria-label="Enforce compatibility matrix"
        />
        <span style={{ fontWeight: 600 }}>
          {enforced ? "Matrix enforced" : "Not enforced"}
        </span>
      </label>
      <p className="text-xs text-gray-500 dark:text-zinc-400">
        {enforced
          ? "Cross-match accepts only the donor groups ticked for each recipient group."
          : "Compatibility is not checked automatically until a matrix is configured."}
      </p>

      {value ? (
        <div className="overflow-x-auto rounded-md border border-gray-200 dark:border-zinc-800">
          <table className="w-full min-w-[34rem] text-xs">
            <caption className="sr-only">
              Accepted donor groups for each recipient group
            </caption>
            <thead>
              <tr className="bg-gray-50 dark:bg-zinc-900/60">
                <th scope="col" className="px-3 py-2 text-left text-gray-500 dark:text-zinc-400">
                  Recipient \ Donor
                </th>
                {BLOOD_GROUPS.map((donor) => (
                  <th key={donor} scope="col" className="px-2 py-2">
                    <BloodGroupBadge group={donor} />
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {BLOOD_GROUPS.map((recipient) => (
                <tr key={recipient} className="border-t border-gray-200 dark:border-zinc-800">
                  <th scope="row" className="px-3 py-2 text-left">
                    <BloodGroupBadge group={recipient} />
                  </th>
                  {BLOOD_GROUPS.map((donor) => (
                    <td key={donor} className="px-2 py-2 text-center">
                      <Checkbox
                        checked={(value[recipient] ?? []).includes(donor)}
                        disabled={disabled}
                        onCheckedChange={() =>
                          onChange(toggleMatrixCell(value, recipient, donor))
                        }
                        aria-label={`${recipient} recipient accepts ${donor} donor`}
                      />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      {empty.length > 0 ? (
        <p className="text-xs text-amber-600 dark:text-amber-400">
          No donor group is accepted for {empty.join(", ")}; those recipients can
          never be matched.
        </p>
      ) : null}
    </div>
  );
}
