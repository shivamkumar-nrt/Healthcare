'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import {
  ArrowRight,
  CornerDownLeft,
  FileText,
  Loader2,
  Pill,
  Receipt,
  ScanBarcode,
  Search,
  Stethoscope,
  Truck,
  User,
  X,
} from 'lucide-react';
import { useRBAC } from '@/lib/rbacStore';
import {
  doctorsApi,
  inventoryApi,
  purchaseApi,
  type Medicine,
  type PosSale,
  type PrescriberOption,
  type Supplier,
} from '@/lib/pharmacyApi';
import { salesDeliveryApi } from '@/lib/api/salesDeliveryApi';
import { searchPatients, type PatientOption } from '@/lib/posTypes';
import { invoiceNumberOf } from '@/lib/salesDelivery';
import { NAV_GROUPS, DASHBOARD_LEAF, visibleGroups } from '@/lib/navMenu';
import { opensPos, POS_HREF } from '@/lib/globalShortcuts';
import { itemStockLine } from '@/lib/itemStock';
import { formatDate, money, showQty, type QtyUnits } from '@/lib/format';

/**
 * The top bar's search, as you type: medicines, bills (invoice number, bill
 * code, customer or mobile), patients, doctors, suppliers and the app's own
 * screens - each only for a role that may open it. Arrow keys move, Enter opens, Escape closes; Ctrl+K or "/" from
 * anywhere puts the cursor here.
 *
 * A barcode scanner types the code and presses Enter: with no row picked,
 * Enter opens the item list filtered by what was typed, which matches the
 * barcode, code, name, salt or company.
 */

const MEDICINE_LIMIT = 5;
const BILL_LIMIT = 4;
const PATIENT_LIMIT = 4;
const DOCTOR_LIMIT = 3;
const SUPPLIER_LIMIT = 3;
const PAGE_LIMIT = 4;

type Result =
  | { kind: 'medicine'; key: string; medicine: Medicine }
  | { kind: 'bill'; key: string; sale: PosSale }
  | { kind: 'patient'; key: string; patient: PatientOption }
  | { kind: 'doctor'; key: string; doctor: PrescriberOption }
  | { kind: 'page'; key: string; label: string; group: string; href: string }
  | { kind: 'supplier'; key: string; supplier: Supplier }
  | { kind: 'all'; key: string; term: string };

const itemsHref = (term: string) => `/inventory?view=items&search=${encodeURIComponent(term)}`;

interface Found {
  term: string;
  medicines: Medicine[];
  suppliers: Supplier[];
  bills: PosSale[];
  patients: PatientOption[];
}

const EMPTY_FOUND: Found = { term: '', medicines: [], suppliers: [], bills: [], patients: [] };

/** Where a result opens: the record itself where the screen can open one. */
function hrefOf(result: Result): string {
  switch (result.kind) {
    case 'medicine':
      return itemsHref(result.medicine.code);
    case 'bill':
      return `/sales/invoices?search=${encodeURIComponent(invoiceNumberOf(result.sale))}`;
    case 'patient':
      return `/customers?patientId=${encodeURIComponent(result.patient.id)}`;
    case 'doctor':
      return `/doctors?doctorId=${encodeURIComponent(result.doctor.id)}`;
    case 'supplier':
      return `/suppliers?search=${encodeURIComponent(result.supplier.name)}`;
    case 'page':
      return result.href;
    case 'all':
      return itemsHref(result.term);
  }
}

export default function GlobalSearch() {
  const router = useRouter();
  const pathname = usePathname();
  const { hasAccess, stockSupplyMode, activePharmacyId } = useRBAC();
  const canBill = hasAccess('CAN_CREATE_POS_BILL');
  const canSeeSuppliers = hasAccess('CAN_EDIT_PURCHASE_PTR');
  // The same keys the Invoice, Customers and Doctors screens check.
  const canSeeBills = hasAccess('CAN_VIEW_PATIENT_LOGS');
  const canSeePatients = hasAccess('CAN_VIEW_PATIENT_LOGS');
  const canSeeDoctors = hasAccess('CAN_CREATE_POS_BILL');

  const [term, setTerm] = useState('');
  const [isOpen, setIsOpen] = useState(false);
  const [active, setActive] = useState(0);
  // What the server answered, and for which term: results for an older term
  // are never shown against a newer one, and "searching" is simply "no answer
  // yet for what is in the box".
  const [found, setFound] = useState<Found>(EMPTY_FOUND);
  // The prescriber list is short and changes rarely: fetched once, on the
  // first search, and matched here as the operator types.
  const [doctorList, setDoctorList] = useState<PrescriberOption[] | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const trimmed = term.trim();
  const searchable = trimmed.length >= 2;
  const isLoading = searchable && found.term !== trimmed;
  const fresh = searchable && found.term === trimmed;
  const { medicines, suppliers, bills, patients } = fresh ? found : EMPTY_FOUND;
  const doctors = useMemo(() => {
    if (!searchable || !doctorList) return [];
    const needle = trimmed.toLowerCase();
    return doctorList
      .filter(
        (doctor) =>
          doctor.name.toLowerCase().includes(needle) ||
          (doctor.registrationNo ?? '').toLowerCase().includes(needle),
      )
      .slice(0, DOCTOR_LIMIT);
  }, [searchable, doctorList, trimmed]);

  // Ctrl+K anywhere, or "/" when not already typing somewhere.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const typing =
        target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);
      if ((event.key === 'k' && (event.ctrlKey || event.metaKey)) || (event.key === '/' && !typing)) {
        event.preventDefault();
        inputRef.current?.focus();
        inputRef.current?.select();
        setIsOpen(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Alt+P anywhere but the POS opens it (on the POS, Alt+P is the
  // prescribing doctor box). Only for those who may bill.
  useEffect(() => {
    if (!canBill) return;
    const onKey = (event: KeyboardEvent) => {
      if (!opensPos(event, pathname)) return;
      event.preventDefault();
      setIsOpen(false);
      router.push(POS_HREF);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [canBill, pathname, router]);

  useEffect(() => {
    if (!isOpen) return;
    const onPointer = (event: MouseEvent) => {
      if (!boxRef.current?.contains(event.target as Node)) setIsOpen(false);
    };
    document.addEventListener('mousedown', onPointer);
    return () => document.removeEventListener('mousedown', onPointer);
  }, [isOpen]);

  // Medicines and suppliers from the server, a moment after typing stops.
  // A reply to an older term is dropped, so a slow answer never overwrites
  // the one for what is in the box now.
  useEffect(() => {
    if (!searchable) return;
    let current = true;
    const handle = window.setTimeout(() => {
      void Promise.all([
        inventoryApi
          .searchMedicines(trimmed, {
            limit: MEDICINE_LIMIT,
            ...(activePharmacyId ? { pharmacyId: activePharmacyId } : {}),
          })
          .then((page) => page.data)
          .catch(() => [] as Medicine[]),
        canSeeSuppliers
          ? purchaseApi
              .listSuppliers({ search: trimmed, limit: SUPPLIER_LIMIT, sortBy: 'name:ASC' })
              .then((page) => page.data)
              .catch(() => [] as Supplier[])
          : Promise.resolve([] as Supplier[]),
        // Every date: an invoice number off an old receipt must still be found.
        canSeeBills
          ? salesDeliveryApi
              .listSales({ search: trimmed, kind: 'Sale', limit: BILL_LIMIT })
              .catch(() => [] as PosSale[])
          : Promise.resolve([] as PosSale[]),
        canSeePatients ? searchPatients(trimmed, PATIENT_LIMIT) : Promise.resolve([] as PatientOption[]),
        canSeeDoctors && doctorList === null
          ? doctorsApi.list().catch(() => [] as PrescriberOption[])
          : Promise.resolve(null),
      ]).then(([foundMedicines, foundSuppliers, foundBills, foundPatients, loadedDoctors]) => {
        if (!current) return;
        if (loadedDoctors) setDoctorList(loadedDoctors);
        setFound({
          term: trimmed,
          medicines: foundMedicines,
          suppliers: foundSuppliers,
          bills: foundBills.slice(0, BILL_LIMIT),
          patients: foundPatients,
        });
      });
    }, 250);
    return () => {
      current = false;
      window.clearTimeout(handle);
    };
  }, [
    trimmed,
    searchable,
    canSeeSuppliers,
    canSeeBills,
    canSeePatients,
    canSeeDoctors,
    doctorList,
    activePharmacyId,
  ]);

  // The screens this role can open, matched on their name or their group's.
  const pages = useMemo(() => {
    if (!trimmed) return [];
    const needle = trimmed.toLowerCase();
    const groups = visibleGroups(hasAccess, NAV_GROUPS, stockSupplyMode);
    const leaves = [
      { label: DASHBOARD_LEAF.label, group: '', href: DASHBOARD_LEAF.href },
      ...groups.flatMap((group) =>
        group.items.map((leaf) => ({ label: leaf.label, group: group.label, href: leaf.href })),
      ),
    ];
    return leaves
      .filter((leaf) => `${leaf.label} ${leaf.group}`.toLowerCase().includes(needle))
      .sort((a, b) => Number(!a.label.toLowerCase().startsWith(needle)) - Number(!b.label.toLowerCase().startsWith(needle)))
      .slice(0, PAGE_LIMIT);
  }, [trimmed, hasAccess, stockSupplyMode]);

  const results: Result[] = useMemo(() => {
    if (!trimmed) return [];
    return [
      ...medicines.map((medicine) => ({ kind: 'medicine' as const, key: `m:${medicine.id}`, medicine })),
      ...bills.map((sale) => ({ kind: 'bill' as const, key: `b:${sale.id}`, sale })),
      ...patients.map((patient) => ({ kind: 'patient' as const, key: `c:${patient.id}`, patient })),
      ...doctors.map((doctor) => ({ kind: 'doctor' as const, key: `d:${doctor.id}`, doctor })),
      ...pages.map((page) => ({ kind: 'page' as const, key: `p:${page.href}`, ...page })),
      ...suppliers.map((supplier) => ({ kind: 'supplier' as const, key: `s:${supplier.id}`, supplier })),
      { kind: 'all' as const, key: 'all', term: trimmed },
    ];
  }, [trimmed, medicines, bills, patients, doctors, pages, suppliers]);

  const open = (result: Result | undefined) => {
    if (!result) return;
    const href = hrefOf(result);
    setIsOpen(false);
    inputRef.current?.blur();
    router.push(href);
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      setIsOpen(true);
      if (results.length === 0) return;
      const step = event.key === 'ArrowDown' ? 1 : -1;
      setActive((at) => (at + step + results.length) % results.length);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      if (!trimmed) return;
      // Nothing moved to: the full item list for the term (a scanned barcode lands here).
      open(isOpen && active >= 0 ? results[active] : { kind: 'all', key: 'all', term: trimmed });
    } else if (event.key === 'Escape') {
      if (term) setTerm('');
      else inputRef.current?.blur();
      setIsOpen(false);
    }
  };

  let lastKind: Result['kind'] | null = null;
  const heading: Record<Result['kind'], string | null> = {
    medicine: 'Medicines',
    bill: 'Bills',
    patient: 'Patients',
    doctor: 'Doctors',
    page: 'Go to',
    supplier: 'Suppliers',
    all: null,
  };

  return (
    <div ref={boxRef} className="relative hidden lg:block flex-1 min-w-32 max-w-80">
      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
      <input
        ref={inputRef}
        type="text"
        role="combobox"
        aria-expanded={isOpen && Boolean(trimmed)}
        aria-controls="global-search-results"
        aria-autocomplete="list"
        aria-label="Search medicines, bills, patients, doctors, suppliers and screens"
        value={term}
        onChange={(event) => {
          setTerm(event.target.value);
          setActive(0);
          setIsOpen(true);
        }}
        onFocus={() => setIsOpen(true)}
        onKeyDown={onKeyDown}
        placeholder="Search medicine, bill, patient, doctor…"
        className="h-9 w-full rounded-lg border border-border bg-card pl-9 pr-8 2xl:pr-16 text-[13px] text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-hidden focus:ring-2 focus:ring-primary/20"
      />
      <div className="absolute right-2 top-1/2 flex -translate-y-1/2 items-center gap-1">
        {term ? (
          <button
            type="button"
            onClick={() => {
              setTerm('');
              inputRef.current?.focus();
            }}
            aria-label="Clear search"
            className="flex h-6 w-6 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        ) : (
          <kbd
            title="Ctrl+K or / to search from anywhere. A barcode scanner works here too."
            className="hidden 2xl:flex h-5 items-center gap-1 rounded border border-border bg-muted/50 px-1.5 text-[10px] font-semibold text-muted-foreground"
          >
            <ScanBarcode className="h-3 w-3" /> Ctrl K
          </kbd>
        )}
      </div>

      {isOpen && trimmed && (
        <div
          id="global-search-results"
          role="listbox"
          aria-label="Search results"
          className="pharmacy-popup absolute left-0 right-0 top-full z-50 mt-1.5 max-h-[70vh] w-[26rem] max-w-[calc(100vw-2rem)] overflow-y-auto rounded-xl border border-border bg-card p-1.5 text-foreground shadow-xl"
        >
          {isLoading && (
            <div className="flex items-center gap-2 px-2.5 py-2 text-[13px] text-muted-foreground">
              <Loader2 className="h-3.5 w-3.5 animate-spin" /> Searching…
            </div>
          )}
          {!isLoading && searchable && results.length === 1 && (
            <div className="px-2.5 py-2 text-[13px] text-muted-foreground">
              Nothing matches &ldquo;{trimmed}&rdquo;.
            </div>
          )}
          {results.map((result, index) => {
            const title = result.kind !== lastKind ? heading[result.kind] : null;
            lastKind = result.kind;
            const isActive = index === active;
            return (
              <React.Fragment key={result.key}>
                {title && (
                  <div className="px-2.5 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                    {title}
                  </div>
                )}
                <div
                  role="option"
                  aria-selected={isActive}
                  onMouseEnter={() => setActive(index)}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => open(result)}
                  className={`flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 ${
                    isActive ? 'bg-muted' : ''
                  } ${result.kind === 'all' ? 'mt-1 border-t border-border' : ''}`}
                >
                  <ResultRow result={result} hasCounter={Boolean(activePharmacyId)} />
                  {isActive && <CornerDownLeft className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />}
                </div>
              </React.Fragment>
            );
          })}
        </div>
      )}
    </div>
  );
}

function ResultRow({ result, hasCounter }: { result: Result; hasCounter: boolean }) {
  if (result.kind === 'medicine') {
    const item = result.medicine;
    const stock = itemStockLine(item, hasCounter);
    const here = stock.here ?? stock.total;
    // Priced per pack, as the item list and the printed label show it.
    const perPack = Math.max(1, item.unitsPerPurchaseUnit || 1);
    const units: QtyUnits = { unitsPerPack: item.unitsPerPurchaseUnit, packLabel: item.purchaseUnitLabel, unitLabel: stock.unit };
    const stockText =
      here > 0
        ? `${showQty(here, units)} in stock`
        : stock.total > 0
          ? `None here · ${showQty(stock.total, units)} elsewhere`
          : 'Out of stock';
    const stockTone =
      here > 0 ? 'text-success-emphasis' : stock.total > 0 ? 'text-warning-emphasis' : 'text-danger-emphasis';
    return (
      <>
        <Pill className="h-4 w-4 shrink-0 text-primary-emphasis" />
        <div className="min-w-0 flex-1">
          <div className="truncate text-[13px] font-semibold">{item.name}</div>
          <div className="truncate text-[11px] text-muted-foreground tabular-nums">
            {item.code}
            {item.strength ? ` · ${item.strength}` : ''}
            {item.packSize ? ` · ${item.packSize}` : ''}
          </div>
        </div>
        <div className="shrink-0 text-right tabular-nums">
          <div className="text-[13px] font-semibold">
            {money(item.mrp * perPack)}
            {perPack > 1 && (
              <span className="font-normal text-muted-foreground">
                {' '}
                / {(item.purchaseUnitLabel || 'pack').toLowerCase()}
              </span>
            )}
          </div>
          <div className={`text-[11px] ${stockTone}`}>{stockText}</div>
        </div>
      </>
    );
  }
  if (result.kind === 'bill') {
    const sale = result.sale;
    return (
      <>
        <Receipt className="h-4 w-4 shrink-0 text-primary-emphasis" />
        <div className="min-w-0 flex-1">
          <div className="truncate text-[13px] font-semibold tabular-nums">{invoiceNumberOf(sale)}</div>
          <div className="truncate text-[11px] text-muted-foreground">
            {sale.customerName}
            {sale.customerMobile ? ` · ${sale.customerMobile}` : ''} · {formatDate(sale.createdAt)}
          </div>
        </div>
        <div className="shrink-0 text-right tabular-nums">
          <div className="text-[13px] font-semibold">{money(sale.totalAmount)}</div>
          <div className={`text-[11px] ${sale.dueAmount > 0 ? 'text-warning-emphasis' : 'text-muted-foreground'}`}>
            {sale.dueAmount > 0 ? `${money(sale.dueAmount)} due` : sale.paymentStatus}
          </div>
        </div>
      </>
    );
  }
  if (result.kind === 'patient') {
    const patient = result.patient;
    return (
      <>
        <User className="h-4 w-4 shrink-0 text-muted-foreground" />
        <div className="min-w-0 flex-1">
          <div className="truncate text-[13px] font-semibold">{patient.fullName}</div>
          <div className="truncate text-[11px] text-muted-foreground tabular-nums">
            {patient.patientNumber}
            {patient.phone ? ` · ${patient.phone}` : ''}
            {patient.age !== null ? ` · ${patient.age} y` : ''}
          </div>
        </div>
      </>
    );
  }
  if (result.kind === 'doctor') {
    return (
      <>
        <Stethoscope className="h-4 w-4 shrink-0 text-muted-foreground" />
        <div className="min-w-0 flex-1">
          <div className="truncate text-[13px] font-semibold">{result.doctor.name}</div>
          {result.doctor.registrationNo && (
            <div className="truncate text-[11px] text-muted-foreground">Reg. {result.doctor.registrationNo}</div>
          )}
        </div>
      </>
    );
  }
  if (result.kind === 'page') {
    return (
      <>
        <FileText className="h-4 w-4 shrink-0 text-muted-foreground" />
        <div className="min-w-0 flex-1 truncate text-[13px]">
          {result.group && <span className="text-muted-foreground">{result.group} › </span>}
          <span className="font-semibold">{result.label}</span>
        </div>
      </>
    );
  }
  if (result.kind === 'supplier') {
    return (
      <>
        <Truck className="h-4 w-4 shrink-0 text-muted-foreground" />
        <div className="min-w-0 flex-1">
          <div className="truncate text-[13px] font-semibold">{result.supplier.name}</div>
          <div className="truncate text-[11px] text-muted-foreground">
            {result.supplier.code}
            {result.supplier.phone ? ` · ${result.supplier.phone}` : ''}
          </div>
        </div>
      </>
    );
  }
  return (
    <>
      <ArrowRight className="h-4 w-4 shrink-0 text-primary-emphasis" />
      <div className="min-w-0 flex-1 truncate text-[13px]">
        All items matching <span className="font-semibold">&ldquo;{result.term}&rdquo;</span>
      </div>
    </>
  );
}
