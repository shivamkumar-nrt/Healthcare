/* eslint-disable @typescript-eslint/ban-ts-comment */
// @ts-nocheck
// ── Lab & Diagnostics Module Data ──

// ── Test Categories ──
export const testCategories = [
  "Hematology", "Biochemistry", "Microbiology", "Immunology", "Pathology",
  "Radiology", "Cardiology", "Endocrinology", "Urology", "Serology",
];

export const sampleTypes = [
  "Blood", "Urine", "Stool", "Sputum", "Swab", "Tissue", "CSF", "Synovial Fluid", "Serum", "Plasma",
];

// ── Test Catalog ──
export interface TestParameter {
  name: string;
  unit: string;
  refRangeMale: string;
  refRangeFemale: string;
}

export interface LabTest {
  id: string;
  name: string;
  shortName: string;
  category: string;
  department: string;
  sampleType: string;
  sampleVolume: string;
  containerType: string;
  price: number;
  cost: number;
  tatHours: number; // turnaround time in hours
  parameters: TestParameter[];
  instructions: string;
  isActive: boolean;
  isPanel: boolean; // panel = group of tests
  panelTests?: string[]; // IDs of included tests if this is a panel
  createdDate: string;
  homeCollection: boolean;
  fastingRequired: boolean;
  reportFormat: "Numeric" | "Descriptive" | "Image";
}

export const labTestsData: LabTest[] = [
  {
    id: "TEST-001", name: "Complete Blood Count", shortName: "CBC", category: "Hematology", department: "Hematology",
    sampleType: "Blood", sampleVolume: "3 mL", containerType: "EDTA Tube (Purple)",
    price: 450, cost: 120, tatHours: 4,
    parameters: [
      { name: "Hemoglobin", unit: "g/dL", refRangeMale: "13.0-17.0", refRangeFemale: "12.0-15.5" },
      { name: "RBC Count", unit: "million/µL", refRangeMale: "4.5-5.5", refRangeFemale: "4.0-5.0" },
      { name: "WBC Count", unit: "/µL", refRangeMale: "4000-11000", refRangeFemale: "4000-11000" },
      { name: "Platelet Count", unit: "/µL", refRangeMale: "150000-400000", refRangeFemale: "150000-400000" },
      { name: "Hematocrit", unit: "%", refRangeMale: "38.3-48.6", refRangeFemale: "35.5-44.9" },
      { name: "MCV", unit: "fL", refRangeMale: "80-100", refRangeFemale: "80-100" },
      { name: "MCH", unit: "pg", refRangeMale: "27-33", refRangeFemale: "27-33" },
      { name: "MCHC", unit: "g/dL", refRangeMale: "32-36", refRangeFemale: "32-36" },
    ],
    instructions: "No special preparation required. Fasting not needed.",
    isActive: true, isPanel: false, createdDate: "2024-01-10", homeCollection: true, fastingRequired: false, reportFormat: "Numeric",
  },
  {
    id: "TEST-002", name: "Lipid Profile", shortName: "LIPID", category: "Biochemistry", department: "Biochemistry",
    sampleType: "Blood", sampleVolume: "3 mL", containerType: "Gel Tube (Yellow)",
    price: 650, cost: 180, tatHours: 6,
    parameters: [
      { name: "Total Cholesterol", unit: "mg/dL", refRangeMale: "<200", refRangeFemale: "<200" },
      { name: "HDL Cholesterol", unit: "mg/dL", refRangeMale: ">40", refRangeFemale: ">50" },
      { name: "LDL Cholesterol", unit: "mg/dL", refRangeMale: "<100", refRangeFemale: "<100" },
      { name: "Triglycerides", unit: "mg/dL", refRangeMale: "<150", refRangeFemale: "<150" },
      { name: "VLDL", unit: "mg/dL", refRangeMale: "5-40", refRangeFemale: "5-40" },
      { name: "TC/HDL Ratio", unit: "ratio", refRangeMale: "<5.0", refRangeFemale: "<4.5" },
    ],
    instructions: "12-hour fasting required. Only water allowed.",
    isActive: true, isPanel: false, createdDate: "2024-01-10", homeCollection: true, fastingRequired: true, reportFormat: "Numeric",
  },
  {
    id: "TEST-003", name: "Liver Function Test", shortName: "LFT", category: "Biochemistry", department: "Biochemistry",
    sampleType: "Blood", sampleVolume: "3 mL", containerType: "Gel Tube (Yellow)",
    price: 750, cost: 200, tatHours: 6,
    parameters: [
      { name: "Total Bilirubin", unit: "mg/dL", refRangeMale: "0.1-1.2", refRangeFemale: "0.1-1.2" },
      { name: "Direct Bilirubin", unit: "mg/dL", refRangeMale: "0.0-0.3", refRangeFemale: "0.0-0.3" },
      { name: "SGPT (ALT)", unit: "U/L", refRangeMale: "7-56", refRangeFemale: "7-45" },
      { name: "SGOT (AST)", unit: "U/L", refRangeMale: "10-40", refRangeFemale: "9-32" },
      { name: "Alkaline Phosphatase", unit: "U/L", refRangeMale: "44-147", refRangeFemale: "44-147" },
      { name: "Total Protein", unit: "g/dL", refRangeMale: "6.0-8.3", refRangeFemale: "6.0-8.3" },
      { name: "Albumin", unit: "g/dL", refRangeMale: "3.5-5.5", refRangeFemale: "3.5-5.5" },
      { name: "Globulin", unit: "g/dL", refRangeMale: "2.0-3.5", refRangeFemale: "2.0-3.5" },
    ],
    instructions: "Fasting preferred but not mandatory.",
    isActive: true, isPanel: false, createdDate: "2024-01-10", homeCollection: true, fastingRequired: false, reportFormat: "Numeric",
  },
  {
    id: "TEST-004", name: "Kidney Function Test", shortName: "KFT", category: "Biochemistry", department: "Biochemistry",
    sampleType: "Blood", sampleVolume: "3 mL", containerType: "Gel Tube (Yellow)",
    price: 600, cost: 160, tatHours: 6,
    parameters: [
      { name: "Blood Urea", unit: "mg/dL", refRangeMale: "7-20", refRangeFemale: "7-20" },
      { name: "Serum Creatinine", unit: "mg/dL", refRangeMale: "0.7-1.3", refRangeFemale: "0.6-1.1" },
      { name: "Uric Acid", unit: "mg/dL", refRangeMale: "3.4-7.0", refRangeFemale: "2.4-6.0" },
      { name: "BUN", unit: "mg/dL", refRangeMale: "6-24", refRangeFemale: "6-24" },
      { name: "eGFR", unit: "mL/min", refRangeMale: ">90", refRangeFemale: ">90" },
      { name: "Sodium", unit: "mEq/L", refRangeMale: "136-145", refRangeFemale: "136-145" },
      { name: "Potassium", unit: "mEq/L", refRangeMale: "3.5-5.0", refRangeFemale: "3.5-5.0" },
    ],
    instructions: "No special preparation required.",
    isActive: true, isPanel: false, createdDate: "2024-01-15", homeCollection: true, fastingRequired: false, reportFormat: "Numeric",
  },
  {
    id: "TEST-005", name: "Thyroid Profile", shortName: "THYROID", category: "Endocrinology", department: "Biochemistry",
    sampleType: "Blood", sampleVolume: "3 mL", containerType: "Gel Tube (Yellow)",
    price: 800, cost: 250, tatHours: 8,
    parameters: [
      { name: "T3 (Triiodothyronine)", unit: "ng/dL", refRangeMale: "80-200", refRangeFemale: "80-200" },
      { name: "T4 (Thyroxine)", unit: "µg/dL", refRangeMale: "5.1-14.1", refRangeFemale: "5.1-14.1" },
      { name: "TSH", unit: "µIU/mL", refRangeMale: "0.4-4.0", refRangeFemale: "0.4-4.0" },
    ],
    instructions: "No fasting required. Collect early morning sample for best accuracy.",
    isActive: true, isPanel: false, createdDate: "2024-02-01", homeCollection: true, fastingRequired: false, reportFormat: "Numeric",
  },
  {
    id: "TEST-006", name: "Blood Sugar Fasting", shortName: "BSF", category: "Biochemistry", department: "Biochemistry",
    sampleType: "Blood", sampleVolume: "2 mL", containerType: "Fluoride Tube (Grey)",
    price: 120, cost: 30, tatHours: 2,
    parameters: [
      { name: "Blood Sugar (Fasting)", unit: "mg/dL", refRangeMale: "70-100", refRangeFemale: "70-100" },
    ],
    instructions: "Minimum 8-hour fasting required. Water allowed.",
    isActive: true, isPanel: false, createdDate: "2024-01-10", homeCollection: true, fastingRequired: true, reportFormat: "Numeric",
  },
  {
    id: "TEST-007", name: "HbA1c", shortName: "HBA1C", category: "Biochemistry", department: "Biochemistry",
    sampleType: "Blood", sampleVolume: "2 mL", containerType: "EDTA Tube (Purple)",
    price: 500, cost: 150, tatHours: 6,
    parameters: [
      { name: "Glycated Hemoglobin (HbA1c)", unit: "%", refRangeMale: "4.0-5.6", refRangeFemale: "4.0-5.6" },
      { name: "Estimated Average Glucose", unit: "mg/dL", refRangeMale: "68-117", refRangeFemale: "68-117" },
    ],
    instructions: "No fasting required.",
    isActive: true, isPanel: false, createdDate: "2024-01-10", homeCollection: true, fastingRequired: false, reportFormat: "Numeric",
  },
  {
    id: "TEST-008", name: "Urine Routine & Microscopy", shortName: "URM", category: "Microbiology", department: "Microbiology",
    sampleType: "Urine", sampleVolume: "15 mL", containerType: "Sterile Urine Container",
    price: 200, cost: 50, tatHours: 3,
    parameters: [
      { name: "Color", unit: "", refRangeMale: "Pale Yellow", refRangeFemale: "Pale Yellow" },
      { name: "Appearance", unit: "", refRangeMale: "Clear", refRangeFemale: "Clear" },
      { name: "pH", unit: "", refRangeMale: "4.6-8.0", refRangeFemale: "4.6-8.0" },
      { name: "Specific Gravity", unit: "", refRangeMale: "1.005-1.030", refRangeFemale: "1.005-1.030" },
      { name: "Protein", unit: "", refRangeMale: "Nil", refRangeFemale: "Nil" },
      { name: "Sugar", unit: "", refRangeMale: "Nil", refRangeFemale: "Nil" },
      { name: "RBC", unit: "/HPF", refRangeMale: "0-2", refRangeFemale: "0-2" },
      { name: "Pus Cells", unit: "/HPF", refRangeMale: "0-5", refRangeFemale: "0-5" },
    ],
    instructions: "Collect mid-stream clean-catch specimen.",
    isActive: true, isPanel: false, createdDate: "2024-01-10", homeCollection: false, fastingRequired: false, reportFormat: "Numeric",
  },
  {
    id: "TEST-009", name: "ESR", shortName: "ESR", category: "Hematology", department: "Hematology",
    sampleType: "Blood", sampleVolume: "2 mL", containerType: "Citrate Tube (Blue)",
    price: 150, cost: 40, tatHours: 2,
    parameters: [
      { name: "ESR (Westergren)", unit: "mm/hr", refRangeMale: "0-15", refRangeFemale: "0-20" },
    ],
    instructions: "No special preparation.",
    isActive: true, isPanel: false, createdDate: "2024-01-15", homeCollection: true, fastingRequired: false, reportFormat: "Numeric",
  },
  {
    id: "TEST-010", name: "CRP (C-Reactive Protein)", shortName: "CRP", category: "Immunology", department: "Immunology",
    sampleType: "Blood", sampleVolume: "2 mL", containerType: "Gel Tube (Yellow)",
    price: 550, cost: 170, tatHours: 4,
    parameters: [
      { name: "CRP Quantitative", unit: "mg/L", refRangeMale: "<6.0", refRangeFemale: "<6.0" },
    ],
    instructions: "No special preparation.",
    isActive: true, isPanel: false, createdDate: "2024-02-01", homeCollection: true, fastingRequired: false, reportFormat: "Numeric",
  },
  {
    id: "TEST-011", name: "Comprehensive Health Panel", shortName: "CHP", category: "Biochemistry", department: "Biochemistry",
    sampleType: "Blood", sampleVolume: "5 mL", containerType: "Multiple",
    price: 2500, cost: 700, tatHours: 24,
    parameters: [],
    instructions: "12-hour fasting required. Includes CBC, LFT, KFT, Lipid Profile, Thyroid, BSF, HbA1c, URM.",
    isActive: true, isPanel: true, panelTests: ["TEST-001", "TEST-002", "TEST-003", "TEST-004", "TEST-005", "TEST-006", "TEST-007", "TEST-008"],
    createdDate: "2024-03-01", homeCollection: true, fastingRequired: true, reportFormat: "Numeric",
  },
  {
    id: "TEST-012", name: "Diabetes Panel", shortName: "DIAB", category: "Endocrinology", department: "Biochemistry",
    sampleType: "Blood", sampleVolume: "3 mL", containerType: "Multiple",
    price: 1200, cost: 350, tatHours: 8,
    parameters: [],
    instructions: "12-hour fasting required.",
    isActive: true, isPanel: true, panelTests: ["TEST-006", "TEST-007", "TEST-004"],
    createdDate: "2024-03-01", homeCollection: true, fastingRequired: true, reportFormat: "Numeric",
  },
  {
    id: "TEST-013", name: "Vitamin D (25-OH)", shortName: "VITD", category: "Biochemistry", department: "Biochemistry",
    sampleType: "Blood", sampleVolume: "2 mL", containerType: "Gel Tube (Yellow)",
    price: 900, cost: 300, tatHours: 24,
    parameters: [
      { name: "Vitamin D (25-Hydroxy)", unit: "ng/mL", refRangeMale: "30-100", refRangeFemale: "30-100" },
    ],
    instructions: "No fasting required.",
    isActive: true, isPanel: false, createdDate: "2024-04-01", homeCollection: true, fastingRequired: false, reportFormat: "Numeric",
  },
  {
    id: "TEST-014", name: "Vitamin B12", shortName: "B12", category: "Biochemistry", department: "Biochemistry",
    sampleType: "Blood", sampleVolume: "2 mL", containerType: "Gel Tube (Yellow)",
    price: 750, cost: 250, tatHours: 24,
    parameters: [
      { name: "Vitamin B12", unit: "pg/mL", refRangeMale: "200-900", refRangeFemale: "200-900" },
    ],
    instructions: "No fasting required.",
    isActive: true, isPanel: false, createdDate: "2024-04-01", homeCollection: true, fastingRequired: false, reportFormat: "Numeric",
  },
  {
    id: "TEST-015", name: "Iron Studies", shortName: "IRON", category: "Hematology", department: "Biochemistry",
    sampleType: "Blood", sampleVolume: "3 mL", containerType: "Gel Tube (Yellow)",
    price: 850, cost: 280, tatHours: 8,
    parameters: [
      { name: "Serum Iron", unit: "µg/dL", refRangeMale: "65-175", refRangeFemale: "50-170" },
      { name: "TIBC", unit: "µg/dL", refRangeMale: "250-400", refRangeFemale: "250-400" },
      { name: "Ferritin", unit: "ng/mL", refRangeMale: "20-250", refRangeFemale: "10-120" },
      { name: "Transferrin Saturation", unit: "%", refRangeMale: "20-50", refRangeFemale: "15-50" },
    ],
    instructions: "12-hour fasting preferred. Morning sample recommended.",
    isActive: true, isPanel: false, createdDate: "2024-05-01", homeCollection: true, fastingRequired: true, reportFormat: "Numeric",
  },
  {
    id: "TEST-016", name: "Chest X-Ray PA", shortName: "CXR", category: "Radiology", department: "Radiology",
    sampleType: "Tissue", sampleVolume: "N/A", containerType: "N/A",
    price: 400, cost: 100, tatHours: 2,
    parameters: [
      { name: "Impression", unit: "", refRangeMale: "Normal", refRangeFemale: "Normal" },
    ],
    instructions: "Remove metallic ornaments. Inform if pregnant.",
    isActive: true, isPanel: false, createdDate: "2024-01-10", homeCollection: false, fastingRequired: false, reportFormat: "Descriptive",
  },
  {
    id: "TEST-017", name: "ECG (12 Lead)", shortName: "ECG", category: "Cardiology", department: "Cardiology",
    sampleType: "Tissue", sampleVolume: "N/A", containerType: "N/A",
    price: 350, cost: 80, tatHours: 1,
    parameters: [
      { name: "Heart Rate", unit: "bpm", refRangeMale: "60-100", refRangeFemale: "60-100" },
      { name: "Rhythm", unit: "", refRangeMale: "Normal Sinus", refRangeFemale: "Normal Sinus" },
      { name: "Impression", unit: "", refRangeMale: "Normal", refRangeFemale: "Normal" },
    ],
    instructions: "Relax for 10 minutes before test. Avoid caffeine.",
    isActive: true, isPanel: false, createdDate: "2024-01-10", homeCollection: false, fastingRequired: false, reportFormat: "Descriptive",
  },
  {
    id: "TEST-018", name: "Blood Group & Rh Factor", shortName: "BG", category: "Hematology", department: "Hematology",
    sampleType: "Blood", sampleVolume: "2 mL", containerType: "EDTA Tube (Purple)",
    price: 200, cost: 50, tatHours: 1,
    parameters: [
      { name: "ABO Group", unit: "", refRangeMale: "A/B/AB/O", refRangeFemale: "A/B/AB/O" },
      { name: "Rh Factor", unit: "", refRangeMale: "Positive/Negative", refRangeFemale: "Positive/Negative" },
    ],
    instructions: "No special preparation.",
    isActive: true, isPanel: false, createdDate: "2024-01-10", homeCollection: false, fastingRequired: false, reportFormat: "Numeric",
  },
];

// ── Lab Orders ──
export type LabOrderStatus = "Pending" | "Sample Collected" | "Processing" | "Completed" | "Delivered" | "Cancelled";
export type LabOrderPriority = "Routine" | "Urgent" | "STAT";

export interface LabOrderTest {
  testId: string;
  testName: string;
  shortName: string;
  price: number;
  status: LabOrderStatus;
  results?: { paramName: string; value: string; unit: string; refRange: string; flag: "Normal" | "High" | "Low" | "Critical" }[];
}

export interface LabOrder {
  id: string;
  patientId: string;
  patientName: string;
  patientAge: number;
  patientGender: "Male" | "Female";
  doctorId: string;
  doctorName: string;
  consultationId: string | null;
  orderDate: string;
  sampleCollectedDate: string | null;
  completedDate: string | null;
  deliveredDate: string | null;
  status: LabOrderStatus;
  priority: LabOrderPriority;
  tests: LabOrderTest[];
  sampleId: string | null;
  collectedBy: string | null;
  subtotal: number;
  discount: number;
  totalAmount: number;
  paymentStatus: "Paid" | "Pending" | "Partial";
  notes: string;
  clinicalNotes: string;
}

export const labOrdersData: LabOrder[] = [
  {
    id: "LAB-001", patientId: "PAT-001", patientName: "Rahul Sharma", patientAge: 35, patientGender: "Male",
    doctorId: "DOC-001", doctorName: "Dr. Priya Mehta", consultationId: "CON-001",
    orderDate: "2026-03-13", sampleCollectedDate: "2026-03-13", completedDate: null, deliveredDate: null,
    status: "Processing", priority: "Routine",
    tests: [
      {
        testId: "TEST-001", testName: "Complete Blood Count", shortName: "CBC", price: 450, status: "Processing",
      },
      {
        testId: "TEST-002", testName: "Lipid Profile", shortName: "LIPID", price: 650, status: "Processing",
      },
    ],
    sampleId: "SMP-20260313-001", collectedBy: "Lab Tech Anita",
    subtotal: 1100, discount: 0, totalAmount: 1100, paymentStatus: "Paid",
    notes: "", clinicalNotes: "Annual health checkup. Patient on statin therapy.",
  },
  {
    id: "LAB-002", patientId: "PAT-003", patientName: "Anjali Verma", patientAge: 28, patientGender: "Female",
    doctorId: "DOC-002", doctorName: "Dr. Rajesh Kumar", consultationId: "CON-003",
    orderDate: "2026-03-13", sampleCollectedDate: null, completedDate: null, deliveredDate: null,
    status: "Pending", priority: "Urgent",
    tests: [
      { testId: "TEST-001", testName: "Complete Blood Count", shortName: "CBC", price: 450, status: "Pending" },
      { testId: "TEST-005", testName: "Thyroid Profile", shortName: "THYROID", price: 800, status: "Pending" },
      { testId: "TEST-015", testName: "Iron Studies", shortName: "IRON", price: 850, status: "Pending" },
    ],
    sampleId: null, collectedBy: null,
    subtotal: 2100, discount: 100, totalAmount: 2000, paymentStatus: "Pending",
    notes: "Patient is anemic. Priority testing required.", clinicalNotes: "H/O fatigue, pallor, hair loss for 3 months.",
  },
  {
    id: "LAB-003", patientId: "PAT-005", patientName: "Suresh Patel", patientAge: 55, patientGender: "Male",
    doctorId: "DOC-001", doctorName: "Dr. Priya Mehta", consultationId: "CON-005",
    orderDate: "2026-03-12", sampleCollectedDate: "2026-03-12", completedDate: "2026-03-12", deliveredDate: "2026-03-12",
    status: "Delivered", priority: "Routine",
    tests: [
      {
        testId: "TEST-006", testName: "Blood Sugar Fasting", shortName: "BSF", price: 120, status: "Delivered",
        results: [
          { paramName: "Blood Sugar (Fasting)", value: "142", unit: "mg/dL", refRange: "70-100", flag: "High" },
        ],
      },
      {
        testId: "TEST-007", testName: "HbA1c", shortName: "HBA1C", price: 500, status: "Delivered",
        results: [
          { paramName: "Glycated Hemoglobin (HbA1c)", value: "7.8", unit: "%", refRange: "4.0-5.6", flag: "High" },
          { paramName: "Estimated Average Glucose", value: "177", unit: "mg/dL", refRange: "68-117", flag: "High" },
        ],
      },
      {
        testId: "TEST-004", testName: "Kidney Function Test", shortName: "KFT", price: 600, status: "Delivered",
        results: [
          { paramName: "Blood Urea", value: "18", unit: "mg/dL", refRange: "7-20", flag: "Normal" },
          { paramName: "Serum Creatinine", value: "1.1", unit: "mg/dL", refRange: "0.7-1.3", flag: "Normal" },
          { paramName: "Uric Acid", value: "5.2", unit: "mg/dL", refRange: "3.4-7.0", flag: "Normal" },
          { paramName: "BUN", value: "15", unit: "mg/dL", refRange: "6-24", flag: "Normal" },
          { paramName: "eGFR", value: "85", unit: "mL/min", refRange: ">90", flag: "Low" },
          { paramName: "Sodium", value: "140", unit: "mEq/L", refRange: "136-145", flag: "Normal" },
          { paramName: "Potassium", value: "4.2", unit: "mEq/L", refRange: "3.5-5.0", flag: "Normal" },
        ],
      },
    ],
    sampleId: "SMP-20260312-003", collectedBy: "Lab Tech Anita",
    subtotal: 1220, discount: 0, totalAmount: 1220, paymentStatus: "Paid",
    notes: "Diabetic follow-up — 3 monthly tests", clinicalNotes: "Known diabetic on Metformin 1000mg BD. Follow-up for sugar control.",
  },
  {
    id: "LAB-004", patientId: "PAT-002", patientName: "Priya Singh", patientAge: 42, patientGender: "Female",
    doctorId: "DOC-003", doctorName: "Dr. Anil Gupta", consultationId: null,
    orderDate: "2026-03-12", sampleCollectedDate: "2026-03-12", completedDate: "2026-03-13", deliveredDate: null,
    status: "Completed", priority: "Routine",
    tests: [
      {
        testId: "TEST-005", testName: "Thyroid Profile", shortName: "THYROID", price: 800, status: "Completed",
        results: [
          { paramName: "T3 (Triiodothyronine)", value: "95", unit: "ng/dL", refRange: "80-200", flag: "Normal" },
          { paramName: "T4 (Thyroxine)", value: "7.2", unit: "µg/dL", refRange: "5.1-14.1", flag: "Normal" },
          { paramName: "TSH", value: "6.8", unit: "µIU/mL", refRange: "0.4-4.0", flag: "High" },
        ],
      },
      {
        testId: "TEST-013", testName: "Vitamin D (25-OH)", shortName: "VITD", price: 900, status: "Completed",
        results: [
          { paramName: "Vitamin D (25-Hydroxy)", value: "18", unit: "ng/mL", refRange: "30-100", flag: "Low" },
        ],
      },
    ],
    sampleId: "SMP-20260312-004", collectedBy: "Lab Tech Ravi",
    subtotal: 1700, discount: 200, totalAmount: 1500, paymentStatus: "Paid",
    notes: "", clinicalNotes: "Walk-in patient. Complaints of fatigue and weight gain.",
  },
  {
    id: "LAB-005", patientId: "PAT-006", patientName: "Kavita Reddy", patientAge: 31, patientGender: "Female",
    doctorId: "DOC-001", doctorName: "Dr. Priya Mehta", consultationId: "CON-006",
    orderDate: "2026-03-11", sampleCollectedDate: "2026-03-11", completedDate: "2026-03-11", deliveredDate: "2026-03-12",
    status: "Delivered", priority: "Routine",
    tests: [
      {
        testId: "TEST-001", testName: "Complete Blood Count", shortName: "CBC", price: 450, status: "Delivered",
        results: [
          { paramName: "Hemoglobin", value: "11.8", unit: "g/dL", refRange: "12.0-15.5", flag: "Low" },
          { paramName: "RBC Count", value: "3.8", unit: "million/µL", refRange: "4.0-5.0", flag: "Low" },
          { paramName: "WBC Count", value: "7200", unit: "/µL", refRange: "4000-11000", flag: "Normal" },
          { paramName: "Platelet Count", value: "280000", unit: "/µL", refRange: "150000-400000", flag: "Normal" },
          { paramName: "Hematocrit", value: "34.5", unit: "%", refRange: "35.5-44.9", flag: "Low" },
          { paramName: "MCV", value: "72", unit: "fL", refRange: "80-100", flag: "Low" },
          { paramName: "MCH", value: "25", unit: "pg", refRange: "27-33", flag: "Low" },
          { paramName: "MCHC", value: "31", unit: "g/dL", refRange: "32-36", flag: "Low" },
        ],
      },
      {
        testId: "TEST-015", testName: "Iron Studies", shortName: "IRON", price: 850, status: "Delivered",
        results: [
          { paramName: "Serum Iron", value: "35", unit: "µg/dL", refRange: "50-170", flag: "Low" },
          { paramName: "TIBC", value: "420", unit: "µg/dL", refRange: "250-400", flag: "High" },
          { paramName: "Ferritin", value: "8", unit: "ng/mL", refRange: "10-120", flag: "Low" },
          { paramName: "Transferrin Saturation", value: "8", unit: "%", refRange: "15-50", flag: "Low" },
        ],
      },
    ],
    sampleId: "SMP-20260311-002", collectedBy: "Lab Tech Anita",
    subtotal: 1300, discount: 0, totalAmount: 1300, paymentStatus: "Paid",
    notes: "Iron deficiency anemia confirmed.", clinicalNotes: "Menorrhagia. Severe fatigue and breathlessness on exertion.",
  },
  {
    id: "LAB-006", patientId: "PAT-004", patientName: "Amit Deshmukh", patientAge: 48, patientGender: "Male",
    doctorId: "DOC-002", doctorName: "Dr. Rajesh Kumar", consultationId: "CON-008",
    orderDate: "2026-03-13", sampleCollectedDate: "2026-03-13", completedDate: null, deliveredDate: null,
    status: "Sample Collected", priority: "STAT",
    tests: [
      { testId: "TEST-001", testName: "Complete Blood Count", shortName: "CBC", price: 450, status: "Sample Collected" },
      { testId: "TEST-003", testName: "Liver Function Test", shortName: "LFT", price: 750, status: "Sample Collected" },
      { testId: "TEST-010", testName: "CRP (C-Reactive Protein)", shortName: "CRP", price: 550, status: "Sample Collected" },
    ],
    sampleId: "SMP-20260313-006", collectedBy: "Lab Tech Ravi",
    subtotal: 1750, discount: 0, totalAmount: 1750, paymentStatus: "Pending",
    notes: "STAT — suspected infection. Process immediately.", clinicalNotes: "H/O fever 5 days, jaundice, RUQ pain. R/O hepatitis.",
  },
  {
    id: "LAB-007", patientId: "PAT-007", patientName: "Meena Iyer", patientAge: 62, patientGender: "Female",
    doctorId: "DOC-001", doctorName: "Dr. Priya Mehta", consultationId: "CON-009",
    orderDate: "2026-03-10", sampleCollectedDate: "2026-03-10", completedDate: "2026-03-10", deliveredDate: "2026-03-11",
    status: "Delivered", priority: "Routine",
    tests: [
      {
        testId: "TEST-011", testName: "Comprehensive Health Panel", shortName: "CHP", price: 2500, status: "Delivered",
        results: [
          { paramName: "Hemoglobin", value: "12.5", unit: "g/dL", refRange: "12.0-15.5", flag: "Normal" },
          { paramName: "Total Cholesterol", value: "245", unit: "mg/dL", refRange: "<200", flag: "High" },
          { paramName: "LDL Cholesterol", value: "165", unit: "mg/dL", refRange: "<100", flag: "High" },
          { paramName: "HDL Cholesterol", value: "52", unit: "mg/dL", refRange: ">50", flag: "Normal" },
          { paramName: "TSH", value: "3.2", unit: "µIU/mL", refRange: "0.4-4.0", flag: "Normal" },
          { paramName: "Blood Sugar (Fasting)", value: "98", unit: "mg/dL", refRange: "70-100", flag: "Normal" },
          { paramName: "Serum Creatinine", value: "0.9", unit: "mg/dL", refRange: "0.6-1.1", flag: "Normal" },
        ],
      },
    ],
    sampleId: "SMP-20260310-001", collectedBy: "Lab Tech Anita",
    subtotal: 2500, discount: 500, totalAmount: 2000, paymentStatus: "Paid",
    notes: "Senior citizen package — annual checkup", clinicalNotes: "Post-menopausal, on calcium supplements. Family H/O CAD.",
  },
  {
    id: "LAB-008", patientId: "PAT-008", patientName: "Vikram Joshi", patientAge: 40, patientGender: "Male",
    doctorId: "DOC-003", doctorName: "Dr. Anil Gupta", consultationId: null,
    orderDate: "2026-03-13", sampleCollectedDate: null, completedDate: null, deliveredDate: null,
    status: "Pending", priority: "Routine",
    tests: [
      { testId: "TEST-017", testName: "ECG (12 Lead)", shortName: "ECG", price: 350, status: "Pending" },
      { testId: "TEST-016", testName: "Chest X-Ray PA", shortName: "CXR", price: 400, status: "Pending" },
    ],
    sampleId: null, collectedBy: null,
    subtotal: 750, discount: 0, totalAmount: 750, paymentStatus: "Pending",
    notes: "Pre-employment medical checkup.", clinicalNotes: "Routine health screening for new job.",
  },
  {
    id: "LAB-009", patientId: "PAT-009", patientName: "Deepa Nair", patientAge: 36, patientGender: "Female",
    doctorId: "DOC-002", doctorName: "Dr. Rajesh Kumar", consultationId: "CON-012",
    orderDate: "2026-03-09", sampleCollectedDate: "2026-03-09", completedDate: "2026-03-09", deliveredDate: "2026-03-10",
    status: "Delivered", priority: "Urgent",
    tests: [
      {
        testId: "TEST-008", testName: "Urine Routine & Microscopy", shortName: "URM", price: 200, status: "Delivered",
        results: [
          { paramName: "Color", value: "Dark Yellow", unit: "", refRange: "Pale Yellow", flag: "High" },
          { paramName: "Appearance", value: "Turbid", unit: "", refRange: "Clear", flag: "High" },
          { paramName: "pH", value: "6.5", unit: "", refRange: "4.6-8.0", flag: "Normal" },
          { paramName: "Protein", value: "Trace", unit: "", refRange: "Nil", flag: "High" },
          { paramName: "Pus Cells", value: "25-30", unit: "/HPF", refRange: "0-5", flag: "Critical" },
          { paramName: "RBC", value: "5-8", unit: "/HPF", refRange: "0-2", flag: "High" },
        ],
      },
    ],
    sampleId: "SMP-20260309-003", collectedBy: "Lab Tech Ravi",
    subtotal: 200, discount: 0, totalAmount: 200, paymentStatus: "Paid",
    notes: "UTI suspected — findings consistent.", clinicalNotes: "Dysuria, frequency, suprapubic pain for 2 days.",
  },
  {
    id: "LAB-010", patientId: "PAT-010", patientName: "Ravi Menon", patientAge: 50, patientGender: "Male",
    doctorId: "DOC-001", doctorName: "Dr. Priya Mehta", consultationId: "CON-015",
    orderDate: "2026-03-08", sampleCollectedDate: "2026-03-08", completedDate: "2026-03-08", deliveredDate: null,
    status: "Completed", priority: "Routine",
    tests: [
      {
        testId: "TEST-002", testName: "Lipid Profile", shortName: "LIPID", price: 650, status: "Completed",
        results: [
          { paramName: "Total Cholesterol", value: "220", unit: "mg/dL", refRange: "<200", flag: "High" },
          { paramName: "HDL Cholesterol", value: "38", unit: "mg/dL", refRange: ">40", flag: "Low" },
          { paramName: "LDL Cholesterol", value: "148", unit: "mg/dL", refRange: "<100", flag: "High" },
          { paramName: "Triglycerides", value: "180", unit: "mg/dL", refRange: "<150", flag: "High" },
          { paramName: "VLDL", value: "36", unit: "mg/dL", refRange: "5-40", flag: "Normal" },
          { paramName: "TC/HDL Ratio", value: "5.8", unit: "ratio", refRange: "<5.0", flag: "High" },
        ],
      },
      {
        testId: "TEST-009", testName: "ESR", shortName: "ESR", price: 150, status: "Completed",
        results: [
          { paramName: "ESR (Westergren)", value: "12", unit: "mm/hr", refRange: "0-15", flag: "Normal" },
        ],
      },
    ],
    sampleId: "SMP-20260308-002", collectedBy: "Lab Tech Anita",
    subtotal: 800, discount: 0, totalAmount: 800, paymentStatus: "Paid",
    notes: "", clinicalNotes: "Follow-up lipid profile. Non-compliant with statin.",
  },
];

// ── Sample Tracking ──
export type SampleStatus =
  | "Pending Collection"
  | "Collected"
  | "In Transit"
  | "Received at Lab"
  | "Processing"
  | "Completed"
  | "Rejected";

export interface SampleEvent {
  status: SampleStatus;
  timestamp: string;
  performedBy: string;
  notes?: string;
}

export interface Sample {
  id: string;
  labOrderId: string;
  patientName: string;
  patientId: string;
  patientAge: number;
  patientGender: "Male" | "Female";
  sampleType: string;
  containerType: string;
  barcode: string;
  collectionDate: string | null;
  collectedBy: string | null;
  collectionSite: "In-Clinic" | "Home Collection" | "External Lab";
  status: SampleStatus;
  priority: LabOrderPriority;
  testNames: string[];
  temperature: string;
  volume: string;
  rejectionReason: string | null;
  timeline: SampleEvent[];
}

export const samplesData: Sample[] = [
  {
    id: "SMP-20260313-001", labOrderId: "LAB-001", patientName: "Rahul Sharma", patientId: "PAT-001",
    patientAge: 35, patientGender: "Male",
    sampleType: "Blood", containerType: "EDTA Tube (Purple)", barcode: "BC-20260313-0001",
    collectionDate: "2026-03-13T08:30:00", collectedBy: "Lab Tech Anita", collectionSite: "In-Clinic",
    status: "Processing", priority: "Routine",
    testNames: ["Complete Blood Count", "Lipid Profile"],
    temperature: "Room Temp", volume: "6 mL", rejectionReason: null,
    timeline: [
      { status: "Pending Collection", timestamp: "2026-03-13T08:00:00", performedBy: "System", notes: "Lab order LAB-001 created" },
      { status: "Collected", timestamp: "2026-03-13T08:30:00", performedBy: "Lab Tech Anita", notes: "Venipuncture — left antecubital" },
      { status: "Received at Lab", timestamp: "2026-03-13T08:45:00", performedBy: "Lab Tech Anita" },
      { status: "Processing", timestamp: "2026-03-13T09:00:00", performedBy: "Lab Tech Ravi", notes: "Loaded on analyzer" },
    ],
  },
  {
    id: "SMP-20260313-002", labOrderId: "LAB-002", patientName: "Anjali Verma", patientId: "PAT-003",
    patientAge: 28, patientGender: "Female",
    sampleType: "Blood", containerType: "EDTA Tube (Purple) + Gel Tube (Yellow)", barcode: "BC-20260313-0002",
    collectionDate: null, collectedBy: null, collectionSite: "In-Clinic",
    status: "Pending Collection", priority: "Urgent",
    testNames: ["Complete Blood Count", "Thyroid Profile", "Iron Studies"],
    temperature: "Room Temp", volume: "6 mL", rejectionReason: null,
    timeline: [
      { status: "Pending Collection", timestamp: "2026-03-13T09:15:00", performedBy: "System", notes: "Lab order LAB-002 created. URGENT priority." },
    ],
  },
  {
    id: "SMP-20260312-003", labOrderId: "LAB-003", patientName: "Suresh Patel", patientId: "PAT-005",
    patientAge: 55, patientGender: "Male",
    sampleType: "Blood", containerType: "Gel Tube (Yellow)", barcode: "BC-20260312-0003",
    collectionDate: "2026-03-12T07:45:00", collectedBy: "Lab Tech Anita", collectionSite: "In-Clinic",
    status: "Completed", priority: "Routine",
    testNames: ["Blood Sugar Fasting", "HbA1c", "Kidney Function Test"],
    temperature: "Room Temp", volume: "6 mL", rejectionReason: null,
    timeline: [
      { status: "Pending Collection", timestamp: "2026-03-12T07:00:00", performedBy: "System" },
      { status: "Collected", timestamp: "2026-03-12T07:45:00", performedBy: "Lab Tech Anita", notes: "Fasting confirmed (12 hrs)" },
      { status: "Received at Lab", timestamp: "2026-03-12T08:00:00", performedBy: "Lab Tech Anita" },
      { status: "Processing", timestamp: "2026-03-12T08:15:00", performedBy: "Lab Tech Ravi" },
      { status: "Completed", timestamp: "2026-03-12T11:30:00", performedBy: "Lab Tech Ravi", notes: "All tests completed. Results entered." },
    ],
  },
  {
    id: "SMP-20260312-004", labOrderId: "LAB-004", patientName: "Priya Singh", patientId: "PAT-002",
    patientAge: 42, patientGender: "Female",
    sampleType: "Blood", containerType: "Gel Tube (Yellow)", barcode: "BC-20260312-0004",
    collectionDate: "2026-03-12T10:20:00", collectedBy: "Lab Tech Ravi", collectionSite: "Home Collection",
    status: "Completed", priority: "Routine",
    testNames: ["Thyroid Profile", "Vitamin D (25-OH)"],
    temperature: "2-8°C", volume: "4 mL", rejectionReason: null,
    timeline: [
      { status: "Pending Collection", timestamp: "2026-03-12T09:00:00", performedBy: "System" },
      { status: "Collected", timestamp: "2026-03-12T10:20:00", performedBy: "Lab Tech Ravi", notes: "Home collection at patient's address" },
      { status: "In Transit", timestamp: "2026-03-12T10:25:00", performedBy: "Lab Tech Ravi", notes: "Cold chain maintained" },
      { status: "Received at Lab", timestamp: "2026-03-12T11:00:00", performedBy: "Lab Tech Anita", notes: "Sample integrity verified" },
      { status: "Processing", timestamp: "2026-03-12T11:15:00", performedBy: "Lab Tech Anita" },
      { status: "Completed", timestamp: "2026-03-13T09:30:00", performedBy: "Lab Tech Anita", notes: "Results entered and verified" },
    ],
  },
  {
    id: "SMP-20260311-002", labOrderId: "LAB-005", patientName: "Kavita Reddy", patientId: "PAT-006",
    patientAge: 31, patientGender: "Female",
    sampleType: "Blood", containerType: "EDTA Tube (Purple)", barcode: "BC-20260311-0005",
    collectionDate: "2026-03-11T09:00:00", collectedBy: "Lab Tech Anita", collectionSite: "In-Clinic",
    status: "Completed", priority: "Routine",
    testNames: ["Complete Blood Count", "Iron Studies"],
    temperature: "Room Temp", volume: "6 mL", rejectionReason: null,
    timeline: [
      { status: "Pending Collection", timestamp: "2026-03-11T08:30:00", performedBy: "System" },
      { status: "Collected", timestamp: "2026-03-11T09:00:00", performedBy: "Lab Tech Anita" },
      { status: "Received at Lab", timestamp: "2026-03-11T09:10:00", performedBy: "Lab Tech Anita" },
      { status: "Processing", timestamp: "2026-03-11T09:30:00", performedBy: "Lab Tech Ravi" },
      { status: "Completed", timestamp: "2026-03-11T14:00:00", performedBy: "Lab Tech Ravi" },
    ],
  },
  {
    id: "SMP-20260313-006", labOrderId: "LAB-006", patientName: "Amit Deshmukh", patientId: "PAT-004",
    patientAge: 48, patientGender: "Male",
    sampleType: "Blood", containerType: "EDTA + Gel + Serum", barcode: "BC-20260313-0006",
    collectionDate: "2026-03-13T11:00:00", collectedBy: "Lab Tech Ravi", collectionSite: "In-Clinic",
    status: "Received at Lab", priority: "STAT",
    testNames: ["Complete Blood Count", "Liver Function Test", "CRP"],
    temperature: "Room Temp", volume: "9 mL", rejectionReason: null,
    timeline: [
      { status: "Pending Collection", timestamp: "2026-03-13T10:30:00", performedBy: "System", notes: "STAT order — process immediately" },
      { status: "Collected", timestamp: "2026-03-13T11:00:00", performedBy: "Lab Tech Ravi", notes: "STAT — rushed collection" },
      { status: "Received at Lab", timestamp: "2026-03-13T11:10:00", performedBy: "Lab Tech Ravi", notes: "Prioritized for immediate processing" },
    ],
  },
  {
    id: "SMP-20260310-001", labOrderId: "LAB-007", patientName: "Meena Iyer", patientId: "PAT-007",
    patientAge: 62, patientGender: "Female",
    sampleType: "Blood", containerType: "Gel Tube (Yellow) + EDTA Tube (Purple)", barcode: "BC-20260310-0007",
    collectionDate: "2026-03-10T08:15:00", collectedBy: "Lab Tech Anita", collectionSite: "In-Clinic",
    status: "Completed", priority: "Routine",
    testNames: ["Comprehensive Health Panel"],
    temperature: "Room Temp", volume: "8 mL", rejectionReason: null,
    timeline: [
      { status: "Pending Collection", timestamp: "2026-03-10T07:30:00", performedBy: "System" },
      { status: "Collected", timestamp: "2026-03-10T08:15:00", performedBy: "Lab Tech Anita", notes: "Fasting verified — 14 hours" },
      { status: "Received at Lab", timestamp: "2026-03-10T08:25:00", performedBy: "Lab Tech Anita" },
      { status: "Processing", timestamp: "2026-03-10T08:40:00", performedBy: "Lab Tech Ravi" },
      { status: "Completed", timestamp: "2026-03-10T16:00:00", performedBy: "Lab Tech Ravi" },
    ],
  },
  {
    id: "SMP-20260313-008", labOrderId: "LAB-008", patientName: "Vikram Joshi", patientId: "PAT-008",
    patientAge: 40, patientGender: "Male",
    sampleType: "N/A", containerType: "N/A", barcode: "BC-20260313-0008",
    collectionDate: null, collectedBy: null, collectionSite: "In-Clinic",
    status: "Pending Collection", priority: "Routine",
    testNames: ["ECG (12 Lead)", "Chest X-Ray PA"],
    temperature: "N/A", volume: "N/A", rejectionReason: null,
    timeline: [
      { status: "Pending Collection", timestamp: "2026-03-13T14:00:00", performedBy: "System", notes: "Imaging tests — no sample required, appointment scheduling needed" },
    ],
  },
  {
    id: "SMP-20260309-003", labOrderId: "LAB-009", patientName: "Deepa Nair", patientId: "PAT-009",
    patientAge: 36, patientGender: "Female",
    sampleType: "Urine", containerType: "Sterile Container", barcode: "BC-20260309-0009",
    collectionDate: "2026-03-09T11:30:00", collectedBy: "Lab Tech Ravi", collectionSite: "In-Clinic",
    status: "Completed", priority: "Urgent",
    testNames: ["Urine Routine & Microscopy"],
    temperature: "Room Temp", volume: "30 mL", rejectionReason: null,
    timeline: [
      { status: "Pending Collection", timestamp: "2026-03-09T10:45:00", performedBy: "System" },
      { status: "Collected", timestamp: "2026-03-09T11:30:00", performedBy: "Lab Tech Ravi", notes: "Mid-stream clean-catch urine" },
      { status: "Received at Lab", timestamp: "2026-03-09T11:40:00", performedBy: "Lab Tech Ravi" },
      { status: "Processing", timestamp: "2026-03-09T11:50:00", performedBy: "Lab Tech Anita" },
      { status: "Completed", timestamp: "2026-03-09T14:00:00", performedBy: "Lab Tech Anita" },
    ],
  },
  {
    id: "SMP-20260308-002", labOrderId: "LAB-010", patientName: "Ravi Menon", patientId: "PAT-010",
    patientAge: 50, patientGender: "Male",
    sampleType: "Blood", containerType: "Gel Tube (Yellow) + EDTA Tube (Purple)", barcode: "BC-20260308-0010",
    collectionDate: "2026-03-08T07:30:00", collectedBy: "Lab Tech Anita", collectionSite: "In-Clinic",
    status: "Completed", priority: "Routine",
    testNames: ["Lipid Profile", "ESR"],
    temperature: "Room Temp", volume: "5 mL", rejectionReason: null,
    timeline: [
      { status: "Pending Collection", timestamp: "2026-03-08T07:00:00", performedBy: "System" },
      { status: "Collected", timestamp: "2026-03-08T07:30:00", performedBy: "Lab Tech Anita", notes: "Fasting — 10 hours" },
      { status: "Received at Lab", timestamp: "2026-03-08T07:40:00", performedBy: "Lab Tech Anita" },
      { status: "Processing", timestamp: "2026-03-08T08:00:00", performedBy: "Lab Tech Ravi" },
      { status: "Completed", timestamp: "2026-03-08T12:00:00", performedBy: "Lab Tech Ravi" },
    ],
  },
  {
    id: "SMP-20260313-011", labOrderId: "LAB-002", patientName: "Anjali Verma", patientId: "PAT-003",
    patientAge: 28, patientGender: "Female",
    sampleType: "Blood", containerType: "EDTA Tube (Purple)", barcode: "BC-20260312-0011",
    collectionDate: "2026-03-12T16:00:00", collectedBy: "Lab Tech Ravi", collectionSite: "In-Clinic",
    status: "Rejected", priority: "Urgent",
    testNames: ["Complete Blood Count"],
    temperature: "Room Temp", volume: "2 mL", rejectionReason: "Hemolyzed sample — insufficient volume, visible clot in EDTA tube",
    timeline: [
      { status: "Pending Collection", timestamp: "2026-03-12T15:30:00", performedBy: "System", notes: "Re-collection attempt" },
      { status: "Collected", timestamp: "2026-03-12T16:00:00", performedBy: "Lab Tech Ravi" },
      { status: "Received at Lab", timestamp: "2026-03-12T16:10:00", performedBy: "Lab Tech Anita" },
      { status: "Rejected", timestamp: "2026-03-12T16:15:00", performedBy: "Lab Tech Anita", notes: "Hemolyzed sample — visible clot in EDTA tube. Recollection required." },
    ],
  },
];
