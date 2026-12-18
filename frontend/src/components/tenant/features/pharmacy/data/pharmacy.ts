/* eslint-disable @typescript-eslint/ban-ts-comment */
// @ts-nocheck
// ── Medicine Categories ──
export const medicineCategories = [
  "Tablet", "Capsule", "Syrup", "Injection", "Ointment", "Drops", "Inhaler", "Powder", "Gel", "Cream", "Suspension", "Suppository",
];

export const scheduleTypes = ["H", "H1", "X", "G", "OTC"];

// ── Suppliers ──
export interface Supplier {
  id: string;
  name: string;
  contactPerson: string;
  phone: string;
  email: string;
  address: string;
  gstin: string;
  drugLicense: string;
  status: "Active" | "Inactive";
  rating: number;
  totalOrders: number;
  lastOrderDate: string;
  paymentTerms: string;
  createdDate: string;
}

export const suppliersData: Supplier[] = [
  { id: "SUP-001", name: "MedPharma Distributors", contactPerson: "Rajesh Kumar", phone: "+91 98765 11111", email: "rajesh@medpharma.in", address: "42, Industrial Area, Bengaluru 560058", gstin: "29AABCM1234D1Z1", drugLicense: "KA/BNG/20-A/2022/1234", status: "Active", rating: 4.5, totalOrders: 145, lastOrderDate: "2026-03-10", paymentTerms: "Net 30", createdDate: "2024-01-15" },
  { id: "SUP-002", name: "LifeCare Pharma Ltd", contactPerson: "Sunita Devi", phone: "+91 98765 22222", email: "sunita@lifecare.in", address: "78, Pharma City, Hyderabad 500072", gstin: "36AABCL5678E1Z2", drugLicense: "TS/HYD/20-B/2023/5678", status: "Active", rating: 4.2, totalOrders: 98, lastOrderDate: "2026-03-08", paymentTerms: "Net 15", createdDate: "2024-03-20" },
  { id: "SUP-003", name: "Apollo Medical Supplies", contactPerson: "Vikram Patel", phone: "+91 98765 33333", email: "vikram@apollomed.in", address: "15, Health Hub, Mumbai 400001", gstin: "27AABCA9012F1Z3", drugLicense: "MH/MUM/21-A/2023/9012", status: "Active", rating: 4.8, totalOrders: 210, lastOrderDate: "2026-03-12", paymentTerms: "Net 45", createdDate: "2023-11-01" },
  { id: "SUP-004", name: "GreenCross Healthcare", contactPerson: "Meena Sharma", phone: "+91 98765 44444", email: "meena@greencross.in", address: "33, Medical Lane, Chennai 600032", gstin: "33AABCG3456H1Z4", drugLicense: "TN/CHN/20-C/2024/3456", status: "Inactive", rating: 3.8, totalOrders: 45, lastOrderDate: "2025-12-20", paymentTerms: "Net 30", createdDate: "2024-06-10" },
  { id: "SUP-005", name: "PharmaDirect India", contactPerson: "Anand Rao", phone: "+91 98765 55555", email: "anand@pharmadirect.in", address: "99, MG Road, Pune 411001", gstin: "27AABCP7890J1Z5", drugLicense: "MH/PUN/21-B/2024/7890", status: "Active", rating: 4.0, totalOrders: 72, lastOrderDate: "2026-03-05", paymentTerms: "Net 30", createdDate: "2024-08-15" },
];

// ── Medicines ──
export interface Medicine {
  id: string;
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
  mrp: number;
  purchasePrice: number;
  sellingPrice: number;
  gstPercent: number;
  stockQty: number;
  minStockLevel: number;
  maxStockLevel: number;
  reorderLevel: number;
  expiryDate: string;
  mfgDate: string;
  rackLocation: string;
  supplierId: string;
  supplierName: string;
  status: "In Stock" | "Low Stock" | "Out of Stock" | "Expired" | "Near Expiry";
  isActive: boolean;
  createdDate: string;
  lastRestocked: string;
  barcode: string;
  prescriptionRequired: boolean;
  storageCondition: string;
  sideEffects: string;
  contraindications: string;
}

const computeStatus = (qty: number, minLevel: number, expiry: string): Medicine["status"] => {
  const expiryDate = new Date(expiry);
  const today = new Date("2026-03-13");
  const diffDays = (expiryDate.getTime() - today.getTime()) / (1000 * 60 * 60 * 24);
  if (diffDays <= 0) return "Expired";
  if (diffDays <= 90) return "Near Expiry";
  if (qty <= 0) return "Out of Stock";
  if (qty <= minLevel) return "Low Stock";
  return "In Stock";
};

export const medicinesData: Medicine[] = [
  {
    id: "MED-001", name: "Paracetamol 500mg", genericName: "Paracetamol", category: "Tablet", manufacturer: "Cipla Ltd", batchNo: "CP-2026-A1001",
    hsnCode: "3004", schedule: "OTC", composition: "Paracetamol 500mg", strength: "500mg", packSize: "10 tablets/strip",
    mrp: 35, purchasePrice: 18, sellingPrice: 32, gstPercent: 12, stockQty: 450, minStockLevel: 100, maxStockLevel: 1000, reorderLevel: 150,
    expiryDate: "2027-06-30", mfgDate: "2025-06-15", rackLocation: "A1-S3", supplierId: "SUP-001", supplierName: "MedPharma Distributors",
    status: "In Stock", isActive: true, createdDate: "2025-01-10", lastRestocked: "2026-03-01", barcode: "8901234567001",
    prescriptionRequired: false, storageCondition: "Store below 30°C", sideEffects: "Rare: nausea, allergic reactions", contraindications: "Liver disease, alcohol dependence"
  },
  {
    id: "MED-002", name: "Amoxicillin 250mg", genericName: "Amoxicillin", category: "Capsule", manufacturer: "Sun Pharma", batchNo: "SP-2026-B2002",
    hsnCode: "3004", schedule: "H", composition: "Amoxicillin Trihydrate 250mg", strength: "250mg", packSize: "10 capsules/strip",
    mrp: 120, purchasePrice: 65, sellingPrice: 110, gstPercent: 12, stockQty: 85, minStockLevel: 50, maxStockLevel: 500, reorderLevel: 80,
    expiryDate: "2027-03-31", mfgDate: "2025-03-10", rackLocation: "A2-S1", supplierId: "SUP-002", supplierName: "LifeCare Pharma Ltd",
    status: "Low Stock", isActive: true, createdDate: "2025-02-20", lastRestocked: "2026-02-15", barcode: "8901234567002",
    prescriptionRequired: true, storageCondition: "Store below 25°C, protect from moisture", sideEffects: "Diarrhea, nausea, skin rash", contraindications: "Penicillin allergy"
  },
  {
    id: "MED-003", name: "Omeprazole 20mg", genericName: "Omeprazole", category: "Capsule", manufacturer: "Dr. Reddy's", batchNo: "DR-2026-C3003",
    hsnCode: "3004", schedule: "H", composition: "Omeprazole 20mg", strength: "20mg", packSize: "15 capsules/strip",
    mrp: 95, purchasePrice: 48, sellingPrice: 88, gstPercent: 12, stockQty: 220, minStockLevel: 80, maxStockLevel: 600, reorderLevel: 120,
    expiryDate: "2027-09-30", mfgDate: "2025-09-01", rackLocation: "A2-S3", supplierId: "SUP-003", supplierName: "Apollo Medical Supplies",
    status: "In Stock", isActive: true, createdDate: "2025-03-05", lastRestocked: "2026-03-10", barcode: "8901234567003",
    prescriptionRequired: true, storageCondition: "Store below 25°C", sideEffects: "Headache, diarrhea, abdominal pain", contraindications: "Hypersensitivity to PPIs"
  },
  {
    id: "MED-004", name: "Cetirizine 10mg", genericName: "Cetirizine", category: "Tablet", manufacturer: "Cipla Ltd", batchNo: "CP-2026-D4004",
    hsnCode: "3004", schedule: "OTC", composition: "Cetirizine Hydrochloride 10mg", strength: "10mg", packSize: "10 tablets/strip",
    mrp: 45, purchasePrice: 22, sellingPrice: 40, gstPercent: 12, stockQty: 380, minStockLevel: 100, maxStockLevel: 800, reorderLevel: 150,
    expiryDate: "2027-12-31", mfgDate: "2025-12-01", rackLocation: "A1-S4", supplierId: "SUP-001", supplierName: "MedPharma Distributors",
    status: "In Stock", isActive: true, createdDate: "2025-01-15", lastRestocked: "2026-02-28", barcode: "8901234567004",
    prescriptionRequired: false, storageCondition: "Store below 30°C", sideEffects: "Drowsiness, dry mouth", contraindications: "Severe renal impairment"
  },
  {
    id: "MED-005", name: "Metformin 500mg", genericName: "Metformin", category: "Tablet", manufacturer: "USV Pvt Ltd", batchNo: "USV-2026-E5005",
    hsnCode: "3004", schedule: "H", composition: "Metformin Hydrochloride 500mg", strength: "500mg", packSize: "10 tablets/strip",
    mrp: 55, purchasePrice: 28, sellingPrice: 50, gstPercent: 12, stockQty: 0, minStockLevel: 100, maxStockLevel: 800, reorderLevel: 150,
    expiryDate: "2027-08-31", mfgDate: "2025-08-10", rackLocation: "B1-S2", supplierId: "SUP-005", supplierName: "PharmaDirect India",
    status: "Out of Stock", isActive: true, createdDate: "2025-04-01", lastRestocked: "2026-01-15", barcode: "8901234567005",
    prescriptionRequired: true, storageCondition: "Store below 25°C, protect from light", sideEffects: "GI disturbances, metallic taste", contraindications: "Renal impairment, diabetic ketoacidosis"
  },
  {
    id: "MED-006", name: "Azithromycin 500mg", genericName: "Azithromycin", category: "Tablet", manufacturer: "Zydus Cadila", batchNo: "ZC-2026-F6006",
    hsnCode: "3004", schedule: "H1", composition: "Azithromycin Dihydrate 500mg", strength: "500mg", packSize: "3 tablets/strip",
    mrp: 180, purchasePrice: 95, sellingPrice: 165, gstPercent: 12, stockQty: 60, minStockLevel: 30, maxStockLevel: 300, reorderLevel: 50,
    expiryDate: "2027-04-30", mfgDate: "2025-04-15", rackLocation: "A3-S1", supplierId: "SUP-002", supplierName: "LifeCare Pharma Ltd",
    status: "In Stock", isActive: true, createdDate: "2025-05-10", lastRestocked: "2026-03-05", barcode: "8901234567006",
    prescriptionRequired: true, storageCondition: "Store below 30°C", sideEffects: "Nausea, vomiting, diarrhea", contraindications: "Hepatic dysfunction, QT prolongation"
  },
  {
    id: "MED-007", name: "Amlodipine 5mg", genericName: "Amlodipine", category: "Tablet", manufacturer: "Lupin Ltd", batchNo: "LUP-2026-G7007",
    hsnCode: "3004", schedule: "H", composition: "Amlodipine Besylate 5mg", strength: "5mg", packSize: "10 tablets/strip",
    mrp: 65, purchasePrice: 32, sellingPrice: 58, gstPercent: 12, stockQty: 195, minStockLevel: 80, maxStockLevel: 500, reorderLevel: 100,
    expiryDate: "2027-11-30", mfgDate: "2025-11-01", rackLocation: "B1-S4", supplierId: "SUP-003", supplierName: "Apollo Medical Supplies",
    status: "In Stock", isActive: true, createdDate: "2025-06-20", lastRestocked: "2026-02-20", barcode: "8901234567007",
    prescriptionRequired: true, storageCondition: "Store below 30°C, protect from light", sideEffects: "Edema, headache, flushing", contraindications: "Severe aortic stenosis"
  },
  {
    id: "MED-008", name: "Cough Syrup (Dextromethorphan)", genericName: "Dextromethorphan", category: "Syrup", manufacturer: "Mankind Pharma", batchNo: "MK-2026-H8008",
    hsnCode: "3004", schedule: "OTC", composition: "Dextromethorphan HBr 10mg/5ml", strength: "10mg/5ml", packSize: "100ml bottle",
    mrp: 85, purchasePrice: 42, sellingPrice: 78, gstPercent: 12, stockQty: 35, minStockLevel: 40, maxStockLevel: 200, reorderLevel: 50,
    expiryDate: "2026-06-15", mfgDate: "2024-06-15", rackLocation: "C1-S2", supplierId: "SUP-001", supplierName: "MedPharma Distributors",
    status: "Near Expiry", isActive: true, createdDate: "2025-07-01", lastRestocked: "2025-12-10", barcode: "8901234567008",
    prescriptionRequired: false, storageCondition: "Store below 25°C, do not refrigerate", sideEffects: "Drowsiness, dizziness", contraindications: "MAO inhibitors, chronic cough"
  },
  {
    id: "MED-009", name: "Diclofenac Gel 1%", genericName: "Diclofenac", category: "Gel", manufacturer: "Novartis India", batchNo: "NV-2025-I9009",
    hsnCode: "3004", schedule: "OTC", composition: "Diclofenac Diethylamine 1.16%", strength: "1%", packSize: "30g tube",
    mrp: 110, purchasePrice: 55, sellingPrice: 100, gstPercent: 12, stockQty: 72, minStockLevel: 30, maxStockLevel: 200, reorderLevel: 40,
    expiryDate: "2026-04-10", mfgDate: "2024-04-10", rackLocation: "C2-S1", supplierId: "SUP-005", supplierName: "PharmaDirect India",
    status: "Near Expiry", isActive: true, createdDate: "2025-08-15", lastRestocked: "2025-11-20", barcode: "8901234567009",
    prescriptionRequired: false, storageCondition: "Store below 30°C", sideEffects: "Skin irritation, rash", contraindications: "Open wounds, aspirin allergy"
  },
  {
    id: "MED-010", name: "Insulin Glargine 100IU/ml", genericName: "Insulin Glargine", category: "Injection", manufacturer: "Sanofi India", batchNo: "SN-2026-J1010",
    hsnCode: "3004", schedule: "H", composition: "Insulin Glargine 100 IU/ml", strength: "100IU/ml", packSize: "3ml cartridge",
    mrp: 1450, purchasePrice: 980, sellingPrice: 1380, gstPercent: 5, stockQty: 18, minStockLevel: 10, maxStockLevel: 100, reorderLevel: 15,
    expiryDate: "2027-01-31", mfgDate: "2025-01-15", rackLocation: "FRIDGE-1", supplierId: "SUP-003", supplierName: "Apollo Medical Supplies",
    status: "In Stock", isActive: true, createdDate: "2025-09-01", lastRestocked: "2026-03-01", barcode: "8901234567010",
    prescriptionRequired: true, storageCondition: "Refrigerate 2-8°C, do not freeze", sideEffects: "Hypoglycemia, injection site reactions", contraindications: "Hypoglycemia episodes"
  },
  {
    id: "MED-011", name: "Pantoprazole 40mg", genericName: "Pantoprazole", category: "Tablet", manufacturer: "Alkem Labs", batchNo: "AL-2026-K1111",
    hsnCode: "3004", schedule: "H", composition: "Pantoprazole Sodium 40mg", strength: "40mg", packSize: "15 tablets/strip",
    mrp: 135, purchasePrice: 68, sellingPrice: 125, gstPercent: 12, stockQty: 160, minStockLevel: 60, maxStockLevel: 400, reorderLevel: 90,
    expiryDate: "2027-10-31", mfgDate: "2025-10-01", rackLocation: "A2-S4", supplierId: "SUP-002", supplierName: "LifeCare Pharma Ltd",
    status: "In Stock", isActive: true, createdDate: "2025-10-10", lastRestocked: "2026-03-08", barcode: "8901234567011",
    prescriptionRequired: true, storageCondition: "Store below 25°C, protect from moisture", sideEffects: "Headache, flatulence", contraindications: "Known hypersensitivity"
  },
  {
    id: "MED-012", name: "Salbutamol Inhaler", genericName: "Salbutamol", category: "Inhaler", manufacturer: "Cipla Ltd", batchNo: "CP-2025-L1212",
    hsnCode: "3004", schedule: "H", composition: "Salbutamol Sulphate 100mcg/puff", strength: "100mcg", packSize: "200 doses MDI",
    mrp: 195, purchasePrice: 105, sellingPrice: 180, gstPercent: 12, stockQty: 22, minStockLevel: 15, maxStockLevel: 100, reorderLevel: 20,
    expiryDate: "2026-03-20", mfgDate: "2024-03-20", rackLocation: "C1-S4", supplierId: "SUP-001", supplierName: "MedPharma Distributors",
    status: "Near Expiry", isActive: true, createdDate: "2025-11-01", lastRestocked: "2025-10-15", barcode: "8901234567012",
    prescriptionRequired: true, storageCondition: "Store below 30°C, do not puncture", sideEffects: "Tremor, palpitations, headache", contraindications: "None absolute; caution in cardiac disease"
  },
  {
    id: "MED-013", name: "Ciprofloxacin Eye Drops", genericName: "Ciprofloxacin", category: "Drops", manufacturer: "Alcon India", batchNo: "ALC-2026-M1313",
    hsnCode: "3004", schedule: "H", composition: "Ciprofloxacin Hydrochloride 0.3%", strength: "0.3%", packSize: "5ml bottle",
    mrp: 75, purchasePrice: 38, sellingPrice: 68, gstPercent: 12, stockQty: 48, minStockLevel: 20, maxStockLevel: 150, reorderLevel: 30,
    expiryDate: "2027-05-31", mfgDate: "2025-05-10", rackLocation: "C2-S3", supplierId: "SUP-003", supplierName: "Apollo Medical Supplies",
    status: "In Stock", isActive: true, createdDate: "2025-12-01", lastRestocked: "2026-02-25", barcode: "8901234567013",
    prescriptionRequired: true, storageCondition: "Store below 25°C, discard 28 days after opening", sideEffects: "Burning sensation, tearing", contraindications: "Contact lens wear during use"
  },
  {
    id: "MED-014", name: "Ibuprofen 400mg", genericName: "Ibuprofen", category: "Tablet", manufacturer: "Abbott India", batchNo: "AB-2025-N1414",
    hsnCode: "3004", schedule: "OTC", composition: "Ibuprofen 400mg", strength: "400mg", packSize: "10 tablets/strip",
    mrp: 42, purchasePrice: 20, sellingPrice: 38, gstPercent: 12, stockQty: 0, minStockLevel: 100, maxStockLevel: 800, reorderLevel: 150,
    expiryDate: "2026-02-28", mfgDate: "2024-02-15", rackLocation: "A1-S2", supplierId: "SUP-005", supplierName: "PharmaDirect India",
    status: "Expired", isActive: false, createdDate: "2025-01-20", lastRestocked: "2025-08-10", barcode: "8901234567014",
    prescriptionRequired: false, storageCondition: "Store below 30°C", sideEffects: "GI bleeding, headache", contraindications: "Peptic ulcer, aspirin allergy, renal failure"
  },
  {
    id: "MED-015", name: "Atorvastatin 10mg", genericName: "Atorvastatin", category: "Tablet", manufacturer: "Ranbaxy Labs", batchNo: "RB-2026-O1515",
    hsnCode: "3004", schedule: "H", composition: "Atorvastatin Calcium 10mg", strength: "10mg", packSize: "10 tablets/strip",
    mrp: 80, purchasePrice: 40, sellingPrice: 72, gstPercent: 12, stockQty: 290, minStockLevel: 80, maxStockLevel: 600, reorderLevel: 120,
    expiryDate: "2028-02-28", mfgDate: "2026-02-01", rackLocation: "B2-S1", supplierId: "SUP-002", supplierName: "LifeCare Pharma Ltd",
    status: "In Stock", isActive: true, createdDate: "2026-02-10", lastRestocked: "2026-03-10", barcode: "8901234567015",
    prescriptionRequired: true, storageCondition: "Store below 30°C", sideEffects: "Muscle pain, liver enzyme elevation", contraindications: "Active liver disease, pregnancy"
  },
  {
    id: "MED-016", name: "Losartan 50mg", genericName: "Losartan", category: "Tablet", manufacturer: "Torrent Pharma", batchNo: "TP-2026-P1616",
    hsnCode: "3004", schedule: "H", composition: "Losartan Potassium 50mg", strength: "50mg", packSize: "10 tablets/strip",
    mrp: 90, purchasePrice: 45, sellingPrice: 82, gstPercent: 12, stockQty: 145, minStockLevel: 60, maxStockLevel: 400, reorderLevel: 80,
    expiryDate: "2027-07-31", mfgDate: "2025-07-01", rackLocation: "B1-S3", supplierId: "SUP-001", supplierName: "MedPharma Distributors",
    status: "In Stock", isActive: true, createdDate: "2025-08-01", lastRestocked: "2026-03-02", barcode: "8901234567016",
    prescriptionRequired: true, storageCondition: "Store below 30°C", sideEffects: "Dizziness, hyperkalemia", contraindications: "Pregnancy, bilateral renal artery stenosis"
  },
];

// ── Purchase Orders ──
export interface PurchaseOrderItem {
  medicineId: string;
  medicineName: string;
  qty: number;
  unitPrice: number;
  amount: number;
}

export interface PurchaseOrder {
  id: string;
  supplierId: string;
  supplierName: string;
  orderDate: string;
  expectedDelivery: string;
  receivedDate: string | null;
  status: "Draft" | "Ordered" | "Partially Received" | "Received" | "Cancelled";
  items: PurchaseOrderItem[];
  subtotal: number;
  gstAmount: number;
  totalAmount: number;
  notes: string;
  createdBy: string;
}

export const purchaseOrdersData: PurchaseOrder[] = [
  {
    id: "PO-001", supplierId: "SUP-001", supplierName: "MedPharma Distributors", orderDate: "2026-03-01", expectedDelivery: "2026-03-05", receivedDate: "2026-03-04",
    status: "Received",
    items: [
      { medicineId: "MED-001", medicineName: "Paracetamol 500mg", qty: 200, unitPrice: 18, amount: 3600 },
      { medicineId: "MED-004", medicineName: "Cetirizine 10mg", qty: 150, unitPrice: 22, amount: 3300 },
      { medicineId: "MED-016", medicineName: "Losartan 50mg", qty: 100, unitPrice: 45, amount: 4500 },
    ],
    subtotal: 11400, gstAmount: 1368, totalAmount: 12768, notes: "Regular monthly stock refill", createdBy: "Admin"
  },
  {
    id: "PO-002", supplierId: "SUP-003", supplierName: "Apollo Medical Supplies", orderDate: "2026-03-08", expectedDelivery: "2026-03-12", receivedDate: "2026-03-11",
    status: "Received",
    items: [
      { medicineId: "MED-007", medicineName: "Amlodipine 5mg", qty: 80, unitPrice: 32, amount: 2560 },
      { medicineId: "MED-010", medicineName: "Insulin Glargine 100IU/ml", qty: 10, unitPrice: 980, amount: 9800 },
      { medicineId: "MED-013", medicineName: "Ciprofloxacin Eye Drops", qty: 30, unitPrice: 38, amount: 1140 },
    ],
    subtotal: 13500, gstAmount: 1620, totalAmount: 15120, notes: "Priority — insulin stock running low", createdBy: "Admin"
  },
  {
    id: "PO-003", supplierId: "SUP-002", supplierName: "LifeCare Pharma Ltd", orderDate: "2026-03-10", expectedDelivery: "2026-03-15", receivedDate: null,
    status: "Ordered",
    items: [
      { medicineId: "MED-002", medicineName: "Amoxicillin 250mg", qty: 200, unitPrice: 65, amount: 13000 },
      { medicineId: "MED-006", medicineName: "Azithromycin 500mg", qty: 100, unitPrice: 95, amount: 9500 },
      { medicineId: "MED-011", medicineName: "Pantoprazole 40mg", qty: 150, unitPrice: 68, amount: 10200 },
    ],
    subtotal: 32700, gstAmount: 3924, totalAmount: 36624, notes: "Antibiotics restock — seasonal demand", createdBy: "Pharmacist"
  },
  {
    id: "PO-004", supplierId: "SUP-005", supplierName: "PharmaDirect India", orderDate: "2026-03-12", expectedDelivery: "2026-03-18", receivedDate: null,
    status: "Draft",
    items: [
      { medicineId: "MED-005", medicineName: "Metformin 500mg", qty: 300, unitPrice: 28, amount: 8400 },
      { medicineId: "MED-009", medicineName: "Diclofenac Gel 1%", qty: 50, unitPrice: 55, amount: 2750 },
    ],
    subtotal: 11150, gstAmount: 1338, totalAmount: 12488, notes: "Metformin out of stock — urgent", createdBy: "Admin"
  },
  {
    id: "PO-005", supplierId: "SUP-001", supplierName: "MedPharma Distributors", orderDate: "2026-02-15", expectedDelivery: "2026-02-20", receivedDate: null,
    status: "Cancelled",
    items: [
      { medicineId: "MED-008", medicineName: "Cough Syrup (Dextromethorphan)", qty: 50, unitPrice: 42, amount: 2100 },
    ],
    subtotal: 2100, gstAmount: 252, totalAmount: 2352, notes: "Cancelled — found better pricing", createdBy: "Pharmacist"
  },
];

// ── Stock Transactions ──
export interface StockTransaction {
  id: string;
  medicineId: string;
  medicineName: string;
  type: "Stock In" | "Stock Out" | "Adjustment" | "Dispensed" | "Returned" | "Expired Removal";
  qty: number;
  previousQty: number;
  newQty: number;
  batchNo: string;
  referenceId: string;
  referenceType: "Purchase Order" | "Prescription" | "Manual" | "Audit" | "Return";
  performedBy: string;
  date: string;
  notes: string;
}

export const stockTransactionsData: StockTransaction[] = [
  { id: "STX-001", medicineId: "MED-001", medicineName: "Paracetamol 500mg", type: "Stock In", qty: 200, previousQty: 250, newQty: 450, batchNo: "CP-2026-A1001", referenceId: "PO-001", referenceType: "Purchase Order", performedBy: "Admin", date: "2026-03-04", notes: "PO-001 received" },
  { id: "STX-002", medicineId: "MED-004", medicineName: "Cetirizine 10mg", type: "Stock In", qty: 150, previousQty: 230, newQty: 380, batchNo: "CP-2026-D4004", referenceId: "PO-001", referenceType: "Purchase Order", performedBy: "Admin", date: "2026-03-04", notes: "PO-001 received" },
  { id: "STX-003", medicineId: "MED-001", medicineName: "Paracetamol 500mg", type: "Dispensed", qty: 10, previousQty: 460, newQty: 450, batchNo: "CP-2026-A1001", referenceId: "RX-2026-0342", referenceType: "Prescription", performedBy: "Pharmacist", date: "2026-03-05", notes: "Dispensed for PAT-001 (Rahul Sharma)" },
  { id: "STX-004", medicineId: "MED-002", medicineName: "Amoxicillin 250mg", type: "Dispensed", qty: 15, previousQty: 100, newQty: 85, batchNo: "SP-2026-B2002", referenceId: "RX-2026-0345", referenceType: "Prescription", performedBy: "Pharmacist", date: "2026-03-06", notes: "Dispensed for PAT-003 (Ananya Reddy)" },
  { id: "STX-005", medicineId: "MED-010", medicineName: "Insulin Glargine 100IU/ml", type: "Stock In", qty: 10, previousQty: 8, newQty: 18, batchNo: "SN-2026-J1010", referenceId: "PO-002", referenceType: "Purchase Order", performedBy: "Admin", date: "2026-03-11", notes: "PO-002 received — cold chain verified" },
  { id: "STX-006", medicineId: "MED-014", medicineName: "Ibuprofen 400mg", type: "Expired Removal", qty: 45, previousQty: 45, newQty: 0, batchNo: "AB-2025-N1414", referenceId: "AUDIT-2026-03", referenceType: "Audit", performedBy: "Admin", date: "2026-03-01", notes: "Expired batch removed — destroyed per SOP" },
  { id: "STX-007", medicineId: "MED-005", medicineName: "Metformin 500mg", type: "Dispensed", qty: 30, previousQty: 30, newQty: 0, batchNo: "USV-2026-E5005", referenceId: "RX-2026-0350", referenceType: "Prescription", performedBy: "Pharmacist", date: "2026-03-08", notes: "Last stock dispensed for PAT-009" },
  { id: "STX-008", medicineId: "MED-015", medicineName: "Atorvastatin 10mg", type: "Stock In", qty: 200, previousQty: 90, newQty: 290, batchNo: "RB-2026-O1515", referenceId: "PO-002", referenceType: "Purchase Order", performedBy: "Admin", date: "2026-03-10", notes: "New batch received" },
  { id: "STX-009", medicineId: "MED-003", medicineName: "Omeprazole 20mg", type: "Dispensed", qty: 15, previousQty: 235, newQty: 220, batchNo: "DR-2026-C3003", referenceId: "RX-2026-0355", referenceType: "Prescription", performedBy: "Pharmacist", date: "2026-03-11", notes: "Dispensed for PAT-005" },
  { id: "STX-010", medicineId: "MED-007", medicineName: "Amlodipine 5mg", type: "Stock In", qty: 80, previousQty: 115, newQty: 195, batchNo: "LUP-2026-G7007", referenceId: "PO-002", referenceType: "Purchase Order", performedBy: "Admin", date: "2026-03-11", notes: "PO-002 received" },
  { id: "STX-011", medicineId: "MED-006", medicineName: "Azithromycin 500mg", type: "Dispensed", qty: 3, previousQty: 63, newQty: 60, batchNo: "ZC-2026-F6006", referenceId: "RX-2026-0360", referenceType: "Prescription", performedBy: "Pharmacist", date: "2026-03-12", notes: "3-day course for PAT-002" },
  { id: "STX-012", medicineId: "MED-008", medicineName: "Cough Syrup (Dextromethorphan)", type: "Returned", qty: 5, previousQty: 30, newQty: 35, batchNo: "MK-2026-H8008", referenceId: "RET-001", referenceType: "Return", performedBy: "Pharmacist", date: "2026-03-12", notes: "Patient returned unopened bottles" },
];

