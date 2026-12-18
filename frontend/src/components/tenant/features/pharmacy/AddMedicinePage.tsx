"use client";

 
// @ts-nocheck
import { useState, useEffect, useMemo } from "react";
import { useParams } from "next/navigation";
import { Save, RotateCcw } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { toast } from "sonner";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { useAuth } from "@/contexts/AuthContext";
import {
  PharmacyPosSettings,
  PharmacyWarehouseOption,
  pharmacyService,
} from "@/services/pharmacy.service";
import {
  medicineCategories,
  scheduleTypes,
} from "@/components/tenant/features/pharmacy/data/pharmacy";

const emptyForm = {
  name: "",
  genericName: "",
  category: "",
  manufacturer: "",
  batchNo: "",
  hsnCode: "3004",
  schedule: "OTC",
  composition: "",
  strength: "",
  packSize: "",
  purchaseUnitLabel: "strip",
  salesUnitLabel: "tablet",
  unitsPerPurchaseUnit: "10",
  mrp: "",
  purchasePrice: "",
  sellingPrice: "",
  gstPercent: "12",
  stockQty: "0",
  warehouseId: "",
  minStockLevel: "50",
  maxStockLevel: "500",
  reorderLevel: "80",
  expiryDate: "",
  mfgDate: "",
  rackLocation: "",
  supplierId: "",
  barcode: "",
  prescriptionRequired: false,
  storageCondition: "",
  sideEffects: "",
  contraindications: "",
};

const dosageFormPackagingPresets = {
  Tablet: {
    purchaseUnitLabel: "strip",
    salesUnitLabel: "tablet",
    unitsPerPurchaseUnit: "10",
    packSize: "10 tablets/strip",
    packSizeLabel: "Pack Size / Strip Description",
    packSizePlaceholder: "e.g., 10 tablets/strip",
    strengthPlaceholder: "e.g., 500mg",
  },
  Capsule: {
    purchaseUnitLabel: "strip",
    salesUnitLabel: "capsule",
    unitsPerPurchaseUnit: "10",
    packSize: "10 capsules/strip",
    packSizeLabel: "Pack Size / Strip Description",
    packSizePlaceholder: "e.g., 10 capsules/strip",
    strengthPlaceholder: "e.g., 250mg",
  },
  Syrup: {
    purchaseUnitLabel: "bottle",
    salesUnitLabel: "bottle",
    unitsPerPurchaseUnit: "1",
    packSize: "100ml bottle",
    packSizeLabel: "Pack Size / Bottle Volume",
    packSizePlaceholder: "e.g., 100ml bottle",
    strengthPlaceholder: "e.g., 125mg/5ml",
  },
  Suspension: {
    purchaseUnitLabel: "bottle",
    salesUnitLabel: "bottle",
    unitsPerPurchaseUnit: "1",
    packSize: "100ml bottle",
    packSizeLabel: "Pack Size / Bottle Volume",
    packSizePlaceholder: "e.g., 100ml bottle",
    strengthPlaceholder: "e.g., 250mg/5ml",
  },
  Injection: {
    purchaseUnitLabel: "vial",
    salesUnitLabel: "vial",
    unitsPerPurchaseUnit: "1",
    packSize: "1 vial",
    packSizeLabel: "Pack Size / Vial or Ampoule",
    packSizePlaceholder: "e.g., 1 vial, 2ml ampoule",
    strengthPlaceholder: "e.g., 100IU/ml",
  },
  Drops: {
    purchaseUnitLabel: "bottle",
    salesUnitLabel: "bottle",
    unitsPerPurchaseUnit: "1",
    packSize: "10ml bottle",
    packSizeLabel: "Pack Size / Drop Bottle",
    packSizePlaceholder: "e.g., 10ml bottle",
    strengthPlaceholder: "e.g., 0.3%",
  },
  Inhaler: {
    purchaseUnitLabel: "inhaler",
    salesUnitLabel: "inhaler",
    unitsPerPurchaseUnit: "1",
    packSize: "200 metered doses",
    packSizeLabel: "Pack Size / Dose Count",
    packSizePlaceholder: "e.g., 200 metered doses",
    strengthPlaceholder: "e.g., 100mcg/puff",
  },
  Powder: {
    purchaseUnitLabel: "sachet",
    salesUnitLabel: "sachet",
    unitsPerPurchaseUnit: "1",
    packSize: "1 sachet",
    packSizeLabel: "Pack Size / Sachet or Jar",
    packSizePlaceholder: "e.g., 1 sachet, 100g jar",
    strengthPlaceholder: "e.g., 5g",
  },
  Cream: {
    purchaseUnitLabel: "tube",
    salesUnitLabel: "tube",
    unitsPerPurchaseUnit: "1",
    packSize: "30g tube",
    packSizeLabel: "Pack Size / Tube Size",
    packSizePlaceholder: "e.g., 30g tube",
    strengthPlaceholder: "e.g., 1%",
  },
  Ointment: {
    purchaseUnitLabel: "tube",
    salesUnitLabel: "tube",
    unitsPerPurchaseUnit: "1",
    packSize: "30g tube",
    packSizeLabel: "Pack Size / Tube Size",
    packSizePlaceholder: "e.g., 30g tube",
    strengthPlaceholder: "e.g., 2%",
  },
  Gel: {
    purchaseUnitLabel: "tube",
    salesUnitLabel: "tube",
    unitsPerPurchaseUnit: "1",
    packSize: "30g tube",
    packSizeLabel: "Pack Size / Tube Size",
    packSizePlaceholder: "e.g., 30g tube",
    strengthPlaceholder: "e.g., 1%",
  },
  Suppository: {
    purchaseUnitLabel: "strip",
    salesUnitLabel: "suppository",
    unitsPerPurchaseUnit: "5",
    packSize: "5 suppositories/strip",
    packSizeLabel: "Pack Size / Strip Description",
    packSizePlaceholder: "e.g., 5 suppositories/strip",
    strengthPlaceholder: "e.g., 500mg",
  },
};

const defaultPackagingPreset = dosageFormPackagingPresets.Tablet;
const packagingPresetValues = Object.values(dosageFormPackagingPresets);

const getDosageFormPackagingPreset = (category: string) =>
  dosageFormPackagingPresets[category as keyof typeof dosageFormPackagingPresets] ??
  defaultPackagingPreset;

const isKnownPackagingDefault = (
  field: "purchaseUnitLabel" | "salesUnitLabel" | "unitsPerPurchaseUnit" | "packSize",
  value: string,
) =>
  packagingPresetValues.some(
    (preset) => preset[field].toLowerCase() === value.trim().toLowerCase(),
  );

const shouldApplyPackagingDefault = (
  field: "purchaseUnitLabel" | "salesUnitLabel" | "unitsPerPurchaseUnit" | "packSize",
  value: string,
) => !value.trim() || isKnownPackagingDefault(field, value);

const normalizeUnitLabel = (label: string) => label.trim().toLowerCase();

export function AddMedicinePage() {
  const { id } = useParams();
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } = useTenantDashboardContext();
  const { can } = useAuth();
  const canStock = can("pharmacy.inventory", "stock");

  const isEditing = !!id;
  const [suppliers, setSuppliers] = useState<Array<{ id: string; name: string }>>([]);
  const [posSettings, setPosSettings] = useState<PharmacyPosSettings | null>(null);
  const [warehouses, setWarehouses] = useState<PharmacyWarehouseOption[]>([]);

  const [form, setForm] = useState({ ...emptyForm });

  useEffect(() => {
    const loadData = async () => {
      try {
        const [supplierOptions, settingsResponse, warehouseOptions] = await Promise.all([
          pharmacyService.listSupplierOptions(),
          pharmacyService.getPosSettings(),
          pharmacyService.listWarehouseOptions(),
        ]);
        setSuppliers(supplierOptions);
        setPosSettings(settingsResponse);
        setWarehouses(warehouseOptions);
        const defaultWarehouseId =
          settingsResponse.defaultWarehouseId ||
          warehouseOptions.find((warehouse) => warehouse.isDefault)?.id ||
          warehouseOptions[0]?.id ||
          "";

        if (isEditing && typeof id === "string") {
          const medicine = await pharmacyService.getMedicineById(id);
          const unitsPerPurchaseUnit = Math.max(
            1,
            Math.trunc(Number(medicine.unitsPerPurchaseUnit || 1)),
          );
          setForm({
            name: medicine.name || "",
            genericName: medicine.genericName || "",
            category: medicine.category || "",
            manufacturer: medicine.manufacturer || "",
            batchNo: medicine.batchNo || "",
            hsnCode: medicine.hsnCode || "3004",
            schedule: medicine.schedule || "OTC",
            composition: medicine.composition || "",
            strength: medicine.strength || "",
            packSize: medicine.packSize || "",
            purchaseUnitLabel: medicine.purchaseUnitLabel || "unit",
            salesUnitLabel: medicine.salesUnitLabel || "unit",
            unitsPerPurchaseUnit: unitsPerPurchaseUnit.toString(),
            mrp: medicine.mrp?.toString() || "",
            purchasePrice: medicine.purchasePrice
              ? (medicine.purchasePrice * unitsPerPurchaseUnit).toString()
              : "",
            sellingPrice: medicine.sellingPrice
              ? (medicine.sellingPrice * unitsPerPurchaseUnit).toString()
              : "",
            gstPercent: medicine.gstPercent?.toString() || "12",
            stockQty: medicine.stockQty?.toString() || "0",
            warehouseId: "",
            minStockLevel: medicine.minStockLevel?.toString() || "50",
            maxStockLevel: medicine.maxStockLevel?.toString() || "500",
            reorderLevel: medicine.reorderLevel?.toString() || "80",
            expiryDate: medicine.expiryDate || "",
            mfgDate: medicine.mfgDate || "",
            rackLocation: medicine.rackLocation || "",
            supplierId: medicine.supplierId || "",
            barcode: medicine.barcode || "",
            prescriptionRequired: medicine.prescriptionRequired ?? false,
            storageCondition: medicine.storageCondition || "",
            sideEffects: medicine.sideEffects || "",
            contraindications: medicine.contraindications || "",
          });
        } else if (settingsResponse.stockSupplyMode === "godown") {
          setForm((prev) => ({ ...prev, warehouseId: defaultWarehouseId }));
        }
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "Failed to load medicine");
      }
    };

    loadData();
  }, [id, isEditing]);

  const updateField = (field: string, value: string | boolean) => {
    setForm((prev) => ({ ...prev, [field]: value }));
  };

  const handleDosageFormChange = (category: string) => {
    const preset = getDosageFormPackagingPreset(category);

    setForm((prev) => ({
      ...prev,
      category,
      purchaseUnitLabel: shouldApplyPackagingDefault(
        "purchaseUnitLabel",
        prev.purchaseUnitLabel,
      )
        ? preset.purchaseUnitLabel
        : prev.purchaseUnitLabel,
      salesUnitLabel: shouldApplyPackagingDefault(
        "salesUnitLabel",
        prev.salesUnitLabel,
      )
        ? preset.salesUnitLabel
        : prev.salesUnitLabel,
      unitsPerPurchaseUnit: shouldApplyPackagingDefault(
        "unitsPerPurchaseUnit",
        prev.unitsPerPurchaseUnit,
      )
        ? preset.unitsPerPurchaseUnit
        : prev.unitsPerPurchaseUnit,
      packSize: shouldApplyPackagingDefault("packSize", prev.packSize)
        ? preset.packSize
        : prev.packSize,
    }));
  };

  const handleReset = () => setForm({ ...emptyForm });

  const unitsPerPurchaseUnit = Math.max(
    1,
    Math.trunc(Number(form.unitsPerPurchaseUnit || 1)),
  );
  const purchaseUnitLabel = form.purchaseUnitLabel.trim() || "strip";
  const saleUnitLabel = form.salesUnitLabel.trim() || "tablet";
  const selectedPackagingPreset = getDosageFormPackagingPreset(form.category);
  const hasLooseSaleConversion =
    normalizeUnitLabel(purchaseUnitLabel) !== normalizeUnitLabel(saleUnitLabel) &&
    unitsPerPurchaseUnit > 1;
  const purchasePricePerPurchaseUnit = Number(form.purchasePrice || 0);
  const loosePurchasePrice =
    purchasePricePerPurchaseUnit > 0
      ? purchasePricePerPurchaseUnit / unitsPerPurchaseUnit
      : 0;
  const sellingPricePerPurchaseUnit = Number(form.sellingPrice || 0);
  const looseSellingPrice =
    sellingPricePerPurchaseUnit > 0
      ? sellingPricePerPurchaseUnit / unitsPerPurchaseUnit
      : 0;

  const payload = useMemo(
    () => ({
      name: form.name.trim(),
      genericName: form.genericName.trim(),
      category: form.category,
      manufacturer: form.manufacturer.trim(),
      batchNo: form.batchNo.trim(),
      hsnCode: form.hsnCode.trim() || "3004",
      schedule: form.schedule || "OTC",
      composition: form.composition.trim(),
      strength: form.strength.trim(),
      packSize: form.packSize.trim(),
      purchaseUnitLabel,
      salesUnitLabel: saleUnitLabel,
      unitsPerPurchaseUnit,
      mrp: Number(form.mrp || 0),
      purchasePrice: loosePurchasePrice,
      sellingPrice: looseSellingPrice,
      gstPercent: Number(form.gstPercent || 0),
      stockQty: Number(form.stockQty || 0),
      warehouseId:
        !isEditing && posSettings?.stockSupplyMode === "godown"
          ? form.warehouseId || undefined
          : undefined,
      minStockLevel: Number(form.minStockLevel || 0),
      maxStockLevel: Number(form.maxStockLevel || 0),
      reorderLevel: Number(form.reorderLevel || 0),
      expiryDate: form.expiryDate,
      mfgDate: form.mfgDate || undefined,
      rackLocation: form.rackLocation.trim(),
      supplierId: form.supplierId || undefined,
      barcode: form.barcode.trim() || undefined,
      prescriptionRequired: form.prescriptionRequired,
      storageCondition: form.storageCondition.trim(),
      sideEffects: form.sideEffects.trim(),
      contraindications: form.contraindications.trim(),
      isActive: true,
    }),
    [
      form,
      isEditing,
      loosePurchasePrice,
      looseSellingPrice,
      posSettings?.stockSupplyMode,
      purchaseUnitLabel,
      saleUnitLabel,
      unitsPerPurchaseUnit,
    ],
  );

  const handleSave = async () => {
    if (!form.name) { toast.error("Medicine name is required"); return; }
    if (!form.genericName) { toast.error("Generic name is required"); return; }
    if (!form.category) { toast.error("Please select a dosage form"); return; }
    if (Number(form.unitsPerPurchaseUnit || 0) < 1) { toast.error("Units in 1 purchase unit must be greater than zero"); return; }
    if (!isEditing && posSettings?.stockSupplyMode === "godown" && Number(form.stockQty || 0) > 0 && !form.warehouseId) {
      toast.error("Select a receiving godown for opening stock");
      return;
    }

    try {
      if (isEditing && typeof id === "string") {
        await pharmacyService.updateMedicine(id, payload);
        toast.success("Medicine updated successfully!");
      } else {
        await pharmacyService.createMedicine(payload);
        toast.success("Medicine added successfully!");
      }
      navigateTo("/pharmacy/medicines");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to save medicine");
    }
  };

  const margin = sellingPricePerPurchaseUnit - purchasePricePerPurchaseUnit;
  const marginPct = purchasePricePerPurchaseUnit > 0 ? Math.round((margin / purchasePricePerPurchaseUnit) * 100) : 0;
  const showMargin = purchasePricePerPurchaseUnit > 0 && sellingPricePerPurchaseUnit > 0;
  const packagingConversionText = hasLooseSaleConversion
    ? `1 ${purchaseUnitLabel} = ${unitsPerPurchaseUnit} ${saleUnitLabel}`
    : `${purchaseUnitLabel} purchase, ${saleUnitLabel} sale`;
  const stockStorageText = hasLooseSaleConversion
    ? `Stored as loose ${saleUnitLabel}`
    : `Stocked as ${saleUnitLabel}`;
  const posSaleText = hasLooseSaleConversion
    ? `Loose ${saleUnitLabel} or full ${purchaseUnitLabel}`
    : `Full ${purchaseUnitLabel} sale`;
  const pricingSectionText = hasLooseSaleConversion
    ? `Purchase and selling prices are entered per ${purchaseUnitLabel}; POS derives ${saleUnitLabel} rate.`
    : `Purchase and selling prices are entered per ${purchaseUnitLabel}.`;
  const stockSectionText = hasLooseSaleConversion
    ? "Stock quantity and stock levels are tracked in loose sale units."
    : "Stock quantity and stock levels are tracked in sale units.";
  const formatAmount = (value: number) =>
    `Rs. ${value.toLocaleString("en-IN", {
      minimumFractionDigits: value % 1 === 0 ? 0 : 2,
      maximumFractionDigits: 2,
    })}`;

  return (
    <>
      <PageHeader
        title={isEditing ? "Edit Item" : "Add Items"}
        breadcrumbs={[
          { label: "Pharmacy", onClick: () => navigateTo("/pharmacy/medicines") },
          { label: "Items", onClick: () => navigateTo("/pharmacy/medicines") },
          { label: isEditing ? "Edit" : "Add New" },
        ]}
        actions={[
          { label: "Reset", icon: RotateCcw, onClick: handleReset, variant: "outline" as const },
          ...(canStock
            ? [
                {
                  label: isEditing ? "Update Medicine" : "Save Medicine",
                  icon: Save,
                  onClick: handleSave,
                  variant: "primary" as const,
                },
              ]
            : []),
        ]}
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
      />

      <div className="px-4 py-4">
        <div className="border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-black">
          {/* Basic Information */}
          <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start">
            <div>
              <h3 className="text-sm text-gray-900 dark:text-white mb-1" style={{ fontWeight: 600 }}>
                Basic Information
              </h3>
              <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                Medicine name, generic name, manufacturer, and composition details.
              </p>
            </div>
            <div className="space-y-4">
              <div className="grid md:grid-cols-2 gap-4">
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    Medicine Name <span className="text-red-500">*</span>
                  </Label>
                  <Input
                    value={form.name}
                    onChange={(e) => updateField("name", e.target.value)}
                    placeholder="e.g., Paracetamol 500mg"
                  />
                </div>
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    Generic Name <span className="text-red-500">*</span>
                  </Label>
                  <Input
                    value={form.genericName}
                    onChange={(e) => updateField("genericName", e.target.value)}
                    placeholder="e.g., Paracetamol"
                  />
                </div>
              </div>
              <div className="grid md:grid-cols-2 gap-4">
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    Manufacturer <span className="text-red-500">*</span>
                  </Label>
                  <Input
                    value={form.manufacturer}
                    onChange={(e) => updateField("manufacturer", e.target.value)}
                    placeholder="e.g., Cipla Ltd"
                  />
                </div>
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    Supplier
                  </Label>
                  <Select value={form.supplierId} onValueChange={(v) => updateField("supplierId", v)}>
                    <SelectTrigger>
                      <SelectValue placeholder="Select supplier" />
                    </SelectTrigger>
                    <SelectContent>
                      {suppliers.map((s) => (
                        <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <div>
                <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                  Composition
                </Label>
                <Textarea
                  value={form.composition}
                  onChange={(e) => updateField("composition", e.target.value)}
                  placeholder="e.g., Paracetamol 500mg + Caffeine 65mg"
                  rows={2}
                  className="resize-none"
                />
              </div>
            </div>
          </div>

          <div className="border-t border-gray-200 dark:border-zinc-800" />

          {/* Packaging & Classification */}
          <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start">
            <div>
              <h3 className="text-sm text-gray-900 dark:text-white mb-1" style={{ fontWeight: 600 }}>
                Packaging & Classification
              </h3>
              <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                Define how this medicine is purchased, stocked, and sold.
              </p>
            </div>
            <div className="space-y-4">
              <div className="grid md:grid-cols-3 gap-4">
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    Dosage Form <span className="text-red-500">*</span>
                  </Label>
                  <Select value={form.category} onValueChange={handleDosageFormChange}>
                    <SelectTrigger>
                      <SelectValue placeholder="Select form" />
                    </SelectTrigger>
                    <SelectContent>
                      {medicineCategories.map((c) => (
                        <SelectItem key={c} value={c}>{c}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    Strength
                  </Label>
                  <Input
                    value={form.strength}
                    onChange={(e) => updateField("strength", e.target.value)}
                    placeholder={selectedPackagingPreset.strengthPlaceholder}
                  />
                </div>
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    {selectedPackagingPreset.packSizeLabel}
                  </Label>
                  <Input
                    value={form.packSize}
                    onChange={(e) => updateField("packSize", e.target.value)}
                    placeholder={selectedPackagingPreset.packSizePlaceholder}
                  />
                </div>
              </div>
              <div className="grid md:grid-cols-3 gap-4">
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    Schedule
                  </Label>
                  <Select value={form.schedule} onValueChange={(v) => updateField("schedule", v)}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {scheduleTypes.map((s) => (
                        <SelectItem key={s} value={s}>
                          {s === "OTC" ? "OTC" : `Schedule ${s}`}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    HSN/SAC Code
                  </Label>
                  <Input
                    value={form.hsnCode}
                    onChange={(e) => updateField("hsnCode", e.target.value)}
                    placeholder="e.g., 3004"
                  />
                </div>
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    Barcode
                  </Label>
                  <Input
                    value={form.barcode}
                    onChange={(e) => updateField("barcode", e.target.value)}
                    placeholder="e.g., 8901234567001"
                  />
                </div>
              </div>
              <div className="grid md:grid-cols-3 gap-4">
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    Purchase Unit (buy as)
                  </Label>
                  <Input
                    value={form.purchaseUnitLabel}
                    onChange={(e) => updateField("purchaseUnitLabel", e.target.value)}
                    placeholder={`e.g., ${selectedPackagingPreset.purchaseUnitLabel}`}
                  />
                </div>
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    {hasLooseSaleConversion ? "Loose Sale Unit" : "Sale Unit"}
                  </Label>
                  <Input
                    value={form.salesUnitLabel}
                    onChange={(e) => updateField("salesUnitLabel", e.target.value)}
                    placeholder={`e.g., ${selectedPackagingPreset.salesUnitLabel}`}
                  />
                </div>
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    Sale units in 1 {purchaseUnitLabel}
                  </Label>
                  <Input
                    type="number"
                    min={1}
                    value={form.unitsPerPurchaseUnit}
                    onChange={(e) => updateField("unitsPerPurchaseUnit", e.target.value)}
                    placeholder="1"
                  />
                </div>
              </div>
              <div className="grid md:grid-cols-3 gap-3">
                <div className="rounded border border-sky-100 bg-sky-50 px-3 py-2 text-xs dark:border-sky-900/30 dark:bg-sky-900/10">
                  <p className="text-gray-500 dark:text-zinc-400">Purchase</p>
                  <p className="mt-1 text-gray-900 dark:text-zinc-100" style={{ fontWeight: 600 }}>
                    {packagingConversionText}
                  </p>
                </div>
                <div className="rounded border border-sky-100 bg-sky-50 px-3 py-2 text-xs dark:border-sky-900/30 dark:bg-sky-900/10">
                  <p className="text-gray-500 dark:text-zinc-400">Stock</p>
                  <p className="mt-1 text-gray-900 dark:text-zinc-100" style={{ fontWeight: 600 }}>
                    {stockStorageText}
                  </p>
                </div>
                <div className="rounded border border-sky-100 bg-sky-50 px-3 py-2 text-xs dark:border-sky-900/30 dark:bg-sky-900/10">
                  <p className="text-gray-500 dark:text-zinc-400">POS Sale</p>
                  <p className="mt-1 text-gray-900 dark:text-zinc-100" style={{ fontWeight: 600 }}>
                    {posSaleText}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-3 p-3 rounded bg-gray-50 dark:bg-zinc-900 border border-gray-100 dark:border-zinc-800">
                <input
                  type="checkbox"
                  id="prescriptionRequired"
                  checked={form.prescriptionRequired}
                  onChange={(e) => updateField("prescriptionRequired", e.target.checked)}
                  className="rounded border-gray-300 text-[var(--brand-primary)] focus:ring-[var(--brand-primary)]"
                />
                <label htmlFor="prescriptionRequired" className="text-sm text-gray-700 dark:text-zinc-300 cursor-pointer">
                  Prescription required for dispensing
                </label>
              </div>
            </div>
          </div>

          <div className="border-t border-gray-200 dark:border-zinc-800" />

          {/* Pricing & Tax */}
          <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start">
            <div>
              <h3 className="text-sm text-gray-900 dark:text-white mb-1" style={{ fontWeight: 600 }}>
                Pricing & Tax
              </h3>
              <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                {pricingSectionText}
              </p>
            </div>
            <div className="space-y-4">
              <div className="grid md:grid-cols-3 gap-4">
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    Purchase Price (₹) <span className="text-red-500">*</span>
                  </Label>
                  <Input
                    type="number"
                    min={0}
                    value={form.purchasePrice}
                    onChange={(e) => updateField("purchasePrice", e.target.value)}
                    placeholder="0"
                  />
                  <p className="mt-1 text-[0.6875rem] text-gray-500 dark:text-zinc-400">
                    {hasLooseSaleConversion
                      ? `Per ${purchaseUnitLabel}; system stores ${formatAmount(loosePurchasePrice)} per ${saleUnitLabel}.`
                      : `Per ${purchaseUnitLabel}; system stores the same rate per ${saleUnitLabel}.`}
                  </p>
                </div>
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    Selling Price (₹) <span className="text-red-500">*</span>
                  </Label>
                  <Input
                    type="number"
                    min={0}
                    value={form.sellingPrice}
                    onChange={(e) => updateField("sellingPrice", e.target.value)}
                    placeholder="0"
                  />
                  <p className="mt-1 text-[0.6875rem] text-gray-500 dark:text-zinc-400">
                    {hasLooseSaleConversion
                      ? `Per ${purchaseUnitLabel}; POS loose rate is ${formatAmount(looseSellingPrice)} per ${saleUnitLabel}.`
                      : `Per ${purchaseUnitLabel}; POS sale rate is ${formatAmount(looseSellingPrice)} per ${saleUnitLabel}.`}
                  </p>
                </div>
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    MRP (₹) <span className="text-red-500">*</span>
                  </Label>
                  <Input
                    type="number"
                    min={0}
                    value={form.mrp}
                    onChange={(e) => updateField("mrp", e.target.value)}
                    placeholder="0"
                  />
                  <p className="mt-1 text-[0.6875rem] text-gray-500 dark:text-zinc-400">
                    Printed MRP for one {purchaseUnitLabel}.
                  </p>
                </div>
              </div>
              <div className="grid md:grid-cols-2 gap-4">
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    GST %
                  </Label>
                  <Select value={form.gstPercent} onValueChange={(v) => updateField("gstPercent", v)}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="0">0%</SelectItem>
                      <SelectItem value="5">5%</SelectItem>
                      <SelectItem value="12">12%</SelectItem>
                      <SelectItem value="18">18%</SelectItem>
                      <SelectItem value="28">28%</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                {showMargin && (
                  <div className="flex items-center gap-3 p-3 rounded bg-green-50 dark:bg-green-900/10 border border-green-100 dark:border-green-900/20">
                    <div className="text-xs">
                      <span className="text-green-700 dark:text-green-400" style={{ fontWeight: 600 }}>
                        Margin: ₹{margin}
                      </span>
                      <span className="text-green-600 dark:text-green-500 ml-1.5">
                        ({marginPct}%)
                      </span>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>

          <div className="border-t border-gray-200 dark:border-zinc-800" />

          {/* Stock & Inventory */}
          <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start">
            <div>
              <h3 className="text-sm text-gray-900 dark:text-white mb-1" style={{ fontWeight: 600 }}>
                Stock & Inventory
              </h3>
              <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                {stockSectionText}
              </p>
            </div>
            <div className="space-y-4">
              <div className="grid md:grid-cols-3 gap-4">
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    {isEditing ? "Total Stock Qty" : "Opening Stock Qty"} ({saleUnitLabel})
                  </Label>
                  <Input
                    type="number"
                    min={0}
                    value={form.stockQty}
                    onChange={(e) => updateField("stockQty", e.target.value)}
                    placeholder="0"
                  />
                </div>
                {!isEditing && posSettings?.stockSupplyMode === "godown" ? (
                  <div>
                    <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                      Receiving Godown
                    </Label>
                    <Select value={form.warehouseId} onValueChange={(value) => updateField("warehouseId", value)}>
                      <SelectTrigger>
                        <SelectValue placeholder="Select godown" />
                      </SelectTrigger>
                      <SelectContent>
                        {warehouses.map((warehouse) => (
                          <SelectItem key={warehouse.id} value={warehouse.id}>
                            {warehouse.name}{warehouse.isDefault ? " (Default)" : ""}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                ) : null}
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    Rack / Shelf Location
                  </Label>
                  <Input
                    value={form.rackLocation}
                    onChange={(e) => updateField("rackLocation", e.target.value)}
                    placeholder="e.g., A1-S3"
                  />
                </div>
              </div>
              <div className="grid md:grid-cols-3 gap-4">
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    Min Stock Level ({saleUnitLabel})
                  </Label>
                  <Input
                    type="number"
                    min={0}
                    value={form.minStockLevel}
                    onChange={(e) => updateField("minStockLevel", e.target.value)}
                    placeholder="50"
                  />
                </div>
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    Reorder Level ({saleUnitLabel})
                  </Label>
                  <Input
                    type="number"
                    min={0}
                    value={form.reorderLevel}
                    onChange={(e) => updateField("reorderLevel", e.target.value)}
                    placeholder="80"
                  />
                </div>
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    Max Stock Level ({saleUnitLabel})
                  </Label>
                  <Input
                    type="number"
                    min={0}
                    value={form.maxStockLevel}
                    onChange={(e) => updateField("maxStockLevel", e.target.value)}
                    placeholder="500"
                  />
                </div>
              </div>
            </div>
          </div>

          <div className="border-t border-gray-200 dark:border-zinc-800" />

          {/* Batch & Dates */}
          <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start">
            <div>
              <h3 className="text-sm text-gray-900 dark:text-white mb-1" style={{ fontWeight: 600 }}>
                Batch & Dates
              </h3>
              <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                Batch number, manufacturing date, and expiry date information.
              </p>
            </div>
            <div className="space-y-4">
              <div className="grid md:grid-cols-3 gap-4">
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    Batch Number <span className="text-red-500">*</span>
                  </Label>
                  <Input
                    value={form.batchNo}
                    onChange={(e) => updateField("batchNo", e.target.value)}
                    placeholder="e.g., CP-2026-A1001"
                  />
                </div>
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    Manufacturing Date
                  </Label>
                  <Input
                    type="date"
                    value={form.mfgDate}
                    onChange={(e) => updateField("mfgDate", e.target.value)}
                  />
                </div>
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    Expiry Date <span className="text-red-500">*</span>
                  </Label>
                  <Input
                    type="date"
                    value={form.expiryDate}
                    onChange={(e) => updateField("expiryDate", e.target.value)}
                  />
                </div>
              </div>
            </div>
          </div>

          <div className="border-t border-gray-200 dark:border-zinc-800" />

          {/* Storage & Safety */}
          <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start">
            <div>
              <h3 className="text-sm text-gray-900 dark:text-white mb-1" style={{ fontWeight: 600 }}>
                Storage & Safety
              </h3>
              <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                Storage conditions, known side effects, and contraindications.
              </p>
            </div>
            <div className="space-y-4">
              <div>
                <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                  Storage Conditions
                </Label>
                <Input
                  value={form.storageCondition}
                  onChange={(e) => updateField("storageCondition", e.target.value)}
                  placeholder="e.g., Store below 30°C, protect from moisture"
                />
              </div>
              <div>
                <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                  Side Effects
                </Label>
                <Textarea
                  value={form.sideEffects}
                  onChange={(e) => updateField("sideEffects", e.target.value)}
                  placeholder="Known side effects..."
                  rows={2}
                  className="resize-none"
                />
              </div>
              <div>
                <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                  Contraindications
                </Label>
                <Textarea
                  value={form.contraindications}
                  onChange={(e) => updateField("contraindications", e.target.value)}
                  placeholder="Conditions where this medicine should not be used..."
                  rows={2}
                  className="resize-none"
                />
              </div>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}




