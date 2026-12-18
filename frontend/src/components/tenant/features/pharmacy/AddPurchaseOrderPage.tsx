"use client";

 
// @ts-nocheck
import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { Save, RotateCcw, Plus, Trash2, ShoppingCart } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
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
  pharmacyService,
  PharmacyMedicine,
  PharmacySupplier,
} from "@/services/pharmacy.service";

interface POItemForm {
  medicineId: string;
  qty: string;
  unitPrice: string;
}

const emptyItem: POItemForm = { medicineId: "", qty: "", unitPrice: "" };

export function AddPurchaseOrderPage() {
  const { id } = useParams();
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } = useTenantDashboardContext();
  const { can } = useAuth();
  const canPurchase = can("pharmacy.inventory", "purchase");

  const isEditing = !!id;
  const [suppliers, setSuppliers] = useState<PharmacySupplier[]>([]);
  const [medicines, setMedicines] = useState<PharmacyMedicine[]>([]);

  const [supplierId, setSupplierId] = useState("");
  const [orderDate, setOrderDate] = useState(new Date().toISOString().split("T")[0]);
  const [expectedDelivery, setExpectedDelivery] = useState("");
  const [notes, setNotes] = useState("");
  const [items, setItems] = useState<POItemForm[]>([{ ...emptyItem }]);

  useEffect(() => {
    const loadData = async () => {
      try {
        const [suppliersResponse, medicinesResponse] = await Promise.all([
          pharmacyService.listSuppliers({ page: 1, limit: 100 }),
          pharmacyService.listMedicines({ page: 1, limit: 100 }),
        ]);
        setSuppliers(suppliersResponse.data.filter((item) => item.status === "Active"));
        setMedicines(medicinesResponse.data.filter((item) => item.isActive));

        if (isEditing && typeof id === "string") {
          const po = await pharmacyService.getPurchaseOrderById(id);
          setSupplierId(po.supplierId || "");
          setOrderDate(po.orderDate || new Date().toISOString().split("T")[0]);
          setExpectedDelivery(po.expectedDelivery || "");
          setNotes(po.notes || "");
          setItems(
            po.items.length > 0
              ? po.items.map((item) => ({
                  medicineId: item.medicineId,
                  qty: item.qty.toString(),
                  unitPrice: item.unitPrice.toString(),
                }))
              : [{ ...emptyItem }],
          );
        }
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "Failed to load purchase order data");
      }
    };

    loadData();
  }, [id, isEditing]);

  const selectedSupplier = suppliers.find((s) => s.id === supplierId);

  const addItem = () => setItems((prev) => [...prev, { ...emptyItem }]);

  const removeItem = (idx: number) => {
    if (items.length <= 1) return;
    setItems((prev) => prev.filter((_, i) => i !== idx));
  };

  const updateItem = (idx: number, field: keyof POItemForm, value: string) => {
    setItems((prev) =>
      prev.map((item, i) => {
        if (i !== idx) return item;
        const updated = { ...item, [field]: value };
        if (field === "medicineId") {
          const med = medicines.find((m) => m.id === value);
          if (med) {
            updated.unitPrice = (med.purchasePrice * Math.max(1, med.unitsPerPurchaseUnit || 1)).toString();
          }
        }
        return updated;
      })
    );
  };

  const subtotal = items.reduce((s, item) => {
    const qty = Number(item.qty) || 0;
    const price = Number(item.unitPrice) || 0;
    return s + qty * price;
  }, 0);
  const gstAmount = Math.round(subtotal * 0.12);
  const totalAmount = subtotal + gstAmount;
  const validItems = items.filter((i) => i.medicineId && Number(i.qty) > 0);

  const formatCurrency = (n: number) =>
    "₹" + n.toLocaleString("en-IN", { minimumFractionDigits: 0, maximumFractionDigits: 0 });

  const handleReset = () => {
    setSupplierId("");
    setOrderDate(new Date().toISOString().split("T")[0]);
    setExpectedDelivery("");
    setNotes("");
    setItems([{ ...emptyItem }]);
  };

  const handleSave = async () => {
    if (!supplierId) { toast.error("Please select a supplier"); return; }
    if (validItems.length === 0) {
      toast.error("Add at least one item with quantity");
      return;
    }

    try {
      const payload = {
        supplierId,
        orderDate,
        expectedDelivery: expectedDelivery || undefined,
        notes: notes || undefined,
        items: validItems.map((item) => ({
          medicineId: item.medicineId,
          qty: Number(item.qty || 0),
          unitPrice: Number(item.unitPrice || 0),
          gstPercent: 12,
        })),
      };

      if (isEditing && typeof id === "string") {
        await pharmacyService.updatePurchaseOrder(id, payload);
        toast.success("Purchase order updated!");
      } else {
        await pharmacyService.createPurchaseOrder(payload);
        toast.success("Purchase order created!");
      }
      navigateTo("/pharmacy/purchase-orders");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to save purchase order");
    }
  };

  return (
    <>
      <PageHeader
        title={isEditing ? "Edit Purchase Order" : "New Purchase Order"}
        breadcrumbs={[
          { label: "Pharmacy", onClick: () => navigateTo("/pharmacy/medicines") },
          { label: "Purchase Orders", onClick: () => navigateTo("/pharmacy/purchase-orders") },
          { label: isEditing ? `Edit ${id}` : "Create" },
        ]}
        actions={[
          { label: "Reset", icon: RotateCcw, onClick: handleReset, variant: "outline" as const },
          ...(canPurchase
            ? [
                {
                  label: isEditing ? "Update PO" : "Create PO",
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

      <div className={`px-4 pb-4 ${isHeaderPinned ? "pt-4" : ""}`}>
        <div className="border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-black overflow-hidden">
          {/* ═══════════ Order Details Section ═══════════ */}
          <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start border-b border-gray-200 dark:border-zinc-800">
            <div>
              <h3 className="text-sm text-gray-900 dark:text-white mb-1" style={{ fontWeight: 600 }}>
                Order Details
              </h3>
              <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                Select supplier and set order and expected delivery dates.
              </p>
            </div>
            <div className="space-y-4">
              <div className="grid md:grid-cols-2 gap-4">
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    Supplier <span className="text-red-500">*</span>
                  </Label>
                  <Select value={supplierId} onValueChange={setSupplierId}>
                    <SelectTrigger>
                      <SelectValue placeholder="Select supplier" />
                    </SelectTrigger>
                    <SelectContent>
                      {suppliers.map((s) => (
                          <SelectItem key={s.id} value={s.id}>
                            {s.name}
                          </SelectItem>
                        ))}
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    Order Date <span className="text-red-500">*</span>
                  </Label>
                  <Input
                    type="date"
                    value={orderDate}
                    onChange={(e) => setOrderDate(e.target.value)}
                  />
                </div>
              </div>
              <div className="grid md:grid-cols-2 gap-4">
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    Expected Delivery
                  </Label>
                  <Input
                    type="date"
                    value={expectedDelivery}
                    onChange={(e) => setExpectedDelivery(e.target.value)}
                  />
                </div>
                {selectedSupplier && (
                  <div>
                    <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                      Payment Terms
                    </Label>
                    <div className="h-9 px-3 flex items-center rounded-md border border-gray-200 dark:border-zinc-800 bg-gray-50 dark:bg-zinc-900">
                      <span className="text-sm text-gray-700 dark:text-zinc-300">{selectedSupplier.paymentTerms}</span>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* ═══════════ Order Items Section ═══════════ */}
          <div className="px-4 md:px-6 py-4 md:py-6 border-b border-gray-200 dark:border-zinc-800">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h3 className="text-sm text-gray-900 dark:text-white mb-1" style={{ fontWeight: 600 }}>
                  Order Items
                </h3>
                <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                  Add medicines by purchase unit. Stock is added as loose sale units when received.
                </p>
              </div>
              <Button variant="outline" size="sm" onClick={addItem} className="gap-1.5">
                <Plus className="w-3.5 h-3.5" /> Add Item
              </Button>
            </div>

            <div className="border border-gray-200 dark:border-zinc-800 rounded-lg overflow-hidden">
              {/* Table Header */}
              <div className="grid grid-cols-[24px_1fr_90px_110px_110px_36px] gap-2 bg-gray-50 dark:bg-zinc-900 px-3 py-2.5 border-b border-gray-200 dark:border-zinc-800">
                <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider text-center" style={{ fontWeight: 600 }}>#</span>
                <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider" style={{ fontWeight: 600 }}>Medicine</span>
                <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider text-center" style={{ fontWeight: 600 }}>Purchase Qty</span>
                <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider text-right" style={{ fontWeight: 600 }}>Pack Price</span>
                <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider text-right" style={{ fontWeight: 600 }}>Amount</span>
                <span />
              </div>

              {/* Item Rows */}
              {items.map((item, idx) => {
                const qty = Number(item.qty) || 0;
                const price = Number(item.unitPrice) || 0;
                const amount = qty * price;
                const selectedMed = item.medicineId ? medicines.find((m) => m.id === item.medicineId) : null;
                return (
                  <div
                    key={idx}
                    className="grid grid-cols-[24px_1fr_90px_110px_110px_36px] gap-2 items-center px-3 py-2.5 border-b border-gray-100 dark:border-zinc-800/50 last:border-0"
                  >
                    <span className="text-xs text-gray-400 dark:text-zinc-500 text-center">{idx + 1}</span>
                    <div>
                      <Select value={item.medicineId} onValueChange={(v) => updateItem(idx, "medicineId", v)}>
                        <SelectTrigger className="h-9 text-sm">
                          <SelectValue placeholder="Select medicine" />
                        </SelectTrigger>
                        <SelectContent>
                          {medicines
                            .map((m) => (
                              <SelectItem key={m.id} value={m.id}>
                                {m.name} — {m.strength}
                              </SelectItem>
                            ))}
                        </SelectContent>
                      </Select>
                      {selectedMed && (
                        <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500 mt-0.5 pl-1">
                          Stock: {selectedMed.stockQty} · MRP: ₹{selectedMed.mrp}
                        </p>
                      )}
                    </div>
                    <Input
                      type="number"
                      min={1}
                      value={item.qty}
                      onChange={(e) => updateItem(idx, "qty", e.target.value)}
                      className="h-9 text-sm text-center"
                      placeholder="0"
                    />
                    <Input
                      type="number"
                      min={0}
                      value={item.unitPrice}
                      onChange={(e) => updateItem(idx, "unitPrice", e.target.value)}
                      className="h-9 text-sm text-right"
                      placeholder="0.00"
                    />
                    <div className="text-sm text-right text-gray-900 dark:text-white pr-1" style={{ fontWeight: 500 }}>
                      {amount > 0 ? formatCurrency(amount) : "—"}
                    </div>
                    <button
                      onClick={() => removeItem(idx)}
                      disabled={items.length <= 1}
                      className="p-1.5 rounded hover:bg-red-50 dark:hover:bg-red-900/20 text-gray-400 hover:text-red-500 transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>

            {/* Totals */}
            <div className="mt-4 max-w-xs ml-auto space-y-1.5">
              <div className="flex justify-between text-xs px-1">
                <span className="text-gray-500 dark:text-zinc-400">Subtotal</span>
                <span className="text-gray-700 dark:text-zinc-300" style={{ fontWeight: 500 }}>
                  {formatCurrency(subtotal)}
                </span>
              </div>
              <div className="flex justify-between text-xs px-1">
                <span className="text-gray-500 dark:text-zinc-400">GST (12%)</span>
                <span className="text-gray-700 dark:text-zinc-300">{formatCurrency(gstAmount)}</span>
              </div>
              <div className="flex justify-between items-center pt-2 mt-2 border-t-2 px-1" style={{ borderColor: "var(--brand-primary)" }}>
                <span className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 700 }}>Total</span>
                <span className="text-lg" style={{ fontWeight: 800, color: "var(--brand-primary)" }}>
                  {formatCurrency(totalAmount)}
                </span>
              </div>
            </div>
          </div>

          {/* ═══════════ Notes Section ═══════════ */}
          <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start">
            <div>
              <h3 className="text-sm text-gray-900 dark:text-white mb-1" style={{ fontWeight: 600 }}>
                Additional Notes
              </h3>
              <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                Special instructions or internal notes for this purchase order.
              </p>
            </div>
            <div>
              <Textarea
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Any special instructions, delivery notes, or internal comments..."
                rows={3}
                className="resize-none"
              />
            </div>
          </div>
        </div>

        {/* Summary Bar */}
        {validItems.length > 0 && (
          <div className="mt-4 flex items-center justify-between p-4 rounded-lg border border-gray-200 dark:border-zinc-800 bg-gray-50 dark:bg-zinc-900">
            <div className="flex items-center gap-4">
              <div className="flex items-center gap-2">
                <ShoppingCart className="w-4 h-4 text-gray-400" />
                <span className="text-sm text-gray-600 dark:text-zinc-400">
                  <span style={{ fontWeight: 600 }} className="text-gray-900 dark:text-white">{validItems.length}</span> item{validItems.length !== 1 ? "s" : ""}
                </span>
              </div>
              {selectedSupplier && (
                <span className="text-xs text-gray-500 dark:text-zinc-400">
                  Supplier: <span style={{ fontWeight: 500 }} className="text-gray-700 dark:text-zinc-300">{selectedSupplier.name}</span>
                </span>
              )}
            </div>
            <div className="flex items-center gap-4">
              <span className="text-sm text-gray-500 dark:text-zinc-400">Total:</span>
              <span className="text-lg" style={{ fontWeight: 700, color: "var(--brand-primary)" }}>
                {formatCurrency(totalAmount)}
              </span>
            </div>
          </div>
        )}
      </div>
    </>
  );
}




