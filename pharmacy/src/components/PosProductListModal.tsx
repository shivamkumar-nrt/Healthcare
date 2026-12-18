'use client';

import React, { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';
import { CornerDownLeft, ListPlus, Loader2, Package, Search, Trash2, X } from 'lucide-react';
import { inventoryApi, MedicineBatch } from '@/lib/pharmacyApi';
import { indexCatalogue, searchCatalogue, type PosCatalogue, type PosProduct } from '@/lib/posCatalogue';
import {
  batchQtyUnits,
  medicineBilledUnitPrice,
  mrpSafeUnitPrice,
  packStep,
  SellableBatch,
  toSellableBatch,
  wholePackQty,
} from '@/lib/posTypes';
import { count, money, showQty, toNumber, unitWord, type QtyUnits } from '@/lib/format';
import { useToast } from '@/lib/toast';
import { useDebouncedLoadEffect, useLoadEffect } from '@/lib/useLoadEffect';
import { BatchQty, PickLine, readBatchQtys, resolvePickList, stagePick } from '@/lib/posPickList';
import { nameWithStrength, strengthSuffix } from '@/lib/productName';
import { scrollToRow, virtualWindow } from '@/lib/virtualRows';
import { buttonClass, compactInputClass, inputClass, Notice, QtyUnit, SelectBox } from '@/components/ui/form';

/** Products fetched at a time; the next lot loads as the list scrolls to its end. */
const PRODUCT_PAGE_SIZE = 25;
/** Rows PgUp / PgDn jump. */
const PRODUCT_JUMP_ROWS = 10;
/**
 * A product row's height before it is measured. Rows are one line of name,
 * cut with an ellipsis, so every row is the same height and only
 * those in view need to be in the page.
 */
const PRODUCT_ROW_HEIGHT = 34;

interface PosProductListModalProps {
  onClose: () => void;
  /** Everything on the Selected list, added to the bill in one go. */
  onPickMany: (lines: Array<{ batch: SellableBatch; qty: number }>) => void;
  /** Availability is this counter's. */
  pharmacyId?: string;
  priceIncludesGst?: boolean;
  /** The clinic sells beyond stock: empty batches can be billed too. */
  allowNegativeStock?: boolean;
  /**
   * The catalogue the POS preloaded. With it the list filters in the browser
   * on every key; without it (not loaded yet, or failed) it searches the
   * server as before. Batches are read live either way.
   */
  catalogue?: PosCatalogue | null;
}

/**
 * F2: the product list, then the batch.
 *
 * Two steps because that is how a counter thinks — which product, then which
 * pack off the shelf. The list is one row per product with what this counter
 * has of it; choosing one opens a small window with its batches, earliest
 * expiry first and already selected, and the quantity.
 *
 * The parent mounts this only while it is open, keyed per opening, so every
 * F2 starts from a clean, loading list — the old lookup kept the previous
 * search's rows on screen for a moment and Enter could add one of them.
 *
 * Several products in one visit, without reopening F2 for each: Enter opens
 * the product's batch window, and its Enter puts the chosen batch and quantity
 * on a "Selected" list inside this window and comes back to the search.
 * Shift+Enter adds the highlighted product straight to the list on its FEFO
 * batch. Batch and quantity stay editable on the list, and F4 (the counter's
 * own "bill it" key) or Ctrl+Enter puts the whole list on the bill from
 * anywhere in the window. In the batch window the same keys add that product
 * and finish, so a single product is still two keys.
 */
export default function PosProductListModal({
  onClose,
  onPickMany,
  pharmacyId,
  priceIncludesGst = false,
  allowNegativeStock = false,
  catalogue = null,
}: PosProductListModalProps) {
  const [query, setQuery] = useState('');
  const [remoteRows, setRows] = useState<PosProduct[]>([]);
  const [remoteTotal, setTotal] = useState(0);
  const [remoteLoading, setIsLoading] = useState(true);
  // The preloaded catalogue, indexed once; each key then filters it locally.
  const index = useMemo(() => (catalogue ? indexCatalogue(catalogue.items) : null), [catalogue]);
  const localRows = useMemo(() => (index ? searchCatalogue(index, query) : null), [index, query]);
  const rows = localRows ?? remoteRows;
  const total = localRows ? localRows.length : remoteTotal;
  const isLoading = localRows ? false : remoteLoading;
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [loadedPages, setLoadedPages] = useState(0);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [picking, setPicking] = useState<PosProduct | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLTableSectionElement>(null);
  const headRef = useRef<HTMLTableSectionElement>(null);
  const endRef = useRef<HTMLTableRowElement>(null);
  // Where the list is scrolled to and how tall it is, for drawing only the rows in view.
  const [viewport, setViewport] = useState({ scrollTop: 0, height: 480, rowHeight: PRODUCT_ROW_HEIGHT });
  // Each new search gets a number, so a slow page from an older search that
  // lands late is dropped instead of being mixed into the new list.
  const searchRef = useRef(0);
  const [picks, setPicks] = useState<PickLine[]>([]);
  const [trayProblem, setTrayProblem] = useState<{ index: number; text: string } | null>(null);
  const [stagingId, setStagingId] = useState<string | null>(null);
  // A tray is several products of work: one stray Esc should not throw it away.
  const [discardArmed, setDiscardArmed] = useState(false);
  const toast = useToast();

  /**
   * Nothing on this pharmacy's shelf, and the counter may not sell into
   * negative stock: say so instead of opening a batch window with nothing to
   * pick from.
   */
  const outOfStockHere = (product: PosProduct) => {
    if (allowNegativeStock || toNumber(product.stockQty) > 0) return false;
    toast.error(`${productLabel(product)} is out of stock at this pharmacy.`);
    return true;
  };

  const openBatches = (product: PosProduct) => {
    if (!outOfStockHere(product)) setPicking(product);
  };

  const stage = async (product: PosProduct) => {
    if (stagingId || outOfStockHere(product)) return;
    setStagingId(product.id);
    setDiscardArmed(false);
    try {
      const batches = await loadSellableRows(product, pharmacyId, allowNegativeStock, priceIncludesGst);
      if (batches.length === 0) {
        setTrayProblem({ index: -1, text: `${productLabel(product)}: no batch can be sold at this pharmacy.` });
        return;
      }
      setPicks((prev) =>
        stagePick(prev, { medicineId: product.id, label: productLabel(product), batches }).list,
      );
      setTrayProblem(null);
    } finally {
      setStagingId(null);
      inputRef.current?.focus();
    }
  };

  /** From the batch window: this product, with a quantity against each batch chosen there. */
  const addToList = (
    product: PosProduct,
    batches: SellableBatch[],
    entries: BatchQty[],
  ): PickLine[] => {
    let next = picks;
    for (const entry of entries) {
      next = stagePick(
        next,
        { medicineId: product.id, label: productLabel(product), batches },
        entry.batchIndex,
        entry.qty,
      ).list;
    }
    setPicks(next);
    setTrayProblem(null);
    setDiscardArmed(false);
    setPicking(null);
    // Back to the search with its text selected, so the next name just types over it.
    requestAnimationFrame(() => inputRef.current?.select());
    return next;
  };

  const updatePick = (index: number, patch: Partial<PickLine>) => {
    setPicks((prev) => prev.map((item, idx) => (idx === index ? { ...item, ...patch } : item)));
    setTrayProblem(null);
  };

  const removePick = (index: number) => {
    setPicks((prev) => prev.filter((_, idx) => idx !== index));
    setTrayProblem(null);
    inputRef.current?.focus();
  };

  const commitPicks = (list: PickLine[] = picks) => {
    if (list.length === 0) return;
    const result = resolvePickList(list, allowNegativeStock);
    if (!result.ok) {
      setTrayProblem({ index: result.index, text: result.problem });
      return;
    }
    onPickMany(result.lines);
  };

  // F4 / Ctrl+Enter finish from wherever the cursor is — the search, a list
  // field, or nowhere. Caught before the focused field sees it, so it acts
  // once. While the batch window is open it handles these keys itself.
  const onFinishKey = useEffectEvent((event: KeyboardEvent) => {
    if (picking) return;
    const isFinish = event.key === 'F4' || (event.key === 'Enter' && (event.ctrlKey || event.metaKey));
    if (!isFinish) return;
    event.preventDefault();
    event.stopPropagation();
    commitPicks();
  });
  useEffect(() => {
    const listener = (event: KeyboardEvent) => onFinishKey(event);
    window.addEventListener('keydown', listener, true);
    return () => window.removeEventListener('keydown', listener, true);
  }, []);

  const fetchPage = useCallback(
    (page: number) => {
      const term = query.trim();
      const params = {
        limit: PRODUCT_PAGE_SIZE,
        page,
        sortBy: 'name:ASC',
        ...(pharmacyId ? { pharmacyId } : {}),
      };
      return term ? inventoryApi.searchMedicines(term, params) : inventoryApi.listMedicines(params);
    },
    [query, pharmacyId],
  );

  const load = useCallback(async () => {
    const search = ++searchRef.current;
    // Searched locally: no request, and nothing to wait for.
    if (index) return;
    setIsLoading(true);
    const result = await fetchPage(1);
    if (search !== searchRef.current) return;
    setRows(result.data);
    setTotal(result.meta.totalItems);
    setLoadedPages(1);
    setSelectedIndex(0);
    listRef.current?.scrollTo({ top: 0 });
    setIsLoading(false);
  }, [fetchPage, index]);

  // Typing is debounced; the first lot comes straight away.
  useDebouncedLoadEffect(load, [load], query && !index ? 250 : 0);

  // A local search starts again at the top on each key, as a server one does.
  useEffect(() => {
    if (index) listRef.current?.scrollTo({ top: 0 });
  }, [index, query]);

  const hasMore = rows.length < total;

  const loadMore = async () => {
    if (isLoading || isLoadingMore || !hasMore) return;
    const search = searchRef.current;
    setIsLoadingMore(true);
    try {
      const result = await fetchPage(loadedPages + 1);
      if (search !== searchRef.current) return;
      setRows((prev) => {
        const seen = new Set(prev.map((row) => row.id));
        return [...prev, ...result.data.filter((row) => !seen.has(row.id))];
      });
      setTotal(result.meta.totalItems);
      setLoadedPages((prev) => prev + 1);
    } finally {
      if (search === searchRef.current) setIsLoadingMore(false);
    }
  };

  const onEndVisible = useEffectEvent(() => void loadMore());

  // The next lot loads as the end of the list scrolls into view.
  useEffect(() => {
    const end = endRef.current;
    if (!end || !hasMore) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) onEndVisible();
      },
      { root: listRef.current, rootMargin: '0px 0px 160px 0px' },
    );
    observer.observe(end);
    return () => observer.disconnect();
  }, [hasMore, rows.length]);

  /**
   * The list's geometry in row terms: how far the first row has scrolled
   * under the sticky header, and how much height is left for rows below it.
   */
  const geometry = useCallback(() => {
    const list = listRef.current;
    if (!list) return null;
    const head = headRef.current?.offsetHeight ?? 0;
    // The first row starts below the list's padding and the header; read from
    // layout rather than from the table body, whose box a sticky header skews.
    const bodyTop = (parseFloat(getComputedStyle(list).paddingTop) || 0) + head;
    return { list, head, bodyTop, rowsTop: list.scrollTop + head - bodyTop, rowsHeight: list.clientHeight - head };
  }, []);

  const measure = useCallback(() => {
    const at = geometry();
    if (!at) return;
    const firstRow = bodyRef.current?.querySelector<HTMLElement>('[data-row-index]');
    const rowHeight = firstRow?.offsetHeight || PRODUCT_ROW_HEIGHT;
    setViewport((prev) =>
      prev.scrollTop === at.rowsTop && prev.height === at.rowsHeight && prev.rowHeight === rowHeight
        ? prev
        : { scrollTop: at.rowsTop, height: at.rowsHeight, rowHeight },
    );
  }, [geometry]);

  // Redrawn on scroll (once a frame) and when the window is resized.
  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    let frame = 0;
    const onScroll = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    };
    list.addEventListener('scroll', onScroll, { passive: true });
    const observer = new ResizeObserver(onScroll);
    observer.observe(list);
    measure();
    return () => {
      cancelAnimationFrame(frame);
      list.removeEventListener('scroll', onScroll);
      observer.disconnect();
    };
  }, [measure, rows.length]);

  const view = virtualWindow({
    count: rows.length,
    rowHeight: viewport.rowHeight,
    scrollTop: viewport.scrollTop,
    viewportHeight: viewport.height,
    overscan: 8,
  });

  // Keyboard moves keep the highlighted row on screen, drawn or not.
  useEffect(() => {
    const at = geometry();
    if (!at) return;
    const target = scrollToRow({
      index: selectedIndex,
      rowHeight: viewport.rowHeight,
      scrollTop: at.rowsTop,
      viewportHeight: at.rowsHeight,
    });
    if (target !== null) at.list.scrollTop = target + at.bodyTop - at.head;
  }, [selectedIndex, geometry, viewport.rowHeight]);

  const moveSelection = (step: number) => {
    const next = Math.max(0, Math.min(selectedIndex + step, rows.length - 1));
    setSelectedIndex(next);
    // Reaching the last few loaded rows by keyboard fetches the next lot.
    if (next >= rows.length - 3) void loadMore();
  };

  const handleKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      moveSelection(1);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      moveSelection(-1);
    } else if (event.key === 'Enter' && event.shiftKey) {
      event.preventDefault();
      const product = rows[selectedIndex];
      if (product && !isLoading) void stage(product);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const product = rows[selectedIndex];
      if (product && !isLoading) openBatches(product);
    } else if (event.key === 'PageDown' || event.key === 'PageUp') {
      event.preventDefault();
      moveSelection(event.key === 'PageDown' ? PRODUCT_JUMP_ROWS : -PRODUCT_JUMP_ROWS);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      if (picks.length > 0 && !discardArmed) {
        setDiscardArmed(true);
        return;
      }
      onClose();
    }
  };

  /**
   * Inside a list field, plain Enter or Esc goes back to the search for the
   * next product (F4 / Ctrl+Enter are caught window-wide above).
   */
  const handleTrayKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'Enter' || event.key === 'Escape') {
      event.preventDefault();
      inputRef.current?.focus();
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-3 backdrop-blur-sm sm:p-6">
      <div className="flex max-h-[85vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-2xl">
        <header className="flex items-center justify-between gap-4 border-b border-border px-6 py-4">
          <div className="flex min-w-0 items-center gap-3.5">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary ring-1 ring-primary/20">
              <Package className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <h2 className="truncate text-lg font-semibold leading-tight tracking-tight text-foreground">Product list</h2>
              <p className="mt-0.5 text-[13px] leading-snug text-muted-foreground">
                <kbd className="rounded-md border border-border bg-muted/50 px-1.5 py-px text-[11px] font-semibold text-primary-emphasis">
                  F2
                </kbd>{' '}
                Pick products
              </p>
            </div>
          </div>
          <div className="flex items-center gap-3 text-xs text-muted-foreground">
            <KeyHint keys="↑↓" label="Move" />
            <KeyHint keys="PgUp/PgDn" label="Jump" />
            <KeyHint keys="Enter" label="Batch & qty" />
            <KeyHint keys="Shift+Enter" label="Quick add" />
            <KeyHint
              keys="F4"
              label={picks.length > 0 ? `Add ${picks.length} to bill` : 'Add all to bill'}
              tone="success"
            />
            <button
              onClick={onClose}
              aria-label="Close"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </header>

        <div className="relative z-20 border-b border-border bg-card px-6 py-4">
          <Search className="pointer-events-none absolute left-9 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <input
            ref={inputRef}
            autoFocus
            type="text"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              if (index) setSelectedIndex(0);
            }}
            onKeyDown={handleKeyDown}
            placeholder="Type to narrow: name, composition, code or barcode…"
            aria-label="Search products"
            className={`${inputClass} pl-10 pr-10`}
          />
          {isLoading && (
            <Loader2 className="w-4 h-4 animate-spin text-primary-emphasis absolute right-9 top-1/2 -translate-y-1/2" />
          )}
        </div>

        <div ref={listRef} className="flex-1 overflow-y-auto px-2 pb-2">
          {/* Fixed columns: rows come and go as the list scrolls, and the
              columns must not shift with whichever happen to be drawn. */}
          <table className="w-full table-fixed text-left border-collapse">
            <colgroup>
              <col style={{ width: '31%' }} />
              <col style={{ width: '9%' }} />
              <col style={{ width: '19%' }} />
              <col style={{ width: '11%' }} />
              <col style={{ width: '9%' }} />
              <col style={{ width: '21%' }} />
            </colgroup>
            <thead ref={headRef} className="sticky top-0 z-10 bg-muted">
              <tr className="border-b border-border bg-muted text-xs font-medium text-muted-foreground">
                <th className="py-2.5 px-3 text-sm!">Product</th>
                <th className="py-2.5 px-3 text-sm!">Pack</th>
                <th className="py-2.5 px-3 text-sm!">Manufacturer</th>
                <th className="py-2.5 px-3 text-sm!">HSN</th>
                <th className="py-2.5 px-3 text-sm! text-center">Available</th>
                <th className="py-2.5 px-3 text-sm! text-right">MRP</th>
              </tr>
            </thead>
            <tbody ref={bodyRef} className="divide-y divide-border text-[13px]">
              {view.padTop > 0 && (
                <tr aria-hidden="true" style={{ height: view.padTop }}>
                  <td colSpan={6} className="p-0" />
                </tr>
              )}
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-muted-foreground">
                    {isLoading ? (
                      <span className="inline-flex items-center gap-2">
                        <Loader2 className="w-4 h-4 animate-spin" /> Loading products…
                      </span>
                    ) : query.trim() ? (
                      `Nothing matches “${query.trim()}”.`
                    ) : (
                      'No products in the catalogue yet.'
                    )}
                  </td>
                </tr>
              ) : (
                rows.slice(view.start, view.end).map((product, offset) => {
                  const index = view.start + offset;
                  const isSelected = index === selectedIndex;
                  const available = toNumber(product.stockQty);
                  const quiet = isSelected ? 'text-foreground' : 'text-muted-foreground';
                  const strength = strengthSuffix(product.name, product.strength);
                  return (
                    <tr
                      key={product.id}
                      data-row-index={index}
                      aria-rowindex={index + 2}
                      style={{ height: viewport.rowHeight }}
                      onClick={(event) => {
                        if (event.shiftKey) void stage(product);
                        else openBatches(product);
                      }}
                      onMouseEnter={() => setSelectedIndex(index)}
                      className={`cursor-pointer transition-colors ${
                        isSelected
                          ? 'bg-primary/10 border-l-4 border-primary text-foreground font-semibold'
                          : 'hover:bg-muted text-foreground'
                      }`}
                    >
                      <td className="py-0.5 px-3">
                        <div className="truncate font-semibold leading-tight" title={product.name}>
                          {product.name}
                          {strength ? ` ${strength}` : ''}
                          {picks.some((pick) => pick.medicineId === product.id) && (
                            <span className="ml-2 rounded-md border border-success/30 bg-success/10 px-1.5 py-0.5 text-[11px] font-semibold text-success-emphasis">
                              Selected
                            </span>
                          )}
                          {stagingId === product.id && (
                            <Loader2 className="ml-2 inline h-3.5 w-3.5 animate-spin text-primary-emphasis" />
                          )}
                        </div>
                      </td>
                      <td className={`truncate py-0.5 px-3 tabular-nums ${quiet}`}>
                        {product.packSize || product.salesUnitLabel || '—'}
                      </td>
                      <td className={`truncate py-0.5 px-3 ${quiet}`} title={product.manufacturer || undefined}>
                        {product.manufacturer || '—'}
                      </td>
                      <td className={`truncate py-0.5 px-3 tabular-nums ${quiet}`}>{product.hsnCode || '—'}</td>
                      <td className="whitespace-nowrap py-0.5 px-3 text-center font-bold tabular-nums">
                        <span
                          className={
                            available <= 0
                              ? 'text-danger-emphasis'
                              : available < 20
                                ? 'text-warning-emphasis'
                                : 'text-success-emphasis'
                          }
                        >
                          {showQty(available, { unitsPerPack: product.unitsPerPurchaseUnit, packLabel: product.purchaseUnitLabel, unitLabel: product.salesUnitLabel })}
                        </span>
                      </td>
                      {/* Sold at MRP, discounted off it at the counter; a rate
                          other than MRP shows under it rather than in a column. */}
                      <td className="py-0.5 px-3 text-right tabular-nums font-bold text-primary-emphasis">
                        {money(product.mrp)}
                        {Math.abs(medicineBilledUnitPrice(product, priceIncludesGst) - Number(product.mrp)) >= 0.005 && (
                          <div className="text-[11px] font-normal text-warning-emphasis">
                            sells at {money(medicineBilledUnitPrice(product, priceIncludesGst))}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
              {view.padBottom > 0 && (
                <tr aria-hidden="true" style={{ height: view.padBottom }}>
                  <td colSpan={6} className="p-0" />
                </tr>
              )}
              {rows.length > 0 && hasMore && (
                <tr ref={endRef}>
                  <td colSpan={6} className="py-3 text-center text-xs text-muted-foreground">
                    {isLoadingMore ? (
                      <span className="inline-flex items-center gap-2">
                        <Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading more…
                      </span>
                    ) : (
                      <button type="button" onClick={() => void loadMore()} className="font-medium text-primary hover:underline">
                        Load more
                      </button>
                    )}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <div className="border-t border-border bg-card px-6 py-2 text-[13px] text-muted-foreground" aria-live="polite">
          {isLoading && rows.length === 0 ? (
            'Loading products…'
          ) : (
            <>
              Showing <span className="font-semibold text-foreground">{count(rows.length)}</span> of{' '}
              <span className="font-semibold text-foreground">{count(total)}</span> products
              {hasMore ? ' · scroll for more' : ''}
            </>
          )}
        </div>

        {(picks.length > 0 || trayProblem) && (
          <div className="border-t border-border bg-muted/40 px-6 py-3">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-[13px] font-semibold text-foreground">
                <ListPlus className="h-4 w-4 text-primary-emphasis" />
                Selected ({picks.length})
                <span className="font-normal text-muted-foreground">
                  &mdash; batch and qty can be changed here; F4 adds all to the bill
                </span>
              </div>
              <button
                onClick={() => commitPicks()}
                disabled={picks.length === 0}
                title="F4 or Ctrl+Enter"
                className={buttonClass.primary}
              >
                <CornerDownLeft className="w-4 h-4" /> Add {picks.length} to bill (F4)
              </button>
            </div>
            {picks.length > 0 && (
              <div className="max-h-52 overflow-y-auto rounded-lg border border-border bg-card">
                <table className="w-full text-left text-[13px]">
                  <tbody className="divide-y divide-border">
                    {picks.map((pick, index) => {
                      const current = pick.batches[pick.batchIndex];
                      const qty = Math.trunc(Number(pick.qty)) || 0;
                      const flagged = trayProblem?.index === index;
                      return (
                        <tr key={`${pick.medicineId}:${index}`} className={flagged ? 'bg-danger/10' : ''}>
                          <td className="py-1.5 px-3 font-semibold text-foreground">{pick.label}</td>
                          <td className="py-1.5 px-2 w-72">
                            <SelectBox
                              compact
                              aria-label={`Batch of ${pick.label}`}
                              value={pick.batchIndex}
                              onChange={(value) => updatePick(index, { batchIndex: Number(value) })}
                              onKeyDown={handleTrayKeyDown}
                            >
                              {pick.batches.map((batch, batchIndex) => (
                                <option key={batch.id} value={batchIndex}>
                                  {batch.batchNumber} · Exp {batch.expiryDate} · {showQty(batch.stockQuantity, batchQtyUnits(batch))} here
                                  {batchIndex === 0 ? ' · FEFO' : ''}
                                </option>
                              ))}
                            </SelectBox>
                          </td>
                          <td className="py-1.5 px-2 w-24">
                            <QtyUnit unit={current?.salesUnitLabel} qty={pick.qty}>
                              <input
                                type="number"
                                min={1}
                                step={current ? packStep(current) : 1}
                                value={pick.qty}
                                onChange={(event) => updatePick(index, { qty: event.target.value })}
                                // Whole-pack items round up to whole packs once the box is left.
                                onBlur={() => {
                                  if (current && packStep(current) > 1 && qty > 0) {
                                    updatePick(index, { qty: String(wholePackQty(current, qty)) });
                                  }
                                }}
                                onKeyDown={handleTrayKeyDown}
                                aria-label={`Quantity of ${pick.label}`}
                                className={`${compactInputClass} text-center font-semibold tabular-nums`}
                              />
                            </QtyUnit>
                          </td>
                          <td className="py-1.5 px-2 text-right tabular-nums font-bold text-primary-emphasis">
                            {current ? money(mrpSafeUnitPrice(current, priceIncludesGst).unitPrice * qty) : '—'}
                          </td>
                          <td className="py-1.5 px-2 w-10 text-right">
                            <button
                              onClick={() => removePick(index)}
                              aria-label={`Remove ${pick.label}`}
                              className="flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-danger-emphasis"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
            {trayProblem && (
              <Notice tone="danger" className="mt-2">
                {trayProblem.text}
              </Notice>
            )}
            {discardArmed && picks.length > 0 && (
              <Notice tone="warning" className="mt-2">
                Press Esc again to close and discard the {picks.length} selected product
                {picks.length === 1 ? '' : 's'}.
              </Notice>
            )}
          </div>
        )}
      </div>

      {picking && (
        <BatchPickWindow
          medicine={picking}
          pharmacyId={pharmacyId}
          priceIncludesGst={priceIncludesGst}
          allowNegativeStock={allowNegativeStock}
          listCount={picks.length}
          onBack={() => {
            setPicking(null);
            inputRef.current?.focus();
          }}
          onAdd={(batches, entries) => {
            addToList(picking, batches, entries);
          }}
          onAddAndFinish={(batches, entries) => {
            commitPicks(addToList(picking, batches, entries));
          }}
        />
      )}
    </div>
  );
}

function productLabel(product: PosProduct): string {
  return nameWithStrength(product.name, product.strength);
}

/**
 * A product's batches this counter can bill, earliest expiry first. Selling
 * beyond stock, an in-date batch with nothing left here can still be billed
 * and goes negative until the next receipt.
 */
async function loadSellableRows(
  medicine: PosProduct,
  pharmacyId: string | undefined,
  allowNegativeStock: boolean,
  priceIncludesGst: boolean,
): Promise<SellableBatch[]> {
  const batches = await loadSellableBatches(medicine, pharmacyId, allowNegativeStock);
  return batches.map((batch) => toSellableBatch(medicine, batch, priceIncludesGst));
}

async function loadSellableBatches(
  medicine: PosProduct,
  pharmacyId: string | undefined,
  allowNegativeStock: boolean,
): Promise<MedicineBatch[]> {
  const sellable = await inventoryApi.listSellableBatches(medicine.id, pharmacyId);
  if (sellable.length > 0 || !allowNegativeStock) return sellable;
  const all = await inventoryApi.listBatches(medicine.id, pharmacyId ? { pharmacyId } : {});
  // Only batches this counter has held: the server carries a sale below zero
  // on those alone, so offering the rest would put a line on the list that
  // checkout then refuses.
  return all.filter(
    (batch) => !batch.isExpired && batch.status === 'Active' && batch.atLocation !== false,
  );
}

/**
 * Loose units in one pack of a batch's item, when it is kept in packs of
 * several (a strip of 10): the batch window then asks packs and loose apart.
 * 1 for anything sold as bought.
 */
function splitPerPack(batch: MedicineBatch | undefined): number {
  const per = Math.max(1, Math.trunc(Number(batch?.unitsPerPurchaseUnit)) || 1);
  return per > 1 && Boolean(batch?.purchaseUnitLabel?.trim()) ? per : 1;
}

function KeyHint({ keys, label, tone }: { keys: string; label: string; tone?: 'success' }) {
  return (
    <span className="hidden sm:inline-flex items-center gap-1">
      <kbd
        className={`rounded-md border border-border bg-muted/50 px-1.5 py-0.5 text-[11px] font-semibold ${
          tone === 'success' ? 'text-success-emphasis' : 'text-primary-emphasis'
        }`}
      >
        {keys}
      </kbd>
      {label}
    </span>
  );
}

/**
 * The small window that follows a product: its batches, earliest expiry first,
 * what each holds here, and a quantity box on every batch — so eight from the
 * batch expiring in March and two from the next one is one visit, not two.
 *
 * The FEFO batch starts at 1 and the rest empty; ↑↓ move between batches.
 * Enter puts every batch with a quantity on the Selected list and returns to
 * the product search; Ctrl+Enter also adds the whole list to the bill. A later
 * batch is an override the cart line then asks a reason for, as the API does.
 */
function BatchPickWindow({
  medicine,
  pharmacyId,
  priceIncludesGst,
  allowNegativeStock,
  listCount,
  onBack,
  onAdd,
  onAddAndFinish,
}: {
  medicine: PosProduct;
  pharmacyId?: string;
  priceIncludesGst: boolean;
  allowNegativeStock: boolean;
  /** Products already on the Selected list, for the finish button. */
  listCount: number;
  onBack: () => void;
  onAdd: (batches: SellableBatch[], entries: BatchQty[]) => void;
  onAddAndFinish: (batches: SellableBatch[], entries: BatchQty[]) => void;
}) {
  const [batches, setBatches] = useState<MedicineBatch[] | null>(null);
  // `qtys` is the loose part each batch sells; for an item kept in packs of
  // several, `packs` is the whole packs on top ("1 strip + 3" is 8 capsules).
  const [qtys, setQtys] = useState<string[]>([]);
  const [packs, setPacks] = useState<string[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  const qtyRefs = useRef<Array<HTMLInputElement | null>>([]);

  // Esc belongs to this window while it is open, wherever focus is. With no
  // sellable batch there is no quantity box to hold focus, and Esc used to
  // reach the product list behind and close the whole F2 window.
  const onEscape = useEffectEvent((event: KeyboardEvent) => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    onBack();
  });
  useEffect(() => {
    const listener = (event: KeyboardEvent) => onEscape(event);
    window.addEventListener('keydown', listener, true);
    return () => window.removeEventListener('keydown', listener, true);
  }, []);

  const load = useCallback(async () => {
    const loaded = await loadSellableBatches(medicine, pharmacyId, allowNegativeStock);
    setBatches(loaded);
    // A strip item starts at one strip; anything else at one unit.
    const startInPacks = splitPerPack(loaded[0]) > 1;
    setPacks(loaded.map((_, index) => (index === 0 && startInPacks ? '1' : '')));
    setQtys(loaded.map((_, index) => (index === 0 && !startInPacks ? '1' : '')));
  }, [medicine, pharmacyId, allowNegativeStock]);

  useLoadEffect(load, [load]);

  // The caret goes to the first quantity once the batches are on screen. It
  // used to be only selected, from before the rows rendered, and stayed in the
  // product search behind.
  useEffect(() => {
    if (batches?.length) focusQty(0);
  }, [batches]);

  const rows = (batches ?? []).map((batch) => toSellableBatch(medicine, batch, priceIncludesGst));
  const perPack = splitPerPack(batches?.[0]);
  // Not sold loose: whole packs only, so the loose box is not offered.
  const packsOnly = perPack > 1 && batches?.[0]?.looseSaleAllowed === false;
  const packLabel = batches?.[0]?.purchaseUnitLabel ?? '';
  const whole = (value: string | undefined) => Math.max(0, Math.trunc(Number(value))) || 0;
  // What each batch sells, in loose units: the packs and the loose part together.
  const totals = qtys.map((value, index) => {
    const total = whole(packs[index]) * perPack + whole(value);
    return total > 0 ? String(total) : value;
  });
  const unitTotal = totals.reduce((sum, value) => sum + whole(value), 0);
  const qtyUnits: QtyUnits = { unitsPerPack: perPack, packLabel, unitLabel: medicine.salesUnitLabel || 'unit' };
  const batchCount = totals.filter((value) => whole(value) > 0).length;

  const add = (finish = false) => {
    const result = readBatchQtys(rows, totals, allowNegativeStock);
    if (!result.ok) {
      setProblem(result.problem);
      if (result.index >= 0) focusQty(result.index);
      return;
    }
    (finish ? onAddAndFinish : onAdd)(rows, result.entries);
  };

  function focusQty(index: number) {
    const input = qtyRefs.current[index];
    input?.focus();
    input?.select();
  }

  const focusRow = (index: number) => {
    const target = Math.max(0, Math.min(index, rows.length - 1));
    focusQty(target);
  };

  const handleKeyDown = (index: number) => (event: React.KeyboardEvent) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      focusRow(index + 1);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      focusRow(index - 1);
    } else if (event.key === 'F4') {
      event.preventDefault();
      add(true);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      add(event.ctrlKey || event.metaKey);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      onBack();
    }
  };

  const strength = strengthSuffix(medicine.name, medicine.strength);

  return (
    <div className="fixed inset-0 z-60 flex items-center justify-center bg-black/30 p-3 sm:p-6">
      <div
        role="dialog"
        aria-label={`Batches of ${medicine.name}`}
        className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-2xl"
      >
        <div className="flex items-start justify-between gap-3 border-b border-border px-6 py-4">
          <div className="flex min-w-0 items-start gap-3.5">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary ring-1 ring-primary/20">
              <Package className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <div className="truncate text-lg font-semibold leading-tight tracking-tight text-foreground">
                {medicine.name}
                {strength ? ` ${strength}` : ''}
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-2 text-[13px] text-muted-foreground">
                <span>Pack {medicine.packSize || medicine.salesUnitLabel || '—'}</span>
                <span>&bull; HSN {medicine.hsnCode || '—'}</span>
                <span>&bull; GST {toNumber(medicine.gstPercent)}%</span>
                <span className="font-semibold text-foreground">
                  &bull; Available here {showQty(toNumber(medicine.stockQty), qtyUnits)}
                </span>
              </div>
            </div>
          </div>
          <button
            onClick={onBack}
            aria-label="Back to product list"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="max-h-80 overflow-y-auto">
          <table className="w-full text-left text-[13px]">
            <thead>
              <tr className="sticky top-0 z-10 border-b border-border bg-muted text-xs font-medium text-muted-foreground">
                <th className="py-2 px-3">Batch</th>
                <th className="py-2 px-3">Expiry</th>
                <th className="py-2 px-3 text-center">Available</th>
                <th className="py-2 px-3 text-right">MRP</th>
                <th className={`py-2 px-3 text-center ${perPack > 1 ? 'w-72' : 'w-28'}`}>Qty to sell</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {batches === null ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-muted-foreground">
                    <span className="inline-flex items-center gap-2">
                      <Loader2 className="w-4 h-4 animate-spin" /> Loading batches…
                    </span>
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-muted-foreground">
                    No batch of this product can be sold at this pharmacy.
                  </td>
                </tr>
              ) : (
                rows.map((row, index) => {
                  const hasQty = whole(totals[index]) > 0;
                  return (
                    <tr
                      key={row.id}
                      onClick={() => focusRow(index)}
                      className={`cursor-pointer ${
                        hasQty
                          ? 'bg-primary/10 border-l-4 border-primary font-semibold text-foreground'
                          : 'hover:bg-muted text-foreground'
                      }`}
                    >
                      <td className="py-2 px-3 tabular-nums font-bold text-primary-emphasis">
                        {row.batchNumber}
                        {index === 0 && (
                          <span className="ml-2 rounded-md border border-success/30 bg-success/10 px-1.5 py-0.5 text-[11px] font-semibold text-success-emphasis">
                            FEFO
                          </span>
                        )}
                      </td>
                      <td className="py-2 px-3 tabular-nums">{row.expiryDate}</td>
                      <td className="whitespace-nowrap py-2 px-3 text-center tabular-nums font-bold">
                        <span className={row.stockQuantity <= 0 ? 'text-danger-emphasis' : 'text-success-emphasis'}>
                          {showQty(row.stockQuantity, batchQtyUnits(row))}
                        </span>
                      </td>
                      <td className="py-2 px-3 text-right tabular-nums font-bold text-primary-emphasis">
                        {money(row.mrp)}
                        {Math.abs(mrpSafeUnitPrice(row, priceIncludesGst).unitPrice - Number(row.mrp)) >= 0.005 && (
                          <div className="text-[11px] font-normal text-warning-emphasis">
                            sells at {money(mrpSafeUnitPrice(row, priceIncludesGst).unitPrice)}
                          </div>
                        )}
                      </td>
                      <td className="py-1.5 px-3">
                        <span className={perPack > 1 ? 'flex items-center gap-1.5' : undefined}>
                        {perPack > 1 && (
                          <>
                            <QtyUnit unit={packLabel} qty={packs[index]}>
                              <input
                                ref={(node) => {
                                  qtyRefs.current[index] = node;
                                }}
                                type="number"
                                min={0}
                                step={1}
                                value={packs[index] ?? ''}
                                placeholder="0"
                                onChange={(event) => {
                                  const value = event.target.value;
                                  setPacks((prev) => prev.map((item, idx) => (idx === index ? value : item)));
                                  setProblem(null);
                                }}
                                onFocus={(event) => event.target.select()}
                                onKeyDown={handleKeyDown(index)}
                                aria-label={`Whole ${unitWord(packLabel, 2)} from batch ${row.batchNumber}`}
                                className={`${compactInputClass} text-center font-semibold tabular-nums`}
                              />
                            </QtyUnit>
                            {!packsOnly && <span className="text-muted-foreground">+</span>}
                          </>
                        )}
                        {!packsOnly && (
                        <QtyUnit unit={row.salesUnitLabel} qty={qtys[index]}>
                          <input
                            ref={(node) => {
                              if (perPack <= 1) qtyRefs.current[index] = node;
                            }}
                            type="number"
                            min={0}
                            step={1}
                            value={qtys[index] ?? ''}
                            placeholder="0"
                            onChange={(event) => {
                              const value = event.target.value;
                              setQtys((prev) => prev.map((item, idx) => (idx === index ? value : item)));
                              setProblem(null);
                            }}
                            onFocus={(event) => event.target.select()}
                            onKeyDown={handleKeyDown(index)}
                            aria-label={`Quantity from batch ${row.batchNumber}`}
                            className={`${compactInputClass} text-center font-semibold tabular-nums`}
                          />
                        </QtyUnit>
                        )}
                        </span>
                        {perPack > 1 && whole(packs[index]) > 0 && (
                          <div className="mt-0.5 text-right text-[11px] text-muted-foreground tabular-nums">
                            = {showQty(whole(totals[index]), batchQtyUnits(row), 'loose')}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border bg-card px-6 py-3.5 text-sm">
          <span className="text-[13px] text-muted-foreground">
            <b className="text-foreground tabular-nums">{showQty(unitTotal, qtyUnits)}</b> from{' '}
            <b className="text-foreground tabular-nums">{count(batchCount)}</b> batch{batchCount === 1 ? '' : 'es'}
          </span>
          {problem && (
            <Notice tone="danger" className="flex-1">
              {problem}
            </Notice>
          )}
          <div className="flex items-center gap-2">
            <button
              onClick={() => add(true)}
              disabled={rows.length === 0}
              title="F4 or Ctrl+Enter"
              className={buttonClass.secondary}
            >
              Add &amp; bill {listCount > 0 ? 'all' : 'now'} (F4)
            </button>
            <button
              onClick={() => add()}
              disabled={rows.length === 0}
              title="Enter"
              className={buttonClass.primary}
            >
              <CornerDownLeft className="w-4 h-4" /> Add to list
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
