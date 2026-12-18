"use client";

import { useState, useMemo, useRef, useEffect, useCallback } from "react";
import {
  AlertTriangle,
  ArrowRight,
  BadgePercent,
  Banknote,
  CheckCircle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  CircleDot,
  Clock,
  CreditCard,
  Edit3,
  Eye,
  FileText,
  History,
  Minus,
  Package,
  Pause,
  Pill,
  Plus,
  Printer,
  Receipt,
  ScanBarcode,
  Search,
  Settings,
  ShoppingCart,
  Smartphone,
  Stethoscope,
  Trash2,
  User,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { toast } from "sonner";
import {
  pharmacyService,
  type PharmacyMedicine as Medicine,
  type PendingPrescription as ApiPendingPrescription,
  type PharmacyPosHeldBill as ApiHeldBill,
  type PharmacyPosSale as ApiSale,
  type PharmacyPosSettings,
  type PharmacyLocationOption,
  type PharmacyMedicineBatch,
  type PharmacyFefoPreview,
  type PharmacyFefoOverrideReason,
  type PharmacyDiscountApprover,
  type PharmacyMyDiscountCap,
  PHARMACY_FEFO_OVERRIDE_REASONS,
  createPharmacyQueueSocket,
  type PharmacyQueueEvent,
} from "@/services/pharmacy.service";
import {
  appointmentsService,
  type AppointmentPatientMeta,
} from "@/services/appointments.service";
import { buildLocalReference } from "@/components/tenant/features/pharmacy/pharmacy-offline-queue";
import { useOfflineBills } from "@/components/tenant/features/pharmacy/use-offline-bills";
import {
  buildThermalReceipt,
  sheetPageStyle,
} from "@/components/tenant/features/pharmacy/pharmacy-receipt-formats";
import { withCashDrawerKick } from "@/components/tenant/features/pharmacy/pharmacy-batch-labels";
import {
  buildSnapshot,
  describeSnapshotAge,
  readSnapshot,
  writeSnapshot,
  type CatalogueSnapshot,
} from "@/components/tenant/features/pharmacy/pharmacy-offline-catalogue";
import {
  COUNTER_SHORTCUTS,
  emptyScanState,
  feedScanner,
  formatChord,
  resolveShortcut,
  type ScanState,
} from "@/components/tenant/features/pharmacy/pharmacy-counter-keys";
import {
  buildCounterResults,
  COUNTER_SEARCH_DEBOUNCE_MS,
  COUNTER_SEARCH_LIMIT,
  COUNTER_SEARCH_MIN_CHARS,
  mergeMedicines,
} from "@/components/tenant/features/pharmacy/pharmacy-counter-search";
import { useTenantDashboardContext } from "../tenant-dashboard-context";
import { useAuth } from "@/contexts/AuthContext";
import { hasPermissionSlug } from "@/components/tenant/features/consultations/consultations-list.helpers";
import { displayRef } from "@/lib/display-ref";
import { confirmAction } from "@/components/ui/confirm-dialog";

/* ══════════════════════ Types ══════════════════════ */

interface CartItem {
  medicine: Medicine;
  qty: number;
  unitMode?: CartUnitMode;
  /**
   * Set only when the pharmacist picked a batch by hand. Left undefined, the
   * server allocates by FEFO — which is the normal case and the one the
   * counter should not have to think about.
   */
  batchId?: string;
  fefoOverrideReason?: PharmacyFefoOverrideReason;
  /**
   * The course this line was prescribed for, as the doctor wrote it. Present
   * only on lines that came from a prescription; a walk-in sale has no course
   * and gets no course check.
   */
  courseDuration?: string;
  /**
   * A discount on this line alone. Applied before the bill-level discount,
   * which is then shared over what each line is still worth.
   */
  discountPercent?: number;
}

interface HeldBill {
  id: string;
  code: string;
  customer: string;
  items: CartItem[];
  timestamp: string;
  total: number;
  customerType: "walkin" | "patient";
  patientId: string | null;
  patientNumber: string | null;
  customerMobile: string | null;
  paymentMethod: PaymentMethod;
  discountPercent: number;
  paidAmount: number;
  dueAmount: number;
  paymentStatus: "Paid" | "Partial" | "Pending";
  consultationId: string | null;
  prescriptionId: string | null;
  pharmacyId: string | null;
}

type PaymentMethod = "cash" | "card" | "upi";
type CartUnitMode = "strip" | "loose";

/* ─── Recent Sale Types ─── */
interface RecentSale {
  id: string;
  invoiceNo: string;
  kind: "Sale" | "Adjustment";
  parentSaleId: string | null;
  customer: string;
  customerType: "walkin" | "patient";
  patientId: string | null;
  patientNumber: string | null;
  customerMobile: string | null;
  itemCount: number;
  items: CartItem[];
  subtotal: number;
  gst: number;
  discount: number;
  discountPercent: number;
  total: number;
  paidAmount: number;
  dueAmount: number;
  paymentStatus: "Paid" | "Partial" | "Pending";
  paymentMethod: PaymentMethod;
  time: string;
  date: string;
  createdAt: string;
  pharmacist: string;
  pharmacyId: string | null;
  hasAdjustments: boolean;
  hasReturns: boolean;
  statusLabel: string;
  originalItemCount: number;
  originalItems: CartItem[];
  adjustments: Array<{
    label: string;
    createdAt: string;
    items: CartItem[];
  }>;
}

type PatientOption = AppointmentPatientMeta;

/* ─── Mock Recent Sales ─── */
const initialRecentSales: RecentSale[] = [];

/* ─── Pending Prescription Types ─── */
interface RxItem {
  id: string;
  medication: string;
  dosage: string;
  frequency: string;
  duration: string;
  instructions: string;
  type: string;
  quantity: number;
  matchedMedicineId: string | null;
}

interface PendingPrescription {
  id: string;
  consultationId: string;
  patientId: string;
  patientNumber: string;
  patientName: string;
  doctorName: string;
  department: string;
  date: string;
  time: string;
  status: "Pending" | "Partially Dispensed" | "Dispensed";
  /** Set when the patient asked for this sheet again from the portal. */
  reorderRequestId?: string | null;
  reorderRequestedAt?: string | null;
  items: RxItem[];
}

/* ─── Mock Pending Prescriptions ─── */
const initialPendingPrescriptions: PendingPrescription[] = [];

/* ══════════════════════ Props ══════════════════════ */

interface PharmacyPOSProps {
  mode?: "overlay" | "page";
  isOpen?: boolean;
  onClose?: () => void;
}

/* ══════════════════════ Helpers ══════════════════════ */

const formatCurrency = (v: number) =>
  "₹" +
  v.toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

const formatSignedCurrency = (value: number) =>
  value < 0 ? `-${formatCurrency(Math.abs(value))}` : formatCurrency(value);

const statusColor = (s: Medicine["status"]) => {
  switch (s) {
    case "In Stock":
      return "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-400";
    case "Low Stock":
      return "bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-400";
    case "Out of Stock":
      return "bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-400";
    case "Near Expiry":
      return "bg-orange-100 text-orange-700 dark:bg-orange-900/40 dark:text-orange-400";
    case "Expired":
      return "bg-red-200 text-red-800 dark:bg-red-900/60 dark:text-red-300";
    default:
      return "";
  }
};

/**
 * Which drug schedule a medicine sits in, read however the field was typed.
 *
 * The catalogue holds free text — "H1", "Schedule H1", "h-1" have all been
 * seen — so the check is on the normalised string rather than an exact match.
 * H1 is tested before H, since "Schedule H1" contains "H".
 */
type ScheduleClass = "H1" | "X" | "H" | null;

const classifySchedule = (schedule: string | null | undefined): ScheduleClass => {
  const normalized = (schedule ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (!normalized) return null;
  if (normalized.includes("H1")) return "H1";
  if (normalized.includes("SCHEDULEX") || normalized === "X") return "X";
  if (normalized.includes("H")) return "H";
  return null;
};

const scheduleBadgeClass = (schedule: ScheduleClass) => {
  switch (schedule) {
    case "X":
      return "bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300";
    case "H1":
      return "bg-orange-100 text-orange-700 dark:bg-orange-900/40 dark:text-orange-300";
    default:
      return "bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300";
  }
};

const scheduleLabel = (schedule: ScheduleClass) =>
  schedule === "X" ? "Sch X" : schedule === "H1" ? "Sch H1" : "Sch H";

/** `2027-06-30` reads as `06/27` on a counter screen. */
const formatExpiryShort = (iso: string) => {
  const [year, month] = iso.split("-");
  return year && month ? `${month}/${year.slice(2)}` : iso;
};

const expiryToneClass = (daysToExpiry: number, nearExpiryDays: number) => {
  if (daysToExpiry <= 0)
    return "text-red-600 dark:text-red-400";
  if (daysToExpiry <= nearExpiryDays)
    return "text-orange-600 dark:text-orange-400";
  return "text-gray-500 dark:text-zinc-400";
};

const normalizeUnitLabel = (label: string | null | undefined) =>
  label?.trim() || "unit";

const formatUnitLabel = (qty: number, label: string | null | undefined) => {
  const normalized = normalizeUnitLabel(label);
  return Math.abs(qty) === 1 ? normalized : `${normalized}s`;
};

const formatSaleUnitQty = (medicine: Medicine, qty: number) =>
  `${qty} ${formatUnitLabel(qty, medicine.salesUnitLabel)}`;

const formatSaleUnitPriceLabel = (medicine: Medicine) =>
  `${formatCurrency(medicine.sellingPrice)} / ${normalizeUnitLabel(
    medicine.salesUnitLabel,
  )}`;

const formatSaleUnitStock = (medicine: Medicine) =>
  `Stock: ${formatSaleUnitQty(medicine, medicine.stockQty)}`;

const getUnitsPerPurchaseUnit = (medicine: Medicine) =>
  Math.max(1, Math.trunc(Number(medicine.unitsPerPurchaseUnit || 1)));

const getPurchaseUnitQty = (medicine: Medicine, qty: number) =>
  Math.floor(qty / getUnitsPerPurchaseUnit(medicine));

const getLooseUnitRemainder = (medicine: Medicine, qty: number) =>
  qty % getUnitsPerPurchaseUnit(medicine);

const canEnterPurchaseUnits = (medicine: Medicine) =>
  getUnitsPerPurchaseUnit(medicine) > 1 &&
  normalizeUnitLabel(medicine.purchaseUnitLabel).toLowerCase() !==
    normalizeUnitLabel(medicine.salesUnitLabel).toLowerCase();

const canUseStripMode = (medicine: Medicine) =>
  canEnterPurchaseUnits(medicine) &&
  medicine.stockQty >= getUnitsPerPurchaseUnit(medicine);

const getCartUnitMode = (item: CartItem): CartUnitMode =>
  item.unitMode === "strip" && canUseStripMode(item.medicine)
    ? "strip"
    : "loose";

const getCartLineQtyInputValue = (item: CartItem) =>
  getCartUnitMode(item) === "strip"
    ? getPurchaseUnitQty(item.medicine, item.qty)
    : item.qty;

interface CartQuantityControlProps {
  item: CartItem;
  compact?: boolean;
  onModeChange: (medicineId: string, mode: CartUnitMode) => void;
  onQtyChange: (medicineId: string, qty: number) => void;
  onStep: (medicineId: string, delta: number) => void;
}

function CartQuantityControl({
  item,
  compact = false,
  onModeChange,
  onQtyChange,
  onStep,
}: CartQuantityControlProps) {
  const supportsStrip = canUseStripMode(item.medicine);
  const mode = getCartUnitMode(item);
  const inputQty = getCartLineQtyInputValue(item);
  const unitLabel =
    mode === "strip"
      ? normalizeUnitLabel(item.medicine.purchaseUnitLabel)
      : normalizeUnitLabel(item.medicine.salesUnitLabel);

  return (
    <div className={compact ? "flex flex-col items-end gap-1" : "space-y-1"}>
      <div className="flex items-center justify-end gap-1.5">
        <div className="flex overflow-hidden rounded-md border border-gray-200 dark:border-zinc-700">
          {(["strip", "loose"] as CartUnitMode[]).map((nextMode) => {
            const isActive = mode === nextMode;
            const disabled = nextMode === "strip" && !supportsStrip;
            return (
              <button
                key={nextMode}
                type="button"
                aria-pressed={isActive}
                disabled={disabled}
                onClick={() => onModeChange(item.medicine.id, nextMode)}
                className={`h-7 px-2 text-[0.625rem] capitalize transition-colors ${
                  isActive
                    ? "bg-[var(--brand-primary)] text-white"
                    : "bg-white text-gray-500 hover:bg-gray-50 dark:bg-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800"
                } ${disabled ? "cursor-not-allowed opacity-45" : ""}`}
              >
                {nextMode === "strip" ? "Strip" : "Loose"}
              </button>
            );
          })}
        </div>
        <Input
          aria-label={`${mode === "strip" ? "Strip" : "Loose"} quantity`}
          type="number"
          min={1}
          step={1}
          value={inputQty}
          onChange={(event) =>
            onQtyChange(item.medicine.id, Number(event.target.value))
          }
          className={`h-7 px-1 text-center text-xs ${
            compact ? "w-12" : "w-14"
          }`}
        />
        {!compact && (
          <span className="w-10 truncate text-[0.625rem] text-gray-500 dark:text-zinc-400">
            {unitLabel}
          </span>
        )}
      </div>
      <div
        className={`flex items-center gap-0.5 ${
          compact ? "justify-end" : "justify-center"
        }`}
      >
        <button
          type="button"
          onClick={() => onStep(item.medicine.id, -1)}
          className={`flex items-center justify-center rounded border border-gray-200 text-gray-500 transition-colors hover:bg-gray-100 dark:border-zinc-600 dark:text-zinc-400 dark:hover:bg-zinc-700 ${
            compact ? "h-6 w-6" : "h-5 w-5"
          }`}
        >
          <Minus className="w-3 h-3" />
        </button>
        <span
          className={`text-center text-[0.625rem] text-gray-500 dark:text-zinc-400 ${
            compact ? "w-20" : "min-w-20"
          }`}
        >
          {compact ? "" : "Total: "}
          {formatSaleUnitQty(item.medicine, item.qty)}
        </span>
        <button
          type="button"
          onClick={() => onStep(item.medicine.id, 1)}
          className={`flex items-center justify-center rounded border border-gray-200 text-gray-500 transition-colors hover:bg-gray-100 disabled:cursor-not-allowed disabled:opacity-50 dark:border-zinc-600 dark:text-zinc-400 dark:hover:bg-zinc-700 ${
            compact ? "h-6 w-6" : "h-5 w-5"
          }`}
          disabled={item.qty >= item.medicine.stockQty}
        >
          <Plus className="w-3 h-3" />
        </button>
      </div>
    </div>
  );
}

const normalizeMedText = (value: string) =>
  value.toLowerCase().replace(/[^a-z0-9]/g, "");

const resolveRxMedicine = (
  item: RxItem,
  medicines: Medicine[],
): Medicine | null => {
  if (item.matchedMedicineId) {
    const idMatch = medicines.find((m) => m.id === item.matchedMedicineId);
    if (idMatch) return idMatch;
    const codeMatch = medicines.find((m) => m.code === item.matchedMedicineId);
    if (codeMatch) return codeMatch;
  }

  const nameWithDose = normalizeMedText(`${item.medication} ${item.dosage}`);
  const exact = medicines.find((m) => {
    const candidate = normalizeMedText(`${m.name} ${m.strength}`);
    return candidate === nameWithDose;
  });
  if (exact) return exact;

  const medicationOnly = normalizeMedText(item.medication);
  return (
    medicines.find((m) => normalizeMedText(m.name) === medicationOnly) ??
    medicines.find((m) =>
      normalizeMedText(`${m.name} ${m.strength}`).includes(medicationOnly),
    ) ??
    null
  );
};

/** "asked 14 Aug, 1:20 PM" — the request's own time, not the visit's. */
const formatReorderRequestedAt = (value: string): string => {
  const requested = new Date(value);
  if (Number.isNaN(requested.getTime())) {
    return value;
  }
  return requested.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
};

const toPendingPrescriptionView = (
  item: ApiPendingPrescription,
): PendingPrescription => ({
  id: item.id,
  consultationId: item.consultationId,
  patientId: item.patientId,
  patientNumber: item.patientNumber,
  patientName: item.patientName,
  doctorName: item.doctorName,
  department: item.department,
  date: item.date,
  time: item.time,
  status: item.status,
  reorderRequestId: item.reorderRequestId ?? null,
  reorderRequestedAt: item.reorderRequestedAt ?? null,
  items: item.items.map((line) => ({
    id: line.id,
    medication: line.medication,
    dosage: line.dosage ?? "",
    frequency: line.frequency ?? "",
    duration: line.duration ?? "",
    instructions: line.instructions ?? "",
    type: line.type ?? "",
    quantity: Math.max(1, line.pendingQty),
    matchedMedicineId: line.matchedMedicineId ?? line.matchedMedicineCode,
  })),
});

const normalizePaymentMethod = (
  value: "Cash" | "Card" | "UPI",
): PaymentMethod => {
  switch (value) {
    case "Card":
      return "card";
    case "UPI":
      return "upi";
    default:
      return "cash";
  }
};

const apiPaymentMethod = (value: PaymentMethod): "Cash" | "Card" | "UPI" => {
  switch (value) {
    case "card":
      return "Card";
    case "upi":
      return "UPI";
    default:
      return "Cash";
  }
};

const mapApiItemsToCart = (
  items: ApiSale["items"] | ApiHeldBill["items"],
  medicines: Medicine[],
): CartItem[] =>
  items.reduce<CartItem[]>((cartItems, item) => {
    const medicine = medicines.find((entry) => entry.id === item.medicineId);
    if (!medicine) return cartItems;
    cartItems.push({
      medicine,
      qty: item.qty,
      unitMode:
        canUseStripMode(medicine) &&
        item.qty >= getUnitsPerPurchaseUnit(medicine) &&
        getLooseUnitRemainder(medicine, item.qty) === 0
          ? "strip"
          : "loose",
    });
    return cartItems;
  }, []);

const toHeldBillView = (
  item: ApiHeldBill,
  medicines: Medicine[],
): HeldBill => ({
  id: item.id,
  code: item.code,
  customer: item.customerName,
  items: mapApiItemsToCart(item.items, medicines),
  timestamp: new Date(item.createdAt).toLocaleTimeString("en-US", {
    hour: "2-digit",
    minute: "2-digit",
  }),
  total: item.items.reduce((sum, line) => sum + line.totalAmount, 0),
  customerType: item.customerType,
  patientId: item.patientId,
  patientNumber: item.patientNumber,
  customerMobile: item.customerMobile,
  paymentMethod: normalizePaymentMethod(item.paymentMethod),
  discountPercent: item.discountPercent,
  paidAmount: item.paidAmount,
  dueAmount: item.dueAmount,
  paymentStatus: item.paymentStatus,
  consultationId: item.consultationId,
  prescriptionId: item.prescriptionId,
  pharmacyId: item.pharmacyId,
});

const toRecentSaleView = (
  item: ApiSale,
  medicines: Medicine[],
  pharmacist: string,
): RecentSale => ({
  id: item.id,
  invoiceNo: item.code,
  kind: item.kind,
  parentSaleId: item.parentSaleId,
  customer: item.customerName,
  customerType: item.customerType,
  patientId: item.patientId,
  patientNumber: item.patientNumber,
  customerMobile: item.customerMobile,
  itemCount: item.itemCount,
  items: mapApiItemsToCart(item.items, medicines),
  subtotal: item.subtotal,
  gst: item.gstAmount,
  discount: item.discountAmount,
  discountPercent: item.discountPercent,
  total: item.totalAmount,
  paidAmount: item.paidAmount,
  dueAmount: item.dueAmount,
  paymentStatus: item.paymentStatus,
  paymentMethod: normalizePaymentMethod(item.paymentMethod),
  time: new Date(item.createdAt).toLocaleTimeString("en-US", {
    hour: "2-digit",
    minute: "2-digit",
  }),
  date: new Date(item.createdAt).toISOString().slice(0, 10),
  createdAt: item.createdAt,
  pharmacist,
  pharmacyId: item.pharmacyId,
  hasAdjustments: item.hasAdjustments,
  hasReturns: item.hasReturns,
  statusLabel: item.statusLabel,
  originalItemCount: item.originalItemCount,
  originalItems: mapApiItemsToCart(item.originalItems, medicines),
  adjustments: item.adjustments.map((adjustment) => ({
    label: adjustment.label,
    createdAt: adjustment.createdAt,
    items: mapApiItemsToCart(adjustment.items, medicines),
  })),
});

const getRecentSaleDisplayTotals = (sale: RecentSale) => {
  if (sale.statusLabel !== "Returned") {
    return {
      subtotal: sale.subtotal,
      gst: sale.gst,
      discount: sale.discount,
      total: sale.total,
      returnAmount: 0,
    };
  }

  const baseItems =
    sale.originalItems.length > 0 ? sale.originalItems : sale.items;
  const originalSubtotal = baseItems.reduce(
    (sum, item) => sum + item.medicine.sellingPrice * item.qty,
    0,
  );
  const originalGst = baseItems.reduce(
    (sum, item) =>
      sum +
      (item.medicine.sellingPrice * item.qty * item.medicine.gstPercent) / 100,
    0,
  );
  const originalDiscount = (originalSubtotal * sale.discountPercent) / 100;
  const originalTotal = originalSubtotal + originalGst - originalDiscount;

  return {
    subtotal: originalSubtotal,
    gst: originalGst,
    discount: originalDiscount,
    total: originalTotal,
    returnAmount: -originalTotal,
  };
};

const formatCustomerTypeLabel = (value: "walkin" | "patient") =>
  value === "walkin" ? "Walk-in" : "Patient";

/* ══════════════════════ Component ══════════════════════ */

export function PharmacyPOS({
  mode = "overlay",
  isOpen = true,
  onClose,
}: PharmacyPOSProps) {
  const { activeBranch, navigateTo } = useTenantDashboardContext();
  const { permissionSlugs, permissionsLoading, user } = useAuth();
  const canDispense =
    !permissionsLoading &&
    hasPermissionSlug(permissionSlugs, "tenant:pharmacy.dispensing:issue");
  /**
   * Whether this person may configure the counter.
   *
   * Read here because the counter is the only place the setting screen can be
   * reached from: the POS group's first tab is this full-screen till, and a
   * till renders no navigation — so entering the group was a one-way trip and
   * POS Settings, the group's other tab, could only be reached by typing its
   * URL. Verified in the browser, not assumed.
   */
  const canOpenPosSettings =
    !permissionsLoading &&
    hasPermissionSlug(
      permissionSlugs,
      "tenant:nav.pharmacy.pos-settings:read",
    );
  const [medicinesData, setMedicinesData] = useState<Medicine[]>([]);
  /**
   * Set only while the counter is running off the offline copy.
   *
   * Null means the list came from the server. The distinction is shown on
   * screen rather than kept internal: a cache that presents itself as current
   * is worse than no cache, because the operator stops checking.
   */
  const [catalogueSnapshot, setCatalogueSnapshot] =
    useState<CatalogueSnapshot | null>(null);
  const [pendingPrescriptions, setPendingPrescriptions] = useState<
    PendingPrescription[]
  >(initialPendingPrescriptions);
  const [isPendingLoading, setIsPendingLoading] = useState(false);
  const [activePrescriptionContext, setActivePrescriptionContext] = useState<{
    consultationId: string;
    prescriptionId: string;
  } | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  /**
   * Rows the server returned for the current query.
   *
   * Held apart from `medicinesData` so a search never disturbs the browse list
   * behind it: clearing the box puts the pharmacist back where they were.
   */
  const [searchResults, setSearchResults] = useState<Medicine[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [activeCategory, setActiveCategory] = useState<string | null>(null);
  const [cart, setCart] = useState<CartItem[]>([]);
  const [customerType, setCustomerType] = useState<"walkin" | "patient">(
    "walkin",
  );
  const [walkInCustomerName, setWalkInCustomerName] = useState("");
  const [walkInCustomerMobile, setWalkInCustomerMobile] = useState("");
  /**
   * Who prescribed, when the bill did not come from a consultation.
   *
   * The Schedule H1 register has a prescriber column and a drug inspector
   * reads it first. It was blank on every counter sale against an outside
   * prescription, because there was nowhere to record the doctor — the API
   * accepted one, nothing sent it.
   *
   * Hidden when a consultation is attached: the doctor is already on record
   * there, and asking again invites a second, disagreeing answer.
   */
  const [prescriberOptions, setPrescriberOptions] = useState<
    Array<{ id: string; name: string; registrationNo: string | null }>
  >([]);
  const [prescriberId, setPrescriberId] = useState("");
  const [outsideDoctorName, setOutsideDoctorName] = useState("");
  const [outsideDoctorRegNo, setOutsideDoctorRegNo] = useState("");
  const [selectedPatient, setSelectedPatient] = useState<PatientOption | null>(
    null,
  );
  const [patientSearch, setPatientSearch] = useState("");
  const [showPatientDropdown, setShowPatientDropdown] = useState(false);
  const [patientResults, setPatientResults] = useState<PatientOption[]>([]);
  const [patientSearchLoading, setPatientSearchLoading] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("cash");
  const [paidAmountInput, setPaidAmountInput] = useState("");
  const [paidAmountTouched, setPaidAmountTouched] = useState(false);
  /**
   * §7.4's advance balance, and how much of it this bill is drawing on.
   *
   * The balance is read fresh whenever the patient changes rather than held
   * from an earlier screen: an advance is the clinic holding somebody else's
   * money, and a stale figure at the counter is how a bill ends up short.
   */
  const [walletBalance, setWalletBalance] = useState<number | null>(null);
  const [walletAmountInput, setWalletAmountInput] = useState("");

  /**
   * §7.3's override. The cap used to be a hard clamp at the input, which meant
   * a legitimate override was simply impossible at the counter — so it was
   * done by someone signing in as a manager, which is worse than the thing
   * the cap was protecting against.
   *
   * Now the operator can ask for more, and the bill only goes through once
   * somebody who genuinely out-ranks it has typed their PIN here.
   */
  const [approvers, setApprovers] = useState<PharmacyDiscountApprover[]>([]);
  const [approverId, setApproverId] = useState("");
  const [approvalPin, setApprovalPin] = useState("");
  const [approvalNote, setApprovalNote] = useState("");
  const [discount, setDiscount] = useState(0);
  const [posSettings, setPosSettings] = useState<PharmacyPosSettings | null>(
    null,
  );
  const [pharmacyOptions, setPharmacyOptions] = useState<
    PharmacyLocationOption[]
  >([]);
  const [activePharmacyId, setActivePharmacyId] = useState("");
  const [heldBills, setHeldBills] = useState<HeldBill[]>([]);
  const [showHeldBills, setShowHeldBills] = useState(false);
  const [showCompletedToast, setShowCompletedToast] = useState(false);
  const [lastCompletedSaleId, setLastCompletedSaleId] = useState<string | null>(
    null,
  );
  const [isCartExpanded, setIsCartExpanded] = useState(false);
  const [rightTab, setRightTab] = useState<"products" | "prescriptions">(
    "products",
  );
  const [recentSales, setRecentSales] =
    useState<RecentSale[]>(initialRecentSales);
  const [leftTab, setLeftTab] = useState<"cart" | "recent">("cart");
  const [expandedSaleId, setExpandedSaleId] = useState<string | null>(null);
  const [expandedRxId, setExpandedRxId] = useState<string | null>(null);
  const [editingSaleId, setEditingSaleId] = useState<string | null>(null);
  const [editingSaleCode, setEditingSaleCode] = useState<string | null>(null);
  /** What FEFO would take for each cart line, keyed by medicine id. */
  const [fefoPreviews, setFefoPreviews] = useState<
    Record<string, PharmacyFefoPreview>
  >({});
  /** Batches fetched for the line whose picker is open, keyed by medicine id. */
  const [batchOptions, setBatchOptions] = useState<
    Record<string, PharmacyMedicineBatch[]>
  >({});
  const [batchPickerFor, setBatchPickerFor] = useState<string | null>(null);
  const [batchPickerLoading, setBatchPickerLoading] = useState(false);
  const [discountCap, setDiscountCap] = useState<PharmacyMyDiscountCap | null>(
    null,
  );
  const [deliveryCharge, setDeliveryCharge] = useState("");
  /**
   * Split tenders, keyed by method.
   *
   * Empty means the bill was settled one way, and the single `paymentMethod`
   * stands — which is the overwhelmingly common case and should cost the
   * counter no extra keystrokes.
   */
  const [splitTenders, setSplitTenders] = useState<
    Partial<Record<PaymentMethod, string>>
  >({});
  const [showSplit, setShowSplit] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const patientDropdownRef = useRef<HTMLDivElement>(null);
  const discountRef = useRef<HTMLInputElement>(null);
  const paidRef = useRef<HTMLInputElement>(null);
  /**
   * The scanner buffer.
   *
   * A ref rather than state: it changes on every keystroke of a burst and
   * re-rendering the counter thirteen times per scan would be the slowest
   * thing on the screen.
   */
  const scanStateRef = useRef<ScanState>(emptyScanState());
  const [showShortcuts, setShowShortcuts] = useState(false);
  /**
   * Billing through an outage.
   *
   * A queued bill carries no invoice number: the server keeps sole ownership of
   * the series, so it is numbered when it lands. That is what makes the series
   * gap-free by construction rather than by reconciliation afterwards.
   */
  const offline = useOfflineBills();
  const [offlineSequence, setOfflineSequence] = useState(1);

  const pharmacistName = useMemo(() => {
    if (!user) return "System";
    const firstName =
      typeof user.profile === "object" &&
      user.profile &&
      "firstName" in user.profile
        ? String(user.profile.firstName ?? "").trim()
        : "";
    const lastName =
      typeof user.profile === "object" &&
      user.profile &&
      "lastName" in user.profile
        ? String(user.profile.lastName ?? "").trim()
        : "";
    return `${firstName} ${lastName}`.trim() || user.email || "System";
  }, [user]);

  const medicineCategories = useMemo(
    () =>
      Array.from(
        new Set(
          medicinesData.map((item) => item.category).filter((value) => !!value),
        ),
      ),
    [medicinesData],
  );

  useEffect(() => {
    if (isOpen && searchRef.current) {
      setTimeout(() => searchRef.current?.focus(), 150);
    }
  }, [isOpen]);

  useEffect(() => {
    let active = true;

    const loadDrawerData = async () => {
      try {
        const settingsResponse = await pharmacyService.getPosSettings();
        let optionsResponse: PharmacyLocationOption[] = [];
        let effectivePharmacyId = activePharmacyId;

        if (settingsResponse.enableMultiplePharmacies) {
          optionsResponse = await pharmacyService.listPharmacyOptions();
          const branchOptions = activeBranch?.id
            ? optionsResponse.filter(
                (item) => item.branchId === activeBranch.id,
              )
            : optionsResponse;
          const selectedOption = branchOptions.find(
            (item) => item.id === effectivePharmacyId,
          );
          if (!selectedOption) {
            effectivePharmacyId =
              branchOptions.find((item) => item.isDefault)?.id ??
              branchOptions[0]?.id ??
              "";
          }
        } else {
          effectivePharmacyId = "";
        }

        const [medicineResponse, heldBillResponse, saleResponse] =
          await Promise.all([
            settingsResponse.enableMultiplePharmacies && !effectivePharmacyId
              ? Promise.resolve({
                  data: [],
                  meta: {
                    totalItems: 0,
                    itemCount: 0,
                    itemsPerPage: 100,
                    totalPages: 1,
                    currentPage: 1,
                  },
                  links: {},
                })
              : pharmacyService.listMedicines({
                  page: 1,
                  limit: 100,
                  pharmacyId: effectivePharmacyId || undefined,
                }),
            pharmacyService.listPosHeldBills(
              activeBranch?.id,
              effectivePharmacyId,
            ),
            pharmacyService.listPosSales({
              branchId: activeBranch?.id,
              pharmacyId: effectivePharmacyId || undefined,
              kind: "Sale",
            }),
          ]);
        if (!active) return;
        setPharmacyOptions(optionsResponse);
        setActivePharmacyId(effectivePharmacyId);
        const liveMedicines = medicineResponse.data.filter(
          (item) => item.isActive,
        );
        setMedicinesData(liveMedicines);
        setCatalogueSnapshot(null);
        // §14.2: keep a copy so a reload during an outage still has a
        // catalogue. Written after a *successful* load only — caching a
        // partial response would be worse than caching nothing.
        writeSnapshot(
          typeof window === "undefined" ? null : window.localStorage,
          buildSnapshot(
            liveMedicines.map((item) => ({
              id: item.id,
              code: item.code,
              name: item.name,
              strength: item.strength,
              genericName: item.genericName ?? null,
              sellingPrice: item.sellingPrice,
              gstPercent: item.gstPercent,
              stockQty: item.stockQty,
              prescriptionRequired: item.prescriptionRequired,
              schedule: item.schedule ?? null,
              salesUnitLabel: item.salesUnitLabel ?? null,
            })),
            new Date().toISOString(),
          ),
        );
        setHeldBills(
          heldBillResponse.map((item) =>
            toHeldBillView(item, medicineResponse.data),
          ),
        );
        setRecentSales(
          saleResponse.map((item) =>
            toRecentSaleView(item, medicineResponse.data, pharmacistName),
          ),
        );
        setPosSettings(settingsResponse);
        setDiscount(settingsResponse.defaultDiscountPercent ?? 0);
        setPaymentMethod(
          normalizePaymentMethod(settingsResponse.defaultPaymentMethod),
        );
      } catch {
        if (!active) return;
        // The network is gone. The queue can still take bills, so the
        // catalogue comes off the last snapshot rather than leaving the
        // counter with an empty list it cannot add anything to.
        const snapshot = readSnapshot(
          typeof window === "undefined" ? null : window.localStorage,
        );
        setCatalogueSnapshot(snapshot);
        setMedicinesData(
          (snapshot?.medicines ?? []) as unknown as Medicine[],
        );
        setHeldBills([]);
        setRecentSales([]);
        setPosSettings(null);
        setPharmacyOptions([]);
        setActivePharmacyId("");
      }
    };

    if (isOpen) {
      void loadDrawerData();
    }

    return () => {
      active = false;
    };
  }, [activeBranch?.id, activePharmacyId, isOpen, pharmacistName]);

  const loadPendingPrescriptions = useCallback(
    async (options: { showSpinner?: boolean } = {}) => {
      try {
        // A push-triggered refresh deliberately does not raise the spinner.
        // The list is already on screen and correct; flashing it would make a
        // silent background update look like a page reload.
        if (options.showSpinner !== false) setIsPendingLoading(true);
        const response = await pharmacyService.listPendingPrescriptions({
          branchId: activeBranch?.id,
          pharmacyId: activePharmacyId || undefined,
          date: new Date().toISOString().slice(0, 10),
          page: 1,
          limit: 50,
          sortBy: "startTime:ASC",
        });
        setPendingPrescriptions(
          response.data
            .map(toPendingPrescriptionView)
            .filter((item) => item.status !== "Dispensed"),
        );
      } catch {
        setPendingPrescriptions([]);
      } finally {
        if (options.showSpinner !== false) setIsPendingLoading(false);
      }
    },
    [activeBranch?.id, activePharmacyId],
  );

  useEffect(() => {
    if (isOpen) {
      void loadPendingPrescriptions();
    }
  }, [isOpen, loadPendingPrescriptions]);

  // Staff with a licence number on file. A counter that cannot reach the list
  // keeps working — the outside-doctor fields do not depend on it.
  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    void pharmacyService
      .listPrescriberOptions()
      .then((options) => {
        if (!cancelled) setPrescriberOptions(options);
      })
      .catch(() => {
        if (!cancelled) setPrescriberOptions([]);
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen]);

  /**
   * §5.1: the queue, pushed rather than polled.
   *
   * The list was correct before — it was just up to a refresh interval old,
   * and the patient walks over from the consulting room faster than that. The
   * socket carries only an event name and an id, so the refetch still goes
   * through the permission-gated endpoint; nothing clinical travels on the
   * wire.
   *
   * A socket that will not open is not an error worth showing. The counter
   * keeps working exactly as it did, one refresh behind.
   */
  useEffect(() => {
    if (!isOpen || typeof window === "undefined") return;

    let socket: WebSocket | null = null;
    let closedByUs = false;
    let retry: ReturnType<typeof setTimeout> | null = null;

    const connect = () => {
      try {
        socket = createPharmacyQueueSocket();
      } catch {
        return;
      }

      socket.onmessage = (event) => {
        try {
          const parsed = JSON.parse(String(event.data)) as PharmacyQueueEvent;
          if (
            parsed.type === "prescription.queued" ||
            parsed.type === "prescription.dispensed" ||
            parsed.type === "refill.confirmed"
          ) {
            void loadPendingPrescriptions({ showSpinner: false });
          }
        } catch {
          // A frame we cannot read is not worth interrupting a sale for.
        }
      };

      socket.onclose = () => {
        if (closedByUs) return;
        // Counters run all day and networks blink. Reconnect quietly, slowly
        // enough that a server restart does not become a retry storm.
        retry = setTimeout(connect, 15000);
      };
    };

    connect();

    return () => {
      closedByUs = true;
      if (retry) clearTimeout(retry);
      socket?.close();
    };
  }, [isOpen, loadPendingPrescriptions]);

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (
        patientDropdownRef.current &&
        !patientDropdownRef.current.contains(e.target as Node)
      ) {
        setShowPatientDropdown(false);
      }
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);

  const filteredMedicines = useMemo(
    () =>
      buildCounterResults({
        local: medicinesData,
        remote: searchResults,
        query: searchQuery,
        category: activeCategory,
      }),
    [searchQuery, searchResults, activeCategory, medicinesData],
  );

  /**
   * Search the whole catalogue, not just the page held in memory.
   *
   * The counter loads one page for browsing; anything past it is only
   * reachable through the server. Debounced so a typed word is one request,
   * and sequence-guarded so a slow first response cannot overwrite the results
   * of a later, narrower query.
   */
  useEffect(() => {
    const query = searchQuery.trim();
    if (query.length < COUNTER_SEARCH_MIN_CHARS) {
      setSearchResults([]);
      setIsSearching(false);
      return;
    }

    let active = true;
    setIsSearching(true);
    const timeoutId = window.setTimeout(async () => {
      try {
        const response = await pharmacyService.listMedicines({
          search: query,
          page: 1,
          limit: COUNTER_SEARCH_LIMIT,
          pharmacyId: activePharmacyId || undefined,
        });
        if (!active) return;
        setSearchResults(response.data);
        // Folded into the catalogue as well, so a row found by searching can
        // still be resolved later by the cart, the scanner and prescription
        // fill — all of which look items up by id in `medicinesData`.
        setMedicinesData((current) => mergeMedicines(current, response.data));
      } catch {
        if (!active) return;
        // Deliberately quiet: the locally-held matches are still on screen,
        // and a toast on every keystroke of a flaky connection is worse than
        // a short list. An offline counter falls back to its loaded page.
        setSearchResults([]);
      } finally {
        if (active) setIsSearching(false);
      }
    }, COUNTER_SEARCH_DEBOUNCE_MS);

    return () => {
      active = false;
      window.clearTimeout(timeoutId);
    };
  }, [searchQuery, activePharmacyId]);

  useEffect(() => {
    let active = true;
    const query = patientSearch.trim();

    if (
      customerType !== "patient" ||
      !showPatientDropdown ||
      query.length < 2
    ) {
      setPatientResults([]);
      setPatientSearchLoading(false);
      return () => {
        active = false;
      };
    }

    const timeoutId = window.setTimeout(async () => {
      try {
        setPatientSearchLoading(true);
        const results = await appointmentsService.getAppointmentPatients(
          query,
          8,
        );
        if (!active) return;
        setPatientResults(results);
      } catch {
        if (!active) return;
        setPatientResults([]);
      } finally {
        if (active) {
          setPatientSearchLoading(false);
        }
      }
    }, 250);

    return () => {
      active = false;
      window.clearTimeout(timeoutId);
    };
  }, [customerType, patientSearch, showPatientDropdown]);

  const addToCart = useCallback(
    (med: Medicine) => {
      if (med.status === "Out of Stock" || med.status === "Expired") return;
      if (posSettings?.enableMultiplePharmacies && !activePharmacyId) {
        toast.error("Select an active pharmacy before adding medicines");
        return;
      }
      setCart((prev) => {
        const existing = prev.find((c) => c.medicine.id === med.id);
        if (existing) {
          const step =
            getCartUnitMode(existing) === "strip"
              ? getUnitsPerPurchaseUnit(existing.medicine)
              : 1;
          if (existing.qty + step > med.stockQty) return prev;
          return prev.map((c) =>
            c.medicine.id === med.id ? { ...c, qty: c.qty + step } : c,
          );
        }
        return [
          ...prev,
          {
            medicine: med,
            qty: 1,
            unitMode: "loose",
          },
        ];
      });
      setLeftTab("cart");
    },
    [activePharmacyId, posSettings?.enableMultiplePharmacies],
  );

  const updateQty = useCallback((medId: string, delta: number) => {
    setCart(
      (prev) =>
        prev
          .map((c) => {
            if (c.medicine.id !== medId) return c;
            const step =
              getCartUnitMode(c) === "strip"
                ? getUnitsPerPurchaseUnit(c.medicine)
                : 1;
            const newQty = c.qty + delta * step;
            if (newQty <= 0) return null;
            if (newQty > c.medicine.stockQty) return c;
            return { ...c, qty: newQty };
          })
          .filter(Boolean) as CartItem[],
    );
  }, []);

  const updateCartUnitQty = useCallback((medId: string, nextUnits: number) => {
    setCart(
      (prev) =>
        prev
          .map((item) => {
            if (item.medicine.id !== medId) return item;
            const safeUnits = Math.max(0, Math.trunc(nextUnits || 0));
            const mode = getCartUnitMode(item);
            const unitsPerPurchaseUnit = getUnitsPerPurchaseUnit(item.medicine);
            const maxUnits =
              mode === "strip"
                ? Math.floor(item.medicine.stockQty / unitsPerPurchaseUnit)
                : item.medicine.stockQty;
            const clampedUnits = Math.min(safeUnits, maxUnits);
            if (clampedUnits <= 0) return null;
            return {
              ...item,
              qty:
                mode === "strip"
                  ? clampedUnits * unitsPerPurchaseUnit
                  : clampedUnits,
            };
          })
          .filter(Boolean) as CartItem[],
    );
  }, []);

  const setCartUnitMode = useCallback((medId: string, mode: CartUnitMode) => {
    setCart(
      (prev) =>
        prev
          .map((item) => {
            if (item.medicine.id !== medId) return item;
            if (mode === "strip") {
              if (!canUseStripMode(item.medicine)) return item;
              const unitsPerPurchaseUnit = getUnitsPerPurchaseUnit(
                item.medicine,
              );
              const maxStripQty = Math.floor(
                item.medicine.stockQty / unitsPerPurchaseUnit,
              );
              const currentStripQty = getPurchaseUnitQty(
                item.medicine,
                item.qty,
              );
              return {
                ...item,
                unitMode: "strip",
                qty:
                  Math.max(1, Math.min(currentStripQty || 1, maxStripQty)) *
                  unitsPerPurchaseUnit,
              };
            }
            return {
              ...item,
              unitMode: "loose",
              qty: Math.min(Math.max(1, item.qty), item.medicine.stockQty),
            };
          })
          .filter(Boolean) as CartItem[],
    );
  }, []);

  const removeFromCart = useCallback((medId: string) => {
    setCart((prev) => prev.filter((c) => c.medicine.id !== medId));
  }, []);

  const clearCart = useCallback(() => {
    setCart([]);
    setDiscount(posSettings?.defaultDiscountPercent ?? 0);
    setCustomerType("walkin");
    setWalkInCustomerName("");
    setWalkInCustomerMobile("");
    setSelectedPatient(null);
    setActivePrescriptionContext(null);
    setEditingSaleId(null);
    setEditingSaleCode(null);
    setPaidAmountInput("");
    setPaidAmountTouched(false);
    setPaymentMethod(
      normalizePaymentMethod(posSettings?.defaultPaymentMethod ?? "Cash"),
    );
  }, [posSettings?.defaultDiscountPercent, posSettings?.defaultPaymentMethod]);

  const paidAmount = Number(paidAmountInput || "0");
  const parsedDelivery = Math.max(0, Number(deliveryCharge || "0"));
  const deliveryAmount = Number.isFinite(parsedDelivery) ? parsedDelivery : 0;

  /**
   * The tenders to send, or undefined for an ordinary single-tender sale.
   *
   * Only sent when the split panel is open and the amounts actually add up to
   * what is being paid — the server refuses a split that does not reconcile,
   * and sending one to be rejected would lose the counter a bill for nothing.
   */
  const splitTenderRows = useMemo(
    () =>
      (Object.entries(splitTenders) as Array<[PaymentMethod, string]>)
        .map(([method, raw]) => ({ method, amount: Number(raw || "0") }))
        .filter((row) => Number.isFinite(row.amount) && row.amount > 0),
    [splitTenders],
  );
  const splitTotal = splitTenderRows.reduce((sum, row) => sum + row.amount, 0);

  /**
   * Whether the split adds up to what is being paid.
   *
   * Compared on rounded paise: the counter types decimals and floating point
   * would otherwise reject a split that is correct to the rupee.
   */
  const splitBalances =
    Math.round(splitTotal * 100) === Math.round(paidAmount * 100);

  /**
   * Is this bill asking for more discount than the operator may give alone?
   *
   * A missing cap means unlimited, not zero — a role with no policy behind it
   * is unrestricted, and treating that as "cap of nothing" would demand an
   * approval for every single rupee off.
   */
  const discountCapPercent = discountCap?.maxDiscountPercent ?? null;
  const needsDiscountApproval =
    discountCapPercent !== null && discount > discountCapPercent;

  /**
   * What the operator asked to draw from the advance, before the bill is
   * known. The server trims anything over the bill and refuses anything over
   * the balance, so the raw figure is what gets sent — clamping it twice, in
   * two places, is how the two ends drift apart.
   */
  const requestedWalletAmount =
    customerType === "patient" ? Number(walletAmountInput || "0") : 0;

  const buildCheckoutPayload = useCallback(
    () => ({
      branchId: activeBranch?.id,
      pharmacyId: activePharmacyId || undefined,
      customerType,
      patientId: customerType === "patient" ? selectedPatient?.id : undefined,
      customerName:
        customerType === "patient"
          ? (selectedPatient?.fullName ?? "Patient")
          : walkInCustomerName.trim() || "Walk-in",
      customerMobile:
        customerType === "walkin"
          ? walkInCustomerMobile.trim() || undefined
          : undefined,
      paymentMethod: apiPaymentMethod(paymentMethod),
      discountPercent: discount,
      discountApprovedByUserId: needsDiscountApproval
        ? approverId || undefined
        : undefined,
      discountApprovalPin: needsDiscountApproval
        ? approvalPin || undefined
        : undefined,
      discountApprovalNote: needsDiscountApproval
        ? approvalNote.trim() || undefined
        : undefined,
      paidAmount: Number(paidAmountInput || "0"),
      walletAmount:
        Number.isFinite(requestedWalletAmount) && requestedWalletAmount > 0
          ? requestedWalletAmount
          : undefined,
      consultationId: activePrescriptionContext?.consultationId,
      prescriptionId: activePrescriptionContext?.prescriptionId,
      // Only when there is no consultation: with one, the API resolves the
      // doctor from the prescription, which is the more trustworthy source.
      ...(activePrescriptionContext
        ? {}
        : prescriberId && prescriberId !== "other"
          ? { doctorId: prescriberId }
          : {
              doctorName: outsideDoctorName.trim() || undefined,
              doctorRegistrationNo: outsideDoctorRegNo.trim() || undefined,
            }),
      notes: editingSaleId ? "Adjusted via POS edit/return" : undefined,
      deliveryCharge: deliveryAmount || undefined,
      payments:
        showSplit && splitTenderRows.length > 1 && splitBalances
          ? splitTenderRows.map((row) => ({
              method: apiPaymentMethod(row.method),
              amount: row.amount,
            }))
          : undefined,
      items: cart.map((item) => ({
        medicineId: item.medicine.id,
        qty: item.qty,
        batchId: item.batchId,
        fefoOverrideReason: item.fefoOverrideReason,
        discountPercent: item.discountPercent,
      })),
    }),
    [
      activeBranch?.id,
      activePrescriptionContext?.consultationId,
      activePrescriptionContext?.prescriptionId,
      activePharmacyId,
      cart,
      customerType,
      discount,
      editingSaleId,
      paidAmountInput,
      paymentMethod,
      selectedPatient?.fullName,
      selectedPatient?.id,
      walkInCustomerName,
      walkInCustomerMobile,
      deliveryAmount,
      showSplit,
      splitBalances,
      splitTenderRows,
      requestedWalletAmount,
      needsDiscountApproval,
      approverId,
      approvalPin,
      approvalNote,
    ],
  );

  const handleReprint = useCallback(
    async (saleId: string) => {
      try {
        // Every figure comes from the stored invoice, never recomputed, so a
        // reprint shows what was charged rather than what today would charge.
        const invoice = await pharmacyService.getSaleInvoice(saleId);
        const format = posSettings?.receiptFormat ?? "A4";

        // A roll is a different document, not a narrower sheet: 80mm holds
        // about 42 monospace characters, which cannot carry the invoice grid.
        if (format === "THERMAL_80") {
          const rollWindow = window.open("", "_blank", "width=380,height=700");
          if (!rollWindow) {
            toast.error("Popup blocked while opening receipt");
            return;
          }
          // §14.3: the drawer is wired to the printer, not to the computer,
          // so the only way a web app opens it is to send the ESC/POS pulse
          // through the print stream. Cash only — a drawer standing open
          // through a queue with nothing to put in it is worse than one that
          // stays shut.
          rollWindow.document.write(
            withCashDrawerKick(
              buildThermalReceipt(invoice),
              invoice.payment?.method ?? "",
            ),
          );
          rollWindow.document.close();
          rollWindow.focus();
          rollWindow.print();
          return;
        }

        const printWindow = window.open("", "_blank", "width=720,height=900");
        if (!printWindow) {
          toast.error("Popup blocked while opening invoice");
          return;
        }
        const esc = (value: string | null | undefined) =>
          String(value ?? "").replace(
            /[&<>"']/g,
            (character) =>
              ({
                "&": "&amp;",
                "<": "&lt;",
                ">": "&gt;",
                '"': "&quot;",
                "'": "&#39;",
              })[character] ?? character,
          );
        const money = (value: number) => value.toFixed(2);
        const taxColumns = invoice.isInterState
          ? `<th align="right">IGST</th>`
          : `<th align="right">CGST</th><th align="right">SGST</th>`;
        const rows = invoice.lines
          .map(
            (line) => `
            <tr>
              <td style="text-align:center;">${line.serial}</td>
              <td>${esc(line.medicineName)}</td>
              <td>${esc(line.batchNo) || "-"}</td>
              <td style="text-align:center;">${esc(line.expiryDate) || "-"}</td>
              <td style="text-align:center;">${esc(line.hsnCode) || "-"}</td>
              <td style="text-align:center;">${line.qty}</td>
              <td style="text-align:right;">${money(line.rate)}</td>
              <td style="text-align:right;">${money(line.discountAmount)}</td>
              <td style="text-align:right;">${money(line.taxableValue)}</td>
              <td style="text-align:center;">${line.gstPercent}%</td>
              ${
                invoice.isInterState
                  ? `<td style="text-align:right;">${money(line.igstAmount)}</td>`
                  : `<td style="text-align:right;">${money(line.cgstAmount)}</td>` +
                    `<td style="text-align:right;">${money(line.sgstAmount)}</td>`
              }
              <td style="text-align:right;">${money(line.totalAmount)}</td>
            </tr>`,
          )
          .join("");
        const hsnRows = invoice.hsnSummary
          .map(
            (row) => `
            <tr>
              <td>${esc(row.hsnCode)}</td>
              <td style="text-align:center;">${row.ratePercent}%</td>
              <td style="text-align:right;">${money(row.taxableValue)}</td>
              ${
                invoice.isInterState
                  ? `<td style="text-align:right;">${money(row.igst)}</td>`
                  : `<td style="text-align:right;">${money(row.cgst)}</td>` +
                    `<td style="text-align:right;">${money(row.sgst)}</td>`
              }
              <td style="text-align:right;">${money(row.totalAmount)}</td>
            </tr>`,
          )
          .join("");
        const licences = invoice.supplier.drugLicenses.length
          ? `<p style="margin:2px 0;">D.L. No: ${esc(invoice.supplier.drugLicenses.join(", "))}</p>`
          : "";
        const buyerGstin = invoice.buyer.gstin
          ? `<p style="margin:2px 0;">GSTIN: ${esc(invoice.buyer.gstin)}</p>`
          : "";
        const pharmacist = invoice.pharmacist.name
          ? `<p style="margin:2px 0;">Pharmacist: ${esc(invoice.pharmacist.name)}${
              invoice.pharmacist.registrationNo
                ? ` (Reg. ${esc(invoice.pharmacist.registrationNo)})`
                : ""
            }</p>`
          : "";
        const adjustedNote = invoice.isAdjusted
          ? `<p style="margin:8px 0 0;font-style:italic;">This bill has been adjusted since it was first issued.</p>`
          : "";
        printWindow.document.write(`
        <html>
          <head>
            <title>${esc(invoice.invoiceNumber ?? invoice.code)}</title>
            <style>${sheetPageStyle(format)}</style>
          </head>
          <body style="font-family: Arial, sans-serif; padding: 24px; font-size: 12px;">
            <h2 style="margin: 0 0 4px; text-align:center;">Tax Invoice</h2>
            <div style="display:flex; justify-content:space-between; gap:24px; margin-bottom:12px;">
              <div>
                <p style="margin:2px 0;"><strong>${esc(
                  invoice.supplier.tradeName ??
                    invoice.supplier.legalName ??
                    "Pharmacy",
                )}</strong></p>
                <p style="margin:2px 0;">${esc(invoice.supplier.address)}</p>
                <p style="margin:2px 0;">GSTIN: ${esc(invoice.supplier.gstin) || "-"}</p>
                ${licences}
              </div>
              <div style="text-align:right;">
                <p style="margin:2px 0;">Invoice No: <strong>${esc(
                  invoice.invoiceNumber ?? invoice.code,
                )}</strong></p>
                <p style="margin:2px 0;">Date: ${esc(invoice.invoiceDate) || "-"}</p>
                <p style="margin:2px 0;">FY: ${esc(invoice.financialYear) || "-"}</p>
                <p style="margin:2px 0;">Place of supply: ${esc(
                  invoice.buyer.placeOfSupplyStateCode,
                ) || "-"}</p>
              </div>
            </div>
            <div style="border-top:1px solid #999; padding-top:8px; margin-bottom:12px;">
              <p style="margin:2px 0;">Billed to: <strong>${esc(invoice.buyer.name)}</strong></p>
              ${invoice.buyer.mobile ? `<p style="margin:2px 0;">Mobile: ${esc(invoice.buyer.mobile)}</p>` : ""}
              ${buyerGstin}
            </div>
            <table style="width: 100%; border-collapse: collapse;" border="1" cellpadding="5">
              <thead>
                <tr>
                  <th>#</th><th align="left">Item</th><th align="left">Batch</th>
                  <th>Expiry</th><th>HSN</th><th>Qty</th>
                  <th align="right">Rate</th><th align="right">Disc</th>
                  <th align="right">Taxable</th><th>GST%</th>
                  ${taxColumns}
                  <th align="right">Total</th>
                </tr>
              </thead>
              <tbody>${rows}</tbody>
            </table>

            <h4 style="margin:16px 0 4px;">HSN Summary</h4>
            <table style="width: 100%; border-collapse: collapse;" border="1" cellpadding="5">
              <thead>
                <tr>
                  <th align="left">HSN</th><th>Rate</th><th align="right">Taxable</th>
                  ${taxColumns}
                  <th align="right">Total</th>
                </tr>
              </thead>
              <tbody>${hsnRows}</tbody>
            </table>

            <div style="margin-top:12px; display:flex; justify-content:flex-end;">
              <table cellpadding="4">
                <tr><td>Gross</td><td style="text-align:right;">${money(invoice.totals.grossAmount)}</td></tr>
                <tr><td>Discount</td><td style="text-align:right;">${money(invoice.totals.discountAmount)}</td></tr>
                <tr><td>Taxable value</td><td style="text-align:right;">${money(invoice.totals.taxableValue)}</td></tr>
                ${
                  invoice.isInterState
                    ? `<tr><td>IGST</td><td style="text-align:right;">${money(invoice.totals.igstAmount)}</td></tr>`
                    : `<tr><td>CGST</td><td style="text-align:right;">${money(invoice.totals.cgstAmount)}</td></tr>` +
                      `<tr><td>SGST</td><td style="text-align:right;">${money(invoice.totals.sgstAmount)}</td></tr>`
                }
                <tr><td>Round off</td><td style="text-align:right;">${money(invoice.totals.roundOffAmount)}</td></tr>
                <tr><td><strong>Invoice total</strong></td><td style="text-align:right;"><strong>${money(invoice.totals.invoiceTotal)}</strong></td></tr>
                <tr><td>Paid</td><td style="text-align:right;">${money(invoice.payment.paidAmount)}</td></tr>
                <tr><td>Due</td><td style="text-align:right;">${money(invoice.payment.dueAmount)}</td></tr>
                <tr><td>Status</td><td style="text-align:right;">${esc(invoice.payment.status)}</td></tr>
              </table>
            </div>
            <p style="margin-top:8px;">Amount in words: ${esc(invoice.totals.amountInWords)}</p>
            ${pharmacist}
            ${adjustedNote}
          </body>
        </html>
      `);
        printWindow.document.close();
        printWindow.focus();
        printWindow.print();
      } catch (error) {
        toast.error(
          error instanceof Error ? error.message : "Failed to reprint invoice",
        );
      }
    },
    [posSettings?.receiptFormat],
  );

  const subtotal = useMemo(
    () => cart.reduce((s, c) => s + c.medicine.sellingPrice * c.qty, 0),
    [cart],
  );

  /**
   * Line discounts, summed.
   *
   * Kept separate from the bill discount because the server applies them in
   * that order — line first, then the bill discount shared over what each line
   * is still worth. Adding them together here would show a total the checkout
   * would not agree with.
   */
  const lineDiscountTotal = useMemo(
    () =>
      cart.reduce(
        (sum, item) =>
          sum +
          (item.medicine.sellingPrice *
            item.qty *
            (item.discountPercent ?? 0)) /
            100,
        0,
      ),
    [cart],
  );
  const netOfLineDiscount = Math.max(0, subtotal - lineDiscountTotal);
  const gstAmount = useMemo(
    () =>
      cart.reduce((s, c) => {
        // Net of this line's own discount, matching the server: tax is charged
        // on what is actually being sold, not on the pre-discount price.
        const lineValue =
          c.medicine.sellingPrice * c.qty * (1 - (c.discountPercent ?? 0) / 100);
        return (
          s +
          (lineValue *
            (c.medicine.gstPercent || posSettings?.defaultTaxPercent || 0)) /
            100
        );
      }, 0),
    [cart, posSettings?.defaultTaxPercent],
  );
  const billDiscountAmount = (netOfLineDiscount * discount) / 100;
  const discountAmount = lineDiscountTotal + billDiscountAmount;
  const grandTotal =
    subtotal + gstAmount - discountAmount + deliveryAmount;
  const normalizedGrandTotal = Number(grandTotal.toFixed(2));
  // The advance settles the bill before any tender is counted. What is left
  // after it is what the drawer has to cover, so every figure below works off
  // the remainder rather than the gross.
  const walletApplied =
    customerType === "patient" && Number.isFinite(requestedWalletAmount)
      ? Number(
          Math.min(
            Math.max(0, requestedWalletAmount),
            walletBalance ?? 0,
            normalizedGrandTotal,
          ).toFixed(2),
        )
      : 0;
  const payableAfterWallet = Number(
    Math.max(0, normalizedGrandTotal - walletApplied).toFixed(2),
  );
  const isPaidAmountValid =
    Number.isFinite(paidAmount) &&
    paidAmount >= 0 &&
    paidAmount <= payableAfterWallet;
  const dueAmount = isPaidAmountValid
    ? Number(Math.max(0, payableAfterWallet - paidAmount).toFixed(2))
    : 0;
  const totalItems = cart.reduce((s, c) => s + c.qty, 0);
  const rxCount = cart.filter((c) => c.medicine.prescriptionRequired).length;

  /** Lines needing a prescription on file before they can legally be sold. */
  const scheduledLines = useMemo(
    () =>
      cart
        .map((item) => ({
          item,
          schedule: classifySchedule(item.medicine.schedule),
        }))
        .filter(
          (entry): entry is { item: CartItem; schedule: "H" | "H1" | "X" } =>
            entry.schedule !== null,
        ),
    [cart],
  );
  const hasPrescriptionOnFile = Boolean(
    activePrescriptionContext?.prescriptionId,
  );
  const scheduleBlocked =
    Boolean(posSettings?.enforceScheduleRx) &&
    scheduledLines.length > 0 &&
    !hasPrescriptionOnFile;

  const nearExpiryDays = posSettings?.nearExpiryDaysMedicine ?? 90;

  useEffect(() => {
    if (!paidAmountTouched) {
      setPaidAmountInput(
        payableAfterWallet > 0 ? payableAfterWallet.toFixed(2) : "",
      );
    }
  }, [payableAfterWallet, paidAmountTouched]);

  /**
   * Who could sign off the discount currently typed.
   *
   * Fetched only once an approval is actually needed, and re-fetched when the
   * percentage changes — somebody who can approve 15% may not be able to
   * approve 40%, and showing them anyway would end in a refusal at checkout
   * with a queue watching.
   */
  useEffect(() => {
    if (!needsDiscountApproval) {
      setApprovers([]);
      setApproverId("");
      setApprovalPin("");
      return;
    }

    let active = true;
    void (async () => {
      try {
        const options = await pharmacyService.listDiscountApprovers(discount);
        if (!active) return;
        setApprovers(options);
        // Keep a chosen approver only while they can still authorise the
        // amount now being asked for.
        setApproverId((current) =>
          options.some((option) => option.userId === current) ? current : "",
        );
      } catch {
        if (active) setApprovers([]);
      }
    })();
    return () => {
      active = false;
    };
  }, [needsDiscountApproval, discount]);

  /**
   * The patient's advance balance, read fresh on every patient change.
   *
   * Failing quietly is deliberate, as with the discount cap: the server
   * clamps and refuses an overdraw regardless, and blocking the counter
   * because an advisory figure could not be fetched would be worse than not
   * offering the advance at all.
   */
  useEffect(() => {
    const patientId =
      customerType === "patient" ? selectedPatient?.id : undefined;
    setWalletAmountInput("");
    if (!patientId) {
      setWalletBalance(null);
      return;
    }

    let active = true;
    void (async () => {
      try {
        const statement = await pharmacyService.getWalletStatement(patientId);
        if (active) setWalletBalance(Number(statement.balance ?? 0));
      } catch {
        if (active) setWalletBalance(null);
      }
    })();
    return () => {
      active = false;
    };
  }, [customerType, selectedPatient?.id]);

  /**
   * The signed-in user's own discount ceiling.
   *
   * A failure here is deliberately silent: the cap is enforced at checkout
   * regardless, and blocking the counter because an advisory number could not
   * be read would be worse than not showing it.
   */
  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const cap = await pharmacyService.getMyDiscountCap();
        if (active) setDiscountCap(cap);
      } catch {
        if (active) setDiscountCap(null);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  /**
   * Show the batch about to leave the shelf, before the bill is committed.
   *
   * Debounced, because this fires on every keystroke in a quantity box. Lines
   * where the pharmacist already picked a batch are skipped — there is nothing
   * to predict once the choice is made.
   */
  useEffect(() => {
    const lines = cart.filter((item) => !item.batchId && item.qty > 0);
    if (!lines.length) {
      setFefoPreviews({});
      return;
    }

    let active = true;
    const timer = setTimeout(() => {
      void (async () => {
        const results = await Promise.all(
          lines.map(async (item) => {
            try {
              const preview = await pharmacyService.previewFefoAllocation(
                item.medicine.id,
                {
                  qty: item.qty,
                  pharmacyId: activePharmacyId || undefined,
                  courseDuration: item.courseDuration,
                },
              );
              return [item.medicine.id, preview] as const;
            } catch {
              // A preview that cannot be fetched simply is not shown; the line
              // still bills, and the server allocates as it always did.
              return null;
            }
          }),
        );
        if (!active) return;
        setFefoPreviews(
          Object.fromEntries(
            results.filter((entry): entry is NonNullable<typeof entry> =>
              Boolean(entry),
            ),
          ),
        );
      })();
    }, 250);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [cart, activePharmacyId]);

  /** Load the batches for whichever line has its picker open. */
  useEffect(() => {
    if (!batchPickerFor) return;

    let active = true;
    setBatchPickerLoading(true);
    void (async () => {
      try {
        const batches = await pharmacyService.listMedicineBatches(
          batchPickerFor,
          { pharmacyId: activePharmacyId || undefined, sellableOnly: true },
        );
        if (active) {
          setBatchOptions((prev) => ({ ...prev, [batchPickerFor]: batches }));
        }
      } catch (error) {
        if (active) {
          toast.error(
            error instanceof Error ? error.message : "Failed to load batches",
          );
          setBatchPickerFor(null);
        }
      } finally {
        if (active) setBatchPickerLoading(false);
      }
    })();

    return () => {
      active = false;
    };
  }, [batchPickerFor, activePharmacyId]);

  /**
   * Pick a batch by hand.
   *
   * A reason is attached whenever the chosen batch skips one expiring sooner —
   * an override without a reason cannot be told apart from a mistake when
   * someone reviews it later, which is the whole point of recording it.
   */
  const chooseBatch = useCallback(
    (medicineId: string, batch: PharmacyMedicineBatch | null) => {
      setCart((prev) =>
        prev.map((item) => {
          if (item.medicine.id !== medicineId) return item;
          if (!batch) {
            return {
              medicine: item.medicine,
              qty: item.qty,
              unitMode: item.unitMode,
            };
          }
          const candidates = batchOptions[medicineId] ?? [];
          const skipsEarlier = candidates.some(
            (option) =>
              option.id !== batch.id &&
              option.isSellable &&
              option.availableQty > 0 &&
              option.expiryDate < batch.expiryDate,
          );
          return {
            ...item,
            batchId: batch.id,
            fefoOverrideReason: skipsEarlier
              ? (item.fefoOverrideReason ?? "Customer Request")
              : undefined,
          };
        }),
      );
      setBatchPickerFor(null);
    },
    [batchOptions],
  );

  const setLineDiscount = useCallback(
    (medicineId: string, percent: number) => {
      setCart((prev) =>
        prev.map((item) =>
          item.medicine.id === medicineId
            ? {
                ...item,
                discountPercent: Math.min(100, Math.max(0, percent)) || undefined,
              }
            : item,
        ),
      );
    },
    [],
  );

  const setOverrideReason = useCallback(
    (medicineId: string, reason: PharmacyFefoOverrideReason) => {
      setCart((prev) =>
        prev.map((item) =>
          item.medicine.id === medicineId
            ? { ...item, fefoOverrideReason: reason }
            : item,
        ),
      );
    },
    [],
  );

  const holdBill = () => {
    if (cart.length === 0) return;
    if (!isPaidAmountValid) {
      toast.error("Paid amount cannot exceed total amount");
      return;
    }
    if (posSettings?.enableMultiplePharmacies && !activePharmacyId) {
      toast.error("Select a pharmacy before holding the bill");
      return;
    }
    void (async () => {
      try {
        const heldBill = await pharmacyService.createPosHeldBill(
          buildCheckoutPayload(),
        );
        setHeldBills((prev) => [
          toHeldBillView(heldBill, medicinesData),
          ...prev.filter((item) => item.id !== heldBill.id),
        ]);
        clearCart();
        toast.success("Bill held successfully");
      } catch (error) {
        toast.error(
          error instanceof Error ? error.message : "Failed to hold bill",
        );
      }
    })();
  };

  const resumeBill = (billId: string) => {
    void (async () => {
      try {
        const bill = await pharmacyService.resumePosHeldBill(billId);
        const view = toHeldBillView(bill, medicinesData);
        setCart(view.items);
        setDiscount(view.discountPercent);
        setPaidAmountInput(view.paidAmount.toFixed(2));
        setPaidAmountTouched(true);
        setPaymentMethod(view.paymentMethod);
        setCustomerType(view.customerType);
        if (view.customerType === "patient" && bill.patientId) {
          setWalkInCustomerName("");
          setWalkInCustomerMobile("");
          setSelectedPatient({
            id: bill.patientId,
            patientNumber: bill.patientNumber ?? bill.patientId,
            fullName: bill.customerName,
            phone: null,
            email: null,
          });
        } else {
          setWalkInCustomerName(
            bill.customerName === "Walk-in" ? "" : bill.customerName,
          );
          setWalkInCustomerMobile(bill.customerMobile ?? "");
          setSelectedPatient(null);
        }
        setActivePrescriptionContext(
          view.consultationId && view.prescriptionId
            ? {
                consultationId: view.consultationId,
                prescriptionId: view.prescriptionId,
              }
            : null,
        );
        setHeldBills((prev) => prev.filter((b) => b.id !== billId));
        setShowHeldBills(false);
        setLeftTab("cart");
      } catch (error) {
        toast.error(
          error instanceof Error ? error.message : "Failed to resume held bill",
        );
      }
    })();
  };

  const deleteHeldBill = (billId: string) => {
    void (async () => {
      if (
        !(await confirmAction({
          title: "Discard this held bill?",
          description: "The items on it are dropped. This cannot be undone.",
          confirmLabel: "Discard",
        }))
      )
        return;
      try {
        await pharmacyService.discardPosHeldBill(billId);
        setHeldBills((prev) => prev.filter((b) => b.id !== billId));
      } catch (error) {
        toast.error(
          error instanceof Error
            ? error.message
            : "Failed to discard held bill",
        );
      }
    })();
  };

  const completeSale = async () => {
    if (!canSubmitSale) return;

    /**
     * Offline, the bill is queued rather than lost.
     *
     * An amendment is deliberately not queueable: it rewrites a sale the
     * terminal cannot re-read while offline, so replaying it later could
     * correct a bill that has changed underneath it. A correction can wait for
     * the connection; a customer at the counter cannot.
     */
    if (!offline.isOnline && !editingSaleId) {
      const reference = buildLocalReference(
        offline.terminalId,
        offlineSequence,
      );
      const queued = offline.queueBill(buildCheckoutPayload(), reference);

      if (!queued.accepted) {
        toast.error(queued.reason ?? "This bill could not be queued");
        return;
      }

      setOfflineSequence((next) => next + 1);
      toast.success(
        `Offline — bill saved as ${reference}. It will be invoiced when the connection returns.`,
      );
      clearCart();
      return;
    }

    try {
      const payload = buildCheckoutPayload();
      const sale = editingSaleId
        ? await pharmacyService.adjustPosSale(editingSaleId, payload)
        : await pharmacyService.createPosCheckout(payload);
      const saleView = toRecentSaleView(sale, medicinesData, pharmacistName);
      setRecentSales((prev) => [
        saleView,
        ...prev.filter((item) => item.id !== sale.id),
      ]);
      setLastCompletedSaleId(sale.id);

      if (canDispense) {
        const pendingResponse = await pharmacyService.listPendingPrescriptions({
          branchId: activeBranch?.id,
          pharmacyId: activePharmacyId || undefined,
          date: new Date().toISOString().slice(0, 10),
          page: 1,
          limit: 50,
          sortBy: "startTime:ASC",
        });
        setPendingPrescriptions(
          pendingResponse.data
            .map(toPendingPrescriptionView)
            .filter((item) => item.status !== "Dispensed"),
        );
      }

      const refreshedMedicines = await pharmacyService.listMedicines({
        page: 1,
        limit: 100,
        pharmacyId: activePharmacyId || undefined,
      });
      setMedicinesData(refreshedMedicines.data.filter((item) => item.isActive));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Checkout failed");
      return;
    }

    setShowCompletedToast(true);
    setTimeout(() => setShowCompletedToast(false), 3000);
    clearCart();
  };

  const fillFromPrescription = useCallback(
    async (rx: PendingPrescription) => {
      setCustomerType("patient");
      setWalkInCustomerName("");
      setWalkInCustomerMobile("");
      setSelectedPatient({
        id: rx.patientId,
        patientNumber: rx.patientNumber || rx.patientId,
        fullName: rx.patientName,
        phone: null,
        email: null,
      });

      // A prescribed item that is not in the page held in memory used to be
      // reported as "could not be mapped to pharmacy master" — which was a lie
      // whenever the item simply sat further down the catalogue. Look the
      // missing ones up before deciding they are unmappable. Bounded by the
      // size of a prescription, so this is a handful of requests at most.
      let catalogue = medicinesData;
      const missing = rx.items.filter(
        (item) => !resolveRxMedicine(item, catalogue),
      );
      if (missing.length > 0) {
        const lookups = await Promise.allSettled(
          missing.map((item) =>
            pharmacyService.listMedicines({
              search: item.medication,
              page: 1,
              limit: COUNTER_SEARCH_LIMIT,
              pharmacyId: activePharmacyId || undefined,
            }),
          ),
        );
        const found = lookups.flatMap((result) =>
          result.status === "fulfilled" ? result.value.data : [],
        );
        if (found.length > 0) {
          catalogue = mergeMedicines(catalogue, found);
          setMedicinesData(catalogue);
        }
      }

      const newCartItems: CartItem[] = [];
      let unresolved = 0;
      for (const item of rx.items) {
        const med = resolveRxMedicine(item, catalogue);
        if (med && med.status !== "Out of Stock" && med.status !== "Expired") {
          const qty = Math.min(item.quantity, med.stockQty);
          if (qty > 0) {
            newCartItems.push({
              medicine: med,
              qty,
              unitMode: "loose",
              // Carried so the batch preview can say whether the pack will
              // outlast the course. A walk-in line has no course and so gets
              // no check.
              courseDuration: item.duration || undefined,
            });
          }
        } else {
          unresolved += 1;
        }
      }
      if (newCartItems.length > 0) {
        setCart(newCartItems);
        setActivePrescriptionContext({
          consultationId: rx.consultationId,
          prescriptionId: rx.id,
        });
      }
      if (unresolved > 0) {
        toast.error(
          `${unresolved} prescription item(s) could not be mapped to pharmacy master`,
        );
      }
      setRightTab("products");
    },
    [medicinesData, activePharmacyId],
  );

  const pendingRxCount = pendingPrescriptions.filter(
    (rx) => rx.status !== "Dispensed",
  ).length;
  const canSubmitSale =
    (cart.length > 0 || editingSaleId !== null) &&
    (!posSettings?.enableMultiplePharmacies || Boolean(activePharmacyId)) &&
    isPaidAmountValid &&
    !scheduleBlocked &&
    // Blocked here as well as on the server. The server is the rule; this is
    // so the operator finds out before the customer is told a total.
    (!needsDiscountApproval || (Boolean(approverId) && approvalPin.length >= 4));
  const submitButtonLabel = editingSaleId ? "Edit Sale" : "Complete Sale";

  /**
   * The two actions that are plain functions rather than callbacks.
   *
   * Kept in a ref so the keyboard listener can stay registered across renders
   * and still call the current version. Naming them as dependencies would
   * re-attach a window listener on every render — on a counter, that is every
   * keystroke.
   */
  const latestActions = useRef({ completeSale, holdBill });
  latestActions.current = { completeSale, holdBill };

  /**
   * Keyboard-first billing, and a scanner that works wherever the caret is.
   *
   * One listener on the window rather than handlers on each control: §14 asks
   * for a counter completable without a mouse, which means a shortcut has to
   * fire regardless of what happens to be focused. Everything it can reach is
   * a callback declared above, so nothing here reimplements an action.
   */
  useEffect(() => {
    if (!isOpen) return;

    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const isTyping =
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLSelectElement ||
        target?.isContentEditable === true;

      // ── scanner first: a burst that resolves to a code adds the item and
      //    the keystrokes never reach anything else.
      const scan = feedScanner(
        scanStateRef.current,
        { key: event.key },
        event.timeStamp || performance.now(),
      );
      scanStateRef.current = scan.state;

      if (scan.scanned) {
        const code = scan.scanned;
        const match = medicinesData.find(
          (medicine) =>
            medicine.isActive &&
            (medicine.barcode === code || medicine.code === code),
        );
        if (match) {
          event.preventDefault();
          addToCart(match);
          setSearchQuery("");
          toast.success(`Scanned ${match.name}`);
          return;
        }

        // Not in the page held in memory, which is not the same as not
        // existing — ask the server before telling the pharmacist the barcode
        // is dead.
        event.preventDefault();
        void (async () => {
          try {
            const response = await pharmacyService.listMedicines({
              search: code,
              page: 1,
              limit: COUNTER_SEARCH_LIMIT,
            });
            const scanned = response.data.find(
              (medicine) =>
                medicine.isActive &&
                (medicine.barcode === code || medicine.code === code),
            );
            if (!scanned) {
              // Say so rather than silently doing nothing, because the
              // pharmacist otherwise scans again and again at a dead item.
              toast.error(`No medicine matches barcode ${code}`);
              return;
            }
            setMedicinesData((current) => mergeMedicines(current, [scanned]));
            addToCart(scanned);
            setSearchQuery("");
            toast.success(`Scanned ${scanned.name}`);
          } catch {
            toast.error(`Could not look up barcode ${code}`);
          }
        })();
        return;
      }

      const action = resolveShortcut(event, { isTyping });
      if (!action) return;

      // Enter is only ours while the search box has something in it — it must
      // still submit a form or pick a dropdown entry everywhere else.
      if (action === "addFirstResult") {
        if (
          target !== searchRef.current ||
          !searchQuery.trim() ||
          filteredMedicines.length === 0
        ) {
          return;
        }
        event.preventDefault();
        addToCart(filteredMedicines[0]);
        setSearchQuery("");
        return;
      }

      switch (action) {
        case "focusSearch":
          event.preventDefault();
          searchRef.current?.focus();
          searchRef.current?.select();
          break;
        case "focusDiscount":
          event.preventDefault();
          discountRef.current?.focus();
          discountRef.current?.select();
          break;
        case "focusPaid":
          event.preventDefault();
          paidRef.current?.focus();
          paidRef.current?.select();
          break;
        case "payCash":
          event.preventDefault();
          setPaymentMethod("cash");
          break;
        case "payCard":
          event.preventDefault();
          setPaymentMethod("card");
          break;
        case "payUpi":
          event.preventDefault();
          setPaymentMethod("upi");
          break;
        case "holdBill":
          event.preventDefault();
          latestActions.current.holdBill();
          break;
        case "completeSale":
          event.preventDefault();
          if (canSubmitSale) {
            void latestActions.current.completeSale();
          }
          break;
        case "printLast":
          event.preventDefault();
          if (lastCompletedSaleId) {
            void handleReprint(lastCompletedSaleId);
          }
          break;
        case "removeLastLine":
          event.preventDefault();
          if (cart.length) {
            removeFromCart(cart[cart.length - 1].medicine.id);
          }
          break;
        case "newBill":
          event.preventDefault();
          clearCart();
          break;
        case "showHelp":
          event.preventDefault();
          setShowShortcuts((open) => !open);
          break;
        case "dismiss":
          if (showShortcuts) {
            setShowShortcuts(false);
          } else if (batchPickerFor) {
            setBatchPickerFor(null);
          } else if (searchQuery) {
            setSearchQuery("");
          }
          break;
        default:
          break;
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    isOpen,
    medicinesData,
    filteredMedicines,
    searchQuery,
    cart,
    canSubmitSale,
    lastCompletedSaleId,
    showShortcuts,
    batchPickerFor,
    addToCart,
    clearCart,
    removeFromCart,
    handleReprint,
  ]);


  /* ─── Edit Recent Sale (loads into cart for modification) ─── */
  const hydrateRecentSale = useCallback(
    async (sale: RecentSale) => {
      if (sale.items.length > 0 || sale.itemCount <= 0) {
        return sale;
      }

      const fullSale = await pharmacyService.getPosSale(sale.id);
      const hydrated = toRecentSaleView(
        fullSale,
        medicinesData,
        pharmacistName,
      );
      setRecentSales((prev) =>
        prev.map((item) => (item.id === sale.id ? hydrated : item)),
      );
      return hydrated;
    },
    [medicinesData, pharmacistName],
  );

  const editRecentSale = useCallback(
    (sale: RecentSale) => {
      void (async () => {
        try {
          const resolvedSale = await hydrateRecentSale(sale);
          if (resolvedSale.items.length === 0) {
            toast.error("This sale has no returnable items.");
            return;
          }

          setCart(resolvedSale.items.map((i) => ({ ...i })));
          if (resolvedSale.patientId) {
            setCustomerType("patient");
            setWalkInCustomerName("");
            setWalkInCustomerMobile("");
            setSelectedPatient({
              id: resolvedSale.patientId,
              patientNumber:
                resolvedSale.patientNumber ?? resolvedSale.patientId,
              fullName: resolvedSale.customer,
              phone: null,
              email: null,
            });
          } else {
            setCustomerType("walkin");
            setWalkInCustomerName(
              resolvedSale.customer === "Walk-in" ? "" : resolvedSale.customer,
            );
            setWalkInCustomerMobile(resolvedSale.customerMobile ?? "");
            setSelectedPatient(null);
          }
          setPaymentMethod(resolvedSale.paymentMethod);
          setPaidAmountInput(resolvedSale.paidAmount.toFixed(2));
          setPaidAmountTouched(true);
          setDiscount(
            resolvedSale.subtotal > 0
              ? Number(
                  (
                    (resolvedSale.discount / resolvedSale.subtotal) *
                    100
                  ).toFixed(2),
                )
              : 0,
          );
          setEditingSaleId(resolvedSale.id);
          setEditingSaleCode(resolvedSale.invoiceNo);
          setLeftTab("cart");
        } catch (error) {
          toast.error(
            error instanceof Error
              ? error.message
              : "Failed to open sale for return",
          );
        }
      })();
    },
    [hydrateRecentSale],
  );

  const sortedRecentSales = useMemo(
    () =>
      [...recentSales].sort(
        (left, right) =>
          new Date(right.createdAt).getTime() -
          new Date(left.createdAt).getTime(),
      ),
    [recentSales],
  );
  const todayBillCount = useMemo(
    () => recentSales.filter((sale) => sale.kind === "Sale").length,
    [recentSales],
  );
  const todayRxCount = useMemo(
    () => pendingPrescriptions.filter((rx) => rx.status !== "Dispensed").length,
    [pendingPrescriptions],
  );
  const todaySales = useMemo(
    () =>
      recentSales.reduce((sum, sale) => {
        const signedTotal =
          sale.kind === "Adjustment" ? Math.max(0, sale.total) : sale.total;
        return sum + signedTotal;
      }, 0),
    [recentSales],
  );
  const branchPharmacyOptions = useMemo(
    () =>
      activeBranch?.id
        ? pharmacyOptions.filter((item) => item.branchId === activeBranch.id)
        : pharmacyOptions,
    [activeBranch?.id, pharmacyOptions],
  );

  const isStandalonePage = mode === "page";
  const shouldRender = isStandalonePage || isOpen;

  const handleClose = useCallback(() => {
    if (isStandalonePage) {
      navigateTo("/pharmacy/dashboard");
      return;
    }

    onClose?.();
  }, [isStandalonePage, navigateTo, onClose]);

  if (!shouldRender) return null;

  return (
    <div
      className={
        isStandalonePage
          ? "flex h-screen w-full flex-col overflow-hidden bg-white dark:bg-zinc-900"
          : "fixed inset-0 z-50 flex flex-col bg-white dark:bg-zinc-900"
      }
      style={isStandalonePage ? undefined : { zIndex: 9999 }}
    >
      {/* Shortcut help — Ctrl + / from anywhere on the counter. */}
      {showShortcuts && (
        <div
          className="absolute inset-0 z-[60] flex items-center justify-center bg-black/40 p-4"
          onClick={() => setShowShortcuts(false)}
        >
          <div
            className="w-full max-w-md rounded-lg border border-gray-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 p-4 shadow-lg"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <p
                className="text-sm text-gray-900 dark:text-white"
                style={{ fontWeight: 600 }}
              >
                Keyboard shortcuts
              </p>
              <button
                type="button"
                onClick={() => setShowShortcuts(false)}
                aria-label="Close"
                className="text-gray-400 hover:text-gray-600 dark:text-zinc-500 dark:hover:text-zinc-300"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-[0.6875rem] text-gray-500 dark:text-zinc-400 mt-1">
              A bill can be taken without touching the mouse, and a barcode
              scanner works wherever the cursor happens to be.
            </p>
            <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5">
              {COUNTER_SHORTCUTS.map((binding) => (
                <div key={binding.action} className="contents">
                  <dt className="text-[0.6875rem] font-mono text-gray-900 dark:text-zinc-100 whitespace-nowrap">
                    {formatChord(binding.chord)}
                  </dt>
                  <dd className="text-[0.6875rem] text-gray-600 dark:text-zinc-300 m-0">
                    {binding.label}
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        </div>
      )}

      {/* Connection state. Shown only when there is something to say —
          a permanent "online" badge is noise the counter learns to ignore,
          and then misses the day it turns red. */}
      {(!offline.isOnline || offline.summary.total > 0) && (
        <div
          className={`flex flex-wrap items-center gap-2 px-3 md:px-4 py-1.5 text-[0.6875rem] border-b ${
            offline.isOnline
              ? "border-amber-200 dark:border-amber-900/50 bg-amber-50 dark:bg-amber-900/20 text-amber-700 dark:text-amber-300"
              : "border-red-200 dark:border-red-900/50 bg-red-50 dark:bg-red-900/20 text-red-700 dark:text-red-300"
          }`}
        >
          {offline.isOnline ? (
            <Clock className="w-3.5 h-3.5 shrink-0" />
          ) : (
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
          )}

          <span>
            {offline.isOnline
              ? offline.isSyncing
                ? `Syncing ${offline.summary.total} offline bill${
                    offline.summary.total === 1 ? "" : "s"
                  }…`
                : `${offline.summary.total} offline bill${
                    offline.summary.total === 1 ? "" : "s"
                  } waiting to be invoiced`
              : `Offline — billing continues. ${
                  offline.summary.total
                } bill${offline.summary.total === 1 ? "" : "s"} held on this terminal.`}
          </span>

          {/* §14.2: say which catalogue is on screen. A cache that presents
              itself as current is worse than no cache, because the operator
              stops checking the price against the pack. */}
          {catalogueSnapshot && (
            <span>
              Prices and stock are from the{" "}
              {describeSnapshotAge(catalogueSnapshot, Date.now())} &mdash; check
              the pack before quoting.
            </span>
          )}

          {offline.summary.stuck > 0 && (
            <span className="text-red-600 dark:text-red-400">
              {offline.summary.stuck} could not be sent and need attention.
            </span>
          )}

          {offline.isOnline && offline.summary.total > 0 && !offline.isSyncing && (
            <button
              type="button"
              onClick={() => void offline.syncNow()}
              className="ml-auto underline hover:no-underline"
            >
              Sync now
            </button>
          )}

          {!offline.isOnline && (
            <span className="ml-auto text-[0.625rem] opacity-80">
              Bills are numbered when the connection returns, so the invoice
              series stays gap-free.
            </span>
          )}
        </div>
      )}

      {/* ═══════════ HEADER ═══════════ */}
      <div className="flex items-center justify-between px-3 md:px-4 h-12 md:h-13 border-b border-gray-200 dark:border-zinc-700 bg-gray-50 dark:bg-zinc-800/80 shrink-0">
        <div className="flex items-center gap-2 md:gap-3 min-w-0">
          <div
            className="flex items-center justify-center w-8 h-8 rounded-lg"
            style={{ backgroundColor: "color-mix(in srgb, var(--brand-primary) 15%, transparent)" }}
          >
            <Pill className="w-4 h-4" style={{ color: "var(--brand-primary)" }} />
          </div>
          <div className="min-w-0">
            <h1 className="text-sm md:text-base text-gray-900 dark:text-zinc-100 truncate">
              Pharmacy POS
            </h1>
            <p className="text-[0.625rem] md:text-xs text-gray-500 dark:text-zinc-400 truncate hidden sm:block">
              Klinivate MG Road &middot; Pharmacist: {pharmacistName}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {posSettings?.enableMultiplePharmacies ? (
            <select
              value={activePharmacyId}
              onChange={(event) => {
                setActivePharmacyId(event.target.value);
                clearCart();
              }}
              className="h-8 w-[132px] rounded-md border border-gray-200 bg-white px-2 text-xs text-gray-700 outline-none focus:border-[var(--brand-primary)] dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 sm:w-[180px]"
            >
              <option value="">Select pharmacy</option>
              {branchPharmacyOptions.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
          ) : null}
          <Button
            variant="outline"
            size="sm"
            className="h-8 text-xs gap-1.5 relative"
            onClick={() => setShowHeldBills(!showHeldBills)}
          >
            <Pause className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Held</span>
            {heldBills.length > 0 && (
              <span
                className="flex items-center justify-center min-w-[18px] h-[18px] rounded-full text-[0.625rem] text-white px-1"
                style={{ backgroundColor: "var(--brand-primary)" }}
              >
                {heldBills.length}
              </span>
            )}
          </Button>

          <div className="hidden lg:flex items-center gap-3 text-xs text-gray-500 dark:text-zinc-400 border-l border-gray-200 dark:border-zinc-700 pl-3 ml-1">
            <span className="flex items-center gap-1">
              <Receipt className="w-3.5 h-3.5" /> {todayBillCount} bills
            </span>
            <span className="flex items-center gap-1">
              <Pill className="w-3.5 h-3.5" /> {todayRxCount} Rx
            </span>
            <span className="flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
              <Banknote className="w-3.5 h-3.5" /> {formatCurrency(todaySales)}
            </span>
          </div>

          {canOpenPosSettings ? (
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8"
              title="POS settings"
              aria-label="POS settings"
              onClick={() => navigateTo("/pharmacy/pos-settings")}
            >
              <Settings className="w-4 h-4" />
            </Button>
          ) : null}

          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8"
            title="Close the counter"
            aria-label="Close the counter"
            onClick={handleClose}
          >
            <X className="w-4 h-4" />
          </Button>
        </div>
      </div>

      {/* ═══════════ BODY ═══════════ */}
      <div className="flex flex-1 min-h-0 overflow-hidden relative">
        {/* ─── LEFT: Cart / Recent Sales — desktop only ─── */}
        <div className="hidden md:flex flex-1 flex-col min-w-0">
          {/* Left Tab Switcher */}
          <div className="flex items-center border-b border-gray-200 dark:border-zinc-700 shrink-0 bg-gray-50/50 dark:bg-zinc-800/30">
            <button
              onClick={() => setLeftTab("cart")}
              className={`flex items-center gap-1.5 px-4 py-2 text-xs border-b-2 transition-colors ${
                leftTab === "cart"
                  ? "border-[var(--brand-primary)] text-[var(--brand-primary)]"
                  : "border-transparent text-gray-500 dark:text-zinc-400 hover:text-gray-700 dark:hover:text-zinc-300"
              }`}
            >
              <ShoppingCart className="w-3.5 h-3.5" />
              Current Cart
              {totalItems > 0 && (
                <span
                  className="flex items-center justify-center min-w-[18px] h-[18px] rounded-full text-[0.625rem] text-white px-1"
                  style={{ backgroundColor: "var(--brand-primary)" }}
                >
                  {totalItems}
                </span>
              )}
            </button>
            <button
              onClick={() => setLeftTab("recent")}
              className={`flex items-center gap-1.5 px-4 py-2 text-xs border-b-2 transition-colors ${
                leftTab === "recent"
                  ? "border-[var(--brand-primary)] text-[var(--brand-primary)]"
                  : "border-transparent text-gray-500 dark:text-zinc-400 hover:text-gray-700 dark:hover:text-zinc-300"
              }`}
            >
              <History className="w-3.5 h-3.5" />
              Recent Sales
              <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500">
                ({recentSales.length})
              </span>
            </button>
          </div>

          {leftTab === "cart" ? (
            <>
              {editingSaleId ? (
                <div className="border-b border-amber-200 bg-amber-50 px-4 py-2 text-xs text-amber-700 dark:border-amber-900/40 dark:bg-amber-950/30 dark:text-amber-300">
                  Editing sale{" "}
                  <span className="font-semibold">
                    {editingSaleCode ?? editingSaleId}
                  </span>
                  . Remove some or all items, then click{" "}
                  <span className="font-semibold">{submitButtonLabel}</span> to
                  save the return.
                </div>
              ) : null}

              {/* Customer bar */}
              <div className="flex items-center gap-3 px-4 py-2 border-b border-gray-200 dark:border-zinc-700 shrink-0">
                <div className="flex bg-gray-100 dark:bg-zinc-700 rounded-lg p-0.5">
                  <button
                    onClick={() => {
                      setCustomerType("walkin");
                      setSelectedPatient(null);
                    }}
                    className={`px-2.5 py-1 rounded-md text-xs transition-colors ${
                      customerType === "walkin"
                        ? "bg-white dark:bg-zinc-600 text-gray-900 dark:text-zinc-100 shadow-sm"
                        : "text-gray-500 dark:text-zinc-400"
                    }`}
                  >
                    Walk-in
                  </button>
                  <button
                    onClick={() => setCustomerType("patient")}
                    className={`px-2.5 py-1 rounded-md text-xs transition-colors ${
                      customerType === "patient"
                        ? "bg-white dark:bg-zinc-600 text-gray-900 dark:text-zinc-100 shadow-sm"
                        : "text-gray-500 dark:text-zinc-400"
                    }`}
                  >
                    Patient
                  </button>
                </div>
                {customerType === "patient" ? (
                  <div
                    className="relative flex-1 max-w-sm"
                    ref={patientDropdownRef}
                  >
                    {selectedPatient ? (
                      <div className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg border border-gray-200 dark:border-zinc-600 bg-white dark:bg-zinc-700">
                        <Avatar className="w-6 h-6">
                          <AvatarFallback className="text-[0.5625rem] bg-sky-100 text-sky-700 dark:bg-sky-900/40 dark:text-sky-300">
                            {selectedPatient.fullName
                              .split(" ")
                              .map((n) => n[0])
                              .join("")}
                          </AvatarFallback>
                        </Avatar>
                        <span className="text-xs text-gray-900 dark:text-zinc-100 truncate">
                          {selectedPatient.fullName}
                        </span>
                        <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500">
                          {selectedPatient.patientNumber}
                        </span>
                        <button
                          onClick={() => {
                            setSelectedPatient(null);
                            setPatientSearch("");
                          }}
                          className="text-gray-400 hover:text-gray-600 dark:hover:text-zinc-300 ml-auto"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ) : (
                      <>
                        <div className="relative">
                          <User className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-gray-400" />
                          <Input
                            placeholder="Search patient..."
                            className="pl-8 h-8 text-xs"
                            value={patientSearch}
                            onChange={(e) => {
                              setPatientSearch(e.target.value);
                              setShowPatientDropdown(true);
                            }}
                            onFocus={() => setShowPatientDropdown(true)}
                          />
                        </div>
                        {showPatientDropdown && (
                          <div className="absolute left-0 right-0 top-full mt-1 bg-white dark:bg-zinc-800 border border-gray-200 dark:border-zinc-700 rounded-lg shadow-lg max-h-48 overflow-y-auto z-10">
                            {patientSearchLoading ? (
                              <p className="p-3 text-xs text-gray-400 dark:text-zinc-500 text-center">
                                Searching patients...
                              </p>
                            ) : patientResults.length === 0 ? (
                              <p className="p-3 text-xs text-gray-400 dark:text-zinc-500 text-center">
                                No patients found
                              </p>
                            ) : (
                              patientResults.map((p) => (
                                <button
                                  key={p.id}
                                  onClick={() => {
                                    setSelectedPatient(p);
                                    setShowPatientDropdown(false);
                                    setPatientSearch("");
                                  }}
                                  className="w-full flex items-center gap-2 px-3 py-2 text-left hover:bg-gray-50 dark:hover:bg-zinc-700/60 transition-colors"
                                >
                                  <Avatar className="w-6 h-6">
                                    <AvatarFallback className="text-[0.5625rem] bg-gray-100 dark:bg-zinc-700">
                                      {p.fullName
                                        .split(" ")
                                        .map((n) => n[0])
                                        .join("")}
                                    </AvatarFallback>
                                  </Avatar>
                                  <div className="min-w-0">
                                    <p className="text-xs text-gray-900 dark:text-zinc-100 truncate">
                                      {p.fullName}
                                    </p>
                                    <p className="text-[0.625rem] text-gray-500 dark:text-zinc-400">
                                      {p.patientNumber} &middot;{" "}
                                      {p.phone ?? "No phone"}
                                    </p>
                                  </div>
                                </button>
                              ))
                            )}
                          </div>
                        )}
                      </>
                    )}
                  </div>
                ) : (
                  <div className="flex flex-1 items-center gap-2 min-w-0">
                    <div className="flex items-center gap-1.5 text-xs text-gray-500 dark:text-zinc-400 shrink-0">
                      <User className="w-3.5 h-3.5" />
                      Walk-in Customer
                    </div>
                    <Input
                      aria-label="Walk-in customer name"
                      placeholder="Customer Name"
                      value={walkInCustomerName}
                      onChange={(event) =>
                        setWalkInCustomerName(event.target.value)
                      }
                      className="h-8 max-w-[220px] text-xs"
                    />
                    <Input
                      aria-label="Walk-in mobile number"
                      type="tel"
                      inputMode="tel"
                      placeholder="Mobile No"
                      value={walkInCustomerMobile}
                      onChange={(event) =>
                        setWalkInCustomerMobile(event.target.value)
                      }
                      className="h-8 max-w-[180px] text-xs"
                    />
                  </div>
                )}
              </div>

              {/* Prescriber — the Schedule H1 register's first column. Hidden
                  when a consultation is attached, because the doctor is
                  already recorded against it. */}
              {!activePrescriptionContext && (
                <div className="flex items-center gap-2 px-4 py-2 border-b border-gray-200 dark:border-zinc-700 shrink-0">
                  <div className="flex items-center gap-1.5 text-xs text-gray-500 dark:text-zinc-400 shrink-0">
                    <Stethoscope className="w-3.5 h-3.5" />
                    Prescribed by
                  </div>
                  <select
                    aria-label="Prescribing doctor"
                    value={prescriberId}
                    onChange={(event) => setPrescriberId(event.target.value)}
                    className="h-8 max-w-[240px] text-xs rounded-md border border-gray-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-2 cursor-pointer"
                  >
                    <option value="">Not recorded</option>
                    {prescriberOptions.map((option) => (
                      <option key={option.id} value={option.id}>
                        {option.name}
                      </option>
                    ))}
                    <option value="other">Outside doctor&hellip;</option>
                  </select>
                  {prescriberId === "other" && (
                    <>
                      <Input
                        aria-label="Outside doctor name"
                        placeholder="Doctor name"
                        value={outsideDoctorName}
                        onChange={(event) =>
                          setOutsideDoctorName(event.target.value)
                        }
                        className="h-8 max-w-[200px] text-xs"
                      />
                      <Input
                        aria-label="Outside doctor registration number"
                        placeholder="Registration no."
                        value={outsideDoctorRegNo}
                        onChange={(event) =>
                          setOutsideDoctorRegNo(event.target.value)
                        }
                        className="h-8 max-w-[170px] text-xs"
                      />
                    </>
                  )}
                </div>
              )}

              {/* Cart Table Header */}
              <div className="grid grid-cols-[32px_1fr_190px_115px_90px_32px] items-center gap-2 px-4 py-2 border-b border-gray-200 dark:border-zinc-700 bg-gray-50 dark:bg-zinc-800/50 text-[0.625rem] text-gray-500 dark:text-zinc-400 uppercase tracking-wider shrink-0">
                <span className="text-center">#</span>
                <span>Item</span>
                <span className="text-center">Sale Qty</span>
                <span className="text-right">Unit Price</span>
                <span className="text-right">Total</span>
                <span></span>
              </div>

              {/* Cart Items */}
              <div className="flex-1 overflow-y-auto">
                {cart.length === 0 ? (
                  <div className="flex flex-col items-center justify-center h-full text-gray-400 dark:text-zinc-500">
                    <ShoppingCart className="w-10 h-10 mb-2 opacity-40" />
                    <p className="text-sm">Cart is empty</p>
                    <p className="text-[0.6875rem] mt-0.5">
                      Select medicines from the right panel
                    </p>
                  </div>
                ) : (
                  <div className="divide-y divide-gray-100 dark:divide-zinc-800">
                    {cart.map((item, idx) => (
                      <div key={item.medicine.id}>
                      <div
                        className="grid grid-cols-[32px_1fr_190px_115px_90px_32px] items-center gap-2 px-4 py-2.5 hover:bg-gray-50/50 dark:hover:bg-zinc-800/30 transition-colors"
                      >
                        <span className="text-[0.6875rem] text-gray-400 dark:text-zinc-500 text-center">
                          {idx + 1}
                        </span>

                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <p className="text-xs text-gray-900 dark:text-zinc-100 truncate">
                              {item.medicine.name}
                            </p>
                            {item.medicine.prescriptionRequired && (
                              <span className="text-[0.5rem] px-1 py-0.5 rounded bg-purple-100 text-purple-700 dark:bg-purple-900/40 dark:text-purple-300 shrink-0">
                                Rx
                              </span>
                            )}
                            {(() => {
                              const schedule = classifySchedule(
                                item.medicine.schedule,
                              );
                              return schedule ? (
                                <span
                                  className={`text-[0.5rem] px-1 py-0.5 rounded shrink-0 ${scheduleBadgeClass(schedule)}`}
                                  title={
                                    schedule === "X"
                                      ? "Schedule X — prescription retained, register entry written"
                                      : schedule === "H1"
                                        ? "Schedule H1 — register entry written on sale"
                                        : "Schedule H — prescription required"
                                  }
                                >
                                  {scheduleLabel(schedule)}
                                </span>
                              ) : null;
                            })()}
                          </div>
                          <p className="text-[0.625rem] text-gray-500 dark:text-zinc-400 truncate">
                            {item.medicine.genericName} &middot;{" "}
                            {item.medicine.packSize} &middot;{" "}
                            {formatSaleUnitStock(item.medicine)}
                          </p>
                        </div>

                        <CartQuantityControl
                          item={item}
                          onModeChange={setCartUnitMode}
                          onQtyChange={updateCartUnitQty}
                          onStep={updateQty}
                        />

                        <span className="text-xs text-gray-600 dark:text-zinc-400 text-right">
                          {formatSaleUnitPriceLabel(item.medicine)}
                        </span>

                        <span className="text-xs text-gray-900 dark:text-zinc-100 text-right">
                          {formatCurrency(
                            item.medicine.sellingPrice * item.qty,
                          )}
                        </span>

                        <button
                          onClick={() => removeFromCart(item.medicine.id)}
                          className="flex items-center justify-center text-gray-300 hover:text-red-500 dark:text-zinc-600 dark:hover:text-red-400 transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      {/* Which batch leaves the shelf, and the chance to
                          choose another before the bill is committed. */}
                      <div className="pl-[42px] pr-4 pb-2 -mt-0.5">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[0.625rem]">
                          {item.batchId ? (
                            (() => {
                              const chosen = (
                                batchOptions[item.medicine.id] ?? []
                              ).find((batch) => batch.id === item.batchId);
                              return (
                                <>
                                  <Package className="w-3 h-3 text-gray-400 dark:text-zinc-500" />
                                  <span className="text-gray-600 dark:text-zinc-300">
                                    Batch {chosen?.batchNo ?? "selected"}
                                  </span>
                                  {chosen && (
                                    <span
                                      className={expiryToneClass(
                                        chosen.daysToExpiry,
                                        nearExpiryDays,
                                      )}
                                    >
                                      exp {formatExpiryShort(chosen.expiryDate)}
                                    </span>
                                  )}
                                  <span className="text-[0.5625rem] px-1 py-0.5 rounded bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300">
                                    Manual
                                  </span>
                                </>
                              );
                            })()
                          ) : fefoPreviews[item.medicine.id] ? (
                            (() => {
                              const preview = fefoPreviews[item.medicine.id];
                              return (
                                <>
                                  <Package className="w-3 h-3 text-gray-400 dark:text-zinc-500" />
                                  {preview.allocations.length === 0 ? (
                                    <span className="text-red-600 dark:text-red-400">
                                      No sellable batch available
                                    </span>
                                  ) : (
                                    preview.allocations.map((allocation) => (
                                      <span
                                        key={allocation.batchId}
                                        className="text-gray-600 dark:text-zinc-300"
                                      >
                                        {allocation.batchNo}
                                        <span className="text-gray-400 dark:text-zinc-500">
                                          {" "}
                                          &times;{allocation.qty}
                                        </span>{" "}
                                        <span
                                          className={expiryToneClass(
                                            allocation.daysToExpiry,
                                            nearExpiryDays,
                                          )}
                                        >
                                          exp{" "}
                                          {formatExpiryShort(
                                            allocation.expiryDate,
                                          )}
                                        </span>
                                      </span>
                                    ))
                                  )}
                                  {preview.shortfallQty > 0 && (
                                    <span className="text-[0.5625rem] px-1 py-0.5 rounded bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300">
                                      {preview.shortfallQty} short
                                    </span>
                                  )}
                                </>
                              );
                            })()
                          ) : (
                            <span className="text-gray-400 dark:text-zinc-500">
                              Resolving batch&hellip;
                            </span>
                          )}

                          <span className="flex items-center gap-1 ml-auto">
                            <BadgePercent className="w-3 h-3 text-gray-400 dark:text-zinc-500" />
                            <input
                              type="number"
                              min={0}
                              max={100}
                              value={item.discountPercent ?? ""}
                              onChange={(event) =>
                                setLineDiscount(
                                  item.medicine.id,
                                  Number(event.target.value),
                                )
                              }
                              placeholder="0"
                              title="Discount on this line only"
                              className="w-9 h-5 text-center text-[0.625rem] border border-gray-200 dark:border-zinc-600 rounded bg-transparent text-gray-900 dark:text-zinc-100 outline-none focus:border-[var(--brand-primary)]"
                            />
                            <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500">
                              %
                            </span>
                          </span>

                          <button
                            type="button"
                            onClick={() =>
                              setBatchPickerFor(
                                batchPickerFor === item.medicine.id
                                  ? null
                                  : item.medicine.id,
                              )
                            }
                            className="text-[0.625rem] text-[var(--brand-primary)] hover:underline"
                          >
                            {batchPickerFor === item.medicine.id
                              ? "Close"
                              : "Change"}
                          </button>

                          {item.batchId && (
                            <button
                              type="button"
                              onClick={() => chooseBatch(item.medicine.id, null)}
                              className="text-[0.625rem] text-gray-400 hover:text-gray-600 dark:text-zinc-500 dark:hover:text-zinc-300 hover:underline"
                            >
                              Back to FEFO
                            </button>
                          )}
                        </div>

                        {(() => {
                          const warning =
                            fefoPreviews[item.medicine.id]?.courseWarning;
                          if (!warning) return null;
                          return (
                            <div className="flex items-start gap-1.5 mt-1">
                              <Clock className="w-3 h-3 text-amber-500 shrink-0 mt-px" />
                              <span className="text-[0.625rem] text-amber-600 dark:text-amber-400">
                                Batch {warning.batchNo} expires{" "}
                                {warning.shortfallDays} day
                                {warning.shortfallDays === 1 ? "" : "s"} before
                                this course ends &mdash; consider a longer-dated
                                pack or a shorter supply.
                              </span>
                            </div>
                          );
                        })()}

                        {/* A hand-picked batch that skips one expiring sooner
                            has to say why - an override without a reason
                            cannot be told from a mistake at review time. */}
                        {item.batchId && item.fefoOverrideReason && (
                          <div className="flex items-center gap-1.5 mt-1">
                            <AlertTriangle className="w-3 h-3 text-amber-500 shrink-0" />
                            <span className="text-[0.625rem] text-amber-600 dark:text-amber-400">
                              Skips an earlier expiry &mdash; reason:
                            </span>
                            <select
                              value={item.fefoOverrideReason}
                              onChange={(event) =>
                                setOverrideReason(
                                  item.medicine.id,
                                  event.target
                                    .value as PharmacyFefoOverrideReason,
                                )
                              }
                              className="h-5 text-[0.625rem] border border-gray-200 dark:border-zinc-600 rounded bg-transparent text-gray-900 dark:text-zinc-100 outline-none focus:border-[var(--brand-primary)]"
                            >
                              {PHARMACY_FEFO_OVERRIDE_REASONS.map((reason) => (
                                <option key={reason} value={reason}>
                                  {reason}
                                </option>
                              ))}
                            </select>
                          </div>
                        )}

                        {batchPickerFor === item.medicine.id && (
                          <div className="mt-1.5 rounded-md border border-gray-200 dark:border-zinc-700 overflow-hidden">
                            {batchPickerLoading ? (
                              <p className="px-2.5 py-2 text-[0.625rem] text-gray-400 dark:text-zinc-500">
                                Loading batches&hellip;
                              </p>
                            ) : (batchOptions[item.medicine.id] ?? []).length ===
                              0 ? (
                              <p className="px-2.5 py-2 text-[0.625rem] text-gray-400 dark:text-zinc-500">
                                No sellable batch in this location
                              </p>
                            ) : (
                              <div className="divide-y divide-gray-100 dark:divide-zinc-800 max-h-40 overflow-y-auto">
                                {(batchOptions[item.medicine.id] ?? []).map(
                                  (batch) => (
                                    <button
                                      key={batch.id}
                                      type="button"
                                      onClick={() =>
                                        chooseBatch(item.medicine.id, batch)
                                      }
                                      className="w-full grid grid-cols-[1fr_70px_70px_60px] items-center gap-2 px-2.5 py-1.5 text-left hover:bg-gray-50 dark:hover:bg-zinc-800/50 transition-colors"
                                    >
                                      <span className="text-[0.625rem] text-gray-900 dark:text-zinc-100 truncate">
                                        {batch.batchNo}
                                        {/* Physically suspect but still
                                            countable: somebody has raised a
                                            damage, breakage or recall
                                            write-off against this batch and
                                            nobody has approved it yet, so
                                            every count still calls it
                                            sellable. Expiry already warned
                                            here; breakage did not. */}
                                        {batch.damageFlagReason ? (
                                          <span
                                            className="ml-1 text-[0.5625rem] px-1 py-px rounded bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300"
                                            title={`${batch.damageFlagQty} unit(s) flagged as ${batch.damageFlagReason.toLowerCase()} and awaiting write-off approval — check the pack before handing it over.`}
                                          >
                                            {batch.damageFlagReason}
                                          </span>
                                        ) : null}
                                      </span>
                                      <span
                                        className={`text-[0.625rem] ${expiryToneClass(
                                          batch.daysToExpiry,
                                          nearExpiryDays,
                                        )}`}
                                      >
                                        {formatExpiryShort(batch.expiryDate)}
                                      </span>
                                      <span className="text-[0.625rem] text-gray-500 dark:text-zinc-400 text-right">
                                        {batch.availableQty} left
                                      </span>
                                      <span className="text-[0.625rem] text-gray-500 dark:text-zinc-400 text-right">
                                        MRP {batch.mrp.toFixed(2)}
                                      </span>
                                    </button>
                                  ),
                                )}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          ) : (
            /* ─── Recent Sales View ─── */
            <div className="flex-1 overflow-y-auto">
              {sortedRecentSales.length === 0 ? (
                <div className="flex flex-col items-center justify-center h-full text-gray-400 dark:text-zinc-500">
                  <History className="w-10 h-10 mb-2 opacity-40" />
                  <p className="text-sm">No recent sales</p>
                </div>
              ) : (
                <div className="divide-y divide-gray-100 dark:divide-zinc-800">
                  {sortedRecentSales.map((sale) => {
                    const isExpanded = expandedSaleId === sale.id;
                    const displayTotals = getRecentSaleDisplayTotals(sale);
                    const pmLabel =
                      sale.paymentMethod === "cash"
                        ? "Cash"
                        : sale.paymentMethod === "card"
                          ? "Card"
                          : "UPI";
                    const pmColor =
                      sale.paymentMethod === "cash"
                        ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-400"
                        : sale.paymentMethod === "card"
                          ? "bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-400"
                          : "bg-purple-100 text-purple-700 dark:bg-purple-900/40 dark:text-purple-400";
                    return (
                      <div key={sale.id}>
                        <div
                          className="flex items-center gap-3 px-4 py-3 cursor-pointer hover:bg-gray-50/50 dark:hover:bg-zinc-800/30 transition-colors"
                          onClick={() => {
                            if (isExpanded) {
                              setExpandedSaleId(null);
                              return;
                            }

                            void (async () => {
                              try {
                                await hydrateRecentSale(sale);
                                setExpandedSaleId(sale.id);
                              } catch (error) {
                                toast.error(
                                  error instanceof Error
                                    ? error.message
                                    : "Failed to load sale detail",
                                );
                              }
                            })();
                          }}
                        >
                          <div className="flex items-center justify-center w-8 h-8 rounded-lg bg-gray-100 dark:bg-zinc-700/60 shrink-0">
                            <Receipt className="w-3.5 h-3.5 text-gray-500 dark:text-zinc-400" />
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="text-xs text-gray-900 dark:text-zinc-100">
                                {sale.invoiceNo}
                              </span>
                              <span
                                className={`text-[0.5rem] px-1.5 py-0.5 rounded-full ${
                                  sale.statusLabel === "Returned"
                                    ? "bg-rose-500/10 text-rose-600 dark:text-rose-400"
                                    : sale.statusLabel === "Adjusted"
                                      ? "bg-amber-500/10 text-amber-600 dark:text-amber-400"
                                      : "bg-[var(--brand-primary)]/10 text-[var(--brand-primary)]"
                                }`}
                              >
                                {sale.statusLabel}
                              </span>
                              <span
                                className={`text-[0.5rem] px-1.5 py-0.5 rounded-full ${pmColor}`}
                              >
                                {pmLabel}
                              </span>
                              <span
                                className={`text-[0.5rem] px-1.5 py-0.5 rounded-full ${
                                  sale.customerType === "walkin"
                                    ? "bg-orange-100 text-orange-700 dark:bg-orange-900/40 dark:text-orange-300"
                                    : "bg-indigo-100 text-indigo-700 dark:bg-indigo-900/40 dark:text-indigo-300"
                                }`}
                              >
                                {formatCustomerTypeLabel(sale.customerType)}
                              </span>
                              {sale.paymentStatus !== "Paid" && (
                                <span className="text-[0.5rem] px-1.5 py-0.5 rounded-full bg-amber-500/10 text-amber-600 dark:text-amber-400">
                                  {sale.paymentStatus}
                                </span>
                              )}
                            </div>
                            <p className="text-[0.625rem] text-gray-500 dark:text-zinc-400 truncate">
                              {sale.customer} &middot;{" "}
                              {(sale.originalItemCount || sale.itemCount) ?? 0}{" "}
                              item
                              {(sale.originalItemCount || sale.itemCount) !== 1
                                ? "s"
                                : ""}
                            </p>
                          </div>
                          <div className="text-right shrink-0">
                            <p className="text-xs text-gray-900 dark:text-zinc-100">
                              {formatSignedCurrency(displayTotals.total)}
                            </p>
                            <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500">
                              {sale.time}
                            </p>
                          </div>
                          <ChevronRight
                            className={`w-3.5 h-3.5 text-gray-300 dark:text-zinc-600 transition-transform shrink-0 ${isExpanded ? "rotate-90" : ""}`}
                          />
                        </div>

                        {isExpanded && (
                          <div className="px-4 pb-3">
                            <div className="ml-11 space-y-1 mb-2.5">
                              {(sale.originalItems.length > 0
                                ? sale.originalItems
                                : sale.items
                              ).map((item) => (
                                <div
                                  key={item.medicine.id}
                                  className="flex items-center justify-between py-1 px-2.5 rounded bg-gray-50 dark:bg-zinc-800/50"
                                >
                                  <div className="flex-1 min-w-0">
                                    <p className="text-[0.6875rem] text-gray-900 dark:text-zinc-100 truncate">
                                      {item.medicine.name}
                                    </p>
                                    <p className="text-[0.5625rem] text-gray-500 dark:text-zinc-400">
                                      {item.medicine.genericName}
                                    </p>
                                  </div>
                                  <div className="flex items-center gap-3 shrink-0 text-[0.6875rem]">
                                    <span className="text-gray-500 dark:text-zinc-400">
                                      {formatSaleUnitQty(
                                        item.medicine,
                                        item.qty,
                                      )}
                                    </span>
                                    <span className="text-gray-900 dark:text-zinc-100 w-16 text-right">
                                      {formatCurrency(
                                        item.medicine.sellingPrice * item.qty,
                                      )}
                                    </span>
                                  </div>
                                </div>
                              ))}
                            </div>
                            {sale.adjustments.length > 0 ? (
                              <div className="ml-11 mb-2.5 space-y-2">
                                {sale.adjustments.map((adjustment) => (
                                  <div
                                    key={`${adjustment.label}-${adjustment.createdAt}`}
                                    className="rounded border border-gray-200 px-2.5 py-2 dark:border-zinc-700"
                                  >
                                    <div className="mb-1 flex items-center justify-between gap-2">
                                      <span
                                        className={`text-[0.625rem] px-1.5 py-0.5 rounded-full ${
                                          adjustment.label === "Returned"
                                            ? "bg-rose-500/10 text-rose-600 dark:text-rose-400"
                                            : "bg-amber-500/10 text-amber-600 dark:text-amber-400"
                                        }`}
                                      >
                                        {adjustment.label}
                                      </span>
                                      <span className="text-[0.625rem] text-gray-500 dark:text-zinc-400">
                                        {new Date(
                                          adjustment.createdAt,
                                        ).toLocaleTimeString("en-US", {
                                          hour: "2-digit",
                                          minute: "2-digit",
                                        })}
                                      </span>
                                    </div>
                                    <div className="space-y-1">
                                      {adjustment.items.map((item) => (
                                        <div
                                          key={`${adjustment.createdAt}-${item.medicine.id}`}
                                          className="flex items-center justify-between text-[0.6875rem]"
                                        >
                                          <span className="text-gray-600 dark:text-zinc-300">
                                            {item.medicine.name}
                                          </span>
                                          <span
                                            className={
                                              item.qty < 0
                                                ? "text-rose-600 dark:text-rose-400"
                                                : "text-amber-600 dark:text-amber-400"
                                            }
                                          >
                                            {item.qty < 0 ? "" : "+"}
                                            {formatSaleUnitQty(
                                              item.medicine,
                                              item.qty,
                                            )}
                                          </span>
                                        </div>
                                      ))}
                                    </div>
                                  </div>
                                ))}
                              </div>
                            ) : null}
                            <div className="ml-11 flex items-center justify-between">
                              <div className="flex items-center gap-3 text-[0.625rem] text-gray-500 dark:text-zinc-400">
                                <span>
                                  Sub:{" "}
                                  {formatSignedCurrency(displayTotals.subtotal)}
                                </span>
                                <span>
                                  GST: {formatSignedCurrency(displayTotals.gst)}
                                </span>
                                {displayTotals.discount > 0 && (
                                  <span className="text-red-500">
                                    Disc: -
                                    {formatCurrency(displayTotals.discount)}
                                  </span>
                                )}
                                {displayTotals.returnAmount !== 0 && (
                                  <span className="text-rose-600 dark:text-rose-400">
                                    Return:{" "}
                                    {formatSignedCurrency(
                                      displayTotals.returnAmount,
                                    )}
                                  </span>
                                )}
                                {sale.dueAmount > 0 && (
                                  <span className="text-amber-600 dark:text-amber-400">
                                    Due: {formatCurrency(sale.dueAmount)}
                                  </span>
                                )}
                              </div>
                              <div className="flex gap-1.5">
                                <Button
                                  variant="outline"
                                  size="sm"
                                  className="h-7 text-[0.625rem] gap-1"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    editRecentSale(sale);
                                  }}
                                >
                                  <Edit3 className="w-3 h-3" />
                                  Edit / Return
                                </Button>
                                <Button
                                  variant="outline"
                                  size="sm"
                                  className="h-7 text-[0.625rem] gap-1"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    void handleReprint(sale.id);
                                  }}
                                >
                                  <Printer className="w-3 h-3" />
                                  Reprint
                                </Button>
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>

        {/* ─── RIGHT: Products / Pending Rx (compact list) ─── */}
        <div className="flex flex-col w-full md:w-[320px] lg:w-[340px] xl:w-[360px] shrink-0 border-l border-gray-200 dark:border-zinc-700 bg-gray-50 dark:bg-zinc-800/40">
          {/* Tab Switcher */}
          <div className="flex items-center border-b border-gray-200 dark:border-zinc-700 shrink-0">
            <button
              onClick={() => setRightTab("products")}
              className={`flex items-center gap-1.5 px-3 py-2 text-xs border-b-2 transition-colors ${
                rightTab === "products"
                  ? "border-[var(--brand-primary)] text-[var(--brand-primary)]"
                  : "border-transparent text-gray-500 dark:text-zinc-400 hover:text-gray-700 dark:hover:text-zinc-300"
              }`}
            >
              <Pill className="w-3.5 h-3.5" />
              Products
            </button>
            {canDispense && (
              <button
                onClick={() => setRightTab("prescriptions")}
                className={`flex items-center gap-1.5 px-3 py-2 text-xs border-b-2 transition-colors relative ${
                  rightTab === "prescriptions"
                    ? "border-[var(--brand-primary)] text-[var(--brand-primary)]"
                    : "border-transparent text-gray-500 dark:text-zinc-400 hover:text-gray-700 dark:hover:text-zinc-300"
                }`}
              >
                <FileText className="w-3.5 h-3.5" />
                Pending Rx
                {pendingRxCount > 0 && (
                  <span
                    className="flex items-center justify-center min-w-[18px] h-[18px] rounded-full text-[0.625rem] text-white px-1"
                    style={{
                      backgroundColor:
                        rightTab === "prescriptions" ? "var(--brand-primary)" : "#ef4444",
                    }}
                  >
                    {pendingRxCount}
                  </span>
                )}
              </button>
            )}
          </div>

          {rightTab === "products" ? (
            <>
              {/* Search + Category */}
              <div className="p-2 border-b border-gray-100 dark:border-zinc-800 shrink-0 space-y-1.5">
                <div className="relative">
                  <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-gray-400 dark:text-zinc-500" />
                  <Input
                    ref={searchRef}
                    placeholder="Search name, salt, code or scan barcode…  (F2)"
                    className="pl-8 pr-8 h-8 text-xs"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                  />
                  <ScanBarcode className="absolute right-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-gray-400 dark:text-zinc-500 cursor-pointer hover:text-gray-600 dark:hover:text-zinc-300" />
                </div>
                <div className="flex gap-1 overflow-x-auto pb-0.5 scrollbar-none">
                  <button
                    onClick={() => setActiveCategory(null)}
                    className={`px-2 py-0.5 rounded-full text-[0.625rem] whitespace-nowrap shrink-0 transition-colors ${
                      activeCategory === null
                        ? "text-white"
                        : "bg-gray-100 dark:bg-zinc-700 text-gray-500 dark:text-zinc-400 hover:bg-gray-200 dark:hover:bg-zinc-600"
                    }`}
                    style={
                      activeCategory === null
                        ? { backgroundColor: "var(--brand-primary)" }
                        : undefined
                    }
                  >
                    All
                  </button>
                  {medicineCategories.map((cat) => (
                    <button
                      key={cat}
                      onClick={() =>
                        setActiveCategory(activeCategory === cat ? null : cat)
                      }
                      className={`px-2 py-0.5 rounded-full text-[0.625rem] whitespace-nowrap shrink-0 transition-colors ${
                        activeCategory === cat
                          ? "text-white"
                          : "bg-gray-100 dark:bg-zinc-700 text-gray-500 dark:text-zinc-400 hover:bg-gray-200 dark:hover:bg-zinc-600"
                      }`}
                      style={
                        activeCategory === cat
                          ? { backgroundColor: "var(--brand-primary)" }
                          : undefined
                      }
                    >
                      {cat}
                    </button>
                  ))}
                </div>
              </div>

              {/* Compact Product List */}
              <div className="flex-1 overflow-y-auto">
                {filteredMedicines.length === 0 ? (
                  <div className="flex flex-col items-center justify-center h-full text-gray-400 dark:text-zinc-500">
                    <Package className="w-8 h-8 mb-2" />
                    <p className="text-xs">
                      {isSearching ? "Searching…" : "No medicines found"}
                    </p>
                  </div>
                ) : (
                  <div className="divide-y divide-gray-100 dark:divide-zinc-800">
                    {filteredMedicines.map((med) => {
                      const inCart = cart.find((c) => c.medicine.id === med.id);
                      const isDisabled =
                        med.status === "Out of Stock" ||
                        med.status === "Expired";
                      return (
                        <button
                          key={med.id}
                          onClick={() => addToCart(med)}
                          disabled={isDisabled}
                          className={`w-full flex items-center gap-2 px-2.5 py-2 text-left transition-colors ${
                            isDisabled
                              ? "opacity-40 cursor-not-allowed"
                              : inCart
                                ? "bg-sky-50/60 dark:bg-sky-900/10"
                                : "hover:bg-white dark:hover:bg-zinc-800/60"
                          }`}
                        >
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-1">
                              <p className="text-[0.6875rem] text-gray-900 dark:text-zinc-100 truncate">
                                {med.name}
                              </p>
                              {med.prescriptionRequired && (
                                <span className="text-[0.5rem] px-1 py-0.5 rounded bg-purple-100 text-purple-700 dark:bg-purple-900/40 dark:text-purple-300 shrink-0">
                                  Rx
                                </span>
                              )}
                            </div>
                            <p className="text-[0.5625rem] text-gray-500 dark:text-zinc-400 truncate">
                              {med.genericName} &middot; {med.packSize} &middot;{" "}
                              {formatSaleUnitStock(med)}
                            </p>
                          </div>
                          <div className="text-right shrink-0">
                            <p className="text-[0.6875rem] text-gray-900 dark:text-zinc-100">
                              {formatSaleUnitPriceLabel(med)}
                            </p>
                            <span
                              className={`text-[0.5rem] px-1 py-0.5 rounded-full ${statusColor(med.status)}`}
                            >
                              {med.status === "In Stock"
                                ? formatSaleUnitStock(med)
                                : med.status}
                            </span>
                          </div>
                          <div className="w-16 flex items-center justify-end shrink-0">
                            {inCart ? (
                              <span
                                className="flex min-w-0 items-center justify-center rounded-full px-1.5 py-0.5 text-[0.5625rem] leading-none text-white"
                                style={{ backgroundColor: "var(--brand-primary)" }}
                              >
                                {formatSaleUnitQty(med, inCart.qty)}
                              </span>
                            ) : !isDisabled ? (
                              <Plus className="w-3.5 h-3.5 text-gray-400 dark:text-zinc-500" />
                            ) : null}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </>
          ) : (
            /* ─── Pending Prescriptions (compact list) ─── */
            <div className="flex-1 overflow-y-auto">
              {isPendingLoading ? (
                <div className="flex flex-col items-center justify-center h-full text-gray-400 dark:text-zinc-500">
                  <FileText className="w-8 h-8 mb-2 animate-pulse" />
                  <p className="text-xs">Loading prescriptions...</p>
                </div>
              ) : pendingPrescriptions.length === 0 ? (
                <div className="flex flex-col items-center justify-center h-full text-gray-400 dark:text-zinc-500">
                  <FileText className="w-8 h-8 mb-2" />
                  <p className="text-xs">No pending prescriptions</p>
                </div>
              ) : (
                <div className="divide-y divide-gray-100 dark:divide-zinc-800">
                  {pendingPrescriptions.map((rx) => {
                    const isDispensed = rx.status === "Dispensed";
                    const matchedCount = rx.items.filter((i) =>
                      resolveRxMedicine(i, medicinesData),
                    ).length;
                    const unmatchedCount = rx.items.length - matchedCount;
                    const isQuickView = expandedRxId === rx.id;
                    return (
                      <div
                        key={rx.id}
                        className={isDispensed ? "opacity-50" : ""}
                      >
                        {/* Compact Row */}
                        <div className="flex items-center gap-2 px-2.5 py-2 hover:bg-white dark:hover:bg-zinc-800/60 transition-colors">
                          <Avatar className="w-7 h-7 shrink-0">
                            <AvatarFallback className="text-[0.5625rem] bg-purple-100 text-purple-700 dark:bg-purple-900/40 dark:text-purple-300">
                              {rx.patientName
                                .split(" ")
                                .map((n) => n[0])
                                .join("")}
                            </AvatarFallback>
                          </Avatar>
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-1.5">
                              <p className="text-[0.6875rem] text-gray-900 dark:text-zinc-100 truncate">
                                {rx.patientName}
                              </p>
                              {rx.reorderRequestId && (
                                <span
                                  className="text-[0.4375rem] px-1 py-0.5 rounded-full shrink-0 bg-purple-100 text-purple-700 dark:bg-purple-900/40 dark:text-purple-300"
                                  title="The patient asked for this prescription again from the portal"
                                >
                                  Patient reorder
                                </span>
                              )}
                              <span
                                className={`text-[0.4375rem] px-1 py-0.5 rounded-full shrink-0 ${
                                  isDispensed
                                    ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-400"
                                    : rx.status === "Partially Dispensed"
                                      ? "bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-400"
                                      : "bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-400"
                                }`}
                              >
                                {isDispensed
                                  ? "Done"
                                  : rx.status === "Partially Dispensed"
                                    ? "Partial"
                                    : "Pending"}
                              </span>
                            </div>
                            <p className="text-[0.5625rem] text-gray-500 dark:text-zinc-400 truncate">
                              {rx.doctorName} &middot; {rx.items.length} item
                              {rx.items.length !== 1 ? "s" : ""} &middot;{" "}
                              {rx.reorderRequestedAt
                                ? `asked ${formatReorderRequestedAt(rx.reorderRequestedAt)}`
                                : rx.time}
                            </p>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              onClick={() =>
                                setExpandedRxId(isQuickView ? null : rx.id)
                              }
                              className={`w-6 h-6 flex items-center justify-center rounded transition-colors ${
                                isQuickView
                                  ? "bg-gray-200 dark:bg-zinc-600 text-gray-700 dark:text-zinc-200"
                                  : "text-gray-400 dark:text-zinc-500 hover:bg-gray-100 dark:hover:bg-zinc-700 hover:text-gray-600 dark:hover:text-zinc-300"
                              }`}
                              title="Quick view"
                            >
                              <Eye className="w-3 h-3" />
                            </button>
                            {!isDispensed && canDispense && (
                              <button
                                onClick={() => void fillFromPrescription(rx)}
                                className="flex items-center gap-0.5 px-1.5 py-1 rounded text-[0.5625rem] text-white transition-colors"
                                style={{ backgroundColor: "var(--brand-primary)" }}
                                title="Fill Cart"
                              >
                                <ArrowRight className="w-2.5 h-2.5" />
                                Fill
                              </button>
                            )}
                          </div>
                        </div>

                        {/* Quick View Expandable */}
                        {isQuickView && (
                          <div className="px-2.5 pb-2">
                            <div className="ml-9 space-y-0.5 rounded-lg bg-white dark:bg-zinc-800 border border-gray-200 dark:border-zinc-700 p-2">
                              {rx.items.map((item) => {
                                const matched = resolveRxMedicine(
                                  item,
                                  medicinesData,
                                );
                                return (
                                  <div
                                    key={item.id}
                                    className="flex items-center gap-1.5 py-1 px-1.5 rounded hover:bg-gray-50 dark:hover:bg-zinc-700/40"
                                  >
                                    {matched ? (
                                      <CheckCircle className="w-3 h-3 text-emerald-500 shrink-0" />
                                    ) : (
                                      <CircleDot className="w-3 h-3 text-amber-500 shrink-0" />
                                    )}
                                    <span className="text-[0.625rem] text-gray-900 dark:text-zinc-100 truncate flex-1">
                                      {item.medication}
                                    </span>
                                    <span className="text-[0.5625rem] text-gray-400 dark:text-zinc-500 shrink-0">
                                      {matched
                                        ? formatSaleUnitQty(
                                            matched,
                                            item.quantity,
                                          )
                                        : `${item.quantity} units`}
                                    </span>
                                  </div>
                                );
                              })}
                              <div className="flex items-center gap-2 pt-1 mt-1 border-t border-gray-100 dark:border-zinc-700 text-[0.5625rem] text-gray-500 dark:text-zinc-400">
                                <span className="text-emerald-600 dark:text-emerald-400">
                                  {matchedCount} matched
                                </span>
                                {unmatchedCount > 0 && (
                                  <span className="text-amber-600 dark:text-amber-400">
                                    {unmatchedCount} manual
                                  </span>
                                )}
                                <span className="ml-auto text-gray-400 dark:text-zinc-500">
                                  {rx.department}
                                </span>
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>

        {/* ─── Held Bills Overlay ─── */}
        {showHeldBills && (
          <>
            <div
              className="absolute inset-0 bg-black/30 z-10 cursor-pointer"
              onClick={() => setShowHeldBills(false)}
            />
            <div className="absolute top-0 right-0 w-full md:w-[320px] lg:w-[340px] h-full bg-white dark:bg-zinc-800 z-20 shadow-xl flex flex-col">
              <div className="flex items-center justify-between px-4 py-3 border-b border-gray-200 dark:border-zinc-700">
                <div className="flex items-center gap-2">
                  <Pause className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
                  <h2 className="text-sm text-gray-900 dark:text-zinc-100">
                    Held Bills ({heldBills.length})
                  </h2>
                </div>
                <button
                  onClick={() => setShowHeldBills(false)}
                  className="text-gray-400 hover:text-gray-600 dark:hover:text-zinc-300"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="flex-1 overflow-y-auto p-3 space-y-2">
                {heldBills.length === 0 ? (
                  <div className="flex flex-col items-center justify-center h-full text-gray-400 dark:text-zinc-500">
                    <Clock className="w-8 h-8 mb-2" />
                    <p className="text-sm">No held bills</p>
                  </div>
                ) : (
                  heldBills.map((bill) => (
                    <div
                      key={bill.id}
                      className="p-3 rounded-lg border border-gray-200 dark:border-zinc-700 bg-gray-50 dark:bg-zinc-800/60"
                    >
                      <div className="flex items-center justify-between mb-2">
                        <div>
                          <p className="text-xs text-gray-900 dark:text-zinc-100">
                            {displayRef(bill.id)}
                          </p>
                          <p className="text-[0.625rem] text-gray-500 dark:text-zinc-400">
                            {bill.customer} &middot; {bill.timestamp}
                          </p>
                        </div>
                        <span className="text-xs" style={{ color: "var(--brand-primary)" }}>
                          {formatCurrency(bill.total)}
                        </span>
                      </div>
                      <div className="space-y-0.5 mb-2">
                        {bill.items.map((item) => (
                          <p
                            key={item.medicine.id}
                            className="text-[0.6875rem] text-gray-600 dark:text-zinc-400"
                          >
                            {item.medicine.name} &middot;{" "}
                            {formatSaleUnitQty(item.medicine, item.qty)}
                          </p>
                        ))}
                      </div>
                      <div className="flex gap-2">
                        <Button
                          variant="outline"
                          size="sm"
                          className="h-7 text-[0.6875rem] flex-1"
                          onClick={() => resumeBill(bill.id)}
                        >
                          Resume
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          className="h-7 text-[0.6875rem] text-red-500 hover:text-red-600"
                          onClick={() => deleteHeldBill(bill.id)}
                        >
                          <Trash2 className="w-3 h-3" />
                        </Button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </>
        )}
      </div>

      {/* ═══════════ BOTTOM FIXED BAR (desktop) ═══════════ */}
      <div className="hidden md:flex items-center gap-4 px-4 py-2.5 border-t border-gray-200 dark:border-zinc-700 bg-white dark:bg-zinc-800/90 shrink-0">
        {/* Summary */}
        <div className="flex items-center gap-4 flex-1 min-w-0 text-xs">
          <div className="flex items-center gap-1.5">
            <span className="text-gray-500 dark:text-zinc-400">Items:</span>
            <span className="text-gray-900 dark:text-zinc-100">
              {totalItems}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="text-gray-500 dark:text-zinc-400">Subtotal:</span>
            <span className="text-gray-900 dark:text-zinc-100">
              {formatCurrency(subtotal)}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="text-gray-500 dark:text-zinc-400">
              {posSettings?.taxLabel ?? "GST"}:
            </span>
            <span className="text-gray-900 dark:text-zinc-100">
              +{formatCurrency(gstAmount)}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <BadgePercent className="w-3 h-3 text-gray-400 dark:text-zinc-500" />
            <span className="text-gray-500 dark:text-zinc-400">Disc:</span>
            {/* Not clamped any more. A hard clamp made a legitimate override
                impossible at the counter, which is why they were done by
                signing in as a manager — worse than what the cap protects
                against. Above the cap the bill simply will not go through
                until somebody who out-ranks it types their PIN. */}
            <input
              ref={discountRef}
              type="number"
              min={0}
              max={100}
              value={discount || ""}
              onChange={(e) =>
                setDiscount(Math.min(100, Math.max(0, Number(e.target.value))))
              }
              placeholder="0"
              title={
                discountCapPercent === null
                  ? undefined
                  : `${discountCapPercent}% for ${discountCap?.role ?? "this role"}; above that needs an approver PIN`
              }
              className={`w-10 h-5 text-center text-[0.6875rem] border rounded bg-transparent text-gray-900 dark:text-zinc-100 outline-none focus:border-[var(--brand-primary)] ${
                needsDiscountApproval
                  ? "border-amber-400 dark:border-amber-500"
                  : "border-gray-200 dark:border-zinc-600"
              }`}
            />
            <span className="text-gray-400 dark:text-zinc-500">%</span>
            {discountCapPercent !== null && (
              <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500">
                max {discountCapPercent}%
              </span>
            )}
          </div>

          {/* §7.3: who approved it, and proof they were standing here. */}
          {needsDiscountApproval ? (
            <div className="flex items-center gap-1.5 px-2 py-1 rounded-md border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40">
              <span className="text-[0.6875rem] text-amber-800 dark:text-amber-300">
                Approval:
              </span>
              <select
                value={approverId}
                onChange={(e) => setApproverId(e.target.value)}
                className="h-5 text-[0.6875rem] rounded border border-amber-300 dark:border-amber-700 bg-transparent text-gray-900 dark:text-zinc-100 outline-none"
              >
                <option value="">Who approved?</option>
                {approvers.map((approver) => (
                  <option key={approver.userId} value={approver.userId}>
                    {approver.name} · {approver.roleName}
                  </option>
                ))}
              </select>
              <input
                type="password"
                inputMode="numeric"
                autoComplete="off"
                value={approvalPin}
                onChange={(e) => setApprovalPin(e.target.value)}
                placeholder="PIN"
                maxLength={6}
                className="w-14 h-5 text-center text-[0.6875rem] rounded border border-amber-300 dark:border-amber-700 bg-transparent text-gray-900 dark:text-zinc-100 outline-none"
              />
              <input
                type="text"
                value={approvalNote}
                onChange={(e) => setApprovalNote(e.target.value)}
                placeholder="Reason"
                maxLength={200}
                className="w-28 h-5 text-[0.6875rem] px-1.5 rounded border border-amber-300 dark:border-amber-700 bg-transparent text-gray-900 dark:text-zinc-100 outline-none"
              />
              {approvers.length === 0 ? (
                <span className="text-[0.625rem] text-amber-700 dark:text-amber-400">
                  nobody available
                </span>
              ) : null}
            </div>
          ) : null}
          <div className="flex items-center gap-1.5">
            <span className="text-gray-500 dark:text-zinc-400">Delivery:</span>
            <input
              type="number"
              min={0}
              step="0.01"
              value={deliveryCharge}
              onChange={(e) => setDeliveryCharge(e.target.value)}
              placeholder="0"
              title="A charge that is not goods — no HSN, no GST"
              className="w-14 h-5 text-center text-[0.6875rem] border border-gray-200 dark:border-zinc-600 rounded bg-transparent text-gray-900 dark:text-zinc-100 outline-none focus:border-[var(--brand-primary)]"
            />
            {discountAmount > 0 && (
              <span className="text-red-500 dark:text-red-400">
                -{formatCurrency(discountAmount)}
              </span>
            )}
          </div>
          {rxCount > 0 && (
            <div className="flex items-center gap-1">
              <AlertTriangle className="w-3 h-3 text-amber-500" />
              <span className="text-[0.625rem] text-amber-600 dark:text-amber-400">
                {rxCount} Rx
              </span>
            </div>
          )}
          {scheduledLines.length > 0 && (
            <div className="flex items-center gap-1">
              <AlertTriangle
                className={`w-3 h-3 ${scheduleBlocked ? "text-red-500" : "text-amber-500"}`}
              />
              <span
                className={`text-[0.625rem] ${
                  scheduleBlocked
                    ? "text-red-600 dark:text-red-400"
                    : "text-amber-600 dark:text-amber-400"
                }`}
              >
                {scheduleBlocked
                  ? `${scheduledLines.length} scheduled ${
                      scheduledLines.length === 1 ? "drug" : "drugs"
                    } need a prescription`
                  : `${scheduledLines.length} scheduled`}
              </span>
            </div>
          )}
        </div>

        {/* Payment Method */}
        <div className="flex gap-1">
          {[
            { key: "cash" as PaymentMethod, icon: Banknote, label: "Cash" },
            { key: "card" as PaymentMethod, icon: CreditCard, label: "Card" },
            { key: "upi" as PaymentMethod, icon: Smartphone, label: "UPI" },
          ].map((pm) => (
            <button
              key={pm.key}
              onClick={() => setPaymentMethod(pm.key)}
              className={`flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[0.6875rem] border transition-colors ${
                paymentMethod === pm.key
                  ? "border-[var(--brand-primary)] text-white"
                  : "border-gray-200 dark:border-zinc-700 text-gray-500 dark:text-zinc-400 hover:bg-gray-100 dark:hover:bg-zinc-700"
              }`}
              style={
                paymentMethod === pm.key
                  ? { backgroundColor: "var(--brand-primary)" }
                  : undefined
              }
            >
              <pm.icon className="w-3 h-3" />
              {pm.label}
            </button>
          ))}
          <button
            type="button"
            onClick={() => setShowSplit((open) => !open)}
            title="Settle this bill with more than one tender"
            className={`flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[0.6875rem] border transition-colors ${
              showSplit
                ? "border-[var(--brand-primary)] text-[var(--brand-primary)]"
                : "border-gray-200 dark:border-zinc-700 text-gray-500 dark:text-zinc-400 hover:bg-gray-100 dark:hover:bg-zinc-700"
            }`}
          >
            Split
          </button>
        </div>

        {/* Split tenders — only sent when they add up to what is being paid,
            because the server refuses a split that does not reconcile. */}
        {showSplit && (
          <div className="flex items-center gap-1.5 px-3 border-l border-gray-200 dark:border-zinc-700">
            {(["cash", "card", "upi"] as PaymentMethod[]).map((method) => (
              <span key={method} className="flex items-center gap-1">
                <span className="text-[0.625rem] text-gray-500 dark:text-zinc-400 capitalize">
                  {method}
                </span>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={splitTenders[method] ?? ""}
                  onChange={(event) =>
                    setSplitTenders((current) => ({
                      ...current,
                      [method]: event.target.value,
                    }))
                  }
                  placeholder="0"
                  className="w-16 h-5 text-center text-[0.6875rem] border border-gray-200 dark:border-zinc-600 rounded bg-transparent text-gray-900 dark:text-zinc-100 outline-none focus:border-[var(--brand-primary)]"
                />
              </span>
            ))}
            <span
              className={`text-[0.625rem] ${
                splitBalances
                  ? "text-emerald-600 dark:text-emerald-400"
                  : "text-amber-600 dark:text-amber-400"
              }`}
            >
              {splitBalances
                ? "balances"
                : `${formatCurrency(Math.abs(paidAmount - splitTotal))} ${
                    splitTotal > paidAmount ? "over" : "short"
                  }`}
            </span>
          </div>
        )}

        {/* Grand Total */}
        <div className="flex items-center gap-1.5 px-3 border-l border-gray-200 dark:border-zinc-700">
          <span className="text-xs text-gray-500 dark:text-zinc-400">
            Total:
          </span>
          <span
            className="text-lg text-gray-900 dark:text-zinc-100"
            style={{ color: "var(--brand-primary)" }}
          >
            {formatCurrency(grandTotal)}
          </span>
        </div>

        {/* §7.4: the advance is spent before the drawer is opened. */}
        {customerType === "patient" && (walletBalance ?? 0) > 0 ? (
          <div className="flex items-center gap-1.5 px-3 border-l border-gray-200 dark:border-zinc-700">
            <span className="text-xs text-gray-500 dark:text-zinc-400">
              Advance:
            </span>
            <input
              type="number"
              min={0}
              max={Math.min(walletBalance ?? 0, normalizedGrandTotal)}
              step="0.01"
              value={walletAmountInput}
              onChange={(e) => {
                setPaidAmountTouched(false);
                setWalletAmountInput(e.target.value);
              }}
              placeholder="0.00"
              className="h-8 w-20 rounded-md border border-gray-200 bg-transparent px-2 text-xs text-gray-900 outline-none focus:border-[var(--brand-primary)] dark:border-zinc-700 dark:text-zinc-100"
            />
            <button
              type="button"
              className="text-[0.6875rem] text-[var(--brand-primary)] underline underline-offset-2"
              onClick={() => {
                setPaidAmountTouched(false);
                setWalletAmountInput(
                  Math.min(walletBalance ?? 0, normalizedGrandTotal).toFixed(2),
                );
              }}
            >
              Use max
            </button>
            <span className="text-[0.6875rem] text-gray-400 dark:text-zinc-500">
              of {formatCurrency(walletBalance ?? 0)}
            </span>
          </div>
        ) : null}

        <div className="flex items-center gap-1.5">
          <span className="text-xs text-gray-500 dark:text-zinc-400">
            Paid:
          </span>
          <input
            type="number"
            min={0}
            max={payableAfterWallet}
            step="0.01"
            ref={paidRef}
            value={paidAmountInput}
            onChange={(e) => {
              setPaidAmountTouched(true);
              setPaidAmountInput(e.target.value);
            }}
            className={`h-8 w-24 rounded-md border bg-transparent px-2 text-xs text-gray-900 outline-none dark:text-zinc-100 ${
              isPaidAmountValid
                ? "border-gray-200 focus:border-[var(--brand-primary)] dark:border-zinc-700"
                : "border-red-400"
            }`}
          />
          {dueAmount > 0 && isPaidAmountValid ? (
            <span className="text-[0.6875rem] text-amber-600 dark:text-amber-400">
              Due {formatCurrency(dueAmount)}
            </span>
          ) : null}
        </div>

        {/* Actions */}
        <div className="flex gap-1.5">
          {lastCompletedSaleId && !canSubmitSale && (
            <Button
              variant="outline"
              size="sm"
              className="h-9 text-xs gap-1.5"
              onClick={() => void handleReprint(lastCompletedSaleId)}
            >
              <Printer className="w-3.5 h-3.5" />
              Print Receipt
            </Button>
          )}
          <Button
            variant="outline"
            size="sm"
            className="h-9 text-xs gap-1.5"
            onClick={holdBill}
            disabled={!canSubmitSale}
          >
            <Pause className="w-3.5 h-3.5" />
            Hold
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="h-9 text-xs"
            onClick={clearCart}
            disabled={!canSubmitSale}
          >
            <Trash2 className="w-3.5 h-3.5" />
          </Button>
          <Button
            size="sm"
            className="h-9 text-xs gap-1.5 px-5 text-white"
            style={{ backgroundColor: "var(--brand-primary)" }}
            onClick={completeSale}
            disabled={!canSubmitSale}
          >
            <Printer className="w-3.5 h-3.5" />
            {submitButtonLabel}
          </Button>
        </div>
      </div>

      {/* ═══════════ MOBILE: Sticky Cart Bar ═══════════ */}
      <div className="md:hidden fixed bottom-0 left-0 right-0 z-50 bg-white dark:bg-zinc-900 border-t border-gray-200 dark:border-zinc-700 shadow-lg">
        {isCartExpanded && (
          <div className="max-h-[60vh] overflow-y-auto border-b border-gray-200 dark:border-zinc-700">
            <div className="p-3 space-y-2">
              {cart.length === 0 ? (
                <p className="text-center text-xs text-gray-400 dark:text-zinc-500 py-6">
                  Cart is empty
                </p>
              ) : (
                cart.map((item) => (
                  <div
                    key={item.medicine.id}
                    className="flex items-center gap-2 p-2 rounded-lg bg-gray-50 dark:bg-zinc-800 border border-gray-200 dark:border-zinc-700"
                  >
                    <div className="flex-1 min-w-0">
                      <p className="text-xs text-gray-900 dark:text-zinc-100 truncate">
                        {item.medicine.name}
                      </p>
                      <p className="text-[0.625rem] text-gray-500 dark:text-zinc-400">
                        {formatSaleUnitPriceLabel(item.medicine)}
                      </p>
                    </div>
                    <CartQuantityControl
                      compact
                      item={item}
                      onModeChange={setCartUnitMode}
                      onQtyChange={updateCartUnitQty}
                      onStep={updateQty}
                    />
                    <span className="text-xs text-gray-900 dark:text-zinc-100 w-16 text-right">
                      {formatCurrency(item.medicine.sellingPrice * item.qty)}
                    </span>
                    <button
                      onClick={() => removeFromCart(item.medicine.id)}
                      className="text-gray-400 hover:text-red-500"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))
              )}
            </div>
            {canSubmitSale && (
              <div className="p-3 border-t border-gray-100 dark:border-zinc-800 space-y-1">
                <div className="flex justify-between text-xs pt-1">
                  <span className="text-gray-900 dark:text-zinc-100">
                    Total
                  </span>
                  <span style={{ color: "var(--brand-primary)" }}>
                    {formatCurrency(grandTotal)}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="text-gray-900 dark:text-zinc-100">Paid</span>
                  <div className="flex items-center gap-2">
                    {dueAmount > 0 && isPaidAmountValid ? (
                      <span className="text-[0.625rem] text-amber-600 dark:text-amber-400">
                        Due {formatCurrency(dueAmount)}
                      </span>
                    ) : null}
                    <input
                      type="number"
                      min={0}
                      max={normalizedGrandTotal}
                      step="0.01"
                      value={paidAmountInput}
                      onChange={(e) => {
                        setPaidAmountTouched(true);
                        setPaidAmountInput(e.target.value);
                      }}
                      className={`h-7 w-24 rounded-md border bg-transparent px-2 text-right text-xs text-gray-900 outline-none dark:text-zinc-100 ${
                        isPaidAmountValid
                          ? "border-gray-200 focus:border-[var(--brand-primary)] dark:border-zinc-700"
                          : "border-red-400"
                      }`}
                    />
                  </div>
                </div>
                <div className="flex gap-1.5 pt-2">
                  {(["cash", "card", "upi"] as PaymentMethod[]).map((pm) => (
                    <button
                      key={pm}
                      onClick={() => setPaymentMethod(pm)}
                      className={`flex-1 py-1.5 rounded-lg text-[0.625rem] border text-center capitalize ${
                        paymentMethod === pm
                          ? "border-[var(--brand-primary)] text-white"
                          : "border-gray-200 dark:border-zinc-700 text-gray-500 dark:text-zinc-400"
                      }`}
                      style={
                        paymentMethod === pm
                          ? { backgroundColor: "var(--brand-primary)" }
                          : undefined
                      }
                    >
                      {pm}
                    </button>
                  ))}
                </div>
                <div className="flex gap-2 pt-1">
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-8 text-[0.6875rem] flex-1"
                    onClick={holdBill}
                  >
                    <Pause className="w-3 h-3 mr-1" /> Hold
                  </Button>
                  <Button
                    size="sm"
                    className="h-8 text-[0.6875rem] flex-[2] text-white"
                    style={{ backgroundColor: "var(--brand-primary)" }}
                    onClick={completeSale}
                  >
                    <Printer className="w-3 h-3 mr-1" /> {submitButtonLabel}
                  </Button>
                </div>
              </div>
            )}
            {lastCompletedSaleId && !canSubmitSale && (
              <div className="p-3 border-t border-gray-100 dark:border-zinc-800">
                <Button
                  variant="outline"
                  size="sm"
                  className="h-8 w-full text-[0.6875rem]"
                  onClick={() => void handleReprint(lastCompletedSaleId)}
                >
                  <Printer className="w-3 h-3 mr-1" /> Print Receipt
                </Button>
              </div>
            )}
          </div>
        )}
        <button
          onClick={() => setIsCartExpanded(!isCartExpanded)}
          className="w-full flex items-center justify-between px-4 py-3"
        >
          <div className="flex items-center gap-2">
            <div className="relative">
              <ShoppingCart className="w-5 h-5 text-gray-600 dark:text-zinc-400" />
              {totalItems > 0 && (
                <span
                  className="absolute -top-1.5 -right-1.5 flex items-center justify-center w-4 h-4 rounded-full text-[0.5625rem] text-white"
                  style={{ backgroundColor: "var(--brand-primary)" }}
                >
                  {totalItems}
                </span>
              )}
            </div>
            <span className="text-sm text-gray-900 dark:text-zinc-100">
              {totalItems === 0
                ? "Cart empty"
                : `${totalItems} item${totalItems !== 1 ? "s" : ""}`}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-sm" style={{ color: "var(--brand-primary)" }}>
              {formatCurrency(grandTotal)}
            </span>
            {isCartExpanded ? (
              <ChevronDown className="w-4 h-4 text-gray-400" />
            ) : (
              <ChevronUp className="w-4 h-4 text-gray-400" />
            )}
          </div>
        </button>
      </div>

      {/* ═══════════ SUCCESS TOAST ═══════════ */}
      {showCompletedToast && (
        <div className="fixed top-16 left-1/2 -translate-x-1/2 z-[100] flex items-center gap-2 px-4 py-2.5 rounded-lg bg-emerald-600 text-white shadow-lg animate-in fade-in slide-in-from-top-2">
          <CheckCircle2 className="w-4 h-4" />
          <span className="text-sm">Sale completed successfully!</span>
          {lastCompletedSaleId && (
            <button
              type="button"
              onClick={() => void handleReprint(lastCompletedSaleId)}
              className="ml-1 inline-flex items-center gap-1 rounded-md bg-white/15 px-2 py-1 text-xs hover:bg-white/25"
            >
              <Printer className="w-3 h-3" />
              Print
            </button>
          )}
        </div>
      )}
    </div>
  );
}
