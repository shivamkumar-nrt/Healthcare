'use client';

import React, { Suspense, useCallback, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { Loader2, Lock, ScanSearch, Search } from 'lucide-react';
import { useRBAC } from '@/lib/rbacStore';
import { inventoryApi } from '@/lib/pharmacyApi';
import { permissionHelp } from '@/lib/permissionHelp';
import { count, expiryTone, formatExpiry, showQty } from '@/lib/format';
import { type BatchTrackingRow, pickBatch } from '@/lib/batchTracking';
import { useDebouncedLoadEffect } from '@/lib/useLoadEffect';
import { pageCount } from '@/lib/pagination';
import { usePageState } from '@/lib/usePagination';
import Pagination from '@/components/Pagination';
import BatchTrackingDetail from '@/components/BatchTrackingDetail';
import { inputClass } from '@/components/ui/form';

/** Batches per page of matches. */
const PAGE_SIZE = 50;

/**
 * Find a batch by its number (or its item's name) and follow it: the bill it
 * came on, every movement since, and who received it.
 *
 * `/batch-tracking?batch=<batchNo>` opens straight onto one batch, so a recall
 * notice, a supplier's email or another screen can link here.
 */
function BatchTrackingScreen() {
  const searchParams = useSearchParams();
  const { activePharmacyId, currentUser, hasAccess } = useRBAC();
  // What `GET pharmacy/batches` accepts: stock or expiry.
  const canView = hasAccess('CAN_MANAGE_INVENTORY');

  const linked = searchParams.get('batch') ?? '';
  const [term, setTerm] = useState(linked);
  // A link followed while this page is already open replaces the search.
  // Adjusted during render from the value seen last, as usePageState does.
  const [seenLinked, setSeenLinked] = useState(linked);
  if (seenLinked !== linked) {
    setSeenLinked(linked);
    setTerm(linked);
  }

  const [rows, setRows] = useState<BatchTrackingRow[]>([]);
  const [total, setTotal] = useState(0);
  const [isSearching, setIsSearching] = useState(false);
  const [selected, setSelected] = useState<BatchTrackingRow | null>(null);

  // A batch opened at one counter shows that counter's stock; on another
  // counter the same figure would be wrong, so the choice starts again.
  const [seenPharmacyId, setSeenPharmacyId] = useState(activePharmacyId);
  if (seenPharmacyId !== activePharmacyId) {
    setSeenPharmacyId(activePharmacyId);
    setSelected(null);
  }

  const query = term.trim();
  const paging = usePageState(`${activePharmacyId ?? ''}|${query}`, PAGE_SIZE);
  const { page, pageSize, setPage } = paging;
  // Typing fires a search per pause; only the newest answer may land.
  const latest = useRef(0);

  const search = useCallback(async () => {
    const request = ++latest.current;
    if (!canView || !query) {
      setRows([]);
      setTotal(0);
      setIsSearching(false);
      return;
    }
    setIsSearching(true);
    // `withStockOnly=false`: an emptied batch is exactly the one a recall
    // asks about - it has all gone out to patients.
    const result = await inventoryApi.batchRegister({
      search: query,
      withStockOnly: false,
      limit: pageSize,
      page,
      ...(activePharmacyId ? { pharmacyId: activePharmacyId } : {}),
    });
    if (request !== latest.current) return;
    const lastPage = pageCount(result.totalCount, pageSize);
    if (result.rows.length === 0 && page > lastPage) {
      setPage(lastPage);
      return;
    }
    const found = result.rows as BatchTrackingRow[];
    setRows(found);
    setTotal(result.totalCount);
    setIsSearching(false);
    // Open the batch that was asked for without a click - on a fresh search
    // only, so paging through matches never swaps the batch being read.
    if (page === 1) {
      const picked = pickBatch(found, query);
      if (picked) setSelected(picked);
    }
  }, [canView, query, page, pageSize, setPage, activePharmacyId]);

  useDebouncedLoadEffect(search, [search], 300);

  if (!canView) {
    return (
      <div className="glass-panel p-8 rounded-2xl border border-border bg-card text-center space-y-2">
        <Lock className="w-10 h-10 mx-auto text-muted-foreground" />
        <h2 className="text-foreground font-bold">Batch tracking is not part of your role</h2>
        <p className="text-xs text-muted-foreground">
          {permissionHelp('track batches', currentUser?.role, [
            'tenant:pharmacy.inventory:stock',
            'tenant:pharmacy.inventory:expiry',
          ])}
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="glass-panel p-5 rounded-2xl">
        <h1 className="text-xl font-bold text-foreground flex items-center gap-2">
          <ScanSearch className="w-5 h-5 text-primary-emphasis" /> Batch tracking
        </h1>
        <p className="text-xs text-muted-foreground mt-1">
          Follow one batch from the supplier&apos;s bill, through every stock movement, to the
          patients and departments that received it.
        </p>
      </div>

      <form
        onSubmit={(event) => event.preventDefault()}
        className="glass-panel p-4 rounded-2xl flex flex-wrap items-center gap-3"
      >
        <div className="relative flex-1 min-w-56">
          <Search className="pointer-events-none w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input
            type="search"
            autoFocus
            value={term}
            onChange={(event) => setTerm(event.target.value)}
            placeholder="Batch number, or medicine name…"
            aria-label="Batch number or medicine name"
            className={`${inputClass} pl-10`}
          />
        </div>
        <div className="text-xs text-muted-foreground font-medium flex items-center gap-2">
          {isSearching && <Loader2 className="w-3.5 h-3.5 animate-spin text-primary-emphasis" />}
          {query && (
            <>
              <span className="text-foreground font-bold tabular-nums">{count(total)}</span>{' '}
              {total === 1 ? 'batch' : 'batches'}
            </>
          )}
        </div>
      </form>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        <div className="lg:col-span-4 glass-panel rounded-2xl border border-border bg-card overflow-hidden">
          <div className="px-4 py-3 border-b border-border text-[11px] font-bold text-muted-foreground">
            Matching batches
          </div>
          {rows.length === 0 ? (
            <p className="px-4 py-12 text-center text-xs text-muted-foreground">
              {!query
                ? 'Type a batch number or a medicine name to begin.'
                : isSearching
                  ? 'Searching…'
                  : `No batch matches “${query}”.`}
            </p>
          ) : (
            <ul className="divide-y divide-border max-h-[36rem] overflow-y-auto">
              {rows.map((row) => {
                const tone = expiryTone(row.daysToExpiry);
                const isSelected = selected?.id === row.id;
                return (
                  <li key={row.id}>
                    <button
                      type="button"
                      onClick={() => setSelected(row)}
                      aria-pressed={isSelected}
                      className={`w-full text-left px-4 py-2.5 text-xs flex items-start justify-between gap-3 transition-all ${
                        isSelected ? 'bg-primary/10' : 'hover:bg-muted'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="font-black text-primary-emphasis tabular-nums truncate">
                          {row.batchNo}
                        </div>
                        <div className="text-foreground font-semibold truncate">{row.medicineName}</div>
                        <div className="text-[11px] text-muted-foreground tabular-nums truncate">
                          {row.medicineCode}
                          {row.strength ? ` • ${row.strength}` : ''}
                        </div>
                      </div>
                      <div className="text-right shrink-0 tabular-nums">
                        <span
                          title={tone.label}
                          className={`px-1.5 py-0.5 rounded-sm border text-[11px] font-black ${tone.className}`}
                        >
                          {formatExpiry(row.expiryDate)}
                        </span>
                        <div className="text-[11px] text-muted-foreground mt-1 whitespace-nowrap">
                          {showQty(row.stockQty, {
                            unitsPerPack: row.unitsPerPurchaseUnit,
                            packLabel: row.purchaseUnitLabel,
                            unitLabel: row.salesUnitLabel,
                          })}{' '}
                          on hand
                        </div>
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          <Pagination
            page={paging.page}
            pageSize={paging.pageSize}
            total={total}
            onPageChange={paging.setPage}
            noun="batches"
            variant="compact"
            hideWhenSinglePage
            isLoading={isSearching}
            className="px-4 pb-3"
          />
        </div>

        <div className="lg:col-span-8">
          {selected ? (
            <BatchTrackingDetail
              key={selected.id}
              row={selected}
              scopedToCounter={Boolean(activePharmacyId)}
            />
          ) : (
            <div className="glass-panel p-10 rounded-2xl border border-border bg-card text-center text-xs text-muted-foreground">
              Choose a batch to see its supplier bill, its movements and where it went.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default function BatchTrackingPage() {
  return (
    <Suspense fallback={<div className="text-xs text-muted-foreground">Loading batch tracking…</div>}>
      <BatchTrackingScreen />
    </Suspense>
  );
}
