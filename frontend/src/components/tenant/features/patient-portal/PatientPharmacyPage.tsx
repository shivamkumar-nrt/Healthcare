"use client";

import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm, useWatch } from "react-hook-form";
import {
  CreditCard,
  Info,
  Loader2,
  Minus,
  Pill,
  Plus,
  ShoppingBag,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { PortalPageHead } from "@/components/tenant/features/patient-portal/mobile/portal-mobile-ui";
import {
  PORTAL_MARK_TONE,
  PortalCategoryTag,
  PortalChips,
  PortalDesktopShell,
  PortalPanel,
  PortalRegister,
  PortalRegisterEmpty,
  PortalRegisterRow,
  PortalSearch,
} from "@/components/tenant/features/patient-portal/desktop/portal-desktop-ui";
import {
  addToPharmacyCart,
  describePharmacyOrderStatus,
  estimatePharmacyDeliveryCharge,
  pharmacyCartCount,
  pharmacyCartGoodsTotal,
  pharmacyOrderRoundOff,
  pharmacyUnitPrice,
  setPharmacyCartQty,
  type PharmacyCartLine,
} from "@/components/tenant/features/patient-portal/patient-pharmacy.helpers";
import {
  EMPTY_PHARMACY_CHECKOUT,
  PATIENT_PHARMACY_MAX_LENGTHS,
  buildPatientPharmacyOrderPayload,
  patientPharmacyCheckoutSchema,
  resolvePatientPharmacyServerErrorField,
  stripServerFieldPrefix,
  type PatientPharmacyCheckoutValues,
} from "@/components/tenant/features/patient-portal/patient-pharmacy.validation";
import { usePatientStorefront } from "@/components/tenant/features/patient-portal/use-patient-storefront";
import { formatCurrencyAmount } from "@/lib/currency-format";
import { patientPortalRoutes } from "@/lib/patient-portal-paths";
import {
  cancelPatientPharmacyOrder,
  getPatientPharmacyCatalogue,
  getPatientPharmacyOrders,
  placePatientPharmacyOrder,
  type PatientPharmacyCatalogueItem,
  type PatientPharmacyOrder,
  type PatientStorefront,
} from "@/services/patient-pharmacy.service";

const money = (value: number) => formatCurrencyAmount(value, "INR");

function toShortDate(value: string): string {
  return new Date(value).toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
  });
}

function toDateTime(value: string): string {
  return new Date(value).toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

type PharmacyTab = "shop" | "orders";

/**
 * Order OTC medicines from the clinic's pharmacy.
 *
 * Built from the portal's own desktop vocabulary (shell, panel, chips,
 * register) so it reads as another tab of the same record. The page renders
 * nothing to order from while the clinic's storefront is closed — the nav
 * entry is hidden too, so this only shows on a direct link.
 */
export function PatientPharmacyPage() {
  // The portal's clinic hint, as the shell reads it; the backend resolves it
  // against the patient's own clinics only.
  const tenantSlug = useSearchParams().get("tenantSlug");
  const storefrontState = usePatientStorefront(tenantSlug);
  const storefront =
    storefrontState.status === "ready" && storefrontState.storefront.enabled
      ? storefrontState.storefront
      : null;

  const [tab, setTab] = useState<PharmacyTab>("shop");
  const [cart, setCart] = useState<PharmacyCartLine[]>([]);
  const [placed, setPlaced] = useState<PatientPharmacyOrder | null>(null);
  const [ordersVersion, setOrdersVersion] = useState(0);

  return (
    <>
      <div className="lg:hidden">
        <PortalPageHead title="Pharmacy" backHref={patientPortalRoutes.home} />
      </div>

      <PortalDesktopShell eyebrow="Pharmacy" desktopOnly={false}>
        {storefrontState.status === "loading" ? (
          <PortalRegister>
            <PortalRegisterEmpty>Loading the pharmacy…</PortalRegisterEmpty>
          </PortalRegister>
        ) : !storefront ? (
          <PortalRegister>
            <PortalRegisterEmpty>
              Online ordering is not available at this clinic. Please visit the
              pharmacy counter.
            </PortalRegisterEmpty>
          </PortalRegister>
        ) : (
          <>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
              <PortalChips
                chips={[
                  {
                    id: "shop",
                    label: "Order medicines",
                    count: pharmacyCartCount(cart) || undefined,
                  },
                  { id: "orders", label: "My orders" },
                ]}
                activeId={tab}
                onSelect={(id) => setTab(id as PharmacyTab)}
                className="flex flex-wrap gap-[7px]"
              />
            </div>

            {placed ? (
              <OrderPlacedPanel
                order={placed}
                onDismiss={() => setPlaced(null)}
              />
            ) : null}

            {tab === "shop" ? (
              <ShopView
                tenantSlug={tenantSlug}
                storefront={storefront}
                cart={cart}
                onCartChange={setCart}
                onPlaced={(order) => {
                  setPlaced(order);
                  setCart([]);
                  setOrdersVersion((value) => value + 1);
                  setTab("orders");
                }}
              />
            ) : (
              <OrdersView version={ordersVersion} tenantSlug={tenantSlug} />
            )}
          </>
        )}
      </PortalDesktopShell>
    </>
  );
}

function OrderPlacedPanel({
  order,
  onDismiss,
}: {
  order: PatientPharmacyOrder;
  onDismiss: () => void;
}) {
  const status = describePharmacyOrderStatus(order);
  return (
    <PortalPanel
      title="Order placed"
      className="mb-4 px-[18px] py-4"
      action={
        <button
          type="button"
          className="text-[0.6875rem] text-gray-500 hover:underline dark:text-zinc-400"
          onClick={onDismiss}
        >
          Dismiss
        </button>
      }
    >
      <p className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
        {order.code} · {money(order.totalAmount)}
      </p>
      <p className="mt-1 text-[0.75rem] text-gray-500 dark:text-zinc-400">
        {status.label}. Held for you until {toDateTime(order.holdUntil)}.
        {order.deliveryCharge > 0
          ? ` Includes ${money(order.deliveryCharge)} delivery.`
          : ""}
      </p>
      {order.paymentLinkUrl ? (
        <Button
          asChild
          size="sm"
          className="mt-3 rounded-lg bg-[var(--brand-primary)] text-white hover:bg-[var(--brand-primary-hover)]"
        >
          <a href={order.paymentLinkUrl} target="_blank" rel="noopener noreferrer">
            <CreditCard className="mr-1.5 h-3.5 w-3.5" /> Pay{" "}
            {money(order.totalAmount)} now
          </a>
        </Button>
      ) : null}
    </PortalPanel>
  );
}

function ShopView({
  tenantSlug,
  storefront,
  cart,
  onCartChange,
  onPlaced,
}: {
  tenantSlug: string | null;
  storefront: PatientStorefront;
  cart: PharmacyCartLine[];
  onCartChange: (cart: PharmacyCartLine[]) => void;
  onPlaced: (order: PatientPharmacyOrder) => void;
}) {
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [items, setItems] = useState<PatientPharmacyCatalogueItem[]>([]);
  const [totalPages, setTotalPages] = useState(1);
  const [loadError, setLoadError] = useState<string | null>(null);
  // Loading is derived: the page is loading until the latest request's key is
  // the one whose result is on screen.
  const requestKey = `${page}|${search}|${tenantSlug ?? ""}`;
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const loading = loadedKey !== requestKey;

  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(() => {
      getPatientPharmacyCatalogue({ page, search, tenantSlug })
        .then((result) => {
          if (!active) return;
          setItems(result.data ?? []);
          setTotalPages(Math.max(1, result.meta?.totalPages ?? 1));
          setLoadError(null);
        })
        .catch((error: unknown) => {
          if (!active) return;
          setItems([]);
          setLoadError(
            error instanceof Error ? error.message : "Could not load medicines",
          );
        })
        .finally(() => {
          if (active) setLoadedKey(requestKey);
        });
    }, 250);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [page, search, tenantSlug, requestKey]);

  const qtyInCart = (id: string) =>
    cart.find((line) => line.medicineId === id)?.qty ?? 0;

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
      <div className="min-w-0">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <p className="flex items-center gap-1.5 text-[0.71875rem] text-gray-500 dark:text-zinc-400">
            <Info className="h-3.5 w-3.5 shrink-0" />
            Over-the-counter medicines only. Prescription medicines are
            available at the pharmacy counter with a prescription.
          </p>
          <PortalSearch
            value={search}
            onChange={(value) => {
              setSearch(value);
              setPage(1);
            }}
            placeholder="Search medicines…"
          />
        </div>

        {loading && items.length === 0 ? (
          <PortalRegister>
            <PortalRegisterEmpty>Loading medicines…</PortalRegisterEmpty>
          </PortalRegister>
        ) : loadError ? (
          <PortalRegister>
            <PortalRegisterEmpty>{loadError}</PortalRegisterEmpty>
          </PortalRegister>
        ) : items.length === 0 ? (
          <PortalRegister>
            <PortalRegisterEmpty>
              {search
                ? "No medicines match that search."
                : "The pharmacy has not listed any medicines online yet."}
            </PortalRegisterEmpty>
          </PortalRegister>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {items.map((item) => {
              const inCart = qtyInCart(item.id);
              return (
                <PortalPanel key={item.id} className="flex flex-col px-[18px] py-4">
                  <div className="flex items-start gap-2.5">
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--brand-primary)]/10">
                      <Pill className="h-4 w-4 text-[var(--brand-primary)]" />
                    </div>
                    <div className="min-w-0">
                      <p
                        className="text-sm text-gray-900 dark:text-white"
                        style={{ fontWeight: 500 }}
                      >
                        {item.name}
                        {item.strength ? ` ${item.strength}` : ""}
                      </p>
                      <p className="text-[0.6875rem] text-gray-500 dark:text-zinc-400">
                        {[item.dosageForm, item.packSize, item.manufacturer]
                          .filter(Boolean)
                          .join(" · ")}
                      </p>
                    </div>
                  </div>
                  <div className="mt-3 flex items-end justify-between gap-2">
                    <div>
                      <p
                        className="text-sm text-gray-900 dark:text-white"
                        style={{ fontWeight: 600 }}
                      >
                        {money(pharmacyUnitPrice(item))}
                      </p>
                      {item.mrp > pharmacyUnitPrice(item) ? (
                        <p className="text-[0.625rem] text-gray-400 line-through">
                          MRP {money(item.mrp)}
                        </p>
                      ) : null}
                    </div>
                    {!item.inStock ? (
                      <span
                        className={`text-[0.6875rem] ${PORTAL_MARK_TONE.critical}`}
                        style={{ fontWeight: 600 }}
                      >
                        Out of stock
                      </span>
                    ) : inCart > 0 ? (
                      <QtyStepper
                        qty={inCart}
                        onChange={(qty) =>
                          onCartChange(setPharmacyCartQty(cart, item.id, qty))
                        }
                      />
                    ) : (
                      <Button
                        size="sm"
                        variant="outline"
                        className="rounded-lg"
                        onClick={() => onCartChange(addToPharmacyCart(cart, item))}
                      >
                        <Plus className="mr-1 h-3.5 w-3.5" /> Add
                      </Button>
                    )}
                  </div>
                </PortalPanel>
              );
            })}
          </div>
        )}

        {totalPages > 1 ? (
          <div className="mt-3 flex items-center justify-end gap-2 text-[0.71875rem] text-gray-500 dark:text-zinc-400">
            <Button
              size="sm"
              variant="outline"
              className="rounded-lg"
              disabled={page <= 1 || loading}
              onClick={() => setPage((value) => Math.max(1, value - 1))}
            >
              Previous
            </Button>
            <span>
              Page {page} of {totalPages}
            </span>
            <Button
              size="sm"
              variant="outline"
              className="rounded-lg"
              disabled={page >= totalPages || loading}
              onClick={() => setPage((value) => value + 1)}
            >
              Next
            </Button>
          </div>
        ) : null}
      </div>

      <CartPanel
        tenantSlug={tenantSlug}
        storefront={storefront}
        cart={cart}
        onCartChange={onCartChange}
        onPlaced={onPlaced}
      />
    </div>
  );
}

function QtyStepper({
  qty,
  onChange,
}: {
  qty: number;
  onChange: (qty: number) => void;
}) {
  return (
    <div className="inline-flex items-center rounded-lg border border-gray-200 dark:border-zinc-700">
      <button
        type="button"
        aria-label="Decrease quantity"
        className="flex h-8 w-8 items-center justify-center text-gray-500 hover:text-gray-900 dark:text-zinc-400"
        onClick={() => onChange(qty - 1)}
      >
        {qty <= 1 ? <Trash2 className="h-3.5 w-3.5" /> : <Minus className="h-3.5 w-3.5" />}
      </button>
      <span
        className="w-7 text-center text-[0.8125rem] tabular-nums text-gray-900 dark:text-white"
        style={{ fontWeight: 600 }}
      >
        {qty}
      </span>
      <button
        type="button"
        aria-label="Increase quantity"
        className="flex h-8 w-8 items-center justify-center text-gray-500 hover:text-gray-900 dark:text-zinc-400"
        onClick={() => onChange(qty + 1)}
      >
        <Plus className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}

function RequiredMark() {
  return (
    <span className="text-red-500" aria-hidden>
      *
    </span>
  );
}

function CartPanel({
  tenantSlug,
  storefront,
  cart,
  onCartChange,
  onPlaced,
}: {
  tenantSlug: string | null;
  storefront: PatientStorefront;
  cart: PharmacyCartLine[];
  onCartChange: (cart: PharmacyCartLine[]) => void;
  onPlaced: (order: PatientPharmacyOrder) => void;
}) {
  const defaultFulfilment = storefront.allowPickup ? "pickup" : "delivery";
  const {
    register,
    handleSubmit,
    setError,
    setValue,
    reset,
    control,
    formState: { errors, isSubmitting },
  } = useForm<PatientPharmacyCheckoutValues>({
    resolver: zodResolver(patientPharmacyCheckoutSchema),
    defaultValues: { ...EMPTY_PHARMACY_CHECKOUT, fulfilment: defaultFulfilment },
  });
  const fulfilment = useWatch({ control, name: "fulfilment" });

  // Lines at the server's GST-inclusive unit price, rounded as the bill is.
  const goods = pharmacyCartGoodsTotal(cart, storefront.roundToRupee !== false);
  const subtotal = goods.total;
  const deliveryCharge = estimatePharmacyDeliveryCharge(fulfilment, subtotal, storefront);
  const belowMinimum = subtotal < storefront.minOrderValue;

  const onSubmit = useCallback(
    async (values: PatientPharmacyCheckoutValues) => {
      if (cart.length === 0 || belowMinimum) {
        return;
      }
      try {
        const order = await placePatientPharmacyOrder(
          buildPatientPharmacyOrderPayload(values, cart),
          tenantSlug,
        );
        toast.success(`Order ${order.code} placed`);
        reset({ ...EMPTY_PHARMACY_CHECKOUT, fulfilment: values.fulfilment });
        onPlaced(order);
      } catch (error) {
        const message =
          error instanceof Error ? error.message : "Could not place the order";
        const field = resolvePatientPharmacyServerErrorField(message);
        if (field) {
          setError(
            field,
            { type: "server", message: stripServerFieldPrefix(message) },
            { shouldFocus: true },
          );
        } else {
          toast.error(stripServerFieldPrefix(message));
        }
      }
    },
    [belowMinimum, cart, onPlaced, reset, setError, tenantSlug],
  );

  return (
    <PortalPanel title="Your cart" className="h-fit px-[18px] py-4 lg:sticky lg:top-4">
      {cart.length === 0 ? (
        <p className="py-4 text-center text-[0.75rem] text-gray-500 dark:text-zinc-400">
          <ShoppingBag className="mx-auto mb-1.5 h-5 w-5 text-gray-300 dark:text-zinc-600" />
          Add medicines to start an order.
        </p>
      ) : (
        <form noValidate onSubmit={handleSubmit(onSubmit)} className="space-y-3">
          <ul className="divide-y divide-dashed divide-gray-200 dark:divide-zinc-800">
            {cart.map((line) => (
              <li
                key={line.medicineId}
                className="flex items-center justify-between gap-2 py-2 text-[0.8125rem]"
              >
                <span className="min-w-0 flex-1 truncate text-gray-900 dark:text-white">
                  {line.name}
                </span>
                <QtyStepper
                  qty={line.qty}
                  onChange={(qty) =>
                    onCartChange(setPharmacyCartQty(cart, line.medicineId, qty))
                  }
                />
              </li>
            ))}
          </ul>

          <div>
            <p
              className="mb-1.5 text-[0.625rem] uppercase tracking-wider text-gray-400"
              style={{ fontWeight: 600 }}
            >
              How would you like it? <RequiredMark />
            </p>
            <PortalChips
              chips={[
                ...(storefront.allowPickup
                  ? [{ id: "pickup", label: "Pickup" }]
                  : []),
                ...(storefront.allowHomeDelivery
                  ? [{ id: "delivery", label: "Home delivery" }]
                  : []),
              ]}
              activeId={fulfilment}
              onSelect={(id) =>
                setValue("fulfilment", id as PatientPharmacyCheckoutValues["fulfilment"], {
                  shouldValidate: true,
                })
              }
              className="flex flex-wrap gap-[7px]"
            />
            {errors.fulfilment?.message ? (
              <p className="mt-1 text-xs text-red-500">{errors.fulfilment.message}</p>
            ) : null}
          </div>

          {fulfilment === "delivery" ? (
            <>
              <div>
                <label
                  htmlFor="pharmacy-address"
                  className="mb-1 block text-[0.625rem] uppercase tracking-wider text-gray-400"
                  style={{ fontWeight: 600 }}
                >
                  Delivery address <RequiredMark />
                </label>
                <Textarea
                  id="pharmacy-address"
                  rows={3}
                  maxLength={PATIENT_PHARMACY_MAX_LENGTHS.address}
                  aria-invalid={Boolean(errors.address)}
                  className="text-sm"
                  {...register("address")}
                />
                {errors.address?.message ? (
                  <p className="mt-1 text-xs text-red-500">{errors.address.message}</p>
                ) : null}
              </div>
              <div>
                <label
                  htmlFor="pharmacy-pincode"
                  className="mb-1 block text-[0.625rem] uppercase tracking-wider text-gray-400"
                  style={{ fontWeight: 600 }}
                >
                  PIN code <RequiredMark />
                </label>
                <Input
                  id="pharmacy-pincode"
                  inputMode="numeric"
                  autoComplete="postal-code"
                  maxLength={6}
                  aria-invalid={Boolean(errors.pincode)}
                  className="h-8 text-sm"
                  {...register("pincode")}
                />
                {errors.pincode?.message ? (
                  <p className="mt-1 text-xs text-red-500">{errors.pincode.message}</p>
                ) : storefront.restrictsPincodes ? (
                  <p className="mt-1 text-[0.6875rem] text-gray-500 dark:text-zinc-400">
                    Delivery is available to selected PIN codes only.
                  </p>
                ) : null}
              </div>
            </>
          ) : null}

          <div>
            <label
              htmlFor="pharmacy-notes"
              className="mb-1 block text-[0.625rem] uppercase tracking-wider text-gray-400"
              style={{ fontWeight: 600 }}
            >
              Note for the pharmacy
            </label>
            <Input
              id="pharmacy-notes"
              maxLength={PATIENT_PHARMACY_MAX_LENGTHS.notes}
              aria-invalid={Boolean(errors.notes)}
              className="h-8 text-sm"
              {...register("notes")}
            />
            {errors.notes?.message ? (
              <p className="mt-1 text-xs text-red-500">{errors.notes.message}</p>
            ) : null}
          </div>

          <dl className="space-y-1 border-t border-gray-100 pt-3 text-[0.75rem] dark:border-zinc-800">
            <div className="flex justify-between text-gray-500 dark:text-zinc-400">
              <dt>Medicines (incl. GST)</dt>
              <dd className="tabular-nums">{money(goods.lines)}</dd>
            </div>
            {goods.roundOff !== 0 ? (
              <div className="flex justify-between text-gray-500 dark:text-zinc-400">
                <dt>Round off</dt>
                <dd className="tabular-nums">{money(goods.roundOff)}</dd>
              </div>
            ) : null}
            {fulfilment === "delivery" ? (
              <div className="flex justify-between text-gray-500 dark:text-zinc-400">
                <dt>Delivery</dt>
                <dd className="tabular-nums">
                  {deliveryCharge > 0 ? money(deliveryCharge) : "Free"}
                </dd>
              </div>
            ) : null}
            <div
              className="flex justify-between text-sm text-gray-900 dark:text-white"
              style={{ fontWeight: 600 }}
            >
              <dt>Estimated total</dt>
              <dd className="tabular-nums">{money(subtotal + deliveryCharge)}</dd>
            </div>
          </dl>

          {belowMinimum ? (
            <p className={`text-[0.6875rem] ${PORTAL_MARK_TONE.warning}`}>
              The minimum online order is {money(storefront.minOrderValue)}.
            </p>
          ) : null}
          {storefront.notes ? (
            <p className="text-[0.6875rem] text-gray-500 dark:text-zinc-400">
              {storefront.notes}
            </p>
          ) : null}

          <Button
            type="submit"
            className="w-full rounded-lg bg-[var(--brand-primary)] text-white hover:bg-[var(--brand-primary-hover)]"
            disabled={isSubmitting || belowMinimum}
          >
            {isSubmitting ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : null}
            Place order
          </Button>
          <p className="text-center text-[0.625rem] text-gray-400">
            Final prices are confirmed by the pharmacy when you order.
          </p>
        </form>
      )}
    </PortalPanel>
  );
}

function OrdersView({
  version,
  tenantSlug,
}: {
  version: number;
  tenantSlug: string | null;
}) {
  const [page, setPage] = useState(1);
  const [orders, setOrders] = useState<PatientPharmacyOrder[]>([]);
  const [totalPages, setTotalPages] = useState(1);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const requestKey = `${page}|${version}|${reloadKey}|${tenantSlug ?? ""}`;
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const loading = loadedKey !== requestKey;

  useEffect(() => {
    let active = true;
    getPatientPharmacyOrders(page, tenantSlug)
      .then((result) => {
        if (!active) return;
        setOrders(result.data ?? []);
        setTotalPages(Math.max(1, result.meta?.totalPages ?? 1));
        setLoadError(null);
      })
      .catch((error: unknown) => {
        if (!active) return;
        setOrders([]);
        setLoadError(
          error instanceof Error ? error.message : "Could not load your orders",
        );
      })
      .finally(() => {
        if (active) setLoadedKey(requestKey);
      });
    return () => {
      active = false;
    };
  }, [page, version, reloadKey, tenantSlug, requestKey]);

  const cancelOrder = async (order: PatientPharmacyOrder) => {
    setCancellingId(order.id);
    try {
      await cancelPatientPharmacyOrder(order.id, tenantSlug);
      toast.success(`Order ${order.code} cancelled`);
      setConfirmingId(null);
      setReloadKey((value) => value + 1);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Could not cancel the order",
      );
    } finally {
      setCancellingId(null);
    }
  };

  return (
    <>
      <PortalRegister>
        {loading && orders.length === 0 ? (
          <PortalRegisterEmpty>Loading your orders…</PortalRegisterEmpty>
        ) : loadError ? (
          <PortalRegisterEmpty>{loadError}</PortalRegisterEmpty>
        ) : orders.length === 0 ? (
          <PortalRegisterEmpty>
            Medicines you order online will appear here.
          </PortalRegisterEmpty>
        ) : (
          orders.map((order) => {
            const status = describePharmacyOrderStatus(order);
            const open = openId === order.id;
            const itemCount = order.items.reduce((sum, line) => sum + line.qty, 0);
            return (
              <PortalRegisterRow
                key={order.id}
                date={toShortDate(order.createdAt)}
                category={
                  <PortalCategoryTag tone="prescription" icon={ShoppingBag}>
                    Order
                  </PortalCategoryTag>
                }
                title={`${order.code} · ${itemCount} item${itemCount === 1 ? "" : "s"} · ${money(order.totalAmount)}`}
                marker={
                  <span className={PORTAL_MARK_TONE[status.tone]} style={{ fontWeight: 600 }}>
                    {status.label}
                  </span>
                }
                open={open}
                expandable
                onClick={() => setOpenId(open ? null : order.id)}
              >
                <ul className="space-y-1">
                  {order.items.map((line) => (
                    <li key={line.medicineId} className="flex justify-between gap-3">
                      <span>
                        {line.medicineName} × {line.qty}
                      </span>
                      <span className="tabular-nums">{money(line.amount)}</span>
                    </li>
                  ))}
                </ul>
                <p className="mt-2 text-[0.71875rem] text-gray-500 dark:text-zinc-400">
                  {order.fulfilment === "delivery"
                    ? `Home delivery${order.pincode ? ` · ${order.pincode}` : ""}`
                    : "Pickup at the pharmacy"}
                  {pharmacyOrderRoundOff(order) !== 0
                    ? ` · Round off ${money(pharmacyOrderRoundOff(order))}`
                    : ""}
                  {order.deliveryCharge > 0
                    ? ` · Delivery ${money(order.deliveryCharge)}`
                    : ""}
                  {order.status === "Held" || order.status === "Paid"
                    ? ` · Held until ${toDateTime(order.holdUntil)}`
                    : ""}
                </p>
                {order.deliveryAddress ? (
                  <p className="text-[0.71875rem] text-gray-500 dark:text-zinc-400">
                    {order.deliveryAddress}
                  </p>
                ) : null}
                <div className="mt-2 flex flex-wrap gap-2">
                  {order.paymentLinkUrl ? (
                    <Button
                      asChild
                      size="sm"
                      className="rounded-lg bg-[var(--brand-primary)] text-white hover:bg-[var(--brand-primary-hover)]"
                    >
                      <a
                        href={order.paymentLinkUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        <CreditCard className="mr-1.5 h-3.5 w-3.5" /> Pay now
                      </a>
                    </Button>
                  ) : null}
                  {order.canCancel ? (
                    confirmingId === order.id ? (
                      <>
                        <Button
                          size="sm"
                          variant="destructive"
                          className="rounded-lg"
                          disabled={cancellingId === order.id}
                          onClick={() => void cancelOrder(order)}
                        >
                          {cancellingId === order.id ? (
                            <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                          ) : null}
                          Yes, cancel order
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          className="rounded-lg"
                          disabled={cancellingId === order.id}
                          onClick={() => setConfirmingId(null)}
                        >
                          Keep order
                        </Button>
                      </>
                    ) : (
                      <Button
                        size="sm"
                        variant="outline"
                        className="rounded-lg"
                        onClick={() => setConfirmingId(order.id)}
                      >
                        Cancel order
                      </Button>
                    )
                  ) : null}
                </div>
              </PortalRegisterRow>
            );
          })
        )}
      </PortalRegister>

      {totalPages > 1 ? (
        <div className="mt-3 flex items-center justify-end gap-2 text-[0.71875rem] text-gray-500 dark:text-zinc-400">
          <Button
            size="sm"
            variant="outline"
            className="rounded-lg"
            disabled={page <= 1 || loading}
            onClick={() => setPage((value) => Math.max(1, value - 1))}
          >
            Previous
          </Button>
          <span>
            Page {page} of {totalPages}
          </span>
          <Button
            size="sm"
            variant="outline"
            className="rounded-lg"
            disabled={page >= totalPages || loading}
            onClick={() => setPage((value) => value + 1)}
          >
            Next
          </Button>
        </div>
      ) : null}
    </>
  );
}
