/**
 * Cart arithmetic and order-status wording for the portal's OTC storefront.
 *
 * Totals here are an estimate for the patient while they shop, built from the
 * server's GST-inclusive unit price (`unitPriceInclTax`) - tax is never worked
 * out in the browser. The server prices the order with the pharmacy's own
 * checkout engine and returns the real figures, which are what the
 * confirmation shows and what the payment link asks for.
 */

/** Most units of one item per online order (backend `STOREFRONT_MAX_LINE_QTY`). */
export const PHARMACY_MAX_LINE_QTY = 50;
/** Most distinct items per online order (backend `STOREFRONT_MAX_ORDER_LINES`). */
export const PHARMACY_MAX_ORDER_LINES = 25;

export interface PharmacyCartLine {
  medicineId: string;
  name: string;
  unitPrice: number;
  qty: number;
}

/** What the patient pays per unit: the server's GST-inclusive price. */
export function pharmacyUnitPrice(item: {
  sellingPrice: number;
  unitPriceInclTax?: number | null;
}): number {
  const inclTax = item.unitPriceInclTax;
  return typeof inclTax === "number" && Number.isFinite(inclTax)
    ? inclTax
    : Number(item.sellingPrice) || 0;
}

export function addToPharmacyCart(
  cart: readonly PharmacyCartLine[],
  item: {
    id: string;
    name: string;
    sellingPrice: number;
    unitPriceInclTax?: number | null;
  },
): PharmacyCartLine[] {
  const existing = cart.find((line) => line.medicineId === item.id);
  if (existing) {
    return setPharmacyCartQty(cart, item.id, existing.qty + 1);
  }
  if (cart.length >= PHARMACY_MAX_ORDER_LINES) {
    return [...cart];
  }
  return [
    ...cart,
    {
      medicineId: item.id,
      name: item.name,
      unitPrice: pharmacyUnitPrice(item),
      qty: 1,
    },
  ];
}

/** Quantity is clamped to 1..max; zero or less removes the line. */
export function setPharmacyCartQty(
  cart: readonly PharmacyCartLine[],
  medicineId: string,
  qty: number,
): PharmacyCartLine[] {
  const whole = Math.trunc(Number(qty) || 0);
  if (whole <= 0) {
    return cart.filter((line) => line.medicineId !== medicineId);
  }
  const clamped = Math.min(whole, PHARMACY_MAX_LINE_QTY);
  return cart.map((line) =>
    line.medicineId === medicineId ? { ...line, qty: clamped } : line,
  );
}

const roundMoney = (value: number) => Math.round(value * 100) / 100;

export function pharmacyCartSubtotal(cart: readonly PharmacyCartLine[]): number {
  return roundMoney(
    cart.reduce((sum, line) => sum + roundMoney(line.unitPrice * line.qty), 0),
  );
}

/**
 * The medicines' total as the bill settles it: the lines (GST included) and,
 * when the pharmacy rounds its bills, the round-off to the nearest rupee.
 */
export function pharmacyCartGoodsTotal(
  cart: readonly PharmacyCartLine[],
  roundToRupee: boolean,
): { lines: number; roundOff: number; total: number } {
  const lines = pharmacyCartSubtotal(cart);
  const total = roundToRupee ? Math.round(lines) : lines;
  return { lines, roundOff: roundMoney(total - lines), total };
}

/**
 * The round-off on a placed order: its medicines total (as billed) less the
 * sum of its GST-inclusive lines. Zero when the bill is not rounded.
 */
export function pharmacyOrderRoundOff(order: {
  subtotal: number;
  items: ReadonlyArray<{ amount: number }>;
}): number {
  const lines = order.items.reduce((sum, line) => sum + (Number(line.amount) || 0), 0);
  return roundMoney((Number(order.subtotal) || 0) - roundMoney(lines));
}

export function pharmacyCartCount(cart: readonly PharmacyCartLine[]): number {
  return cart.reduce((sum, line) => sum + line.qty, 0);
}

/** Same rule as the backend's `computeDeliveryCharge`, for the estimate. */
export function estimatePharmacyDeliveryCharge(
  fulfilment: "pickup" | "delivery",
  subtotal: number,
  terms: { deliveryCharge: number; freeDeliveryAbove: number | null },
): number {
  if (fulfilment !== "delivery") {
    return 0;
  }
  if (terms.freeDeliveryAbove !== null && subtotal >= terms.freeDeliveryAbove) {
    return 0;
  }
  return roundMoney(Math.max(0, terms.deliveryCharge));
}

export type PharmacyOrderTone = "good" | "warning" | "critical" | "neutral";

/** What a patient reads for an order's state, and how loudly. */
export function describePharmacyOrderStatus(order: {
  status: string;
  paymentStatus: string;
  fulfilment: string;
}): { label: string; tone: PharmacyOrderTone } {
  switch (order.status) {
    case "Held":
      return order.paymentStatus === "pending"
        ? { label: "Awaiting payment", tone: "warning" }
        : {
            label:
              order.fulfilment === "delivery"
                ? "Confirmed · pay on delivery"
                : "Ready · pay at pickup",
            tone: "good",
          };
    case "Paid":
      return {
        label:
          order.fulfilment === "delivery" ? "Paid · to be delivered" : "Paid · ready for pickup",
        tone: "good",
      };
    case "Collected":
      return { label: "Completed", tone: "neutral" };
    case "Released":
      return { label: "Cancelled", tone: "critical" };
    case "Expired":
      return { label: "Expired", tone: "critical" };
    default:
      return { label: order.status, tone: "neutral" };
  }
}
