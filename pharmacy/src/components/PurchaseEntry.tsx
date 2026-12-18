'use client';

import React, { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import {
  AlertTriangle,
  Loader2,
  Lock,
  Pill,
  Plus,
  RotateCcw,
  Search,
  ShoppingBag,
  Trash2,
  Truck,
} from 'lucide-react';
import { useRBAC } from '@/lib/rbacStore';
import { useToast } from '@/lib/toast';
import {
  inventoryApi,
  Medicine,
  MedicineBatch,
  purchaseApi,
  recentSupplierPurchases,
  returnsApi,
  Supplier,
  SupplierPurchaseEntry,
} from '@/lib/pharmacyApi';
import {
  count,
  countOf,
  formatDate,
  getQuantityDisplay,
  money,
  sharedUnit,
  showPackQty,
  showQty,
  todayIso,
  unitWord,
  type QtyUnits,
} from '@/lib/format';
import {
  clampPercent,
  landedUnitPrice,
  lineFigures,
  packRate,
  formatExpiryTyping,
  parseExpiryInput,
  purchaseTotals,
  round2,
  zeroRateNames,
  zeroRateWarning,
} from '@/lib/purchaseEntry';
import { useLoadEffect } from '@/lib/useLoadEffect';
import {
  ReceivingLocationSelect,
  hasReceivingChoice,
  receivingTarget,
  useReceivingLocations,
} from '@/app/(app)/purchase/orders/purchaseParts';
import { usePageState } from '@/lib/usePagination';
import Pagination from '@/components/Pagination';
import { Select } from '@/components/ui/Select';
import { ReturnFromBillModal, type ReturnPick } from '@/components/ReturnFromBillModal';
import SupplierModal from '@/components/SupplierModal';
import PurchaseItemInsight from '@/components/PurchaseItemInsight';
import { PurchaseReturnsRegister, type EditableReturn } from '@/components/PurchaseReturnsRegister';
import { purchaseDocsApi, type GoodsReceiptRow } from '@/lib/api/purchaseApi';
import { describeBatchWarnings } from '@/lib/purchaseDocs';
import {
  Modal,
  SelectBox,
  buttonClass,
  compactInputClass,
  inputClass,
  QtyUnit,
} from '@/components/ui/form';

/** Which screen is on: the menu links `/purchase` and `/purchase?tab=RETURN`. */
type Tab = 'PURCHASE' | 'RETURN';

const RETURN_REASONS = [
  'Damaged',
  'Expired',
  'Near Expiry',
  'Rate Mismatch',
  'Wrong Item',
  'Other',
] as const;

interface ReceiptLine {
  key: string;
  medicineId: string;
  medicineName: string;
  packSize: string;
  hsnCode: string;
  purchaseUnitLabel: string;
  salesUnitLabel: string;
  unitsPerPurchaseUnit: number;
  batchNo: string;
  /** As typed - `03/27` or a full date; parsed with `parseExpiryInput`. */
  expiryText: string;
  qty: number;
  freeQty: number;
  /** PTR per purchase unit, as printed on the bill. */
  rate: number;
  /** Trade discount, the bill's DIS% (Marg's DIS1%). */
  discountPercent: number;
  /** Scheme discount, the bill's SCH% / SCM% (Marg's VDIS%). */
  schemePercent: number;
  mrp: number;
  gstPercent: number;
}

interface ReturnLine {
  key: string;
  medicineId: string;
  medicineName: string;
  packSize: string;
  /** What the return quantity counts: loose units off the batch, e.g. "Tablet". */
  salesUnitLabel: string;
  /** The pack it was bought in, for showing the quantity as the bill had it. */
  purchaseUnitLabel: string;
  unitsPerPurchaseUnit: number;
  hsnCode: string;
  gstPercent: number;
  batchId: string;
  batchNo: string;
  qty: number;
  unitPrice: number;
  available: number;
  /** Every batch of the item with stock to send back, for picking another. */
  choices: MedicineBatch[];
}

/** Pack, units per pack and HSN, the second line under an item in the grid. */
function packLine(line: {
  packSize: string;
  hsnCode: string;
  unitsPerPurchaseUnit?: number;
  purchaseUnitLabel?: string;
  salesUnitLabel?: string;
}): string {
  const parts: string[] = [];
  if (line.packSize) parts.push(line.packSize);
  if ((line.unitsPerPurchaseUnit ?? 1) > 1) {
    // "10 tablets per strip", not a bare "10 per strip".
    parts.push(`${countOf(line.unitsPerPurchaseUnit, line.salesUnitLabel)} per ${unitWord(line.purchaseUnitLabel, 1) || 'pack'}`);
  }
  if (line.hsnCode) parts.push(`HSN ${line.hsnCode}`);
  return parts.join(' • ');
}

/** A line's pack and loose unit, for showing its quantities. */
function lineUnits(line: {
  unitsPerPurchaseUnit?: unknown;
  purchaseUnitLabel?: string | null;
  salesUnitLabel?: string | null;
}): QtyUnits {
  return { unitsPerPack: line.unitsPerPurchaseUnit, packLabel: line.purchaseUnitLabel, unitLabel: line.salesUnitLabel };
}

/**
 * A grid cell: the shared compact field with tighter padding. Per-cell widths
 * carry `!`, since Tailwind orders same-property utilities by name and the
 * shared `w-full` would otherwise win over `w-24`.
 */
const CELL = `${compactInputClass} px-2! font-mono tabular-nums`;

/*
 * The purchase screen's own look (client reference). Sizes sit on the
 * elements themselves: the global `button` and `th` rules would otherwise
 * override what a parent sets, and `!` is how a header beats the `th` rule.
 */
const PURCHASE_TAB = 'px-3 py-1.5 rounded-lg text-xs leading-normal flex items-center gap-1 transition-colors';
const PURCHASE_TAB_ON = 'bg-blue-600 text-white font-bold';
const PURCHASE_TAB_OFF = 'bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold';
const PURCHASE_LABEL = 'block mb-1 text-[10px] font-bold uppercase text-slate-600';
const GRID_TH = 'py-2 px-2 text-[10px]! uppercase! font-mono! font-bold!';
const LEDGER_TH = 'p-1 text-[10px]! uppercase! font-mono! font-bold!';
/** Bills and orders in the side ledger. */
const LEDGER_ROWS = 12;


/**
 * Goods inward, and goods going back.
 *
 * A receipt entered here creates the batch: batch number, expiry and MRP are
 * captured at the moment the pack is in someone's hand, which is the only
 * moment they are reliably known. Scheme quantity is recorded separately from
 * paid quantity, so the shelf count goes up without the landed cost being
 * spread over stock nobody paid for.
 *
 * The purchase grid is laid out like the supplier's bill (Marg-style) and is
 * driven from the keyboard: Enter walks the row, F2 adds an item, F10 saves.
 */
export default function PurchaseEntry() {
  const { activePharmacyId, hasAccess } = useRBAC();
  // Where the purchase is put: a godown, or a pharmacy that buys for itself.
  // Defaults to the pharmacy in use when stock may be put there.
  const receivingLocations = useReceivingLocations();
  const [receiveInto, setReceiveInto] = useState<string | null>(null);
  const receiveIntoValue = receiveInto ?? receivingLocations.defaultValue;
  const toast = useToast();
  const canPurchase = hasAccess('CAN_EDIT_PURCHASE_PTR');

  // The screen follows the address, so the menu lights the right entry and a
  // bookmark or the back button returns to the same one.
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const tab: Tab = searchParams.get('tab') === 'RETURN' ? 'RETURN' : 'PURCHASE';

  const [suppliers, setSuppliers] = useState<Array<{ id: string; name: string }>>([]);
  const [supplierId, setSupplierId] = useState('');
  const [invoiceNo, setInvoiceNo] = useState('');
  const [receivedDate, setReceivedDate] = useState(todayIso());
  const [notes, setNotes] = useState('');
  // The bill's cash discount (Kaavil's "C.Disc 10%"), after the line discounts.
  const [cashPercent, setCashPercent] = useState(0);

  const [lines, setLines] = useState<ReceiptLine[]>([]);
  const [returnLines, setReturnLines] = useState<ReturnLine[]>([]);
  // The bill the goods came on: a delivery (GRN) of this supplier, picked from
  // a list, which opens its lines to choose what goes back.
  const [supplierReceipts, setSupplierReceipts] = useState<GoodsReceiptRow[]>([]);
  const [returnReceiptId, setReturnReceiptId] = useState('');
  const [pickingReceiptId, setPickingReceiptId] = useState<string | null>(null);
  // Purchase Return opens on its register of debit notes; the form is one
  // click away, and saving a return comes back to the register with it on top.
  const [isReturnFormOpen, setIsReturnFormOpen] = useState(false);
  const [raisedReturnId, setRaisedReturnId] = useState<string | null>(null);
  const [returnReason, setReturnReason] =
    useState<(typeof RETURN_REASONS)[number]>('Expired');
  // The line just added, whose first cell takes the cursor.
  const [focusKey, setFocusKey] = useState<string | null>(null);
  /** The line whose item history shows beside the grid: the one last added or worked on. */
  const [insightKey, setInsightKey] = useState<string | null>(null);

  const [isPickerOpen, setIsPickerOpen] = useState(false);
  // Asking whether lines keyed against one supplier go with the switch.
  const [isChangeAsk, setIsChangeAsk] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [supplierDetail, setSupplierDetail] = useState<Supplier | null>(null);
  const [ledger, setLedger] = useState<SupplierPurchaseEntry[]>([]);
  // The supplier picked while lines are on the bill, held until the switch is confirmed.
  const [pendingSupplierId, setPendingSupplierId] = useState('');
  const [isSupplierFormOpen, setIsSupplierFormOpen] = useState(false);
  const canAddSupplier = hasAccess('CAN_MANAGE_STOCK');
  // The header's date and time; null until mounted, so server and client agree.
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    const tick = () => setNow(new Date());
    tick();
    const handle = window.setInterval(tick, 1000);
    return () => window.clearInterval(handle);
  }, []);

  const showTab = (next: Tab) => {
    const params = new URLSearchParams(searchParams.toString());
    if (next === 'RETURN') params.set('tab', 'RETURN');
    else params.delete('tab');
    const query = params.toString();
    // The other grid remounts; its last-added row must not grab the cursor again.
    setFocusKey(null);
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
  };

  const loadSuppliers = useCallback(async () => {
    if (!canPurchase) return;
    setSuppliers(await purchaseApi.supplierOptions());
  }, [canPurchase]);

  useLoadEffect(loadSuppliers, [loadSuppliers]);

  // Our own running number for the purchase (the GRN), as against the
  // supplier's invoice number. Shown before saving; fixed when it is saved.
  const [entryNo, setEntryNo] = useState<string | null>(null);
  // The series can run per branch and per financial year, so the number
  // depends on where and when the stock is received.
  const loadEntryNo = useCallback(async () => {
    if (!canPurchase) return;
    const next = await purchaseApi.nextEntryNo({
      ...(receivedDate ? { receiptDate: receivedDate } : {}),
      ...receivingTarget(receiveIntoValue),
    });
    setEntryNo(next?.code ?? null);
  }, [canPurchase, receivedDate, receiveIntoValue]);
  useLoadEffect(loadEntryNo, [loadEntryNo]);

  // Picking a distributor pulls their outstanding position alongside the entry
  // form: the person keying an invoice is the one who should see what is owed.
  const loadSupplierPosition = useCallback(async () => {
    if (!supplierId) {
      setSupplierDetail(null);
      setLedger([]);
      return;
    }
    const [detail, history] = await Promise.all([
      purchaseApi.getSupplier(supplierId).catch(() => null),
      purchaseApi.supplierPurchaseHistory(supplierId),
    ]);
    setSupplierDetail(detail);
    // Every order and bill, newest first. The card counts and dates from
    // these: the supplier's own totalOrders/lastOrderDate are never updated.
    setLedger(recentSupplierPurchases(history, Number.POSITIVE_INFINITY));
  }, [supplierId]);

  useLoadEffect(loadSupplierPosition, [loadSupplierPosition]);

  const totals = useMemo(() => purchaseTotals(lines, cashPercent), [lines, cashPercent]);

  // A debit note reverses the input tax along with the goods, so the footer
  // shows both; the rate is the batch's booked cost, with no discount on top.
  const returnTotals = useMemo(
    () =>
      purchaseTotals(
        returnLines.map((line) => ({
          qty: line.qty,
          rate: line.unitPrice,
          discountPercent: 0,
          gstPercent: line.gstPercent,
        })),
      ),
    [returnLines],
  );

  const addReceiptLine = (medicine: Medicine) => {
    const unitsPerPurchaseUnit = Math.max(1, Math.trunc(Number(medicine.unitsPerPurchaseUnit)) || 1);
    const key = `${medicine.id}-${Date.now()}`;
    setLines((prev) => [
      ...prev,
      {
        key,
        medicineId: medicine.id,
        medicineName: medicine.name,
        packSize: medicine.packSize || medicine.salesUnitLabel || '',
        hsnCode: medicine.hsnCode || '',
        purchaseUnitLabel: medicine.purchaseUnitLabel || '',
        salesUnitLabel: medicine.salesUnitLabel || '',
        unitsPerPurchaseUnit,
        batchNo: '',
        expiryText: '',
        qty: 1,
        freeQty: 0,
        // The master keeps cost per single unit; the bill is per pack.
        rate: packRate(medicine.purchasePrice, unitsPerPurchaseUnit),
        discountPercent: 0,
        schemePercent: 0,
        // Per pack, as printed on the strip; the item master keeps it per unit.
        mrp: round2((medicine.mrp ?? 0) * unitsPerPurchaseUnit),
        gstPercent: medicine.gstPercent ?? 0,
      },
    ]);
    setFocusKey(key);
    setInsightKey(key);
    setIsPickerOpen(false);
  };

  const loadSupplierReceipts = useCallback(async () => {
    if (tab !== 'RETURN' || !supplierId) {
      setSupplierReceipts([]);
      return;
    }
    try {
      const register = await purchaseDocsApi.listGoodsReceipts({ supplierId, limit: 200 });
      setSupplierReceipts(register.rows);
    } catch {
      setSupplierReceipts([]);
    }
  }, [tab, supplierId]);
  useLoadEffect(loadSupplierReceipts, [loadSupplierReceipts]);

  const receiptOptions = useMemo(
    () =>
      supplierReceipts.map((row) => ({
        value: row.id,
        label: `${row.supplierInvoiceNo?.trim() || row.code} · ${formatDate(row.supplierInvoiceDate ?? row.receiptDate)}`,
        hint: `${row.code} · ${money(row.totalValue)}`,
      })),
    [supplierReceipts],
  );

  const pickReturnBill = (receiptId: string) => {
    setReturnReceiptId(receiptId);
    const row = supplierReceipts.find((candidate) => candidate.id === receiptId);
    setInvoiceNo(row ? row.supplierInvoiceNo?.trim() || row.code : '');
    if (receiptId) setPickingReceiptId(receiptId);
  };

  const addReturnPicks = (picks: ReturnPick[]) => {
    setReturnLines((prev) => [
      ...prev,
      ...picks.map(({ medicine, batch, choices, qty, unitPrice }) => ({
        key: `${batch.id}-${Date.now()}`,
        medicineId: medicine.id,
        medicineName: medicine.name,
        packSize: medicine.packSize || medicine.salesUnitLabel || '',
        salesUnitLabel: medicine.salesUnitLabel || '',
        purchaseUnitLabel: medicine.purchaseUnitLabel || '',
        unitsPerPurchaseUnit: Math.max(1, Math.trunc(Number(medicine.unitsPerPurchaseUnit)) || 1),
        hsnCode: medicine.hsnCode || '',
        gstPercent: medicine.gstPercent ?? 0,
        batchId: batch.id,
        batchNo: batch.batchNo,
        qty,
        unitPrice: unitPrice ?? batch.purchasePrice ?? 0,
        available: Number(batch.availableQty),
        choices,
      })),
    ]);
    setPickingReceiptId(null);
  };

  // Edit a debit note: the old one is cancelled (stock back, voucher
  // reversed) and the form opens with its supplier, bill, reason and lines,
  // to change and save as a new debit note.
  const startEditReturn = async (note: EditableReturn) => {
    setReturnLines([]);
    setSupplierId(note.supplierId);
    setInvoiceNo(note.supplierInvoiceNo ?? '');
    setReturnReceiptId('');
    if (RETURN_REASONS.includes(note.reason as (typeof RETURN_REASONS)[number])) {
      setReturnReason(note.reason as (typeof RETURN_REASONS)[number]);
    }
    setNotes(note.notes ?? '');
    setRaisedReturnId(null);
    setIsReturnFormOpen(true);
    const picks: ReturnPick[] = [];
    for (const item of note.items) {
      // The batch's whole stock, as the server checks it: the cancelled
      // note's goods went back to wherever the batch sits, not necessarily
      // this counter, and must come out again at the same quantity.
      const [medicine, batches] = await Promise.all([
        inventoryApi.getMedicine(item.medicineId).catch(() => null),
        inventoryApi.listBatches(item.medicineId),
      ]);
      const batch = batches.find((candidate) => candidate.id === item.batchId);
      if (!medicine || !batch) continue;
      picks.push({
        medicine,
        batch,
        choices: batches.filter((candidate) => Number(candidate.availableQty) > 0),
        qty: Math.min(item.qty, Math.max(1, Number(batch.availableQty))),
        unitPrice: item.unitPrice,
      });
    }
    if (picks.length) addReturnPicks(picks);
    if (picks.length < note.items.length) {
      toast.error('Some lines could not be loaded; add them again with Add item (F2).');
    }
  };

  const addReturnLine = async (medicine: Medicine) => {
    const batches = await inventoryApi.listBatches(medicine.id, {
      ...(activePharmacyId ? { pharmacyId: activePharmacyId } : {}),
    });
    // Only batches with stock here: the first row of the full list could be
    // an emptied or written-off batch, and the return was refused as
    // "only 0 on hand". Expired ones stay, since that is what most returns are.
    const choices = batches.filter((candidate) => Number(candidate.availableQty) > 0);
    const batch: MedicineBatch | undefined = choices[0];
    if (!batch) {
      toast.error(`${medicine.name} has no batch on hand to return.`);
      return;
    }
    const key = `${batch.id}-${Date.now()}`;
    setReturnLines((prev) => [
      ...prev,
      {
        key,
        medicineId: medicine.id,
        medicineName: medicine.name,
        packSize: medicine.packSize || medicine.salesUnitLabel || '',
        salesUnitLabel: medicine.salesUnitLabel || '',
        purchaseUnitLabel: medicine.purchaseUnitLabel || '',
        unitsPerPurchaseUnit: Math.max(1, Math.trunc(Number(medicine.unitsPerPurchaseUnit)) || 1),
        hsnCode: medicine.hsnCode || '',
        gstPercent: medicine.gstPercent ?? 0,
        batchId: batch.id,
        batchNo: batch.batchNo,
        qty: 1,
        unitPrice: batch.purchasePrice ?? 0,
        available: Number(batch.availableQty),
        choices,
      },
    ]);
    setFocusKey(key);
    setIsPickerOpen(false);
  };

  const updateLine = <K extends keyof ReceiptLine>(key: string, field: K, value: ReceiptLine[K]) => {
    setLines((prev) => prev.map((line) => (line.key === key ? { ...line, [field]: value } : line)));
  };

  const postReceipt = async () => {
    if (lines.length === 0) {
      toast.error('Add at least one line.');
      return;
    }
    const empty = lines.find((line) => line.qty + line.freeQty <= 0);
    if (empty) {
      toast.error(`${empty.medicineName} needs a quantity or a free quantity.`);
      return;
    }
    const incomplete = lines.find(
      (line) => !line.batchNo.trim() || !parseExpiryInput(line.expiryText),
    );
    if (incomplete) {
      toast.error(
        `${incomplete.medicineName} is missing a batch number or a valid expiry (MM/YY).`,
      );
      return;
    }
    // A no-cost user's rate is prefilled as 0: never book it without a yes.
    const zeroRateNote = zeroRateWarning(
      zeroRateNames(lines, (line) => landedUnitPrice(line.rate, line.discountPercent, line.schemePercent, cashPercent)),
    );
    if (zeroRateNote && !window.confirm(zeroRateNote)) {
      return;
    }

    setIsSaving(true);
    const done = await toast.run(
      () =>
        purchaseApi.directReceipt({
          supplierId: supplierId || undefined,
          supplierInvoiceNo: invoiceNo.trim() || undefined,
          // A cleared date is left out (the API takes today); sent as '' it
          // failed the date check and refused the whole receipt.
          receivedDate: receivedDate || undefined,
          notes: notes.trim() || undefined,
          ...receivingTarget(receiveIntoValue),
          ...(cashPercent > 0 ? { cashDiscountPercent: cashPercent } : {}),
          // Exactly the fields DirectReceiptLineDto declares: the API refuses
          // any other. Every discount is folded into the unit price - the
          // batch is booked at what was paid - and the bill's own rate and
          // discounts go along so the GRN reads like the bill.
          items: lines.map((line) => ({
            medicineId: line.medicineId,
            batchNo: line.batchNo.trim(),
            expiryDate: parseExpiryInput(line.expiryText) ?? '',
            qty: line.qty,
            freeQty: line.freeQty || 0,
            unitPrice: landedUnitPrice(line.rate, line.discountPercent, line.schemePercent, cashPercent),
            // Keyed per pack; the batch keeps MRP per loose unit.
            mrp: line.mrp ? round2(line.mrp / line.unitsPerPurchaseUnit) : undefined,
            // The amount as the bill prints it: the rate above is held to
            // paise, and 20 x 285.66 would miss Essen's 5,713.22 by 2 paise.
            amount: lineFigures(line, cashPercent).taxable,
            billRate: line.rate,
            discountPercent: line.discountPercent,
            schemePercent: line.schemePercent,
          })),
        }),
      {
        // With a supplier the API writes a numbered GRN in the same transaction.
        success: (result) =>
          result?.goodsReceiptCode
            ? `Stock received on ${result.goodsReceiptCode}; batches opened.`
            : 'Stock received and batches opened.',
        failure: 'The receipt was refused.',
      },
    );
    setIsSaving(false);

    // The stock is booked; this only says a batch's details moved.
    const changedBatches = describeBatchWarnings(done);
    if (changedBatches) toast.error(changedBatches);

    if (done) {
      setLines([]);
      setInvoiceNo('');
      setNotes('');
      setCashPercent(0);
      void loadEntryNo();
    }
  };

  const postReturn = async () => {
    if (!supplierId) {
      toast.error('Pick the distributor the stock is going back to.');
      return;
    }
    if (returnLines.length === 0) {
      toast.error('Add at least one line.');
      return;
    }

    setIsSaving(true);
    const done = await toast.run(
      () =>
        returnsApi.createPurchaseReturn({
          supplierId,
          reason: returnReason,
          supplierInvoiceNo: invoiceNo.trim() || undefined,
          purchaseOrderId:
            supplierReceipts.find((row) => row.id === returnReceiptId)?.purchaseOrderId ?? undefined,
          notes: notes.trim() || undefined,
          items: returnLines.map((line) => ({
            batchId: line.batchId,
            qty: line.qty,
            unitPrice: line.unitPrice || undefined,
          })),
        }),
      {
        success: (result) => {
          const noteNumber = (result as { noteNumber?: string } | null)?.noteNumber;
          return noteNumber ? `${noteNumber} raised.` : 'Purchase return raised.';
        },
        failure: 'The return was refused.',
      },
    );
    setIsSaving(false);

    if (done) {
      setReturnLines([]);
      setInvoiceNo('');
      setReturnReceiptId('');
      setNotes('');
      setRaisedReturnId((done as { id?: string }).id ?? null);
      setIsReturnFormOpen(false);
    }
  };

  // "Purchase entry" from the item list: /purchase?medicine=<id> opens with
  // that item on the bill and its preferred supplier picked. The link is
  // cleared once read, so a refresh or Back does not add it a second time.
  const preloadId = tab === 'PURCHASE' ? searchParams.get('medicine') : null;
  const handledPreload = useRef<string | null>(null);
  const preloadItem = useEffectEvent((medicine: Medicine) => {
    if (medicine.supplierId) setSupplierId((current) => current || medicine.supplierId || '');
    addReceiptLine(medicine);
  });
  useEffect(() => {
    if (!canPurchase || !preloadId || handledPreload.current === preloadId) return;
    handledPreload.current = preloadId;
    router.replace(pathname, { scroll: false });
    inventoryApi
      .getMedicine(preloadId)
      .then((medicine) => preloadItem(medicine))
      .catch(() => toast.error('That item could not be loaded. Add it with Add item (F2).'));
  }, [canPurchase, preloadId, router, pathname, toast]);

  // F2 / Insert add an item on either screen, as at the billing counter. F10
  // saves the purchase only: a return sends stock out, and that stays a click.
  const onShortcut = useEffectEvent((event: KeyboardEvent) => {
    if (!canPurchase || isPickerOpen || isChangeAsk || isSupplierFormOpen || !supplierId) return;
    if (event.key === 'F2' || event.key === 'Insert') {
      event.preventDefault();
      setIsPickerOpen(true);
    } else if (event.key === 'F10' && tab === 'PURCHASE') {
      // Also keeps the browser's own F10 (the menu bar) away.
      event.preventDefault();
      if (!isSaving) void postReceipt();
    }
  });

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => onShortcut(event);
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // Enter moves to the next cell, row by row, the way a bill is keyed; past
  // the last cell of the last row it asks for the next item. Cells are found
  // in the order they sit on screen, so a row without a batch choice simply
  // has one cell fewer.
  const onGridKeyDown = (event: React.KeyboardEvent<HTMLElement>) => {
    if (event.key !== 'Enter') return;
    const target = event.target as HTMLElement;
    if (!target.hasAttribute('data-grid-cell')) return;
    event.preventDefault();
    const cells = Array.from(
      event.currentTarget.querySelectorAll<HTMLInputElement | HTMLSelectElement>('[data-grid-cell]'),
    );
    const next = cells[cells.indexOf(target as HTMLInputElement) + 1];
    if (next) {
      next.focus();
      if (next instanceof HTMLInputElement) next.select();
    } else {
      setIsPickerOpen(true);
    }
  };

  // Back to the supplier list, with or without the lines already keyed: they
  // were taken off one supplier's bill and rarely belong on the next one's.
  const changeSupplier = (clearLines: boolean) => {
    if (clearLines) {
      if (tab === 'PURCHASE') setLines([]);
      else setReturnLines([]);
    }
    setSupplierId(pendingSupplierId);
    setPendingSupplierId('');
    setReturnReceiptId('');
    setInvoiceNo('');
    setIsChangeAsk(false);
  };

  // Picking another supplier with lines on the bill asks first.
  const pickSupplier = (next: string) => {
    if (next === supplierId) return;
    setPendingSupplierId(next);
    if ((tab === 'PURCHASE' ? lines.length : returnLines.length) > 0) {
      setIsChangeAsk(true);
      return;
    }
    setSupplierId(next);
    setPendingSupplierId('');
    setReturnReceiptId('');
    setInvoiceNo('');
  };

  if (!canPurchase) {
    return (
      <div className="glass-panel p-8 rounded-2xl border border-border bg-card text-center space-y-2">
        <Lock className="w-10 h-10 mx-auto text-muted-foreground" />
        <h2 className="text-foreground font-bold">Purchase entry is not part of your role</h2>
        <p className="text-xs text-muted-foreground">
          The inventory purchase permission is needed to record goods inward.
        </p>
      </div>
    );
  }

  const isPurchase = tab === 'PURCHASE';
  const insightLine = lines.find((line) => line.key === insightKey) ?? null;
  const supplierName =
    suppliers.find((supplier) => supplier.id === supplierId)?.name ?? supplierDetail?.name ?? '…';

  // Purchase / Purchase Return / Debit Note: the return form and the debit
  // note register are the two faces of the RETURN screen.
  const header = (
    <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2 bg-card p-2.5 rounded-xl border border-border">
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          aria-pressed={isPurchase}
          onClick={() => !isPurchase && showTab('PURCHASE')}
          className={`${PURCHASE_TAB} ${isPurchase ? PURCHASE_TAB_ON : PURCHASE_TAB_OFF}`}
        >
          <ShoppingBag className="w-3.5 h-3.5" /> Purchase
        </button>
        <button
          type="button"
          aria-pressed={!isPurchase && isReturnFormOpen}
          onClick={() => {
            if (isPurchase) showTab('RETURN');
            setIsReturnFormOpen(true);
          }}
          className={`${PURCHASE_TAB} ${!isPurchase && isReturnFormOpen ? PURCHASE_TAB_ON : PURCHASE_TAB_OFF}`}
        >
          <RotateCcw className="w-3.5 h-3.5" /> Purchase Return
        </button>
        <button
          type="button"
          aria-pressed={!isPurchase && !isReturnFormOpen}
          onClick={() => {
            if (isPurchase) showTab('RETURN');
            setIsReturnFormOpen(false);
          }}
          className={`${PURCHASE_TAB} ${!isPurchase && !isReturnFormOpen ? PURCHASE_TAB_ON : PURCHASE_TAB_OFF}`}
        >
          Debit Note
        </button>
      </div>
      <div className="text-xs font-mono tabular-nums text-slate-600" suppressHydrationWarning>
        Date : <strong>{now ? clockDate(now) : '--'}</strong> | Time :{' '}
        <strong>{now ? now.toLocaleTimeString('en-GB', { hour12: false }) : '--'}</strong>
      </div>
    </div>
  );

  if (!isPurchase && !isReturnFormOpen) {
    return (
      <div className="space-y-3">
        {header}
        <PurchaseReturnsRegister
          highlightId={raisedReturnId}
          onNew={() => {
            setRaisedReturnId(null);
            setIsReturnFormOpen(true);
          }}
          onEdit={(note) => void startEditReturn(note)}
        />
      </div>
    );
  }
  // Purchase quantities are in packs: one word when every line shares it.
  const purchaseUnit = sharedUnit(lines.map((line) => line.purchaseUnitLabel), 'pack');
  const today = todayIso();

  return (
    <div className="space-y-3 select-none">
      {header}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Left: the bill as printed, then its lines and levies */}
        <div className="lg:col-span-9 min-w-0 bg-card p-4 rounded-xl border border-border space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div>
              <label htmlFor="purchase-supplier" className={PURCHASE_LABEL}>
                Supplier name *
              </label>
              <SelectBox
                id="purchase-supplier"
                value={supplierId}
                onChange={pickSupplier}
                aria-label="Supplier"
                className="font-bold uppercase"
              >
                <option value="">Select supplier…</option>
                {suppliers.map((supplier) => (
                  <option key={supplier.id} value={supplier.id}>
                    {supplier.name}
                  </option>
                ))}
              </SelectBox>
              {canAddSupplier && (
                <button
                  type="button"
                  onClick={() => setIsSupplierFormOpen(true)}
                  className="mt-1 inline-flex items-center gap-0.5 text-[11px] font-semibold leading-normal text-info hover:underline"
                >
                  <Plus className="w-3 h-3" /> Add supplier
                </button>
              )}
            </div>

            {isPurchase ? (
              <>
                <div>
                  <label htmlFor="purchase-entry-no" className={PURCHASE_LABEL}>
                    Entry no.
                  </label>
                  <input
                    id="purchase-entry-no"
                    readOnly
                    tabIndex={-1}
                    value={entryNo ?? ''}
                    placeholder="Given on save"
                    title={
                      supplierId
                        ? 'Our own number for this purchase. It is fixed when the purchase is saved.'
                        : 'Pick a supplier: a purchase gets its entry number when saved against a supplier.'
                    }
                    className={`${inputClass} cursor-default bg-muted/50 font-mono font-bold tabular-nums text-primary-emphasis`}
                  />
                </div>
                <div>
                  <label htmlFor="purchase-bill-date" className={PURCHASE_LABEL}>
                    Invoice date
                  </label>
                  <input
                    id="purchase-bill-date"
                    type="date"
                    value={receivedDate}
                    onChange={(event) => setReceivedDate(event.target.value)}
                    className={`${inputClass} font-mono tabular-nums`}
                  />
                </div>
                <div>
                  <label htmlFor="purchase-invoice-no" className={PURCHASE_LABEL}>
                    Invoice no.
                  </label>
                  <input
                    id="purchase-invoice-no"
                    value={invoiceNo}
                    onChange={(event) => setInvoiceNo(event.target.value)}
                    placeholder="e.g. INV-88213"
                    className={`${inputClass} font-mono font-bold tabular-nums`}
                  />
                </div>
                {hasReceivingChoice(receivingLocations) && (
                  <div>
                    <span className={PURCHASE_LABEL}>Receive into</span>
                    <ReceivingLocationSelect
                      value={receiveIntoValue}
                      onChange={setReceiveInto}
                      locations={receivingLocations}
                    />
                  </div>
                )}
              </>
            ) : (
              <>
                <div>
                  <span className={PURCHASE_LABEL}>Original bill</span>
                  <Select
                    value={returnReceiptId}
                    onChange={pickReturnBill}
                    options={receiptOptions}
                    placeholder={receiptOptions.length ? 'Search bill no. or GRN…' : 'No bills on record'}
                    searchPlaceholder="Bill no., GRN or date…"
                    disabled={receiptOptions.length === 0}
                    aria-label="Original bill"
                  />
                </div>
                <div>
                  <label htmlFor="purchase-return-reason" className={PURCHASE_LABEL}>
                    Reason
                  </label>
                  <SelectBox
                    id="purchase-return-reason"
                    value={returnReason}
                    onChange={(value) => setReturnReason(value as (typeof RETURN_REASONS)[number])}
                    className="text-warning-emphasis font-semibold"
                  >
                    {RETURN_REASONS.map((reason) => (
                      <option key={reason} value={reason}>
                        {reason}
                      </option>
                    ))}
                  </SelectBox>
                </div>
              </>
            )}

            <div>
              <label htmlFor="purchase-notes" className={PURCHASE_LABEL}>
                Remarks
              </label>
              <input
                id="purchase-notes"
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
                placeholder="Optional notes..."
                className={inputClass}
              />
            </div>
          </div>

          {!supplierId ? (
            <div className="flex flex-col items-center border-t border-border py-10 text-center">
              <Truck className="w-8 h-8 text-muted-foreground" />
              <p className="mt-2 text-xs text-muted-foreground">
                Pick the distributor on the bill to start {isPurchase ? 'the entry' : 'the return'}.
              </p>
            </div>
          ) : (
          <>
          <div className="flex items-center justify-between gap-2 border-t border-border pt-2">
            <span className="text-[11px] text-muted-foreground">
              {isPurchase
                ? 'Enter moves to the next cell, F2 adds an item, F10 saves.'
                : 'Batches going back to the distributor, raised as a debit note.'}
            </span>
            <button
              type="button"
              onClick={() => setIsPickerOpen(true)}
              className="shrink-0 px-4 py-2 bg-[#0B1F3A] hover:bg-slate-800 text-white font-bold text-xs leading-normal rounded-lg shadow-xs flex items-center gap-1.5"
            >
              <Plus className="w-4 h-4 text-emerald-400" /> Add item (F2)
            </button>
          </div>

          <div className="overflow-hidden rounded-lg border border-border">
            <div className="overflow-x-auto max-h-[28rem]">
              {isPurchase ? (
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-100 text-slate-600 border-b border-border sticky top-0 z-10 whitespace-nowrap">
                      <th className={`${GRID_TH} text-center w-8`}>Sr</th>
                      <th className={`${GRID_TH}`}>Item</th>
                      <th className={`${GRID_TH}`}>Batch</th>
                      <th className={`${GRID_TH} text-right`}>MRP</th>
                      <th className={`${GRID_TH}`}>Expiry</th>
                      <th className={`${GRID_TH} text-center`}>Qty</th>
                      <th className={`${GRID_TH} text-center`}>Free</th>
                      <th className={`${GRID_TH} text-center`}>Net qty</th>
                      <th className={`${GRID_TH} text-right`}>Rate (PTR)</th>
                      <th className={`${GRID_TH} text-center`}>Dis %</th>
                      <th className={`${GRID_TH} text-center`}>Sch %</th>
                      <th className={`${GRID_TH} text-center`}>GST %</th>
                      <th className={`${GRID_TH} text-right whitespace-nowrap`}>Amount w/o GST</th>
                      <th className={`${GRID_TH} text-right whitespace-nowrap`}>Amount w/ GST</th>
                      <th className={`${GRID_TH} text-center`}>
                        <span className="sr-only">Remove</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border" onKeyDown={onGridKeyDown}>
                    {lines.length === 0 ? null : (
                      lines.map((line, index) => {
                        const expiry = parseExpiryInput(line.expiryText);
                        const expiryInvalid = line.expiryText.trim() !== '' && !expiry;
                        const figures = lineFigures(line, cashPercent);
                        const perPack = line.unitsPerPurchaseUnit > 1;
                        return (
                          <tr
                            key={line.key}
                            onFocusCapture={() => setInsightKey(line.key)}
                            onClick={() => setInsightKey(line.key)}
                            className={`text-foreground hover:bg-muted align-top ${
                              line.key === insightKey ? 'bg-primary/5' : ''
                            }`}
                          >
                            <td className="py-2 px-2 text-center tabular-nums text-muted-foreground">
                              {index + 1}
                            </td>
                            <td className="py-2 px-2 min-w-40">
                              <div className="font-bold text-foreground">{line.medicineName}</div>
                              <div className="text-[11px] text-muted-foreground tabular-nums">
                                {packLine(line) || '—'}
                              </div>
                            </td>
                            <td className="py-2 px-2">
                              <input
                                data-grid-cell
                                autoFocus={line.key === focusKey}
                                value={line.batchNo}
                                onChange={(event) =>
                                  updateLine(line.key, 'batchNo', event.target.value)
                                }
                                aria-label={`Batch number for ${line.medicineName}`}
                                className={`${CELL} w-24! text-primary-emphasis font-semibold`}
                              />
                            </td>
                            <td className="py-2 px-2 text-right">
                              <input
                                data-grid-cell
                                type="number"
                                min={0}
                                step="0.01"
                                value={line.mrp}
                                onChange={(event) =>
                                  updateLine(line.key, 'mrp', Math.max(0, Number(event.target.value) || 0))
                                }
                                aria-label={`MRP for ${line.medicineName}`}
                                className={`${CELL} w-20! text-right text-primary-emphasis font-semibold`}
                              />
                              {/* As printed on the pack; what one loose unit
                                  sells for at the counter underneath. */}
                              {perPack && (
                                <div className="text-[11px] mt-0.5 text-muted-foreground whitespace-nowrap">
                                  per {line.purchaseUnitLabel || 'pack'}
                                  {line.mrp > 0 &&
                                    ` • ${money(line.mrp / line.unitsPerPurchaseUnit)}/${(line.salesUnitLabel || 'unit').toLowerCase()}`}
                                </div>
                              )}
                            </td>
                            <td className="py-2 px-2">
                              <input
                                data-grid-cell
                                value={line.expiryText}
                                onChange={(event) =>
                                  updateLine(
                                    line.key,
                                    'expiryText',
                                    formatExpiryTyping(event.target.value, line.expiryText),
                                  )
                                }
                                placeholder="MM/YY"
                                aria-label={`Expiry for ${line.medicineName}, month and year`}
                                aria-invalid={expiryInvalid || undefined}
                                className={`${CELL} w-20! ${
                                  expiryInvalid ? 'border-danger focus:border-danger! focus:ring-danger/20!' : ''
                                }`}
                              />
                              {/* What the typed expiry was read as, so 02/27 is
                                  seen to mean February 2027 before it is saved. */}
                              {expiry && (
                                <div
                                  className={`text-[11px] mt-0.5 tabular-nums ${
                                    expiry < today ? 'text-danger-emphasis font-bold' : 'text-muted-foreground'
                                  }`}
                                >
                                  {expiry < today ? 'Expired ' : ''}
                                  {formatDate(expiry)}
                                </div>
                              )}
                              {expiryInvalid && (
                                <div className="text-[11px] mt-0.5 text-danger-emphasis">MM/YY</div>
                              )}
                            </td>
                            <td className="py-2 px-2 text-center">
                              <QtyUnit unit={line.purchaseUnitLabel} qty={line.qty}>
                                  <input
                                  data-grid-cell
                                  type="number"
                                  min={0}
                                  step={1}
                                  value={line.qty}
                                  // Whole packs: the API takes integers and refused 2.5.
                                  // 0 is a free-only line ("0+4"), with the free quantity set.
                                  onChange={(event) =>
                                    updateLine(
                                      line.key,
                                      'qty',
                                      Math.max(0, Math.trunc(Number(event.target.value)) || 0),
                                    )
                                  }
                                  aria-label={`Paid quantity for ${line.medicineName}`}
                                  className={`${CELL} w-14! text-center font-semibold`}
                                />
                              </QtyUnit>
                            </td>
                            <td className="py-2 px-2 text-center">
                              <QtyUnit unit={line.purchaseUnitLabel} qty={line.freeQty}>
                                  <input
                                  data-grid-cell
                                  type="number"
                                  min={0}
                                  step={1}
                                  value={line.freeQty}
                                  onChange={(event) =>
                                    updateLine(
                                      line.key,
                                      'freeQty',
                                      Math.max(0, Math.trunc(Number(event.target.value)) || 0),
                                    )
                                  }
                                  aria-label={`Scheme quantity for ${line.medicineName}`}
                                  className={`${CELL} w-12! text-center font-semibold text-success-emphasis border-success/60`}
                                />
                              </QtyUnit>
                            </td>
                            <td className="py-2 px-2 text-center tabular-nums whitespace-nowrap">
                              <div className="font-semibold">
                                {showPackQty(line.qty + line.freeQty, lineUnits(line))}
                              </div>
                              {perPack && getQuantityDisplay() !== 'loose' && (
                                <div className="text-[11px] mt-0.5 text-muted-foreground">
                                  {showPackQty(line.qty + line.freeQty, lineUnits(line), 'loose')}
                                </div>
                              )}
                            </td>
                            <td className="py-2 px-2 text-right">
                              <input
                                data-grid-cell
                                type="number"
                                min={0}
                                step="0.01"
                                value={line.rate}
                                onChange={(event) =>
                                  updateLine(line.key, 'rate', Math.max(0, Number(event.target.value) || 0))
                                }
                                aria-label={`Purchase rate for ${line.medicineName}`}
                                className={`${CELL} w-20! text-right`}
                              />
                              {perPack && (
                                <div className="text-[11px] mt-0.5 text-muted-foreground">
                                  per {line.purchaseUnitLabel || 'pack'}
                                </div>
                              )}
                            </td>
                            <td className="py-2 px-2 text-center">
                              <PercentCell
                                value={line.discountPercent}
                                onChange={(value) => updateLine(line.key, 'discountPercent', value)}
                                label={`Discount percent for ${line.medicineName}`}
                              />
                            </td>
                            <td className="py-2 px-2 text-center">
                              <PercentCell
                                value={line.schemePercent}
                                onChange={(value) => updateLine(line.key, 'schemePercent', value)}
                                label={`Scheme percent for ${line.medicineName}`}
                              />
                            </td>
                            <td className="py-2 px-2 text-center tabular-nums text-muted-foreground">
                              {line.gstPercent}%
                            </td>
                            <td className="py-2 px-2 text-right tabular-nums">
                              {money(figures.taxable)}
                            </td>
                            <td className="py-2 px-2 text-right tabular-nums font-bold text-primary-emphasis">
                              {money(figures.taxable + figures.gst)}
                            </td>
                            <td className="py-2 px-2 text-center">
                              <button
                                aria-label={`Remove ${line.medicineName}`}
                                onClick={() =>
                                  setLines((prev) => prev.filter((row) => row.key !== line.key))
                                }
                                className="p-1 text-danger-emphasis hover:bg-danger/20 rounded-sm"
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
              ) : (
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-100 text-slate-600 border-b border-border sticky top-0 z-10 whitespace-nowrap">
                      <th className={`${GRID_TH} text-center w-8`}>Sr</th>
                      <th className={`${GRID_TH}`}>Item</th>
                      <th className={`${GRID_TH}`}>Batch</th>
                      <th className={`${GRID_TH} text-center`}>On hand</th>
                      <th className={`${GRID_TH} text-center`}>Return qty</th>
                      <th className={`${GRID_TH} text-right`}>Rate</th>
                      <th className={`${GRID_TH} text-center`}>GST %</th>
                      <th className={`${GRID_TH} text-right`}>Value</th>
                      <th className={`${GRID_TH} text-center`}>
                        <span className="sr-only">Remove</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border" onKeyDown={onGridKeyDown}>
                    {returnLines.length === 0 ? null : (
                      returnLines.map((line, index) => (
                        <tr key={line.key} className="text-foreground hover:bg-muted align-top">
                          <td className="py-2 px-2 text-center tabular-nums text-muted-foreground">
                            {index + 1}
                          </td>
                          <td className="py-2 px-2 min-w-40">
                            <div className="font-bold text-foreground">{line.medicineName}</div>
                            <div className="text-[11px] text-muted-foreground tabular-nums">
                              {packLine(line) || '—'}
                            </div>
                          </td>
                          <td className="py-2 px-2 tabular-nums text-primary-emphasis">
                            {line.choices.length > 1 ? (
                              <SelectBox
                                compact
                                data-grid-cell
                                value={line.batchId}
                                onChange={(value) => {
                                  const picked = line.choices.find(
                                    (candidate) => candidate.id === value,
                                  );
                                  if (!picked) return;
                                  setReturnLines((prev) =>
                                    prev.map((row) =>
                                      row.key === line.key
                                        ? {
                                            ...row,
                                            batchId: picked.id,
                                            batchNo: picked.batchNo,
                                            unitPrice: picked.purchasePrice ?? 0,
                                            available: Number(picked.availableQty),
                                            qty: Math.min(row.qty, Number(picked.availableQty)),
                                          }
                                        : row,
                                    ),
                                  );
                                }}
                                aria-label={`Batch to return for ${line.medicineName}`}
                                className="w-auto! pl-2! tabular-nums text-primary-emphasis"
                              >
                                {line.choices.map((candidate) => (
                                  <option key={candidate.id} value={candidate.id}>
                                    {candidate.batchNo} (exp {formatDate(candidate.expiryDate)})
                                  </option>
                                ))}
                              </SelectBox>
                            ) : (
                              <span className="font-bold">{line.batchNo}</span>
                            )}
                          </td>
                          <td className="py-2 px-2 text-center tabular-nums whitespace-nowrap">
                            {showQty(line.available, lineUnits(line))}
                          </td>
                          <td className="py-2 px-2 text-center">
                            <QtyUnit unit={line.salesUnitLabel} qty={line.qty}>
                                <input
                                data-grid-cell
                                autoFocus={line.key === focusKey}
                                type="number"
                                min={1}
                                max={line.available}
                                value={line.qty}
                                onChange={(event) =>
                                  setReturnLines((prev) =>
                                    prev.map((row) =>
                                      row.key === line.key
                                        ? {
                                            ...row,
                                            qty: Math.max(
                                              1,
                                              Math.min(row.available, Number(event.target.value) || 1),
                                            ),
                                          }
                                        : row,
                                    ),
                                  )
                                }
                                aria-label={`Return quantity for ${line.medicineName}`}
                                className={`${CELL} w-16! text-center font-semibold text-danger-emphasis!`}
                              />
                            </QtyUnit>
                            {/* Returned loose, off the batch; in packs as the bill had it. */}
                            {line.unitsPerPurchaseUnit > 1 && line.purchaseUnitLabel && line.qty >= line.unitsPerPurchaseUnit && getQuantityDisplay() !== 'loose' && (
                              <div className="text-[11px] mt-0.5 text-muted-foreground whitespace-nowrap">
                                = {showQty(line.qty, lineUnits(line))}
                              </div>
                            )}
                          </td>
                          <td className="py-2 px-2 text-right tabular-nums">{money(line.unitPrice)}</td>
                          <td className="py-2 px-2 text-center tabular-nums text-muted-foreground">
                            {line.gstPercent}%
                          </td>
                          <td className="py-2 px-2 text-right tabular-nums font-bold text-primary-emphasis">
                            {money(line.unitPrice * line.qty)}
                          </td>
                          <td className="py-2 px-2 text-center">
                            <button
                              aria-label={`Remove ${line.medicineName}`}
                              onClick={() =>
                                setReturnLines((prev) => prev.filter((row) => row.key !== line.key))
                              }
                              className="p-1 text-danger-emphasis hover:bg-danger/20 rounded-sm"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              )}
            </div>
            {(isPurchase ? lines.length : returnLines.length) === 0 && (
              <p className="py-8 text-center text-[11px] text-muted-foreground">
                Nothing added yet. F2 works from anywhere on the page.
              </p>
            )}
          </div>

          {/* Bill levies: the breakdown on the left, the figure that has to
              match the printed bill on the right. */}
          <div className="p-3 bg-slate-50 border border-border rounded-xl grid grid-cols-1 md:grid-cols-2 gap-4 text-xs font-mono tabular-nums">
            {isPurchase ? (
              <>
                <div className="space-y-1">
                  <div className="font-extrabold text-slate-700 border-b border-border pb-1">BILL LEVIES</div>
                  <LevyRow
                    label="LINES / QTY:"
                    value={`${count(totals.lines)} / ${countOf(totals.units, purchaseUnit)}`}
                  />
                  <LevyRow label="FREE:" value={countOf(totals.freeUnits, purchaseUnit)} tone="text-emerald-600" />
                  <div className="flex items-center justify-between gap-2">
                    <label htmlFor="purchase-cash-discount">CASH DISC %:</label>
                    <span className="flex items-center gap-1.5">
                      {totals.cash > 0 && (
                        <strong className="text-emerald-600 whitespace-nowrap">− {money(totals.cash)}</strong>
                      )}
                      <PercentCell
                        id="purchase-cash-discount"
                        value={cashPercent}
                        onChange={setCashPercent}
                        label="Cash discount percent on the whole bill"
                      />
                    </span>
                  </div>
                  <LevyRow label="GST:" value={`+ ${money(totals.gst)}`} tone="text-amber-700" />
                  <LevyRow
                    label="ROUND OFF:"
                    value={`${totals.roundOff < 0 ? '−' : '+'} ${money(Math.abs(totals.roundOff))}`}
                  />
                </div>
                <div className="space-y-1">
                  <LevyRow label="VALUE OF GOODS:" value={money(totals.gross)} />
                  <LevyRow label="SCHEME:" value={`− ${money(totals.scheme)}`} tone="text-emerald-600" />
                  <LevyRow label="DISCOUNT:" value={`− ${money(totals.discount)}`} tone="text-emerald-600" />
                  <LevyRow label="TAXABLE:" value={money(totals.taxable)} />
                  <LevyRow label="BILL VALUE:" value={money(totals.net)} />
                  <div className="flex items-baseline justify-between gap-2 border-t border-slate-300 pt-1 text-lg font-black text-slate-900">
                    <span>NET AMOUNT:</span>
                    <span className="text-blue-700">{money(totals.payable)}</span>
                  </div>
                </div>
              </>
            ) : (
              <>
                <div className="space-y-1">
                  <div className="font-extrabold text-slate-700 border-b border-border pb-1">DEBIT NOTE</div>
                  <LevyRow
                    label="LINES / QTY:"
                    value={`${count(returnTotals.lines)} / ${countOf(
                      returnTotals.units,
                      sharedUnit(returnLines.map((line) => line.salesUnitLabel), 'unit'),
                    )}`}
                  />
                  <LevyRow label="REASON:" value={returnReason} />
                </div>
                <div className="space-y-1">
                  <LevyRow label="GOODS VALUE:" value={money(returnTotals.taxable)} />
                  <LevyRow label="GST:" value={money(returnTotals.gst)} tone="text-amber-700" />
                  <div className="flex items-baseline justify-between gap-2 border-t border-slate-300 pt-1 text-lg font-black text-slate-900">
                    <span>DEBIT NOTE TOTAL:</span>
                    <span className="text-rose-600">{money(returnTotals.net)}</span>
                  </div>
                </div>
              </>
            )}
          </div>

          <div className="flex justify-end gap-2">
            <button
              onClick={() => (isPurchase ? void postReceipt() : void postReturn())}
              disabled={isSaving}
              className={buttonClass.primary}
            >
              {isSaving && <Loader2 className="w-4 h-4 animate-spin" />}
              {isPurchase ? 'Save purchase (F10)' : 'Raise purchase return'}
            </button>
          </div>
          </>
          )}
        </div>

        {/* Right: who the bill is from, and what has passed between us */}
        <div className="lg:col-span-3 space-y-3 text-xs">
          {isPurchase && insightLine && (
            <PurchaseItemInsight
              key={insightLine.medicineId}
              medicineId={insightLine.medicineId}
              keyedRate={insightLine.rate}
            />
          )}
          <div className="bg-card p-3.5 rounded-xl border border-border space-y-2">
            <div className="font-extrabold text-slate-900 border-b border-border pb-1 uppercase">Supplier details</div>
            {!supplierId ? (
              <p className="text-[11px] text-muted-foreground">Pick a supplier to see their terms and ledger.</p>
            ) : (
              <>
                <div className="font-bold text-blue-700 text-sm uppercase break-words">{supplierName}</div>
                <div className="space-y-1 font-mono text-[11px] text-slate-600">
                  <div>
                    Phone : <SupplierValue value={supplierDetail?.phone} />
                  </div>
                  <div>
                    GSTIN : <SupplierValue value={supplierDetail?.gstin} />
                  </div>
                  <div>
                    Drug licence : <SupplierValue value={supplierDetail?.drugLicense} />
                  </div>
                  <div className="pt-1 border-t border-slate-100">
                    Terms : <SupplierValue value={supplierDetail?.paymentTerms} />
                  </div>
                  <div>
                    Credit days : <SupplierValue value={supplierDetail?.creditDays} /> &bull; Limit :{' '}
                    <SupplierValue
                      value={
                        supplierDetail?.creditLimit != null && supplierDetail.creditLimit !== ''
                          ? money(Number(supplierDetail.creditLimit))
                          : null
                      }
                    />
                  </div>
                  <div>
                    Last purchased : <SupplierValue value={ledger[0] ? formatDate(ledger[0].date) : null} />
                  </div>
                </div>
              </>
            )}
          </div>

          {supplierId && (
            <div className="bg-card p-3.5 rounded-xl border border-border space-y-2">
              <div className="font-extrabold text-slate-900 border-b border-border pb-1 uppercase">
                Supplier ledger (last {LEDGER_ROWS})
              </div>
              {ledger.length === 0 ? (
                <p className="text-[11px] text-muted-foreground">No orders or bills from this supplier yet.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left font-mono text-[10px] tabular-nums">
                    <thead className="bg-slate-100">
                      <tr>
                        <th className={LEDGER_TH}>Bill no.</th>
                        <th className={LEDGER_TH}>Date</th>
                        <th className={`${LEDGER_TH} text-right`}>Amount</th>
                        <th className={`${LEDGER_TH} text-right`}>Days</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 font-medium">
                      {ledger.slice(0, LEDGER_ROWS).map((entry) => (
                        <tr key={`${entry.kind}-${entry.id}`}>
                          <td className="p-1 truncate max-w-24" title={`${entry.kind} ${entry.label}`}>
                            {entry.label}
                          </td>
                          <td className="p-1 whitespace-nowrap">{formatDate(entry.date)}</td>
                          <td className="p-1 text-right font-bold">{money(entry.totalAmount)}</td>
                          <td className="p-1 text-right text-emerald-600">
                            {now ? daysSince(entry.date, now) : '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {isSupplierFormOpen && (
        <SupplierModal
          supplier={null}
          onClose={() => setIsSupplierFormOpen(false)}
          onSaved={(saved) => {
            setIsSupplierFormOpen(false);
            void loadSuppliers().then(() => pickSupplier(saved.id));
          }}
        />
      )}

      {isChangeAsk && (
        <Modal
          title="Change supplier?"
          description={`${count(isPurchase ? lines.length : returnLines.length)} item(s) are already added.`}
          icon={AlertTriangle}
          tone="warning"
          size="sm"
          onClose={() => setIsChangeAsk(false)}
          footer={
            <>
              <button type="button" onClick={() => setIsChangeAsk(false)} className={buttonClass.secondary}>
                Cancel
              </button>
              <button type="button" onClick={() => changeSupplier(false)} className={buttonClass.secondary}>
                Keep items
              </button>
              <button type="button" onClick={() => changeSupplier(true)} className={buttonClass.primary}>
                Clear items
              </button>
            </>
          }
        >
          Should the medicines already added be cleared, or kept for the new supplier&apos;s bill?
        </Modal>
      )}

      {isPickerOpen && (
        <MedicinePicker
          pharmacyId={activePharmacyId}
          onClose={() => setIsPickerOpen(false)}
          onPick={(medicine) =>
            isPurchase ? addReceiptLine(medicine) : void addReturnLine(medicine)
          }
        />
      )}

      {pickingReceiptId && (
        <ReturnFromBillModal
          receiptId={pickingReceiptId}
          pharmacyId={activePharmacyId}
          existingBatchIds={new Set(returnLines.map((line) => line.batchId))}
          onClose={() => setPickingReceiptId(null)}
          onPick={addReturnPicks}
        />
      )}
    </div>
  );
}

/** A percent box for the bill's discounts: 0-100, two decimals. */
function PercentCell({
  value,
  onChange,
  label,
  id,
}: {
  value: number;
  onChange: (value: number) => void;
  label: string;
  id?: string;
}) {
  return (
    <input
      id={id}
      data-grid-cell={id ? undefined : true}
      type="number"
      min={0}
      max={100}
      step="0.01"
      value={value}
      onChange={(event) => onChange(clampPercent(Number(event.target.value)))}
      aria-label={label}
      className={`${CELL} w-16! text-center`}
    />
  );
}

/** DD-MM-YYYY, as the header's clock reads. */
function clockDate(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${pad(date.getDate())}-${pad(date.getMonth() + 1)}-${date.getFullYear()}`;
}

/** Whole days from a document's date to now. */
function daysSince(iso: string, now: Date): string {
  const at = new Date(iso).getTime();
  if (Number.isNaN(at)) return '—';
  return String(Math.max(0, Math.floor((now.getTime() - at) / 86_400_000)));
}

/** A supplier fact in the side card; an unknown one shows a dash. */
function SupplierValue({ value }: { value: string | number | null | undefined }) {
  return (
    <span className="font-semibold text-slate-800">
      {value === null || value === undefined || value === '' ? '--' : value}
    </span>
  );
}

/** One line of the bill levies box. */
function LevyRow({ label, value, tone = '' }: { label: string; value: string; tone?: string }) {
  return (
    <div className={`flex items-baseline justify-between gap-2 ${tone}`}>
      <span>{label}</span>
      <strong className="whitespace-nowrap">{value}</strong>
    </div>
  );
}

/** Formulary rows per page in the purchase picker. */
const PICKER_PAGE_SIZE = 20;

function MedicinePicker({
  pharmacyId,
  onPick,
  onClose,
}: {
  pharmacyId?: string;
  onPick: (medicine: Medicine) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState('');
  const [rows, setRows] = useState<Medicine[]>([]);
  // The search the rows on screen answer; Enter may only pick from those.
  const [rowsFor, setRowsFor] = useState<string | null>(null);
  const [total, setTotal] = useState(0);
  const [isLoading, setIsLoading] = useState(false);
  const { page: pageNo, setPage } = usePageState(query.trim(), PICKER_PAGE_SIZE);

  const search = useCallback(async () => {
    setIsLoading(true);
    const params = {
      limit: PICKER_PAGE_SIZE,
      page: pageNo,
      ...(pharmacyId ? { pharmacyId } : {}),
    };
    const page = query.trim()
      ? await inventoryApi.searchMedicines(query.trim(), params)
      : await inventoryApi.listMedicines({ sortBy: 'name:ASC', ...params });
    setRows(page.data);
    setRowsFor(query.trim());
    setTotal(page.meta.totalItems);
    setIsLoading(false);
  }, [query, pharmacyId, pageNo]);

  useEffect(() => {
    const handle = window.setTimeout(() => void search(), 250);
    return () => window.clearTimeout(handle);
  }, [search]);

  // The row Enter takes: moved with the arrows, back to the top on new results.
  const [selected, setSelected] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);
  const [selectedFor, setSelectedFor] = useState(rows);
  if (selectedFor !== rows) {
    setSelectedFor(rows);
    setSelected(0);
  }
  const moveSelection = (next: number) => {
    const index = Math.max(0, Math.min(rows.length - 1, next));
    setSelected(index);
    listRef.current
      ?.querySelector<HTMLElement>(`[data-picker-row="${index}"]`)
      ?.scrollIntoView({ block: 'nearest' });
  };

  return (
    <Modal
      title="Pick a medicine"
      description="Type to search; ↑↓ move, Enter takes the highlighted item, Escape backs out."
      icon={Pill}
      size="lg"
      onClose={onClose}
      bodyClassName="space-y-3"
    >
      <div className="relative">
        <Search className="pointer-events-none w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
        <input
          autoFocus
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          // Keyboard entry end to end: type, the arrows pick a row, Enter takes
          // it (never one left over from the previous search), Escape backs out.
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.preventDefault();
              onClose();
            } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
              event.preventDefault();
              moveSelection(selected + (event.key === 'ArrowDown' ? 1 : -1));
            } else if (event.key === 'Enter' && rows[selected] && !isLoading && rowsFor === query.trim()) {
              event.preventDefault();
              onPick(rows[selected]);
            }
          }}
          placeholder="Search the formulary…"
          aria-label="Search the formulary"
          className={`${inputClass} pl-10 pr-10`}
        />
        {isLoading && (
          <Loader2 className="w-4 h-4 animate-spin text-primary-emphasis absolute right-3.5 top-1/2 -translate-y-1/2" />
        )}
      </div>

      {/* The original list, styled like the billing counter's Product list:
          compact rows, the highlighted one marked, stock coloured. */}
      <div ref={listRef} className="max-h-[50vh] overflow-y-auto divide-y divide-border rounded-lg border border-border">
        {rows.length === 0 ? (
          <p className="py-12 text-center text-muted-foreground">{isLoading ? 'Searching…' : 'No matches.'}</p>
        ) : (
          rows.map((medicine, index) => {
            const isSelected = index === selected;
            const available = Number(medicine.stockQty) || 0;
            const perPack = Math.max(1, Number(medicine.unitsPerPurchaseUnit) || 1);
            return (
              <button
                key={medicine.id}
                type="button"
                data-picker-row={index}
                onClick={() => onPick(medicine)}
                onMouseEnter={() => setSelected(index)}
                className={`w-full text-left px-3 py-1.5 text-sm leading-normal flex items-center justify-between gap-3 transition-colors border-l-4 ${
                  isSelected ? 'bg-primary/10 border-l-primary' : 'border-l-transparent hover:bg-muted'
                }`}
              >
                <div className="min-w-0">
                  <div className="font-semibold text-foreground truncate leading-tight">{medicine.name}</div>
                  <div
                    className={`text-xs truncate leading-tight tabular-nums ${
                      isSelected ? 'text-foreground' : 'text-muted-foreground'
                    }`}
                  >
                    {medicine.code} &bull; {medicine.manufacturer} &bull; {medicine.packSize}
                  </div>
                </div>
                <div className="text-right shrink-0 tabular-nums">
                  {/* MRP per pack, as the bill and the strip print it. */}
                  <div className="text-primary-emphasis font-bold leading-tight">
                    {money(medicine.mrp * perPack)}
                    {perPack > 1 && (
                      <span className="font-normal text-muted-foreground">
                        {' '}
                        / {(medicine.purchaseUnitLabel || 'pack').toLowerCase()}
                      </span>
                    )}
                  </div>
                  <div
                    className={`text-xs font-bold leading-tight ${
                      available <= 0
                        ? 'text-danger-emphasis'
                        : available < 20
                          ? 'text-warning-emphasis'
                          : 'text-success-emphasis'
                    }`}
                  >
                    {showQty(available, lineUnits(medicine))} in stock
                  </div>
                </div>
              </button>
            );
          })
        )}
      </div>
      <Pagination
        page={pageNo}
        pageSize={PICKER_PAGE_SIZE}
        total={total}
        onPageChange={setPage}
        noun="medicines"
        isLoading={isLoading}
        className="px-0 pb-0"
      />
    </Modal>
  );
}
