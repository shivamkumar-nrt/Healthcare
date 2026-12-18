'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Check, Loader2, Package } from 'lucide-react';
import { useToast } from '@/lib/toast';
import {
  financeApi,
  inventoryApi,
  locationMastersApi,
  mastersApi,
  purchaseApi,
  type Medicine,
  type StorageNode,
} from '@/lib/pharmacyApi';
import { placementsApi, type ItemPlacement } from '@/lib/api/placementsApi';
import { draftFromPlacements, placementPayload, setPrimaryPlacement, shelfChoices } from '@/lib/itemPlacements';
import { storageRows } from '@/lib/locationMasters';
import { useRBAC } from '@/lib/rbacStore';
import { MasterField } from '@/components/MasterField';
import { HsnFormModal } from '@/components/masters/HsnMaster';
import {
  ReceivingLocationSelect,
  hasReceivingChoice,
  useReceivingLocations,
} from '@/app/(app)/purchase/orders/purchaseParts';
import {
  Affix,
  Field,
  FormGrid,
  Modal,
  Notice,
  QtyUnit,
  SelectBox,
  Toggle,
  buttonClass,
  compactInputClass,
  inputClass,
} from '@/components/ui/form';
import {
  batchPriceError,
  batchPricePayload,
  batchPriceRows,
  changeBatchPrice,
  isBatchPriceChanged,
  type BatchPriceField,
  type BatchPriceRow,
} from '@/lib/batchPrices';
import { describePackLadder, expiryWarning, marginView } from '@/lib/itemForm';
import { countOf, formatDate, money, todayIso, unitWord } from '@/lib/format';
import {
  SCHEDULE_OPTIONS,
  STANDARD_CATEGORIES,
  STANDARD_DOSAGE_FORMS,
  STANDARD_HSN,
  STANDARD_STORAGE_CONDITIONS,
  STANDARD_THERAPEUTIC_CLASSES,
  STANDARD_UNITS,
  isMedicineCategory,
  needsTherapeuticClass,
} from '@/lib/itemStandards';
import {
  GST_RATES,
  ITEM_KINDS,
  applyChange,
  draftFromMedicine,
  draftPayload,
  emptyDraft,
  essentialsProgress,
  levelUnitsPerPack,
  packRoundingNote,
  unitPriceFromPack,
  unitsPerPack,
  validateDraft,
  type DraftErrors,
  type DraftState,
  type ItemDraft,
  type ItemField,
} from '@/lib/itemDraft';

const HSN_DESCRIPTIONS = new Map(STANDARD_HSN.map((row) => [row.code, row.description]));
/** The HSN dropdown's "create" entry, never a real code (codes are digits). */
const NEW_HSN = '__new_hsn__';

/** "Shelf S1", or "Rack R1 · Cold cabinet" when the name says more than the code. */
function storageLabel(node: StorageNode): string {
  const name = node.name?.trim();
  return name && name.toLowerCase() !== node.code.toLowerCase() && name !== node.fullCode
    ? `${node.nodeType} ${node.code} · ${name}`
    : `${node.nodeType} ${node.code}`;
}

/**
 * New and edit item, one form, every section open.
 *
 * Basic details, pack type, tax and rules, the stock alert, and where it is
 * kept — plus, for a new item, any stock already on the shelf. The item has
 * no price of its own: each batch received brings its prices, and the latest
 * one's become the item's. Only opening stock is priced here, per pack as
 * printed; the server keeps it per unit. Every rule that ties one field to
 * another is in `itemDraft`.
 */
export function ItemFormModal({
  record = null,
  onClose,
  onSaved,
}: {
  record?: Medicine | null;
  onClose: () => void;
  onSaved: (saved: Medicine) => void;
}) {
  const toast = useToast();
  const isEdit = Boolean(record);

  const [state, setState] = useState<DraftState>(() => ({
    draft: record ? draftFromMedicine(record) : emptyDraft(),
    auto: new Set(),
    // An existing item's pack is its own; a dosage form never rewrites it.
    // Its "1x10" label is not on the form, so it is left to follow the count.
    touched: record
      ? new Set(['purchaseUnitLabel', 'unitsPerPurchaseUnit', 'salesUnitLabel', 'looseSaleAllowed'])
      : new Set(),
  }));
  const draft = state.draft;
  const [showErrors, setShowErrors] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  // Where opening stock goes, by the clinic's warehouse setting.
  const receiving = useReceivingLocations();
  const [suppliers, setSuppliers] = useState<Array<{ id: string; name: string }>>([]);
  const [taxRates, setTaxRates] = useState<
    Array<{ hsnCode: string; description: string; ratePercent: number; effectiveFrom: string }>
  >([]);
  const [creatingHsn, setCreatingHsn] = useState(false);
  const [brandMakers, setBrandMakers] = useState<Map<string, string>>(new Map());

  // The shelf comes from the branch's rack master and is saved as the item's
  // primary placement there; its printable code also fills `rackLocation`.
  const { activeClinicBranch, hasAccess } = useRBAC();
  const branchId = activeClinicBranch?.id ?? '';
  const canPlace = hasAccess('CAN_MANAGE_STOCK');
  const [shelves, setShelves] = useState<StorageNode[]>([]);
  // Rooms head the shelf list; an item is placed on a rack, shelf or bin.
  const [rooms, setRooms] = useState<StorageNode[]>([]);
  const roomsById = useMemo(() => new Map(rooms.map((room) => [room.id, room])), [rooms]);
  const [placements, setPlacements] = useState<ItemPlacement[]>([]);
  const [shelfId, setShelfId] = useState('');
  const [loadedShelfId, setLoadedShelfId] = useState('');

  // Editing an item: the prices of its batches in stock, per pack as printed.
  // They are stored per sales unit of the pack the item had when they were
  // received, so a pack change made in this same edit does not reprice them.
  const canSeeCosts = hasAccess('CAN_VIEW_COSTS');
  const priceUnits = record ? Math.max(1, Math.trunc(Number(record.unitsPerPurchaseUnit) || 1)) : 1;
  const pricePack = record?.purchaseUnitLabel?.trim() || 'pack';
  const priceUnitLabel = (record?.salesUnitLabel?.trim() || 'unit').toLowerCase();
  const [priceRows, setPriceRows] = useState<BatchPriceRow[]>([]);
  const [pricesLoaded, setPricesLoaded] = useState(false);

  useEffect(() => {
    if (!record) return;
    let cancelled = false;
    void inventoryApi.listBatches(record.id).then((batches) => {
      if (cancelled) return;
      setPriceRows(batchPriceRows(batches, priceUnits, { showCost: canSeeCosts }));
      setPricesLoaded(true);
    });
    return () => {
      cancelled = true;
    };
  }, [record, priceUnits, canSeeCosts]);

  const setPrice = (batchId: string, field: BatchPriceField, value: string) =>
    setPriceRows((rows) =>
      rows.map((row) => (row.batchId === batchId ? changeBatchPrice(row, field, value.replace(/[^0-9.]/g, '')) : row)),
    );
  const changedPrices = priceRows.filter(isBatchPriceChanged);

  useEffect(() => {
    // Safe reads: a picker that cannot load leaves the form saveable.
    void purchaseApi.supplierOptions().then(setSuppliers);
    void financeApi.taxRates().then((rows) =>
      setTaxRates(
        rows
          .filter((row) => row.isCurrent !== false && row.isActive !== false)
          .map((row) => ({
            hsnCode: String(row.hsnCode ?? ''),
            description: String(row.description ?? ''),
            ratePercent: Number(row.ratePercent ?? 0),
            effectiveFrom: String(row.effectiveFrom ?? ''),
          }))
          .filter((row) => row.hsnCode),
      ),
    );
    void mastersApi.list('brand', { limit: 200 }).then((page) =>
      setBrandMakers(
        new Map(
          page.rows
            .filter((brand) => brand.manufacturerName)
            .map((brand) => [brand.name.trim().toLowerCase(), brand.manufacturerName as string]),
        ),
      ),
    );
  }, []);

  useEffect(() => {
    if (!branchId) return;
    let cancelled = false;
    void (async () => {
      const [tree, current] = await Promise.all([
        locationMastersApi.storage({ branchId }),
        record ? placementsApi.list(record.id, branchId).catch(() => null) : Promise.resolve(null),
      ]);
      if (cancelled) return;
      setShelves(tree.filter((node) => node.nodeType !== 'Room'));
      setRooms(tree.filter((node) => node.nodeType === 'Room'));
      const kept = current?.placements ?? [];
      setPlacements(kept);
      const primary =
        kept.find((placement) => placement.isPrimary)?.storageLocationId ??
        tree.find((node) => record?.rackLocation && node.fullCode === record.rackLocation)?.id ??
        '';
      setShelfId(primary);
      setLoadedShelfId(kept.some((placement) => placement.storageLocationId === primary) ? primary : '');
    })();
    return () => {
      cancelled = true;
    };
  }, [branchId, record]);

  // The rack tree in order, each shelf under its rack and grouped by room.
  const shelfOptions = useMemo(() => {
    const offered = new Set(
      shelfChoices(shelves, { current: shelfId ? [shelfId] : [], coldChainOnly: false }).map((node) => node.id),
    );
    const byId = new Map(shelves.map((node) => [node.id, node]));
    const roomOf = (node: StorageNode): StorageNode | null => {
      let at: StorageNode | undefined = node;
      while (at?.parentId) at = byId.get(at.parentId) ?? roomsById.get(at.parentId);
      return at && at.nodeType === 'Room' ? at : null;
    };
    return storageRows(shelves)
      .filter((row) => offered.has(row.node.id))
      .map(({ node, depth }) => ({ node, depth, room: roomOf(node) }));
  }, [shelves, shelfId, roomsById]);

  const context = useMemo(
    () => ({
      gstForHsn: (hsn: string) => taxRates.find((row) => row.hsnCode === hsn)?.ratePercent ?? null,
      manufacturerOfBrand: (brand: string) => brandMakers.get(brand.trim().toLowerCase()) ?? null,
    }),
    [taxRates, brandMakers],
  );

  const set = <K extends ItemField>(key: K, value: ItemDraft[K]) =>
    setState((current) => applyChange(current, key, value, context));

  const errors: DraftErrors = useMemo(
    () =>
      validateDraft(draft, {
        today: todayIso(),
        isEdit,
        manufacturerOfBrand: context.manufacturerOfBrand,
      }),
    [draft, isEdit, context],
  );
  const errorFor = (key: ItemField) => (showErrors ? errors[key] : undefined);
  // A non-medicine (a bandage, a device, a soap) has no salt or dosage form.
  const isMedicine = isMedicineCategory(draft.category);

  // Derived, shown rather than stored.
  const units = unitsPerPack(draft);
  const packLabel = draft.purchaseUnitLabel.trim() || 'pack';
  const unitLabel = draft.salesUnitLabel.trim() || 'unit';
  // Stock levels are set in the pack the item is ordered in.
  const levelPack = levelUnitsPerPack(draft);
  const levelUnit = levelPack > 1 ? draft.purchaseUnitLabel.trim() : unitLabel;
  const levelHint = (value: string) => {
    const packs = Number(value);
    return levelPack > 1 && value.trim() && Number.isFinite(packs) && packs > 0
      ? ` = ${countOf(Math.round(packs * levelPack), unitLabel)}.`
      : '';
  };
  // The opening batch's prices, the only ones this form takes.
  const mrpPack = Number(draft.mrpPack) || 0;
  const costPack = Number(draft.costPack) || 0;
  const margin = marginView({ purchasePrice: costPack, sellingPrice: mrpPack, mrp: mrpPack });
  const rounding = packRoundingNote(mrpPack, units, packLabel);
  const ladder = describePackLadder({
    caseLabel: draft.caseUnitLabel,
    purchaseUnitsPerCase: Number(draft.purchaseUnitsPerCase) || 1,
    purchaseLabel: draft.purchaseUnitLabel,
    unitsPerPurchaseUnit: units,
    salesLabel: draft.salesUnitLabel,
  });
  const expiryNote = expiryWarning(draft.expiryDate);
  const progress = essentialsProgress(draft);
  const qtyInPacks = units > 1 && Number(draft.stockQty) > 0 ? Number(draft.stockQty) / units : null;

  // HSN comes only from the HSN & GST master. An item already filed under a
  // code the master lacks keeps it, flagged, until someone adds or changes it.
  const hsnFromMaster = taxRates.find((row) => row.hsnCode === draft.hsnCode.trim()) ?? null;
  const hsnOrphan = draft.hsnCode.trim() && !hsnFromMaster ? draft.hsnCode.trim() : null;

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    const problems = Object.keys(errors) as ItemField[];
    const priceProblem = changedPrices.map(batchPriceError).find(Boolean);
    if (priceProblem) {
      setShowErrors(true);
      toast.error(`Prices: ${priceProblem}`);
      return;
    }
    if (problems.length > 0) {
      setShowErrors(true);
      toast.error(
        `${problems.length} field${problems.length === 1 ? ' needs' : 's need'} attention — marked in red.`,
      );
      return;
    }
    setIsSaving(true);
    const payload = draftPayload(
      { ...draft, receiveInto: draft.receiveInto || receiving.defaultValue },
      { isEdit },
    );
    const saved = await toast.run(
      () => (record ? inventoryApi.updateMedicine(record.id, payload) : inventoryApi.createMedicine(payload)),
      {
        success: (medicine: Medicine) =>
          record ? `${medicine.name} saved.` : `${medicine.name} added as ${medicine.code}.`,
        failure: 'Could not save the item.',
      },
    );
    if (saved && canPlace && branchId && shelfId && shelfId !== loadedShelfId) {
      // The item's other shelves in this branch stay; the chosen one becomes primary.
      const draftPlacement = setPrimaryPlacement(draftFromPlacements(placements), shelfId);
      try {
        await placementsApi.replace(saved.id, { branchId, locations: placementPayload(draftPlacement) });
      } catch {
        toast.error('The item is saved, but its shelf could not be set — set it under Rack / Location.');
      }
    }
    if (saved && record && changedPrices.length > 0) {
      // One batch at a time, so a refused one is named and the rest still save.
      const failed: string[] = [];
      for (const row of changedPrices) {
        try {
          await inventoryApi.updateBatch(record.id, row.batchId, batchPricePayload(row, priceUnits));
        } catch {
          failed.push(row.batchNo);
        }
      }
      if (failed.length > 0) {
        toast.error(`The item is saved, but the price of batch ${failed.join(', ')} could not be changed.`);
      } else {
        toast.success(
          `New price${changedPrices.length === 1 ? '' : 's'} saved for batch ${changedPrices.map((row) => row.batchNo).join(', ')}. Bills already made keep their price.`,
        );
      }
    }
    setIsSaving(false);
    if (saved) onSaved(saved);
  };

  return (
    <>
    <Modal
      title={record ? `Edit ${record.name}` : 'New item'}
      description={
        record
          ? `${record.code} · stock comes through purchases and adjustments; batch prices can be changed below.`
          : 'Fields marked * are needed. Prices come with the stock you receive.'
      }
      icon={Package}
      size="xl"
      onClose={onClose}
      footer={
        <>
          <div className="mr-auto flex items-center gap-3">
            <div
              className="h-1.5 w-24 overflow-hidden rounded-full bg-muted"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={progress.of}
              aria-valuenow={progress.done}
              aria-label="Essentials filled"
            >
              <div
                className={`h-full rounded-full transition-all ${progress.done === progress.of ? 'bg-success' : 'bg-primary'}`}
                style={{ width: `${(progress.done / progress.of) * 100}%` }}
              />
            </div>
            <span className="text-[13px] text-muted-foreground">
              <span className="font-semibold tabular-nums text-foreground">
                {progress.done} of {progress.of}
              </span>{' '}
              essentials
            </span>
          </div>
          <button type="button" onClick={onClose} className={buttonClass.secondary}>
            Cancel
          </button>
          <button type="submit" form="item-form" disabled={isSaving} className={buttonClass.primary}>
            {isSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
            {record ? 'Save changes' : 'Save item'}
          </button>
        </>
      }
    >
      <form id="item-form" onSubmit={submit} noValidate className="space-y-5">
        <Block step={1} title="Basic details">
          <FormGrid columns={3}>
            <Field label="Name" required error={errorFor('name')} hint="As printed on the pack.">
              <input
                value={draft.name}
                onChange={(event) => set('name', event.target.value)}
                placeholder="e.g. Dolo 650 Tablet"
                autoFocus={!record}
                className={`${inputClass} font-semibold`}
              />
            </Field>
            <Field
              label="Salt"
              error={errorFor('genericName')}
              hint="The generic name, without strength."
            >
              <MasterField
                kind="salt"
                value={draft.genericName}
                onChange={(next) => set('genericName', next)}
                placeholder="e.g. Paracetamol"
                className={inputClass}
                invalid={Boolean(errorFor('genericName'))}
              />
            </Field>
            <Field
              label="Form"
              error={errorFor('dosageForm')}
              hint="Fills the pack type below."
            >
              <MasterField
                kind="dosage-form"
                standards={STANDARD_DOSAGE_FORMS}
                value={draft.dosageForm}
                onChange={(next) => set('dosageForm', next)}
                placeholder="Tablet, Cream…"
                className={inputClass}
                invalid={Boolean(errorFor('dosageForm'))}
              />
            </Field>
            <Field label="Company" required error={errorFor('manufacturer')}>
              <MasterField
                kind="manufacturer"
                required
                value={draft.manufacturer}
                onChange={(next) => set('manufacturer', next)}
                placeholder="e.g. Micro Labs"
                className={inputClass}
                invalid={Boolean(errorFor('manufacturer'))}
              />
            </Field>
            <Field label="Brand" error={errorFor('marketer')} hint="Fills the company when it knows it.">
              <MasterField
                kind="brand"
                value={draft.marketer}
                onChange={(next) => set('marketer', next)}
                placeholder="e.g. Dolo"
                className={inputClass}
                invalid={Boolean(errorFor('marketer'))}
              />
            </Field>
            <Field label="Category" error={errorFor('category')}>
              <MasterField
                kind="category"
                standards={STANDARD_CATEGORIES}
                value={draft.category}
                onChange={(next) => set('category', next)}
                className={inputClass}
                invalid={Boolean(errorFor('category'))}
              />
            </Field>
            <Field label="Strength">
              <input
                value={draft.strength}
                onChange={(event) => set('strength', event.target.value)}
                placeholder="650 mg, 0.1% w/w"
                className={inputClass}
              />
            </Field>
            <Field label="Composition" hint="Only for a combination: every salt with its strength.">
              <input
                value={draft.composition}
                onChange={(event) => set('composition', event.target.value)}
                placeholder="e.g. Clobetasol 0.05% + Neomycin 0.5%"
                className={inputClass}
              />
            </Field>
            <Field
              label="Therapeutic class"
              error={errorFor('therapeuticClass')}
            >
              <MasterField
                kind="therapeutic-class"
                standards={STANDARD_THERAPEUTIC_CLASSES}
                value={draft.therapeuticClass}
                onChange={(next) => set('therapeuticClass', next)}
                placeholder="Antibiotic, Retinoid…"
                className={inputClass}
                invalid={Boolean(errorFor('therapeuticClass'))}
              />
            </Field>
            <Field label="Barcode" error={errorFor('barcode')} hint="Scanned at the counter to find the item.">
              <input
                value={draft.barcode}
                onChange={(event) => set('barcode', event.target.value)}
                placeholder="Scan or type"
                className={`${inputClass} tabular-nums`}
              />
            </Field>
            <Field label="Schedule">
              <SelectBox value={draft.schedule} onChange={(value) => set('schedule', value)}>
                {SCHEDULE_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </SelectBox>
            </Field>
            <Field label="Sold as" error={errorFor('itemCategory')}>
              <SelectBox value={draft.itemCategory} onChange={(value) => set('itemCategory', value)}>
                {ITEM_KINDS.map((kind) => (
                  <option key={kind} value={kind}>
                    {kind}
                  </option>
                ))}
              </SelectBox>
            </Field>
          </FormGrid>
          <div className="mt-4 flex flex-wrap gap-2">
            <Toggle label="Prescription required" on={draft.prescriptionRequired} onChange={(next) => set('prescriptionRequired', next)} />
            <Toggle label="Narcotic" on={draft.isNarcotic} onChange={(next) => set('isNarcotic', next)} />
            <Toggle label="High risk" on={draft.isHighRisk} onChange={(next) => set('isHighRisk', next)} />
            <Toggle label="Refrigerated" on={draft.isRefrigerated} onChange={(next) => set('isRefrigerated', next)} />
          </div>
          {(['prescriptionRequired', 'isNarcotic'] as const)
            .map((key) => errorFor(key))
            .filter(Boolean)
            .map((message) => (
              <Notice key={message} className="mt-3" tone="danger">
                {message}
              </Notice>
            ))}
        </Block>

        <Block step={2} title="Pack type">
          <span className="mb-1.5 block text-[13px] font-medium text-foreground">One pack holds</span>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="text-foreground">1</span>
            <div className="w-36">
              <MasterField
                kind="unit"
                standards={STANDARD_UNITS}
                value={draft.purchaseUnitLabel}
                onChange={(next) => set('purchaseUnitLabel', next)}
                className={inputClass}
              />
            </div>
            <span className="text-foreground">=</span>
            <div className="w-20">
              <input
                value={draft.unitsPerPurchaseUnit}
                onChange={(event) => set('unitsPerPurchaseUnit', event.target.value)}
                inputMode="numeric"
                aria-label="Units in one pack"
                className={`${inputClass} tabular-nums ${errorFor('unitsPerPurchaseUnit') ? 'border-danger' : ''}`}
              />
            </div>
            <div className="w-36">
              <MasterField
                kind="unit"
                standards={STANDARD_UNITS}
                value={draft.salesUnitLabel}
                onChange={(next) => set('salesUnitLabel', next)}
                className={inputClass}
              />
            </div>
          </div>
          {errorFor('unitsPerPurchaseUnit') ? (
            <p className="mt-1.5 text-xs text-danger-emphasis">{errorFor('unitsPerPurchaseUnit')}</p>
          ) : (
            <p className="mt-1.5 text-xs text-muted-foreground">
              Stock is counted in {unitWord(unitLabel, 2)}{ladder ? ` · ${ladder}` : ''}. Prices come from each
              batch you receive.
            </p>
          )}
          <div className="mt-4">
            <Toggle
              label={`Sell loose ${unitWord(unitLabel, 2)}`}
              on={draft.looseSaleAllowed}
              onChange={(next) => set('looseSaleAllowed', next)}
              disabled={units <= 1}
            />
          </div>
          {errorFor('looseSaleAllowed') && (
            <Notice className="mt-3" tone="danger">
              {errorFor('looseSaleAllowed')}
            </Notice>
          )}
        </Block>

        <Block step={3} title="HSN & GST">
          <FormGrid>
            <Field
              label="HSN"
              error={errorFor('hsnCode')}
              hint={
                hsnOrphan ? (
                  <span className="text-warning-emphasis">Not in the HSN master — pick one, or add it there.</span>
                ) : taxRates.length === 0 ? (
                  <a href="/masters?kind=hsn" target="_blank" rel="noreferrer" className="text-info hover:underline">
                    Add HSN codes under Masters › HSN &amp; GST
                  </a>
                ) : (
                  hsnFromMaster?.description
                )
              }
            >
              <SelectBox
                searchable
                value={draft.hsnCode.trim()}
                onChange={(value) => (value === NEW_HSN ? setCreatingHsn(true) : set('hsnCode', value))}
                placeholder="Pick an HSN"
              >
                {canPlace && <option value={NEW_HSN}>+ Create a new HSN</option>}
                <option value="">None</option>
                {hsnOrphan && <option value={hsnOrphan}>{hsnOrphan} · not in master</option>}
                {taxRates.map((row) => (
                  <option key={row.hsnCode} value={row.hsnCode}>
                    {`${row.hsnCode} · ${row.description || HSN_DESCRIPTIONS.get(row.hsnCode.slice(0, 4)) || 'HSN'} · ${row.ratePercent}%`}
                  </option>
                ))}
              </SelectBox>
            </Field>
            <Field
              label="GST"
              error={errorFor('gstPercent')}
              hint={hsnFromMaster ? `Set by HSN ${hsnFromMaster.hsnCode}.` : undefined}
            >
              <SelectBox
                value={draft.gstPercent}
                onChange={(value) => set('gstPercent', value)}
                disabled={Boolean(hsnFromMaster)}
              >
                {GST_RATES.map((rate) => (
                  <option key={rate} value={String(rate)}>
                    {rate}%
                  </option>
                ))}
              </SelectBox>
            </Field>
          </FormGrid>
        </Block>

        <Block step={4} title="Stock levels & reorder">
          <FormGrid>
            <Field label="Min alert quantity" error={errorFor('minStockLevel')} hint={`At or below this, the item shows as low stock.${levelHint(draft.minStockLevel)}`}>
              <QtyUnit unit={levelUnit} qty={draft.minStockLevel}>
                <input
                  value={draft.minStockLevel}
                  onChange={(event) => set('minStockLevel', event.target.value)}
                  inputMode="decimal"
                  placeholder="0"
                  className={`${inputClass} tabular-nums`}
                />
              </QtyUnit>
            </Field>
            <Field label="Reorder at" error={errorFor('reorderLevel')} hint={`Suggested for purchase at this level. Blank: at the min alert.${levelHint(draft.reorderLevel)}`}>
              <QtyUnit unit={levelUnit} qty={draft.reorderLevel}>
                <input
                  value={draft.reorderLevel}
                  onChange={(event) => set('reorderLevel', event.target.value)}
                  inputMode="decimal"
                  placeholder="Same as min"
                  className={`${inputClass} tabular-nums`}
                />
              </QtyUnit>
            </Field>
            <Field label="Reorder quantity" error={errorFor('reorderQuantity')} hint={`A fixed amount each time, never past the maximum. Blank: fill to the maximum, or sized from sales.${levelHint(draft.reorderQuantity)}`}>
              <QtyUnit unit={levelUnit} qty={draft.reorderQuantity}>
                <input
                  value={draft.reorderQuantity}
                  onChange={(event) => set('reorderQuantity', event.target.value)}
                  inputMode="decimal"
                  placeholder="From sales"
                  className={`${inputClass} tabular-nums`}
                />
              </QtyUnit>
            </Field>
            <Field label="Maximum" error={errorFor('maxStockLevel')} hint={`The most stock to hold; a reorder fills up to it. Blank: no limit.${levelHint(draft.maxStockLevel)}`}>
              <QtyUnit unit={levelUnit} qty={draft.maxStockLevel}>
                <input
                  value={draft.maxStockLevel}
                  onChange={(event) => set('maxStockLevel', event.target.value)}
                  inputMode="decimal"
                  placeholder="No limit"
                  className={`${inputClass} tabular-nums`}
                />
              </QtyUnit>
            </Field>
            <Field label="Preferred supplier" span={4} hint="Reorder suggestions are grouped into a purchase order for this supplier.">
              <SelectBox value={draft.supplierId} onChange={(value) => set('supplierId', value)}>
                <option value="">None</option>
                {suppliers.map((supplier) => (
                  <option key={supplier.id} value={supplier.id}>
                    {supplier.name}
                  </option>
                ))}
              </SelectBox>
            </Field>
          </FormGrid>
        </Block>

        <Block step={5} title="Location & storage">
          <FormGrid columns={3}>
            <Field label="Storage condition" span={2} hint={draft.isRefrigerated ? 'Cold chain — marked Refrigerated.' : 'Printed on the patient counselling sheet.'}>
              <MasterField
                standards={STANDARD_STORAGE_CONDITIONS}
                value={draft.storageCondition}
                onChange={(next) => set('storageCondition', next)}
                placeholder="Store below 25°C"
                className={inputClass}
              />
            </Field>
            <Field
              label="Shelf"
              hint={
                !branchId
                  ? 'Pick a branch to choose its shelf.'
                  : shelves.length === 0
                    ? 'No racks yet — add them under Storage locations.'
                    : `From ${activeClinicBranch?.name ?? 'this branch'}'s racks.`
              }
            >
              <SelectBox
                searchable
                value={shelfId}
                disabled={!branchId || !canPlace || shelves.length === 0}
                onChange={(value) => {
                  setShelfId(value);
                  set('rackLocation', shelves.find((node) => node.id === value)?.fullCode ?? '');
                }}
              >
                <option value="">None</option>
                {[...new Set(shelfOptions.map((row) => row.room?.id ?? ''))].map((roomId) => {
                  const room = roomsById.get(roomId);
                  return (
                    <optgroup key={roomId || 'no-room'} label={room ? storageLabel(room) : 'Racks'}>
                      {shelfOptions
                        .filter((row) => (row.room?.id ?? '') === roomId)
                        .map(({ node, depth }) => (
                          <option key={node.id} value={node.id} data-depth={depth} data-hint={node.fullCode}>
                            {storageLabel(node)}
                          </option>
                        ))}
                    </optgroup>
                  );
                })}
              </SelectBox>
            </Field>
          </FormGrid>
        </Block>

        {record && (
          <Block step={6} title="Prices">
            <p className="-mt-1 mb-4 text-xs text-muted-foreground">
              Each batch has its own price, as printed on it. Per {pricePack.toLowerCase()}
              {priceUnits > 1 ? ` of ${countOf(priceUnits, priceUnitLabel)}` : ''}. A new price applies from the
              next bill; bills already made keep theirs.
            </p>
            {!pricesLoaded ? (
              <p className="text-sm text-muted-foreground">Loading batches…</p>
            ) : priceRows.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No batch in stock. Prices come with the stock you receive through a purchase.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-[13px]">
                  <thead>
                    <tr className="text-left text-xs text-muted-foreground">
                      <th className="pb-2 pr-3 font-medium">Batch</th>
                      <th className="pb-2 pr-3 font-medium">Expiry</th>
                      <th className="pb-2 pr-3 text-right font-medium">In stock</th>
                      <th className="pb-2 pr-3 font-medium">MRP</th>
                      <th className="pb-2 pr-3 font-medium">Selling price</th>
                      {canSeeCosts && <th className="pb-2 font-medium">Cost</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {priceRows.map((row) => {
                      const changed = isBatchPriceChanged(row);
                      const rowError = changed ? batchPriceError(row) : null;
                      const fields: BatchPriceField[] = canSeeCosts ? ['mrp', 'selling', 'cost'] : ['mrp', 'selling'];
                      return (
                        <React.Fragment key={row.batchId}>
                          <tr className="align-middle">
                            <td className="py-1.5 pr-3 font-medium text-foreground">
                              {row.batchNo}
                              {changed && <span className="ml-2 text-[11px] font-normal text-primary">changed</span>}
                            </td>
                            <td className={`py-1.5 pr-3 ${row.isExpired ? 'text-danger-emphasis' :'text-muted-foreground'}`}>
                              {formatDate(row.expiryDate)}
                            </td>
                            <td className="py-1.5 pr-3 text-right tabular-nums text-muted-foreground">
                              {countOf(row.stockQty, priceUnitLabel)}
                            </td>
                            {fields.map((field) => (
                              <td key={field} className="py-1.5 pr-3">
                                <Affix prefix="₹">
                                  <input
                                    value={row[field]}
                                    onChange={(event) => setPrice(row.batchId, field, event.target.value)}
                                    inputMode="decimal"
                                    disabled={!canPlace}
                                    aria-label={`${field === 'mrp' ? 'MRP' : field === 'selling' ? 'Selling price' : 'Cost'} of batch ${row.batchNo}`}
                                    aria-invalid={Boolean(rowError)}
                                    className={`${compactInputClass} w-28 pl-7 tabular-nums`}
                                  />
                                </Affix>
                              </td>
                            ))}
                          </tr>
                          {rowError && (
                            <tr>
                              <td colSpan={fields.length + 3} className="pb-2 text-xs text-danger-emphasis" role="alert">
                                {row.batchNo}: {rowError}
                              </td>
                            </tr>
                          )}
                        </React.Fragment>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
            {!canPlace && priceRows.length > 0 && (
              <Notice className="mt-4" tone="info">
                Only someone who manages stock can change batch prices.
              </Notice>
            )}
          </Block>
        )}

        {!record && (
          <Block step={6} title="Stock on the shelf now" optional>
            <p className="-mt-1 mb-4 text-xs text-muted-foreground">
              Leave empty to add the item now and receive its stock through a purchase. Stock you
              enter here needs its batch, expiry and the prices printed on it.
            </p>
            <FormGrid>
              <Field
                label="Quantity"
                error={errorFor('stockQty')}
                hint={qtyInPacks ? `= ${countOf(Number(qtyInPacks.toFixed(2)), packLabel)}` : undefined}
              >
                <QtyUnit unit={unitLabel} qty={draft.stockQty}>
                  <input
                    value={draft.stockQty}
                    onChange={(event) => set('stockQty', event.target.value)}
                    inputMode="numeric"
                    placeholder="0"
                    className={`${inputClass} tabular-nums`}
                  />
                </QtyUnit>
              </Field>
              <Field label="Batch no." error={errorFor('batchNo')}>
                <input
                  value={draft.batchNo}
                  onChange={(event) => set('batchNo', event.target.value)}
                  placeholder="e.g. B24A017"
                  className={`${inputClass} uppercase placeholder:normal-case`}
                />
              </Field>
              <Field label="Expiry" error={errorFor('expiryDate')}>
                <input
                  type="date"
                  value={draft.expiryDate}
                  onChange={(event) => set('expiryDate', event.target.value)}
                  className={inputClass}
                />
              </Field>
              <Field label="Manufactured" error={errorFor('mfgDate')} hint="Optional.">
                <input
                  type="date"
                  value={draft.mfgDate}
                  onChange={(event) => set('mfgDate', event.target.value)}
                  className={inputClass}
                />
              </Field>
              <Field label={`MRP per ${packLabel.toLowerCase()}`} error={errorFor('mrpPack')} hint="As printed on this batch.">
                <Affix prefix="₹">
                  <input
                    value={draft.mrpPack}
                    onChange={(event) => set('mrpPack', event.target.value)}
                    inputMode="decimal"
                    placeholder="0.00"
                    className={`${inputClass} pl-8 font-semibold tabular-nums`}
                  />
                </Affix>
              </Field>
              <Field label={`Cost per ${packLabel.toLowerCase()}`} error={errorFor('costPack')} hint="What you paid the distributor.">
                <Affix prefix="₹">
                  <input
                    value={draft.costPack}
                    onChange={(event) => set('costPack', event.target.value)}
                    inputMode="decimal"
                    placeholder="0.00"
                    className={`${inputClass} pl-8 tabular-nums`}
                  />
                </Affix>
              </Field>
            </FormGrid>
            {mrpPack > 0 && (units > 1 || (margin && costPack > 0) || rounding) && (
              <Notice
                className="mt-4"
                tone={margin?.tone === 'loss' ? 'danger' : margin?.tone === 'thin' ? 'warning' : 'info'}
              >
                {units > 1 && (
                  <>
                    <strong className="tabular-nums">{money(unitPriceFromPack(mrpPack, units))}</strong> per{' '}
                    {unitLabel.toLowerCase()}
                  </>
                )}
                {margin && costPack > 0 && (
                  <>
                    {units > 1 ? ' · ' : ''}margin{' '}
                    <strong className="tabular-nums">{money(margin.amount)}</strong> ({margin.percent}%) per{' '}
                    {packLabel.toLowerCase()}
                    {margin.warning ? ` — ${margin.warning}` : ''}
                  </>
                )}
                {rounding && <span className="block text-xs">{rounding}</span>}
              </Notice>
            )}
            {hasReceivingChoice(receiving) && Number(draft.stockQty) > 0 && (
              <div className="mt-4 max-w-sm">
                <Field
                  label="Receive into"
                  hint={
                    receiving.mode === 'godown'
                      ? 'Pharmacies get it from the godown through Internal Supply.'
                      : receiving.mode === 'hub'
                        ? 'Other pharmacies get it from the hub through Internal Supply.'
                        : undefined
                  }
                >
                  <ReceivingLocationSelect
                    value={draft.receiveInto || receiving.defaultValue}
                    onChange={(value) => set('receiveInto', value)}
                    locations={receiving}
                  />
                </Field>
              </div>
            )}
            {expiryNote && <Notice className="mt-4" tone="warning">{expiryNote}</Notice>}
          </Block>
        )}
      </form>
    </Modal>
      {creatingHsn && (
        <HsnFormModal
          row={null}
          rates={taxRates}
          onClose={() => setCreatingHsn(false)}
          onSaved={(saved) => {
            setCreatingHsn(false);
            const added = {
              hsnCode: saved.hsnCode,
              description: saved.description ?? '',
              ratePercent: Number(saved.ratePercent),
              effectiveFrom: saved.effectiveFrom,
            };
            // A rate that starts later is not charged yet, so it is not offered.
            if (saved.effectiveFrom > todayIso()) return;
            setTaxRates((current) => [...current.filter((row) => row.hsnCode !== added.hsnCode), added]);
            setState((current) =>
              applyChange(current, 'hsnCode', added.hsnCode, { ...context, gstForHsn: () => added.ratePercent }),
            );
          }}
        />
      )}
    </>
  );
}

function Block({
  step,
  title,
  optional,
  children,
}: {
  step: number;
  title: string;
  optional?: boolean;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-xl border border-border bg-background/40 p-5">
      <h3 className="mb-4 flex items-center gap-2 text-sm font-semibold text-foreground">
        <span className="flex h-6 w-6 items-center justify-center rounded-full bg-primary/10 text-xs font-bold text-primary">
          {step}
        </span>
        {title}
        {optional && <span className="text-xs font-normal text-muted-foreground">· optional</span>}
      </h3>
      {children}
    </section>
  );
}
