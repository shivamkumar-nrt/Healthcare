"use client";

import { ApiEndpoints } from "@/config/api";
import { clientApi, clientPaginatedApi } from "@/lib/client-api";
import type { PaginatedData } from "@/types/api";
import {
  resolvePharmacyDosageForm,
  routeForDosageForm,
} from "./pharmacy-medicine-form";

export type MedicineStatus =
  | "In Stock"
  | "Low Stock"
  | "Out of Stock"
  | "Expired"
  | "Near Expiry";

export type SupplierStatus = "Active" | "Inactive";

export type PurchaseOrderStatus =
  | "Draft"
  | "Ordered"
  | "Partially Received"
  | "Received"
  | "Cancelled";

export type StockTransactionType =
  | "Stock In"
  | "Stock Out"
  | "Adjustment"
  | "Dispensed"
  | "Returned"
  | "Expired Removal";

export interface PharmacyMedicine {
  id: string;
  code: string;
  name: string;
  genericName: string;
  category: string;
  manufacturer: string;
  batchNo: string;
  hsnCode: string;
  schedule: string;
  composition: string;
  strength: string;
  packSize: string;
  purchaseUnitLabel: string;
  salesUnitLabel: string;
  unitsPerPurchaseUnit: number;
  mrp: number;
  purchasePrice: number;
  sellingPrice: number;
  gstPercent: number;
  stockQty: number;
  totalStockQty: number;
  warehouseStockQty: number;
  pharmacyStockQty: number;
  minStockLevel: number;
  maxStockLevel: number;
  reorderLevel: number;
  expiryDate: string;
  mfgDate: string;
  rackLocation: string;
  supplierId: string;
  supplierName: string;
  status: MedicineStatus;
  isActive: boolean;
  createdDate: string;
  lastRestocked: string;
  barcode: string;
  prescriptionRequired: boolean;
  storageCondition: string;
  sideEffects: string;
  contraindications: string;
  /** Tablet, Lotion, Shampoo... as the pharmacy records it; null on older items. */
  dosageForm?: string | null;
}

export interface PharmacySupplier {
  id: string;
  code: string;
  name: string;
  contactPerson: string;
  phone: string;
  email: string;
  address: string;
  gstin: string;
  drugLicense: string;
  /** Empty when nobody has been given the date. Blank is a real answer. */
  drugLicenseValidUpto: string;
  status: SupplierStatus;
  rating: number;
  totalOrders: number;
  lastOrderDate: string;
  paymentTerms: string;
  createdDate: string;
  isActive: boolean;
}

export interface PharmacyPurchaseOrderItem {
  id: string;
  medicineId: string;
  medicineName: string;
  qty: number;
  receivedQty: number;
  unitPrice: number;
  gstPercent: number;
  amount: number;
}

export interface PharmacyPurchaseOrder {
  id: string;
  code: string;
  supplierId: string;
  supplierName: string;
  orderDate: string;
  expectedDelivery: string | null;
  receivedDate: string | null;
  status: PurchaseOrderStatus;
  items: PharmacyPurchaseOrderItem[];
  subtotal: number;
  gstAmount: number;
  totalAmount: number;
  notes: string;
  createdBy: string;
  createdAt: string;
}

export interface PharmacyStockTransaction {
  id: string;
  code: string;
  medicineId: string;
  medicineName: string;
  type: StockTransactionType;
  qty: number;
  previousQty: number;
  newQty: number;
  batchNo: string;
  referenceId: string;
  referenceType: string;
  pharmacyId: string | null;
  pharmacyName: string | null;
  warehouseId: string | null;
  warehouseName: string | null;
  performedBy: string;
  date: string;
  notes: string;
}

export interface PharmacySummary {
  total: number;
  inStock: number;
  lowStock: number;
  outOfStock: number;
  nearExpiry: number;
  inventoryValue: number;
  totalStockQty: number;
  warehouseStockQty: number;
  pharmacyStockQty: number;
}

/**
 * How a pharmacy gets its stock. A godown is optional:
 * - `independent` buys from suppliers itself;
 * - `hub` buys itself and supplies other pharmacies;
 * - `fed` is supplied by a godown (`warehouseId`) or a hub (`parentPharmacyId`).
 */
export type PharmacyStockMode = "independent" | "hub" | "fed";

export interface PharmacyLocation {
  id: string;
  tenantId: string;
  name: string;
  code: string;
  description: string | null;
  branchId: string;
  branchName: string | null;
  stockMode: PharmacyStockMode;
  warehouseId: string | null;
  warehouseName: string | null;
  parentPharmacyId: string | null;
  parentPharmacyName: string | null;
  allowDirectPurchase: boolean;
  contactPerson: string | null;
  phone: string | null;
  email: string | null;
  managerName: string | null;
  managerEmail: string | null;
  managerPhone: string | null;
  isActive: boolean;
  isDefault: boolean;
  stockItemCount: number;
  totalStockQty: number;
  createdAt: string;
  updatedAt: string;
}

export interface PharmacyLocationOption {
  id: string;
  name: string;
  code: string;
  branchId: string;
  stockMode: PharmacyStockMode;
  warehouseId: string | null;
  parentPharmacyId: string | null;
  /** Whether a supplier delivery may be put straight into this pharmacy. */
  receivesFromSupplier: boolean;
  isDefault: boolean;
}

export interface PharmacyWarehouse {
  id: string;
  tenantId: string;
  name: string;
  code: string;
  description: string | null;
  /** The owning branch; null is a central godown. */
  branchId: string | null;
  branchName: string | null;
  contactPerson: string | null;
  phone: string | null;
  email: string | null;
  managerName: string | null;
  managerEmail: string | null;
  managerPhone: string | null;
  isActive: boolean;
  isDefault: boolean;
  stockItemCount: number;
  totalStockQty: number;
  createdAt: string;
  updatedAt: string;
}

export interface PharmacyWarehouseOption {
  id: string;
  name: string;
  code: string;
  branchId: string | null;
  isDefault: boolean;
}

export interface PharmacyStockTransfer {
  id: string;
  code: string;
  medicineId: string;
  medicineName: string;
  sourceWarehouseId: string | null;
  sourceWarehouseName: string | null;
  sourcePharmacyId: string | null;
  sourcePharmacyName: string | null;
  destinationPharmacyId: string;
  destinationPharmacyName: string;
  quantity: number;
  reason: string | null;
  notes: string | null;
  createdAt: string;
}

export interface PharmacyStockBalance {
  id: string;
  medicineId: string;
  medicineName: string;
  medicineCode: string;
  locationType: "warehouse" | "pharmacy";
  warehouseId: string | null;
  warehouseName: string | null;
  pharmacyId: string | null;
  pharmacyName: string | null;
  locationLabel: string;
  stockQty: number;
  lastMovementAt: string | null;
  lastMovementType: string | null;
  lastMovementCode: string | null;
}

export interface PharmacyMedicineSuggestion {
  id: string;
  code: string;
  name: string;
  genericName: string;
  strength: string;
  category: string;
  stockQty: number;
  status: MedicineStatus;
  type: string;
  strengths: string[];
  route: string;
  defaultFreq: string;
  isActive: boolean;
}

/**
 * What an import did, per file.
 *
 * Row errors carry the spreadsheet row number rather than an index, because
 * the person fixing the file is looking at a spreadsheet, not at an array.
 */
export interface PharmacyImportResult {
  createdCount: number;
  updatedCount: number;
  successCount: number;
  failureCount: number;
  rowErrors: Array<{ row: number; message: string }>;
}

export interface MedicineImportResult {
  createdCount: number;
  updatedCount: number;
  successCount: number;
  failureCount: number;
  rowErrors: Array<{ row: number; message: string }>;
}

export type PendingPrescriptionStatus =
  | "Pending"
  | "Partially Dispensed"
  | "Dispensed";

export interface PendingPrescriptionItem {
  id: string;
  medication: string;
  dosage: string | null;
  frequency: string | null;
  duration: string | null;
  instructions: string | null;
  type: string | null;
  prescribedQty: number;
  dispensedQty: number;
  pendingQty: number;
  matchedMedicineId: string | null;
  matchedMedicineCode: string | null;
}

export interface PendingPrescription {
  id: string;
  consultationId: string;
  patientId: string;
  patientNumber: string;
  patientName: string;
  branchId: string;
  branchName: string | null;
  doctorName: string;
  department: string;
  date: string;
  time: string;
  status: PendingPrescriptionStatus;
  totalPendingQty: number;
  items: PendingPrescriptionItem[];
  /**
   * Set when the patient asked for this prescription again from the portal.
   * Such a row is in the pharmacy's list whatever date it was written on.
   */
  reorderRequestId?: string | null;
  reorderRequestedAt?: string | null;
}

export interface PharmacyPosSaleItem {
  id: string;
  medicineId: string;
  medicineCode: string;
  medicineName: string;
  strength: string | null;
  qty: number;
  unitPrice: number;
  gstPercent: number;
  subtotal: number;
  gstAmount: number;
  totalAmount: number;
}

export interface PharmacyPosAdjustmentEvent {
  label: string;
  createdAt: string;
  items: PharmacyPosSaleItem[];
}

export interface PharmacyPosSale {
  id: string;
  code: string;
  kind: "Sale" | "Adjustment";
  parentSaleId: string | null;
  branchId: string | null;
  customerType: "walkin" | "patient";
  patientId: string | null;
  patientNumber: string | null;
  customerName: string;
  customerMobile: string | null;
  paymentMethod: "Cash" | "Card" | "UPI";
  subtotal: number;
  gstAmount: number;
  discountAmount: number;
  discountPercent: number;
  totalAmount: number;
  paidAmount: number;
  dueAmount: number;
  paymentStatus: "Paid" | "Partial" | "Pending";
  itemCount: number;
  consultationId: string | null;
  prescriptionId: string | null;
  createdAt: string;
  hasAdjustments: boolean;
  hasReturns: boolean;
  statusLabel: string;
  originalItemCount: number;
  pharmacyId: string | null;
  items: PharmacyPosSaleItem[];
  originalItems: PharmacyPosSaleItem[];
  adjustments: PharmacyPosAdjustmentEvent[];
}

export interface PharmacyPosHeldBill {
  id: string;
  code: string;
  branchId: string | null;
  pharmacyId: string | null;
  customerType: "walkin" | "patient";
  patientId: string | null;
  patientNumber: string | null;
  customerName: string;
  customerMobile: string | null;
  paymentMethod: "Cash" | "Card" | "UPI";
  discountPercent: number;
  paidAmount: number;
  dueAmount: number;
  paymentStatus: "Paid" | "Partial" | "Pending";
  consultationId: string | null;
  prescriptionId: string | null;
  items: PharmacyPosSaleItem[];
  createdAt: string;
}

export interface PharmacyPosCheckoutPayload {
  branchId?: string;
  pharmacyId?: string;
  customerType: "walkin" | "patient";
  patientId?: string;
  customerName?: string;
  customerMobile?: string;
  paymentMethod: "Cash" | "Card" | "UPI";
  discountPercent?: number;
  paidAmount?: number;
  consultationId?: string;
  prescriptionId?: string;
  /**
   * Who prescribed, when the bill did not come from a consultation.
   *
   * `doctorId` for somebody on staff; `doctorName` with no id is an outside
   * doctor. This is what fills the Schedule H1 register's prescriber column,
   * which is the first thing a drug inspector reads.
   */
  doctorId?: string;
  doctorName?: string;
  doctorRegistrationNo?: string;
  notes?: string;
  items: Array<{
    medicineId: string;
    qty: number;
    /** Left out, the server allocates by FEFO — the normal case. */
    batchId?: string;
    /** Required once the chosen batch skips one expiring sooner. */
    fefoOverrideReason?: PharmacyFefoOverrideReason;
    /** A discount on this line alone, applied before any bill discount. */
    discountPercent?: number;
  }>;
  /**
   * How the bill was settled when it took more than one tender. The amounts
   * must add up to what was paid; the server refuses a split that does not.
   */
  payments?: Array<{
    method: "Cash" | "Card" | "UPI";
    amount: number;
    referenceNo?: string;
  }>;
  /** A charge that is not goods, so it carries no HSN and no GST. */
  deliveryCharge?: number;
  /**
   * The terminal's own id for this checkout, so a replayed bill is recognised
   * rather than becoming a second sale. Only queued bills need it.
   */
  clientRequestId?: string;
  /** When the counter issued it, if that was during an outage. */
  takenOfflineAt?: string;
}

export type PharmacyFefoOverrideReason =
  | "Damaged Pack"
  | "Customer Request"
  | "Batch Recall"
  | "Physical Shortage"
  | "Other";

export const PHARMACY_FEFO_OVERRIDE_REASONS: PharmacyFefoOverrideReason[] = [
  "Damaged Pack",
  "Customer Request",
  "Batch Recall",
  "Physical Shortage",
  "Other",
];

export type PharmacyExpiryBucket =
  | "expired"
  | "within30"
  | "within60"
  | "within90"
  | "within180"
  | "healthy";

export interface PharmacyBatchRegisterRow {
  id: string;
  medicineId: string;
  medicineName: string;
  medicineCode: string;
  strength: string | null;
  category: string | null;
  batchNo: string;
  expiryDate: string;
  /** Negative once the batch has expired. */
  daysToExpiry: number;
  bucket: PharmacyExpiryBucket;
  status: string;
  stockQty: number;
  /** At purchase price, not MRP - what expires is money already spent. */
  stockValue: number;
  mrp: number;
  purchasePrice: number;
  /** Who the goods came from — a return has to go back to them. */
  supplierId: string | null;
  supplierName: string | null;
  supplierInvoiceNo: string | null;
  receivedAt: string | null;
}

export interface PharmacyBatchRegister {
  rows: PharmacyBatchRegisterRow[];
  /** Computed over every match, not only the rows returned. */
  summary: Array<{
    bucket: PharmacyExpiryBucket;
    batchCount: number;
    stockQty: number;
    stockValue: number;
  }>;
  totalCount: number;
  truncated: boolean;
}

export interface PharmacyMedicineFacets {
  categories: Array<{ value: string; count: number }>;
  manufacturers: Array<{ value: string; count: number }>;
  /** The molecule master, grouped by the API rather than by paging the catalogue. */
  salts: Array<{ value: string; count: number }>;
  /** Items a category filter can never find. */
  uncategorisedCount: number;
  unattributedCount: number;
  /** Items no generic substitute lookup can ever reach. */
  unsaltedCount: number;
}

/**
 * A sale return, as the GST document it actually is (§1 Sale Return).
 *
 * Named "credit note" by the backend because that is what it is legally. The
 * Sales Returns screen calls it a return because that is what the person at
 * the counter did.
 */
export interface PharmacySaleReturnNote {
  id: string;
  noteNumber: string;
  noteDate: string;
  financialYear: string;
  saleId: string | null;
  reason: string | null;
  taxableValue: number;
  totalAmount: number;
  items: Array<{
    id: string;
    medicineName?: string | null;
    quantity: number;
    lineTotal?: number;
  }>;
}

/** One manufacturer's stock position (§4 Company wise stock). */
export interface PharmacyCompanyStockRow {
  manufacturer: string;
  itemCount: number;
  stockQty: number;
  stockValue: number;
  retailValue: number;
  outOfStockCount: number;
  lowStockCount: number;
}

export interface PharmacyCompanyStock {
  companies: PharmacyCompanyStockRow[];
  totalCompanies: number;
  totalItems: number;
  totalStockValue: number;
  totalRetailValue: number;
}

export type PharmacyStorageNodeType = "Room" | "Rack" | "Shelf" | "Bin";

export interface PharmacyStorageLocation {
  id: string;
  branchId: string;
  parentId: string | null;
  nodeType: PharmacyStorageNodeType;
  /** This node's own segment - `R3` - not the whole path. */
  code: string;
  /** The printable path, `DW1-R3-S2`, composed from the ancestors. */
  fullCode: string;
  name: string;
  isRefrigerated: boolean;
  /**
   * The band a reading is judged against, or `null` if this location is not
   * monitored at all (§8).
   *
   * A location with no band cannot accept a temperature reading, so setting
   * one is precisely what puts a fridge into the register.
   */
  minCelsius: number | null;
  maxCelsius: number | null;
  isActive: boolean;
  notes: string | null;
}

export interface PharmacyPickingSheetRow extends PharmacyBatchRegisterRow {
  /** Null means unplaced: it still needs finding, just not on the route. */
  storageFullCode: string | null;
  storageName: string | null;
  isRefrigerated: boolean;
}

export interface PharmacyPickingSheet {
  withinDays: number;
  generatedAt: string;
  rows: PharmacyPickingSheetRow[];
  totals: {
    lineCount: number;
    stockQty: number;
    stockValue: number;
    /** Counted rather than hidden - nobody can be sent to fetch these. */
    unplaced: number;
  };
}

export type PharmacySupplierBillStatus =
  | "Unpaid"
  | "Partially Paid"
  | "Paid"
  | "Cancelled";

export type PharmacySupplierPaymentMethod =
  | "Cash"
  | "Cheque"
  | "NEFT"
  | "RTGS"
  | "UPI"
  | "Adjustment";

export const PHARMACY_SUPPLIER_PAYMENT_METHODS: PharmacySupplierPaymentMethod[] =
  ["Cash", "Cheque", "NEFT", "RTGS", "UPI", "Adjustment"];

export interface PharmacySupplierBill {
  id: string;
  code: string;
  supplierId: string;
  supplierName: string | null;
  supplierBillNo: string;
  billDate: string;
  dueDate: string | null;
  purchaseOrderId: string | null;
  subtotal: number;
  discountAmount: number;
  taxableValue: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
  cessAmount: number;
  freightAmount: number;
  otherCharges: number;
  roundOffAmount: number;
  totalAmount: number;
  /** Derived from the allocations, never written on its own. */
  paidAmount: number;
  /** Floored at zero; an overpayment is a credit, not a negative payable. */
  outstandingAmount: number;
  status: PharmacySupplierBillStatus;
  notes: string | null;
}

export interface PharmacySupplierPayment {
  id: string;
  code: string;
  supplierId: string;
  paymentDate: string;
  method: string;
  referenceNo: string | null;
  amount: number;
  allocatedAmount: number;
  /** Paid but not yet claimed by any bill. */
  unallocatedAmount: number;
  allocations: Array<{ billId: string; billNo: string; amount: number }>;
  notes: string | null;
}

export type PharmacyAgeingBucket =
  | "notDue"
  | "days1To30"
  | "days31To60"
  | "days61To90"
  | "over90";

export interface PharmacyAgeingRow {
  bucket: PharmacyAgeingBucket;
  label: string;
  billCount: number;
  outstanding: number;
}

export interface PharmacyPayablesAgeing {
  asOfDate: string;
  suppliers: Array<{
    supplierId: string;
    supplierName: string;
    outstanding: number;
    buckets: PharmacyAgeingRow[];
    oldestOverdueDays: number;
  }>;
  totals: PharmacyAgeingRow[];
  outstanding: number;
}

export interface PharmacySupplierStatement {
  supplierId: string;
  supplierName: string;
  period: { from: string; to: string };
  openingBalance: number;
  rows: Array<{
    date: string;
    kind: string;
    reference: string;
    narration: string | null;
    credit: number;
    debit: number;
    balance: number;
  }>;
  closingBalance: number;
  totalCredit: number;
  totalDebit: number;
}

export interface PharmacyRateVariance {
  rows: Array<{
    medicineId: string;
    medicineName: string;
    bestRate: number;
    bestSupplierName: string;
    worstRate: number;
    worstSupplierName: string;
    spread: number;
    spreadPercent: number;
    suppliers: Array<{
      supplierId: string;
      supplierName: string;
      lastRate: number;
      lastPurchasedOn: string | null;
      quantityPurchased: number;
    }>;
  }>;
}

export type PharmacySalesGroupBy =
  | "item"
  | "category"
  | "operator"
  | "tender"
  | "doctor"
  | "patient"
  | "day"
  | "branch";

export interface PharmacySalesReportRow {
  key: string;
  label: string;
  /** Distinct bills, not lines. */
  billCount: number;
  qty: number;
  grossAmount: number;
  discountAmount: number;
  taxableValue: number;
  taxAmount: number;
  netAmount: number;
  cogs: number;
  margin: number;
  marginPercent: number;
}

export interface PharmacySalesReport {
  period: { from: string; to: string };
  groupBy: PharmacySalesGroupBy;
  rows: PharmacySalesReportRow[];
  totals: PharmacySalesReportRow;
  /** Adjustments are excluded from the rows and reported here instead. */
  adjustmentAmount: number;
}

export interface PharmacyRxConversionRow {
  doctorId: string | null;
  doctorName: string;
  prescriptions: number;
  dispensed: number;
  conversionPercent: number;
}

export interface PharmacyRxConversion {
  period: { from: string; to: string };
  rows: PharmacyRxConversionRow[];
  totals: PharmacyRxConversionRow;
}

export interface PharmacyClosingStock {
  asOfDate: string;
  rows: Array<{
    medicineId: string;
    medicineName: string;
    medicineCode: string;
    category: string | null;
    batchId: string | null;
    stockQty: number;
    unitCost: number;
    stockValue: number;
  }>;
  totals: { lineCount: number; stockQty: number; stockValue: number };
  /** Stated by the server rather than assumed by the reader. */
  valuationBasis: string;
}

export type PharmacySalesGroupByOption = {
  value: PharmacySalesGroupBy;
  label: string;
};

export const PHARMACY_SALES_GROUPINGS: PharmacySalesGroupByOption[] = [
  { value: "item", label: "By item" },
  { value: "category", label: "By category" },
  { value: "operator", label: "By operator" },
  { value: "tender", label: "By payment method" },
  { value: "doctor", label: "By prescriber" },
  { value: "patient", label: "By patient" },
  { value: "day", label: "By day" },
  { value: "branch", label: "By branch" },
];

export type PharmacyIndentStatus =
  | "Draft"
  | "Submitted"
  | "Approved"
  | "Partially Issued"
  | "Issued"
  | "Cancelled";

export const PHARMACY_INDENT_STATUSES: PharmacyIndentStatus[] = [
  "Draft",
  "Submitted",
  "Approved",
  "Partially Issued",
  "Issued",
  "Cancelled",
];

export interface PharmacyDepartmentStore {
  id: string;
  code: string;
  name: string;
  branchId: string;
  isActive: boolean;
}

export interface PharmacyIndentItem {
  id: string;
  medicineId: string;
  /** Snapshotted, so a rename cannot rewrite an issued indent. */
  medicineName: string;
  requestedQty: number;
  approvedQty: number;
  issuedQty: number;
  returnedQty: number;
  consumedQty: number;
  notes: string | null;
}

export interface PharmacyIndent {
  id: string;
  code: string;
  departmentStoreId: string;
  departmentStore?: { id: string; name: string; code: string } | null;
  branchId: string;
  branch?: { id: string; name: string } | null;
  sourcePharmacyId: string | null;
  status: PharmacyIndentStatus;
  purpose: string | null;
  requiredBy: string | null;
  requestedByUserId: string;
  requestedAt: string;
  approvedByUserId: string | null;
  approvedAt: string | null;
  issuedByUserId: string | null;
  issuedAt: string | null;
  notes: string | null;
  cancelReason: string | null;
  items: PharmacyIndentItem[];
}

export interface PharmacyGstRateRow {
  ratePercent: number;
  taxableValue: number;
  igst: number;
  cgst: number;
  sgst: number;
  cess: number;
}

export interface PharmacyGstr1 {
  period: { from: string; to: string };
  gstin: string | null;
  b2b: Array<{
    buyerGstin: string;
    buyerName: string | null;
    invoices: Array<{
      invoiceNumber: string;
      invoiceDate: string;
      invoiceValue: number;
      placeOfSupply: string | null;
      reverseCharge: "N" | "Y";
      invoiceType: "Regular";
      items: PharmacyGstRateRow[];
    }>;
  }>;
  b2cs: Array<
    {
      supplyType: "INTER" | "INTRA";
      placeOfSupply: string | null;
    } & PharmacyGstRateRow
  >;
  cdnr: PharmacyGstCdnRow[];
  cdnur: PharmacyGstCdnRow[];
  hsn: Array<{
    hsnCode: string;
    description: string | null;
    uqc: string;
    totalQty: number;
    totalValue: number;
    taxableValue: number;
    ratePercent: number;
    igst: number;
    cgst: number;
    sgst: number;
    cess: number;
  }>;
  documents: Array<{
    natureOfDocument: string;
    fromSerial: string;
    toSerial: string;
    totalNumber: number;
    cancelled: number;
  }>;
  counts: { invoices: number; creditNotes: number };
}

export interface PharmacyGstCdnRow {
  buyerGstin: string | null;
  buyerName: string | null;
  noteNumber: string;
  noteDate: string;
  noteType: "C" | "D";
  originalInvoiceNumber: string | null;
  originalInvoiceDate: string | null;
  placeOfSupply: string | null;
  noteValue: number;
  items: PharmacyGstRateRow[];
}

export interface PharmacyGstr3b {
  period: { from: string; to: string };
  /** 3.1(a) — outward taxable supplies. */
  outwardTaxable: {
    taxableValue: number;
    igst: number;
    cgst: number;
    sgst: number;
    cess: number;
  };
  /** 3.1(c) — nil-rated and exempt. */
  outwardNilRatedExempt: { taxableValue: number };
  /** 4(A)(5) — input credit from the period's purchases. */
  eligibleItc: { igst: number; cgst: number; sgst: number; cess: number };
  /** Output tax net of input credit. */
  netPayable: { igst: number; cgst: number; sgst: number; cess: number };
}

export interface PharmacyPurchaseRegisterRow {
  supplierName: string;
  supplierGstin: string | null;
  invoiceNumber: string | null;
  invoiceDate: string | null;
  taxableValue: number;
  igst: number;
  cgst: number;
  sgst: number;
  cess: number;
  totalAmount: number;
}

export interface PharmacyPurchaseRegister {
  period: { from: string; to: string };
  rows: PharmacyPurchaseRegisterRow[];
  totals: {
    taxableValue: number;
    igst: number;
    cgst: number;
    sgst: number;
    cess: number;
    totalAmount: number;
  };
}

export interface PharmacyTallyExport {
  xml: string;
  /** §9's secondary format, built from the same vouchers as the XML. */
  csv: string;
  voucherCount: number;
  totals: Record<string, number>;
}

export type PharmacyExportKind = "tally" | "gstr1" | "gstr3b";
export type PharmacyExportFormat = "xml" | "csv";

export interface PharmacyExportLogEntry {
  id: string;
  kind: PharmacyExportKind;
  format: PharmacyExportFormat;
  dateFrom: string;
  dateTo: string;
  mode: string | null;
  voucherCount: number;
  totalValue: number;
  contentHash: string;
  exportedByName: string | null;
  createdAt: string;
}

export interface PharmacyExportRecordResult {
  log: PharmacyExportLogEntry;
  previouslyExported: boolean;
  /**
   * The period was exported before and the file has changed since.
   *
   * The one case somebody has to be told about: the accountant has already
   * booked vouchers that no longer match what this period produces.
   */
  contentChangedSinceLastExport: boolean;
}

export interface PharmacyPatientCreditBill {
  saleId: string;
  invoiceNumber: string;
  invoiceDate: string;
  totalAmount: number;
  paidAmount: number;
  outstanding: number;
  ageDays: number;
}

export interface PharmacyPatientCreditRow {
  key: string;
  patientId: string | null;
  customerName: string;
  customerMobile: string | null;
  billCount: number;
  outstanding: number;
  oldestInvoiceDate: string;
  oldestDays: number;
  buckets: {
    current: number;
    days30: number;
    days60: number;
    days90Plus: number;
  };
  bills: PharmacyPatientCreditBill[];
}

export interface PharmacyPatientCreditReport {
  asOf: string;
  rows: PharmacyPatientCreditRow[];
  totals: {
    customers: number;
    bills: number;
    outstanding: number;
    current: number;
    days30: number;
    days60: number;
    days90Plus: number;
  };
}

export type PharmacyTransferStatus = "In Transit" | "Received" | "Cancelled";

export interface PharmacyInTransitTransfer {
  id: string;
  code: string;
  status: PharmacyTransferStatus;
  quantity: number;
  receivedQty: number | null;
  dispatchedAt: string | null;
  receivedAt: string | null;
  discrepancyNote: string | null;
  reason: string | null;
  notes: string | null;
  medicine?: { id: string; name: string; code: string } | null;
  batch?: { id: string; batchNo: string; expiryDate: string } | null;
  sourcePharmacy?: { id: string; name: string } | null;
  sourceWarehouse?: { id: string; name: string } | null;
  destinationPharmacy?: { id: string; name: string } | null;
}

export const PHARMACY_TEMPLATE_KEYS = [
  "invoice",
  "refill_reminder",
  "batch_recall",
  "course_review",
] as const;
export type PharmacyTemplateKey = (typeof PHARMACY_TEMPLATE_KEYS)[number];
export type PharmacyTemplateLanguage = "en" | "hi";

export interface PharmacyMessageTemplate {
  templateKey: PharmacyTemplateKey;
  language: PharmacyTemplateLanguage;
  label: string;
  title: string;
  body: string;
  /** False means this is the built-in wording, not something the clinic wrote. */
  isCustom: boolean;
  isActive: boolean;
  placeholders: string[];
}

export interface PharmacyDiscountApprover {
  userId: string;
  name: string;
  roleName: string;
}

export interface PharmacyDayEndReport {
  date: string;
  billCount: number;
  adjustmentCount: number;
  billedAmount: number;
  methods: Array<{
    method: string;
    collected: number;
    refunded: number;
    net: number;
  }>;
  /** Settled from an advance topped up earlier — never today's cash. */
  walletSettled: number;
  dueAmount: number;
  expectedCash: number;
  expectedBanked: number;
  expectedTotal: number;
}

export interface PharmacyApprovalPinStatus {
  isSet: boolean;
  setAt: string | null;
  lockedUntil: string | null;
}

export type PharmacyWriteOffReason =
  | "Expired"
  | "Damaged"
  | "Breakage"
  | "Theft"
  | "Recall"
  | "Other";

export const PHARMACY_WRITE_OFF_REASONS: PharmacyWriteOffReason[] = [
  "Expired",
  "Damaged",
  "Breakage",
  "Theft",
  "Recall",
  "Other",
];

export type PharmacyWriteOffStatus = "Pending" | "Approved" | "Rejected";

export interface PharmacyWriteOff {
  id: string;
  code: string;
  medicineId: string;
  medicineName: string;
  batchId: string;
  batchNo: string;
  expiryDate: string | null;
  quantity: number;
  /** Cost at the moment of request, not today's. */
  unitCost: number;
  totalCost: number;
  reason: PharmacyWriteOffReason;
  status: PharmacyWriteOffStatus;
  requestedByUserId: string;
  requestedByName: string | null;
  requestedAt: string;
  approvedByUserId: string | null;
  approvedByName: string | null;
  approvedAt: string | null;
  rejectionReason: string | null;
  notes: string | null;
}

/** `batches` holds the batch numbers moved, so the run can be reported. */
export interface PharmacyQuarantineRunResult {
  quarantined: number;
  batches: string[];
}

export interface PharmacyMedicineBatch {
  id: string;
  medicineId: string;
  batchNo: string;
  expiryDate: string;
  mfgDate: string | null;
  daysToExpiry: number;
  isExpired: boolean;
  isSellable: boolean;
  stockQty: number;
  /** Stock in the location being dispensed from, not tenant-wide. */
  availableQty: number;
  mrp: number;
  purchasePrice: number;
  sellingPrice: number;
  supplierId: string | null;
  supplierName: string | null;
  supplierInvoiceNo: string | null;
  receivedAt: string | null;
  status: string;
  /**
   * Physically suspect but still countable as stock.
   *
   * Set when a damage, breakage or recall write-off has been raised against
   * this batch and nobody has approved it yet. Until approval every count
   * still calls the stock sellable, which is exactly the gap the counter
   * needs told about — handing over a crushed strip is worse than a stock-out.
   */
  damageFlagReason: string | null;
  damageFlagQty: number;
  notes: string | null;
}

export interface PharmacyFefoAllocation {
  batchId: string;
  batchNo: string;
  expiryDate: string;
  qty: number;
  daysToExpiry: number;
}

export interface PharmacyFefoPreview {
  medicineId: string;
  requestedQty: number;
  allocations: PharmacyFefoAllocation[];
  allocatedQty: number;
  shortfallQty: number;
  skipped: Array<{ batchId: string; batchNo: string; reason: string }>;
  /** Null when no course was given, or none could be read from it. */
  courseDays: number | null;
  /**
   * Set only when the batch being dispensed expires before the course ends.
   * Null is both the normal case and what an unreadable duration produces.
   */
  courseWarning: {
    shortfallDays: number;
    batchNo: string;
    expiryDate: string;
  } | null;
}

/**
 * §2.3: one HSN code's tax, valid from a date.
 *
 * `isCurrent` is derived server-side rather than by comparing dates in the
 * browser — a rate is current relative to the invoice being priced, and the
 * screen should not be the thing that decides that.
 */
export interface PharmacyTaxRate {
  id: string;
  hsnCode: string;
  description: string | null;
  ratePercent: number;
  cessPercent: number;
  isExempt: boolean;
  effectiveFrom: string;
  isActive: boolean;
  isCurrent: boolean;
  notes: string | null;
}

export interface PharmacyTaxRatePayload {
  hsnCode: string;
  description?: string;
  ratePercent: number;
  cessPercent?: number;
  isExempt?: boolean;
  effectiveFrom: string;
  notes?: string;
}

/** Items whose stored GST rate disagrees with the tax master for their HSN. */
export interface PharmacyHsnAudit {
  checkedAt?: string;
  mismatches: Array<{
    medicineId: string;
    medicineName: string;
    hsnCode: string;
    itemRate: number;
    masterRate: number;
  }>;
  problems?: Array<{
    medicineId: string;
    medicineName: string;
    hsnCode: string | null;
    problem: string;
  }>;
}

export type PharmacyStockTakeStatus =
  | "Counting"
  | "Submitted"
  | "Approved"
  | "Cancelled";

/** §3.4's coded reasons — free text could never be aggregated. */
export const PHARMACY_VARIANCE_REASON_CODES = [
  "Damage",
  "Breakage",
  "Sampling",
  "Counting Error",
  "Theft",
  "Expiry",
  "Other",
] as const;

export type PharmacyVarianceReasonCode =
  (typeof PHARMACY_VARIANCE_REASON_CODES)[number];

export interface PharmacyStockTakeLine {
  id: string;
  medicineId: string;
  medicineName: string;
  batchId: string;
  batchNo: string;
  rackLocation: string | null;
  systemQty: number;
  /** Null until somebody has actually counted this line. */
  countedQty: number | null;
  varianceQty: number;
  unitCost: number;
  varianceValue: number;
  reasonCode: PharmacyVarianceReasonCode | null;
  notes: string | null;
}

export interface PharmacyStockTake {
  id: string;
  code: string;
  status: PharmacyStockTakeStatus;
  locationType?: string;
  rackFilter: string | null;
  countedByUserId: string | null;
  approvedByUserId: string | null;
  startedAt: string;
  submittedAt: string | null;
  approvedAt: string | null;
  varianceValue: number;
  notes: string | null;
  lines?: PharmacyStockTakeLine[];
}

export type PharmacyPurchaseReturnStatus =
  | "Draft"
  | "Sent"
  | "Settled"
  | "Cancelled";

export const PHARMACY_PURCHASE_RETURN_REASONS = [
  "Damaged",
  "Expired",
  "Near Expiry",
  "Rate Mismatch",
  "Wrong Item",
  "Other",
] as const;

/** A GST-compliant debit note, which is what a purchase return actually is. */
/**
 * A delivery, as the document that came with the carton (§3.2).
 *
 * Mirrors the API's goods receipt row field for field. `chargedQty` and
 * `freeQty` are separate because a distributor's free issue is not a discount
 * — it arrives as stock, it expires like stock, and it must never be paid for
 * — so a single "quantity" would either overstate the bill or lose the units.
 */
export interface PharmacyGoodsReceipt {
  id: string;
  code: string;
  receiptDate: string;
  supplierId: string;
  supplierName: string | null;
  /** The distributor's own bill number, which is what a statement reconciles against. */
  supplierInvoiceNo: string | null;
  supplierInvoiceDate: string | null;
  purchaseOrderId: string | null;
  purchaseOrderCode: string | null;
  chargedQty: number;
  freeQty: number;
  totalValue: number;
  lineCount: number;
  receivedBy: string | null;
  receivedByName: string | null;
  notes: string | null;
}

export interface PharmacyGoodsReceiptLine {
  id: string;
  medicineId: string;
  medicineName: string;
  batchId: string | null;
  batchNo: string | null;
  expiryDate: string | null;
  chargedQty: number;
  freeQty: number;
  unitPrice: number;
  amount: number;
  mrp: number | null;
}

/** One delivery in full. The API returns the entity, relations included. */
export interface PharmacyGoodsReceiptDetail extends PharmacyGoodsReceipt {
  supplier?: { id: string; name: string } | null;
  purchaseOrder?: { id: string; code: string } | null;
  items?: PharmacyGoodsReceiptLine[];
}

export interface PharmacyGoodsReceiptRegister {
  rows: PharmacyGoodsReceipt[];
  totalCount: number;
  /** True when the limit cut the list short, so the totals below are partial. */
  truncated: boolean;
  totals: { receiptCount: number; totalValue: number; freeQty: number };
  /**
   * The date the register genuinely begins.
   *
   * Receipts taken before the register shipped moved stock and updated their
   * order lines but were never written down as separate deliveries. Stating
   * where the record starts is what stops an empty stretch before it reading
   * as "nothing arrived".
   */
  registerBeginsOn: string | null;
  coverageNote: string;
}

/**
 * What has to be paid, and when (§3).
 *
 * The ageing report looks backwards — how late am I. This is the forward
 * question a person actually asks on a Friday: what falls due, to whom, and
 * how much money has to be in the account.
 */
/**
 * A delivery taken into stock with no supplier bill against it (§3).
 *
 * The payable is born on receipt; the bill is the supplier's own document.
 * These are the deliveries where the two have not met yet.
 */
export interface PharmacyUnbilledReceipt {
  source: "receipt" | "purchase-order";
  id: string;
  code: string;
  receivedOn: string;
  supplierId: string;
  supplierName: string;
  supplierInvoiceNo: string | null;
  /** What was received or ordered — not what the supplier billed. */
  value: number;
}

export interface PharmacyDueSchedule {
  asOf: string;
  horizonDays: number;
  buckets: Array<{
    key: "overdue" | "due-now" | "due-soon" | "later" | "undated";
    label: string;
    billCount: number;
    amount: number;
  }>;
  suppliers: Array<{
    supplierId: string;
    supplierName: string;
    dueWithinHorizon: number;
    overdue: number;
    /** Debit notes raised and not yet credited back. */
    availableCredit: number;
    /** What actually has to leave the bank, after setting off credit. */
    cashRequired: number;
    earliestDueDate: string | null;
    bills: Array<{
      billId: string;
      billNo: string;
      billDate: string;
      dueDate: string | null;
      outstanding: number;
      daysToDue: number | null;
    }>;
  }>;
  totals: {
    dueWithinHorizon: number;
    overdue: number;
    availableCredit: number;
    cashRequired: number;
  };
  note: string;
}

export interface PharmacyPurchaseReturn {
  id: string;
  noteNumber: string;
  financialYear: string;
  noteDate: string;
  supplierId: string;
  supplier?: { id: string; name: string } | null;
  supplierGstin: string | null;
  supplierInvoiceNo: string | null;
  reason: string;
  status: PharmacyPurchaseReturnStatus;
  taxableValue: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
  totalAmount: number;
  /**
   * What the supplier has actually credited back; the rest is a live claim.
   *
   * The API has always sent this and the client type never carried it, so the
   * one number that says whether a debit note is still worth anything was
   * invisible to every screen.
   */
  settledAmount?: number;
  notes?: string | null;
  items?: Array<{
    id: string;
    medicineName: string;
    batchNo: string | null;
    expiryDate: string | null;
    qty: number;
    rate: number;
    taxableValue: number;
    totalAmount: number;
  }>;
}

export interface PharmacyOpenVial {
  id: string;
  code: string;
  medicineId: string;
  medicine?: { id: string; name: string } | null;
  batchId: string;
  batch?: { id: string; batchNo: string; expiryDate: string } | null;
  openedAt: string;
  openedByUserId: string | null;
  /** §5.5's post-opening expiry, independent of the printed batch expiry. */
  beyondUseDate: string;
  totalUnits: number;
  remainingUnits: number;
  isClosed: boolean;
  closeReason: string | null;
  closedAt: string | null;
  wastedUnits: number;
  notes: string | null;
}

export interface PharmacyRefillRow {
  prescriptionId: string;
  consultationId: string | null;
  patientId: string | null;
  patientName: string | null;
  medicineId: string;
  medicineName: string | null;
  dispensedOn: string;
  dispensedQty: number;
  runOutDate: string | null;
  daysUntilRunOut: number | null;
  interpretation: string;
  refillsAuthorised: number | null;
  refillsUsed?: number;
  validUntil: string | null;
  blockedReason?: string;
  requiresReviewAppointment?: boolean;
}

export interface PharmacyRefillWorklist {
  asOf: string;
  remindDaysBefore?: number;
  due: PharmacyRefillRow[];
  /** Due but not entitled — §5.3 says these prompt a review appointment. */
  blocked: PharmacyRefillRow[];
}

/**
 * Mirrors `ReorderSuggestion` in the API's pharmacy.reorder module.
 *
 * Kept field-for-field rather than renamed on the way in: the screen reads
 * every one of these, and a local alias only moves the moment the two shapes
 * disagree from the network boundary to somewhere further in, where it shows
 * up as `undefined.toFixed` instead of a type error.
 */
export interface PharmacyReorderSuggestion {
  medicineId: string;
  medicineName: string;
  onHandQty: number;
  reorderLevel: number;
  maxStockLevel: number;
  /** Units sold a day across the window; what days-of-cover divides by. */
  dailyVelocity: number;
  /** Null when nothing is moving, so it is not the same as zero cover. */
  daysOfCover: number | null;
  suggestedQty: number;
  reason: string;
  urgency: "critical" | "due" | "watch";
  estimatedCost: number;
}

/**
 * Stock held above its own ceiling.
 *
 * The other half of "minimum and maximum stock level control" — the reorder
 * engine read `maxStockLevel` only as a height to buy up to, never as one to
 * be over. Deliberately not the same list as slow-moving: a fast seller
 * somebody over-bought is overstocked and moving well.
 */
export interface PharmacyOverstockedItem {
  medicineId: string;
  medicineName: string;
  onHandQty: number;
  maxStockLevel: number;
  excessQty: number;
  excessValue: number;
  /** Null when nothing is moving — "never" is not "a very long time". */
  excessDaysOfCover: number | null;
}

/**
 * One reading in the fridge register (§8).
 *
 * The band is carried on the reading rather than looked up from the location,
 * because widening a location's limits next month must not make last month's
 * breach look compliant.
 */
export interface PharmacyTemperatureReading {
  id: string;
  storageLocationId: string;
  readingAt: string;
  celsius: number;
  minCelsius: number;
  maxCelsius: number;
  isBreach: boolean;
  actionTaken: string | null;
  recordedBy: string | null;
  notes: string | null;
}

/** A location that should have been read by now and was not. */
export interface PharmacyColdChainGap {
  locationId: string;
  fullCode: string;
  /** `null` means never read at all, which is a different problem. */
  hoursSinceReading: number | null;
  message: string;
}

/** One band of a revenue-share rate table. `uptoAmount: null` is the top. */
export interface PharmacyRevenueShareSlab {
  uptoAmount: number | null;
  percent: number;
}

/**
 * The terms of a revenue-sharing arrangement (§14).
 *
 * Every field is a clause somebody negotiated. None has a sensible default:
 * on the same month's trading, a share of turnover and a share of margin
 * differ by more than the share itself, and two businesses settle against the
 * answer — so the terms are recorded rather than assumed.
 */
export interface PharmacyRevenueShareAgreement {
  id: string;
  branchId: string | null;
  partnerName: string;
  includeTax: boolean;
  netOfDiscounts: boolean;
  netOfReturns: boolean;
  deductCogs: boolean;
  slabs: PharmacyRevenueShareSlab[];
  slabsAreMarginal: boolean;
  minimumGuarantee: number | null;
  settlementPeriod: "Monthly" | "Quarterly";
  paymentDueDays: number;
  effectiveFrom: string;
  effectiveTo: string | null;
  notes: string | null;
  isActive: boolean;
}

export interface PharmacyRevenueShareStatement {
  agreement: {
    id: string;
    partnerName: string;
    settlementPeriod: string;
    paymentDueDays: number;
    terms: {
      includeTax: boolean;
      netOfDiscounts: boolean;
      netOfReturns: boolean;
      deductCogs: boolean;
      slabs: PharmacyRevenueShareSlab[];
      slabsAreMarginal: boolean;
      minimumGuarantee: number | null;
    };
  };
  period: { from: string; to: string };
  dueDate: string;
  figures: {
    grossAmount: number;
    discountAmount: number;
    taxableValue: number;
    taxAmount: number;
    netAmount: number;
    cogs: number;
    returnAmount: number;
    returnTaxableValue: number;
  };
  statement: {
    base: number;
    /** Every step from turnover to base, so a partner can query one line. */
    baseWorking: Array<{
      label: string;
      amount: number;
      effect: "add" | "deduct";
    }>;
    slabWorking: Array<{
      label: string;
      baseInBand: number;
      percent: number;
      amount: number;
    }>;
    calculatedShare: number;
    minimumGuarantee: number | null;
    guaranteeApplied: boolean;
    payable: number;
    effectivePercent: number;
  };
  /** Said out loud when the period sits outside the agreement's own dates. */
  coverageNote: string | null;
}

/** Indian currency, largest first — the order a drawer is actually counted in. */
export const PHARMACY_CASH_DENOMINATIONS = [
  500, 200, 100, 50, 20, 10, 5, 2, 1,
] as const;

/** One day's counted drawer (§7). */
export interface PharmacyCashClosure {
  id: string;
  branchId: string | null;
  pharmacyId: string | null;
  businessDate: string;
  openingFloat: number;
  cashCollected: number;
  cashRefunded: number;
  cashBanked: number;
  /** Frozen at the moment of counting, never recomputed. */
  expectedCash: number;
  countedCash: number;
  /** Counted minus expected: positive is over, negative is short. */
  varianceAmount: number;
  denominations: Record<string, number> | null;
  varianceReason: string | null;
  closedByUserId: string;
  closedAt: string;
  reopenedAt: string | null;
  reopenReason: string | null;
  notes: string | null;
}

export interface PharmacyCashClosurePreview {
  businessDate: string;
  openingFloat: number;
  /** No closure exists for the previous day, so the float is being assumed. */
  openingFloatIsAssumed: boolean;
  cashCollected: number;
  cashRefunded: number;
  cashBanked: number;
  expectedCash: number;
  varianceTolerance: number;
  existing: PharmacyCashClosure | null;
  note: string;
}

/** §11: what the pharmacy earned, per item. */
export interface PharmacyMarginReport {
  period: { from: string; to: string };
  rows: Array<{
    medicineId: string;
    medicineName: string;
    category: string | null;
    qty: number;
    revenue: number;
    cost: number;
    marginAmount: number;
    marginPercent: number;
  }>;
  totals: {
    revenue: number;
    cost: number;
    marginAmount: number;
    marginPercent: number;
  };
  /** Lines with no batch cost — excluded from the margin, never zeroed. */
  unpriced: { lineCount: number; revenue: number; note: string };
}

/** §9: how long the stock on the shelf has been sitting. */
export interface PharmacyInventoryAgeingReport {
  asOf: string;
  buckets: Array<{
    label: string;
    batchCount: number;
    stockQty: number;
    stockValue: number;
  }>;
  oldest: Array<{
    batchId: string;
    medicineName: string;
    batchNo: string | null;
    ageDays: number | null;
    stockQty: number;
    stockValue: number;
    daysToExpiry: number | null;
  }>;
  totals: { batchCount: number; stockQty: number; stockValue: number };
  undated: { batchCount: number; stockValue: number; note: string };
}

/** §4: losses never put to the supplier at all. */
export interface PharmacyUnclaimedWriteOffsReport {
  rows: Array<{
    writeOffId: string;
    code: string;
    medicineName: string;
    batchNo: string | null;
    reason: string;
    quantity: number;
    lostValue: number;
    approvedAt: string | null;
    supplierName: string | null;
  }>;
  totalLostValue: number;
  note: string;
}

/** §5: money owed back to patients. */
export interface PharmacyOutstandingRefundsReport {
  rows: Array<{
    creditNoteId: string;
    noteNumber: string;
    noteDate: string;
    customerName: string;
    totalAmount: number;
    refundedAmount: number;
    outstandingAmount: number;
    refundMethod: string | null;
    daysOutstanding: number;
  }>;
  totalOutstanding: number;
  note: string;
}

export interface PharmacyReorderSuggestionGroup {
  supplierId: string | null;
  /** "No default supplier" rather than null, so the group still lists. */
  supplierName: string;
  items: PharmacyReorderSuggestion[];
  estimatedCost: number;
}

export interface PharmacyReorderSuggestions {
  /** The sales window the velocities were measured over. */
  period: { from: string; to: string; windowDays: number };
  suggestions: PharmacyReorderSuggestion[];
  /** Empty unless `groupBySupplier` was asked for. */
  groups: PharmacyReorderSuggestionGroup[];
  /** Worst first, by money tied up rather than by units. */
  overstocked: PharmacyOverstockedItem[];
  totalEstimatedCost: number;
}

export interface PharmacyH1Entry {
  id: string;
  entryDate: string;
  serialNo: number;
  invoiceNumber: string | null;
  saleCode: string | null;
  patientName: string;
  patientMobile: string | null;
  prescriberName: string | null;
  prescriberRegistrationNo: string | null;
  medicineName: string;
  schedule: string;
  batchNo: string | null;
  expiryDate: string | null;
  quantity: number;
  dispensedByName: string | null;
}

/**
 * §12's recall trace: everyone a batch reached.
 *
 * Sales and internal consumption are separate lists because they are separate
 * problems — a therapy room that used a recalled vial on a patient who was
 * never billed for it directly would be invisible in a sales-only trace.
 */
export interface PharmacyRecallTrace {
  batches: Array<{
    batchId: string;
    batchNo: string;
    medicineName: string | null;
    expiryDate: string;
    status: string;
    supplierName: string | null;
    supplierInvoiceNo: string | null;
    onHandQty: number;
  }>;
  patients: Array<{
    saleId: string;
    invoiceNumber: string | null;
    soldOn: string | null;
    patientId: string | null;
    patientName: string | null;
    mobile: string | null;
    qty: number;
  }>;
  internalUse: Array<{
    consumptionId: string;
    departmentStore: string | null;
    procedureRecordId: string | null;
    qty: number;
    consumedAt: string;
  }>;
  summary: {
    dispensedToPatients: number;
    consumedInternally: number;
    stillOnHand: number;
  };
}

/**
 * §5.2: one approved swap, granted by one prescriber.
 *
 * Approved as a *pair*, not as a rule about salts — two products sharing a
 * composition can still differ in strength or release profile.
 */
export interface PharmacySubstitution {
  id: string;
  prescribedMedicineId: string;
  prescribedMedicine?: { id: string; name: string; strength: string | null };
  substituteMedicineId: string;
  substituteMedicine?: { id: string; name: string; strength: string | null };
  approvedByUserId: string;
  approvedByName: string;
  approvedAt: string;
  /** Off by default: a one-way approval is usually what a doctor means. */
  isBidirectional: boolean;
  isActive: boolean;
  notes: string | null;
}


/**
 * §7.2: stock held for somebody who is not standing at the counter.
 *
 * `Held` and `Paid` both keep the item off the shelf. A patient who has
 * already paid has a stronger claim to it, not a weaker one.
 */
export type PharmacyReservationStatus =
  | "Held"
  | "Paid"
  | "Collected"
  | "Released"
  | "Expired";

export type PharmacyReservationPaymentStatus =
  | "not_requested"
  | "pending"
  | "paid"
  | "failed"
  | "cancelled";

export interface PharmacyReservationItem {
  id: string;
  medicineId: string;
  medicineCode: string;
  medicineName: string;
  batchId: string;
  batchNo: string | null;
  expiryDate: string | null;
  qty: number;
  unitPrice: number;
  amount: number;
}

export interface PharmacyStockReservation {
  id: string;
  code: string;
  branchId: string | null;
  pharmacyId: string | null;
  patientId: string | null;
  customerName: string | null;
  customerMobile: string | null;
  reorderRequestId: string | null;
  status: PharmacyReservationStatus;
  expiresAt: string;
  totalAmount: number;
  paymentStatus: PharmacyReservationPaymentStatus;
  paymentProvider: string | null;
  paymentLinkUrl: string | null;
  paymentReference: string | null;
  paidAt: string | null;
  saleId: string | null;
  releasedAt: string | null;
  releaseReason: string | null;
  notes: string | null;
  createdAt: string;
  items: PharmacyReservationItem[];
}

/** §7.4: what a patient has already paid for inside a package. */
export interface PharmacyPackageEntitlement {
  id: string;
  patientPackageId: string;
  packageName: string;
  medicineId: string;
  medicineName: string;
  includedQty: number;
  claimedQty: number;
  remainingQty: number;
}

export interface PharmacyWalletEntry {
  id: string;
  amount: number;
  source: string;
  reference: string | null;
  note: string | null;
  runningBalance: number;
  createdAt: string;
}

export interface PharmacyWalletStatement {
  balance: number;
  entries: PharmacyWalletEntry[];
}

export interface PharmacySubstituteOption {
  medicineId: string;
  name: string;
  strength: string | null;
  stockQty: number;
  sellingPrice: number;
  approvedByName: string;
}

export interface PharmacyRecallNotifyResult {
  batchNo: string | null;
  sent: number;
  /** Named, not counted — these are the people who need a telephone call. */
  unreachable: Array<{
    patientId: string | null;
    patientName: string | null;
    mobile: string | null;
    reason: string;
  }>;
}

/** §9's ledger names, which the accountant owns rather than the developer. */
export interface PharmacyTallyLedgerMap {
  salesByRate?: Record<string, string>;
  purchaseLedger?: string;
  outputCgst?: string;
  outputSgst?: string;
  outputIgst?: string;
  inputCgst?: string;
  inputSgst?: string;
  inputIgst?: string;
  /** Compensation cess collected on sales / paid on purchases. */
  outputCess?: string;
  inputCess?: string;
  /** Where a bill's delivery charge is credited, so the voucher balances. */
  deliveryIncomeLedger?: string;
  cashLedger?: string;
  cardLedger?: string;
  upiLedger?: string;
  gatewayLedger?: string;
  patientAdvanceLedger?: string;
  sundryCreditorsGroup?: string;
  sundryDebtorsGroup?: string;
  writeOffLedger?: string;
  roundOff?: string;
  /** Where a bill-level discount is debited, so the voucher balances. */
  discountLedger?: string;
  defaultSalesLedger?: string;
  [key: string]: unknown;
}

export const PHARMACY_VALUATION_BASES = [
  "BatchActual",
  "WeightedAverage",
  "Fifo",
  "Replacement",
] as const;
export type PharmacyValuationBasis =
  (typeof PHARMACY_VALUATION_BASES)[number];

export const PHARMACY_VALUATION_BASIS_LABELS: Record<
  PharmacyValuationBasis,
  string
> = {
  BatchActual: "Batch actual",
  WeightedAverage: "Weighted average",
  Fifo: "FIFO",
  Replacement: "Replacement",
};

/**
 * All four bases at once, deliberately.
 *
 * They are meant to be read side by side — a screen that shows one at a time
 * invites comparing today's figure against last week's taken on a different
 * basis, which is how a closing-stock number quietly becomes meaningless.
 */
export interface PharmacyValuationReport {
  rows: Array<{
    medicineId: string;
    medicineName: string;
    medicineCode: string;
    category: string | null;
    stockQty: number;
    values: Record<PharmacyValuationBasis, number>;
    weightedAverageUnitCost: number;
    hasUncostedStock: boolean;
  }>;
  totals: Record<PharmacyValuationBasis, number>;
  itemCount: number;
  stockQty: number;
  uncostedItemCount: number;
  /** Under a percent it is noise; at ten the choice of basis decides the answer. */
  basisSpreadPercent: number;
}

export interface PharmacyMovementReport {
  period: { from: string; to: string; windowDays: number };
  items: Array<{
    medicineId: string;
    medicineName: string;
    soldQty: number;
    dailyVelocity: number;
    daysOfCover: number | null;
    onHandQty: number;
    stockValue: number;
    movement: string;
    daysSinceLastSale: number | null;
  }>;
  summary: Array<{ movement: string; count: number; stockValue: number }>;
}

export interface PharmacyGrnRegisterReport {
  period: { from: string; to: string };
  rows: Array<{
    id: string;
    code: string;
    receiptDate: string;
    supplierId: string;
    supplierName: string;
    supplierInvoiceNo: string | null;
    supplierInvoiceDate: string | null;
    lineCount: number;
    chargedQty: number;
    freeQty: number;
    totalValue: number;
    /** No invoice number on it, so it will never match a bill. */
    unmatched: boolean;
  }>;
  suppliers: Array<{
    supplierId: string;
    supplierName: string;
    receipts: number;
    totalValue: number;
  }>;
  totals: {
    receipts: number;
    totalValue: number;
    chargedQty: number;
    freeQty: number;
    unmatched: number;
  };
}

export interface PharmacySupplierRecoveryRow {
  supplierId: string | null;
  supplierName: string;
  writtenOffValue: number;
  writtenOffQty: number;
  returnedValue: number;
  returnedQty: number;
  settledValue: number;
  unrecoveredValue: number;
  recoveryPercent: number;
  settlementPercent: number;
}

export interface PharmacySupplierRecoveryReport {
  period: { from: string; to: string };
  rows: PharmacySupplierRecoveryRow[];
  totals: PharmacySupplierRecoveryRow;
}

export interface PharmacyAuditTrailReport {
  period: { from: string; to: string };
  rows: Array<{
    id: string;
    at: string;
    actorUserId: string;
    actorName: string | null;
    action: string;
    entityType: string;
    entityId: string | null;
    /** Field names only — never the values they changed to. */
    changedFields: string[];
  }>;
  truncated: boolean;
  byEntityType: Array<{ entityType: string; count: number }>;
  byActor: Array<{ actorUserId: string; actorName: string; count: number }>;
}

export interface PharmacyOpsKpiReport {
  period: { from: string; to: string; days: number };
  bills: {
    count: number;
    perDay: number;
    averageValue: number;
    averageItems: number;
  };
  netSales: number;
  prescriptionLinkedPercent: number;
  reminderOutcome: {
    windowDays: number;
    remindersSent: number;
    patientsReminded: number;
    patientsReturned: number;
    returnRatePercent: number;
  };
  stockOuts: number;
  nearExpiryValueAtRisk: number;
}

/** §6 sends the bill on WhatsApp first, with email as the fallback. */
export type PharmacyInvoiceChannel = "whatsapp" | "email";

export interface PharmacyInvoiceDispatchAttempt {
  channel: PharmacyInvoiceChannel;
  status: "SENT" | "SKIPPED" | "FAILED";
  /** `no_consent`, `missing_recipient`, `channel_disabled`, or a provider error. */
  reason: string | null;
}

export interface PharmacyInvoiceDispatchResult {
  saleId: string;
  invoiceNumber: string;
  /** Null when nothing went out — read `attempts` for why. */
  sentChannel: PharmacyInvoiceChannel | null;
  attempts: PharmacyInvoiceDispatchAttempt[];
}

export interface PharmacyTaxInvoiceLine {
  serial: number;
  medicineName: string;
  batchNo: string | null;
  expiryDate: string | null;
  hsnCode: string | null;
  qty: number;
  mrp: number;
  rate: number;
  discountAmount: number;
  taxableValue: number;
  gstPercent: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
  cessAmount: number;
  totalAmount: number;
}

export interface PharmacyTaxInvoice {
  saleId: string;
  invoiceNumber: string | null;
  code: string;
  invoiceDate: string | null;
  financialYear: string | null;
  supplier: {
    legalName: string | null;
    tradeName: string | null;
    gstin: string | null;
    stateCode: string | null;
    address: string | null;
    drugLicenses: string[];
  };
  buyer: {
    name: string;
    mobile: string | null;
    gstin: string | null;
    placeOfSupplyStateCode: string | null;
    isRegistered: boolean;
  };
  pharmacist: { name: string | null; registrationNo: string | null };
  lines: PharmacyTaxInvoiceLine[];
  hsnSummary: Array<{
    /** Falls back to `UNCLASSIFIED` when an item carries no HSN. */
    hsnCode: string;
    ratePercent: number;
    qty: number;
    taxableValue: number;
    cgst: number;
    sgst: number;
    igst: number;
    cessAmount: number;
    totalAmount: number;
  }>;
  totals: {
    grossAmount: number;
    discountAmount: number;
    taxableValue: number;
    cgstAmount: number;
    sgstAmount: number;
    igstAmount: number;
    cessAmount: number;
    taxAmount: number;
    roundOffAmount: number;
    invoiceTotal: number;
    amountInWords: string;
  };
  payment: {
    method: string;
    paidAmount: number;
    dueAmount: number;
    status: string;
  };
  isInterState: boolean;
  isAdjusted: boolean;
}

/** One resolved ceiling for the signed-in user. Null means nothing is capped. */
export interface PharmacyMyDiscountCap {
  role: string | null;
  maxDiscountPercent: number | null;
  requiresApprovalAbovePercent: number | null;
}

export interface PharmacyDiscountPolicy {
  id: string;
  roleName: string;
  maxDiscountPercent: number;
  requiresApprovalAbovePercent: number | null;
  isActive: boolean;
}

export interface PharmacyPosSalesDashboard {
  kpis: {
    grossSales: number;
    totalSaleAmount: number;
    collectedAmount: number;
    dueAmount: number;
    totalDiscountGiven: number;
    totalTaxPaid: number;
    costOfGoodsSold: number;
    profitAmount: number;
    lossAmount: number;
    adjustmentTotal: number;
    netSales: number;
    billCount: number;
    averageBillValue: number;
    heldBillCount: number;
  };
  paymentMethodBreakdown: Array<{
    label: string;
    count: number;
    amount: number;
  }>;
  customerTypeBreakdown: Array<{
    label: string;
    count: number;
    amount: number;
  }>;
  trend: Array<{
    date: string;
    grossSales: number;
    totalDiscountGiven: number;
    totalTaxPaid: number;
    costOfGoodsSold: number;
    profitAmount: number;
    lossAmount: number;
    adjustmentTotal: number;
    netSales: number;
    billCount: number;
  }>;
  topMedicines: Array<{
    medicineId: string;
    medicineName: string;
    qty: number;
    amount: number;
    costAmount: number;
    profitAmount: number;
    lossAmount: number;
  }>;
}

export interface PharmacyPosSettings {
  id: string;
  tenantId: string;
  invoicePrefix: string;
  receiptHeaderText: string | null;
  receiptFooterText: string | null;
  taxLabel: string;
  defaultTaxPercent: number;
  defaultPaymentMethod: "Cash" | "Card" | "UPI";
  defaultDiscountPercent: number;
  holdBillExpiryMinutes: number;
  requireAdjustmentReason: boolean;
  /** Days after the invoice within which a sales return is still accepted. */
  salesReturnWindowDays: number;
  /** When on, a Schedule H/H1/X line cannot be billed without a prescription. */
  enforceScheduleRx: boolean;
  nearExpiryDaysMedicine: number;
  nearExpiryDaysCosmeceutical: number;
  nearExpiryDaysConsumable: number;
  allowNegativeStockWarningOnly: boolean;
  /** Which document the counter prints: a sheet, or an 80mm roll. */
  receiptFormat: "A4" | "A5" | "THERMAL_80";
  enableMultiplePharmacies: boolean;
  defaultWarehouseId: string | null;
  /** Where stock goes with no default godown — a godown is optional. */
  defaultPharmacyId: string | null;
  /** Warehouse management: off, or on as godown / hub. */
  warehouseManagementEnabled?: boolean;
  warehouseMode?: "godown" | "hub" | null;
  hubPharmacyId?: string | null;
  /** The effective mode every screen follows. */
  stockSupplyMode?: StockSupplyMode;
}

/**
 * Warehouse management, as screens read it: `off` (no godown anywhere),
 * `godown` (deliveries go into a godown) or `hub` (one master pharmacy
 * receives everything and supplies the others).
 */
export type StockSupplyMode = "off" | "godown" | "hub";

export interface PharmacyPosSalesFilters {
  branchId?: string;
  pharmacyId?: string;
  dateFrom?: string;
  dateTo?: string;
  search?: string;
  customerType?: "walkin" | "patient";
  paymentMethod?: "Cash" | "Card" | "UPI";
  kind?: "Sale" | "Adjustment";
  linkedPrescription?: boolean;
  limit?: number;
}

interface MedicineApi {
  id: string;
  code: string;
  name: string;
  genericName: string;
  category: string;
  manufacturer: string;
  batchNo: string;
  hsnCode: string;
  schedule: string;
  composition: string | null;
  strength: string;
  packSize: string;
  purchaseUnitLabel?: string | null;
  salesUnitLabel?: string | null;
  unitsPerPurchaseUnit?: number | null;
  mrp: number;
  purchasePrice: number;
  sellingPrice: number;
  gstPercent: number;
  stockQty: number;
  totalStockQty?: number | null;
  warehouseStockQty?: number | null;
  pharmacyStockQty?: number | null;
  minStockLevel: number;
  maxStockLevel: number;
  reorderLevel: number;
  expiryDate: string;
  mfgDate: string | null;
  rackLocation: string | null;
  supplierId: string | null;
  supplierName: string | null;
  status: MedicineStatus;
  isActive: boolean;
  barcode: string | null;
  prescriptionRequired: boolean;
  storageCondition: string | null;
  sideEffects: string | null;
  contraindications: string | null;
  lastRestocked: string | null;
  createdAt: string;
}

interface SupplierApi {
  id: string;
  code: string;
  name: string;
  contactPerson: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  gstin: string | null;
  drugLicense: string | null;
  /**
   * When the licence lapses, or `null` if nobody has recorded it.
   *
   * Separate from the number because the number stays perfectly readable after
   * the licence stops being one — a lapsed dealer and a licensed one look
   * identical on any screen that shows only a licence number.
   */
  drugLicenseValidUpto: string | null;
  status: SupplierStatus;
  rating: number | null;
  totalOrders: number;
  lastOrderDate: string | null;
  paymentTerms: string | null;
  createdAt: string;
  isActive: boolean;
}

interface PurchaseOrderItemApi {
  id: string;
  medicineId: string;
  medicineName: string;
  qty: number;
  receivedQty: number;
  unitPrice: number;
  gstPercent: number;
  amount: number;
}

interface PurchaseOrderApi {
  id: string;
  code: string;
  supplierId: string;
  supplierName: string;
  orderDate: string;
  expectedDelivery: string | null;
  receivedDate: string | null;
  status: PurchaseOrderStatus;
  subtotal: number;
  gstAmount: number;
  totalAmount: number;
  notes: string | null;
  items: PurchaseOrderItemApi[];
  createdAt: string;
}

interface StockTransactionApi {
  id: string;
  code: string;
  medicineId: string;
  medicineName?: string | null;
  pharmacyId?: string | null;
  pharmacyName?: string | null;
  warehouseId?: string | null;
  warehouseName?: string | null;
  type: StockTransactionType;
  quantity: number;
  previousStock: number;
  newStock: number;
  referenceType: string | null;
  referenceId: string | null;
  notes: string | null;
  transactionDate: string;
}

interface StockBalanceApi {
  id: string;
  medicineId: string;
  medicineName: string;
  medicineCode: string;
  locationType: "warehouse" | "pharmacy";
  warehouseId: string | null;
  warehouseName: string | null;
  pharmacyId: string | null;
  pharmacyName: string | null;
  locationLabel: string;
  stockQty: number;
  lastMovementAt: string | null;
  lastMovementType: string | null;
  lastMovementCode: string | null;
}

export interface SupplierOption {
  id: string;
  code: string;
  name: string;
}

type SupplierOptionApi = SupplierOption;

interface PosSaleItemApi {
  id: string;
  medicineId: string;
  medicineCode: string;
  medicineName: string;
  strength: string | null;
  qty: number;
  unitPrice: number;
  gstPercent: number;
  subtotal: number;
  gstAmount: number;
  totalAmount: number;
}

interface PosSaleApi {
  id: string;
  code: string;
  kind: "Sale" | "Adjustment";
  parentSaleId: string | null;
  branchId: string | null;
  pharmacyId?: string | null;
  customerType: "walkin" | "patient";
  patientId: string | null;
  customerName: string;
  customerMobile?: string | null;
  paymentMethod: "Cash" | "Card" | "UPI";
  subtotal: number;
  gstAmount: number;
  discountAmount: number;
  discountPercent: number;
  totalAmount: number;
  paidAmount?: number;
  dueAmount?: number;
  paymentStatus?: "Paid" | "Partial" | "Pending";
  itemCount: number;
  consultationId: string | null;
  prescriptionId: string | null;
  createdAt: string;
  hasAdjustments?: boolean;
  hasReturns?: boolean;
  statusLabel?: string;
  originalItemCount?: number;
  items?: PosSaleItemApi[];
  originalItems?: PosSaleItemApi[];
  adjustments?: Array<{
    label: string;
    createdAt: string;
    items: PosSaleItemApi[];
  }>;
}

interface PosHeldBillApi {
  id: string;
  code: string;
  branchId: string | null;
  pharmacyId?: string | null;
  customerType: "walkin" | "patient";
  patientId: string | null;
  customerName: string;
  customerMobile?: string | null;
  paymentMethod: "Cash" | "Card" | "UPI";
  discountPercent: number;
  paidAmount?: number;
  dueAmount?: number;
  paymentStatus?: "Paid" | "Partial" | "Pending";
  consultationId: string | null;
  prescriptionId: string | null;
  createdAt: string;
  items: PosSaleItemApi[];
}

type PosSalesDashboardApi = PharmacyPosSalesDashboard;

type PosSettingsApi = PharmacyPosSettings;

export interface ListMedicinesFilters {
  search?: string;
  status?: string;
  category?: string;
  /** §3: stock "company wise". Matched exactly, from the facets list. */
  manufacturer?: string;
  schedule?: string;
  page?: number;
  limit?: number;
  sortBy?: string;
  warehouseId?: string;
  pharmacyId?: string;
}

export interface ListSuppliersFilters {
  search?: string;
  status?: string;
  page?: number;
  limit?: number;
  sortBy?: string;
}

export interface ListPurchaseOrdersFilters {
  search?: string;
  status?: string;
  page?: number;
  limit?: number;
  sortBy?: string;
}

export interface ListStockTransactionsFilters {
  search?: string;
  type?: string;
  medicineId?: string;
  warehouseId?: string;
  pharmacyId?: string;
  warehouseOnly?: boolean;
  page?: number;
  limit?: number;
  sortBy?: string;
}

export interface ListPendingPrescriptionsFilters {
  branchId?: string;
  pharmacyId?: string;
  date?: string;
  search?: string;
  status?: PendingPrescriptionStatus;
  page?: number;
  limit?: number;
  sortBy?: string;
}

const normalizeDate = (value?: string | null) =>
  value ? value.slice(0, 10) : "";

const mapMedicine = (item: MedicineApi): PharmacyMedicine => ({
  id: item.id,
  code: item.code,
  name: item.name,
  genericName: item.genericName,
  category: item.category,
  manufacturer: item.manufacturer,
  batchNo: item.batchNo,
  hsnCode: item.hsnCode,
  schedule: item.schedule,
  composition: item.composition ?? "",
  strength: item.strength,
  packSize: item.packSize,
  purchaseUnitLabel: item.purchaseUnitLabel ?? "unit",
  salesUnitLabel: item.salesUnitLabel ?? "unit",
  unitsPerPurchaseUnit: Number(item.unitsPerPurchaseUnit ?? 1),
  mrp: Number(item.mrp ?? 0),
  purchasePrice: Number(item.purchasePrice ?? 0),
  sellingPrice: Number(item.sellingPrice ?? 0),
  gstPercent: Number(item.gstPercent ?? 0),
  stockQty: Number(item.stockQty ?? 0),
  totalStockQty: Number(item.totalStockQty ?? item.stockQty ?? 0),
  warehouseStockQty: Number(item.warehouseStockQty ?? 0),
  pharmacyStockQty: Number(item.pharmacyStockQty ?? 0),
  minStockLevel: Number(item.minStockLevel ?? 0),
  maxStockLevel: Number(item.maxStockLevel ?? 0),
  reorderLevel: Number(item.reorderLevel ?? 0),
  expiryDate: normalizeDate(item.expiryDate),
  mfgDate: normalizeDate(item.mfgDate),
  rackLocation: item.rackLocation ?? "",
  supplierId: item.supplierId ?? "",
  supplierName: item.supplierName ?? "",
  status: item.status,
  isActive: item.isActive,
  createdDate: item.createdAt,
  lastRestocked: item.lastRestocked ?? "",
  barcode: item.barcode ?? "",
  prescriptionRequired: item.prescriptionRequired,
  storageCondition: item.storageCondition ?? "",
  sideEffects: item.sideEffects ?? "",
  contraindications: item.contraindications ?? "",
});

const mapSupplier = (item: SupplierApi): PharmacySupplier => ({
  id: item.id,
  code: item.code,
  name: item.name,
  contactPerson: item.contactPerson ?? "",
  phone: item.phone ?? "",
  email: item.email ?? "",
  address: item.address ?? "",
  gstin: item.gstin ?? "",
  drugLicense: item.drugLicense ?? "",
  drugLicenseValidUpto: item.drugLicenseValidUpto ?? "",
  status: item.status,
  rating: Number(item.rating ?? 0),
  totalOrders: Number(item.totalOrders ?? 0),
  lastOrderDate: normalizeDate(item.lastOrderDate),
  paymentTerms: item.paymentTerms ?? "",
  createdDate: item.createdAt,
  isActive: item.isActive,
});

const mapPurchaseOrder = (item: PurchaseOrderApi): PharmacyPurchaseOrder => ({
  id: item.id,
  code: item.code,
  supplierId: item.supplierId,
  supplierName: item.supplierName,
  orderDate: normalizeDate(item.orderDate),
  expectedDelivery: normalizeDate(item.expectedDelivery) || null,
  receivedDate: normalizeDate(item.receivedDate) || null,
  status: item.status,
  items: (item.items ?? []).map((line) => ({
    id: line.id,
    medicineId: line.medicineId,
    medicineName: line.medicineName,
    qty: Number(line.qty ?? 0),
    receivedQty: Number(line.receivedQty ?? 0),
    unitPrice: Number(line.unitPrice ?? 0),
    gstPercent: Number(line.gstPercent ?? 0),
    amount: Number(line.amount ?? 0),
  })),
  subtotal: Number(item.subtotal ?? 0),
  gstAmount: Number(item.gstAmount ?? 0),
  totalAmount: Number(item.totalAmount ?? 0),
  notes: item.notes ?? "",
  createdBy: "System",
  createdAt: item.createdAt,
});

const mapStockTransaction = (
  item: StockTransactionApi,
  medicineById: Map<string, PharmacyMedicine>,
): PharmacyStockTransaction => {
  const medicine = medicineById.get(item.medicineId);
  return {
    id: item.id,
    code: item.code,
    medicineId: item.medicineId,
    medicineName: item.medicineName ?? medicine?.name ?? item.medicineId,
    type: item.type,
    qty: Number(item.quantity ?? 0),
    previousQty: Number(item.previousStock ?? 0),
    newQty: Number(item.newStock ?? 0),
    batchNo: medicine?.batchNo ?? "",
    referenceId: item.referenceId ?? "",
    referenceType: item.referenceType ?? "Manual",
    pharmacyId: item.pharmacyId ?? null,
    pharmacyName: item.pharmacyName ?? null,
    warehouseId: item.warehouseId ?? null,
    warehouseName: item.warehouseName ?? null,
    performedBy: "System",
    date: normalizeDate(item.transactionDate),
    notes: item.notes ?? "",
  };
};

const mapStockBalance = (item: StockBalanceApi): PharmacyStockBalance => ({
  id: item.id,
  medicineId: item.medicineId,
  medicineName: item.medicineName,
  medicineCode: item.medicineCode,
  locationType: item.locationType,
  warehouseId: item.warehouseId ?? null,
  warehouseName: item.warehouseName ?? null,
  pharmacyId: item.pharmacyId ?? null,
  pharmacyName: item.pharmacyName ?? null,
  locationLabel: item.locationLabel,
  stockQty: Number(item.stockQty ?? 0),
  lastMovementAt: item.lastMovementAt ?? null,
  lastMovementType: item.lastMovementType ?? null,
  lastMovementCode: item.lastMovementCode ?? null,
});

/** Largest page the medicines endpoint accepts (`maxLimit` on its paginate config). */
const MEDICINE_PAGE_SIZE = 100;
/** Safety stop so a bad `totalPages` can never spin the suggestion loader forever. */
const MEDICINE_MAX_PAGES = 50;

const mapMedicineSuggestion = (
  item: PharmacyMedicine,
): PharmacyMedicineSuggestion => {
  // The form the pharmacy stocks it in, so the prescription doses that form.
  const type = resolvePharmacyDosageForm(item);
  return {
    id: item.id,
    code: item.code,
    name: item.name,
    genericName: item.genericName,
    strength: item.strength,
    category: item.category,
    stockQty: item.stockQty,
    status: item.status,
    type,
    strengths: item.strength ? [item.strength] : [],
    route: routeForDosageForm(type),
    defaultFreq: "OD",
    isActive: item.isActive,
  };
};

const mapPosSaleItem = (item: PosSaleItemApi): PharmacyPosSaleItem => ({
  id: item.id,
  medicineId: item.medicineId,
  medicineCode: item.medicineCode,
  medicineName: item.medicineName,
  strength: item.strength ?? null,
  qty: Number(item.qty ?? 0),
  unitPrice: Number(item.unitPrice ?? 0),
  gstPercent: Number(item.gstPercent ?? 0),
  subtotal: Number(item.subtotal ?? 0),
  gstAmount: Number(item.gstAmount ?? 0),
  totalAmount: Number(item.totalAmount ?? 0),
});

const mapPosSale = (item: PosSaleApi): PharmacyPosSale => ({
  id: item.id,
  code: item.code,
  kind: item.kind,
  parentSaleId: item.parentSaleId ?? null,
  branchId: item.branchId ?? null,
  pharmacyId: item.pharmacyId ?? null,
  customerType: item.customerType,
  patientId: item.patientId ?? null,
  patientNumber:
    (item as { patientNumber?: string | null }).patientNumber ?? null,
  customerName: item.customerName,
  customerMobile: item.customerMobile ?? null,
  paymentMethod: item.paymentMethod,
  subtotal: Number(item.subtotal ?? 0),
  gstAmount: Number(item.gstAmount ?? 0),
  discountAmount: Number(item.discountAmount ?? 0),
  discountPercent: Number(item.discountPercent ?? 0),
  totalAmount: Number(item.totalAmount ?? 0),
  paidAmount: Number(item.paidAmount ?? item.totalAmount ?? 0),
  dueAmount: Number(item.dueAmount ?? 0),
  paymentStatus: item.paymentStatus ?? "Paid",
  itemCount: Number(item.itemCount ?? 0),
  consultationId: item.consultationId ?? null,
  prescriptionId: item.prescriptionId ?? null,
  createdAt: item.createdAt,
  hasAdjustments: Boolean(item.hasAdjustments),
  hasReturns: Boolean(item.hasReturns),
  statusLabel: item.statusLabel ?? item.kind,
  originalItemCount: Number(item.originalItemCount ?? item.itemCount ?? 0),
  items: (item.items ?? []).map(mapPosSaleItem),
  originalItems: (item.originalItems ?? []).map(mapPosSaleItem),
  adjustments: (item.adjustments ?? []).map((adjustment) => ({
    label: adjustment.label,
    createdAt: adjustment.createdAt,
    items: adjustment.items.map(mapPosSaleItem),
  })),
});

const comparePosSalesLifo = (left: PharmacyPosSale, right: PharmacyPosSale) =>
  new Date(right.createdAt).getTime() - new Date(left.createdAt).getTime();

const mapPosHeldBill = (item: PosHeldBillApi): PharmacyPosHeldBill => {
  const items = (item.items ?? []).map(mapPosSaleItem);
  const subtotal = items.reduce(
    (sum, saleItem) => sum + saleItem.unitPrice * saleItem.qty,
    0,
  );
  const gstAmount = items.reduce(
    (sum, saleItem) =>
      sum + (saleItem.unitPrice * saleItem.qty * saleItem.gstPercent) / 100,
    0,
  );
  const discountAmount = (subtotal * Number(item.discountPercent ?? 0)) / 100;
  const totalAmount = subtotal + gstAmount - discountAmount;

  return {
    id: item.id,
    code: item.code,
    branchId: item.branchId ?? null,
    pharmacyId: item.pharmacyId ?? null,
    customerType: item.customerType,
    patientId: item.patientId ?? null,
    patientNumber:
      (item as { patientNumber?: string | null }).patientNumber ?? null,
    customerName: item.customerName,
    customerMobile: item.customerMobile ?? null,
    paymentMethod: item.paymentMethod,
    discountPercent: Number(item.discountPercent ?? 0),
    paidAmount: Number(item.paidAmount ?? totalAmount),
    dueAmount: Number(item.dueAmount ?? 0),
    paymentStatus: item.paymentStatus ?? "Paid",
    consultationId: item.consultationId ?? null,
    prescriptionId: item.prescriptionId ?? null,
    createdAt: item.createdAt,
    items,
  };
};

const isUnsupportedCustomerMobileError = (error: unknown) =>
  error instanceof Error &&
  error.message.toLowerCase().includes("customermobile") &&
  error.message.toLowerCase().includes("should not exist");

const withoutCustomerMobile = (
  payload: PharmacyPosCheckoutPayload,
): PharmacyPosCheckoutPayload => {
  const fallbackPayload = { ...payload };
  delete fallbackPayload.customerMobile;
  return fallbackPayload;
};

const postPosPayloadWithCustomerMobileFallback = async <T>(
  endpoint: string,
  payload: PharmacyPosCheckoutPayload,
): Promise<T> => {
  try {
    return await clientApi<T>(endpoint, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  } catch (error) {
    if (!payload.customerMobile || !isUnsupportedCustomerMobileError(error)) {
      throw error;
    }

    return clientApi<T>(endpoint, {
      method: "POST",
      body: JSON.stringify(withoutCustomerMobile(payload)),
    });
  }
};

/**
 * Query string for a pharmacy endpoint.
 *
 * The API has two kinds of list route and they take incompatible query
 * strings. A `nestjs-paginate` route wants `page`, `limit` and filters spelled
 * `filter.status=$eq:Draft`. A route with a plain DTO wants `status=Draft`,
 * and — because every pharmacy DTO validates with `forbidNonWhitelisted` —
 * rejects the other three outright with a 400 rather than ignoring them.
 *
 * `defaultPagination: false` says "this is not a paginated route", and turns
 * off both halves: no page/limit, and no `filter.` prefixing. The two travel
 * together because they are the same fact about the endpoint, and splitting
 * them into two options is how a call site ends up with one set and not the
 * other.
 */
const buildQuery = (
  filters: object,
  options: { defaultPagination?: boolean } = {},
) => {
  const query = new URLSearchParams();
  const paginated = options.defaultPagination !== false;
  const PAGINATE_FILTER_KEYS = new Set([
    "status",
    "category",
    "schedule",
    "manufacturer",
  ]);

  for (const [key, rawValue] of Object.entries(
    filters as Record<string, string | number | undefined>,
  )) {
    const value = String(rawValue ?? "").trim();
    if (!value || value === "all") {
      continue;
    }

    if (paginated && PAGINATE_FILTER_KEYS.has(key)) {
      query.set(`filter.${key}`, `$eq:${value}`);
      continue;
    }

    query.set(key, value);
  }

  if (paginated) {
    if (!query.has("page")) {
      query.set("page", "1");
    }
    if (!query.has("limit")) {
      query.set("limit", "100");
    }
  }

  return query.toString() ? `?${query.toString()}` : "";
};

const buildStockTransactionsQuery = (
  filters: ListStockTransactionsFilters = {},
) => {
  const query = new URLSearchParams();
  if (filters.search?.trim()) {
    query.set("search", filters.search.trim());
  }
  if (filters.type && filters.type !== "all") {
    query.set("filter.type", `$eq:${filters.type}`);
  }
  if (filters.medicineId) {
    query.set("filter.medicineId", `$eq:${filters.medicineId}`);
  }
  if (filters.warehouseId) {
    query.set("filter.warehouseId", `$eq:${filters.warehouseId}`);
  }
  if (filters.pharmacyId) {
    query.set("filter.pharmacyId", `$eq:${filters.pharmacyId}`);
  } else if (filters.warehouseOnly) {
    query.set("filter.pharmacyId", "$null");
  }
  query.set("page", String(filters.page ?? 1));
  query.set("limit", String(Math.min(1000, Math.max(1, filters.limit ?? 100))));
  if (filters.sortBy) {
    query.append("sortBy", filters.sortBy);
  } else {
    query.append("sortBy", "transactionDate:DESC");
  }

  return query.toString() ? `?${query.toString()}` : "";
};

const buildPendingPrescriptionQuery = (
  filters: ListPendingPrescriptionsFilters,
) => {
  const query = new URLSearchParams();
  if (filters.branchId) {
    query.set("branchId", filters.branchId);
  }
  if (filters.pharmacyId) {
    query.set("pharmacyId", filters.pharmacyId);
  }
  if (filters.date) {
    query.set("date", filters.date);
  }
  if (filters.search?.trim()) {
    query.set("search", filters.search.trim());
  }
  if (filters.status) {
    query.set("status", filters.status);
  }
  query.set("page", String(filters.page ?? 1));
  query.set("limit", String(Math.min(100, Math.max(1, filters.limit ?? 10))));
  if (filters.sortBy) {
    query.set("sortBy", filters.sortBy);
  }
  return `?${query.toString()}`;
};

const buildPosHeldBillQuery = (branchId?: string, pharmacyId?: string) => {
  const query = new URLSearchParams();
  if (branchId?.trim()) {
    query.set("branchId", branchId.trim());
  }
  if (pharmacyId?.trim()) {
    query.set("pharmacyId", pharmacyId.trim());
  }
  return query.toString() ? `?${query.toString()}` : "";
};

const buildPosSalesQuery = (filters: PharmacyPosSalesFilters = {}) => {
  const query = new URLSearchParams();
  if (filters.branchId?.trim()) {
    query.set("branchId", filters.branchId.trim());
  }
  if (filters.pharmacyId?.trim()) {
    query.set("pharmacyId", filters.pharmacyId.trim());
  }
  if (filters.dateFrom) {
    query.set("dateFrom", filters.dateFrom);
  }
  if (filters.dateTo) {
    query.set("dateTo", filters.dateTo);
  }
  if (filters.search?.trim()) {
    query.set("search", filters.search.trim());
  }
  if (filters.customerType) {
    query.set("customerType", filters.customerType);
  }
  if (filters.paymentMethod) {
    query.set("paymentMethod", filters.paymentMethod);
  }
  if (filters.kind) {
    query.set("kind", filters.kind);
  }
  if (filters.linkedPrescription !== undefined) {
    query.set("linkedPrescription", String(filters.linkedPrescription));
  }
  if (filters.limit) {
    query.set("limit", String(filters.limit));
  }

  const queryString = query.toString();
  return queryString ? `?${queryString}` : "";
};

const downloadBase64File = (
  fileName: string,
  contentType: string,
  base64: string,
) => {
  const link = document.createElement("a");
  link.href = `data:${contentType};base64,${base64}`;
  link.download = fileName;
  document.body.append(link);
  link.click();
  link.remove();
};

const parseApiErrorMessage = (status: number, responseText: string) => {
  let serverMessage = "";

  try {
    const parsed = JSON.parse(responseText) as {
      message?: string;
      error?: string;
    };
    serverMessage = parsed.message || parsed.error || "";
  } catch {
    serverMessage = "";
  }

  const normalized = serverMessage.toLowerCase();
  if (status === 401) {
    return "Your session expired. Please login again and retry.";
  }

  if (status === 403) {
    return "You do not have permission to import medicines.";
  }

  if (
    status === 413 ||
    normalized.includes("too large") ||
    normalized.includes("file size") ||
    normalized.includes("limit")
  ) {
    return "Import file is too large.";
  }

  if (status === 415 || normalized.includes("unsupported")) {
    return "Unsupported file type. Please choose a CSV or Excel file.";
  }

  if (status >= 500) {
    return "Server error while importing medicines. Please try again.";
  }

  return serverMessage || `Import failed (status ${status})`;
};

export const pharmacyService = {
  async listMedicines(
    filters: ListMedicinesFilters = {},
  ): Promise<PaginatedData<PharmacyMedicine>> {
    const response = await clientPaginatedApi<MedicineApi>(
      `${ApiEndpoints.Pharmacy.Medicines}${buildQuery(filters)}`,
      { cache: "no-store" },
    );

    return {
      ...response,
      data: response.data.map(mapMedicine),
    };
  },

  async listMedicineSuggestions(
    params: {
      search?: string;
      limit?: number;
    } = {},
  ): Promise<PharmacyMedicineSuggestion[]> {
    // The API caps a page at 100 rows, so asking for more than that used to come
    // back silently truncated - a medicine sitting past the first page could
    // never be suggested. Page through until the requested count is satisfied so
    // the caller really does search the whole catalogue.
    const wanted = Math.max(1, params.limit ?? 50);
    const pageSize = Math.min(MEDICINE_PAGE_SIZE, wanted);
    const collected: PharmacyMedicine[] = [];

    for (let page = 1; page <= MEDICINE_MAX_PAGES; page += 1) {
      const response = await this.listMedicines({
        search: params.search,
        page,
        limit: pageSize,
      });
      collected.push(...response.data);

      const totalPages = response.meta.totalPages;
      const exhausted =
        response.data.length < pageSize ||
        (typeof totalPages === "number" && page >= totalPages);
      if (exhausted || collected.length >= wanted) {
        break;
      }
    }

    const query = params.search?.trim().toLowerCase() ?? "";
    let items = collected.filter((item) => item.isActive);
    if (query) {
      items = items.filter((item) =>
        [
          item.name,
          item.genericName,
          item.code,
          item.strength,
          item.category,
          item.dosageForm,
          item.batchNo,
          item.barcode,
        ]
          .join(" ")
          .toLowerCase()
          .includes(query),
      );
    }

    return items.slice(0, wanted).map(mapMedicineSuggestion);
  },

  async getMedicineSummary(): Promise<PharmacySummary> {
    return clientApi<PharmacySummary>(ApiEndpoints.Pharmacy.MedicinesSummary, {
      cache: "no-store",
    });
  },

  async getMedicineById(id: string): Promise<PharmacyMedicine> {
    const response = await clientApi<MedicineApi>(
      ApiEndpoints.Pharmacy.MedicineById(id),
      {
        cache: "no-store",
      },
    );
    return mapMedicine(response);
  },

  async listWarehouses(includeInactive = false): Promise<PharmacyWarehouse[]> {
    const query = includeInactive ? "?includeInactive=true" : "";
    return clientApi<PharmacyWarehouse[]>(
      `${ApiEndpoints.Pharmacy.Warehouses}${query}`,
      { cache: "no-store" },
    );
  },

  async listWarehouseOptions(): Promise<PharmacyWarehouseOption[]> {
    return clientApi<PharmacyWarehouseOption[]>(
      ApiEndpoints.Pharmacy.WarehouseOptions,
      { cache: "no-store" },
    );
  },

  async getWarehouseById(id: string): Promise<PharmacyWarehouse> {
    return clientApi<PharmacyWarehouse>(
      ApiEndpoints.Pharmacy.WarehouseById(id),
      {
        cache: "no-store",
      },
    );
  },

  async createWarehouse(
    payload: Record<string, unknown>,
  ): Promise<PharmacyWarehouse> {
    return clientApi<PharmacyWarehouse>(ApiEndpoints.Pharmacy.Warehouses, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  async updateWarehouse(
    id: string,
    payload: Record<string, unknown>,
  ): Promise<PharmacyWarehouse> {
    return clientApi<PharmacyWarehouse>(
      ApiEndpoints.Pharmacy.WarehouseById(id),
      {
        method: "PUT",
        body: JSON.stringify(payload),
      },
    );
  },

  async deleteWarehouse(id: string): Promise<PharmacyWarehouse> {
    return clientApi<PharmacyWarehouse>(
      ApiEndpoints.Pharmacy.WarehouseById(id),
      {
        method: "DELETE",
      },
    );
  },

  async listPharmacies(includeInactive = false): Promise<PharmacyLocation[]> {
    const query = includeInactive ? "?includeInactive=true" : "";
    return clientApi<PharmacyLocation[]>(
      `${ApiEndpoints.Pharmacy.Pharmacies}${query}`,
      { cache: "no-store" },
    );
  },

  async listPharmacyOptions(): Promise<PharmacyLocationOption[]> {
    return clientApi<PharmacyLocationOption[]>(
      ApiEndpoints.Pharmacy.PharmacyOptions,
      { cache: "no-store" },
    );
  },

  async getPharmacyById(id: string): Promise<PharmacyLocation> {
    return clientApi<PharmacyLocation>(ApiEndpoints.Pharmacy.PharmacyById(id), {
      cache: "no-store",
    });
  },

  async createPharmacy(
    payload: Record<string, unknown>,
  ): Promise<PharmacyLocation> {
    return clientApi<PharmacyLocation>(ApiEndpoints.Pharmacy.Pharmacies, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  async updatePharmacy(
    id: string,
    payload: Record<string, unknown>,
  ): Promise<PharmacyLocation> {
    return clientApi<PharmacyLocation>(ApiEndpoints.Pharmacy.PharmacyById(id), {
      method: "PUT",
      body: JSON.stringify(payload),
    });
  },

  async deletePharmacy(id: string): Promise<PharmacyLocation> {
    return clientApi<PharmacyLocation>(ApiEndpoints.Pharmacy.PharmacyById(id), {
      method: "DELETE",
    });
  },

  async transferStockToPharmacy(payload: {
    medicineId: string;
    sourceWarehouseId?: string;
    sourcePharmacyId?: string;
    destinationPharmacyId: string;
    quantity: number;
    reason?: string;
    notes?: string;
  }): Promise<PharmacyStockTransfer> {
    return clientApi<PharmacyStockTransfer>(
      ApiEndpoints.Pharmacy.PharmacyTransfers,
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
    );
  },

  async listStockBalances(
    filters: {
      medicineId?: string;
      locationType?: "warehouse" | "pharmacy";
      warehouseId?: string;
      pharmacyId?: string;
    } = {},
  ): Promise<PharmacyStockBalance[]> {
    return clientApi<StockBalanceApi[]>(
      `${ApiEndpoints.Pharmacy.StockBalances}${buildQuery(filters, {
        defaultPagination: false,
      })}`,
      { cache: "no-store" },
    ).then((items) => items.map(mapStockBalance));
  },

  async createMedicine(
    payload: Record<string, unknown>,
  ): Promise<PharmacyMedicine> {
    const response = await clientApi<MedicineApi>(
      ApiEndpoints.Pharmacy.Medicines,
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
    );
    return mapMedicine(response);
  },

  async updateMedicine(
    id: string,
    payload: Record<string, unknown>,
  ): Promise<PharmacyMedicine> {
    const response = await clientApi<MedicineApi>(
      ApiEndpoints.Pharmacy.MedicineById(id),
      {
        method: "PUT",
        body: JSON.stringify(payload),
      },
    );
    return mapMedicine(response);
  },

  async deleteMedicine(id: string): Promise<PharmacyMedicine> {
    const response = await clientApi<MedicineApi>(
      ApiEndpoints.Pharmacy.MedicineById(id),
      {
        method: "DELETE",
      },
    );
    return mapMedicine(response);
  },

  async listMedicineStockTransactions(
    medicineId: string,
    page = 1,
    limit = 100,
  ): Promise<PaginatedData<PharmacyStockTransaction>> {
    const medicines = await this.listMedicines({ page: 1, limit: 100 });
    const medicineById = new Map(medicines.data.map((item) => [item.id, item]));

    const response = await clientPaginatedApi<StockTransactionApi>(
      `${ApiEndpoints.Pharmacy.MedicineStockTransactions(medicineId)}?page=${page}&limit=${limit}`,
      { cache: "no-store" },
    );

    return {
      ...response,
      data: response.data.map((item) =>
        mapStockTransaction(item, medicineById),
      ),
    };
  },

  async listStockTransactions(
    filters: ListStockTransactionsFilters = {},
  ): Promise<PaginatedData<PharmacyStockTransaction>> {
    const medicines = await this.listMedicines({ page: 1, limit: 100 });
    const medicineById = new Map(medicines.data.map((item) => [item.id, item]));

    const response = await clientPaginatedApi<StockTransactionApi>(
      `${ApiEndpoints.Pharmacy.StockTransactions}${buildStockTransactionsQuery({
        limit: 20,
        ...filters,
      })}`,
      { cache: "no-store" },
    );

    return {
      ...response,
      data: response.data.map((item) =>
        mapStockTransaction(item, medicineById),
      ),
    };
  },

  async exportStockTransactions(filters: ListStockTransactionsFilters = {}) {
    const response = await clientApi<{
      fileName: string;
      contentType: string;
      base64: string;
    }>(
      `${ApiEndpoints.Pharmacy.StockTransactionsExport}${buildStockTransactionsQuery(
        {
          limit: 1000,
          ...filters,
        },
      )}`,
      { cache: "no-store" },
    );

    downloadBase64File(
      response.fileName,
      response.contentType,
      response.base64,
    );
  },

  async createStockAdjustment(
    medicineId: string,
    payload: {
      type: StockTransactionType;
      quantity: number;
      /** Which way an `Adjustment` moves the batch; the type decides when absent. */
      direction?: "increase" | "decrease";
      /** The batch being corrected. Without it the backend picks one. */
      batchId?: string;
      unitPrice?: number;
      referenceType?: string;
      referenceId?: string;
      referenceCode?: string;
      reason?: string;
      notes?: string;
      warehouseId?: string;
      pharmacyId?: string;
    },
  ) {
    return clientApi(
      ApiEndpoints.Pharmacy.MedicineStockAdjustments(medicineId),
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
    );
  },

  // ── §13 Data migration: the cutover files ────────────────────────────────

  /**
   * One uploader for every migration file.
   *
   * `importMedicines` grew its own XHR because it reports progress. These do
   * not need progress — a payables file is a few hundred rows — so they share
   * one small helper rather than four copies of the same fifty lines.
   */
  async uploadImportFile(
    endpoint: string,
    file: File,
    extra: Record<string, string> = {},
  ): Promise<PharmacyImportResult> {
    const body = new FormData();
    body.append("file", file);
    for (const [key, value] of Object.entries(extra)) {
      if (value.trim()) body.append(key, value.trim());
    }

    const response = await fetch(`/api/v1${endpoint}`, {
      method: "POST",
      body,
      credentials: "include",
      cache: "no-store",
    });
    const payload = (await response.json().catch(() => null)) as {
      data?: PharmacyImportResult;
      message?: string;
    } | null;

    if (!response.ok) {
      throw new Error(
        payload?.message ?? `Import failed (${response.status}).`,
      );
    }
    if (!payload?.data) {
      throw new Error("The server accepted the file but returned no result.");
    }
    return payload.data;
  },

  async importSuppliers(file: File): Promise<PharmacyImportResult> {
    return pharmacyService.uploadImportFile(
      ApiEndpoints.Pharmacy.SuppliersImport,
      file,
    );
  },

  /** A distributor's own invoice file, loaded as goods receipts. */
  async importSupplierInvoice(
    file: File,
    options: { supplierId?: string; warehouseId?: string } = {},
  ): Promise<PharmacyImportResult> {
    return pharmacyService.uploadImportFile(
      ApiEndpoints.Pharmacy.GoodsReceiptsImport,
      file,
      {
        supplierId: options.supplierId ?? "",
        warehouseId: options.warehouseId ?? "",
      },
    );
  },

  async importPatientCreditBalances(
    file: File,
  ): Promise<PharmacyImportResult> {
    return pharmacyService.uploadImportFile(
      ApiEndpoints.Pharmacy.PatientCreditBalancesImport,
      file,
    );
  },

  /** Unpaid distributor bills as they stand on cutover day. */
  async importSupplierOpeningBills(
    file: File,
  ): Promise<PharmacyImportResult> {
    return pharmacyService.uploadImportFile(
      ApiEndpoints.Pharmacy.SupplierBillsImport,
      file,
    );
  },

  async importMedicines(
    file: File,
    warehouseId?: string,
  ): Promise<MedicineImportResult> {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open("POST", `/api/v1${ApiEndpoints.Pharmacy.MedicinesImport}`, true);

      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) {
          try {
            const response = JSON.parse(xhr.responseText) as {
              data: MedicineImportResult;
            };
            resolve(response.data);
          } catch {
            reject(new Error("Invalid JSON response from server"));
          }
          return;
        }

        reject(new Error(parseApiErrorMessage(xhr.status, xhr.responseText)));
      };

      xhr.onerror = () => {
        reject(
          new Error(
            "Network error during medicine import. Please check your connection.",
          ),
        );
      };

      const body = new FormData();
      body.append("file", file);
      if (warehouseId?.trim()) {
        body.append("warehouseId", warehouseId.trim());
      }
      xhr.send(body);
    });
  },

  async downloadMedicineImportTemplate(format: "csv" | "xlsx" = "csv") {
    const response = await clientApi<{
      fileName: string;
      contentType: string;
      base64: string;
    }>(`${ApiEndpoints.Pharmacy.MedicinesImportTemplate}?format=${format}`, {
      cache: "no-store",
    });

    downloadBase64File(
      response.fileName,
      response.contentType,
      response.base64,
    );
  },

  async exportMedicines(filters: ListMedicinesFilters = {}) {
    const response = await clientApi<{
      fileName: string;
      contentType: string;
      base64: string;
    }>(`${ApiEndpoints.Pharmacy.MedicinesExport}${buildQuery(filters)}`, {
      cache: "no-store",
    });

    downloadBase64File(
      response.fileName,
      response.contentType,
      response.base64,
    );
  },

  async listSuppliers(
    filters: ListSuppliersFilters = {},
  ): Promise<PaginatedData<PharmacySupplier>> {
    const response = await clientPaginatedApi<SupplierApi>(
      `${ApiEndpoints.Pharmacy.Suppliers}${buildQuery(filters)}`,
      { cache: "no-store" },
    );

    return {
      ...response,
      data: response.data.map(mapSupplier),
    };
  },

  async exportSuppliers(filters: ListSuppliersFilters = {}) {
    const response = await clientApi<{
      fileName: string;
      contentType: string;
      base64: string;
    }>(`${ApiEndpoints.Pharmacy.SuppliersExport}${buildQuery(filters)}`, {
      cache: "no-store",
    });

    downloadBase64File(
      response.fileName,
      response.contentType,
      response.base64,
    );
  },

  /**
   * Doctors the counter can name as the prescriber.
   *
   * Only staff with a licence number on file — that number is what the
   * Schedule H1 register records, and offering a doctor without one just moves
   * the blank into a statutory register.
   */
  // ── §7 Cash closure ───────────────────────────────────────────────────────

  async getCashClosurePreview(
    filters: {
      date?: string;
      branchId?: string;
      cashBanked?: number;
    } = {},
  ): Promise<PharmacyCashClosurePreview> {
    return clientApi<PharmacyCashClosurePreview>(
      `${ApiEndpoints.Pharmacy.CashClosurePreview}${buildQuery(filters, {
        defaultPagination: false,
      })}`,
      { cache: "no-store" },
    );
  },

  /**
   * Close the day.
   *
   * Deliberately sends no expected figure and no variance: both are worked out
   * on the server from figures it froze itself, and a client that can submit
   * its own variance can submit zero.
   */
  async recordCashClosure(payload: {
    date?: string;
    branchId?: string;
    countedCash?: number;
    denominations?: Record<string, number>;
    cashBanked?: number;
    varianceReason?: string;
    notes?: string;
  }): Promise<PharmacyCashClosure> {
    return clientApi<PharmacyCashClosure>(
      ApiEndpoints.Pharmacy.CashClosures,
      { method: "POST", body: JSON.stringify(payload), cache: "no-store" },
    );
  },

  async reopenCashClosure(
    id: string,
    reason: string,
  ): Promise<PharmacyCashClosure> {
    return clientApi<PharmacyCashClosure>(
      ApiEndpoints.Pharmacy.ReopenCashClosure(id),
      {
        method: "POST",
        body: JSON.stringify({ reason }),
        cache: "no-store",
      },
    );
  },

  async listCashClosures(
    filters: { dateFrom?: string; dateTo?: string; branchId?: string } = {},
  ): Promise<{
    rows: PharmacyCashClosure[];
    totals: { shortDays: number; overDays: number; netVariance: number };
    note: string;
  }> {
    return clientApi<{
      rows: PharmacyCashClosure[];
      totals: { shortDays: number; overDays: number; netVariance: number };
      note: string;
    }>(
      `${ApiEndpoints.Pharmacy.CashClosures}${buildQuery(filters, {
        defaultPagination: false,
      })}`,
      { cache: "no-store" },
    );
  },

  // ── §14 Revenue sharing ───────────────────────────────────────────────────

  async listRevenueShareAgreements(): Promise<
    PharmacyRevenueShareAgreement[]
  > {
    return clientApi<PharmacyRevenueShareAgreement[]>(
      ApiEndpoints.Pharmacy.RevenueShareAgreements,
      { cache: "no-store" },
    );
  },

  async saveRevenueShareAgreement(
    payload: Omit<PharmacyRevenueShareAgreement, "id"> & { id?: string },
  ): Promise<PharmacyRevenueShareAgreement> {
    return clientApi<PharmacyRevenueShareAgreement>(
      ApiEndpoints.Pharmacy.RevenueShareAgreements,
      { method: "POST", body: JSON.stringify(payload), cache: "no-store" },
    );
  },

  async buildRevenueShareStatement(filters: {
    agreementId: string;
    dateFrom: string;
    dateTo: string;
  }): Promise<PharmacyRevenueShareStatement> {
    return clientApi<PharmacyRevenueShareStatement>(
      `${ApiEndpoints.Pharmacy.RevenueShareStatement}${buildQuery(filters, {
        defaultPagination: false,
      })}`,
      { cache: "no-store" },
    );
  },

  // ── The fridge register (§8) ──────────────────────────────────────────────

  async listTemperatureReadings(
    filters: {
      storageLocationId?: string;
      dateFrom?: string;
      dateTo?: string;
    } = {},
  ): Promise<{ rows: PharmacyTemperatureReading[]; breachCount: number }> {
    return clientApi<{
      rows: PharmacyTemperatureReading[];
      breachCount: number;
    }>(
      `${ApiEndpoints.Pharmacy.TemperatureLogs}${buildQuery(filters, {
        defaultPagination: false,
      })}`,
      { cache: "no-store" },
    );
  },

  async findColdChainGaps(): Promise<PharmacyColdChainGap[]> {
    return clientApi<PharmacyColdChainGap[]>(
      ApiEndpoints.Pharmacy.ColdChainGaps,
      { cache: "no-store" },
    );
  },

  /**
   * Add a reading to a location's register.
   *
   * `actionTaken` is not optional in practice: the server refuses a reading
   * outside the band without one, because a register of unexplained breaches
   * is worse evidence than no register — it shows the clinic knew.
   */
  async recordTemperatureReading(
    storageLocationId: string,
    payload: {
      celsius: number;
      readingAt?: string;
      actionTaken?: string;
      notes?: string;
    },
  ): Promise<PharmacyTemperatureReading> {
    return clientApi<PharmacyTemperatureReading>(
      ApiEndpoints.Pharmacy.RecordTemperature(storageLocationId),
      { method: "POST", body: JSON.stringify(payload), cache: "no-store" },
    );
  },

  // ── Reports added alongside the endpoints they were built with ───────────

  async buildMarginReport(
    filters: { dateFrom?: string; dateTo?: string } = {},
  ): Promise<PharmacyMarginReport> {
    return clientApi<PharmacyMarginReport>(
      `${ApiEndpoints.Pharmacy.MarginReport}${buildQuery(filters, {
        defaultPagination: false,
      })}`,
      { cache: "no-store" },
    );
  },

  async buildInventoryAgeingReport(
    filters: { dateTo?: string } = {},
  ): Promise<PharmacyInventoryAgeingReport> {
    return clientApi<PharmacyInventoryAgeingReport>(
      `${ApiEndpoints.Pharmacy.InventoryAgeingReport}${buildQuery(filters, {
        defaultPagination: false,
      })}`,
      { cache: "no-store" },
    );
  },

  async buildUnclaimedWriteOffsReport(
    filters: { dateFrom?: string; dateTo?: string } = {},
  ): Promise<PharmacyUnclaimedWriteOffsReport> {
    return clientApi<PharmacyUnclaimedWriteOffsReport>(
      `${ApiEndpoints.Pharmacy.UnclaimedWriteOffsReport}${buildQuery(filters, {
        defaultPagination: false,
      })}`,
      { cache: "no-store" },
    );
  },

  async buildOutstandingRefundsReport(
    filters: { dateFrom?: string; dateTo?: string } = {},
  ): Promise<PharmacyOutstandingRefundsReport> {
    return clientApi<PharmacyOutstandingRefundsReport>(
      `${ApiEndpoints.Pharmacy.OutstandingRefundsReport}${buildQuery(filters, {
        defaultPagination: false,
      })}`,
      { cache: "no-store" },
    );
  },

  /** Record money actually handed back against a credit note. */
  async recordCreditNoteRefund(
    creditNoteId: string,
    payload: { amount: number; refundMethod?: string; notes?: string },
  ): Promise<unknown> {
    return clientApi<unknown>(
      ApiEndpoints.Pharmacy.CreditNoteRefund(creditNoteId),
      { method: "POST", body: JSON.stringify(payload), cache: "no-store" },
    );
  },

  async listPrescriberOptions(): Promise<
    Array<{ id: string; name: string; registrationNo: string | null }>
  > {
    return clientApi<
      Array<{ id: string; name: string; registrationNo: string | null }>
    >(ApiEndpoints.Pharmacy.PrescriberOptions, { cache: "no-store" });
  },

  async listSupplierOptions(
    includeInactive = false,
  ): Promise<SupplierOptionApi[]> {
    const query = includeInactive ? "?includeInactive=true" : "";
    return clientApi<SupplierOptionApi[]>(
      `${ApiEndpoints.Pharmacy.SupplierOptions}${query}`,
      {
        cache: "no-store",
      },
    );
  },

  async getSupplierById(id: string): Promise<PharmacySupplier> {
    const response = await clientApi<SupplierApi>(
      ApiEndpoints.Pharmacy.SupplierById(id),
      {
        cache: "no-store",
      },
    );
    return mapSupplier(response);
  },

  async createSupplier(
    payload: Record<string, unknown>,
  ): Promise<PharmacySupplier> {
    const response = await clientApi<SupplierApi>(
      ApiEndpoints.Pharmacy.Suppliers,
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
    );
    return mapSupplier(response);
  },

  async updateSupplier(
    id: string,
    payload: Record<string, unknown>,
  ): Promise<PharmacySupplier> {
    const response = await clientApi<SupplierApi>(
      ApiEndpoints.Pharmacy.SupplierById(id),
      {
        method: "PUT",
        body: JSON.stringify(payload),
      },
    );
    return mapSupplier(response);
  },

  async deleteSupplier(id: string): Promise<PharmacySupplier> {
    const response = await clientApi<SupplierApi>(
      ApiEndpoints.Pharmacy.SupplierById(id),
      {
        method: "DELETE",
      },
    );
    return mapSupplier(response);
  },

  async listPurchaseOrders(
    filters: ListPurchaseOrdersFilters = {},
  ): Promise<PaginatedData<PharmacyPurchaseOrder>> {
    const response = await clientPaginatedApi<PurchaseOrderApi>(
      `${ApiEndpoints.Pharmacy.PurchaseOrders}${buildQuery(filters)}`,
      { cache: "no-store" },
    );

    return {
      ...response,
      data: response.data.map(mapPurchaseOrder),
    };
  },

  async exportPurchaseOrders(filters: ListPurchaseOrdersFilters = {}) {
    const response = await clientApi<{
      fileName: string;
      contentType: string;
      base64: string;
    }>(
      `${ApiEndpoints.Pharmacy.PurchaseOrdersExport}${buildQuery({
        limit: 1000,
        ...filters,
      })}`,
      { cache: "no-store" },
    );

    downloadBase64File(
      response.fileName,
      response.contentType,
      response.base64,
    );
  },

  async getPurchaseOrderById(id: string): Promise<PharmacyPurchaseOrder> {
    const response = await clientApi<PurchaseOrderApi>(
      ApiEndpoints.Pharmacy.PurchaseOrderById(id),
      { cache: "no-store" },
    );
    return mapPurchaseOrder(response);
  },

  async createPurchaseOrder(
    payload: Record<string, unknown>,
  ): Promise<PharmacyPurchaseOrder> {
    const response = await clientApi<PurchaseOrderApi>(
      ApiEndpoints.Pharmacy.PurchaseOrders,
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
    );
    return mapPurchaseOrder(response);
  },

  async updatePurchaseOrder(
    id: string,
    payload: Record<string, unknown>,
  ): Promise<PharmacyPurchaseOrder> {
    const response = await clientApi<PurchaseOrderApi>(
      ApiEndpoints.Pharmacy.PurchaseOrderById(id),
      {
        method: "PUT",
        body: JSON.stringify(payload),
      },
    );
    return mapPurchaseOrder(response);
  },

  async updatePurchaseOrderStatus(id: string, status: PurchaseOrderStatus) {
    return clientApi<PurchaseOrderApi>(
      ApiEndpoints.Pharmacy.PurchaseOrderStatus(id),
      {
        method: "PATCH",
        body: JSON.stringify({ status }),
      },
    );
  },

  async receivePurchaseOrder(
    id: string,
    payload: {
      items: Array<{ itemId: string; receivedQty: number; unitPrice?: number }>;
      receivedDate?: string;
      warehouseId?: string;
      notes?: string;
    },
  ): Promise<PharmacyPurchaseOrder> {
    const response = await clientApi<PurchaseOrderApi>(
      ApiEndpoints.Pharmacy.PurchaseOrderReceive(id),
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
    );
    return mapPurchaseOrder(response);
  },

  async listPendingPrescriptions(
    filters: ListPendingPrescriptionsFilters = {},
  ): Promise<PaginatedData<PendingPrescription>> {
    return clientPaginatedApi<PendingPrescription>(
      `${ApiEndpoints.Pharmacy.PendingPrescriptions}${buildPendingPrescriptionQuery(filters)}`,
      { cache: "no-store" },
    );
  },

  async dispensePrescription(
    consultationId: string,
    payload: {
      pharmacyId?: string;
      items: Array<{
        medicineId: string;
        qty: number;
        notes?: string;
        referenceCode?: string;
      }>;
    },
  ): Promise<{ consultationId: string; dispensedItems: number }> {
    return clientApi<{ consultationId: string; dispensedItems: number }>(
      ApiEndpoints.Pharmacy.DispensePrescription(consultationId),
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
    );
  },

  async listPosHeldBills(
    branchId?: string,
    pharmacyId?: string,
  ): Promise<PharmacyPosHeldBill[]> {
    const response = await clientApi<PosHeldBillApi[]>(
      `${ApiEndpoints.Pharmacy.PosHeldBills}${buildPosHeldBillQuery(branchId, pharmacyId)}`,
      { cache: "no-store" },
    );
    return response.map(mapPosHeldBill);
  },

  async createPosHeldBill(
    payload: PharmacyPosCheckoutPayload,
  ): Promise<PharmacyPosHeldBill> {
    const response =
      await postPosPayloadWithCustomerMobileFallback<PosHeldBillApi>(
        ApiEndpoints.Pharmacy.PosHeldBills,
        payload,
      );
    return mapPosHeldBill(response);
  },

  async resumePosHeldBill(id: string): Promise<PharmacyPosHeldBill> {
    const response = await clientApi<PosHeldBillApi>(
      ApiEndpoints.Pharmacy.PosHeldBillResume(id),
      {
        method: "POST",
      },
    );
    return mapPosHeldBill(response);
  },

  async discardPosHeldBill(
    id: string,
  ): Promise<{ id: string; status: "Discarded" }> {
    return clientApi<{ id: string; status: "Discarded" }>(
      ApiEndpoints.Pharmacy.PosHeldBills + `/${id}`,
      {
        method: "DELETE",
      },
    );
  },

  async listPosSales(
    filters: PharmacyPosSalesFilters = {},
  ): Promise<PharmacyPosSale[]> {
    const response = await clientApi<PosSaleApi[]>(
      `${ApiEndpoints.Pharmacy.PosSales}${buildPosSalesQuery(filters)}`,
      { cache: "no-store" },
    );
    return response.map(mapPosSale).sort(comparePosSalesLifo);
  },

  async getPosSale(id: string): Promise<PharmacyPosSale> {
    const response = await clientApi<PosSaleApi>(
      ApiEndpoints.Pharmacy.PosSaleById(id),
      { cache: "no-store" },
    );
    return mapPosSale(response);
  },

  async listSaleReturns(
    filters: { dateFrom?: string; dateTo?: string; saleId?: string } = {},
  ): Promise<PharmacySaleReturnNote[]> {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(filters)) {
      if (value) query.set(key, value);
    }
    const search = query.toString();
    return clientApi<PharmacySaleReturnNote[]>(
      `${ApiEndpoints.Pharmacy.CreditNotes}${search ? `?${search}` : ""}`,
      { cache: "no-store" },
    );
  },

  async buildCompanyWiseStock(
    filters: { search?: string } = {},
  ): Promise<PharmacyCompanyStock> {
    const search = filters.search?.trim();
    return clientApi<PharmacyCompanyStock>(
      `${ApiEndpoints.Pharmacy.CompanyWiseStock}${
        search ? `?search=${encodeURIComponent(search)}` : ""
      }`,
      { cache: "no-store" },
    );
  },

  async listMedicineFacets(): Promise<PharmacyMedicineFacets> {
    return clientApi<PharmacyMedicineFacets>(
      ApiEndpoints.Pharmacy.MedicineFacets,
      { cache: "no-store" },
    );
  },

  async listStorageLocations(
    filters: { branchId?: string; includeInactive?: boolean } = {},
  ): Promise<PharmacyStorageLocation[]> {
    return clientApi<PharmacyStorageLocation[]>(
      `${ApiEndpoints.Pharmacy.StorageLocations}${buildQuery(filters, {
        defaultPagination: false,
      })}`,
      { cache: "no-store" },
    );
  },

  async createStorageLocation(payload: {
    branchId: string;
    parentId?: string | null;
    nodeType: PharmacyStorageNodeType;
    code: string;
    name: string;
    isRefrigerated?: boolean;
    minCelsius?: number | null;
    maxCelsius?: number | null;
    notes?: string;
  }): Promise<PharmacyStorageLocation> {
    return clientApi<PharmacyStorageLocation>(
      ApiEndpoints.Pharmacy.StorageLocations,
      { method: "POST", body: JSON.stringify(payload) },
    );
  },

  async updateStorageLocation(
    id: string,
    payload: {
      parentId?: string | null;
      code?: string;
      name?: string;
      isRefrigerated?: boolean;
      minCelsius?: number | null;
      maxCelsius?: number | null;
      isActive?: boolean;
      notes?: string | null;
    },
  ): Promise<PharmacyStorageLocation> {
    return clientApi<PharmacyStorageLocation>(
      ApiEndpoints.Pharmacy.StorageLocationById(id),
      { method: "PATCH", body: JSON.stringify(payload) },
    );
  },

  /**
   * Narrower than `PharmacyMedicine` on purpose: the endpoint returns the row
   * as stored, not the shape `mapMedicine` builds, and typing it as the full
   * medicine would promise fields that are not in the response.
   */
  async assignMedicineStorage(
    medicineId: string,
    storageLocationId: string | null,
  ): Promise<{
    id: string;
    storageLocationId: string | null;
    rackLocation: string | null;
  }> {
    return clientApi(ApiEndpoints.Pharmacy.MedicineStorageLocation(medicineId), {
      method: "PATCH",
      body: JSON.stringify({ storageLocationId }),
    });
  },

  async getPickingSheet(
    filters: {
      pharmacyId?: string;
      warehouseId?: string;
      withinDays?: number;
    } = {},
  ): Promise<PharmacyPickingSheet> {
    return clientApi<PharmacyPickingSheet>(
      `${ApiEndpoints.Pharmacy.PickingSheet}${buildQuery(filters, {
        defaultPagination: false,
      })}`,
      { cache: "no-store" },
    );
  },

  async listBatchRegister(
    filters: {
      search?: string;
      medicineId?: string;
      pharmacyId?: string;
      warehouseId?: string;
      status?: string;
      bucket?: PharmacyExpiryBucket;
      category?: string;
      supplierId?: string;
      manufacturer?: string;
      withStockOnly?: boolean;
      limit?: number;
    } = {},
  ): Promise<PharmacyBatchRegister> {
    return clientApi<PharmacyBatchRegister>(
      `${ApiEndpoints.Pharmacy.Batches}${buildQuery(filters, {
        defaultPagination: false,
      })}`,
      { cache: "no-store" },
    );
  },

  async listSupplierBills(
    filters: {
      supplierId?: string;
      status?: PharmacySupplierBillStatus;
      dateFrom?: string;
      dateTo?: string;
      outstandingOnly?: boolean;
    } = {},
  ): Promise<PharmacySupplierBill[]> {
    return clientApi<PharmacySupplierBill[]>(
      `${ApiEndpoints.Pharmacy.SupplierBills}${buildQuery(filters, {
        defaultPagination: false,
      })}`,
      { cache: "no-store" },
    );
  },

  async createSupplierBill(payload: {
    supplierId: string;
    supplierBillNo: string;
    billDate: string;
    dueDate?: string;
    purchaseOrderId?: string;
    subtotal: number;
    discountAmount?: number;
    cgstAmount?: number;
    sgstAmount?: number;
    igstAmount?: number;
    cessAmount?: number;
    freightAmount?: number;
    otherCharges?: number;
    roundOffAmount?: number;
    notes?: string;
  }): Promise<PharmacySupplierBill> {
    return clientApi<PharmacySupplierBill>(
      ApiEndpoints.Pharmacy.SupplierBills,
      { method: "POST", body: JSON.stringify(payload) },
    );
  },

  /** Without allocations the server clears the oldest due bills first. */
  async createSupplierPayment(payload: {
    supplierId: string;
    paymentDate: string;
    method: PharmacySupplierPaymentMethod;
    referenceNo?: string;
    amount: number;
    allocations?: Array<{ billId: string; amount: number }>;
    /**
     * Debit notes set off against this payment.
     *
     * The bills are cleared by cash plus credit; `amount` stays what actually
     * left the bank, because a payment that reports money which never moved is
     * a bank reconciliation nobody can finish.
     */
    debitNotes?: Array<{ purchaseReturnId: string; amount: number }>;
    notes?: string;
  }): Promise<PharmacySupplierPayment> {
    return clientApi<PharmacySupplierPayment>(
      ApiEndpoints.Pharmacy.SupplierPayments,
      { method: "POST", body: JSON.stringify(payload) },
    );
  },

  async findUnbilledReceipts(): Promise<{
    rows: PharmacyUnbilledReceipt[];
    totalValue: number;
    note: string;
  }> {
    return clientApi<{
      rows: PharmacyUnbilledReceipt[];
      totalValue: number;
      note: string;
    }>(ApiEndpoints.Pharmacy.PayablesUnbilledReceipts, { cache: "no-store" });
  },

  async buildSupplierDueSchedule(
    filters: { asOfDate?: string; withinDays?: number } = {},
  ): Promise<PharmacyDueSchedule> {
    return clientApi<PharmacyDueSchedule>(
      `${ApiEndpoints.Pharmacy.PayablesDueSchedule}${buildQuery(filters, {
        defaultPagination: false,
      })}`,
      { cache: "no-store" },
    );
  },

  async buildPayablesAgeing(
    filters: { asOfDate?: string; supplierId?: string } = {},
  ): Promise<PharmacyPayablesAgeing> {
    return clientApi<PharmacyPayablesAgeing>(
      `${ApiEndpoints.Pharmacy.PayablesAgeing}${buildQuery(filters, {
        defaultPagination: false,
      })}`,
      { cache: "no-store" },
    );
  },

  async buildSupplierStatement(
    supplierId: string,
    filters: { dateFrom: string; dateTo: string },
  ): Promise<PharmacySupplierStatement> {
    return clientApi<PharmacySupplierStatement>(
      `${ApiEndpoints.Pharmacy.SupplierStatement(supplierId)}${buildQuery(
        filters,
        { defaultPagination: false },
      )}`,
      { cache: "no-store" },
    );
  },

  async buildRateVariance(): Promise<PharmacyRateVariance> {
    return clientApi<PharmacyRateVariance>(
      ApiEndpoints.Pharmacy.PayablesRateVariance,
      { cache: "no-store" },
    );
  },

  async buildSalesReport(filters: {
    dateFrom: string;
    dateTo: string;
    branchId?: string;
    groupBy?: PharmacySalesGroupBy;
  }): Promise<PharmacySalesReport> {
    return clientApi<PharmacySalesReport>(
      `${ApiEndpoints.Pharmacy.SalesReport}${buildQuery(filters, {
        defaultPagination: false,
      })}`,
      { cache: "no-store" },
    );
  },

  async buildRxConversionReport(filters: {
    dateFrom: string;
    dateTo: string;
    branchId?: string;
  }): Promise<PharmacyRxConversion> {
    return clientApi<PharmacyRxConversion>(
      `${ApiEndpoints.Pharmacy.RxConversionReport}${buildQuery(filters, {
        defaultPagination: false,
      })}`,
      { cache: "no-store" },
    );
  },

  async buildClosingStockReport(filters: {
    asOfDate: string;
    branchId?: string;
  }): Promise<PharmacyClosingStock> {
    return clientApi<PharmacyClosingStock>(
      `${ApiEndpoints.Pharmacy.ClosingStockReport}${buildQuery(filters, {
        defaultPagination: false,
      })}`,
      { cache: "no-store" },
    );
  },

  async listDepartmentStores(): Promise<PharmacyDepartmentStore[]> {
    return clientApi<PharmacyDepartmentStore[]>(
      ApiEndpoints.Pharmacy.DepartmentStores,
      { cache: "no-store" },
    );
  },

  async listIndents(
    filters: {
      departmentStoreId?: string;
      branchId?: string;
      status?: PharmacyIndentStatus;
      limit?: number;
    } = {},
  ): Promise<PharmacyIndent[]> {
    return clientApi<PharmacyIndent[]>(
      `${ApiEndpoints.Pharmacy.Indents}${buildQuery(filters, {
        defaultPagination: false,
      })}`,
      { cache: "no-store" },
    );
  },

  async getIndent(id: string): Promise<PharmacyIndent> {
    return clientApi<PharmacyIndent>(ApiEndpoints.Pharmacy.IndentById(id), {
      cache: "no-store",
    });
  },

  async createIndent(payload: {
    departmentStoreId: string;
    sourcePharmacyId?: string;
    purpose?: string;
    requiredBy?: string;
    submit?: boolean;
    notes?: string;
    items: Array<{ medicineId: string; qty: number; notes?: string }>;
  }): Promise<PharmacyIndent> {
    return clientApi<PharmacyIndent>(ApiEndpoints.Pharmacy.Indents, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  /**
   * Issue against an indent. A line without an explicit batch is allocated by
   * FEFO, and a reason is required only where the chosen batch skips an
   * earlier expiry.
   */
  async issueIndent(
    id: string,
    payload: {
      sourcePharmacyId?: string;
      notes?: string;
      items: Array<{
        indentItemId: string;
        qty: number;
        batchId?: string;
        fefoOverrideReason?: PharmacyFefoOverrideReason;
        fefoOverrideNote?: string;
      }>;
    },
  ): Promise<PharmacyIndent> {
    return clientApi<PharmacyIndent>(ApiEndpoints.Pharmacy.IndentIssue(id), {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  async cancelIndent(id: string, payload: { reason: string }): Promise<PharmacyIndent> {
    return clientApi<PharmacyIndent>(ApiEndpoints.Pharmacy.IndentCancel(id), {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  async buildGstr1(filters: {
    dateFrom: string;
    dateTo: string;
    branchId?: string;
  }): Promise<PharmacyGstr1> {
    return clientApi<PharmacyGstr1>(
      `${ApiEndpoints.Pharmacy.Gstr1}${buildQuery(filters, {
        defaultPagination: false,
      })}`,
      { cache: "no-store" },
    );
  },

  async buildGstr3b(filters: {
    dateFrom: string;
    dateTo: string;
    branchId?: string;
  }): Promise<PharmacyGstr3b> {
    return clientApi<PharmacyGstr3b>(
      `${ApiEndpoints.Pharmacy.Gstr3b}${buildQuery(filters, {
        defaultPagination: false,
      })}`,
      { cache: "no-store" },
    );
  },

  async buildPurchaseRegister(filters: {
    dateFrom: string;
    dateTo: string;
  }): Promise<PharmacyPurchaseRegister> {
    return clientApi<PharmacyPurchaseRegister>(
      `${ApiEndpoints.Pharmacy.PurchaseRegister}${buildQuery(filters, {
        defaultPagination: false,
      })}`,
      { cache: "no-store" },
    );
  },

  /** Re-exporting the same period returns a byte-identical file. */
  async exportTallyVouchers(filters: {
    dateFrom: string;
    dateTo: string;
    branchId?: string;
    mode?: "summary" | "invoice";
    companyName?: string;
  }): Promise<PharmacyTallyExport> {
    return clientApi<PharmacyTallyExport>(
      `${ApiEndpoints.Pharmacy.TallyExport}${buildQuery(filters, {
        defaultPagination: false,
      })}`,
      { cache: "no-store" },
    );
  },

  async listWriteOffs(
    filters: {
      status?: PharmacyWriteOffStatus;
      dateFrom?: string;
      dateTo?: string;
    } = {},
  ): Promise<PharmacyWriteOff[]> {
    return clientApi<PharmacyWriteOff[]>(
      `${ApiEndpoints.Pharmacy.WriteOffs}${buildQuery(filters, {
        defaultPagination: false,
      })}`,
      { cache: "no-store" },
    );
  },

  async requestWriteOff(payload: {
    batchId: string;
    quantity: number;
    reason: PharmacyWriteOffReason;
    notes?: string;
  }): Promise<PharmacyWriteOff> {
    return clientApi<PharmacyWriteOff>(ApiEndpoints.Pharmacy.WriteOffs, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  /**
   * Approve or refuse. The server refuses a decision taken by the person who
   * raised it — a control one person can complete end to end is not a control.
   */
  async decideWriteOff(
    id: string,
    payload: { approve: boolean; reason?: string },
  ): Promise<PharmacyWriteOff> {
    return clientApi<PharmacyWriteOff>(
      ApiEndpoints.Pharmacy.WriteOffDecide(id),
      { method: "POST", body: JSON.stringify(payload) },
    );
  },

  /** Idempotent: re-running it moves nothing that has already been moved. */
  async runExpiryQuarantine(): Promise<PharmacyQuarantineRunResult> {
    return clientApi<PharmacyQuarantineRunResult>(
      ApiEndpoints.Pharmacy.ExpiryQuarantineRun,
      { method: "POST" },
    );
  },

  async listMedicineBatches(
    medicineId: string,
    filters: {
      pharmacyId?: string;
      warehouseId?: string;
      sellableOnly?: boolean;
    } = {},
  ): Promise<PharmacyMedicineBatch[]> {
    return clientApi<PharmacyMedicineBatch[]>(
      `${ApiEndpoints.Pharmacy.MedicineBatches(medicineId)}${buildQuery(
        filters,
        { defaultPagination: false },
      )}`,
      { cache: "no-store" },
    );
  },

  /**
   * What FEFO would pick, without picking it — so the counter can see the
   * batch about to leave the shelf before the bill is committed.
   */
  async previewFefoAllocation(
    medicineId: string,
    filters: {
      qty: number;
      pharmacyId?: string;
      warehouseId?: string;
      /** As the doctor wrote it — "3 months". Drives the course check. */
      courseDuration?: string;
    },
  ): Promise<PharmacyFefoPreview> {
    return clientApi<PharmacyFefoPreview>(
      `${ApiEndpoints.Pharmacy.MedicineFefoPreview(medicineId)}${buildQuery(
        filters,
        { defaultPagination: false },
      )}`,
      { cache: "no-store" },
    );
  },

  async getMyDiscountCap(): Promise<PharmacyMyDiscountCap> {
    return clientApi<PharmacyMyDiscountCap>(
      ApiEndpoints.Pharmacy.MyDiscountCap,
      { cache: "no-store" },
    );
  },

  async listDiscountPolicies(): Promise<PharmacyDiscountPolicy[]> {
    return clientApi<PharmacyDiscountPolicy[]>(
      ApiEndpoints.Pharmacy.DiscountPolicies,
      { cache: "no-store" },
    );
  },

  async getSaleInvoice(id: string): Promise<PharmacyTaxInvoice> {
    return clientApi<PharmacyTaxInvoice>(
      ApiEndpoints.Pharmacy.PosSaleInvoice(id),
      { cache: "no-store" },
    );
  },

  /**
   * Send the bill to the customer (§6).
   *
   * Resolves even when nothing went out: the per-channel reasons are the
   * answer the counter needs ("no consent" reads very differently from
   * "provider down"), so the caller reads `sentChannel` rather than assuming
   * success.
   */
  async sendSaleInvoice(
    id: string,
    channels?: PharmacyInvoiceChannel[],
  ): Promise<PharmacyInvoiceDispatchResult> {
    return clientApi<PharmacyInvoiceDispatchResult>(
      ApiEndpoints.Pharmacy.PosSaleInvoiceSend(id),
      {
        method: "POST",
        body: JSON.stringify(channels?.length ? { channels } : {}),
      },
    );
  },

  async createPosCheckout(
    payload: PharmacyPosCheckoutPayload,
  ): Promise<PharmacyPosSale> {
    const response = await postPosPayloadWithCustomerMobileFallback<PosSaleApi>(
      ApiEndpoints.Pharmacy.PosCheckout,
      payload,
    );
    return mapPosSale(response);
  },

  async adjustPosSale(
    id: string,
    payload: PharmacyPosCheckoutPayload,
  ): Promise<PharmacyPosSale> {
    const response = await postPosPayloadWithCustomerMobileFallback<PosSaleApi>(
      ApiEndpoints.Pharmacy.PosSaleAdjust(id),
      payload,
    );
    return mapPosSale(response);
  },

  async getPosSalesDashboard(
    filters: Pick<
      PharmacyPosSalesFilters,
      "branchId" | "dateFrom" | "dateTo"
    > = {},
  ): Promise<PharmacyPosSalesDashboard> {
    return clientApi<PosSalesDashboardApi>(
      `${ApiEndpoints.Pharmacy.PosSalesDashboard}${buildPosSalesQuery(filters)}`,
      { cache: "no-store" },
    );
  },

  async exportPosSales(filters: PharmacyPosSalesFilters = {}) {
    const response = await clientApi<{
      fileName: string;
      contentType: string;
      base64: string;
    }>(
      `${ApiEndpoints.Pharmacy.PosSalesExport}${buildPosSalesQuery(filters)}`,
      {
        cache: "no-store",
      },
    );

    downloadBase64File(
      response.fileName,
      response.contentType,
      response.base64,
    );
  },

  /** The hospital's branches where its own pharmacy does not run (Off, or an outside operator). */
  async getBranchAccess(): Promise<{
    closedBranches: Array<{ branchId: string; mode: "off" | "external"; operatorName: string | null }>;
  }> {
    return clientApi("/pharmacy/branch-access", { cache: "no-store" });
  },

  async getPosSettings(): Promise<PharmacyPosSettings> {
    return clientApi<PosSettingsApi>(ApiEndpoints.Pharmacy.PosSettings, {
      cache: "no-store",
    });
  },

  async updatePosSettings(
    payload: Partial<PharmacyPosSettings>,
  ): Promise<PharmacyPosSettings> {
    return clientApi<PosSettingsApi>(ApiEndpoints.Pharmacy.PosSettings, {
      method: "PATCH",
      body: JSON.stringify(payload),
    });
  },

  // ── §2.3 Tax master ──────────────────────────────────────────────────────
  // A GST Council rate change has to be a data update, not a release. These
  // are what make that true for somebody without a database client.

  async listTaxRates(
    filters: { hsnCode?: string; includeInactive?: boolean } = {},
  ): Promise<PharmacyTaxRate[]> {
    return clientApi<PharmacyTaxRate[]>(
      `${ApiEndpoints.Pharmacy.TaxRates}${buildQuery(filters, {
        defaultPagination: false,
      })}`,
      { cache: "no-store" },
    );
  },

  async createTaxRate(
    payload: PharmacyTaxRatePayload,
  ): Promise<PharmacyTaxRate> {
    return clientApi<PharmacyTaxRate>(ApiEndpoints.Pharmacy.TaxRates, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  async updateTaxRate(
    id: string,
    payload: Partial<PharmacyTaxRatePayload> & { isActive?: boolean },
  ): Promise<PharmacyTaxRate> {
    return clientApi<PharmacyTaxRate>(ApiEndpoints.Pharmacy.TaxRateById(id), {
      method: "PUT",
      body: JSON.stringify(payload),
    });
  },

  async auditHsnRates(): Promise<PharmacyHsnAudit> {
    return clientApi<PharmacyHsnAudit>(ApiEndpoints.Pharmacy.HsnAudit, {
      cache: "no-store",
    });
  },

  // ── §3.4 Stock take ──────────────────────────────────────────────────────

  async listStockTakes(status?: string): Promise<PharmacyStockTake[]> {
    return clientApi<PharmacyStockTake[]>(
      `${ApiEndpoints.Pharmacy.StockTakes}${buildQuery({ status }, {
        defaultPagination: false,
      })}`,
      { cache: "no-store" },
    );
  },

  async getStockTake(id: string): Promise<PharmacyStockTake> {
    return clientApi<PharmacyStockTake>(
      ApiEndpoints.Pharmacy.StockTakeById(id),
      { cache: "no-store" },
    );
  },

  async createStockTake(payload: {
    warehouseId?: string;
    pharmacyId?: string;
    departmentStoreId?: string;
    rackFilter?: string;
    notes?: string;
  }): Promise<PharmacyStockTake> {
    return clientApi<PharmacyStockTake>(ApiEndpoints.Pharmacy.StockTakes, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  async updateStockTakeCounts(
    id: string,
    payload: {
      lines: Array<{
        lineId: string;
        countedQty: number;
        reasonCode?: string;
        notes?: string;
      }>;
      /** Sends it for approval; §3.4 keeps posting behind that gate. */
      submit?: boolean;
    },
  ): Promise<PharmacyStockTake> {
    return clientApi<PharmacyStockTake>(
      ApiEndpoints.Pharmacy.StockTakeCounts(id),
      { method: "PUT", body: JSON.stringify(payload) },
    );
  },

  async approveStockTake(
    id: string,
    payload: { notes?: string } = {},
  ): Promise<PharmacyStockTake> {
    return clientApi<PharmacyStockTake>(
      ApiEndpoints.Pharmacy.StockTakeApprove(id),
      { method: "POST", body: JSON.stringify(payload) },
    );
  },

  // ── §3.1 Purchase returns ────────────────────────────────────────────────

  // ── §3.2 Goods receipts: deliveries as documents ─────────────────────────

  async listGoodsReceipts(
    filters: {
      search?: string;
      supplierId?: string;
      dateFrom?: string;
      dateTo?: string;
      limit?: number;
    } = {},
  ): Promise<PharmacyGoodsReceiptRegister> {
    return clientApi<PharmacyGoodsReceiptRegister>(
      `${ApiEndpoints.Pharmacy.GoodsReceipts}${buildQuery(filters, {
        defaultPagination: false,
      })}`,
      { cache: "no-store" },
    );
  },

  async getGoodsReceipt(id: string): Promise<PharmacyGoodsReceiptDetail> {
    return clientApi<PharmacyGoodsReceiptDetail>(
      `${ApiEndpoints.Pharmacy.GoodsReceipts}/${id}`,
      { cache: "no-store" },
    );
  },

  /**
   * Raise a debit note against a supplier (§2 purchase returns).
   *
   * Both of these existed on the server and neither had a screen: purchase
   * returns and credit notes could only be created through the API. The
   * registers, the supplier recovery report and the debit-note set-off on a
   * payment were all built against documents the product could not produce.
   */
  async createPurchaseReturn(payload: {
    supplierId: string;
    reason: string;
    supplierInvoiceNo?: string;
    items: Array<{ batchId: string; qty: number; unitPrice?: number }>;
    notes?: string;
  }): Promise<PharmacyPurchaseReturn> {
    return clientApi<PharmacyPurchaseReturn>(
      ApiEndpoints.Pharmacy.PurchaseReturns,
      { method: "POST", body: JSON.stringify(payload), cache: "no-store" },
    );
  },

  /**
   * Raise a credit note against a sale (§5 sale returns).
   *
   * `refundMethod` is deliberately optional and means what it says: naming one
   * records the money as handed back at the counter, leaving it out records a
   * note that is still owed — which is what puts it on Refunds due.
   */
  async createCreditNote(payload: {
    saleId: string;
    reason?: string;
    items: Array<{ saleItemId: string; qty: number }>;
    refundMethod?: string;
    notes?: string;
  }): Promise<{
    id: string;
    noteNumber: string;
    totalAmount: number;
    refundedAmount: number;
  }> {
    return clientApi<{
      id: string;
      noteNumber: string;
      totalAmount: number;
      refundedAmount: number;
    }>(ApiEndpoints.Pharmacy.CreditNotes, {
      method: "POST",
      body: JSON.stringify(payload),
      cache: "no-store",
    });
  },

  async listPurchaseReturns(
    filters: { supplierId?: string; status?: string } = {},
  ): Promise<PharmacyPurchaseReturn[]> {
    return clientApi<PharmacyPurchaseReturn[]>(
      `${ApiEndpoints.Pharmacy.PurchaseReturns}${buildQuery(filters, {
        defaultPagination: false,
      })}`,
      { cache: "no-store" },
    );
  },

  async settlePurchaseReturn(
    id: string,
    payload: { status: string; notes?: string },
  ): Promise<PharmacyPurchaseReturn> {
    return clientApi<PharmacyPurchaseReturn>(
      ApiEndpoints.Pharmacy.PurchaseReturnSettle(id),
      { method: "POST", body: JSON.stringify(payload) },
    );
  },

  // ── §5.5 Open vials ──────────────────────────────────────────────────────

  async listOpenVials(
    filters: {
      medicineId?: string;
      batchId?: string;
      includeClosed?: boolean;
    } = {},
  ): Promise<PharmacyOpenVial[]> {
    return clientApi<PharmacyOpenVial[]>(
      `${ApiEndpoints.Pharmacy.Vials}${buildQuery(filters, {
        defaultPagination: false,
      })}`,
      { cache: "no-store" },
    );
  },

  async discardVial(
    id: string,
    payload: { reason: string; notes?: string },
  ): Promise<PharmacyOpenVial> {
    return clientApi<PharmacyOpenVial>(ApiEndpoints.Pharmacy.VialDiscard(id), {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  async sweepExpiredVials(): Promise<{ discarded: number }> {
    return clientApi<{ discarded: number }>(
      ApiEndpoints.Pharmacy.VialSweepExpired,
      { method: "POST", body: JSON.stringify({}) },
    );
  },

  // ── §5.3 Refills ─────────────────────────────────────────────────────────

  async getRefillWorklist(
    filters: {
      remindDaysBefore?: number;
      asOf?: string;
      branchId?: string;
    } = {},
  ): Promise<PharmacyRefillWorklist> {
    return clientApi<PharmacyRefillWorklist>(
      `${ApiEndpoints.Pharmacy.RefillWorklist}${buildQuery(filters, {
        defaultPagination: false,
      })}`,
      { cache: "no-store" },
    );
  },

  // ── §3.1 Reorder ─────────────────────────────────────────────────────────

  async getReorderSuggestions(
    filters: {
      windowDays?: number;
      leadTimeDays?: number;
      coverDays?: number;
      /** Off by default in the API, and `groups` comes back empty without it. */
      groupBySupplier?: boolean;
    } = {},
  ): Promise<PharmacyReorderSuggestions> {
    return clientApi<PharmacyReorderSuggestions>(
      `${ApiEndpoints.Pharmacy.ReorderSuggestions}${buildQuery(filters, {
        defaultPagination: false,
      })}`,
      { cache: "no-store" },
    );
  },

  async createPurchaseOrdersFromSuggestions(payload: {
    medicineIds?: string[];
    orderDate?: string;
    coverDays?: number;
    notes?: string;
  }): Promise<unknown> {
    return clientApi<unknown>(
      ApiEndpoints.Pharmacy.PurchaseOrdersFromSuggestions,
      { method: "POST", body: JSON.stringify(payload) },
    );
  },

  // ── §5.2 Substitution ────────────────────────────────────────────────────

  async listSubstitutions(
    filters: { prescribedMedicineId?: string; includeInactive?: boolean } = {},
  ): Promise<PharmacySubstitution[]> {
    return clientApi<PharmacySubstitution[]>(
      `${ApiEndpoints.Pharmacy.Substitutions}${buildQuery(filters, {
        defaultPagination: false,
      })}`,
      { cache: "no-store" },
    );
  },

  async listSubstituteOptions(
    prescribedMedicineId: string,
  ): Promise<PharmacySubstituteOption[]> {
    return clientApi<PharmacySubstituteOption[]>(
      `${ApiEndpoints.Pharmacy.SubstituteOptions}${buildQuery(
        { prescribedMedicineId },
        { defaultPagination: false },
      )}`,
      { cache: "no-store" },
    );
  },

  async createSubstitution(payload: {
    prescribedMedicineId: string;
    substituteMedicineId: string;
    isBidirectional?: boolean;
    notes?: string;
  }): Promise<PharmacySubstitution> {
    return clientApi<PharmacySubstitution>(
      ApiEndpoints.Pharmacy.Substitutions,
      { method: "POST", body: JSON.stringify(payload) },
    );
  },

  async withdrawSubstitution(id: string): Promise<PharmacySubstitution> {
    return clientApi<PharmacySubstitution>(
      ApiEndpoints.Pharmacy.SubstitutionById(id),
      { method: "DELETE" },
    );
  },

  // ── §7.2 Stock reservations and payment links ────────────────────────────

  async listStockReservations(
    filters: {
      status?: PharmacyReservationStatus;
      patientId?: string;
      branchId?: string;
      pharmacyId?: string;
    } = {},
  ): Promise<PharmacyStockReservation[]> {
    return clientApi<PharmacyStockReservation[]>(
      `${ApiEndpoints.Pharmacy.Reservations}${buildQuery(filters, {
        defaultPagination: false,
      })}`,
      { cache: "no-store" },
    );
  },

  async createStockReservation(payload: {
    patientId?: string;
    customerName?: string;
    customerMobile?: string;
    branchId?: string;
    pharmacyId?: string;
    reorderRequestId?: string;
    holdForHours?: number;
    notes?: string;
    items: Array<{ medicineId: string; qty: number; batchId?: string }>;
  }): Promise<PharmacyStockReservation> {
    return clientApi<PharmacyStockReservation>(
      ApiEndpoints.Pharmacy.Reservations,
      { method: "POST", body: JSON.stringify(payload) },
    );
  },

  async createReservationPaymentLink(
    id: string,
  ): Promise<PharmacyStockReservation> {
    return clientApi<PharmacyStockReservation>(
      ApiEndpoints.Pharmacy.ReservationPaymentLink(id),
      { method: "POST" },
    );
  },

  async markReservationPaid(
    id: string,
    reference?: string,
  ): Promise<PharmacyStockReservation> {
    return clientApi<PharmacyStockReservation>(
      ApiEndpoints.Pharmacy.ReservationPaid(id),
      { method: "POST", body: JSON.stringify({ reference }) },
    );
  },

  async collectStockReservation(
    id: string,
    payload: {
      paymentMethod: "Cash" | "Card" | "UPI";
      paidAmount?: number;
      branchId?: string;
      pharmacyId?: string;
      notes?: string;
    },
  ): Promise<PharmacyPosSale> {
    return clientApi<PharmacyPosSale>(
      ApiEndpoints.Pharmacy.ReservationCollect(id),
      { method: "POST", body: JSON.stringify(payload) },
    );
  },

  async releaseStockReservation(
    id: string,
    reason: string,
  ): Promise<PharmacyStockReservation> {
    return clientApi<PharmacyStockReservation>(
      ApiEndpoints.Pharmacy.ReservationRelease(id),
      { method: "POST", body: JSON.stringify({ reason }) },
    );
  },

  // ── §7.4 Advance balance and package entitlements ────────────────────────

  async getWalletStatement(
    patientId: string,
  ): Promise<PharmacyWalletStatement> {
    return clientApi<PharmacyWalletStatement>(
      ApiEndpoints.Pharmacy.Wallet(patientId),
      { cache: "no-store" },
    );
  },

  async topUpWallet(
    patientId: string,
    payload: { amount: number; note?: string; reference?: string },
  ): Promise<PharmacyWalletEntry> {
    return clientApi<PharmacyWalletEntry>(
      ApiEndpoints.Pharmacy.WalletTopUp(patientId),
      { method: "POST", body: JSON.stringify(payload) },
    );
  },

  async listPackageEntitlements(
    patientId: string,
  ): Promise<PharmacyPackageEntitlement[]> {
    return clientApi<PharmacyPackageEntitlement[]>(
      ApiEndpoints.Pharmacy.PackageEntitlements(patientId),
      { cache: "no-store" },
    );
  },

  async addPackageEntitlement(payload: {
    patientPackageId: string;
    medicineId: string;
    includedQty: number;
    notes?: string;
  }): Promise<PharmacyPackageEntitlement> {
    return clientApi<PharmacyPackageEntitlement>(
      ApiEndpoints.Pharmacy.PackageEntitlementCreate,
      { method: "POST", body: JSON.stringify(payload) },
    );
  },

  // ── §12 Compliance ───────────────────────────────────────────────────────

  async listH1Register(
    filters: {
      dateFrom?: string;
      dateTo?: string;
      medicineId?: string;
    } = {},
  ): Promise<PharmacyH1Entry[]> {
    return clientApi<PharmacyH1Entry[]>(
      `${ApiEndpoints.Pharmacy.H1Register}${buildQuery(filters, {
        defaultPagination: false,
      })}`,
      { cache: "no-store" },
    );
  },

  async traceRecall(filters: {
    batchNo?: string;
    batchId?: string;
  }): Promise<PharmacyRecallTrace> {
    return clientApi<PharmacyRecallTrace>(
      `${ApiEndpoints.Pharmacy.RecallTrace}${buildQuery(filters, {
        defaultPagination: false,
      })}`,
      { cache: "no-store" },
    );
  },

  /**
   * §12's one-click recall notice.
   *
   * Reports the unreachable individually rather than a bare count: a recall
   * where four of nine patients got nothing is not a success, and the caller
   * needs the names to telephone.
   */
  async notifyRecall(payload: {
    batchNo?: string;
    batchId?: string;
  }): Promise<PharmacyRecallNotifyResult> {
    return clientApi<PharmacyRecallNotifyResult>(
      ApiEndpoints.Pharmacy.RecallNotify,
      { method: "POST", body: JSON.stringify(payload) },
    );
  },

  // ── §9 Tally ledger map ──────────────────────────────────────────────────

  async getTallyLedgerMap(): Promise<PharmacyTallyLedgerMap> {
    return clientApi<PharmacyTallyLedgerMap>(
      ApiEndpoints.Pharmacy.TallyLedgerMap,
      { cache: "no-store" },
    );
  },

  async updateTallyLedgerMap(
    payload: PharmacyTallyLedgerMap,
  ): Promise<PharmacyTallyLedgerMap> {
    return clientApi<PharmacyTallyLedgerMap>(
      ApiEndpoints.Pharmacy.TallyLedgerMap,
      { method: "PUT", body: JSON.stringify(payload) },
    );
  },

  // ── §10 Reports the screen did not reach ─────────────────────────────────

  async buildStockValuation(
    filters: { basis?: string } = {},
  ): Promise<PharmacyValuationReport> {
    return clientApi<PharmacyValuationReport>(
      `${ApiEndpoints.Pharmacy.StockValuation}${buildQuery(filters, {
        defaultPagination: false,
      })}`,
      { cache: "no-store" },
    );
  },

  async buildMovementReport(
    filters: { windowDays?: number } = {},
  ): Promise<PharmacyMovementReport> {
    return clientApi<PharmacyMovementReport>(
      `${ApiEndpoints.Pharmacy.MovementReport}${buildQuery(filters, {
        defaultPagination: false,
      })}`,
      { cache: "no-store" },
    );
  },

  async buildGrnRegisterReport(
    filters: {
      dateFrom?: string;
      dateTo?: string;
      supplierId?: string;
      warehouseId?: string;
    } = {},
  ): Promise<PharmacyGrnRegisterReport> {
    return clientApi<PharmacyGrnRegisterReport>(
      `${ApiEndpoints.Pharmacy.GrnRegisterReport}${buildQuery(filters, {
        defaultPagination: false,
      })}`,
      { cache: "no-store" },
    );
  },

  async buildSupplierRecoveryReport(
    filters: { dateFrom?: string; dateTo?: string } = {},
  ): Promise<PharmacySupplierRecoveryReport> {
    return clientApi<PharmacySupplierRecoveryReport>(
      `${ApiEndpoints.Pharmacy.SupplierRecoveryReport}${buildQuery(filters, {
        defaultPagination: false,
      })}`,
      { cache: "no-store" },
    );
  },

  async buildAuditTrailReport(
    filters: {
      dateFrom?: string;
      dateTo?: string;
      entityType?: string;
      limit?: number;
    } = {},
  ): Promise<PharmacyAuditTrailReport> {
    return clientApi<PharmacyAuditTrailReport>(
      `${ApiEndpoints.Pharmacy.AuditTrailReport}${buildQuery(filters, {
        defaultPagination: false,
      })}`,
      { cache: "no-store" },
    );
  },

  async buildOpsKpiReport(
    filters: { dateFrom?: string; dateTo?: string; branchId?: string } = {},
  ): Promise<PharmacyOpsKpiReport> {
    return clientApi<PharmacyOpsKpiReport>(
      `${ApiEndpoints.Pharmacy.OpsKpiReport}${buildQuery(filters, {
        defaultPagination: false,
      })}`,
      { cache: "no-store" },
    );
  },

  async buildPatientCreditReport(
    filters: { asOf?: string; branchId?: string; minOutstanding?: number } = {},
  ): Promise<PharmacyPatientCreditReport> {
    return clientApi<PharmacyPatientCreditReport>(
      `${ApiEndpoints.Pharmacy.PatientCreditReport}${buildQuery(filters, {
        defaultPagination: false,
      })}`,
      { cache: "no-store" },
    );
  },

  async listExportBatches(
    filters: { kind?: PharmacyExportKind; limit?: number } = {},
  ): Promise<PharmacyExportLogEntry[]> {
    return clientApi<PharmacyExportLogEntry[]>(
      `${ApiEndpoints.Pharmacy.ExportLog}${buildQuery(filters, {
        defaultPagination: false,
      })}`,
      { cache: "no-store" },
    );
  },

  async recordExportBatch(payload: {
    kind: PharmacyExportKind;
    format: PharmacyExportFormat;
    dateFrom: string;
    dateTo: string;
    branchId?: string;
    mode?: string;
    voucherCount: number;
    totalValue?: number;
    content: string;
  }): Promise<PharmacyExportRecordResult> {
    return clientApi<PharmacyExportRecordResult>(
      ApiEndpoints.Pharmacy.ExportLog,
      { method: "POST", body: JSON.stringify(payload) },
    );
  },

  async buildDayEndReport(
    filters: { date?: string; branchId?: string; pharmacyId?: string } = {},
  ): Promise<PharmacyDayEndReport> {
    return clientApi<PharmacyDayEndReport>(
      `${ApiEndpoints.Pharmacy.DayEndReport}${buildQuery(filters, {
        defaultPagination: false,
      })}`,
      { cache: "no-store" },
    );
  },

  async listInTransitTransfers(
    filters: { destinationPharmacyId?: string; sourcePharmacyId?: string } = {},
  ): Promise<PharmacyInTransitTransfer[]> {
    return clientApi<PharmacyInTransitTransfer[]>(
      `${ApiEndpoints.Pharmacy.TransfersInTransit}${buildQuery(filters, {
        defaultPagination: false,
      })}`,
      { cache: "no-store" },
    );
  },

  async receiveStockTransfer(
    id: string,
    payload: { receivedQty: number; discrepancyNote?: string },
  ): Promise<PharmacyInTransitTransfer> {
    return clientApi<PharmacyInTransitTransfer>(
      ApiEndpoints.Pharmacy.TransferReceive(id),
      { method: "POST", body: JSON.stringify(payload) },
    );
  },

  async cancelStockTransfer(
    id: string,
    reason: string,
  ): Promise<PharmacyInTransitTransfer> {
    return clientApi<PharmacyInTransitTransfer>(
      ApiEndpoints.Pharmacy.TransferCancel(id),
      { method: "POST", body: JSON.stringify({ reason }) },
    );
  },

  async listMessageTemplates(): Promise<PharmacyMessageTemplate[]> {
    return clientApi<PharmacyMessageTemplate[]>(
      ApiEndpoints.Pharmacy.MessageTemplates,
      { cache: "no-store" },
    );
  },

  async saveMessageTemplate(payload: {
    templateKey: PharmacyTemplateKey;
    language: PharmacyTemplateLanguage;
    title: string;
    body: string;
    isActive?: boolean;
  }): Promise<unknown> {
    return clientApi<unknown>(ApiEndpoints.Pharmacy.MessageTemplates, {
      method: "PUT",
      body: JSON.stringify(payload),
    });
  },

  async listDiscountApprovers(
    discountPercent: number,
  ): Promise<PharmacyDiscountApprover[]> {
    return clientApi<PharmacyDiscountApprover[]>(
      `${ApiEndpoints.Pharmacy.DiscountApprovers}${buildQuery(
        { discountPercent },
        { defaultPagination: false },
      )}`,
      { cache: "no-store" },
    );
  },

  async getApprovalPinStatus(): Promise<PharmacyApprovalPinStatus> {
    return clientApi<PharmacyApprovalPinStatus>(
      ApiEndpoints.Pharmacy.DiscountApprovalPin,
      { cache: "no-store" },
    );
  },

  async setApprovalPin(pin: string): Promise<{ setAt: string }> {
    return clientApi<{ setAt: string }>(
      ApiEndpoints.Pharmacy.DiscountApprovalPin,
      { method: "POST", body: JSON.stringify({ pin }) },
    );
  },
};

/**
 * The pharmacy queue's push channel (§5.1).
 *
 * The queue itself always worked; what it was not was real time. The POS
 * polled, so "the prescription is with the pharmacy" was true somewhere
 * between now and the next refresh — and on a counter with the patient
 * already walking over from the consulting room, that gap is the feature.
 *
 * Same shape as the support-ticket socket that already exists rather than a
 * second pattern. Cookies carry the session on same-origin, so no token has to
 * be put in a URL that ends up in a proxy log.
 */
export type PharmacyQueueEvent =
  | { type: "prescription.queued"; consultationId: string | null }
  | { type: "prescription.dispensed"; consultationId: string | null }
  | { type: "refill.confirmed"; reorderRequestId: string | null };

export function createPharmacyQueueSocket(): WebSocket {
  const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
  return new WebSocket(
    `${protocol}//${window.location.host}/ws/pharmacy-queue`,
  );
}
