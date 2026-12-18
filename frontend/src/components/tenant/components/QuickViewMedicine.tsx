"use client";

import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from "@/components/ui/sheet";
import type { Medicine } from "@/components/tenant/features/pharmacy/data/pharmacy";
import { displayRef } from "@/lib/display-ref";

interface QuickViewMedicineProps {
  medicine: Medicine | null;
  isOpen: boolean;
  onClose: () => void;
  onViewFull: (id: string) => void;
  onEdit: (id: string) => void;
}

export function QuickViewMedicine({
  medicine,
  isOpen,
  onClose,
  onViewFull,
  onEdit,
}: QuickViewMedicineProps) {
  if (!medicine) return null;
  const medicineCode = displayRef((medicine as Medicine & { code?: string }).code, medicine.id);

  return (
    <Sheet open={isOpen} onOpenChange={onClose}>
      <SheetContent className="w-full sm:max-w-lg p-0 gap-0">
        <SheetHeader variant="brand">
          <SheetTitle>{medicine.name}</SheetTitle>
          <SheetDescription>{medicineCode}</SheetDescription>
        </SheetHeader>

        <div className="p-6 space-y-2 text-sm">
          <p><span style={{ fontWeight: 600 }}>Category:</span> {medicine.category}</p>
          <p><span style={{ fontWeight: 600 }}>Stock:</span> {medicine.stockQty}</p>
          <p><span style={{ fontWeight: 600 }}>Status:</span> {medicine.status}</p>
          <p><span style={{ fontWeight: 600 }}>Supplier:</span> {medicine.supplierName}</p>
        </div>

        <div className="px-6 py-4 border-t border-gray-200 dark:border-zinc-800 flex gap-2">
          <Button variant="outline" className="flex-1" onClick={() => onViewFull(medicine.id)}>
            View Full
          </Button>
          <Button className="flex-1" onClick={() => onEdit(medicine.id)}>
            Edit
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  );
}
