'use client';

import React, { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  FileText,
  History,
  Keyboard,
  KeyRound,
  Loader2,
  Lock,
  PauseCircle,
  Pencil,
  Pill,
  Plus,
  Search,
  ShieldAlert,
  ShoppingCart,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import PosProductListModal from './PosProductListModal';
import PosRecentActivity from './PosRecentActivity';
import PosCancelBillModal from './PosCancelBillModal';
import PosSalesReturn from './PosSalesReturn';
import PosEditSaveModal, { type EditSettlement } from './PosEditSaveModal';
import PosCollectDueModal from './PosCollectDueModal';
import PosShortcutHelp from './PosShortcutHelp';
import PosLineQtyModal from './PosLineQtyModal';
import EMRRxQueue, { type PendingPrescription } from './EMRRxQueue';
import SplitPaymentModal from './SplitPaymentModal';
import { tenderPlan, type PaymentMode, type TenderBreakdown } from '@/lib/tender';
import ThermalPrintModal from './ThermalPrintModal';
import Link from 'next/link';
import { formatDrugLicences, useRBAC } from '@/lib/rbacStore';
import { useToast } from '@/lib/toast';
import { phoneDigits } from '@/lib/contactFields';
import {
  FEFO_OVERRIDE_REASONS,
  FefoOverrideReason,
  inventoryApi,
  PosAdjustInput,
  PosCheckoutInput,
  PosHeldBill,
  posApi,
  PosPaymentMethod,
  PosSale,
  PosSettings,
  profilesApi,
  doctorsApi,
  outsideDoctorsApi,
} from '@/lib/pharmacyApi';
import { MasterField } from './MasterField';
import { OutsideDoctorForm } from './OutsideDoctors';
import {
  allergyFlagLine,
  allergyFlagsByMedicine,
  allergyLine,
  flagsForLine,
  pregnancyLine,
  offPrescriptionRefusal,
  qtyNotSet,
  recordSubstitution,
} from '@/lib/rxAlerts';
import {
  BilledItem,
  CustomerInfo,
  EMPTY_CUSTOMER,
  PatientOption,
  priceLine,
  SellableBatch,
  searchPatients,
  registerCounterPatient,
  isRegistrableMobile,
  toSellableBatch,
  totalsFor,
  packStep,
  wholePackQty,
  batchQtyUnits,
  prescriberMissingMessage,
} from '@/lib/posTypes';
import { count, countOf, formatDateTime, money, sharedUnit, showQty, todayIso } from '@/lib/format';
import { applyQuoteToLines, quoteToCartTotals } from '@/lib/posQuote';
import { usePosQuote } from '@/lib/usePosQuote';
import { useLoadEffect } from '@/lib/useLoadEffect';
import type { PosCatalogue } from '@/lib/posCatalogue';
import { useDrugInteractions } from '@/lib/useDrugInteractions';
import { interactionLine, majorInteractionConfirm } from '@/lib/drugInteractions';
import { convertAllPrompt, loyaltyApi, loyaltyChip, type LoyaltyStatement } from '@/lib/loyalty';
import { usePagedRows } from '@/lib/usePagination';
import Pagination from './Pagination';
import { useTypeahead } from '@/lib/useTypeahead';
import { apiGetSafe } from '@/lib/http';
import { permissionHelp } from '@/lib/permissionHelp';
import {
  customerNameHint,
  deepestDiscount,
  dueAllowance,
  maxLineQty,
  mobileDigits,
  shortfallAfterSale,
  soonerExpiringCount,
  toHeldBillPayload,
} from '@/lib/posCounter';
import {
  fieldKeyFor,
  isControlTarget,
  isNumberField,
  isTypingTarget,
  PAYMENT_MODE_KEYS,
  paymentKeyOutcome,
  paymentModeKey,
  shortcutFor,
  type PosAction,
} from '@/lib/posShortcuts';
import { MANUAL_FEFO_REASONS } from './FefoReasonField';
import PosLineInsight from './PosLineInsight';
import { discountPercentForAmount, lineDiscountAmount } from '@/lib/posDiscount';
import {
  hasFreshCookie,
  isHardReloadKey,
  parseDraft,
  POS_DRAFT_STORAGE_KEY,
  POS_FRESH_COOKIE,
  serializeDraft,
} from '@/lib/posDraft';
import {
  buttonClass,
  compactInputClass,
  inputClass,
  labelTextClass,
  ModalFooter,
  ModalHeader,
  Notice,
  SelectBox,
  smallButtonClass,
} from './ui/form';

/** The shared modal frame (ui/form), for the windows that keep their own key handling. */
const OVERLAY_CLASS =
  'fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-3 backdrop-blur-sm sm:p-6';
const DIALOG_CLASS =
  'flex max-h-[94vh] w-full flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-2xl';

export type CounterTab = 'POS' | 'RETURN' | 'RX' | 'RECENT';

interface SubstituteOption {
  medicineId: string;
  name: string;
  strength: string | null;
  stockQty: number;
  /** What `stockQty` counts ("Tablet"). */
  salesUnitLabel?: string | null;
  /** The pack ("Strip") and the loose units in one; 1 when there is no pack. */
  purchaseUnitLabel?: string | null;
  unitsPerPurchaseUnit?: number;
  sellingPrice: number;
  approvedByName: string;
}

export interface PosPrefill {
  patientId?: string | null;
  prescriptionId?: string | null;
  consultationId?: string | null;
  /** Invoice number or bill code the Sales Return tab opens on. */
  returnBill?: string | null;
}

/** The most parked bills `GET pharmacy/pos/held-bills` returns in one call. */
/** The counter's navy: active tab and the picked payment mode. */
const POS_NAVY = 'bg-[#0B1F3A]';
/** The status pills over the customer bar — spans and buttons alike, one size.
 *  Set on the pill itself: the base `button` rule would otherwise win. */
const POS_PILL = 'inline-flex items-center px-3 py-1 rounded-md shadow-xs text-xs font-bold leading-normal text-white';
/** Small uppercase field labels over the customer bar. */
const POS_LABEL = 'block mb-1 text-[10px] font-bold uppercase text-slate-600';

const HELD_BILL_LIST_CAP = 200;
/** The preloaded catalogue: refreshed this often, and when F2 opens on one older than the second. */
const CATALOGUE_REFRESH_MS = 5 * 60 * 1000;
const CATALOGUE_STALE_MS = 60 * 1000;

/**
 * The billing counter.
 *
 * The whole screen is one cart plus one identity (who is buying, on whose
 * prescription) and a checkout that posts both. Nothing is computed here that
 * the bill depends on: the totals shown are a preview, and the figures that
 * end up on the tax invoice are the ones the backend returns after it has
 * allocated batches, applied the discount policy and worked out the tax.
 *
 * Laid out for the keyboard: every job has one place on screen and one key
 * (see lib/posShortcuts.ts). The old screen offered search five ways and the
 * net total four times; each now appears once.
 */
export default function SalesPOSView({
  tab = 'POS',
  onTabChange,
  prefill,
}: {
  tab?: CounterTab;
  onTabChange?: (tab: CounterTab) => void;
  prefill?: PosPrefill;
} = {}) {
  const {
    currentUser,
    activeBranch,
    activePharmacyId,
    branches,
    setActiveBranch,
    discountCap,
    hasAccess,
    gstProfile,
  } = useRBAC();
  const toast = useToast();

  const canBill = hasAccess('CAN_CREATE_POS_BILL');
  const canRefund = hasAccess('CAN_PROCESS_SALES_RETURNS');
  // Registered patients live in the EMR and are read under its own grant. A
  // counter without it bills walk-ins by name instead of sending a refused
  // search on every keystroke.
  const canSearchPatients = hasAccess('CAN_SEARCH_PATIENTS');
  const canRegisterPatients = hasAccess('CAN_REGISTER_PATIENTS');
  const [isRegistering, setIsRegistering] = useState(false);
  const patientSearchHelp = permissionHelp(
    'look up registered patients',
    currentUser?.role,
    ['tenant:patient.registration:search'],
  );
  const paidEditHelp = permissionHelp('edit a bill that is already paid', currentUser?.role, [
    'tenant:pharmacy.billing:refund',
  ]);
  const refundHelp = permissionHelp('hand money back on an edited bill', currentUser?.role, [
    'tenant:pharmacy.billing:refund',
  ]);

  const activeTab = tab;
  const setActiveTab = useCallback((next: CounterTab) => onTabChange?.(next), [onTabChange]);

  // --- counter settings ---------------------------------------------------
  const [settings, setSettings] = useState<PosSettings | null>(null);
  const loadSettings = useCallback(async () => {
    if (!canBill) return;
    setSettings(await posApi.settings());
  }, [canBill]);
  useLoadEffect(loadSettings, [loadSettings]);
  const allowNegativeStock = settings?.allowNegativeStockWarningOnly === true;
  const allowWalkInDue = settings?.allowWalkInDueBilling === true;

  // --- cart ---------------------------------------------------------------
  const [items, setItems] = useState<BilledItem[]>([]);
  const [selectedRowIndex, setSelectedRowIndex] = useState(0);
  const [customer, setCustomer] = useState<CustomerInfo>(EMPTY_CUSTOMER);

  // Who can be named as the prescriber: the clinic's doctors (from the EMR)
  // and the pharmacy's outside doctors. A typed name that matches one links
  // the bill to that doctor; anything else is kept as typed.
  const [prescribers, setPrescribers] = useState<
    Array<{ kind: 'clinic' | 'outside'; id: string; name: string; registrationNo: string | null; clinicName?: string | null }>
  >([]);
  const [addingOutsideDoctor, setAddingOutsideDoctor] = useState(false);
  const loadPrescribers = useCallback(async () => {
    const [clinic, outside] = await Promise.all([doctorsApi.list(), outsideDoctorsApi.options()]);
    setPrescribers([
      ...clinic.map((doctor) => ({
        kind: 'clinic' as const,
        id: doctor.id,
        name: doctor.name,
        registrationNo: doctor.registrationNo ?? null,
      })),
      ...outside.map((doctor) => ({
        kind: 'outside' as const,
        id: doctor.id,
        name: doctor.name,
        registrationNo: doctor.registrationNo,
        clinicName: doctor.clinicName,
      })),
    ]);
  }, []);
  useLoadEffect(loadPrescribers, [loadPrescribers]);
  const pickedPrescriber = useMemo(() => {
    const typed = customer.doctorName.trim().toLowerCase();
    if (!typed) return null;
    const matches = prescribers.filter((doctor) => doctor.name.trim().toLowerCase() === typed);
    // A clinic doctor wins a tie: the EMR's record is the one on file.
    return matches.find((doctor) => doctor.kind === 'clinic') ?? matches[0] ?? null;
  }, [customer.doctorName, prescribers]);
  const [paymentMode, setPaymentMode] = useState<PaymentMode>('Cash');
  const [remark, setRemark] = useState('');
  /** The whole-bill discount %, on top of each line's own (the server adds the two). */
  const [billDiscount, setBillDiscount] = useState(0);


  // --- patient lookup (by mobile) -------------------------------------------
  // Set once a patient is chosen from the list, so the dropdown doesn't
  // reopen over the form for the number now in the box.
  const [isPatientPicked, setIsPatientPicked] = useState(false);
  const [walletBalance, setWalletBalance] = useState<number | null>(null);
  const [loyalty, setLoyalty] = useState<LoyaltyStatement | null>(null);
  const [isConvertingPoints, setIsConvertingPoints] = useState(false);

  // --- held bills ---------------------------------------------------------
  const [heldBills, setHeldBills] = useState<PosHeldBill[]>([]);
  const [isHeldBillsModalOpen, setIsHeldBillsModalOpen] = useState(false);

  // --- substitutes --------------------------------------------------------
  const [substitutes, setSubstitutes] = useState<SubstituteOption[]>([]);
  // The prescribed medicine a swapped line stands in for, by line key. Sent
  // as `substitutedForMedicineId` on a prescription bill so the line counts
  // against the prescribed item.
  const [substitutedFor, setSubstitutedFor] = useState<Record<string, string>>({});

  // --- clinical alerts ------------------------------------------------------
  // The prescription patient's allergies and pregnancy status, and the
  // allergy entries each prescribed medicine may trigger (by medicine id).
  const [rxAlerts, setRxAlerts] = useState<{
    allergies: string[];
    pregnancyStatus: string | null;
    flagsByMedicine: Record<string, string[]>;
  } | null>(null);

  // --- discount approval --------------------------------------------------
  const [approvers, setApprovers] = useState<Array<{ id: string; name: string }>>([]);
  const [isApprovalOpen, setIsApprovalOpen] = useState(false);
  const [approverId, setApproverId] = useState('');
  const [approvalPin, setApprovalPin] = useState('');
  const [approvalNote, setApprovalNote] = useState('');
  const [approval, setApproval] = useState<{ userId: string; pin: string; note: string } | null>(
    null,
  );

  // Why each line was taken out of expiry order, by line key. Kept apart from
  // the line itself because every quantity or price change rebuilds the line.
  const [fefoReasons, setFefoReasons] = useState<Record<string, FefoOverrideReason>>({});
  // The API refuses such a line without its reason, so the bill waits for it.
  const lineMissingFefoReason = items.find(
    (item) => (item.batch.skipsSoonerExpiring ?? 0) > 0 && !fefoReasons[item.key],
  );
  const fefoReasonMissingMessage = lineMissingFefoReason
    ? `${lineMissingFefoReason.batch.medicineName}: batch ${lineMissingFefoReason.batch.batchNumber} ` +
      'is not the earliest-expiring one on the shelf. Pick the reason on its line first.'
    : null;

  // --- bill edit ------------------------------------------------------------
  // A saved bill loaded back into the cart. Saving rewrites it under the same
  // invoice number (POST pos/sales/:id/adjust) instead of raising a new one.
  const [editing, setEditing] = useState<PosSale | null>(null);
  // Today's bill being cancelled (from the full Recent activity list).
  const [cancellingSale, setCancellingSale] = useState<PosSale | null>(null);
  const [isEditSaveOpen, setIsEditSaveOpen] = useState(false);

  // --- windows --------------------------------------------------------------
  // The product list is mounted per opening (keyed), so it never shows the
  // previous search's rows.
  const [productListKey, setProductListKey] = useState(0);
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [isPaymentOpen, setIsPaymentOpen] = useState(false);
  const [isPrintOpen, setIsPrintOpen] = useState(false);
  const [printResetsBill, setPrintResetsBill] = useState(true);
  const [tenderBreakdown, setTenderBreakdown] = useState<TenderBreakdown | null>(null);
  const [completedSale, setCompletedSale] = useState<PosSale | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [collecting, setCollecting] = useState<PosSale | null>(null);
  const [isHelpOpen, setIsHelpOpen] = useState(false);
  /** The cart line whose quantity window is open. */
  const [qtyLineIndex, setQtyLineIndex] = useState<number | null>(null);
  const [returnSearch, setReturnSearch] = useState(prefill?.returnBill ?? '');
  const [recentKey, setRecentKey] = useState(0);
  const refreshRecent = useCallback(() => setRecentKey((key) => key + 1), []);

  const mobileInputRef = useRef<HTMLInputElement>(null);

  // F3 brings the mobile field into view, selects what is in it so typing
  // replaces it, and lights the customer bar for a moment — an empty field
  // whose border changed shade read as "F3 does nothing".
  const [isCustomerCued, setIsCustomerCued] = useState(false);
  /**
   * Where to jump once the billing tab is actually on screen. A ref, not
   * state: the tab lives in the URL, so the switch renders a beat later and
   * this only has to survive until then.
   */
  const pendingFocus = useRef<'customer' | 'recent' | null>(null);
  /** F4 was pressed while the cart was being priced; open payment when it is. */
  const [paymentWaiting, setPaymentWaiting] = useState(false);

  const focusRecentActivity = useCallback(() => {
    const panel = document.getElementById('pos-recent-activity');
    panel?.scrollIntoView({ block: 'nearest' });
    // The first bill's action if the list is there, else the panel itself:
    // the bills load a moment after the tab switches.
    (document.querySelector<HTMLElement>('[data-recent-first]') ?? panel)?.focus();
  }, []);

  const focusCustomerLookup = useCallback(() => {
    const input = mobileInputRef.current;
    if (!input) return;
    input.scrollIntoView({ block: 'center', behavior: 'smooth' });
    input.focus({ preventScroll: true });
    input.select();
    setIsCustomerCued(true);
  }, []);

  useEffect(() => {
    if (pendingFocus.current === 'customer' && tab === 'POS') {
      focusCustomerLookup();
      pendingFocus.current = null;
    } else if (pendingFocus.current === 'recent' && tab === 'RECENT') {
      focusRecentActivity();
      pendingFocus.current = null;
    }
  }, [tab, focusCustomerLookup, focusRecentActivity]);

  useEffect(() => {
    if (!isCustomerCued) return;
    const timer = window.setTimeout(() => setIsCustomerCued(false), 1500);
    return () => window.clearTimeout(timer);
  }, [isCustomerCued]);

  // Set when the bill was started from a prescription, so the dispense is
  // recorded against that consultation instead of looking like a walk-in.
  const [linkedRx, setLinkedRx] = useState<{
    prescriptionId?: string;
    consultationId?: string;
    /** Medicines the prescription still owes; absent when opened from a link. */
    owedMedicineIds?: string[];
  } | null>(null);

  // The operator reads the total out loud before the bill exists, so the
  // figure on screen is the server's: every cart change is priced through the
  // checkout engine (`POST pharmacy/pos/quote`). An edited bill is the
  // exception: its existing lines keep the rate they were billed at, which
  // the quote (today's prices) would not show, so it stays on the local sum.
  const priceIncludesGst = gstProfile.priceIncludesGst;
  // A retail chemist's bill must carry its drug licence number and, as a tax
  // invoice, the GSTIN. Said here, on a profile that loaded, so it is fixed
  // before the first bill goes out without them.
  const identityGaps = gstProfile.id
    ? [
        ...(gstProfile.gstin?.trim() ? [] : ['GSTIN']),
        ...(formatDrugLicences(gstProfile) ? [] : ['drug licence number']),
      ]
    : [];
  // The preview prices a bill discount the way the server does: it adds to
  // each line's own discount.
  const previewTotals = useMemo(
    () =>
      totalsFor(
        billDiscount
          ? items.map((item) =>
              priceLine(
                item.batch,
                item.quantity,
                Math.min(100, item.discountPercent + billDiscount),
                item.key,
                priceIncludesGst,
              ),
            )
          : items,
        gstProfile.roundToRupee,
      ),
    [items, billDiscount, priceIncludesGst, gstProfile.roundToRupee],
  );
  const pricing = usePosQuote(items, {
    branchId: activeBranch.branchId,
    enabled: canBill && !editing,
    billDiscountPercent: billDiscount,
  });
  const totals = useMemo(
    () => (pricing.quote && !editing ? quoteToCartTotals(pricing.quote, items) : previewTotals),
    [pricing.quote, items, previewTotals, editing],
  );
  const pricedItems = useMemo(
    () => (pricing.quote && !editing ? applyQuoteToLines(items, pricing.quote) : items),
    [pricing.quote, items, editing],
  );

  /**
   * A bill belongs to a counter. The backend refuses a checkout with no
   * pharmacy once a clinic runs more than one, so the consolidated view is a
   * reporting scope, not a place to sell from.
   */
  const mustPickCounter = branches.length > 1 && !activePharmacyId;
  const activeItem = items[selectedRowIndex];
  // Interactions among the medicines on the bill (the clinic's interaction
  // master). Shown beside the allergy chips; a Major one asks before checkout.
  const interactionMedicineIds = useMemo(() => items.map((item) => item.batch.medicineId), [items]);
  const interactions = useDrugInteractions(interactionMedicineIds);
  const hasScheduleH = items.some(
    (item) =>
      item.batch.scheduleCategory === 'Schedule H' ||
      item.batch.scheduleCategory === 'Schedule H1' ||
      item.batch.scheduleCategory === 'Narcotics',
  );

  /** The cap this operator may apply without an approval. */
  const policyCap = discountCap.requiresApprovalAbovePercent ?? discountCap.maxDiscountPercent;

  /** Whether this customer may leave part of the bill owing. */
  const dueRule = dueAllowance(customer, allowWalkInDue);

  // ---------------------------------------------------------------- loading

  const loadHeldBills = useCallback(async () => {
    if (!canBill) return;
    setHeldBills(await posApi.listHeldBills(activePharmacyId ? { pharmacyId: activePharmacyId } : {}));
  }, [canBill, activePharmacyId]);

  useLoadEffect(loadHeldBills, [loadHeldBills]);

  /**
   * The catalogue the F2 list searches in the browser: loaded when the counter
   * opens, again after every bill and every few minutes, and in the background
   * when F2 opens on a list more than a minute old. Kept with the counter it
   * was read for, so a switch of counter never shows another's stock; until it
   * arrives (or if it fails) F2 searches the server as before.
   */
  const [catalogue, setCatalogue] = useState<{ pharmacyId: string | null; data: PosCatalogue; loadedAt: number } | null>(
    null,
  );
  const catalogueLoading = useRef(false);
  const loadCatalogue = useCallback(async () => {
    if (!canBill || catalogueLoading.current) return;
    catalogueLoading.current = true;
    const forPharmacy = activePharmacyId ?? null;
    try {
      const data = await posApi.catalogue(forPharmacy);
      if (data?.items) setCatalogue({ pharmacyId: forPharmacy, data, loadedAt: Date.now() });
    } catch {
      // F2 falls back to searching the server; the next refresh tries again.
    } finally {
      catalogueLoading.current = false;
    }
  }, [canBill, activePharmacyId]);
  useLoadEffect(loadCatalogue, [loadCatalogue]);
  useEffect(() => {
    const timer = window.setInterval(() => void loadCatalogue(), CATALOGUE_REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [loadCatalogue]);
  const counterCatalogue = catalogue && catalogue.pharmacyId === (activePharmacyId ?? null) ? catalogue.data : null;
  // Opening the prescription queue reads stock afresh: it is checked there before dispensing.
  const refreshCatalogueForRx = useCallback(async () => {
    if (activeTab === 'RX') await loadCatalogue();
  }, [activeTab, loadCatalogue]);
  useLoadEffect(refreshCatalogueForRx, [refreshCatalogueForRx]);
  // Stock at this counter, for the prescription queue to show beside what is to be given.
  const stockByMedicineId = useMemo(
    () => (counterCatalogue ? new Map(counterCatalogue.items.map((item) => [item.id, item.stockQty])) : null),
    [counterCatalogue],
  );

  const heldPage = usePagedRows(heldBills, activePharmacyId ?? null, 8);

  // Asked when the approval dialog opens, for the bill's deepest discount: the
  // answer is who may authorise that much, and it is nobody at 0%.
  // The bill's discount and each line's are checked apart, as the server does.
  const approvalPercent = Math.max(deepestDiscount(items), billDiscount);
  const loadApprovers = useCallback(async () => {
    if (!canBill || !isApprovalOpen || approvalPercent <= 0) return;
    const list = await posApi.discountApprovers(approvalPercent);
    setApprovers(list.map((row) => ({ id: row.userId, name: row.name })));
  }, [canBill, isApprovalOpen, approvalPercent]);

  useLoadEffect(loadApprovers, [loadApprovers]);

  // Substitutes follow the highlighted line: the reason to look is that the
  // line in front of you is short or unavailable.
  // A line already swapped still offers the substitutes of what was
  // prescribed: the approval that counts is against the prescribed item.
  const activeMedicineId = activeItem
    ? (substitutedFor[activeItem.key] ?? activeItem.batch.medicineId)
    : null;

  const loadSubstitutes = useCallback(async () => {
    if (!activeMedicineId) {
      setSubstitutes([]);
      return;
    }
    setSubstitutes(
      await apiGetSafe<SubstituteOption[]>(
        `/pharmacy/substitutions/options?prescribedMedicineId=${activeMedicineId}`,
        [],
      ),
    );
  }, [activeMedicineId]);

  useLoadEffect(loadSubstitutes, [loadSubstitutes]);

  // Registered patients are found by mobile: typing four or more digits in the
  // first field lists matches. A patient with no mobile on file (or a
  // different one) is found from the name field instead - three or more
  // characters of the name or patient number. Results follow the term, so
  // clearing the box clears the list without anything having to reset it.
  const mobileTerm = mobileDigits(customer.phone);
  const nameTerm = customer.name.trim();
  const patientSearchBy: 'mobile' | 'name' | null =
    mobileTerm.length >= 4 ? 'mobile' : nameTerm.length >= 3 ? 'name' : null;
  const { results: patientMatches, isSearching: isSearchingPatients } = useTypeahead<PatientOption>(
    patientSearchBy === 'mobile' ? mobileTerm : patientSearchBy === 'name' ? nameTerm : '',
    (term) => searchPatients(term),
    { enabled: !isPatientPicked && canSearchPatients },
  );

  // ↑↓ walk the list from the field being typed in, Enter bills to the lit
  // patient and Esc hides the list, so the counter never reaches for the mouse.
  const [patientHighlight, setPatientHighlight] = useState(0);
  // Compared by ids: the search hands back a new (often empty) list each render.
  const patientMatchIds = patientMatches.map((patient) => patient.id).join(',');
  const [lastPatientMatchIds, setLastPatientMatchIds] = useState(patientMatchIds);
  if (lastPatientMatchIds !== patientMatchIds) {
    setLastPatientMatchIds(patientMatchIds);
    setPatientHighlight(0);
  }
  const onPatientFieldKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (patientMatches.length === 0 || isPatientPicked) return;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setPatientHighlight((prev) => Math.min(prev + 1, patientMatches.length - 1));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setPatientHighlight((prev) => Math.max(prev - 1, 0));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const patient = patientMatches[patientHighlight];
      if (patient) selectPatient(patient);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      setIsPatientPicked(true);
    }
  };

  // Shown under whichever field is driving the search.
  const patientSuggestions = patientMatches.length > 0 && (
    <div className="absolute left-0 top-full mt-1 w-[420px] max-w-[90vw] bg-card border border-border rounded-xl shadow-2xl z-40 overflow-hidden divide-y divide-border">
      <div className="px-3 py-2 bg-muted/40 text-xs font-medium text-primary-emphasis flex items-center justify-between">
        <span>Registered patients ({patientMatches.length})</span>
        <button
          onClick={() => setIsPatientPicked(true)}
          aria-label="Hide suggestions"
          className="text-muted-foreground hover:text-foreground"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
      <div className="max-h-48 overflow-y-auto">
        {patientMatches.map((patient, index) => (
          <button
            key={patient.id}
            type="button"
            onClick={() => selectPatient(patient)}
            onMouseEnter={() => setPatientHighlight(index)}
            className={`w-full text-left px-3 py-2.5 hover:bg-primary/10 flex items-center justify-between ${
              index === patientHighlight ? 'bg-primary/10' : ''
            }`}
          >
            <div>
              <div className="font-semibold text-foreground text-[13px]">{patient.fullName}</div>
              <div className="text-xs text-muted-foreground tabular-nums">
                {patient.patientNumber} &bull; {patient.phone ?? 'no mobile'}
              </div>
            </div>
            {patient.primaryDoctor && (
              <span className="text-xs text-info-emphasis font-medium">
                {patient.primaryDoctor}
              </span>
            )}
          </button>
        ))}
      </div>
    </div>
  );

  // A patient's advance balance decides whether Wallet is even offered.
  const patientId = customer.patientId;

  const loadWallet = useCallback(async () => {
    if (!patientId) {
      setWalletBalance(null);
      return;
    }
    const [wallet, points] = await Promise.all([
      posApi.walletBalance(patientId),
      // Advice only: a clinic without the scheme, or a failed read, shows nothing.
      loyaltyApi.statement(patientId).catch(() => null),
    ]);
    setWalletBalance(wallet ? Number(wallet.balance ?? 0) : null);
    setLoyalty(points);
  }, [patientId]);

  /** Points become advance, which the counter then takes as a payment. */
  const convertPoints = async () => {
    const question = convertAllPrompt(loyalty);
    if (!patientId || !loyalty || !question || !window.confirm(question)) return;
    setIsConvertingPoints(true);
    const done = await toast.run(() => loyaltyApi.redeem(patientId, loyalty.balance), {
      success: 'Points converted to advance.',
      failure: 'Could not convert the points.',
    });
    setIsConvertingPoints(false);
    if (done) await loadWallet();
  };

  useLoadEffect(loadWallet, [loadWallet]);

  // A bill handed over from the prescription queue page arrives as query
  // params. The patient is looked up so the counter sees who they are billing,
  // and the consultation link is carried through to checkout.
  const prefillPatientId = prefill?.patientId ?? null;
  const prefillPrescriptionId = prefill?.prescriptionId ?? null;
  const prefillConsultationId = prefill?.consultationId ?? null;

  const applyPrefill = useCallback(async () => {
    if (!prefillPatientId && !prefillPrescriptionId) return;

    setLinkedRx({
      prescriptionId: prefillPrescriptionId ?? undefined,
      consultationId: prefillConsultationId ?? undefined,
    });

    // The patient's allergies come from the customer profile, which is read
    // under the dispensing grant rather than the patient-search one.
    if (prefillPatientId) {
      const profile = await profilesApi.customer(prefillPatientId).catch(() => null);
      const alerts = profile?.clinicalAlerts;
      if (alerts && (alerts.allergies.length > 0 || alerts.pregnancyStatus)) {
        setRxAlerts({
          allergies: alerts.allergies,
          pregnancyStatus: alerts.pregnancyStatus,
          flagsByMedicine: {},
        });
      }
    }

    // The prescription link above still travels with the bill; only the name
    // lookup needs the patient grant.
    if (!prefillPatientId || !canSearchPatients) return;
    const patient = await apiGetSafe<{
      id: string;
      fullName?: string;
      phone?: string | null;
      primaryDoctor?: string | null;
    } | null>(`/patients/${prefillPatientId}`, null);
    if (!patient) return;

    setCustomer({
      patientId: patient.id,
      name: patient.fullName ?? '',
      phone: patient.phone ?? '',
      doctorName: patient.primaryDoctor ?? '',
    });
    setIsPatientPicked(true);
  }, [prefillPatientId, prefillPrescriptionId, prefillConsultationId, canSearchPatients]);

  useLoadEffect(applyPrefill, [applyPrefill]);

  const registerCustomer = async () => {
    setIsRegistering(true);
    const patient = await toast.run(
      () => registerCounterPatient({ fullName: customer.name, phone: customer.phone }),
      {
        success: (saved) => `${saved.fullName} registered as a patient.`,
        failure: 'The patient could not be registered.',
      },
    );
    setIsRegistering(false);
    if (!patient) return;
    setCustomer({
      ...customer,
      patientId: patient.id,
      name: patient.fullName,
      phone: patient.phone ?? customer.phone,
    });
    setIsPatientPicked(true);
  };

  // ---------------------------------------------------------------- cart ops

  const lineCeiling = useCallback(
    (item: BilledItem) => maxLineQty(item.batch.stockQuantity, allowNegativeStock),
    [allowNegativeStock],
  );

  const addBatch = useCallback(
    (batch: SellableBatch, wanted = 1) => {
      const refusal = offPrescriptionRefusal(batch, linkedRx?.owedMedicineIds);
      if (refusal) {
        toast.error(refusal);
        return;
      }
      // An item kept in whole packs goes on the bill a pack at a time.
      const qty = wholePackQty(batch, wanted);
      // Selected afterwards: the line it merged into, or the new last line.
      const existing = items.findIndex((item) => item.batch.id === batch.id);
      const landedAt = existing >= 0 ? existing : items.length;
      const line = existing >= 0 ? items[existing] : null;
      if (line) {
        // Said rather than silently clamped: the line used to stay where it
        // was while the message claimed the units had been added.
        const ceiling = maxLineQty(line.batch.stockQuantity, allowNegativeStock);
        if (line.quantity + qty > ceiling) {
          toast.error(
            `Only ${showQty(line.batch.stockQuantity, batchQtyUnits(line.batch))} left in batch ${line.batch.batchNumber}, and the bill already has ${showQty(line.quantity, batchQtyUnits(line.batch))}.`,
          );
          setSelectedRowIndex(landedAt);
          return;
        }
      }
      setItems((prev) => {
        const index = prev.findIndex((item) => item.batch.id === batch.id);
        if (index >= 0) {
          return prev.map((item, idx) =>
            idx === index
              ? priceLine(
                  item.batch,
                  item.quantity + qty,
                  item.discountPercent,
                  item.key,
                  priceIncludesGst,
                )
              : item,
          );
        }
        return [...prev, priceLine(batch, qty, 0, undefined, priceIncludesGst)];
      });
      setSelectedRowIndex(landedAt);
      toast.success(`Added ${batch.medicineName} × ${showQty(qty, batchQtyUnits(batch))}`);
    },
    [items, toast, priceIncludesGst, allowNegativeStock, linkedRx],
  );

  /**
   * Several lines from the F2 tray in one go. Worked out against the bill as
   * it stands, not line by line through `addBatch`, whose view of the bill is
   * the render it came from: a second line of the same batch would miss the
   * first and could bill past the shelf. A line that does not fit is named
   * and left out; the rest go on.
   */
  const addBatches = useCallback(
    (lines: Array<{ batch: SellableBatch; qty: number }>) => {
      const next = [...items];
      const refused: string[] = [];
      const offPrescription: string[] = [];
      let lastIndex = -1;
      for (const { batch, qty: wanted } of lines) {
        const refusal = offPrescriptionRefusal(batch, linkedRx?.owedMedicineIds);
        if (refusal) {
          offPrescription.push(refusal);
          continue;
        }
        const qty = wholePackQty(batch, wanted);
        const index = next.findIndex((item) => item.batch.id === batch.id);
        const already = index >= 0 ? next[index].quantity : 0;
        if (already + qty > maxLineQty(batch.stockQuantity, allowNegativeStock)) {
          refused.push(
            `${batch.medicineName} (batch ${batch.batchNumber}: ${showQty(batch.stockQuantity, batchQtyUnits(batch))} left, bill has ${showQty(already, batchQtyUnits(batch))})`,
          );
          continue;
        }
        if (index >= 0) {
          const item = next[index];
          next[index] = priceLine(item.batch, already + qty, item.discountPercent, item.key, priceIncludesGst);
          lastIndex = index;
        } else {
          next.push(priceLine(batch, qty, 0, undefined, priceIncludesGst));
          lastIndex = next.length - 1;
        }
      }
      const added = lines.length - refused.length - offPrescription.length;
      if (added > 0) {
        setItems(next);
        setSelectedRowIndex(lastIndex);
        toast.success(`Added ${count(added)} product${added === 1 ? '' : 's'} to the bill`);
      }
      if (refused.length > 0) {
        toast.error(`Not added — not enough stock: ${refused.join('; ')}`);
      }
      if (offPrescription.length > 0) {
        toast.error(offPrescription.join(' '));
      }
    },
    [items, toast, priceIncludesGst, allowNegativeStock, linkedRx],
  );

  const setQty = (index: number, value: number) => {
    setItems((prev) =>
      prev.map((item, idx) => {
        if (idx !== index) return item;
        const ceiling = lineCeiling(item);
        const wanted = Math.max(1, Math.trunc(value) || 1);
        if (wanted > ceiling) {
          toast.error(
            `Only ${showQty(item.batch.stockQuantity, batchQtyUnits(item.batch))} left in batch ${item.batch.batchNumber}.`,
          );
          return item;
        }
        return priceLine(item.batch, wanted, item.discountPercent, item.key, priceIncludesGst);
      }),
    );
  };

  const updateQty = (index: number, delta: number) => {
    const line = items[index];
    if (!line) return;
    const next = line.quantity + delta * packStep(line.batch);
    if (next < 1) return;
    setQty(index, next);
  };

  const updateDiscount = (index: number, value: number) => {
    const next = Math.max(0, Math.min(100, value || 0));
    setItems((prev) =>
      prev.map((item, idx) =>
        idx === index
          ? priceLine(item.batch, item.quantity, next, item.key, priceIncludesGst)
          : item,
      ),
    );
  };

  const removeItem = (index: number) => {
    setItems((prev) => prev.filter((_, idx) => idx !== index));
    setSelectedRowIndex((prev) => Math.max(0, Math.min(prev, items.length - 2)));
  };

  const resetBill = useCallback(() => {
    setItems([]);
    setCustomer(EMPTY_CUSTOMER);
    setIsPatientPicked(false);
    setSelectedRowIndex(0);
    setTenderBreakdown(null);
    setApproval(null);
    setFefoReasons({});
    setRemark('');
    setBillDiscount(0);
    setPaymentMode('Cash');
    setLinkedRx(null);
    setSubstitutedFor({});
    setRxAlerts(null);
    setEditing(null);
  }, []);

  // ------------------------------------------------------- reload survival
  // The bill on screen is kept in this tab (lib/posDraft.ts): a reload brings
  // it back, a hard reload starts clean. Read once per user and counter, and
  // only saved after that read, so the empty first render never wipes it.
  const draftOwner = useMemo(
    () => (currentUser ? { userId: currentUser.id, pharmacyId: activePharmacyId ?? null } : null),
    [currentUser, activePharmacyId],
  );
  const draftOwnerKey = draftOwner ? `${draftOwner.userId}|${draftOwner.pharmacyId ?? ''}` : null;
  const [draftReadFor, setDraftReadFor] = useState<string | null>(null);

  const restoreDraft = useCallback(async () => {
    if (!draftOwner || draftReadFor === draftOwnerKey) return;
    try {
      if (hasFreshCookie(document.cookie)) {
        document.cookie = `${POS_FRESH_COOKIE}=; path=/; max-age=0`;
        window.sessionStorage.removeItem(POS_DRAFT_STORAGE_KEY);
      }
      const draft = parseDraft(window.sessionStorage.getItem(POS_DRAFT_STORAGE_KEY), draftOwner);
      if (draft && items.length === 0) {
        setItems(draft.items);
        setCustomer(draft.customer);
        setIsPatientPicked(draft.isPatientPicked);
        setFefoReasons(draft.fefoReasons);
        setSubstitutedFor(draft.substitutedFor);
        setRemark(draft.remark);
        setBillDiscount(draft.billDiscount ?? 0);
        setPaymentMode(draft.paymentMode);
        setLinkedRx(draft.linkedRx);
        setRxAlerts(draft.rxAlerts);
        setEditing(draft.editing);
        setSelectedRowIndex(0);
        if (draft.items.length > 0) {
          toast.info('The bill you were on is back. A hard reload (Ctrl+Shift+R) starts a clean one.');
        }
      }
    } catch {
      // Storage blocked (a private window): the counter works, it just forgets.
    }
    setDraftReadFor(draftOwnerKey);
  }, [draftOwner, draftOwnerKey, draftReadFor, items.length, toast]);
  useLoadEffect(restoreDraft, [restoreDraft]);

  useEffect(() => {
    if (!draftOwner || draftReadFor !== draftOwnerKey) return;
    try {
      // A bill just saved waits behind the print window for its reset; it is
      // not brought back by a reload there, or it could be billed twice.
      const text =
        isPrintOpen && printResetsBill
          ? null
          : serializeDraft(
              {
                items,
                customer,
                isPatientPicked,
                fefoReasons,
                substitutedFor,
                remark,
                billDiscount,
                paymentMode,
                linkedRx,
                rxAlerts,
                editing,
              },
              draftOwner,
            );
      if (text) window.sessionStorage.setItem(POS_DRAFT_STORAGE_KEY, text);
      else window.sessionStorage.removeItem(POS_DRAFT_STORAGE_KEY);
    } catch {
      // As above: nothing to keep it in.
    }
  }, [
    draftOwner,
    draftOwnerKey,
    draftReadFor,
    items,
    customer,
    isPatientPicked,
    fefoReasons,
    substitutedFor,
    remark,
    billDiscount,
    paymentMode,
    linkedRx,
    rxAlerts,
    editing,
    isPrintOpen,
    printResetsBill,
  ]);

  const swapToSubstitute = async (option: SubstituteOption) => {
    if (!activeItem) return;
    const medicine = await inventoryApi.getMedicine(option.medicineId).catch(() => null);
    if (!medicine) {
      toast.error('Could not load the substitute.');
      return;
    }
    const batches = await inventoryApi.listSellableBatches(option.medicineId, activePharmacyId);
    if (batches.length === 0) {
      toast.error(`${option.name} has no sellable batch at this pharmacy.`);
      return;
    }
    const replacement = toSellableBatch(medicine, batches[0], priceIncludesGst);
    setSubstitutedFor((prev) =>
      recordSubstitution(prev, activeItem.key, activeItem.batch.medicineId, option.medicineId),
    );
    setItems((prev) =>
      prev.map((item, idx) =>
        idx === selectedRowIndex
          ? priceLine(replacement, item.quantity, item.discountPercent, item.key, priceIncludesGst)
          : item,
      ),
    );
    toast.success(`Swapped to ${option.name} (approved by ${option.approvedByName}).`);
  };

  const selectPatient = (patient: PatientOption) => {
    setCustomer({
      patientId: patient.id,
      name: patient.fullName,
      phone: patient.phone ?? customer.phone,
      doctorName: patient.primaryDoctor ?? '',
      patientAge: patient.age ? `${patient.age} yrs` : undefined,
    });
    setIsPatientPicked(true);
    toast.info(`Billing to ${patient.fullName} (${patient.patientNumber}).`);
  };

  /**
   * Loads medicines onto the cart at their earliest-expiring batch here.
   * Shared by a pending prescription and nothing else yet; lines that can't
   * be filled are named rather than dropped silently.
   */
  const addMedicinesAtFefo = async (
    wanted: Array<{ medicineId: string; qty: number; label: string }>,
  ): Promise<string[]> => {
    const missing: string[] = [];
    for (const line of wanted) {
      const medicine = await inventoryApi.getMedicine(line.medicineId).catch(() => null);
      const batches = medicine
        ? await inventoryApi.listSellableBatches(line.medicineId, activePharmacyId)
        : [];
      if (!medicine || batches.length === 0) {
        missing.push(line.label);
        continue;
      }
      const batch = toSellableBatch(medicine, batches[0], priceIncludesGst);
      const qty = allowNegativeStock ? line.qty : Math.min(line.qty, batch.stockQuantity);
      if (qty < 1) {
        missing.push(line.label);
        continue;
      }
      if (qty < line.qty) missing.push(`${line.label} (only ${showQty(qty, batchQtyUnits(batch))} here)`);
      addBatch(batch, qty);
    }
    return missing;
  };

  /** Bill a prescription from the Pending Prescriptions tab. */
  const billPrescription = async (rx: PendingPrescription) => {
    // Nothing is owed on any line — typically a refill request on a
    // prescription with no repeat left. Clearing the bill for an empty one and
    // calling it done would only hide that; say so and leave the bill alone.
    if (rx.items.every((item) => item.pendingQty <= 0)) {
      toast.error(
        rx.reorderRequestId
          ? `Nothing left to give on ${rx.patientName}'s prescription: no repeat is authorised. Decline the refill request from the queue.`
          : `Nothing left to give on ${rx.patientName}'s prescription.`,
      );
      return;
    }
    if (items.length > 0 && !window.confirm('Replace the bill on screen with this prescription?')) {
      return;
    }
    resetBill();
    setActiveTab('POS');
    setLinkedRx({
      prescriptionId: rx.id,
      consultationId: rx.consultationId,
      owedMedicineIds: rx.items
        .filter((item) => item.matchedMedicineId && item.pendingQty > 0)
        .map((item) => item.matchedMedicineId as string),
    });
    setRxAlerts({
      allergies: rx.allergies ?? [],
      pregnancyStatus: rx.pregnancyStatus ?? null,
      flagsByMedicine: allergyFlagsByMedicine(rx.items),
    });
    setCustomer({
      patientId: rx.patientId,
      name: rx.patientName,
      phone: '',
      doctorName: rx.doctorName ?? '',
    });
    setIsPatientPicked(true);
    const pending = rx.items.filter((item) => item.matchedMedicineId && item.pendingQty > 0);
    const unmatched = rx.items
      .filter((item) => !item.matchedMedicineId && item.pendingQty > 0)
      .map((item) => item.medication);
    const missing = await addMedicinesAtFefo(
      pending.map((item) => ({
        medicineId: item.matchedMedicineId as string,
        qty: item.pendingQty,
        label: item.medication,
      })),
    );
    const notAdded = [...unmatched, ...missing];
    // Added at one unit, which is only a placeholder: the counter sets the amount.
    const notSet = pending
      .filter((item) => qtyNotSet(item) && !missing.includes(item.medication))
      .map((item) => item.medication);
    const messages = [
      notAdded.length > 0 ? `Not added: ${notAdded.join(', ')}. Add a substitute or skip.` : null,
      notSet.length > 0 ? `Set the quantity for ${notSet.join(', ')}.` : null,
    ].filter(Boolean);
    if (messages.length > 0) {
      toast.info(messages.join(' '));
    } else {
      toast.success(`${rx.patientName}'s prescription is on the bill.`);
    }
  };

  // ------------------------------------------------------------- checkout

  const buildPayload = useCallback(
    (tender: TenderBreakdown | null): PosCheckoutInput => {
      const plan = tenderPlan(paymentMode, totals.netPayableTotal, walletBalance);

      // With a tender, the sale records what the payment window settled: the
      // tender that carried the bill, and the money kept - change handed back
      // is not "paid", and the server refuses a paid amount above the bill.
      // Without one (a held bill), the mode on the screen stands in.
      const method: PosPaymentMethod = tender ? tender.paymentMethod : plan.defaultMethod;
      const walletAmount = plan.walletApplied;

      // Credit means the patient walks out owing: nothing is tendered now, and
      // the backend records the shortfall as due rather than silently paid.
      const paidAmount = tender ? tender.paidAmount : plan.isCredit ? 0 : plan.dueNow;
      const isRxBill = Boolean(linkedRx?.prescriptionId || linkedRx?.consultationId);

      return {
        customerType: customer.patientId ? 'patient' : 'walkin',
        patientId: customer.patientId ?? undefined,
        customerName: customer.name.trim() || 'Walk-in customer',
        customerMobile: customer.phone.trim() || undefined,
        doctorName: customer.doctorName.trim() || undefined,
        doctorId: pickedPrescriber?.kind === 'clinic' ? pickedPrescriber.id : undefined,
        outsideDoctorId: pickedPrescriber?.kind === 'outside' ? pickedPrescriber.id : undefined,
        paymentMethod: method,
        // Sent even for a single tender, so a UPI or card reference is kept.
        payments:
          tender && tender.payments.length > 0
            ? tender.payments.map((split) => ({
                method: split.method,
                amount: split.amount,
                referenceNo: split.referenceNo || undefined,
              }))
            : undefined,
        paidAmount,
        walletAmount: walletAmount > 0 ? walletAmount : undefined,
        pharmacyId: activePharmacyId,
        branchId: activeBranch.branchId ?? undefined,
        notes: remark.trim() || undefined,
        discountPercent: billDiscount || undefined,
        prescriptionId: linkedRx?.prescriptionId,
        consultationId: linkedRx?.consultationId,
        discountApprovedByUserId: approval?.userId,
        discountApprovalPin: approval?.pin,
        discountApprovalNote: approval?.note,
        items: items.map((item) => ({
          medicineId: item.batch.medicineId,
          qty: item.quantity,
          batchId: item.batch.batchId ?? undefined,
          discountPercent: item.discountPercent || undefined,
          fefoOverrideReason: item.batch.skipsSoonerExpiring ? fefoReasons[item.key] : undefined,
          // Only on a prescription bill: the API refuses a substitute elsewhere.
          substitutedForMedicineId: isRxBill ? substitutedFor[item.key] : undefined,
        })),
      };
    },
    [
      activeBranch.branchId,
      activePharmacyId,
      approval,
      billDiscount,
      customer,
      fefoReasons,
      items,
      linkedRx,
      paymentMode,
      remark,
      substitutedFor,
      totals.netPayableTotal,
      walletBalance,
    ],
  );

  const openPrint = (sale: PosSale, tender: TenderBreakdown | null, resetsBill: boolean) => {
    setCompletedSale(sale);
    setTenderBreakdown(tender);
    setPrintResetsBill(resetsBill);
    setIsPrintOpen(true);
  };

  const completeCheckout = async (tender: TenderBreakdown | null) => {
    if (items.length === 0) {
      toast.error('The cart is empty.');
      return;
    }
    if (fefoReasonMissingMessage) {
      toast.error(fefoReasonMissingMessage);
      return;
    }
    const leavesDue = paymentMode === 'Credit' || (tender?.leftDue ?? 0) > 0;
    if (leavesDue && !dueRule.allowed) {
      toast.error(dueRule.reason);
      return;
    }
    if (mustPickCounter) {
      toast.error('Pick the counter you are billing from before taking payment.');
      return;
    }
    const interactionNote = majorInteractionConfirm(interactions);
    if (interactionNote && !window.confirm(interactionNote)) {
      return;
    }

    setIsSubmitting(true);
    try {
      const sale = await posApi.checkout(buildPayload(tender));
      setIsPaymentOpen(false);
      openPrint(sale, tender, true);
      toast.success(`Invoice ${sale.invoiceNumber || sale.code} saved — ${money(sale.totalAmount)}.`);
      void loadHeldBills();
      void loadCatalogue();
      refreshRecent();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Checkout failed.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const holdBill = async () => {
    if (editing) {
      toast.error('An edited bill is saved with F4, not held.');
      return;
    }
    if (items.length === 0) {
      toast.error('Nothing to hold — the cart is empty.');
      return;
    }
    if (fefoReasonMissingMessage) {
      toast.error(fefoReasonMissingMessage);
      return;
    }
    const payload = buildPayload(null);
    const held = await toast.run(() => posApi.holdBill(toHeldBillPayload(payload)), {
      success: (bill) => `Bill ${bill.code} parked. The counter is free for the next customer.`,
      failure: 'Could not hold the bill.',
    });
    if (held) {
      resetBill();
      void loadHeldBills();
    }
  };

  const recallBill = async (bill: PosHeldBill) => {
    if (items.length > 0 && !window.confirm('Replace the active cart with this held bill?')) {
      return;
    }
    const resumed = await toast.run(() => posApi.resumeHeldBill(bill.id), {
      success: `Recalled ${bill.code}.`,
      failure: 'Could not recall that bill.',
    });
    if (!resumed) return;

    // The resumed payload names medicines and batches; the cart is rebuilt
    // from live prices rather than the prices as they were when parked.
    const lines = (resumed as { items?: Array<Record<string, unknown>> }).items ?? [];
    const rebuilt: BilledItem[] = [];
    const carriedReasons: Record<string, FefoOverrideReason> = {};
    for (const line of lines) {
      const medicineId = String(line.medicineId ?? '');
      if (!medicineId) continue;
      const medicine = await inventoryApi.getMedicine(medicineId).catch(() => null);
      if (!medicine) continue;
      const batches = await inventoryApi.listSellableBatches(medicineId, activePharmacyId);
      const wanted = String(line.batchId ?? '');
      const batch = batches.find((candidate) => candidate.id === wanted) ?? batches[0] ?? null;
      const picked = toSellableBatch(medicine, batch, priceIncludesGst);
      const priced = priceLine(
        {
          ...picked,
          skipsSoonerExpiring: soonerExpiringCount(
            batches.map((candidate) => toSellableBatch(medicine, candidate, priceIncludesGst)),
            picked,
          ),
        },
        Number(line.qty ?? 1),
        Number(line.discountPercent ?? 0),
        undefined,
        priceIncludesGst,
      );
      const heldReason = FEFO_OVERRIDE_REASONS.find((reason) => reason === line.fefoOverrideReason);
      if (heldReason) carriedReasons[priced.key] = heldReason;
      rebuilt.push(priced);
    }

    setEditing(null);
    setItems(rebuilt);
    setBillDiscount(Number((resumed as { discountPercent?: number | string | null }).discountPercent ?? 0) || 0);
    setRemark(String((resumed as { notes?: string | null }).notes ?? ''));
    setFefoReasons(carriedReasons);
    setSubstitutedFor({});
    setRxAlerts(null);
    setCustomer({
      patientId: (resumed as { patientId?: string | null }).patientId ?? null,
      name: String((resumed as { customerName?: string }).customerName ?? ''),
      phone: String((resumed as { customerMobile?: string }).customerMobile ?? ''),
      doctorName: String((resumed as { doctorName?: string }).doctorName ?? ''),
    });
    setIsPatientPicked(true);
    setIsHeldBillsModalOpen(false);
    void loadHeldBills();
  };

  const discardHeldBill = async (bill: PosHeldBill) => {
    const done = await toast.run(() => posApi.discardHeldBill(bill.id), {
      success: `Discarded ${bill.code}.`,
      failure: 'Could not discard that bill.',
    });
    if (done !== null) void loadHeldBills();
  };

  // ------------------------------------------------------------- bill edit

  /**
   * Loads a saved bill back into the cart.
   *
   * Each line keeps the batch and the rate it was billed at. What its batch
   * can give is what is on the shelf plus what this bill already holds of it,
   * since the edit returns those units before taking them again.
   */
  const startEdit = async (summary: PosSale) => {
    if (items.length > 0 && !window.confirm('Replace the bill on screen with this saved bill?')) {
      return;
    }
    const sale = await posApi.getSale(summary.id).catch(() => null);
    if (!sale) {
      toast.error('Could not open that bill.');
      return;
    }
    const rebuilt: BilledItem[] = [];
    for (const line of sale.items ?? []) {
      const medicine = await inventoryApi.getMedicine(line.medicineId).catch(() => null);
      if (!medicine) continue;
      const batches = await inventoryApi.listBatches(
        line.medicineId,
        activePharmacyId ? { pharmacyId: activePharmacyId } : {},
      );
      const batch = batches.find((candidate) => candidate.id === line.batchId) ?? null;
      const asSellable = batches.map((candidate) => toSellableBatch(medicine, candidate, priceIncludesGst));
      const picked = toSellableBatch(medicine, batch, priceIncludesGst);
      rebuilt.push(
        priceLine(
          {
            ...picked,
            sellingPrice: Number(line.unitPrice),
            stockQuantity: picked.stockQuantity + Number(line.qty),
            skipsSoonerExpiring: soonerExpiringCount(
              asSellable.filter((candidate) => candidate.stockQuantity > 0),
              picked,
            ),
          },
          Number(line.qty),
          Number(line.discountPercent ?? 0),
          undefined,
          priceIncludesGst,
        ),
      );
    }
    setItems(rebuilt);
    setFefoReasons({});
    setSubstitutedFor({});
    setRxAlerts(null);
    setApproval(null);
    setCustomer({
      patientId: sale.patientId,
      name: sale.customerName ?? '',
      phone: sale.customerMobile ?? '',
      doctorName: sale.doctorName ?? '',
    });
    setIsPatientPicked(true);
    setRemark(sale.notes ?? '');
    setBillDiscount(Number(sale.discountPercent ?? 0) || 0);
    setLinkedRx(
      sale.prescriptionId || sale.consultationId
        ? {
            prescriptionId: sale.prescriptionId ?? undefined,
            consultationId: sale.consultationId ?? undefined,
          }
        : null,
    );
    setSelectedRowIndex(0);
    setEditing(sale);
    setActiveTab('POS');
    toast.info(`Editing ${sale.invoiceNumber || sale.code}. F4 saves it under the same number.`);
  };

  const saveEdit = async (settlement: EditSettlement) => {
    if (!editing) return;
    if (fefoReasonMissingMessage) {
      toast.error(fefoReasonMissingMessage);
      return;
    }
    const base = buildPayload(null);
    // Who the bill is for, where it was sold and the prescription it filled
    // are fixed on an edit (the API refuses a change): they go back as stored,
    // or are left out for the server to keep.
    const payload: PosAdjustInput = {
      customerType: editing.customerType,
      patientId: editing.patientId ?? undefined,
      customerName: base.customerName,
      customerMobile: base.customerMobile,
      paymentMethod: editing.paymentMethod,
      notes: base.notes,
      // Sent as 0 too: left out, the server would keep the bill's old discount.
      discountPercent: billDiscount,
      discountApprovedByUserId: base.discountApprovedByUserId,
      discountApprovalPin: base.discountApprovalPin,
      discountApprovalNote: base.discountApprovalNote,
      items: base.items,
      reason: settlement.reason || undefined,
      refundMethod: settlement.refundMethod,
      collectMethod: settlement.collectMethod,
      collectReferenceNo: settlement.collectReferenceNo,
      expectedEditCount: editing.editCount ?? 0,
    };
    setIsSubmitting(true);
    try {
      const saved = await posApi.adjustSale(editing.id, payload);
      setIsEditSaveOpen(false);
      openPrint(saved, null, true);
      toast.success(
        `${saved.invoiceNumber || saved.code} saved — now ${money(saved.totalAmount)}${
          Number(saved.dueAmount) > 0 ? `, ${money(saved.dueAmount)} due` : ''
        }.`,
      );
      void loadCatalogue();
      refreshRecent();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'The edit was refused.');
    } finally {
      setIsSubmitting(false);
    }
  };

  // ------------------------------------------------------------- shortcuts

  const reprintLast = async () => {
    const [last] = await posApi.listSales({
      dateFrom: todayIso(),
      dateTo: todayIso(),
      limit: 1,
      ...(activePharmacyId ? { pharmacyId: activePharmacyId } : {}),
    });
    if (!last) {
      toast.error('No bill yet today at this pharmacy.');
      return;
    }
    openPrint(last, null, false);
  };

  const openProducts = () => {
    setActiveTab('POS');
    setProductListKey((key) => key + 1);
    setIsSearchOpen(true);
    // Shown at once from what is loaded; a list over a minute old refreshes behind it.
    if (!catalogue || Date.now() - catalogue.loadedAt > CATALOGUE_STALE_MS) void loadCatalogue();
  };

  const openPayment = () => {
    // F4 obeys the same rules as the Checkout button, and says which one is
    // in the way: it used to open the window on a bill the button refused.
    if (isSubmitting) return;
    if (mustPickCounter) {
      toast.error('Pick the counter you are billing from before taking payment.');
      return;
    }
    if (fefoReasonMissingMessage) {
      toast.error(fefoReasonMissingMessage);
      return;
    }
    if (!editing && items.length === 0) {
      toast.error('The bill is empty. Press F2 to add products.');
      return;
    }
    if (editing) {
      if (items.length === 0) {
        toast.error('An edited bill needs at least one line. Raise a return to take it all back.');
        return;
      }
      setIsEditSaveOpen(true);
      return;
    }
    const rxMissing = prescriberMissingMessage(
      items,
      Boolean(customer.doctorName.trim() || linkedRx?.prescriptionId || linkedRx?.consultationId),
    );
    if (rxMissing) {
      toast.error(rxMissing);
      return;
    }
    // Not before the server has priced this cart: the window charges the
    // total, and a preview total can be a rupee off the invoice. F4 pressed
    // while the price is on its way (a Disc % just typed) opens it once the
    // price is in, rather than doing nothing.
    const outcome = paymentKeyOutcome(items.length, pricing.isPending);
    setPaymentWaiting(outcome === 'wait');
    if (outcome === 'open') setIsPaymentOpen(true);
  };

  /**
   * The highlight one line up or down. Sitting in a line's not-earliest-expiry
   * reason, the caret follows to the same box on the new line (or leaves it,
   * when that line needs no reason), as Disc % does.
   */
  const moveLine = (step: number) => {
    const next = Math.max(0, Math.min(items.length - 1, selectedRowIndex + step));
    setSelectedRowIndex(next);
    const current = document.activeElement as HTMLElement | null;
    if (current?.id?.startsWith('line-fefo-')) {
      const target = document.getElementById(`line-fefo-${next}`);
      if (target) target.focus();
      else current.blur();
    }
  };

  const runShortcut = (action: PosAction) => {
    switch (action) {
      case 'newBill':
        if (editing && !window.confirm('Discard the changes to this bill?')) return;
        resetBill();
        setActiveTab('POS');
        return;
      case 'products':
        openProducts();
        return;
      case 'customer':
        // From another tab the billing screen is not on screen yet, so the
        // focus waits for it instead of being dropped (it took two presses).
        if (activeTab !== 'POS') {
          setActiveTab('POS');
          pendingFocus.current = 'customer';
        } else {
          focusCustomerLookup();
        }
        return;
      case 'payment':
        if (activeTab === 'POS') openPayment();
        return;
      case 'pendingRx':
        setActiveTab('RX');
        return;
      case 'recent':
        if (activeTab !== 'RECENT') {
          setActiveTab('RECENT');
          pendingFocus.current = 'recent';
        } else {
          focusRecentActivity();
        }
        return;
      case 'heldBills':
        setIsHeldBillsModalOpen(true);
        return;
      case 'salesReturn':
        if (!canBill) {
          toast.error(permissionHelp('take sales returns', currentUser?.role, ['tenant:pharmacy.dispensing:issue']));
          return;
        }
        setReturnSearch('');
        setActiveTab('RETURN');
        return;
      case 'hold':
        if (activeTab === 'POS') void holdBill();
        return;
      case 'reprint':
        void reprintLast();
        return;
      case 'help':
        setIsHelpOpen(true);
        return;
      case 'lineUp':
        moveLine(-1);
        return;
      case 'lineDown':
        moveLine(1);
        return;
      case 'qtyUp':
        updateQty(selectedRowIndex, 1);
        return;
      case 'qtyDown':
        updateQty(selectedRowIndex, -1);
        return;
      case 'firstLine':
        setSelectedRowIndex(0);
        return;
      case 'lastLine':
        setSelectedRowIndex(Math.max(0, items.length - 1));
        return;
      case 'removeLine':
        if (items[selectedRowIndex]) removeItem(selectedRowIndex);
        return;
      case 'editLine':
        if (items[selectedRowIndex]) setQtyLineIndex(selectedRowIndex);
        return;
      case 'lineDiscount':
        if (items[selectedRowIndex]) focusLineDiscount(selectedRowIndex);
        return;
      case 'fefoReason': {
        const reason = document.getElementById(`line-fefo-${selectedRowIndex}`);
        if (reason) {
          reason.focus();
          reason.click();
        }
        return;
      }
      case 'substitutes':
        document.querySelector<HTMLElement>('[data-substitute-swap]:not(:disabled)')?.focus();
        return;
      case 'approval':
        if (policyCap !== null && approvalPercent > policyCap) setIsApprovalOpen(true);
        return;
    }
  };

  /** Puts the caret in a cart line's Disc % box, its text selected so typing replaces it. */
  const focusLineDiscount = (index: number) => {
    const input = document.querySelector<HTMLInputElement>(`[data-line-disc="${index}"]`);
    input?.focus();
    input?.select();
  };

  /**
   * Disc % down the bill without Tab-ing through every row: Ctrl+↓ / Ctrl+↑
   * go to the next / previous line's Disc %, Enter to the next one, and Enter
   * on the last line hands the keyboard back to the cart. Plain ↑↓ still step
   * the number.
   */
  const onLineDiscountKeyDown = (event: React.KeyboardEvent<HTMLInputElement>, index: number) => {
    const withCtrl = event.ctrlKey || event.metaKey;
    const step =
      event.key === 'Enter' || (withCtrl && event.key === 'ArrowDown')
        ? 1
        : withCtrl && event.key === 'ArrowUp'
          ? -1
          : 0;
    if (!step) return;
    event.preventDefault();
    const next = index + step;
    if (next >= 0 && next < items.length) {
      setSelectedRowIndex(next);
      focusLineDiscount(next);
    } else if (event.key === 'Enter') {
      event.currentTarget.blur();
    }
  };

  // The arrow keys move the highlight; the row follows it into view.
  useEffect(() => {
    document.querySelector(`[data-line-row="${selectedRowIndex}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [selectedRowIndex]);

  // The approval window opens on its first field, the approver.
  useEffect(() => {
    if (isApprovalOpen) document.getElementById('approver')?.focus();
  }, [isApprovalOpen]);

  /** Alt+1…5: the same rules as the buttons, said aloud when a mode is not open to this bill. */
  const pickPaymentMode = (mode: PaymentMode) => {
    if (editing) return;
    if (mode === 'Wallet' && !walletBalance) {
      toast.error('The patient has no advance balance.');
      return;
    }
    if (mode === 'Credit' && !dueRule.allowed) {
      toast.error(dueRule.reason);
      return;
    }
    setPaymentMode(mode);
  };

  // One listener for the life of the screen; it always sees the current cart
  // (the old one captured a stale cart, so Ctrl+H could hold an older bill).
  const windowOpen =
    isSearchOpen ||
    isPaymentOpen ||
    isPrintOpen ||
    isHeldBillsModalOpen ||
    isApprovalOpen ||
    isHelpOpen ||
    qtyLineIndex !== null ||
    isEditSaveOpen ||
    addingOutsideDoctor ||
    collecting !== null;
  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    // A hard reload starts a clean bill: the saved one goes now, before the
    // browser reloads, and the key is left to the browser.
    if (isHardReloadKey(event)) {
      try {
        window.sessionStorage.removeItem(POS_DRAFT_STORAGE_KEY);
      } catch {
        // Nothing saved to clear.
      }
      return;
    }
    // An open window owns the keyboard; F-keys there would act on the screen
    // behind it (F1 used to clear the cart from inside the search).
    if (windowOpen) return;
    const inField = isTypingTarget(event.target);
    // Esc in a field hands the keyboard back to the cart (arrows, +/−, Enter),
    // unless the field used it to close its own list.
    if (event.key === 'Escape' && inField && !event.defaultPrevented) {
      (event.target as HTMLElement).blur();
      return;
    }
    // Alt+N / P / R / D: the bill's fields, from anywhere.
    const fieldId = fieldKeyFor(event);
    if (fieldId) {
      if (activeTab !== 'POS') return;
      event.preventDefault();
      const field = document.getElementById(fieldId) as HTMLInputElement | null;
      field?.focus();
      field?.select?.();
      return;
    }
    const modeIndex = paymentModeKey(event);
    if (modeIndex !== null) {
      if (activeTab !== 'POS') return;
      event.preventDefault();
      pickPaymentMode(PAYMENT_MODE_KEYS[modeIndex]);
      return;
    }
    const action = shortcutFor(event, inField, isControlTarget(event.target), isNumberField(event.target));
    if (!action) return;
    // Ctrl+arrows in a line's Disc % were taken by that box (it moves to the
    // next line's Disc % itself).
    if (event.defaultPrevented && (action === 'lineUp' || action === 'lineDown')) return;
    if (
      activeTab !== 'POS' &&
      [
        'lineUp',
        'lineDown',
        'firstLine',
        'lastLine',
        'qtyUp',
        'qtyDown',
        'removeLine',
        'editLine',
        'lineDiscount',
        'fefoReason',
        'substitutes',
        'approval',
      ].includes(action)
    ) {
      return;
    }
    event.preventDefault();
    runShortcut(action);
  });

  useEffect(() => {
    const listener = (event: KeyboardEvent) => onKeyDown(event);
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, []);

  // The F4 that arrived while the cart was being priced (see openPayment),
  // acted on in the render that sees the price.
  if (paymentWaiting && !pricing.isPending) {
    setPaymentWaiting(false);
    if (activeTab === 'POS' && !windowOpen && items.length > 0 && !editing && !lineMissingFefoReason) {
      setIsPaymentOpen(true);
    }
  }

  if (!canBill) {
    return (
      <div className="glass-panel p-8 rounded-2xl border border-border bg-card text-center space-y-2">
        <Lock className="w-10 h-10 mx-auto text-muted-foreground" />
        <h2 className="text-foreground font-bold">Billing is not part of your role</h2>
        <p className="text-xs text-muted-foreground">
          You need the pharmacy dispensing permission to raise bills. Ask your clinic admin.
        </p>
      </div>
    );
  }

  const overCap = policyCap !== null && approvalPercent > policyCap;
  const canCheckout =
    items.length > 0 &&
    !isSubmitting &&
    !mustPickCounter &&
    (editing ? true : !pricing.isPending) &&
    !lineMissingFefoReason;

  const tabButton = (value: CounterTab, label: string, key: string, icon?: React.ReactNode) => (
    <button
      key={value}
      onClick={() => setActiveTab(value)}
      aria-pressed={activeTab === value}
      className={`inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-3 text-xs transition-colors ${
        activeTab === value
          ? value === 'RETURN'
            ? 'bg-rose-600 text-white font-bold shadow-sm'
            : `${POS_NAVY} text-white font-bold shadow-sm`
          : 'bg-slate-100 text-slate-700 font-semibold hover:bg-slate-200'
      }`}
    >
      {icon}
      {label}
      <kbd className="text-[10px] font-normal opacity-70">{key}</kbd>
    </button>
  );

  return (
    <div className="space-y-3 relative">
      {/* Tabs and bill identity */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-2.5 rounded-xl border border-border bg-card">
        <div className="flex items-center gap-2 overflow-x-auto">
          {tabButton(
            'POS',
            'Billing',
            'F1',
            <ShoppingCart className={`w-3.5 h-3.5 ${activeTab === 'POS' ? 'text-emerald-400' : 'text-emerald-600'}`} />,
          )}
          {tabButton('RX', 'Pending Prescriptions', 'F5', <FileText className="w-3.5 h-3.5 text-violet-500" />)}
          {canBill && tabButton('RETURN', 'Sales Return', 'F8')}
          {/* Always shown: today's bills are where reprint, edit, return and
              cancel start, so the counter should not need to know F6. */}
          {tabButton('RECENT', 'Recent activity', 'F6', <History className="w-3.5 h-3.5 text-sky-600" />)}
          <button
            onClick={() => setIsHeldBillsModalOpen(true)}
            aria-keyshortcuts="F7"
            title="Held bills (F7)"
            className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-amber-200 bg-amber-50 px-3 text-xs font-bold text-amber-800 transition-colors hover:bg-amber-100"
          >
            Held Bills
            {heldBills.length > 0 && (
              <span className="px-1.5 py-0.5 text-[10px] leading-none bg-amber-600 text-white rounded-full tabular-nums">
                {heldBills.length}
              </span>
            )}
          </button>
        </div>

        <div className="text-xs font-mono text-slate-600 whitespace-nowrap overflow-x-auto">
          Counter: <strong className="text-slate-900">{activeBranch.name}</strong>
          <span className="mx-1.5 text-slate-400">|</span>
          Series: <strong className="text-indigo-600">{gstProfile.invoicePrefix}</strong>
          <span className="mx-1.5 text-slate-400">|</span>
          Operator: <strong className="text-slate-900">{currentUser?.name}</strong>
        </div>
      </div>

      {/* The server refused to price the cart: said where it is seen, not
          in the small print under the totals. */}
      {activeTab === 'POS' && pricing.error && items.length > 0 && !editing && (
        <Notice tone="danger" icon={ShieldAlert}>
          <span className="font-semibold">The server could not price this bill.</span> {pricing.error}{' '}
          {/billing identity/i.test(pricing.error) && (
            <>
              <Link href="/settings" className="font-bold underline">
                Open Settings → Billing identity
              </Link>
              .{' '}
            </>
          )}
          The totals below are a local preview; checkout prices the bill again.
        </Notice>
      )}

      {identityGaps.length > 0 && (
        <Notice tone="warning">
          Bills from {activeBranch.name} print without a {identityGaps.join(' or ')}, which a pharmacy bill
          must carry.{' '}
          <Link href="/settings" className="font-bold underline">
            Add it under Settings → Billing identity
          </Link>
          .
        </Notice>
      )}

      {mustPickCounter && (
        <div className="p-3.5 rounded-xl border border-warning/35 bg-warning/10 flex flex-wrap items-center justify-between gap-3 text-[13px]">
          <div className="flex items-start gap-2">
            <ShieldAlert className="w-4 h-4 text-warning-emphasis shrink-0 mt-0.5" />
            <span className="text-warning-emphasis">
              A bill belongs to a counter. Pick the pharmacy you are standing at — the consolidated
              view is for reporting, and the server will refuse a sale raised from it.
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {branches
              .filter((branch) => branch.id !== 'ALL')
              .map((branch) => (
                <button
                  key={branch.id}
                  onClick={() => setActiveBranch(branch)}
                  className="inline-flex h-8 items-center rounded-md bg-warning px-3 text-[13px] font-semibold text-warning-foreground shadow-xs transition-all hover:brightness-110"
                >
                  {branch.name}
                </button>
              ))}
          </div>
        </div>
      )}

      {activeTab === 'RECENT' ? (
        <PosRecentActivity
          pharmacyId={activePharmacyId}
          refreshKey={recentKey}
          canEditPaid={canRefund}
          paidEditHelp={paidEditHelp}
          canReturn={canBill}
          canCancel={canRefund}
          onReprint={(sale) => openPrint(sale, null, false)}
          onEdit={(sale) => void startEdit(sale)}
          onReturn={(sale) => {
            setReturnSearch(sale.invoiceNumber || sale.code);
            setActiveTab('RETURN');
          }}
          onCollect={(sale) => setCollecting(sale)}
          onCancel={(sale) => setCancellingSale(sale)}
          onBlocked={(reason) => toast.info(reason)}
        />
      ) : activeTab === 'RETURN' ? (
        <PosSalesReturn key={returnSearch} initialSearch={returnSearch} onDone={refreshRecent} />
      ) : activeTab === 'RX' ? (
        <EMRRxQueue stockByMedicineId={stockByMedicineId} onLoadRxToBill={(rx) => void billPrescription(rx)} />
      ) : (
        <>
          {editing && (
            <div className="p-3.5 rounded-xl border border-primary/30 bg-primary/5 flex flex-wrap items-center justify-between gap-2 text-[13px]">
              <span className="flex items-center gap-2 text-foreground">
                <Pencil className="w-4 h-4 text-primary-emphasis" />
                Editing <strong>{editing.invoiceNumber || editing.code}</strong> (billed{' '}
                {money(editing.totalAmount)} on {formatDateTime(editing.createdAt)}). F4 saves it
                under the same invoice number.
              </span>
              <button
                onClick={() => {
                  resetBill();
                  toast.info('Edit cancelled — the bill is unchanged.');
                }}
                className={smallButtonClass.secondary}
              >
                Cancel edit
              </button>
            </div>
          )}

          {/* Quick status pills: who the bill is for, what it needs, how it is paid */}
          <div className="flex flex-wrap items-center gap-2 text-xs font-bold">
            <span className={`${POS_PILL} bg-emerald-600`}>
              {customer.patientId ? 'Registered patient' : 'Walk-in'}
            </span>
            {hasScheduleH && (
              <span className={`${POS_PILL} bg-rose-600`}>Schedule H + prescriber required</span>
            )}
            <button type="button" onClick={openProducts} className={`${POS_PILL} bg-blue-600 hover:bg-blue-700`}>
              Filter Stock
            </button>
            {!editing && (
              <span className={`${POS_PILL} bg-emerald-700`}>
                Payment mode ({paymentMode})
              </span>
            )}
            {walletBalance !== null && <Chip tone="primary">Advance {money(walletBalance)}</Chip>}
            {loyaltyChip(loyalty) && <Chip tone="info">Loyalty {loyaltyChip(loyalty)}</Chip>}
            {convertAllPrompt(loyalty) && (
              <button
                type="button"
                onClick={() => void convertPoints()}
                disabled={isConvertingPoints}
                className="text-xs font-semibold text-info hover:underline disabled:opacity-60"
              >
                {isConvertingPoints ? 'Converting…' : 'Use points as advance'}
              </button>
            )}
            {linkedRx?.prescriptionId && <Chip tone="info">Against a prescription</Chip>}
            {allergyLine(rxAlerts?.allergies) && (
              <Chip tone="danger">{allergyLine(rxAlerts?.allergies)}</Chip>
            )}
            {pregnancyLine(rxAlerts?.pregnancyStatus) && (
              <Chip tone="warning">{pregnancyLine(rxAlerts?.pregnancyStatus)}</Chip>
            )}
            {policyCap !== null && <Chip tone="warning">Your discount cap {policyCap}%</Chip>}
            {interactions.map((found) => (
              <Chip
                key={`${found.ruleId}:${found.first.medicineId}:${found.second.medicineId}`}
                tone={found.severity === 'Major' ? 'danger' : 'warning'}
              >
                {interactionLine(found)}
              </Chip>
            ))}
            {(customer.patientId || customer.name || customer.phone) && (
              <button
                type="button"
                onClick={() => {
                  setCustomer(EMPTY_CUSTOMER);
                  setIsPatientPicked(false);
                  setRxAlerts(null);
                }}
                className="ml-auto inline-flex h-7 items-center rounded-md border border-border bg-card px-2.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                Clear customer
              </button>
            )}
          </div>

          {/* Customer: mobile first */}
          <div
            className={`p-3 rounded-xl border bg-card text-xs transition-shadow ${
              isCustomerCued ? 'border-primary ring-4 ring-primary/15' : 'border-border'
            }`}
          >
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <div className="relative">
                <label htmlFor="pos-mobile" className={POS_LABEL}>
                  Mobile number (F3)
                </label>
                {/* The list hangs off the box itself, not the column: the row grows
                    with the doctor column's link, and the list used to sit below that. */}
                <div className="relative">
                  <input
                    id="pos-mobile"
                    ref={mobileInputRef}
                    type="tel"
                    inputMode="tel"
                    autoComplete="off"
                    title={canSearchPatients ? undefined : patientSearchHelp}
                    placeholder="10-digit mobile"
                    value={customer.phone}
                    onKeyDown={onPatientFieldKeyDown}
                    onChange={(event) => {
                      setCustomer({ ...customer, phone: phoneDigits(event.target.value), patientId: null });
                      setIsPatientPicked(false);
                    }}
                    className={`${inputClass} font-mono font-bold tabular-nums`}
                  />
                  {patientSearchBy === 'mobile' && patientSuggestions}
                </div>
                {/* The hint under the box until the search has something to say. */}
                {canSearchPatients && !isPatientPicked && mobileTerm.length < 4 && (
                  <p className="mt-1 text-[11px] text-primary-emphasis">
                    Type 4+ digits to find a registered patient
                  </p>
                )}

                {/* Say what the search found, so an unregistered number is not
                    mistaken for a search that does not work. */}
                {canSearchPatients && !isPatientPicked && mobileTerm.length >= 4 && patientMatches.length === 0 && (
                  <p className="mt-1 text-[11px] text-muted-foreground" aria-live="polite">
                    {isSearchingPatients
                      ? 'Searching registered patients…'
                      : canRegisterPatients
                        ? 'No registered patient with this number. Type the name to register them, or bill as a walk-in.'
                        : 'No registered patient with this number — the bill goes to a walk-in.'}
                  </p>
                )}
                {/* A new customer becomes a patient here, so their bills build a
                    history, refills and credit instead of going to a walk-in. */}
                {canSearchPatients &&
                  canRegisterPatients &&
                  !isPatientPicked &&
                  !isSearchingPatients &&
                  patientMatches.length === 0 &&
                  isRegistrableMobile(customer.phone) &&
                  customer.name.trim().length >= 2 && (
                    <button
                      type="button"
                      disabled={isRegistering}
                      onClick={() => void registerCustomer()}
                      className={`${smallButtonClass.secondary} mt-1.5`}
                    >
                      {isRegistering ? 'Registering…' : `Register ${customer.name.trim()} as a patient`}
                    </button>
                  )}
              </div>

              <Field
                id="pos-name"
                label="Customer name"
                hint={customerNameHint({ name: customer.name, isPatientPicked })}
              >
                <div className="relative">
                  <input
                    id="pos-name"
                    type="text"
                    autoComplete="off"
                    placeholder={canSearchPatients ? 'Walk-in, or a patient name / number' : 'Walk-in customer'}
                    value={customer.name}
                    onKeyDown={onPatientFieldKeyDown}
                    onChange={(event) => {
                      setCustomer({ ...customer, name: event.target.value, patientId: null });
                      setIsPatientPicked(false);
                    }}
                    className={`${inputClass} uppercase font-bold placeholder:normal-case placeholder:font-normal`}
                  />
                  {patientSearchBy === 'name' && patientSuggestions}
                </div>
              </Field>

              <Field
                id="pos-doctor"
                label="Prescribing doctor"
                hint={
                  pickedPrescriber ? (
                    `${pickedPrescriber.kind === 'clinic' ? 'Clinic doctor' : 'Outside doctor'}${
                      pickedPrescriber.registrationNo ? ` · Reg. ${pickedPrescriber.registrationNo}` : ' · no reg. no. on file'
                    }`
                  ) : (
                    <button
                      type="button"
                      onClick={() => setAddingOutsideDoctor(true)}
                      className="text-[11px] font-semibold leading-normal text-info hover:underline"
                    >
                      + Add {customer.doctorName.trim() ? `“${customer.doctorName.trim()}”` : 'an outside doctor'}
                    </button>
                  )
                }
              >
                <MasterField
                  id="pos-doctor"
                  placeholder="Dr…"
                  value={customer.doctorName}
                  onChange={(next) => setCustomer({ ...customer, doctorName: next })}
                  options={prescribers.map((doctor) => ({
                    name: doctor.name,
                    description: [
                      doctor.kind === 'clinic' ? 'Clinic doctor' : 'Outside doctor',
                      doctor.registrationNo ? `Reg. ${doctor.registrationNo}` : null,
                      doctor.clinicName ?? null,
                    ]
                      .filter(Boolean)
                      .join(' · '),
                  }))}
                  className={`${inputClass} uppercase font-bold placeholder:normal-case placeholder:font-normal`}
                />
              </Field>

              <Field id="pos-remark" label="Remark">
                <input
                  id="pos-remark"
                  type="text"
                  maxLength={500}
                  placeholder="Optional notes..."
                  value={remark}
                  onChange={(event) => setRemark(event.target.value)}
                  className={inputClass}
                />
              </Field>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
            {/* Left: product search, cart and the summary strip */}
            <div className="lg:col-span-8 xl:col-span-9 space-y-3 min-w-0">
              <div className="bg-card p-3.5 rounded-xl border border-border space-y-3">
              <div className="flex items-stretch gap-2">
                <button
                  type="button"
                  onClick={openProducts}
                  className="relative flex-1 min-w-0 pl-9 pr-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-xs font-mono font-medium text-left text-slate-400 transition-colors hover:border-emerald-500"
                >
                  <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                  <span className="block truncate">
                    Add a product — press F2 for product list, or scan barcode...
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setIsHelpOpen(true)}
                  aria-keyshortcuts="Control+/"
                  title="Keyboard shortcuts (Ctrl+/)"
                  aria-label="Keyboard shortcuts"
                  className="inline-flex shrink-0 items-center rounded-lg border border-slate-300 bg-card px-2.5 text-slate-600 transition-colors hover:bg-slate-100"
                >
                  <Keyboard className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={openProducts}
                  aria-keyshortcuts="F2"
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-blue-600 px-3 py-2 text-xs font-bold text-white shadow-xs transition-colors hover:bg-blue-700"
                >
                  <Plus className="w-4 h-4" /> Add (F2)
                </button>
              </div>

              {/* Cart */}
                <div className="overflow-x-auto min-h-56 max-h-[28rem]">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-emerald-50 text-emerald-900 border-b border-emerald-200 sticky top-0 z-10">
                        <th className="p-2">#</th>
                        <th className="p-2">Item Name</th>
                        <th className="p-2">HSN</th>
                        <th className="p-2">Batch</th>
                        <th className="p-2">Exp</th>
                        <th className="p-2 text-center">Qty</th>
                        <th className="p-2 text-right">MRP</th>
                        <th className="p-2 text-right">Rate</th>
                        <th className="p-2 text-center">Disc %</th>
                        <th className="p-2 text-center">Disc ₹</th>
                        <th className="p-2 text-right">GST %</th>
                        <th className="p-2 text-right">Amount</th>
                        <th className="p-2" aria-label="Remove" />
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 font-medium">
                      {items.length === 0 ? (
                        <tr>
                          <td colSpan={13} className="py-12 text-center text-muted-foreground">
                            <Pill className="w-10 h-10 mx-auto mb-2 text-primary-emphasis" />
                            <div className="font-semibold text-foreground">
                              The bill is empty. Press F2 to add products.
                            </div>
                          </td>
                        </tr>
                      ) : (
                        pricedItems.map((row, index) => {
                          const isSelected = index === selectedRowIndex;
                          // Secondary lines step up to full text colour on the
                          // selected row: muted grey on the brand tint falls
                          // under AA.
                          const quiet = isSelected ? 'text-foreground' : 'text-muted-foreground';
                          const goesNegative = shortfallAfterSale(row.batch.stockQuantity, row.quantity);
                          const lineAllergy = rxAlerts
                            ? allergyFlagLine(
                                flagsForLine(rxAlerts.flagsByMedicine, row.batch.medicineId, substitutedFor[row.key]),
                              )
                            : null;
                          return (
                            <tr
                              key={row.key}
                              data-line-row={index}
                              onClick={() => setSelectedRowIndex(index)}
                              className={`cursor-pointer transition-colors ${
                                isSelected
                                  ? 'bg-primary/10 border-l-4 border-primary text-foreground font-semibold'
                                  : 'hover:bg-muted text-foreground'
                              }`}
                            >
                              <td className={`py-2 px-2 tabular-nums font-bold ${quiet}`}>{index + 1}</td>

                              <td className="p-2">
                                <div className="font-bold text-slate-900 flex items-center gap-1.5 flex-wrap">
                                  {row.batch.medicineName}
                                  {lineAllergy && (
                                    <span className="px-1.5 py-px text-[11px] font-semibold bg-danger/10 text-danger-emphasis rounded-md border border-danger/30">
                                      {lineAllergy}
                                    </span>
                                  )}
                                  {substitutedFor[row.key] && (
                                    <span className="px-1.5 py-px text-[11px] font-semibold bg-info/10 text-info-emphasis rounded-md border border-info/30">
                                      Substitute
                                    </span>
                                  )}
                                </div>
                                <div className={`text-[10px] font-mono font-normal ${isSelected ? 'text-slate-600' : 'text-slate-400'}`}>
                                  Pack {row.batch.packingLabel} &bull; {row.batch.manufacturer}
                                  {row.batch.rackLocation && row.batch.rackLocation !== '—' && (
                                    <> &bull; Rack {row.batch.rackLocation}</>
                                  )}
                                  {row.batch.scheduleCategory !== 'General' && (
                                    <span className="ml-1 bg-rose-100 text-rose-700 px-1 rounded font-bold">
                                      {row.batch.scheduleCategory}
                                    </span>
                                  )}
                                </div>
                              </td>

                              <td className={`p-2 font-mono ${quiet}`}>{row.batch.hsnCode || '—'}</td>

                              <td className="p-2 font-mono font-bold text-slate-800">
                                {row.batch.batchNumber}
                                {(row.batch.skipsSoonerExpiring ?? 0) > 0 && (
                                  <div className="mt-1 max-w-44">
                                    <SelectBox
                                      compact
                                      id={`line-fefo-${index}`}
                                      aria-label={`Why batch ${row.batch.batchNumber} before one expiring sooner`}
                                      title="A batch expiring sooner is on the shelf. Say why this one goes first."
                                      value={fefoReasons[row.key] ?? ''}
                                      onClick={(event) => event.stopPropagation()}
                                      onChange={(value) => {
                                        const reason = value as FefoOverrideReason | '';
                                        setFefoReasons((prev) => {
                                          const next = { ...prev };
                                          if (reason) next[row.key] = reason;
                                          else delete next[row.key];
                                          return next;
                                        });
                                      }}
                                      className={`font-medium ${fefoReasons[row.key] ? '' : 'border-danger!'}`}
                                    >
                                      <option value="">Not earliest expiry — why?</option>
                                      {MANUAL_FEFO_REASONS.map((reason) => (
                                        <option key={reason} value={reason}>
                                          {reason}
                                        </option>
                                      ))}
                                    </SelectBox>
                                  </div>
                                )}
                              </td>
                              <td className={`p-2 font-mono ${quiet}`}>{row.batch.expiryDate}</td>

                              <td className="p-2 text-center">
                                {/* − / + step a pack (or a unit); the figure opens the
                                    quantity window for strips and tablets (Enter on the line). */}
                                <div className="inline-flex items-center gap-1 border border-slate-300 rounded bg-white px-1">
                                  <button
                                    type="button"
                                    aria-label="Decrease quantity"
                                    disabled={row.quantity <= 1}
                                    onClick={(event) => {
                                      event.stopPropagation();
                                      setSelectedRowIndex(index);
                                      updateQty(index, -1);
                                    }}
                                    className="text-slate-500 hover:text-slate-900 font-bold text-sm px-1 disabled:opacity-40"
                                  >
                                    -
                                  </button>
                                  <button
                                    type="button"
                                    data-line-qty={index}
                                    onClick={(event) => {
                                      event.stopPropagation();
                                      setSelectedRowIndex(index);
                                      setQtyLineIndex(index);
                                    }}
                                    title="Change the quantity (Enter)"
                                    className="font-mono text-xs font-bold whitespace-nowrap px-0.5 text-slate-900 hover:underline"
                                  >
                                    {showQty(row.quantity, batchQtyUnits(row.batch))}
                                  </button>
                                  <button
                                    type="button"
                                    aria-label="Increase quantity"
                                    onClick={(event) => {
                                      event.stopPropagation();
                                      setSelectedRowIndex(index);
                                      updateQty(index, 1);
                                    }}
                                    className="text-slate-500 hover:text-slate-900 font-bold text-sm px-1"
                                  >
                                    +
                                  </button>
                                </div>
                                <div
                                  className={`whitespace-nowrap text-[10px] font-mono font-normal mt-0.5 ${
                                    goesNegative > 0 ? 'text-warning-emphasis font-semibold' : 'text-slate-400'
                                  }`}
                                >
                                  {goesNegative > 0
                                    ? `stock goes to −${showQty(goesNegative, batchQtyUnits(row.batch))}`
                                    : `of ${showQty(row.batch.stockQuantity, batchQtyUnits(row.batch))} here`}
                                </div>
                              </td>

                              <td className="p-2 text-right font-mono whitespace-nowrap">
                                {money(row.batch.mrp)}
                              </td>

                              {/* What the line is actually sold at; differs from MRP
                                  when the batch is priced off it. */}
                              <td
                                className={`p-2 text-right font-mono whitespace-nowrap ${
                                  Math.abs(Number(row.unitPrice) - Number(row.batch.mrp)) >= 0.005
                                    ? 'text-warning-emphasis font-semibold'
                                    : ''
                                }`}
                              >
                                {money(row.unitPrice)}
                              </td>

                              <td className="p-2 text-center">
                                <span className="mx-auto block w-16">
                                  <input
                                    type="number"
                                    min={0}
                                    max={100}
                                    value={row.discountPercent || ''}
                                    data-line-disc={index}
                                    onFocus={() => setSelectedRowIndex(index)}
                                    onKeyDown={(event) => onLineDiscountKeyDown(event, index)}
                                    onChange={(event) =>
                                      updateDiscount(index, Number(event.target.value))
                                    }
                                    onClick={(event) => event.stopPropagation()}
                                    aria-label="Line discount percent"
                                    className={`${compactInputClass} text-center tabular-nums font-semibold text-success-emphasis!`}
                                  />
                                </span>
                              </td>

                              <td className="p-2 text-center">
                                <span className="mx-auto block w-20">
                                  <RupeeDiscountInput
                                    amount={lineDiscountAmount(row)}
                                    onFocus={() => setSelectedRowIndex(index)}
                                    onChange={(rupees) =>
                                      updateDiscount(index, discountPercentForAmount(rupees, row.mrpTotal))
                                    }
                                    className={`${compactInputClass} text-center tabular-nums font-semibold text-success-emphasis!`}
                                  />
                                </span>
                              </td>

                              <td className={`p-2 text-right font-mono ${quiet}`}>
                                {row.batch.gstPercent}%
                              </td>

                              <td className="p-2 text-right font-mono font-bold text-slate-900 whitespace-nowrap">
                                {money(row.netAmount)}
                              </td>

                              <td className="p-2 text-center">
                                <button
                                  aria-label="Remove line"
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    removeItem(index);
                                  }}
                                  className="p-1.5 text-danger-emphasis hover:bg-danger/10 rounded-md"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>

                {/* Summary strip */}
                <div className="p-3 bg-teal-800 text-white rounded-xl grid grid-cols-2 sm:grid-cols-5 gap-2 items-center text-xs font-mono tabular-nums">
                  <div>
                    Items / units:{' '}
                    <strong className="text-teal-200">
                      {count(totals.lineCount)} /{' '}
                      {countOf(
                        totals.totalUnits,
                        sharedUnit(items.map((item) => item.batch.salesUnitLabel), 'unit'),
                      )}
                    </strong>
                  </div>
                  <div>
                    Gross: <strong>{money(totals.grossMrpTotal)}</strong>
                  </div>
                  <div>
                    Discount: <strong className="text-teal-200">−{money(totals.discountTotal)}</strong>
                  </div>
                  <div>
                    Taxable: <strong>{money(totals.taxableValue)}</strong>
                  </div>
                  <div className="col-span-2 sm:col-span-1 text-right text-sm font-black text-emerald-300 whitespace-nowrap">
                    Net Payable: {money(totals.netPayableTotal)}
                  </div>
                </div>
                {fefoReasonMissingMessage && (
                  <p className="text-xs leading-snug text-danger-emphasis">{fefoReasonMissingMessage}</p>
                )}
              </div>

                {/* Discount over the cap */}
                {overCap && (
                  <div className="p-3.5 rounded-xl border bg-danger/10 border-danger/35 text-danger-emphasis flex flex-col md:flex-row md:items-center justify-between gap-3 text-[13px]">
                    <div className="flex items-start gap-2 font-semibold">
                      <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />A discount on this bill goes past your{' '}
                      {policyCap}% cap. The bill needs an approver&apos;s PIN.
                    </div>
                    <button
                      onClick={() => setIsApprovalOpen(true)}
                      className="inline-flex h-8 shrink-0 items-center rounded-md bg-danger px-3 text-[13px] font-semibold text-danger-foreground shadow-xs transition-all hover:brightness-110"
                    >
                      {approval ? 'Approval attached — change' : 'Get approval'}
                    </button>
                  </div>
                )}

                {/* What the counter should know about the highlighted line */}
                {activeItem && pricedItems[selectedRowIndex] && (
                  <PosLineInsight item={pricedItems[selectedRowIndex]} patientId={customer.patientId} />
                )}

                {/* Substitutes */}
                {activeItem && substitutes.length > 0 && (
                  <div className="p-3.5 bg-card border border-border rounded-xl shadow-xs flex flex-col lg:flex-row lg:items-center justify-between gap-2 text-[13px]">
                    <div className="flex items-center gap-2">
                      <Sparkles className="w-4 h-4 text-primary-emphasis" />
                      <span className="font-semibold text-foreground">Approved substitutes</span>
                      <span className="text-muted-foreground">({activeItem.batch.saltComposition})</span>
                    </div>

                    <div className="flex items-center gap-2 flex-wrap">
                      {substitutes.map((option) => (
                        <div
                          key={option.medicineId}
                          className="pl-3 pr-1 py-1 rounded-lg flex items-center gap-2 border border-border bg-muted/40 text-xs"
                        >
                          <span className="font-semibold text-foreground">{option.name}</span>
                          <span className="tabular-nums text-success-emphasis font-semibold">
                            {money(option.sellingPrice)}
                          </span>
                          <span className="tabular-nums text-muted-foreground whitespace-nowrap">
                            {showQty(option.stockQty, { unitsPerPack: option.unitsPerPurchaseUnit, packLabel: option.purchaseUnitLabel, unitLabel: option.salesUnitLabel })} left
                          </span>
                          <button
                            data-substitute-swap
                            onClick={() => void swapToSubstitute(option)}
                            disabled={option.stockQty <= 0}
                            className={smallButtonClass.primary}
                          >
                            Swap
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
            </div>

            {/* Right: payment and today's bills */}
            <div className="lg:col-span-4 xl:col-span-3 space-y-3">
              <div className="bg-card p-4 rounded-xl border border-border space-y-3">
                {editing ? (
                  <div className="font-bold text-xs text-slate-700">Saving an edited bill</div>
                ) : (
                  <>
                    <div className="flex items-center justify-between font-bold text-xs text-slate-700">
                      <span>Payment mode</span>
                      <kbd className="text-[10px] font-normal text-slate-400">Alt+1…5</kbd>
                    </div>
                    <div
                      role="group"
                      aria-label="Payment mode"
                      className="grid grid-cols-3 gap-2 text-center text-xs font-bold"
                    >
                      {PAYMENT_MODE_KEYS.map((mode, modeIndex) => {
                        const walletUnavailable = mode === 'Wallet' && !walletBalance;
                        const creditUnavailable = mode === 'Credit' && !dueRule.allowed;
                        const disabled = walletUnavailable || creditUnavailable;
                        return (
                          <button
                            key={mode}
                            disabled={disabled}
                            title={
                              walletUnavailable
                                ? 'The patient has no advance balance'
                                : creditUnavailable && !dueRule.allowed
                                  ? dueRule.reason
                                  : undefined
                            }
                            aria-keyshortcuts={`Alt+${modeIndex + 1}`}
                            aria-pressed={paymentMode === mode}
                            onClick={() => setPaymentMode(mode)}
                            className={`p-2.5 rounded-lg text-xs font-bold transition-colors ${
                              disabled
                                ? 'bg-slate-100 text-slate-400 cursor-not-allowed opacity-60'
                                : paymentMode === mode
                                  ? `${POS_NAVY} text-white shadow-sm`
                                  : 'bg-slate-100 hover:bg-slate-200 text-slate-800'
                            }`}
                          >
                            {mode}
                          </button>
                        );
                      })}
                    </div>
                  </>
                )}

                <label htmlFor="pos-bill-disc" className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-bold text-slate-700">
                    Bill disc % <kbd className="text-[10px] font-normal text-slate-400">Alt+D</kbd>
                  </span>
                  <span className="block w-20">
                    <input
                      id="pos-bill-disc"
                      type="number"
                      min={0}
                      max={100}
                      step="0.01"
                      value={billDiscount || ''}
                      placeholder="0"
                      onChange={(event) =>
                        setBillDiscount(Math.max(0, Math.min(100, Number(event.target.value) || 0)))
                      }
                      onKeyDown={(event) => {
                        if (event.key === 'Enter') event.currentTarget.blur();
                      }}
                      title="Off the whole bill, on top of each line's own Disc %"
                      className={`${compactInputClass} text-center tabular-nums font-semibold text-success-emphasis!`}
                    />
                  </span>
                </label>

                {/* The GST the net payable carries, read down to the figure paid. */}
                <div className="space-y-0.5 border-t border-slate-100 pt-2 text-[11px] font-mono tabular-nums text-slate-500">
                  <TaxRow label="Amount w/o GST" value={money(totals.taxableValue)} />
                  <TaxRow label="+ CGST" value={money(totals.cgstTotal)} />
                  <TaxRow label="+ SGST" value={money(totals.sgstTotal)} />
                  <TaxRow label="Round off" value={money(totals.roundOff)} />
                </div>

                <button
                  onClick={openPayment}
                  disabled={!canCheckout}
                  className="w-full py-3 bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-sm rounded-xl shadow-lg flex items-center justify-center gap-2 transition-colors disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:bg-emerald-600"
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 className="w-5 h-5 animate-spin" /> Saving…
                    </>
                  ) : editing ? (
                    <>
                      <Pencil className="w-5 h-5" /> Save bill {money(totals.netPayableTotal)} (F4)
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="w-5 h-5" /> Checkout {money(totals.netPayableTotal)} (F4)
                    </>
                  )}
                </button>

                {!editing && (
                  <button
                    onClick={() => void holdBill()}
                    disabled={items.length === 0}
                    className="w-full py-2 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-300 font-bold text-xs rounded-lg transition-colors disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    Hold bill (F9)
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => runShortcut('newBill')}
                  disabled={items.length === 0 && !customer.name && !customer.phone && !editing}
                  className="w-full py-1.5 bg-card hover:bg-slate-50 text-slate-600 border border-slate-200 font-semibold text-xs rounded-lg transition-colors disabled:cursor-not-allowed disabled:opacity-50"
                >
                  New bill (F1)
                </button>
              </div>

              <PosRecentActivity
                compact
                pharmacyId={activePharmacyId}
                refreshKey={recentKey}
                canEditPaid={canRefund}
                paidEditHelp={paidEditHelp}
                canReturn={canBill}
                canCancel={canRefund}
                onOpenAll={() => setActiveTab('RECENT')}
                onReprint={(sale) => openPrint(sale, null, false)}
                onEdit={(sale) => void startEdit(sale)}
                onReturn={(sale) => {
                  setReturnSearch(sale.invoiceNumber || sale.code);
                  setActiveTab('RETURN');
                }}
                onCollect={(sale) => setCollecting(sale)}
                onCancel={(sale) => setCancellingSale(sale)}
                onBlocked={(reason) => toast.info(reason)}
              />
            </div>
          </div>
        </>
      )}

      {/* Windows */}
      {isSearchOpen && (
        <PosProductListModal
          key={productListKey}
          onClose={() => setIsSearchOpen(false)}
          onPickMany={(lines) => {
            addBatches(lines);
            setIsSearchOpen(false);
          }}
          pharmacyId={activePharmacyId}
          priceIncludesGst={priceIncludesGst}
          allowNegativeStock={allowNegativeStock}
          catalogue={counterCatalogue}
        />
      )}

      <SplitPaymentModal
        // A fresh window each time it opens, on the mode picked now.
        key={isPaymentOpen ? `open-${paymentMode}` : 'closed'}
        isOpen={isPaymentOpen}
        onClose={() => setIsPaymentOpen(false)}
        netPayableTotal={totals.netPayableTotal}
        plan={tenderPlan(paymentMode, totals.netPayableTotal, walletBalance)}
        customerName={customer.name || 'Walk-in customer'}
        isSubmitting={isSubmitting}
        allowDue={dueRule.allowed}
        onConfirmPayment={(tender) => void completeCheckout(tender)}
      />

      {isEditSaveOpen && editing && (
        <PosEditSaveModal
          sale={editing}
          newTotal={totals.netPayableTotal}
          requireReason={settings?.requireAdjustmentReason !== false}
          canRefund={canRefund}
          refundHelp={refundHelp}
          dueBlock={dueRule.allowed ? null : dueRule.reason}
          isSaving={isSubmitting}
          onClose={() => setIsEditSaveOpen(false)}
          onConfirm={(settlement) => void saveEdit(settlement)}
        />
      )}

      {collecting && (
        <PosCollectDueModal
          sale={collecting}
          onClose={() => setCollecting(null)}
          onDone={() => {
            setCollecting(null);
            refreshRecent();
          }}
        />
      )}

      {cancellingSale && (
        <PosCancelBillModal
          sale={cancellingSale}
          onClose={() => setCancellingSale(null)}
          onCancelled={() => {
            setCancellingSale(null);
            refreshRecent();
          }}
        />
      )}

      {isHelpOpen && <PosShortcutHelp onClose={() => setIsHelpOpen(false)} />}

      {qtyLineIndex !== null && items[qtyLineIndex] && (
        <PosLineQtyModal
          key={items[qtyLineIndex].key}
          line={items[qtyLineIndex]}
          ceiling={lineCeiling(items[qtyLineIndex])}
          onClose={() => setQtyLineIndex(null)}
          onSave={(qty) => {
            const index = qtyLineIndex;
            setQty(index, qty);
            setQtyLineIndex(null);
            // On to the line's discount, the next thing a counter sets.
            requestAnimationFrame(() => focusLineDiscount(index));
          }}
        />
      )}

      {addingOutsideDoctor && (
        <OutsideDoctorForm
          record={null}
          initialName={pickedPrescriber ? '' : customer.doctorName.trim()}
          onClose={() => setAddingOutsideDoctor(false)}
          onSaved={async (saved) => {
            setAddingOutsideDoctor(false);
            await loadPrescribers();
            setCustomer((current) => ({ ...current, doctorName: saved.name }));
          }}
        />
      )}

      <ThermalPrintModal
        isOpen={isPrintOpen}
        onClose={() => {
          setIsPrintOpen(false);
          if (printResetsBill) resetBill();
        }}
        sale={completedSale}
        tenderBreakdown={tenderBreakdown}
      />

      {/* Held bills */}
      {isHeldBillsModalOpen && (
        <div className={OVERLAY_CLASS}>
          <div
            role="dialog"
            aria-label="Held bills"
            className={`${DIALOG_CLASS} max-w-2xl`}
            onKeyDown={(event) => {
              if (event.key === 'Escape') setIsHeldBillsModalOpen(false);
            }}
          >
            <header className="flex items-center justify-between gap-4 border-b border-border px-6 py-4">
              <div className="flex min-w-0 items-center gap-3.5">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-warning/15 text-warning-emphasis ring-1 ring-warning/25">
                  <PauseCircle className="h-5 w-5" />
                </span>
                <div className="min-w-0">
                  <h3 className="truncate text-lg font-semibold leading-tight tracking-tight text-foreground">
                    Held bills
                  </h3>
                  <p className="mt-0.5 text-[13px] leading-snug text-muted-foreground">
                    Bills parked with F9, waiting to be recalled
                  </p>
                </div>
              </div>
              <button
                autoFocus
                onClick={() => setIsHeldBillsModalOpen(false)}
                aria-label="Close"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                <X className="w-5 h-5" />
              </button>
            </header>

            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-5 text-sm">
              {heldBills.length === 0 ? (
                <p className="py-8 text-center text-[13px] text-muted-foreground">Nothing is parked.</p>
              ) : (
                <div className="space-y-2 max-h-80 overflow-y-auto">
                  {heldPage.pageRows.map((bill) => (
                    <div
                      key={bill.id}
                      className="px-4 py-3 bg-card border border-border rounded-xl shadow-xs flex items-center justify-between gap-3 text-[13px]"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-foreground">
                          {bill.code} &bull; {bill.customerName}
                        </div>
                        <div className="text-xs text-muted-foreground tabular-nums">
                          {count(bill.itemCount)} item(s) &bull; {money(bill.totalAmount)} &bull;{' '}
                          {formatDateTime(bill.createdAt)}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          onClick={() => void recallBill(bill)}
                          className={smallButtonClass.primary}
                        >
                          Recall
                        </button>
                        <button
                          onClick={() => void discardHeldBill(bill)}
                          className="inline-flex h-8 items-center justify-center rounded-md border border-border bg-card px-3 text-[13px] font-medium text-danger-emphasis transition-colors hover:bg-danger/10"
                        >
                          Discard
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
              <Pagination
                page={heldPage.page}
                pageSize={heldPage.pageSize}
                total={heldPage.total}
                onPageChange={heldPage.setPage}
                noun="held bills"
                variant="compact"
                hideWhenSinglePage
              />
              {heldBills.length >= HELD_BILL_LIST_CAP && (
                <Notice tone="warning">
                  Showing the latest {count(HELD_BILL_LIST_CAP)} held bills — recall or discard some
                  to see older ones.
                </Notice>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Discount approval */}
      {isApprovalOpen && (
        <div className={OVERLAY_CLASS}>
          <form
            role="dialog"
            aria-label="Discount approval"
            className={`${DIALOG_CLASS} max-w-md`}
            onKeyDown={(event) => {
              if (event.key === 'Escape') setIsApprovalOpen(false);
            }}
            onSubmit={(event) => {
              event.preventDefault();
              if (!approverId || !approvalPin) return;
              setApproval({ userId: approverId, pin: approvalPin, note: approvalNote });
              setIsApprovalOpen(false);
              toast.info('Approval attached to this bill.');
            }}
          >
            <ModalHeader
              title="Discount approval"
              icon={Lock}
              tone="danger"
              onClose={() => setIsApprovalOpen(false)}
            />

            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-5 text-sm">
              <p className="text-foreground">
                A line goes past your {policyCap}% cap. An authorised approver has to be present and
                enter their PIN — the backend checks both before the bill is accepted.
              </p>

              <div>
                <label htmlFor="approver" className={labelTextClass}>
                  Approver
                  <span className="text-danger-emphasis" aria-hidden="true">
                    *
                  </span>
                </label>
                <SelectBox
                  id="approver"
                  searchable
                  value={approverId}
                  onChange={(value) => setApproverId(value)}
                >
                  <option value="">Select…</option>
                  {approvers.map((approver) => (
                    <option key={approver.id} value={approver.id}>
                      {approver.name}
                    </option>
                  ))}
                </SelectBox>
              </div>

              <div>
                <label htmlFor="approval-pin" className={labelTextClass}>
                  Approver PIN
                  <span className="text-danger-emphasis" aria-hidden="true">
                    *
                  </span>
                </label>
                <span className="relative block">
                  <KeyRound className="pointer-events-none w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                  <input
                    id="approval-pin"
                    type="password"
                    value={approvalPin}
                    onChange={(event) => setApprovalPin(event.target.value)}
                    className={`${inputClass} pl-9 text-center font-semibold tabular-nums tracking-widest`}
                  />
                </span>
              </div>

              <div>
                <label htmlFor="approval-note" className={labelTextClass}>
                  Reason
                </label>
                <input
                  id="approval-note"
                  type="text"
                  value={approvalNote}
                  onChange={(event) => setApprovalNote(event.target.value)}
                  placeholder="Why the extra discount was allowed"
                  className={inputClass}
                />
              </div>
            </div>

            <ModalFooter>
              <button
                type="button"
                onClick={() => {
                  setIsApprovalOpen(false);
                  setApproval(null);
                  setApprovalPin('');
                }}
                className={buttonClass.secondary}
              >
                Cancel
              </button>
              <button type="submit" disabled={!approverId || !approvalPin} className={buttonClass.primary}>
                Attach approval (Enter)
              </button>
            </ModalFooter>
          </form>
        </div>
      )}
    </div>
  );
}

function Field({
  id,
  label,
  hint,
  children,
}: {
  id: string;
  label: string;
  /** A quiet line under the field: what was picked, or what to do next. */
  hint?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div>
      <label htmlFor={id} className={POS_LABEL}>
        {label}
      </label>
      {children}
      {hint && <div className="mt-1 text-[11px] text-muted-foreground">{hint}</div>}
    </div>
  );
}

function Chip({
  tone,
  children,
}: {
  tone: 'success' | 'muted' | 'primary' | 'info' | 'warning' | 'danger';
  children: React.ReactNode;
}) {
  const tones = {
    success: 'bg-success/10 text-success-emphasis border-success/30',
    muted: 'bg-muted text-foreground border-border',
    primary: 'bg-primary/10 text-primary-emphasis border-primary/30',
    info: 'bg-info/10 text-info-emphasis border-info/30',
    warning: 'bg-warning/15 text-warning-emphasis border-warning/35',
    danger: 'bg-danger/10 text-danger-emphasis border-danger/30',
  };
  return (
    <span className={`inline-flex h-6 items-center px-2.5 rounded-full text-xs font-medium border tabular-nums ${tones[tone]}`}>
      {children}
    </span>
  );
}

function TaxRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-2">
      <span>{label}</span>
      <span className="font-semibold text-slate-700">{value}</span>
    </div>
  );
}

export { FEFO_OVERRIDE_REASONS };

/**
 * A line discount typed in rupees. While it has the cursor it keeps what was
 * typed ("12." on the way to "12.50"); otherwise it shows the rupees the
 * line's percentage works out to.
 */
function RupeeDiscountInput({
  amount,
  onChange,
  onFocus,
  className,
}: {
  amount: number;
  onChange: (rupees: number) => void;
  onFocus: () => void;
  className: string;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <input
      type="number"
      min={0}
      step="0.01"
      value={draft ?? (amount ? String(amount) : '')}
      onFocus={() => {
        setDraft(amount ? String(amount) : '');
        onFocus();
      }}
      onBlur={() => setDraft(null)}
      onChange={(event) => {
        setDraft(event.target.value);
        onChange(Number(event.target.value) || 0);
      }}
      onClick={(event) => event.stopPropagation()}
      aria-label="Line discount in rupees"
      className={className}
    />
  );
}
