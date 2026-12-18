'use client';

import React, { Suspense, useCallback, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Landmark } from 'lucide-react';
import { useRBAC } from '@/lib/rbacStore';
import { permissionHelp } from '@/lib/permissionHelp';
import { startOfMonthIso, todayIso } from '@/lib/format';
import { useLoadEffect } from '@/lib/useLoadEffect';
import { accountsApi, BANK_GROUP, type AccountLedger } from '@/lib/api/accountsApi';
import {
  DeniedCard,
  LoadError,
  PageHeader,
  TabBar,
  errorText,
} from '@/components/accounts/AccountsParts';
import { MoneyBook } from '@/components/accounts/MoneyBook';
import { BankReconciliation } from '@/components/accounts/BankReconciliation';

type Tab = 'book' | 'reconciliation';

/**
 * The Bank Book and the bank reconciliation, one screen: the book says what
 * the clinic thinks it has in the bank, the reconciliation checks that against
 * what the bank says. `?tab=reconciliation` opens the second.
 */
export default function BankBookPage() {
  return (
    <Suspense fallback={<div className="text-xs text-muted-foreground">Loading the bank book…</div>}>
      <BankBookScreen />
    </Suspense>
  );
}

function BankBookScreen() {
  const { currentUser, hasAccess } = useRBAC();
  // pharmacy-accounting.controller.ts: books/cash-bank, bank/statement-lines
  // and bank/reconciliation read on `tenant:pharmacy.accounting:read`
  // (CAN_VIEW_ACCOUNTING); bank/import, bank/match, unmatch and ignore write
  // on `tenant:pharmacy.billing:payment` (CAN_RECORD_PAYMENTS).
  const canView = hasAccess('CAN_VIEW_ACCOUNTING');
  const canWrite = hasAccess('CAN_RECORD_PAYMENTS');
  const writeHelp = permissionHelp('import bank statements or match them', currentUser?.role, [
    'tenant:pharmacy.billing:payment',
  ]);

  const router = useRouter();
  const pathname = usePathname();
  const tab: Tab = useSearchParams().get('tab') === 'reconciliation' ? 'reconciliation' : 'book';
  const setTab = (next: Tab) =>
    router.replace(next === 'reconciliation' ? `${pathname}?tab=reconciliation` : pathname, { scroll: false });

  const [from, setFrom] = useState(startOfMonthIso());
  const [to, setTo] = useState(todayIso());

  const [bankLedgers, setBankLedgers] = useState<AccountLedger[] | null>(null);
  const [ledgerError, setLedgerError] = useState<string | null>(null);

  const loadLedgers = useCallback(async () => {
    if (!canView || tab !== 'reconciliation' || bankLedgers) return;
    setLedgerError(null);
    try {
      setBankLedgers(await accountsApi.ledgers({ group: BANK_GROUP }));
    } catch (failure) {
      setLedgerError(errorText(failure, 'The bank accounts could not be loaded.'));
    }
  }, [canView, tab, bankLedgers]);

  useLoadEffect(loadLedgers, [loadLedgers]);

  if (!canView) {
    return (
      <DeniedCard
        title="The bank book is not part of your role"
        help={permissionHelp('read the books', currentUser?.role, ['tenant:pharmacy.accounting:read'])}
      />
    );
  }

  return (
    <div className="text-foreground font-sans space-y-5">
      <PageHeader
        icon={Landmark}
        tone="primary"
        title="Bank book"
        subtitle="Deposits and withdrawals through the clinic’s bank accounts, and their reconciliation with the bank’s statement."
      />

      <TabBar<Tab>
        tabs={[
          ['book', 'Bank book'],
          ['reconciliation', 'Reconciliation'],
        ]}
        value={tab}
        onChange={setTab}
      />

      {tab === 'book' ? (
        <MoneyBook kind="bank" from={from} to={to} onFrom={setFrom} onTo={setTo} />
      ) : ledgerError ? (
        <LoadError message={ledgerError} onRetry={() => void loadLedgers()} />
      ) : bankLedgers === null ? (
        <p className="text-xs text-muted-foreground">Loading bank accounts…</p>
      ) : (
        <BankReconciliation
          bankLedgers={bankLedgers}
          from={from}
          to={to}
          onFrom={setFrom}
          onTo={setTo}
          canWrite={canWrite}
          writeHelp={writeHelp}
        />
      )}
    </div>
  );
}
