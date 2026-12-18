'use client';

import React, { useCallback, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Loader2,
  Lock,
  Minus,
  Plus,
  QrCode,
  Search,
  ShoppingCart,
  Tablet,
  Trash2,
} from 'lucide-react';
import { useRBAC } from '@/lib/rbacStore';
import { useToast } from '@/lib/toast';
import { phoneDigits } from '@/lib/contactFields';
import {
  categoryFilter,
  inventoryApi,
  Medicine,
  posApi,
  PosPaymentMethod,
  PosSale,
} from '@/lib/pharmacyApi';
import {
  BilledItem,
  batchQtyUnits,
  packStep,
  priceLine,
  SellableBatch,
  toSellableBatch,
  totalsFor,
} from '@/lib/posTypes';
import { applyQuoteToLines, quoteToCartTotals } from '@/lib/posQuote';
import { usePosQuote } from '@/lib/usePosQuote';
import { count, money, showQty } from '@/lib/format';
import { useDebouncedLoadEffect, useLoadEffect } from '@/lib/useLoadEffect';
import { pageCount } from '@/lib/pagination';
import { usePageState } from '@/lib/usePagination';
import Pagination from '@/components/Pagination';
import { Field, inputClass, Notice } from '@/components/ui/form';

const PAYMENT_METHODS: PosPaymentMethod[] = ['Cash', 'Card', 'UPI'];

/** Multiples of six, so the two- and three-column grids both end on a full row. */
const PRODUCT_PAGE_SIZES = [12, 24, 48, 96] as const;

/**
 * The touch counter.
 *
 * Same checkout as the keyboard-driven POS — the difference is the input, not
 * the rules. Items are tiles instead of a typeahead, and quantity is a pair of
 * big targets instead of a number field.
 */
export default function TabletPosPage() {
  const { activePharmacyId, activeBranch, branches, setActiveBranch, gstProfile, hasAccess } =
    useRBAC();
  const toast = useToast();
  const canBill = hasAccess('CAN_CREATE_POS_BILL');

  const [activeCategory, setActiveCategory] = useState('ALL');
  const [search, setSearch] = useState('');
  const [products, setProducts] = useState<Medicine[]>([]);
  const [productTotal, setProductTotal] = useState(0);
  const [catalogueCategories, setCatalogueCategories] = useState<string[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  const [cart, setCart] = useState<BilledItem[]>([]);
  const [paymentMethod, setPaymentMethod] = useState<PosPaymentMethod>('Cash');
  const [customerName, setCustomerName] = useState('');
  const [customerMobile, setCustomerMobile] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [lastSale, setLastSale] = useState<PosSale | null>(null);

  const scope = activePharmacyId ? { pharmacyId: activePharmacyId } : {};

  // The shelf is paged on the server, and so is the category tab: filtering
  // only the tiles already loaded showed a category's first-page items and
  // called that the category. It used to stop at 60 items with no way on.
  const {
    page: productPageNo,
    pageSize: productPageSize,
    setPage: setProductPage,
    setPageSize: setProductPageSize,
  } = usePageState(
    `${search.trim()}|${activeCategory}|${activePharmacyId ?? ''}`,
    PRODUCT_PAGE_SIZES[1],
  );

  const load = useCallback(async () => {
    if (!canBill) {
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    const params = {
      limit: productPageSize,
      page: productPageNo,
      ...categoryFilter(activeCategory === 'ALL' ? null : activeCategory),
      ...scope,
    };
    const page = search.trim()
      ? await inventoryApi.searchMedicines(search.trim(), params)
      : await inventoryApi.listMedicines({ sortBy: 'name:ASC', ...params });
    const lastPage = pageCount(page.meta.totalItems, productPageSize);
    if (page.data.length === 0 && productPageNo > lastPage) {
      setProductPage(lastPage);
      return;
    }
    setProducts(page.data);
    setProductTotal(page.meta.totalItems);
    setIsLoading(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canBill, search, activePharmacyId, activeCategory, productPageNo, productPageSize]);

  useDebouncedLoadEffect(load, [load], 300);

  // Categories come from the catalogue itself rather than a hard-coded list —
  // a clinic that stocks only dermatology should not see six empty tabs — and
  // from all of it, not from the page of tiles on screen.
  const loadCategories = useCallback(async () => {
    if (!canBill) return;
    const facets = await inventoryApi.medicineFacets();
    setCatalogueCategories((facets?.categories ?? []).map((facet) => facet.value));
  }, [canBill]);

  useLoadEffect(loadCategories, [loadCategories]);

  const categories = useMemo(() => {
    if (catalogueCategories.length > 0) return catalogueCategories;
    // Facets unavailable: the tiles in hand are better than no tabs at all.
    return Array.from(
      new Set(products.map((product) => product.category).filter(Boolean)),
    ).sort();
  }, [catalogueCategories, products]);

  const visible = products;

  const priceIncludesGst = gstProfile.priceIncludesGst;
  // As on the keyboard counter: the server prices the cart, the local sum is
  // only shown until it answers, and charging waits for that answer.
  const previewTotals = totalsFor(cart, gstProfile.roundToRupee);
  const pricing = usePosQuote(cart, { branchId: activeBranch.branchId, enabled: canBill });
  const totals = pricing.quote ? quoteToCartTotals(pricing.quote, cart) : previewTotals;
  const pricedCart = pricing.quote ? applyQuoteToLines(cart, pricing.quote) : cart;

  // Same rule as the keyboard counter: a bill belongs to a counter.
  const mustPickCounter = branches.length > 1 && !activePharmacyId;

  const addProduct = async (product: Medicine) => {
    const existing = cart.find((line) => line.batch.medicineId === product.id);
    if (existing) {
      setCart((prev) =>
        prev.map((line) =>
          line.key === existing.key
            ? priceLine(
                line.batch,
                line.quantity + packStep(line.batch),
                line.discountPercent,
                line.key,
                priceIncludesGst,
              )
            : line,
        ),
      );
      return;
    }

    const batches = await inventoryApi.listSellableBatches(product.id, activePharmacyId);
    if (batches.length === 0) {
      toast.error(`${product.name} has no sellable batch at this pharmacy.`);
      return;
    }
    const batch: SellableBatch = toSellableBatch(product, batches[0], priceIncludesGst);
    setCart((prev) => [...prev, priceLine(batch, packStep(batch), 0, undefined, priceIncludesGst)]);
  };

  const updateQty = (key: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((line) => {
          if (line.key !== key) return line;
          // A whole-pack item steps a pack at a time.
          const next = line.quantity + delta * packStep(line.batch);
          if (next > line.batch.stockQuantity) {
            toast.error(`Only ${showQty(line.batch.stockQuantity, batchQtyUnits(line.batch))} left in that batch.`);
            return line;
          }
          return priceLine(line.batch, next, line.discountPercent, line.key, priceIncludesGst);
        })
        .filter((line) => line.quantity > 0),
    );
  };

  const checkout = async () => {
    if (cart.length === 0) return;
    if (mustPickCounter) {
      toast.error('Pick the counter you are billing from first.');
      return;
    }
    setIsSubmitting(true);
    try {
      const sale = await posApi.checkout({
        customerType: 'walkin',
        paymentMethod,
        customerName: customerName.trim() || 'Walk-in customer',
        customerMobile: customerMobile.trim() || undefined,
        paidAmount: totals.netPayableTotal,
        pharmacyId: activePharmacyId,
        branchId: activeBranch.branchId ?? undefined,
        items: cart.map((line) => ({
          medicineId: line.batch.medicineId,
          qty: line.quantity,
          batchId: line.batch.batchId ?? undefined,
        })),
      });
      setLastSale(sale);
      setCart([]);
      setCustomerName('');
      setCustomerMobile('');
      toast.success(`Invoice ${sale.code} saved — ${money(sale.totalAmount)}.`);
      window.setTimeout(() => setLastSale(null), 6000);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Checkout failed.');
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!canBill) {
    return (
      <div className="p-8 rounded-2xl border border-border bg-card text-center space-y-2 shadow-xs">
        <Lock className="w-10 h-10 mx-auto text-muted-foreground" />
        <h2 className="text-foreground font-semibold">Billing is not part of your role</h2>
      </div>
    );
  }

  return (
    <div className="text-foreground font-sans">
      <div className="flex flex-col lg:flex-row gap-4">
        {/* Catalogue */}
        <div className="flex-1 flex flex-col min-w-0 gap-4">
          <div className="bg-card p-4 rounded-2xl border border-border flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="p-2.5 bg-primary/10 border border-primary/30 rounded-xl text-primary-emphasis">
                <Tablet className="w-6 h-6" />
              </div>
              <div>
                <h1 className="text-lg font-bold text-foreground">Touch counter</h1>
                <p
                  className={`text-xs ${mustPickCounter ? 'text-warning-emphasis font-bold' : 'text-muted-foreground'}`}
                >
                  {mustPickCounter
                    ? 'Pick a pharmacy below before billing'
                    : activeBranch.name}
                </p>
              </div>
            </div>

            <div className="relative flex-1 min-w-56 max-w-md">
              <Search className="pointer-events-none w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <input
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search the shelf…"
                aria-label="Search products"
                className={`${inputClass} pl-9 pr-9`}
              />
              <QrCode className="pointer-events-none w-4 h-4 absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            </div>
          </div>

          {mustPickCounter && (
            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-warning/35 bg-warning/10 p-3">
              <span className="text-[13px] font-semibold text-warning-emphasis">Billing from:</span>
              {branches
                .filter((branch) => branch.id !== 'ALL')
                .map((branch) => (
                  <button
                    key={branch.id}
                    onClick={() => setActiveBranch(branch)}
                    className="inline-flex h-10 items-center rounded-lg bg-warning px-4 text-sm font-semibold text-warning-foreground shadow-sm transition-all hover:brightness-110"
                  >
                    {branch.name}
                  </button>
                ))}
            </div>
          )}

          <div className="flex items-center gap-2 overflow-x-auto pb-1">
            <button
              onClick={() => setActiveCategory('ALL')}
              className={`h-9 whitespace-nowrap rounded-full border px-4 text-[13px] font-medium transition-all ${
                activeCategory === 'ALL'
                  ? 'bg-primary text-primary-foreground border-primary'
                  : 'bg-card text-muted-foreground border-border hover:text-foreground hover:border-muted-foreground/40'
              }`}
            >
              All products
            </button>
            {categories.map((category) => (
              <button
                key={category}
                onClick={() => setActiveCategory(category)}
                className={`h-9 whitespace-nowrap rounded-full border px-4 text-[13px] font-medium transition-all ${
                  activeCategory === category
                    ? 'bg-primary text-primary-foreground border-primary'
                    : 'bg-card text-muted-foreground border-border hover:text-foreground hover:border-muted-foreground/40'
                }`}
              >
                {category}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 md:grid-cols-3 gap-3 max-h-128 overflow-y-auto pr-1">
            {visible.length === 0 ? (
              <div className="col-span-full py-16 text-center text-[13px] text-muted-foreground">
                {isLoading ? 'Loading the shelf…' : 'Nothing matches.'}
              </div>
            ) : (
              visible.map((product) => {
                const outOfStock = product.stockQty <= 0;
                return (
                  <button
                    key={product.id}
                    onClick={() => void addProduct(product)}
                    disabled={outOfStock}
                    className={`p-4 rounded-xl border text-left shadow-xs transition-all ${
                      outOfStock
                        ? 'bg-muted/40 border-border text-muted-foreground cursor-not-allowed'
                        : 'bg-card border-border hover:border-primary hover:shadow-md active:scale-95'
                    }`}
                  >
                    <div className="font-semibold text-foreground text-sm line-clamp-2">{product.name}</div>
                    <div className="text-xs text-muted-foreground mt-0.5">
                      {product.packSize || product.salesUnitLabel}
                    </div>
                    <div className="mt-3 flex items-end justify-between">
                      <span className="text-primary-emphasis font-bold tabular-nums">
                        {money(product.mrp)}
                      </span>
                      <span
                        className={`text-xs tabular-nums ${
                          outOfStock ? 'text-danger-emphasis' : 'text-muted-foreground'
                        }`}
                      >
                        {outOfStock ? 'out of stock' : `${showQty(product.stockQty, { unitsPerPack: product.unitsPerPurchaseUnit, packLabel: product.purchaseUnitLabel, unitLabel: product.salesUnitLabel })} left`}
                      </span>
                    </div>
                  </button>
                );
              })
            )}
          </div>
          <Pagination
            page={productPageNo}
            pageSize={productPageSize}
            total={productTotal}
            onPageChange={setProductPage}
            onPageSizeChange={setProductPageSize}
            pageSizeOptions={PRODUCT_PAGE_SIZES}
            noun="products"
            isLoading={isLoading}
            className="px-0 pb-0"
          />
        </div>

        {/* Cart */}
        <div className="w-full lg:w-96 shrink-0 bg-card rounded-2xl border border-border flex flex-col">
          <div className="px-5 py-4 border-b border-border flex items-center justify-between">
            <h2 className="font-semibold text-foreground text-[15px] flex items-center gap-2">
              <ShoppingCart className="w-4 h-4 text-primary-emphasis" /> Cart ({count(cart.length)})
            </h2>
            {cart.length > 0 && (
              <button
                onClick={() => setCart([])}
                className="text-[13px] text-danger-emphasis font-medium hover:underline"
              >
                Clear
              </button>
            )}
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-3 max-h-72">
            {cart.length === 0 ? (
              <p className="py-12 text-center text-[13px] text-muted-foreground">
                Tap a product to start a bill.
              </p>
            ) : (
              pricedCart.map((line) => (
                <div
                  key={line.key}
                  className="p-3 bg-card border border-border rounded-xl shadow-xs space-y-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-semibold text-foreground text-[13px] truncate">
                        {line.batch.medicineName}
                      </div>
                      <div className="text-xs text-muted-foreground tabular-nums">
                        batch {line.batch.batchNumber} &bull; {line.batch.expiryDate}
                      </div>
                    </div>
                    <button
                      onClick={() => setCart((prev) => prev.filter((row) => row.key !== line.key))}
                      aria-label="Remove"
                      className="p-1.5 text-danger-emphasis hover:bg-danger/10 rounded-md shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <div className="flex items-center justify-between">
                    <div className="inline-flex items-center bg-card border border-border rounded-lg">
                      <button
                        onClick={() => updateQty(line.key, -1)}
                        aria-label="Decrease"
                        className="p-2 text-foreground hover:text-foreground"
                      >
                        <Minus className="w-4 h-4" />
                      </button>
                      <span className="whitespace-nowrap px-3 tabular-nums font-bold text-primary-emphasis">
                        {showQty(line.quantity, batchQtyUnits(line.batch))}
                      </span>
                      <button
                        onClick={() => updateQty(line.key, 1)}
                        aria-label="Increase"
                        className="p-2 text-foreground hover:text-foreground"
                      >
                        <Plus className="w-4 h-4" />
                      </button>
                    </div>
                    <span className="tabular-nums font-semibold text-primary-emphasis">
                      {money(line.netAmount)}
                    </span>
                  </div>
                </div>
              ))
            )}
          </div>

          <div className="p-5 border-t border-border space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <Field label="Customer">
                <input
                  value={customerName}
                  onChange={(event) => setCustomerName(event.target.value)}
                  placeholder="Customer name"
                  aria-label="Customer name"
                  className={inputClass}
                />
              </Field>
              <Field label="Mobile">
                <input
                  type="tel"
                  value={customerMobile}
                  onChange={(event) => setCustomerMobile(phoneDigits(event.target.value))}
                  placeholder="Mobile"
                  aria-label="Customer mobile"
                  className={`${inputClass} tabular-nums`}
                />
              </Field>
            </div>

            <div className="grid grid-cols-3 gap-2 text-sm font-semibold">
              {PAYMENT_METHODS.map((method) => (
                <button
                  key={method}
                  onClick={() => setPaymentMethod(method)}
                  className={`h-11 rounded-lg border transition-all ${
                    paymentMethod === method
                      ? 'bg-info text-info-foreground border-info shadow-sm'
                      : 'bg-card text-foreground border-border hover:bg-muted'
                  }`}
                >
                  {method}
                </button>
              ))}
            </div>

            <div className="space-y-1.5 text-[13px] tabular-nums">
              <div className="flex justify-between text-muted-foreground">
                <span>Taxable</span>
                <span>{money(totals.taxableValue)}</span>
              </div>
              <div className="flex justify-between text-muted-foreground">
                <span>GST</span>
                <span>{money(totals.cgstTotal + totals.sgstTotal)}</span>
              </div>
              <div className="flex justify-between text-foreground font-bold text-lg pt-2 border-t border-border">
                <span>Total</span>
                <span className="text-success-emphasis">{money(totals.netPayableTotal)}</span>
              </div>
            </div>

            <button
              onClick={() => void checkout()}
              disabled={cart.length === 0 || isSubmitting || mustPickCounter || pricing.isPending}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl px-4 text-base font-semibold shadow-sm transition-all hover:shadow-md hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-60 h-13 bg-success text-success-foreground"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" /> Saving…
                </>
              ) : (
                <>
                  <CheckCircle2 className="w-4 h-4" /> Charge {money(totals.netPayableTotal)}
                </>
              )}
            </button>

            {lastSale && (
              <Notice tone="success" icon={CheckCircle2} className="tabular-nums">
                Saved {lastSale.code} &bull; {money(lastSale.totalAmount)}
              </Notice>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
