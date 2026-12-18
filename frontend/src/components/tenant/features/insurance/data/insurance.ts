/* eslint-disable @typescript-eslint/ban-ts-comment */
// @ts-nocheck
// Insurance & TPA mock data

export interface InsuranceClaim {
  id: string;
  claimNumber: string;
  patientId: string;
  patientName: string;
  policyNumber: string;
  insuranceProvider: string;
  tpaName: string;
  claimType: "Cashless" | "Reimbursement";
  admissionId?: string;
  diagnosisCode: string;
  diagnosis: string;
  claimAmount: number;
  approvedAmount: number | null;
  settledAmount: number | null;
  status: "Submitted" | "Under Review" | "Query Raised" | "Approved" | "Partially Approved" | "Rejected" | "Settled";
  submittedDate: string;
  lastUpdated: string;
  expectedSettlement: string | null;
  remarks: string;
  documents: string[];
  doctor: string;
  branch: string;
}

export interface PreAuthRequest {
  id: string;
  requestNumber: string;
  patientId: string;
  patientName: string;
  policyNumber: string;
  insuranceProvider: string;
  tpaName: string;
  procedureName: string;
  procedureCode: string;
  estimatedCost: number;
  approvedAmount: number | null;
  status: "Pending" | "Approved" | "Partially Approved" | "Rejected" | "Expired" | "Cancelled";
  requestDate: string;
  responseDate: string | null;
  validTill: string | null;
  doctor: string;
  remarks: string;
  branch: string;
}

export interface TPACompany {
  id: string;
  name: string;
  code: string;
  contactPerson: string;
  email: string;
  phone: string;
  address: string;
  city: string;
  status: "Active" | "Inactive";
  empanelledDate: string;
  totalClaims: number;
  pendingClaims: number;
  settlementRate: number;
  avgSettlementDays: number;
  insurers: string[];
}

export interface CashlessRequest {
  id: string;
  requestNumber: string;
  patientId: string;
  patientName: string;
  policyNumber: string;
  insuranceProvider: string;
  tpaName: string;
  admissionDate: string;
  estimatedCost: number;
  approvedAmount: number | null;
  status: "Initiated" | "Sent to TPA" | "Query Raised" | "Approved" | "Partially Approved" | "Rejected" | "Discharged";
  requestDate: string;
  responseDate: string | null;
  diagnosis: string;
  doctor: string;
  roomType: string;
  branch: string;
}

export interface Settlement {
  id: string;
  settlementNumber: string;
  tpaName: string;
  insuranceProvider: string;
  claimIds: string[];
  totalClaimAmount: number;
  settledAmount: number;
  tdsDeducted: number;
  netAmount: number;
  settlementDate: string;
  utrNumber: string;
  status: "Received" | "Reconciled" | "Disputed" | "Partial";
  remarks: string;
}

export const claimsData: InsuranceClaim[] = [
  {
    id: "CLM-001",
    claimNumber: "CLM-2026-00145",
    patientId: "PAT-001",
    patientName: "Rajesh Kumar",
    policyNumber: "STAR-2024-78451",
    insuranceProvider: "Star Health Insurance",
    tpaName: "Medi Assist",
    claimType: "Cashless",
    admissionId: "ADM-001",
    diagnosisCode: "I10",
    diagnosis: "Essential Hypertension",
    claimAmount: 85000,
    approvedAmount: 78000,
    settledAmount: 78000,
    status: "Settled",
    submittedDate: "2026-02-15",
    lastUpdated: "2026-03-05",
    expectedSettlement: null,
    remarks: "Settled after initial query on room charges",
    documents: ["Discharge Summary", "Bills", "Investigation Reports"],
    doctor: "Dr. Ananya Reddy",
    branch: "Klinivate Indiranagar",
  },
  {
    id: "CLM-002",
    claimNumber: "CLM-2026-00146",
    patientId: "PAT-003",
    patientName: "Priya Sharma",
    policyNumber: "ICICI-2025-33210",
    insuranceProvider: "ICICI Lombard",
    tpaName: "Paramount Health",
    claimType: "Reimbursement",
    diagnosisCode: "K80.2",
    diagnosis: "Cholecystolithiasis",
    claimAmount: 175000,
    approvedAmount: null,
    settledAmount: null,
    status: "Under Review",
    submittedDate: "2026-03-10",
    lastUpdated: "2026-03-12",
    expectedSettlement: "2026-04-10",
    remarks: "Awaiting TPA review",
    documents: ["Discharge Summary", "Bills", "Pre-auth letter"],
    doctor: "Dr. Vikram Patel",
    branch: "Klinivate Indiranagar",
  },
  {
    id: "CLM-003",
    claimNumber: "CLM-2026-00147",
    patientId: "PAT-005",
    patientName: "Amit Deshmukh",
    policyNumber: "HDFC-2025-99012",
    insuranceProvider: "HDFC Ergo",
    tpaName: "Vidal Health",
    claimType: "Cashless",
    admissionId: "ADM-003",
    diagnosisCode: "M17.1",
    diagnosis: "Unilateral Primary Osteoarthritis - Knee",
    claimAmount: 320000,
    approvedAmount: 280000,
    settledAmount: null,
    status: "Approved",
    submittedDate: "2026-03-01",
    lastUpdated: "2026-03-14",
    expectedSettlement: "2026-03-25",
    remarks: "Approved with deduction on implant cost",
    documents: ["Discharge Summary", "Bills", "Implant Invoice", "OT Notes"],
    doctor: "Dr. Suresh Menon",
    branch: "Klinivate Koramangala",
  },
  {
    id: "CLM-004",
    claimNumber: "CLM-2026-00148",
    patientId: "PAT-007",
    patientName: "Sunita Agarwal",
    policyNumber: "NIVA-2024-56789",
    insuranceProvider: "Niva Bupa",
    tpaName: "Medi Assist",
    claimType: "Cashless",
    diagnosisCode: "C50.9",
    diagnosis: "Breast Neoplasm - Unspecified",
    claimAmount: 450000,
    approvedAmount: null,
    settledAmount: null,
    status: "Query Raised",
    submittedDate: "2026-02-28",
    lastUpdated: "2026-03-15",
    expectedSettlement: null,
    remarks: "TPA requested additional investigation reports and histopathology",
    documents: ["Discharge Summary", "Bills", "Biopsy Report"],
    doctor: "Dr. Priya Nair",
    branch: "Klinivate Indiranagar",
  },
  {
    id: "CLM-005",
    claimNumber: "CLM-2026-00149",
    patientId: "PAT-009",
    patientName: "Deepak Verma",
    policyNumber: "MAX-2025-11234",
    insuranceProvider: "Max Bupa",
    tpaName: "Health India TPA",
    claimType: "Reimbursement",
    diagnosisCode: "J18.9",
    diagnosis: "Community Acquired Pneumonia",
    claimAmount: 62000,
    approvedAmount: null,
    settledAmount: null,
    status: "Rejected",
    submittedDate: "2026-02-20",
    lastUpdated: "2026-03-08",
    expectedSettlement: null,
    remarks: "Rejected - Policy waiting period not completed for specific illness",
    documents: ["Discharge Summary", "Bills"],
    doctor: "Dr. Ananya Reddy",
    branch: "Klinivate Indiranagar",
  },
  {
    id: "CLM-006",
    claimNumber: "CLM-2026-00150",
    patientId: "PAT-002",
    patientName: "Meena Iyer",
    policyNumber: "CARE-2025-44567",
    insuranceProvider: "Care Health",
    tpaName: "Raksha TPA",
    claimType: "Cashless",
    admissionId: "ADM-005",
    diagnosisCode: "O80",
    diagnosis: "Normal Delivery",
    claimAmount: 95000,
    approvedAmount: 85000,
    settledAmount: null,
    status: "Partially Approved",
    submittedDate: "2026-03-05",
    lastUpdated: "2026-03-16",
    expectedSettlement: "2026-03-28",
    remarks: "Room upgrade charges not covered under policy",
    documents: ["Discharge Summary", "Bills", "Baby Birth Certificate"],
    doctor: "Dr. Kavitha Rao",
    branch: "Klinivate Koramangala",
  },
  {
    id: "CLM-007",
    claimNumber: "CLM-2026-00151",
    patientId: "PAT-004",
    patientName: "Vikrant Singh",
    policyNumber: "STAR-2025-88901",
    insuranceProvider: "Star Health Insurance",
    tpaName: "Medi Assist",
    claimType: "Cashless",
    diagnosisCode: "K35.8",
    diagnosis: "Acute Appendicitis",
    claimAmount: 125000,
    approvedAmount: 125000,
    settledAmount: null,
    status: "Approved",
    submittedDate: "2026-03-12",
    lastUpdated: "2026-03-17",
    expectedSettlement: "2026-03-30",
    remarks: "Full amount approved",
    documents: ["Discharge Summary", "Bills", "OT Notes", "HPE Report"],
    doctor: "Dr. Vikram Patel",
    branch: "Klinivate Indiranagar",
  },
  {
    id: "CLM-008",
    claimNumber: "CLM-2026-00152",
    patientId: "PAT-010",
    patientName: "Lakshmi Nair",
    policyNumber: "BAJAJ-2024-77123",
    insuranceProvider: "Bajaj Allianz",
    tpaName: "Paramount Health",
    claimType: "Reimbursement",
    diagnosisCode: "E11.9",
    diagnosis: "Type 2 Diabetes Mellitus",
    claimAmount: 28000,
    approvedAmount: 28000,
    settledAmount: 28000,
    status: "Settled",
    submittedDate: "2026-01-25",
    lastUpdated: "2026-02-20",
    expectedSettlement: null,
    remarks: "OPD reimbursement settled",
    documents: ["Prescriptions", "Bills", "Lab Reports"],
    doctor: "Dr. Ananya Reddy",
    branch: "Klinivate Indiranagar",
  },
];

export const preAuthData: PreAuthRequest[] = [
  {
    id: "PA-001",
    requestNumber: "PA-2026-0078",
    patientId: "PAT-003",
    patientName: "Priya Sharma",
    policyNumber: "ICICI-2025-33210",
    insuranceProvider: "ICICI Lombard",
    tpaName: "Paramount Health",
    procedureName: "Laparoscopic Cholecystectomy",
    procedureCode: "47562",
    estimatedCost: 185000,
    approvedAmount: 175000,
    status: "Approved",
    requestDate: "2026-03-05",
    responseDate: "2026-03-07",
    validTill: "2026-04-07",
    doctor: "Dr. Vikram Patel",
    remarks: "Approved with standard room tariff",
    branch: "Klinivate Indiranagar",
  },
  {
    id: "PA-002",
    requestNumber: "PA-2026-0079",
    patientId: "PAT-005",
    patientName: "Amit Deshmukh",
    policyNumber: "HDFC-2025-99012",
    insuranceProvider: "HDFC Ergo",
    tpaName: "Vidal Health",
    procedureName: "Total Knee Replacement - Unilateral",
    procedureCode: "27447",
    estimatedCost: 350000,
    approvedAmount: 300000,
    status: "Partially Approved",
    requestDate: "2026-02-20",
    responseDate: "2026-02-25",
    validTill: "2026-03-25",
    doctor: "Dr. Suresh Menon",
    remarks: "Implant cost capped at Rs. 1.2L as per policy sub-limit",
    branch: "Klinivate Koramangala",
  },
  {
    id: "PA-003",
    requestNumber: "PA-2026-0080",
    patientId: "PAT-008",
    patientName: "Rohit Mehta",
    policyNumber: "STAR-2025-65432",
    insuranceProvider: "Star Health Insurance",
    tpaName: "Medi Assist",
    procedureName: "CABG - Triple Vessel",
    procedureCode: "33533",
    estimatedCost: 550000,
    approvedAmount: null,
    status: "Pending",
    requestDate: "2026-03-16",
    responseDate: null,
    validTill: null,
    doctor: "Dr. Suresh Menon",
    remarks: "Awaiting TPA response. Urgent case.",
    branch: "Klinivate Indiranagar",
  },
  {
    id: "PA-004",
    requestNumber: "PA-2026-0081",
    patientId: "PAT-006",
    patientName: "Kavita Joshi",
    policyNumber: "NIVA-2025-12345",
    insuranceProvider: "Niva Bupa",
    tpaName: "Medi Assist",
    procedureName: "Cataract Surgery - Phacoemulsification",
    procedureCode: "66984",
    estimatedCost: 45000,
    approvedAmount: 40000,
    status: "Approved",
    requestDate: "2026-03-10",
    responseDate: "2026-03-12",
    validTill: "2026-04-12",
    doctor: "Dr. Priya Nair",
    remarks: "IOL cost covered up to Rs. 15K",
    branch: "Klinivate Koramangala",
  },
  {
    id: "PA-005",
    requestNumber: "PA-2026-0082",
    patientId: "PAT-011",
    patientName: "Anil Saxena",
    policyNumber: "CARE-2024-98765",
    insuranceProvider: "Care Health",
    tpaName: "Raksha TPA",
    procedureName: "Hernia Repair - Laparoscopic",
    procedureCode: "49650",
    estimatedCost: 95000,
    approvedAmount: null,
    status: "Rejected",
    requestDate: "2026-03-01",
    responseDate: "2026-03-05",
    validTill: null,
    doctor: "Dr. Vikram Patel",
    remarks: "Rejected - Pre-existing condition exclusion. Policy in first year.",
    branch: "Klinivate Indiranagar",
  },
  {
    id: "PA-006",
    requestNumber: "PA-2026-0083",
    patientId: "PAT-012",
    patientName: "Neha Gupta",
    policyNumber: "MAX-2025-54321",
    insuranceProvider: "Max Bupa",
    tpaName: "Health India TPA",
    procedureName: "Tonsillectomy",
    procedureCode: "42826",
    estimatedCost: 55000,
    approvedAmount: null,
    status: "Expired",
    requestDate: "2026-01-15",
    responseDate: "2026-01-20",
    validTill: "2026-02-20",
    doctor: "Dr. Ananya Reddy",
    remarks: "Pre-auth expired. Patient did not get admitted within validity.",
    branch: "Klinivate Indiranagar",
  },
];

export const tpaData: TPACompany[] = [
  {
    id: "TPA-001",
    name: "Medi Assist",
    code: "MEDI",
    contactPerson: "Rajiv Khanna",
    email: "claims@mediassist.in",
    phone: "+91 80 4510 1010",
    address: "Prestige Meridian Tower, MG Road",
    city: "Bengaluru",
    status: "Active",
    empanelledDate: "2022-04-01",
    totalClaims: 245,
    pendingClaims: 12,
    settlementRate: 89,
    avgSettlementDays: 18,
    insurers: ["Star Health Insurance", "Niva Bupa", "Bajaj Allianz"],
  },
  {
    id: "TPA-002",
    name: "Paramount Health",
    code: "PARA",
    contactPerson: "Sneha Desai",
    email: "network@paramounttpa.com",
    phone: "+91 80 4678 2345",
    address: "Brigade Gateway, Rajajinagar",
    city: "Bengaluru",
    status: "Active",
    empanelledDate: "2023-01-15",
    totalClaims: 178,
    pendingClaims: 8,
    settlementRate: 85,
    avgSettlementDays: 22,
    insurers: ["ICICI Lombard", "Bajaj Allianz", "HDFC Ergo"],
  },
  {
    id: "TPA-003",
    name: "Vidal Health",
    code: "VIDAL",
    contactPerson: "Amitabh Roy",
    email: "claims@vidalhealth.com",
    phone: "+91 80 4123 5678",
    address: "Koramangala Industrial Layout",
    city: "Bengaluru",
    status: "Active",
    empanelledDate: "2023-06-01",
    totalClaims: 132,
    pendingClaims: 5,
    settlementRate: 92,
    avgSettlementDays: 15,
    insurers: ["HDFC Ergo", "Care Health"],
  },
  {
    id: "TPA-004",
    name: "Raksha TPA",
    code: "RAKS",
    contactPerson: "Meera Kulkarni",
    email: "network@rakshatpa.com",
    phone: "+91 80 2567 8901",
    address: "HSR Layout, Sector 2",
    city: "Bengaluru",
    status: "Active",
    empanelledDate: "2024-02-01",
    totalClaims: 67,
    pendingClaims: 3,
    settlementRate: 87,
    avgSettlementDays: 20,
    insurers: ["Care Health", "Star Health Insurance"],
  },
  {
    id: "TPA-005",
    name: "Health India TPA",
    code: "HITPA",
    contactPerson: "Sunil Verma",
    email: "claims@healthindiatpa.com",
    phone: "+91 80 3456 7890",
    address: "Whitefield Main Road",
    city: "Bengaluru",
    status: "Inactive",
    empanelledDate: "2022-08-01",
    totalClaims: 34,
    pendingClaims: 0,
    settlementRate: 76,
    avgSettlementDays: 30,
    insurers: ["Max Bupa"],
  },
];

export const cashlessData: CashlessRequest[] = [
  {
    id: "CR-001",
    requestNumber: "CR-2026-0034",
    patientId: "PAT-003",
    patientName: "Priya Sharma",
    policyNumber: "ICICI-2025-33210",
    insuranceProvider: "ICICI Lombard",
    tpaName: "Paramount Health",
    admissionDate: "2026-03-08",
    estimatedCost: 185000,
    approvedAmount: 175000,
    status: "Approved",
    requestDate: "2026-03-06",
    responseDate: "2026-03-07",
    diagnosis: "Cholecystolithiasis",
    doctor: "Dr. Vikram Patel",
    roomType: "Semi-Private",
    branch: "Klinivate Indiranagar",
  },
  {
    id: "CR-002",
    requestNumber: "CR-2026-0035",
    patientId: "PAT-008",
    patientName: "Rohit Mehta",
    policyNumber: "STAR-2025-65432",
    insuranceProvider: "Star Health Insurance",
    tpaName: "Medi Assist",
    admissionDate: "2026-03-18",
    estimatedCost: 550000,
    approvedAmount: null,
    status: "Sent to TPA",
    requestDate: "2026-03-16",
    responseDate: null,
    diagnosis: "Triple Vessel CAD - CABG",
    doctor: "Dr. Suresh Menon",
    roomType: "ICU + Private",
    branch: "Klinivate Indiranagar",
  },
  {
    id: "CR-003",
    requestNumber: "CR-2026-0036",
    patientId: "PAT-005",
    patientName: "Amit Deshmukh",
    policyNumber: "HDFC-2025-99012",
    insuranceProvider: "HDFC Ergo",
    tpaName: "Vidal Health",
    admissionDate: "2026-02-28",
    estimatedCost: 350000,
    approvedAmount: 300000,
    status: "Discharged",
    requestDate: "2026-02-25",
    responseDate: "2026-02-27",
    diagnosis: "Osteoarthritis - Knee Replacement",
    doctor: "Dr. Suresh Menon",
    roomType: "Private",
    branch: "Klinivate Koramangala",
  },
  {
    id: "CR-004",
    requestNumber: "CR-2026-0037",
    patientId: "PAT-007",
    patientName: "Sunita Agarwal",
    policyNumber: "NIVA-2024-56789",
    insuranceProvider: "Niva Bupa",
    tpaName: "Medi Assist",
    admissionDate: "2026-03-14",
    estimatedCost: 450000,
    approvedAmount: null,
    status: "Query Raised",
    requestDate: "2026-03-12",
    responseDate: null,
    diagnosis: "Breast Neoplasm - Mastectomy",
    doctor: "Dr. Priya Nair",
    roomType: "Private",
    branch: "Klinivate Indiranagar",
  },
  {
    id: "CR-005",
    requestNumber: "CR-2026-0038",
    patientId: "PAT-002",
    patientName: "Meena Iyer",
    policyNumber: "CARE-2025-44567",
    insuranceProvider: "Care Health",
    tpaName: "Raksha TPA",
    admissionDate: "2026-03-03",
    estimatedCost: 95000,
    approvedAmount: 85000,
    status: "Partially Approved",
    requestDate: "2026-03-01",
    responseDate: "2026-03-02",
    diagnosis: "Normal Delivery",
    doctor: "Dr. Kavitha Rao",
    roomType: "Semi-Private",
    branch: "Klinivate Koramangala",
  },
];

export const settlementsData: Settlement[] = [
  {
    id: "STL-001",
    settlementNumber: "STL-2026-0012",
    tpaName: "Medi Assist",
    insuranceProvider: "Star Health Insurance",
    claimIds: ["CLM-001"],
    totalClaimAmount: 85000,
    settledAmount: 78000,
    tdsDeducted: 780,
    netAmount: 77220,
    settlementDate: "2026-03-05",
    utrNumber: "UTR2026030578001",
    status: "Reconciled",
    remarks: "Single claim settlement",
  },
  {
    id: "STL-002",
    settlementNumber: "STL-2026-0013",
    tpaName: "Paramount Health",
    insuranceProvider: "Bajaj Allianz",
    claimIds: ["CLM-008"],
    totalClaimAmount: 28000,
    settledAmount: 28000,
    tdsDeducted: 280,
    netAmount: 27720,
    settlementDate: "2026-02-20",
    utrNumber: "UTR2026022028001",
    status: "Reconciled",
    remarks: "OPD reimbursement batch",
  },
  {
    id: "STL-003",
    settlementNumber: "STL-2026-0014",
    tpaName: "Vidal Health",
    insuranceProvider: "HDFC Ergo",
    claimIds: ["CLM-003"],
    totalClaimAmount: 320000,
    settledAmount: 275000,
    tdsDeducted: 2750,
    netAmount: 272250,
    settlementDate: "2026-03-18",
    utrNumber: "UTR2026031832001",
    status: "Disputed",
    remarks: "Settlement amount less than approved. Deduction on implant not agreed.",
  },
  {
    id: "STL-004",
    settlementNumber: "STL-2026-0015",
    tpaName: "Medi Assist",
    insuranceProvider: "Niva Bupa",
    claimIds: [],
    totalClaimAmount: 210000,
    settledAmount: 195000,
    tdsDeducted: 1950,
    netAmount: 193050,
    settlementDate: "2026-03-10",
    utrNumber: "UTR2026031021001",
    status: "Received",
    remarks: "Batch settlement - 3 claims. Pending reconciliation.",
  },
];

