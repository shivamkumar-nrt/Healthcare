'use client';

import { FEFO_OVERRIDE_REASONS, FefoOverrideReason } from '@/lib/pharmacyApi';
import { SelectBox } from '@/components/ui/form';

/**
 * The reasons an operator may give for taking stock past a batch expiring
 * sooner. "Reserved for collection" is left out: the API records it itself
 * when a hold is collected, and picking it by hand would hide a real override.
 */
export const MANUAL_FEFO_REASONS = FEFO_OVERRIDE_REASONS.filter(
  (reason) => reason !== 'Reserved for collection',
);

/**
 * Asked for when the chosen batch is not the earliest-expiring one on the
 * shelf. The API refuses that pick without a reason, and before this field
 * the only way to learn so was the refusal.
 */
export function FefoReasonField({
  batchLabel,
  skipped,
  value,
  onChange,
}: {
  batchLabel: string;
  skipped: number;
  value: FefoOverrideReason | '';
  onChange: (reason: FefoOverrideReason | '') => void;
}) {
  return (
    <label className="block text-sm font-normal">
      <span className="mb-1.5 block text-[13px] font-medium leading-snug text-warning-emphasis">
        Batch {batchLabel} skips {skipped} batch{skipped === 1 ? '' : 'es'} expiring sooner — why
        this one?
      </span>
      <SelectBox
        required
        value={value}
        onChange={(next) => onChange(next as FefoOverrideReason | '')}
        className="border-warning/60!"
      >
        <option value="">Select a reason…</option>
        {MANUAL_FEFO_REASONS.map((reason) => (
          <option key={reason} value={reason}>
            {reason}
          </option>
        ))}
      </SelectBox>
    </label>
  );
}
