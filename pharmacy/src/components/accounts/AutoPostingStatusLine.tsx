'use client';

import React, { useCallback, useState } from 'react';
import Link from 'next/link';
import { Info } from 'lucide-react';
import { Notice } from '@/components/ui/form';
import { autoPostingApi, type AutoPostingStatus } from '@/lib/api/autoPostingApi';
import { autoPostingSummary } from '@/lib/autoPosting';
import { useRBAC } from '@/lib/rbacStore';
import { useLoadEffect } from '@/lib/useLoadEffect';

/**
 * Marks a voucher an operational document posted — a bill, a tender, a
 * return. It is corrected on that document, never edited in the register.
 */
export function AutoBadge() {
  return (
    <span
      title="Posted automatically from a bill, tender, return or supplier document. Correct the document, not the voucher."
      className="ml-1.5 inline-block px-1.5 py-0.5 rounded border border-info/40 bg-info/10 text-info text-[10px] font-black align-middle"
    >
      Auto
    </span>
  );
}

/**
 * The line above the cash, bank and day books saying how much of the year's
 * activity is in them, with a link to the Auto-posting screen.
 *
 * The status covers every branch, so the API refuses a user not posted to
 * every branch (a Pharmacist at one of several). That refusal shows the plain
 * statement without the link rather than an error: the books themselves
 * loaded fine, and that is what this screen is for.
 */
export function AutoPostingStatusLine({ note }: { note?: React.ReactNode }) {
  const { hasAccess } = useRBAC();
  const mayAsk = hasAccess('CAN_VIEW_ACCOUNTING');
  const [status, setStatus] = useState<AutoPostingStatus | null>(null);

  const load = useCallback(async () => {
    if (!mayAsk) return;
    try {
      setStatus(await autoPostingApi.status());
    } catch {
      setStatus(null);
    }
  }, [mayAsk]);
  const canRead = status !== null;

  useLoadEffect(load, [load]);

  const missing = status?.chartReady ? status.totalMissing : 0;
  return (
    <Notice tone={missing > 0 ? 'warning' : 'muted'} icon={Info}>
      {autoPostingSummary(canRead ? status : null)}{' '}
      {canRead && (
        <Link href="/accounts/auto-posting" className="font-semibold text-primary-emphasis underline">
          {missing > 0 ? 'Review and post missing' : 'Auto-posting'}
        </Link>
      )}
      {note ? <> {note}</> : null}
    </Notice>
  );
}
