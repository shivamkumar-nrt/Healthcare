'use client';

import React, { Suspense, useCallback, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useRBAC } from '@/lib/rbacStore';
import { permissionHelp } from '@/lib/permissionHelp';
import type { ReorderSuggestion } from '@/lib/pharmacyApi';
import { linesFromSuggestions, type IndentDraftLine } from '@/lib/purchaseIndent';
import { DeniedCard, TabBar } from '@/components/accounts/AccountsParts';
import { useSupplierOptions } from '../purchase/orders/purchaseParts';
import SuggestionsTab from './SuggestionsTab';
import { IndentsTab } from './IndentsTab';
import { QuotationsTab } from './QuotationsTab';
import { IndentForm } from './IndentForm';
import { IndentDetail } from './IndentDetail';

type Tab = 'suggestions' | 'indents' | 'quotations';

const TABS: ReadonlyArray<readonly [Tab, string]> = [
  ['suggestions', 'Suggestions'],
  ['indents', 'Indents'],
  ['quotations', 'Quotations'],
];

function tabFrom(value: string | null): Tab {
  return value === 'indents' || value === 'quotations' ? value : 'suggestions';
}

/**
 * Purchase Suggestion / Indent: what to buy, the indents that ask suppliers
 * for their rates, and the quotations that come back. The tab and the open
 * indent live in the URL, so a link lands on the same view.
 *
 * Every route behind the three tabs takes the purchase grant, as the purchase
 * orders they end in do.
 */
function PurchaseSuggestionScreen() {
  const { currentUser, hasAccess } = useRBAC();
  const canPurchase = hasAccess('CAN_EDIT_PURCHASE_PTR');
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const tab = tabFrom(searchParams.get('tab'));
  const openIndentId = searchParams.get('indent');
  const suppliers = useSupplierOptions(canPurchase);

  const [newIndentLines, setNewIndentLines] = useState<IndentDraftLine[] | null>(null);
  const [newIndentSource, setNewIndentSource] = useState<'Manual' | 'Reorder'>('Manual');
  const [refreshKey, setRefreshKey] = useState(0);

  const go = useCallback(
    (next: { tab?: Tab; indent?: string | null }) => {
      const params = new URLSearchParams(searchParams.toString());
      const nextTab = next.tab ?? tab;
      if (nextTab === 'suggestions') params.delete('tab');
      else params.set('tab', nextTab);
      if (next.indent === null) params.delete('indent');
      else if (next.indent) params.set('indent', next.indent);
      const query = params.toString();
      router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
    },
    [pathname, router, searchParams, tab],
  );

  const startIndent = (rows: ReorderSuggestion[] | null) => {
    setNewIndentSource(rows ? 'Reorder' : 'Manual');
    setNewIndentLines(rows ? linesFromSuggestions(rows) : []);
  };

  if (!canPurchase) {
    return (
      <DeniedCard
        title="Purchasing is not part of your role"
        help={permissionHelp('raise reorders and purchase indents', currentUser?.role, [
          'tenant:pharmacy.inventory:purchase',
        ])}
      />
    );
  }

  return (
    <div className="text-foreground font-sans space-y-4">
      <TabBar tabs={TABS} value={tab} onChange={(next) => go({ tab: next, indent: null })} />

      {tab === 'suggestions' && <SuggestionsTab onCreateIndent={(rows) => startIndent(rows)} />}
      {tab === 'indents' && (
        <IndentsTab
          refreshKey={refreshKey}
          onNew={() => startIndent(null)}
          onOpen={(id) => go({ indent: id })}
        />
      )}
      {tab === 'quotations' && (
        <QuotationsTab refreshKey={refreshKey} onOpen={(indentId) => go({ indent: indentId })} />
      )}

      {newIndentLines && (
        <IndentForm
          indent={null}
          initialLines={newIndentLines}
          source={newIndentSource}
          suppliers={suppliers}
          onClose={() => setNewIndentLines(null)}
          onSaved={(saved) => {
            setNewIndentLines(null);
            setRefreshKey((key) => key + 1);
            go({ tab: 'indents', indent: saved.id });
          }}
        />
      )}

      {openIndentId && (
        <IndentDetail
          key={openIndentId}
          indentId={openIndentId}
          suppliers={suppliers}
          onClose={() => go({ indent: null })}
          onChanged={() => setRefreshKey((key) => key + 1)}
        />
      )}
    </div>
  );
}

export default function PurchaseSuggestionPage() {
  return (
    <Suspense fallback={<div className="text-xs text-muted-foreground">Loading…</div>}>
      <PurchaseSuggestionScreen />
    </Suspense>
  );
}
