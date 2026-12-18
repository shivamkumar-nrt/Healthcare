import type { SortingState } from "@tanstack/react-table";

const DEFAULT_SORT = "createdAt:DESC";

const MEDICINE_SORT_FIELD_MAP: Record<string, string> = {
  name: "name",
  category: "category",
  manufacturer: "manufacturer",
  batchNo: "batchNo",
  stockQty: "stockQty",
  mrp: "mrp",
  expiryDate: "expiryDate",
  rackLocation: "rackLocation",
  status: "status",
};

export function mapMedicineSortingToApi(sorting: SortingState): string {
  const primary = sorting[0];
  if (!primary) {
    return DEFAULT_SORT;
  }

  const field = MEDICINE_SORT_FIELD_MAP[primary.id];
  if (!field) {
    return DEFAULT_SORT;
  }

  return `${field}:${primary.desc ? "DESC" : "ASC"}`;
}

export function isMedicineColumnServerSortable(columnId: string): boolean {
  return Object.prototype.hasOwnProperty.call(
    MEDICINE_SORT_FIELD_MAP,
    columnId,
  );
}
