'use client';

import React, { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  CalendarClock,
  Check,
  Gift,
  Hash,
  Key,
  Loader2,
  Lock,
  Palette,
  ReceiptText,
  Save,
  Settings,
  Shield,
  ShieldCheck,
  Sliders,
  User,
  Warehouse,
  X,
} from 'lucide-react';
import { ALL_PERMISSIONS, GstProfile, formatGstAddress, useRBAC } from '@/lib/rbacStore';
import { useToast } from '@/lib/toast';
import { financeApi, inventoryApi, posApi } from '@/lib/pharmacyApi';
import { apiGetSafe, apiPost, apiPut } from '@/lib/http';
import { count, formatDate, formatDateTime, setQuantityDisplay, todayIso, toNumber, type QuantityDisplay } from '@/lib/format';
import { useLoadEffect } from '@/lib/useLoadEffect';
import { usePagedRows } from '@/lib/usePagination';
import Pagination from '@/components/Pagination';
import { permissionHelp } from '@/lib/permissionHelp';
import { GST_STATE_OPTIONS } from '@/lib/masters';
import {
  buildInvoicePrintModel,
  INVOICE_TEMPLATE_LABELS,
  INVOICE_TEMPLATES,
  sampleInvoiceJson,
  templateHasHsnSummary,
  toInvoiceTemplate,
  toReceiptFormat,
  toShowHsnSummary,
} from '@/lib/invoiceLayout';
import InvoicePrint from '@/components/InvoicePrint';
import AppearanceSettingsPanel from '@/components/AppearanceSettingsPanel';
import {
  RETURN_WINDOW_CHOICES,
  capProblems,
  describeCap,
  identityProblems,
  invoiceNumberPreview,
  stateFromGstin,
  withStateFromGstin,
  type CapDraft,
} from '@/lib/pharmacySettings';
import { entryNumberPreview, entryPrefixError } from '@/lib/entryNumber';
import { Field, FormGrid, FormSection, Notice, Segmented, SelectBox, Toggle, buttonClass, inputClass, textareaClass } from '@/components/ui/form';

type Tab = 'access' | 'appearance' | 'counter' | 'discounts' | 'identity' | 'warehouse';

interface PosSettings {
  invoicePrefix: string;
  receiptHeaderText: string | null;
  receiptFooterText: string | null;
  taxLabel: string;
  defaultTaxPercent: number;
  defaultPaymentMethod: 'Cash' | 'Card' | 'UPI';
  defaultDiscountPercent: number;
  holdBillExpiryMinutes: number;
  requireAdjustmentReason: boolean;
  salesReturnWindowDays: number;
  enforceScheduleRx: boolean;
  nearExpiryDaysMedicine: number;
  nearExpiryDaysCosmeceutical: number;
  nearExpiryDaysConsumable: number;
  allowNegativeStockWarningOnly: boolean;
  /** Absent on servers from before the 18 Sep rework. */
  allowWalkInDueBilling?: boolean;
  receiptFormat: string;
  /** The A4 / A5 invoice layout (absent on servers from before 7 Oct). */
  invoiceTemplate?: string;
  /** Absent on servers from before 2 Nov, which print the HSN summary. */
  showHsnSummary?: boolean;
  /** How every screen shows a quantity (absent on servers from before 19 Nov). */
  quantityDisplay?: string;
  /** Portal patients may ask for a refill to be sent home (absent before 26 Nov). */
  allowRefillHomeDelivery?: boolean;
  /** How the purchase entry number is built (absent before 30 Nov). */
  grnPrefix?: string;
  grnStartNumber?: number;
  grnYearlySeries?: boolean;
  grnBranchSeries?: boolean;
  enableMultiplePharmacies: boolean;
  /** Warehouse management (absent on servers from before 5 Oct). */
  warehouseManagementEnabled?: boolean;
  warehouseMode?: 'godown' | 'hub' | null;
  hubPharmacyId?: string | null;
  stockSupplyMode?: 'off' | 'godown' | 'hub';
  /** Loyalty points; absent on servers from before 1 Oct. */
  loyaltyEnabled?: boolean;
  loyaltyRupeesPerPoint?: number;
  loyaltyPointValue?: number;
  loyaltyMinRedeemPoints?: number;
}

/** `GET pharmacy/discount-approval-pin` — whether the caller has a PIN, never the PIN. */
interface PinStatus {
  isSet: boolean;
  setAt: string | null;
  lockedUntil: string | null;
  /** Client-side: the lockout had not yet expired when the status was read. */
  isLocked?: boolean;
}

interface DiscountPolicy {
  id: string;
  roleName: string;
  maxDiscountPercent: number;
  requiresApprovalAbovePercent: number | null;
  isActive: boolean;
}

const PAPER_OPTIONS = [
  { value: 'A4', label: 'A4' },
  { value: 'A5', label: 'A5' },
  { value: 'THERMAL_80', label: 'Thermal 80 mm' },
] as const;

const QUANTITY_OPTIONS: ReadonlyArray<{ value: QuantityDisplay; label: string }> = [
  { value: 'both', label: '12 strips + 5 tablets' },
  { value: 'pack', label: '12.5 strips' },
  { value: 'loose', label: '125 tablets' },
];

const TEMPLATE_OPTIONS = INVOICE_TEMPLATES.map((value) => ({ value, label: INVOICE_TEMPLATE_LABELS[value].name }));

/**
 * Pharmacy configuration, in the words of the counter.
 *
 * Only settings the system actually acts on are shown. The POS-settings
 * fields nothing reads (a second "invoice prefix" that never numbered a bill,
 * a default tax, payment method and discount the counter ignores, a held-bill
 * expiry nothing enforces) are left off rather than offered as switches that
 * do nothing. The invoice prefix that does number bills belongs to the
 * branch's billing identity and is edited there, with a live preview.
 *
 * Roles and staff are owned by the main Klinivate admin app and shown here
 * read-only, because a second place to edit them is a second place for them
 * to disagree.
 */
export default function SettingsPage() {
  const { currentUser, usersList, permissionSlugs, hasAccess, hasSlug, tenantName, gstProfile } = useRBAC();
  const toast = useToast();

  const canBill = hasAccess('CAN_CREATE_POS_BILL');
  // What each piece's route enforces: caps and identity take stock, the
  // quarantine run takes expiry, the access tab takes RBAC.
  const canSetCaps = hasAccess('CAN_MANAGE_STOCK');
  // How purchase entry numbers are built: the Pharmacy Admin's.
  const canSetNumbering = hasSlug('tenant:pharmacy.admin:manage');
  const canQuarantine = hasAccess('CAN_HANDLE_EXPIRY');
  const canSeeAccess = hasAccess('CAN_MANAGE_RBAC');
  // Saved through PATCH pharmacy/pos/settings: dispensing:issue on the route,
  // multi-location for the switch itself.
  const canSetWarehouse = hasAccess('CAN_MANAGE_BRANCHES') && canBill;
  // The same grants `PATCH /pharmacy/appearance` accepts.
  const canSetAppearance = hasAccess('CAN_MANAGE_BRANCHES') || hasSlug('tenant:settings.general:update');

  // The first tab this role can actually open.
  const [activeTab, setActiveTab] = useState<Tab>(canBill ? 'counter' : 'identity');

  const [settings, setSettings] = useState<PosSettings | null>(null);
  const [isSavingSettings, setIsSavingSettings] = useState(false);

  const [policies, setPolicies] = useState<DiscountPolicy[]>([]);
  const [roleNames, setRoleNames] = useState<string[]>([]);

  const [pinStatus, setPinStatus] = useState<PinStatus | null>(null);
  const [newPin, setNewPin] = useState('');
  const [isSavingPin, setIsSavingPin] = useState(false);

  const [isQuarantining, setIsQuarantining] = useState(false);

  const loadSettings = useCallback(async () => {
    if (!canBill) return;
    const data = await posApi.settings();
    setSettings((data as unknown as PosSettings) ?? null);
  }, [canBill]);

  const loadPolicies = useCallback(async () => {
    if (!canSetCaps) return;
    const [rows, roles] = await Promise.all([
      apiGetSafe<DiscountPolicy[]>('/pharmacy/discount-policies', []),
      // Names only, under the caps' own permission: the roles module's list
      // needs a grant a pharmacist setting caps does not usually have.
      apiGetSafe<string[]>('/pharmacy/discount-policies/roles', []),
    ]);
    // Postgres numerics arrive as strings ("10.00").
    setPolicies(
      rows.map((row) => ({
        ...row,
        maxDiscountPercent: toNumber(row.maxDiscountPercent),
        requiresApprovalAbovePercent:
          row.requiresApprovalAbovePercent === null || row.requiresApprovalAbovePercent === undefined
            ? null
            : toNumber(row.requiresApprovalAbovePercent),
      })),
    );
    setRoleNames(roles);
  }, [canSetCaps]);

  const loadPin = useCallback(async () => {
    if (!canBill) return;
    const status = await apiGetSafe<PinStatus | null>('/pharmacy/discount-approval-pin', null);
    setPinStatus(
      status
        ? {
            ...status,
            isLocked: Boolean(status.lockedUntil && new Date(status.lockedUntil).getTime() > Date.now()),
          }
        : null,
    );
  }, [canBill]);

  const loadAll = useCallback(async () => {
    await Promise.all([loadSettings(), loadPolicies(), loadPin()]);
  }, [loadSettings, loadPolicies, loadPin]);

  useLoadEffect(loadAll, [loadAll]);

  const staffPage = usePagedRows(usersList, null, 24);

  const saveSettings = async () => {
    if (!settings) return;
    if (!(settings.salesReturnWindowDays >= 0)) {
      toast.error('The return window is a number of days, 0 or more.');
      return;
    }
    if (settings.loyaltyEnabled) {
      if (!(Number(settings.loyaltyRupeesPerPoint) >= 1)) {
        toast.error('Points need at least ₹1 of spend each.');
        return;
      }
      if (!(Number(settings.loyaltyPointValue) >= 0) || !(Number(settings.loyaltyMinRedeemPoints) >= 0)) {
        toast.error('A point value and a minimum are 0 or more.');
        return;
      }
    }
    if (canSetNumbering) {
      const prefixError = entryPrefixError(settings.grnPrefix ?? 'GRN-');
      if (prefixError) {
        toast.error(`Entry number prefix: ${prefixError}`);
        return;
      }
      if (!(Number(settings.grnStartNumber ?? 1) >= 1)) {
        toast.error('The entry number starts from 1 or more.');
        return;
      }
    }
    setIsSavingSettings(true);
    const saved = await toast.run(
      () =>
        posApi.updateSettings({
          receiptHeaderText: settings.receiptHeaderText ?? undefined,
          receiptFooterText: settings.receiptFooterText ?? undefined,
          taxLabel: settings.taxLabel,
          requireAdjustmentReason: settings.requireAdjustmentReason,
          salesReturnWindowDays: settings.salesReturnWindowDays,
          receiptFormat: settings.receiptFormat,
          invoiceTemplate: toInvoiceTemplate(settings.invoiceTemplate),
          showHsnSummary: toShowHsnSummary(settings.showHsnSummary),
          quantityDisplay: settings.quantityDisplay ?? 'both',
          allowRefillHomeDelivery: settings.allowRefillHomeDelivery ?? false,
          ...(canSetNumbering
            ? {
                grnPrefix: (settings.grnPrefix ?? 'GRN-').trim(),
                grnStartNumber: Math.trunc(Number(settings.grnStartNumber ?? 1)),
                grnYearlySeries: settings.grnYearlySeries ?? false,
                grnBranchSeries: settings.grnBranchSeries ?? false,
              }
            : {}),
          // Sent only by stock managers: the API refuses anyone else a change
          // to either switch, which would sink the rest of this save with it.
          ...(canSetCaps
            ? {
                allowNegativeStockWarningOnly: settings.allowNegativeStockWarningOnly,
                allowWalkInDueBilling: settings.allowWalkInDueBilling ?? false,
                loyaltyEnabled: settings.loyaltyEnabled ?? false,
                loyaltyRupeesPerPoint: Number(settings.loyaltyRupeesPerPoint ?? 100),
                loyaltyPointValue: Number(settings.loyaltyPointValue ?? 1),
                loyaltyMinRedeemPoints: Math.trunc(Number(settings.loyaltyMinRedeemPoints ?? 0)),
              }
            : {}),
        }),
      { success: 'Counter settings saved.', failure: 'Could not save the settings.' },
    );
    setIsSavingSettings(false);
    if (saved) {
      // Every screen reads it from here; the next one rendered uses the new form.
      setQuantityDisplay(settings.quantityDisplay);
      void loadSettings();
    }
  };

  const savePin = async (event: React.FormEvent) => {
    event.preventDefault();
    if (newPin.length < 4 || newPin.length > 6) {
      toast.error('A PIN is four to six digits.');
      return;
    }
    setIsSavingPin(true);
    const saved = await toast.run(() => apiPost('/pharmacy/discount-approval-pin', { pin: newPin }), {
      success: 'Your approval PIN is set.',
      failure: 'Could not set the PIN.',
    });
    setIsSavingPin(false);
    if (saved !== null) {
      setNewPin('');
      void loadPin();
    }
  };

  const runQuarantine = async () => {
    setIsQuarantining(true);
    await toast.run(() => inventoryApi.quarantineExpired(), {
      success: 'Expired batches moved off the sellable shelf.',
      failure: 'The quarantine run failed.',
    });
    setIsQuarantining(false);
  };

  const set = <K extends keyof PosSettings>(key: K, value: PosSettings[K]) =>
    setSettings((prev) => (prev ? { ...prev, [key]: value } : prev));

  const pinLocked = pinStatus?.isLocked ?? false;

  const tabs: Array<{ key: Tab; label: string; icon: typeof Shield; enabled: boolean }> = [
    { key: 'counter', label: 'Counter', icon: Sliders, enabled: canBill },
    { key: 'discounts', label: 'Discounts & PIN', icon: Key, enabled: canBill || canSetCaps },
    { key: 'identity', label: 'Billing identity', icon: ShieldCheck, enabled: true },
    { key: 'warehouse', label: 'Warehouse', icon: Warehouse, enabled: canSetWarehouse },
    { key: 'access', label: 'Roles & staff', icon: Shield, enabled: canSeeAccess },
    { key: 'appearance', label: 'Appearance', icon: Palette, enabled: canSetAppearance },
  ];

  return (
    <div className="text-foreground font-sans space-y-5">
      <div className="glass-panel p-5 rounded-2xl border border-border bg-card flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="p-2.5 bg-info/10 border border-info/30 rounded-xl text-info-emphasis">
            <Settings className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-foreground">Pharmacy settings</h1>
            <p className="text-xs text-muted-foreground mt-0.5">
              {tenantName || 'Clinic'} &bull; signed in as {currentUser?.name}
            </p>
          </div>
        </div>

        <div className="flex h-9 items-center gap-1 bg-background p-1 rounded-lg border border-border">
          {tabs
            .filter((tab) => tab.enabled)
            .map((tab) => {
              const Icon = tab.icon;
              return (
                <button
                  key={tab.key}
                  onClick={() => setActiveTab(tab.key)}
                  className={`shrink-0 h-full px-3 rounded-md text-xs font-bold flex items-center gap-1.5 transition-all ${
                    activeTab === tab.key
                      ? 'bg-primary text-primary-foreground shadow-sm'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" /> {tab.label}
                </button>
              );
            })}
        </div>
      </div>

      {/* Counter */}
      {activeTab === 'counter' &&
        (!settings ? (
          <div className="glass-panel p-12 rounded-2xl border border-border bg-card text-center text-xs text-muted-foreground">
            <Loader2 className="w-5 h-5 animate-spin mx-auto mb-2 text-primary-emphasis" />
            Loading counter settings…
          </div>
        ) : (
          <div className="space-y-4">
            <FormSection title="Bill & receipt" hint="How a bill is numbered and what it looks like on paper." icon={ReceiptText}>
              <div className="grid gap-5 xl:grid-cols-[1fr_minmax(22rem,30rem)]">
                <div className="space-y-5">
                  <div>
                    <span className="mb-1.5 block text-[13px] font-medium text-foreground">Bill numbers</span>
                    <div className="flex flex-wrap items-center gap-3 rounded-lg border border-border bg-muted/30 px-3.5 py-2.5">
                      <span className="font-mono text-sm font-semibold text-primary-emphasis">
                        {invoiceNumberPreview(gstProfile.invoicePrefix, todayIso())}
                      </span>
                      <span className="text-xs text-muted-foreground">next series for this branch</span>
                      <button
                        type="button"
                        onClick={() => setActiveTab('identity')}
                        className="ml-auto text-xs font-semibold text-info hover:underline"
                      >
                        Change the prefix
                      </button>
                    </div>
                  </div>

                  <Field label="Paper size">
                    <Segmented
                      ariaLabel="Paper size"
                      value={settings.receiptFormat as (typeof PAPER_OPTIONS)[number]['value']}
                      onChange={(value) => set('receiptFormat', value)}
                      options={PAPER_OPTIONS}
                    />
                  </Field>

                  <Field
                    label="Invoice template"
                    hint={`${INVOICE_TEMPLATE_LABELS[toInvoiceTemplate(settings.invoiceTemplate)].hint} For A4 and A5; the 80 mm roll has one layout. The PDF download follows the same template.`}
                  >
                    <Segmented
                      ariaLabel="Invoice template"
                      value={toInvoiceTemplate(settings.invoiceTemplate)}
                      onChange={(value) => set('invoiceTemplate', value)}
                      options={TEMPLATE_OPTIONS}
                    />
                  </Field>

                  {templateHasHsnSummary(toInvoiceTemplate(settings.invoiceTemplate)) && (
                    <Toggle
                      label="Show HSN summary"
                      on={toShowHsnSummary(settings.showHsnSummary)}
                      onChange={(value) => set('showHsnSummary', value)}
                    />
                  )}

                  <Field label="Quantities">
                    <Segmented
                      ariaLabel="Quantities"
                      value={(settings.quantityDisplay ?? 'both') as QuantityDisplay}
                      onChange={(value) => set('quantityDisplay', value)}
                      options={QUANTITY_OPTIONS}
                    />
                  </Field>

                  <Field
                    label="Closing line"
                    hint="Printed under the terms, e.g. Thank you for visiting. Terms & conditions are set per branch under Billing identity."
                  >
                    <textarea
                      rows={2}
                      value={settings.receiptFooterText ?? ''}
                      onChange={(event) => set('receiptFooterText', event.target.value)}
                      className={textareaClass}
                    />
                  </Field>
                </div>

                <ReceiptPreview
                  footer={settings.receiptFooterText ?? ''}
                  taxLabel={settings.taxLabel || 'GST'}
                  invoiceNumber={invoiceNumberPreview(gstProfile.invoicePrefix, todayIso())}
                  profile={gstProfile}
                  paper={settings.receiptFormat}
                  template={settings.invoiceTemplate}
                  showHsnSummary={toShowHsnSummary(settings.showHsnSummary)}
                />
              </div>
            </FormSection>

            <FormSection title="Counter rules" hint="What the counter may and may not do at checkout." icon={Sliders}>
              <div className="space-y-5">
                <Field label="Accept returns within" hint="Days after the bill. A return later than this is refused.">
                  <div className="flex flex-wrap items-center gap-2">
                    {RETURN_WINDOW_CHOICES.map((days) => (
                      <button
                        key={days}
                        type="button"
                        onClick={() => set('salesReturnWindowDays', days)}
                        aria-pressed={settings.salesReturnWindowDays === days}
                        className={`inline-flex h-9 items-center rounded-full border px-3 text-xs font-semibold ${
                          settings.salesReturnWindowDays === days
                            ? 'border-primary/40 bg-primary/10 text-primary'
                            : 'border-border bg-card text-muted-foreground hover:text-foreground'
                        }`}
                      >
                        {days} days
                      </button>
                    ))}
                    <div className="w-24">
                      <input
                        type="number"
                        min={0}
                        value={settings.salesReturnWindowDays}
                        onChange={(event) => set('salesReturnWindowDays', Number(event.target.value))}
                        aria-label="Return window in days"
                        className={`${inputClass} tabular-nums`}
                      />
                    </div>
                    <span className="text-xs text-muted-foreground">days</span>
                  </div>
                </Field>

                <div className="space-y-2.5">
                  <SwitchRow
                    on={settings.requireAdjustmentReason}
                    onChange={(next) => set('requireAdjustmentReason', next)}
                    title="Ask for a reason when a bill is changed"
                    detail="Every amendment to a saved bill records why."
                  />
                  <SwitchRow
                    on={settings.allowRefillHomeDelivery ?? false}
                    onChange={(next) => set('allowRefillHomeDelivery', next)}
                    title="Let portal patients ask for home delivery"
                    detail="A refill can then be asked for as pickup or home delivery. You arrange the delivery; billing it puts the parcel on Home delivery to track."
                  />
                  <SwitchRow
                    on={settings.allowNegativeStockWarningOnly}
                    onChange={(next) => set('allowNegativeStockWarningOnly', next)}
                    disabled={!canSetCaps}
                    title="Sell even when the shelf shows no stock"
                    detail="The batch goes negative until the next purchase is entered; the stock ledger notes it."
                  />
                  <SwitchRow
                    on={settings.allowWalkInDueBilling ?? false}
                    onChange={(next) => set('allowWalkInDueBilling', next)}
                    disabled={!canSetCaps}
                    title="Let a walk-in leave an amount due"
                    detail="Taken against their mobile number and shown in the Khata ledger. Registered patients can always be billed on credit."
                  />
                  {!canSetCaps && (
                    <Notice tone="muted" icon={Lock}>
                      {permissionHelp('change the last two switches', currentUser?.role, [
                        'tenant:pharmacy.inventory:stock',
                      ])}
                    </Notice>
                  )}
                </div>

                <details className="rounded-xl border border-border bg-muted/20 px-4 py-2 [&[open]]:pb-4">
                  <summary className="cursor-pointer select-none py-1 text-[13px] font-semibold text-foreground">
                    More options
                  </summary>
                  <div className="mt-3 max-w-xs">
                    <Field label="Tax name on the bill" hint="Usually GST.">
                      <input
                        value={settings.taxLabel}
                        onChange={(event) => set('taxLabel', event.target.value)}
                        className={inputClass}
                      />
                    </Field>
                  </div>
                </details>
              </div>
            </FormSection>

            <FormSection
              title="Purchase entry number"
              hint="Our own running number for each purchase, apart from the supplier's invoice number. Changes apply to the next purchase; numbers already given stay as they are."
              icon={Hash}
            >
              <div className="space-y-4">
                <FormGrid columns={3}>
                  <Field label="Prefix" hint='Letters, digits, "/" and "-". End it with "/" or "-".'>
                    <input
                      maxLength={20}
                      disabled={!canSetNumbering}
                      value={settings.grnPrefix ?? 'GRN-'}
                      onChange={(event) => set('grnPrefix', event.target.value.toUpperCase())}
                      className={`${inputClass} font-mono font-semibold`}
                    />
                  </Field>
                  <Field label="Start from" hint="The series never gives a number below this, and never goes back.">
                    <input
                      type="number"
                      min={1}
                      step={1}
                      disabled={!canSetNumbering}
                      value={settings.grnStartNumber ?? 1}
                      onChange={(event) => set('grnStartNumber', Number(event.target.value))}
                      className={`${inputClass} tabular-nums`}
                    />
                  </Field>
                  <Field label="Next purchase will be">
                    <div className="flex h-10 items-center rounded-lg border border-border bg-muted/40 px-3 font-mono font-bold tabular-nums text-primary-emphasis">
                      {entryNumberPreview(
                        {
                          grnPrefix: settings.grnPrefix ?? 'GRN-',
                          grnStartNumber: Number(settings.grnStartNumber ?? 1),
                          grnYearlySeries: settings.grnYearlySeries ?? false,
                          grnBranchSeries: settings.grnBranchSeries ?? false,
                        },
                        todayIso(),
                      )}
                    </div>
                  </Field>
                </FormGrid>
                <div className="space-y-2.5">
                  <SwitchRow
                    on={settings.grnYearlySeries ?? false}
                    onChange={(next) => set('grnYearlySeries', next)}
                    disabled={!canSetNumbering}
                    title="Start a new series every financial year"
                    detail="On 1 April the number goes back to the start, with the year in it (2026-27)."
                  />
                  <SwitchRow
                    on={settings.grnBranchSeries ?? false}
                    onChange={(next) => set('grnBranchSeries', next)}
                    disabled={!canSetNumbering}
                    title="Keep a separate series for each branch"
                    detail="Each branch counts on its own, with its branch code in the number. Stock received into a godown uses the shared series."
                  />
                </div>
                {!canSetNumbering && (
                  <Notice tone="muted" icon={Lock}>
                    {permissionHelp('change how purchase entry numbers are built', currentUser?.role, [
                      'tenant:pharmacy.admin:manage',
                    ])}
                  </Notice>
                )}
              </div>
            </FormSection>

            <FormSection
              title="Loyalty points"
              hint="Registered patients earn points on what they pay, and convert them to advance at the counter."
              icon={Gift}
            >
              <div className="space-y-4">
                <SwitchRow
                  on={settings.loyaltyEnabled ?? false}
                  onChange={(next) => set('loyaltyEnabled', next)}
                  disabled={!canSetCaps}
                  title="Give loyalty points"
                  detail="Points start from today; bills issued before do not earn. A return takes back what it earned."
                />
                {settings.loyaltyEnabled && (
                  <FormGrid columns={3}>
                    <Field label="Spend for 1 point (₹)" hint="e.g. 100: a ₹1,250 bill earns 12.">
                      <input
                        type="number"
                        min={1}
                        step="0.01"
                        disabled={!canSetCaps}
                        value={settings.loyaltyRupeesPerPoint ?? 100}
                        onChange={(event) => set('loyaltyRupeesPerPoint', Number(event.target.value))}
                        className={`${inputClass} tabular-nums`}
                      />
                    </Field>
                    <Field label="1 point is worth (₹)" hint="As advance, when converted.">
                      <input
                        type="number"
                        min={0}
                        step="0.01"
                        disabled={!canSetCaps}
                        value={settings.loyaltyPointValue ?? 1}
                        onChange={(event) => set('loyaltyPointValue', Number(event.target.value))}
                        className={`${inputClass} tabular-nums`}
                      />
                    </Field>
                    <Field label="Fewest points to convert" hint="0 for no minimum.">
                      <input
                        type="number"
                        min={0}
                        step={1}
                        disabled={!canSetCaps}
                        value={settings.loyaltyMinRedeemPoints ?? 0}
                        onChange={(event) => set('loyaltyMinRedeemPoints', Number(event.target.value))}
                        className={`${inputClass} tabular-nums`}
                      />
                    </Field>
                  </FormGrid>
                )}
                {!canSetCaps && (
                  <Notice tone="muted" icon={Lock}>
                    {permissionHelp('change the loyalty terms', currentUser?.role, ['tenant:pharmacy.inventory:stock'])}
                  </Notice>
                )}
              </div>
            </FormSection>

            <FormSection title="Expiry" hint="When stock starts showing as near expiry, and clearing out what has expired." icon={CalendarClock}>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-[13px] text-muted-foreground tabular-nums">
                  Near-expiry warning starts {count(settings.nearExpiryDaysMedicine)} days ahead for medicines,{' '}
                  {count(settings.nearExpiryDaysCosmeceutical)} for cosmeceuticals and{' '}
                  {count(settings.nearExpiryDaysConsumable)} for consumables.
                </p>
                {canQuarantine && (
                  <button
                    onClick={() => void runQuarantine()}
                    disabled={isQuarantining}
                    className={`${buttonClass.secondary} text-warning-emphasis`}
                    title="Moves every expired batch off the sellable shelf, so the counter cannot bill it."
                  >
                    {isQuarantining ? 'Running…' : 'Take expired stock off the shelf'}
                  </button>
                )}
              </div>
            </FormSection>

            <div className="sticky bottom-0 flex justify-end rounded-xl border border-border bg-card/95 px-5 py-3 shadow-xs backdrop-blur">
              <button onClick={() => void saveSettings()} disabled={isSavingSettings} className={buttonClass.primary}>
                <Save className="w-4 h-4" /> {isSavingSettings ? 'Saving…' : 'Save counter settings'}
              </button>
            </div>
          </div>
        ))}

      {/* Discounts */}
      {activeTab === 'discounts' && (
        <div className="grid grid-cols-1 xl:grid-cols-[1fr_24rem] gap-4 items-start">
          <FormSection
            title="Discount limits by role"
            hint="The most each role may take off a bill, and from where a PIN is needed. Blank means no limit."
            icon={Sliders}
          >
            {!canSetCaps ? (
              <p className="text-[13px] text-muted-foreground py-6 text-center">
                {permissionHelp('set discount limits', currentUser?.role, ['tenant:pharmacy.inventory:stock'])}
              </p>
            ) : (
              <CapTable
                roleNames={roleNames}
                policies={policies}
                onSaved={() => void loadPolicies()}
              />
            )}
          </FormSection>

          <FormSection
            title="Your approval PIN"
            hint="Typed at the counter to allow a discount past someone's limit."
            icon={Key}
          >
            {!canBill ? (
              <p className="text-[13px] text-muted-foreground py-6 text-center">
                {permissionHelp('set an approval PIN', currentUser?.role, ['tenant:pharmacy.dispensing:issue'])}
              </p>
            ) : (
              <div className="space-y-4">
                <Notice
                  tone={pinStatus?.isSet && !pinLocked ? 'success' : 'warning'}
                  icon={pinStatus?.isSet && !pinLocked ? Check : undefined}
                  className="font-medium"
                >
                  {pinLocked
                    ? `Locked after too many wrong tries — usable again at ${formatDateTime(pinStatus?.lockedUntil)}.`
                    : pinStatus?.isSet
                      ? `Your PIN is set${pinStatus.setAt ? ` (since ${formatDate(pinStatus.setAt)})` : ''}.`
                      : 'No PIN yet — set one to approve discounts past a limit.'}
                </Notice>

                <form onSubmit={savePin} className="flex items-end gap-2">
                  <Field label={pinStatus?.isSet ? 'New PIN' : 'PIN'} hint="4 to 6 digits." className="flex-1">
                    <input
                      type="password"
                      inputMode="numeric"
                      minLength={4}
                      maxLength={6}
                      value={newPin}
                      onChange={(event) => setNewPin(event.target.value.replace(/\D/g, ''))}
                      className={`${inputClass} tabular-nums text-center tracking-widest`}
                    />
                  </Field>
                  <button type="submit" disabled={isSavingPin || newPin.length < 4} className={`${buttonClass.primary} mb-6`}>
                    {isSavingPin ? 'Saving…' : pinStatus?.isSet ? 'Replace' : 'Set PIN'}
                  </button>
                </form>
                <p className="text-xs leading-snug text-muted-foreground">
                  Not a second password — you are already signed in. It records that you stood at the
                  counter and agreed to the discount.
                </p>
              </div>
            )}
          </FormSection>
        </div>
      )}

      {/* Warehouse: its own tab, because a switch reshapes every pharmacy and is saved on its own. */}
      {activeTab === 'warehouse' &&
        canSetWarehouse &&
        (!settings ? (
          <div className="glass-panel p-12 rounded-2xl border border-border bg-card text-center text-xs text-muted-foreground">
            <Loader2 className="w-5 h-5 animate-spin mx-auto mb-2 text-primary-emphasis" />
            Loading warehouse setting…
          </div>
        ) : (
          <WarehouseManagementPanel settings={settings} />
        ))}

      {/* Identity */}
      {activeTab === 'appearance' && <AppearanceSettingsPanel canEdit={canSetAppearance} />}

      {activeTab === 'identity' && <GstIdentityPanel canEdit={canSetCaps} onSaved={() => window.location.reload()} />}

      {/* Access */}
      {activeTab === 'access' && (
        <div className="space-y-4">
          <Notice tone="warning">
            Roles and staff belong to the main Klinivate admin app and are shown here read-only.
            Editing them in two places is how they end up disagreeing.
          </Notice>

          <div className="glass-panel p-5 rounded-2xl border border-border bg-card space-y-3">
            <h3 className="font-bold text-foreground text-sm border-b border-border pb-2">
              What your role can do here
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-xs">
              {ALL_PERMISSIONS.map((permission) => {
                const granted = permission.slugs.some((slug) => permissionSlugs.includes(slug));
                return (
                  <div
                    key={permission.key}
                    className="flex items-start gap-2 p-2.5 bg-background border border-border rounded-xl"
                  >
                    {granted ? (
                      <Check className="w-4 h-4 text-success-emphasis shrink-0 mt-0.5" />
                    ) : (
                      <X className="w-4 h-4 text-muted-foreground shrink-0 mt-0.5" />
                    )}
                    <div className="min-w-0">
                      <div
                        className={`font-bold ${granted ? 'text-foreground' : 'text-muted-foreground'}`}
                      >
                        {permission.label}
                      </div>
                      <div className="text-[11px] text-muted-foreground">{permission.description}</div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="glass-panel p-5 rounded-2xl border border-border bg-card space-y-3">
            <h3 className="font-bold text-foreground text-sm border-b border-border pb-2">
              Clinic staff ({count(usersList.length)})
            </h3>
            {usersList.length === 0 ? (
              <p className="text-xs text-muted-foreground py-6 text-center">
                No staff directory available for your role.
              </p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2 text-xs">
                {staffPage.pageRows.map((staff) => (
                  <div
                    key={staff.id}
                    className="p-3 bg-background border border-border rounded-xl flex items-center gap-2.5"
                  >
                    <div className="w-8 h-8 rounded-lg bg-card border border-border flex items-center justify-center font-bold text-primary-emphasis shrink-0">
                      {staff.avatarText}
                    </div>
                    <div className="min-w-0">
                      <div className="font-bold text-foreground truncate flex items-center gap-1.5">
                        <User className="w-3 h-3 text-muted-foreground shrink-0" />
                        {staff.name}
                      </div>
                      <div className="text-[11px] text-muted-foreground truncate">{staff.role}</div>
                    </div>
                    <span
                      className={`ml-auto px-2 py-0.5 rounded text-[11px] font-black border shrink-0 ${
                        staff.isActive
                          ? 'bg-success/20 text-success-emphasis border-success/40'
                          : 'bg-muted text-muted-foreground border-border'
                      }`}
                    >
                      {staff.isActive ? 'ACTIVE' : 'OFF'}
                    </span>
                  </div>
                ))}
              </div>
            )}
            <Pagination
              page={staffPage.page}
              pageSize={staffPage.pageSize}
              total={staffPage.total}
              onPageChange={staffPage.setPage}
              onPageSizeChange={staffPage.setPageSize}
              pageSizeOptions={[12, 24, 48, 96]}
              noun="staff"
              className="px-0 pb-0"
            />
          </div>
        </div>
      )}

      {!canBill && !canSetCaps && !canQuarantine && !canSeeAccess && (
        <div className="glass-panel p-8 rounded-2xl border border-border bg-card text-center space-y-2">
          <Lock className="w-10 h-10 mx-auto text-muted-foreground" />
          <h2 className="text-foreground font-bold">Nothing here is available to your role</h2>
        </div>
      )}
    </div>
  );
}

/**
 * Warehouse management: off (each pharmacy receives its own stock), Godown
 * (deliveries go into a godown that supplies the pharmacies) or Hub (one
 * master pharmacy receives everything and supplies the others). Saved on its
 * own, because switching reshapes every pharmacy and the server may refuse it
 * (a godown still holding stock, requisitions still open); the page then
 * reloads so every screen follows the new mode.
 */
function WarehouseManagementPanel({ settings }: { settings: PosSettings }) {
  const toast = useToast();
  const savedEnabled = Boolean(settings.warehouseManagementEnabled);
  const savedMode = settings.warehouseMode ?? 'godown';
  const savedHubId = settings.hubPharmacyId ?? '';
  const [enabled, setEnabled] = useState(savedEnabled);
  const [mode, setMode] = useState<'godown' | 'hub'>(savedMode);
  const [hubId, setHubId] = useState(savedHubId);
  // Godown to Hub: move what the godowns hold into the hub as part of the switch.
  const [moveStockToHub, setMoveStockToHub] = useState(false);
  const [pharmacies, setPharmacies] = useState<Array<{ id: string; name: string }>>([]);
  const [isSaving, setIsSaving] = useState(false);
  // Why the last save was refused, kept on screen until the choice changes: a
  // toast is gone before a long reason (stock still in a godown) is read.
  const [refusal, setRefusal] = useState<string | null>(null);

  const dirty =
    enabled !== savedEnabled ||
    (enabled && mode !== savedMode) ||
    (enabled && mode === 'hub' && hubId !== savedHubId);
  const godownToHub = savedEnabled && savedMode === 'godown' && enabled && mode === 'hub';
  const hubName = pharmacies.find((pharmacy) => pharmacy.id === hubId)?.name;
  // A new choice clears the last refusal.
  const choose =
    <T,>(set: (value: T) => void) =>
    (value: T) => {
      set(value);
      setRefusal(null);
    };

  const loadPharmacies = useCallback(async () => {
    const rows = await apiGetSafe<Array<{ id: string; name: string }>>('/pharmacy/pharmacies/options', []);
    setPharmacies(rows.map((row) => ({ id: row.id, name: row.name })));
  }, []);
  useLoadEffect(loadPharmacies, [loadPharmacies]);

  const save = async () => {
    if (enabled && mode === 'hub' && !hubId) {
      toast.error('Choose the master pharmacy (hub).');
      return;
    }
    setIsSaving(true);
    try {
      await posApi.updateSettings({
        warehouseManagementEnabled: enabled,
        ...(enabled ? { warehouseMode: mode } : {}),
        ...(enabled && mode === 'hub' ? { hubPharmacyId: hubId } : {}),
        ...(godownToHub && moveStockToHub ? { moveGodownStockToHub: true } : {}),
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'The change was refused.';
      setRefusal(message);
      toast.error(message);
      setIsSaving(false);
      return;
    }
    toast.success(
      enabled
        ? mode === 'godown'
          ? 'Warehouse management on: deliveries go into the godown.'
          : 'Warehouse management on: the hub receives all stock.'
        : 'Warehouse management off: each pharmacy receives its own stock.',
    );
    if (godownToHub && moveStockToHub) {
      toast.success(`Godown stock moved to ${hubName ?? 'the hub'}; each batch is on the stock ledger as a received transfer.`);
    }
    window.location.reload();
  };

  return (
    <div className="space-y-4">
    <FormSection
      title="Warehouse management"
      hint="Where stock is received and how pharmacies get it. Every godown list, picker and screen follows this."
      icon={Warehouse}
    >
      <div className="space-y-4">
        <SwitchRow
          on={enabled}
          onChange={choose(setEnabled)}
          title="Enable warehouse management"
          detail={
            enabled
              ? 'Stock is received centrally and pharmacies get it through Internal Supply.'
              : 'Off: no godown anywhere. Each pharmacy receives its own stock.'
          }
        />
        {enabled && (
          <FormGrid columns={2}>
            <Field label="Mode" required>
              <SelectBox value={mode} onChange={choose((value: string) => setMode(value as 'godown' | 'hub'))}
                aria-label="Warehouse mode">
                <option value="godown">Godown — deliveries go into a godown</option>
                <option value="hub">Hub — one master pharmacy receives everything</option>
              </SelectBox>
            </Field>
            {mode === 'hub' ? (
              <Field
                label="Master pharmacy (hub)"
                required
                hint={
                  pharmacies.length === 0
                    ? 'No pharmacy to choose yet. Add one under Administration → Pharmacies (turn on multiple pharmacies there first), then come back.'
                    : undefined
                }
              >
                <SelectBox value={hubId} onChange={choose(setHubId)} aria-label="Master pharmacy">
                  <option value="">Choose…</option>
                  {pharmacies.map((pharmacy) => (
                    <option key={pharmacy.id} value={pharmacy.id}>
                      {pharmacy.name}
                    </option>
                  ))}
                </SelectBox>
              </Field>
            ) : (
              <p className="self-end pb-2 text-xs text-muted-foreground">
                Godowns are managed under Master → Warehouses. With none yet, a &ldquo;Main Godown&rdquo; is created.
              </p>
            )}
          </FormGrid>
        )}
        {godownToHub && (
          <SwitchRow
            on={moveStockToHub}
            onChange={choose(setMoveStockToHub)}
            title="Move all godown stock to the hub"
            detail={`Every batch in every godown moves to ${hubName ?? 'the hub'} as part of this switch, each as a transfer received on the spot, so the stock ledger shows where it went. Leave unticked to move stock yourself first.`}
          />
        )}
        {refusal ? (
          <div
            role="alert"
            className="rounded-lg border border-danger/40 bg-danger/10 px-3.5 py-2.5 text-[13px] text-danger-emphasis"
          >
            <span className="font-semibold">Not saved — still {savedEnabled ? (savedMode === 'hub' ? 'Hub' : 'Godown') : 'off'}.</span>{' '}
            {refusal}
          </div>
        ) : dirty ? (
          <p className="rounded-lg border border-warning/40 bg-warning/10 px-3.5 py-2.5 text-[13px] text-warning-emphasis">
            Not saved yet. Click &ldquo;Save warehouse setting&rdquo; below to apply it.
          </p>
        ) : null}
        <p className="text-xs text-muted-foreground">
          Switching away from Godown needs every godown empty and no requisition or dispatch open. Stock moves only
          when you tick &ldquo;Move all godown stock to the hub&rdquo; while switching to Hub.
        </p>
      </div>
    </FormSection>
    <div className="sticky bottom-0 flex justify-end rounded-xl border border-border bg-card/95 px-5 py-3 shadow-xs backdrop-blur">
      <button onClick={() => void save()} disabled={isSaving || !dirty} className={buttonClass.primary}>
        <Save className="w-4 h-4" /> {isSaving ? 'Saving…' : 'Save warehouse setting'}
      </button>
    </div>
    </div>
  );
}

function SwitchRow({
  on,
  onChange,
  title,
  detail,
  disabled,
}: {
  on: boolean;
  onChange: (next: boolean) => void;
  title: string;
  detail: string;
  disabled?: boolean;
}) {
  return (
    <label
      className={`flex items-start gap-3 rounded-lg border border-border px-3.5 py-2.5 ${
        disabled ? 'opacity-60' : 'cursor-pointer hover:bg-muted/30'
      }`}
    >
      <input
        type="checkbox"
        checked={on}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
        className="mt-0.5 h-4 w-4 shrink-0 accent-primary disabled:cursor-not-allowed"
      />
      <span className="text-[13px] leading-snug">
        <span className="font-semibold text-foreground">{title}</span>
        <span className="block text-muted-foreground">{detail}</span>
      </span>
    </label>
  );
}

/**
 * The bill itself, in the paper size and template chosen above, filled with a
 * sample sale and this branch's own details. Drawn by the same component the
 * counter prints and downloads with, so what is seen here is what prints.
 */
function ReceiptPreview({
  footer,
  taxLabel,
  invoiceNumber,
  profile,
  paper,
  template,
  showHsnSummary,
}: {
  footer: string;
  taxLabel: string;
  invoiceNumber: string;
  profile: GstProfile;
  paper: string;
  template?: string;
  showHsnSummary: boolean;
}) {
  const format = toReceiptFormat(paper, 'A4');
  const layout = toInvoiceTemplate(template);
  const [large, setLarge] = useState(false);
  const model = useMemo(
    () =>
      buildInvoicePrintModel(
        sampleInvoiceJson({
          legalName: profile.legalName,
          tradeName: profile.tradeName,
          gstin: profile.gstin,
          stateCode: profile.stateCode,
          address: formatGstAddress(profile),
          cin: profile.cin,
          upiId: profile.upiId,
          terms: profile.invoiceTerms,
          drugLicenceForms: [
            { form: '20', number: profile.drugLicense20 },
            { form: '20B', number: profile.drugLicense20B },
            { form: '21', number: profile.drugLicense21 },
            { form: '21B', number: profile.drugLicense21B },
          ],
          invoiceNumber,
          invoiceDate: todayIso(),
        }),
      ),
    [profile, invoiceNumber],
  );

  return (
    <div aria-label="Receipt preview" className={`self-start ${large ? 'xl:col-span-2' : ''}`}>
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <p className="text-[13px] font-medium text-foreground">
          Preview{' '}
          <span className="font-normal text-muted-foreground">
            · {format === 'THERMAL_80' ? 'Thermal 80 mm' : `${format}, ${INVOICE_TEMPLATE_LABELS[layout].name}`} · sample bill
          </span>
        </p>
        <button
          type="button"
          onClick={() => setLarge((value) => !value)}
          className="text-[12px] font-medium text-primary hover:underline"
        >
          {large ? 'Smaller' : 'Larger'}
        </button>
      </div>
      <div className="max-h-[42rem] overflow-y-auto rounded-md border border-border bg-muted/40 p-2">
        <ScaledToFit>
          <InvoicePrint
            model={model}
            format={format}
            template={layout}
            showHsnSummary={showHsnSummary}
            text={{ footerText: footer, taxLabel }}
          />
        </ScaledToFit>
      </div>
    </div>
  );
}

/** Shrinks its content to the width it is given, never enlarging it, and centres it. */
function ScaledToFit({ children }: { children: React.ReactNode }) {
  const outer = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ scale: 1, offset: 0, height: 0 });

  useLayoutEffect(() => {
    const measure = () => {
      if (!outer.current || !inner.current) return;
      const available = outer.current.clientWidth;
      const width = inner.current.scrollWidth;
      const scale = width > 0 ? Math.min(1, available / width) : 1;
      const next = {
        scale,
        offset: Math.max(0, (available - width * scale) / 2),
        height: inner.current.scrollHeight * scale,
      };
      setBox((previous) =>
        previous.scale === next.scale && previous.offset === next.offset && previous.height === next.height
          ? previous
          : next,
      );
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(outer.current!);
    observer.observe(inner.current!);
    return () => observer.disconnect();
  }, []);

  return (
    <div ref={outer} style={{ height: box.height || undefined }}>
      <div
        ref={inner}
        className="w-max shadow-sm"
        style={{ transform: `scale(${box.scale})`, transformOrigin: 'top left', marginLeft: box.offset }}
      >
        {children}
      </div>
    </div>
  );
}

/**
 * Every role on one screen, each with its limit written as the counter
 * reads it. A row is edited in place; the strictest limit among a person's
 * roles is the one that applies at checkout.
 */
function CapTable({
  roleNames,
  policies,
  onSaved,
}: {
  roleNames: string[];
  policies: DiscountPolicy[];
  onSaved: () => void;
}) {
  const toast = useToast();
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState<CapDraft>({ max: '', pinAbove: '' });
  const [isSaving, setIsSaving] = useState(false);

  const byRole = new Map(policies.map((policy) => [policy.roleName.trim().toLowerCase(), policy]));
  // Roles from the list, plus any capped name the list no longer has.
  const names = [
    ...roleNames,
    ...policies.map((policy) => policy.roleName).filter((name) => !roleNames.some((role) => role.toLowerCase() === name.toLowerCase())),
  ];
  const problems = capProblems(draft);

  const open = (role: string) => {
    const policy = byRole.get(role.toLowerCase());
    setEditing(role);
    setDraft({
      max: policy?.isActive ? String(policy.maxDiscountPercent) : '',
      pinAbove:
        policy?.isActive && policy.requiresApprovalAbovePercent !== null ? String(policy.requiresApprovalAbovePercent) : '',
    });
  };

  const save = async (role: string, remove = false) => {
    if (!remove && Object.keys(problems).length > 0) return;
    setIsSaving(true);
    const policy = byRole.get(role.toLowerCase());
    const saved = await toast.run(
      () =>
        apiPut('/pharmacy/discount-policies', {
          roleName: role,
          maxDiscountPercent: remove ? (policy?.maxDiscountPercent ?? 0) : Number(draft.max),
          ...(remove || draft.pinAbove.trim() === '' ? {} : { requiresApprovalAbovePercent: Number(draft.pinAbove) }),
          isActive: !remove,
        }),
      {
        success: remove ? `Limit removed for ${role}.` : `Limit saved for ${role}.`,
        failure: 'Could not save the limit.',
      },
    );
    setIsSaving(false);
    if (saved !== null) {
      setEditing(null);
      onSaved();
    }
  };

  if (names.length === 0) {
    return <p className="py-6 text-center text-[13px] text-muted-foreground">No roles found for this clinic.</p>;
  }

  return (
    <div className="space-y-3">
      <ul className="divide-y divide-border rounded-lg border border-border">
        {names.map((role) => {
          const policy = byRole.get(role.toLowerCase());
          const active = policy?.isActive ? policy : null;
          const isOpen = editing === role;
          return (
            <li key={role} className="px-3.5 py-2.5">
              <div className="flex flex-wrap items-center gap-3">
                <span className="min-w-[8rem] text-[13px] font-semibold text-foreground">{role}</span>
                {!isOpen && (
                  <>
                    <span className={`flex-1 text-[13px] ${active ? 'text-foreground' : 'text-muted-foreground'}`}>
                      {describeCap(active?.maxDiscountPercent ?? null, active?.requiresApprovalAbovePercent ?? null)}
                    </span>
                    <button type="button" onClick={() => open(role)} className="text-xs font-semibold text-info hover:underline">
                      {active ? 'Change' : 'Set a limit'}
                    </button>
                  </>
                )}
              </div>
              {isOpen && (
                <div className="mt-2.5 space-y-2">
                  <div className="flex flex-wrap items-start gap-4 text-[13px]">
                    <Field label="Can give up to" error={problems.max}>
                      <div className="flex w-28 items-center gap-1.5">
                        <input
                          value={draft.max}
                          onChange={(event) => setDraft({ ...draft, max: event.target.value })}
                          inputMode="decimal"
                          autoFocus
                          className={`${inputClass} tabular-nums`}
                        />
                        <span>%</span>
                      </div>
                    </Field>
                    <Field label="PIN needed above" error={problems.pinAbove} hint="Blank: never.">
                      <div className="flex w-28 items-center gap-1.5">
                        <input
                          value={draft.pinAbove}
                          onChange={(event) => setDraft({ ...draft, pinAbove: event.target.value })}
                          inputMode="decimal"
                          placeholder="—"
                          className={`${inputClass} tabular-nums`}
                        />
                        <span>%</span>
                      </div>
                    </Field>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void save(role)}
                      disabled={isSaving || Object.keys(problems).length > 0}
                      className={buttonClass.primary}
                    >
                      Save
                    </button>
                    <button type="button" onClick={() => setEditing(null)} className={buttonClass.secondary}>
                      Cancel
                    </button>
                    {active && (
                      <button
                        type="button"
                        onClick={() => void save(role, true)}
                        disabled={isSaving}
                        className="ml-auto text-xs font-semibold text-danger-emphasis hover:underline"
                      >
                        Remove limit
                      </button>
                    )}
                  </div>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      <p className="text-xs leading-snug text-muted-foreground">
        Someone with two roles gets the stricter limit of the two.
      </p>
    </div>
  );
}

/** The terms a branch prints when it sets none; the server's `invoiceTermsFor`. */
function defaultTermsPreview(place: string | null | undefined): string {
  return [
    '1. Goods once sold will not be taken back or exchanged, except as the law permits.',
    '2. Please check the medicine, batch and expiry date before leaving the counter.',
    '3. Prescription medicines are dispensed only against a valid prescription.',
    `4. Subject to ${place?.trim() || 'local'} jurisdiction.`,
  ].join('\n');
}

function GstIdentityPanel({ canEdit, onSaved }: { canEdit: boolean; onSaved: () => void }) {
  const { gstProfile, activeBranch } = useRBAC();
  const toast = useToast();
  const [edits, setEdits] = useState<Partial<GstProfile> | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [showProblems, setShowProblems] = useState(false);

  // The stored profile is the source of truth; local edits sit on top of it
  // until they are saved.
  const form: GstProfile = withStateFromGstin({ ...gstProfile, ...(edits ?? {}) });
  const problems = identityProblems({
    legalName: form.legalName ?? '',
    gstin: form.gstin ?? '',
    stateCode: form.stateCode ?? '',
    pincode: form.pincode ?? '',
    invoicePrefix: form.invoicePrefix ?? '',
  });
  const errorOf = (key: keyof typeof problems) => (showProblems ? problems[key] : undefined);

  const set = <K extends keyof GstProfile>(key: K, value: GstProfile[K]) =>
    setEdits((prev) => ({ ...(prev ?? {}), [key]: value }));

  /** A complete GSTIN carries its state; fill it, and its name, when blank. */
  const setGstin = (value: string) => {
    const gstin = value.toUpperCase();
    const state = stateFromGstin(gstin);
    setEdits((prev) => ({
      ...(prev ?? {}),
      gstin,
      ...(state && !form.stateCode ? { stateCode: state.code } : {}),
      ...(state && !form.state ? { state: state.name } : {}),
    }));
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (Object.keys(problems).length > 0) {
      setShowProblems(true);
      toast.error('Check the highlighted fields.');
      return;
    }
    setIsSaving(true);
    const saved = await toast.run(
      () =>
        financeApi.upsertGstProfile({
          ...(activeBranch.branchId ? { branchId: activeBranch.branchId } : {}),
          legalName: form.legalName.trim(),
          tradeName: form.tradeName ?? undefined,
          // Blank is left out, which the API stores as "none".
          gstin: form.gstin?.trim() || undefined,
          stateCode: form.stateCode?.trim() || undefined,
          addressLine: form.addressLine ?? undefined,
          city: form.city ?? undefined,
          state: form.state ?? undefined,
          pincode: form.pincode ?? undefined,
          drugLicense20B: form.drugLicense20B ?? undefined,
          drugLicense21B: form.drugLicense21B ?? undefined,
          drugLicense20: form.drugLicense20 ?? undefined,
          drugLicense21: form.drugLicense21 ?? undefined,
          invoiceTerms: form.invoiceTerms?.trim() || undefined,
          cin: form.cin?.trim() || undefined,
          upiId: form.upiId?.trim() || undefined,
          invoicePrefix: form.invoicePrefix.trim().toUpperCase(),
          priceIncludesGst: form.priceIncludesGst,
          roundToRupee: form.roundToRupee,
          // A save replaces the whole profile, so what this form does not show
          // is sent back as stored.
          hsnDigits: form.hsnDigits,
          deliveryChargeGstPercent: Number(form.deliveryChargeGstPercent ?? 0),
          eInvoiceEnabled: form.eInvoiceEnabled,
        }),
      { success: 'Billing identity saved.', failure: 'Could not save the identity.' },
    );
    setIsSaving(false);
    if (saved) {
      setEdits(null);
      onSaved();
    }
  };

  const stateName = GST_STATE_OPTIONS.find((option) => option.code === form.stateCode)?.name;

  return (
    <form onSubmit={submit} className="space-y-4">
      <FormSection
        title={`Who bills — ${activeBranch.name}`}
        hint="Printed at the top of every tax invoice from this branch."
        icon={ShieldCheck}
      >
        <FormGrid columns={2}>
          <Field label="Registered name" required error={errorOf('legalName')} hint="As on the GST certificate.">
            <input disabled={!canEdit} value={form.legalName} onChange={(event) => set('legalName', event.target.value)} className={inputClass} />
          </Field>
          <Field label="Shop name" hint="Optional, if it trades under another name.">
            <input disabled={!canEdit} value={form.tradeName ?? ''} onChange={(event) => set('tradeName', event.target.value)} className={inputClass} />
          </Field>
          <Field label="GSTIN" error={errorOf('gstin')} hint="Fills the state below.">
            <input
              disabled={!canEdit}
              value={form.gstin ?? ''}
              onChange={(event) => setGstin(event.target.value)}
              maxLength={15}
              placeholder="24AADCS3124K1ZN"
              className={`${inputClass} tabular-nums uppercase placeholder:normal-case`}
            />
          </Field>
          <Field label="State" error={errorOf('stateCode')}>
            <SelectBox
              disabled={!canEdit}
              value={form.stateCode ?? ''}
              onChange={(value) => {
                const name = GST_STATE_OPTIONS.find((option) => option.code === value)?.name ?? null;
                setEdits((prev) => ({ ...(prev ?? {}), stateCode: value || null, state: name }));
              }}
            >
              <option value="">Not set</option>
              {GST_STATE_OPTIONS.map((option) => (
                <option key={option.code} value={option.code}>
                  {option.code} · {option.name}
                </option>
              ))}
            </SelectBox>
          </Field>
          <Field label="Address" span={2}>
            <input disabled={!canEdit} value={form.addressLine ?? ''} onChange={(event) => set('addressLine', event.target.value)} className={inputClass} />
          </Field>
          <Field label="City">
            <input disabled={!canEdit} value={form.city ?? ''} onChange={(event) => set('city', event.target.value)} className={inputClass} />
          </Field>
          <Field label="PIN code" error={errorOf('pincode')} hint={stateName ? `State: ${stateName}` : undefined}>
            <input
              disabled={!canEdit}
              value={form.pincode ?? ''}
              onChange={(event) => set('pincode', event.target.value)}
              inputMode="numeric"
              maxLength={6}
              className={`${inputClass} tabular-nums`}
            />
          </Field>
        </FormGrid>
      </FormSection>

      <FormSection
        title="Company identity"
        hint="A private or public limited company prints its Corporate Identity Number on every bill. Leave blank for a proprietorship or partnership."
        icon={Shield}
      >
        <Field label="CIN" hint="21 characters, e.g. U85320DL2017PTC322727.">
          <input
            disabled={!canEdit}
            value={form.cin ?? ''}
            onChange={(event) => set('cin', event.target.value.toUpperCase())}
            maxLength={21}
            className={`${inputClass} tabular-nums uppercase`}
          />
        </Field>
      </FormSection>

      <FormSection
        title="Payments"
        hint="With a UPI ID, every bill from this branch prints a Scan to pay QR. When the bill has a balance due, the QR asks for exactly that amount."
        icon={Shield}
      >
        <Field label="UPI ID" hint="As your bank or UPI app shows it, e.g. twachapharmacy@okhdfcbank. Leave blank for no QR.">
          <input
            disabled={!canEdit}
            value={form.upiId ?? ''}
            onChange={(event) => set('upiId', event.target.value.trim())}
            maxLength={100}
            className={inputClass}
          />
        </Field>
      </FormSection>

      <FormSection title="Drug licences" hint="Printed on every bill, as the Drugs and Cosmetics Rules require." icon={Shield}>
        <FormGrid columns={4}>
          {(
            [
              ['drugLicense20B', 'Form 20B'],
              ['drugLicense21B', 'Form 21B'],
              ['drugLicense20', 'Form 20'],
              ['drugLicense21', 'Form 21'],
            ] as const
          ).map(([key, label]) => (
            <Field key={key} label={label}>
              <input disabled={!canEdit} value={form[key] ?? ''} onChange={(event) => set(key, event.target.value)} className={`${inputClass} tabular-nums`} />
            </Field>
          ))}
        </FormGrid>
      </FormSection>

      <FormSection
        title="Terms & conditions"
        hint="Printed on every bill from this branch. Terms follow the state you trade in - jurisdiction, returns - so each branch keeps its own."
        icon={ReceiptText}
      >
        <Field label="Terms printed on the bill" hint="Leave blank to print the standard terms with this branch's city as the jurisdiction.">
          <textarea
            rows={5}
            disabled={!canEdit}
            value={form.invoiceTerms ?? ''}
            placeholder={defaultTermsPreview(form.city || form.state)}
            onChange={(event) => set('invoiceTerms', event.target.value)}
            className={textareaClass}
          />
        </Field>
      </FormSection>

      <FormSection title="Bills & prices" hint="How this branch numbers its bills and treats MRP." icon={ReceiptText}>
        <div className="space-y-5">
          <FormGrid columns={2}>
            <Field label="Bill number prefix" required error={errorOf('invoicePrefix')} hint="Letters, digits or hyphens, up to 12.">
              <input
                disabled={!canEdit}
                value={form.invoicePrefix ?? ''}
                onChange={(event) => set('invoicePrefix', event.target.value.toUpperCase())}
                maxLength={12}
                className={`${inputClass} font-mono uppercase`}
              />
            </Field>
            <Field
              label="GST on delivery charge"
              hint="Ask your accountant. Taxed, the charge is read as including the GST, so the patient pays the same."
            >
              <SelectBox
                disabled={!canEdit}
                value={String(Number(form.deliveryChargeGstPercent ?? 0))}
                onChange={(value) => set('deliveryChargeGstPercent', Number(value))}
              >
                <option value="0">Not taxed (pass-through)</option>
                <option value="18">18% · SAC 9968</option>
                <option value="12">12%</option>
                <option value="5">5%</option>
              </SelectBox>
            </Field>
            <div>
              <span className="mb-1.5 block text-[13px] font-medium text-foreground">Next bill looks like</span>
              <p className="flex h-10 items-center rounded-lg border border-dashed border-border bg-muted/40 px-3 font-mono text-sm text-primary-emphasis">
                {invoiceNumberPreview(form.invoicePrefix ?? '', todayIso())}
              </p>
            </div>
          </FormGrid>
          <div className="flex flex-wrap gap-2">
            <Toggle label="MRP includes GST" on={form.priceIncludesGst} onChange={(next) => set('priceIncludesGst', next)} disabled={!canEdit} />
            <Toggle label="Round bills to the rupee" on={form.roundToRupee} onChange={(next) => set('roundToRupee', next)} disabled={!canEdit} />
          </div>
        </div>
      </FormSection>

      {canEdit ? (
        <div className="sticky bottom-0 flex justify-end rounded-xl border border-border bg-card/95 px-5 py-3 shadow-xs backdrop-blur">
          <button type="submit" disabled={isSaving} className={buttonClass.primary}>
            <Save className="w-4 h-4" /> {isSaving ? 'Saving…' : 'Save billing identity'}
          </button>
        </div>
      ) : (
        <Notice tone="muted" icon={Lock}>
          Only someone who manages stock can change the billing identity.
        </Notice>
      )}
    </form>
  );
}
