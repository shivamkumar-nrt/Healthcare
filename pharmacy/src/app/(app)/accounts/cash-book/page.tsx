'use client';

import React, { Suspense, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Wallet } from 'lucide-react';
import { Segmented } from '@/components/ui/form';
import { useRBAC } from '@/lib/rbacStore';
import { permissionHelp } from '@/lib/permissionHelp';
import { startOfMonthIso, todayIso } from '@/lib/format';
import { DeniedCard, PageHeader } from '@/components/accounts/AccountsParts';
import { MoneyBook } from '@/components/accounts/MoneyBook';
import { DayBookView } from '@/components/accounts/DayBookView';

type View = 'cash' | 'day';

/**
 * The Cash Book, with the Day Book one click away.
 *
 * `?view=day` opens the day book, so either can be bookmarked or linked to.
 */
export default function CashBookPage() {
  return (
    <Suspense fallback={<div className="text-xs text-muted-foreground">Loading the cash book…</div>}>
      <CashBookScreen />
    </Suspense>
  );
}

function CashBookScreen() {
  const { currentUser, hasAccess } = useRBAC();
  // pharmacy-accounting.controller.ts: books/cash-bank and books/day-book are
  // both `tenant:pharmacy.accounting:read`, which is CAN_VIEW_ACCOUNTING.
  const canView = hasAccess('CAN_VIEW_ACCOUNTING');

  const router = useRouter();
  const pathname = usePathname();
  const view: View = useSearchParams().get('view') === 'day' ? 'day' : 'cash';
  const setView = (next: View) =>
    router.replace(next === 'day' ? `${pathname}?view=day` : pathname, { scroll: false });

  const [from, setFrom] = useState(startOfMonthIso());
  const [to, setTo] = useState(todayIso());

  if (!canView) {
    return (
      <DeniedCard
        title="The cash book is not part of your role"
        help={permissionHelp('read the books', currentUser?.role, ['tenant:pharmacy.accounting:read'])}
      />
    );
  }

  return (
    <div className="text-foreground font-sans space-y-5">
      <PageHeader
        icon={Wallet}
        tone="success"
        title={view === 'day' ? 'Day book' : 'Cash book'}
        subtitle={
          view === 'day'
            ? 'Every posted voucher of the period, of every type.'
            : 'Cash in hand: what came in, what went out, and what should be in the drawer.'
        }
        actions={
          <div className="w-64">
            <Segmented<View>
              ariaLabel="Book"
              value={view}
              onChange={setView}
              options={[
                { value: 'cash', label: 'Cash book' },
                { value: 'day', label: 'Day book' },
              ]}
            />
          </div>
        }
      />

      {view === 'day' ? (
        <DayBookView from={from} to={to} onFrom={setFrom} onTo={setTo} />
      ) : (
        <MoneyBook kind="cash" from={from} to={to} onFrom={setFrom} onTo={setTo} />
      )}
    </div>
  );
}
