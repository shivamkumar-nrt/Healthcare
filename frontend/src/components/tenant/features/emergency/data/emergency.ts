/* eslint-disable @typescript-eslint/ban-ts-comment */
// @ts-nocheck
// Emergency & Triage mock data

export type TriageLevel = "Red" | "Orange" | "Yellow" | "Green" | "Blue";

export interface ERPatient {
  id: string;
  registrationNumber: string;
  patientId: string | null;
  patientName: string;
  age: number;
  gender: "Male" | "Female" | "Other";
  phone: string;
  broughtBy: string;
  modeOfArrival: "Walk-in" | "Ambulance" | "Police" | "Referred";
  triageLevel: TriageLevel;
  chiefComplaint: string;
  vitals: {
    bp: string;
    pulse: number;
    temp: number;
    spo2: number;
    respiratoryRate: number;
    gcs: number;
  };
  status: "Waiting" | "Under Treatment" | "Stabilized" | "Admitted" | "Discharged" | "LAMA" | "Expired" | "Referred Out";
  assignedDoctor: string;
  assignedNurse: string;
  arrivalTime: string;
  triageTime: string | null;
  treatmentStartTime: string | null;
  dispositionTime: string | null;
  disposition: string | null;
  investigations: string[];
  procedures: string[];
  medications: string[];
  notes: string;
  mlcCase: boolean;
  branch: string;
}

export interface TraumaSheet {
  id: string;
  erPatientId: string;
  patientName: string;
  injuryType: string;
  mechanism: string;
  injuries: { area: string; description: string; severity: "Minor" | "Moderate" | "Severe" | "Critical" }[];
  primarySurvey: {
    airway: string;
    breathing: string;
    circulation: string;
    disability: string;
    exposure: string;
  };
  gcs: { eye: number; verbal: number; motor: number; total: number };
  interventions: string[];
  status: "In Progress" | "Completed";
  createdAt: string;
  createdBy: string;
}

export const triageLevelConfig: Record<TriageLevel, { label: string; color: string; bgClass: string; textClass: string; borderClass: string; description: string; responseTime: string }> = {
  Red: {
    label: "Immediate",
    color: "#ef4444",
    bgClass: "bg-red-100 dark:bg-red-900/20",
    textClass: "text-red-700 dark:text-red-400",
    borderClass: "border-red-200 dark:border-red-800",
    description: "Life-threatening, requires immediate intervention",
    responseTime: "0 min",
  },
  Orange: {
    label: "Emergency",
    color: "#f97316",
    bgClass: "bg-orange-100 dark:bg-orange-900/20",
    textClass: "text-orange-700 dark:text-orange-400",
    borderClass: "border-orange-200 dark:border-orange-800",
    description: "Potentially life-threatening, needs urgent care",
    responseTime: "< 10 min",
  },
  Yellow: {
    label: "Urgent",
    color: "#eab308",
    bgClass: "bg-yellow-100 dark:bg-yellow-900/20",
    textClass: "text-yellow-700 dark:text-yellow-400",
    borderClass: "border-yellow-200 dark:border-yellow-800",
    description: "Serious but stable, needs timely care",
    responseTime: "< 30 min",
  },
  Green: {
    label: "Standard",
    color: "#22c55e",
    bgClass: "bg-green-100 dark:bg-green-900/20",
    textClass: "text-green-700 dark:text-green-400",
    borderClass: "border-green-200 dark:border-green-800",
    description: "Non-urgent, can wait",
    responseTime: "< 60 min",
  },
  Blue: {
    label: "Non-Urgent",
    color: "#3b82f6",
    bgClass: "bg-blue-100 dark:bg-blue-900/20",
    textClass: "text-blue-700 dark:text-blue-400",
    borderClass: "border-blue-200 dark:border-blue-800",
    description: "Minor issue, can be seen in OPD",
    responseTime: "< 120 min",
  },
};

export const erPatientsData: ERPatient[] = [
  {
    id: "ER-001",
    registrationNumber: "ER-2026-0312-001",
    patientId: "PAT-008",
    patientName: "Rohit Mehta",
    age: 58,
    gender: "Male",
    phone: "+91 98765 43210",
    broughtBy: "Wife - Sunita Mehta",
    modeOfArrival: "Ambulance",
    triageLevel: "Red",
    chiefComplaint: "Severe chest pain radiating to left arm, sweating, breathlessness since 2 hours",
    vitals: { bp: "90/60", pulse: 110, temp: 98.6, spo2: 88, respiratoryRate: 28, gcs: 14 },
    status: "Under Treatment",
    assignedDoctor: "Dr. Suresh Menon",
    assignedNurse: "Nurse Kavita Jain",
    arrivalTime: "2026-03-18T08:15:00",
    triageTime: "2026-03-18T08:17:00",
    treatmentStartTime: "2026-03-18T08:18:00",
    dispositionTime: null,
    disposition: null,
    investigations: ["ECG", "Troponin I", "CBC", "KFT", "Chest X-Ray"],
    procedures: ["IV Line", "O2 via mask", "Foley catheter"],
    medications: ["Aspirin 325mg", "Clopidogrel 300mg", "Heparin 5000U IV", "Morphine 2mg IV"],
    notes: "STEMI - Anterior wall. Cardiology team alerted. Cath lab standby.",
    mlcCase: false,
    branch: "Klinivate Indiranagar",
  },
  {
    id: "ER-002",
    registrationNumber: "ER-2026-0312-002",
    patientId: null,
    patientName: "Rajan Pillai",
    age: 34,
    gender: "Male",
    phone: "+91 87654 32109",
    broughtBy: "Police",
    modeOfArrival: "Police",
    triageLevel: "Orange",
    chiefComplaint: "RTA - bike accident. Multiple abrasions, suspected fracture right leg, head injury",
    vitals: { bp: "110/70", pulse: 96, temp: 98.2, spo2: 95, respiratoryRate: 22, gcs: 13 },
    status: "Under Treatment",
    assignedDoctor: "Dr. Vikram Patel",
    assignedNurse: "Nurse Priya Das",
    arrivalTime: "2026-03-18T09:30:00",
    triageTime: "2026-03-18T09:33:00",
    treatmentStartTime: "2026-03-18T09:35:00",
    dispositionTime: null,
    disposition: null,
    investigations: ["CT Head", "X-Ray Right Leg AP/Lat", "CBC", "Blood Grouping"],
    procedures: ["Wound cleaning", "Splinting right leg", "Tetanus toxoid"],
    medications: ["Tramadol 50mg IV", "Ondansetron 4mg IV"],
    notes: "MLC case registered. Police informed. CT Head - no midline shift. # Tibia confirmed. Ortho consulted.",
    mlcCase: true,
    branch: "Klinivate Indiranagar",
  },
  {
    id: "ER-003",
    registrationNumber: "ER-2026-0312-003",
    patientId: "PAT-012",
    patientName: "Neha Gupta",
    age: 28,
    gender: "Female",
    phone: "+91 76543 21098",
    broughtBy: "Self",
    modeOfArrival: "Walk-in",
    triageLevel: "Yellow",
    chiefComplaint: "Severe abdominal pain with vomiting since 6 hours. Unable to eat.",
    vitals: { bp: "120/78", pulse: 88, temp: 100.2, spo2: 98, respiratoryRate: 18, gcs: 15 },
    status: "Under Treatment",
    assignedDoctor: "Dr. Ananya Reddy",
    assignedNurse: "Nurse Anita Sharma",
    arrivalTime: "2026-03-18T10:00:00",
    triageTime: "2026-03-18T10:05:00",
    treatmentStartTime: "2026-03-18T10:20:00",
    dispositionTime: null,
    disposition: null,
    investigations: ["USG Abdomen", "CBC", "LFT", "Lipase", "Urine Routine"],
    procedures: ["IV Line", "Ryles tube insertion"],
    medications: ["NS 1L IV", "Pantoprazole 40mg IV", "Ondansetron 4mg IV"],
    notes: "Suspected acute pancreatitis. USG shows bulky pancreas with peripancreatic fluid. Surgical opinion awaited.",
    mlcCase: false,
    branch: "Klinivate Indiranagar",
  },
  {
    id: "ER-004",
    registrationNumber: "ER-2026-0312-004",
    patientId: null,
    patientName: "Suresh Babu",
    age: 72,
    gender: "Male",
    phone: "+91 65432 10987",
    broughtBy: "Son - Manoj Babu",
    modeOfArrival: "Walk-in",
    triageLevel: "Orange",
    chiefComplaint: "Sudden onset weakness of right side of body, slurring of speech since 1 hour",
    vitals: { bp: "180/110", pulse: 92, temp: 98.4, spo2: 96, respiratoryRate: 20, gcs: 12 },
    status: "Under Treatment",
    assignedDoctor: "Dr. Suresh Menon",
    assignedNurse: "Nurse Kavita Jain",
    arrivalTime: "2026-03-18T10:45:00",
    triageTime: "2026-03-18T10:47:00",
    treatmentStartTime: "2026-03-18T10:48:00",
    dispositionTime: null,
    disposition: null,
    investigations: ["CT Brain Plain", "MRI Brain", "CBC", "PT/INR", "Blood Sugar", "KFT"],
    procedures: ["IV Line", "Foley catheter", "NIHSS scoring"],
    medications: ["Mannitol 100ml IV", "Labetalol 10mg IV"],
    notes: "Acute stroke - Left MCA territory. CT shows no bleed. Neurology consulted. Within thrombolysis window.",
    mlcCase: false,
    branch: "Klinivate Indiranagar",
  },
  {
    id: "ER-005",
    registrationNumber: "ER-2026-0312-005",
    patientId: "PAT-006",
    patientName: "Kavita Joshi",
    age: 45,
    gender: "Female",
    phone: "+91 54321 09876",
    broughtBy: "Husband",
    modeOfArrival: "Walk-in",
    triageLevel: "Green",
    chiefComplaint: "High fever with body ache for 3 days. Not responding to paracetamol.",
    vitals: { bp: "110/70", pulse: 98, temp: 102.4, spo2: 97, respiratoryRate: 18, gcs: 15 },
    status: "Waiting",
    assignedDoctor: "Dr. Ananya Reddy",
    assignedNurse: "Nurse Anita Sharma",
    arrivalTime: "2026-03-18T11:15:00",
    triageTime: "2026-03-18T11:20:00",
    treatmentStartTime: null,
    dispositionTime: null,
    disposition: null,
    investigations: ["CBC", "Dengue NS1/IgM", "Widal", "Malarial Antigen", "Urine Routine"],
    procedures: [],
    medications: [],
    notes: "Suspected Dengue. Awaiting doctor.",
    mlcCase: false,
    branch: "Klinivate Indiranagar",
  },
  {
    id: "ER-006",
    registrationNumber: "ER-2026-0312-006",
    patientId: null,
    patientName: "Arun Kumar",
    age: 8,
    gender: "Male",
    phone: "+91 98712 34567",
    broughtBy: "Mother - Lakshmi Kumar",
    modeOfArrival: "Walk-in",
    triageLevel: "Yellow",
    chiefComplaint: "Fall from bicycle. Swelling and deformity left forearm. Crying in pain.",
    vitals: { bp: "100/60", pulse: 110, temp: 98.6, spo2: 99, respiratoryRate: 22, gcs: 15 },
    status: "Stabilized",
    assignedDoctor: "Dr. Vikram Patel",
    assignedNurse: "Nurse Priya Das",
    arrivalTime: "2026-03-18T11:30:00",
    triageTime: "2026-03-18T11:33:00",
    treatmentStartTime: "2026-03-18T11:40:00",
    dispositionTime: null,
    disposition: null,
    investigations: ["X-Ray Left Forearm AP/Lat"],
    procedures: ["Above elbow POP slab"],
    medications: ["Ibuprofen 200mg syrup", "Paracetamol 250mg syrup"],
    notes: "# Both bones left forearm - undisplaced. POP slab applied. Ortho OPD follow-up in 1 week.",
    mlcCase: false,
    branch: "Klinivate Indiranagar",
  },
  {
    id: "ER-007",
    registrationNumber: "ER-2026-0312-007",
    patientId: null,
    patientName: "Fatima Begum",
    age: 62,
    gender: "Female",
    phone: "+91 87612 34567",
    broughtBy: "Daughter",
    modeOfArrival: "Ambulance",
    triageLevel: "Red",
    chiefComplaint: "Unresponsive since 30 minutes. Known diabetic. Found lying on floor.",
    vitals: { bp: "80/50", pulse: 130, temp: 97.0, spo2: 90, respiratoryRate: 30, gcs: 6 },
    status: "Under Treatment",
    assignedDoctor: "Dr. Suresh Menon",
    assignedNurse: "Nurse Kavita Jain",
    arrivalTime: "2026-03-18T12:00:00",
    triageTime: "2026-03-18T12:01:00",
    treatmentStartTime: "2026-03-18T12:02:00",
    dispositionTime: null,
    disposition: null,
    investigations: ["Blood Sugar", "ABG", "CBC", "KFT", "LFT", "Urine Ketones", "Serum Lactate"],
    procedures: ["IV Line x2", "O2 via NRB mask", "Foley catheter", "Ryles tube"],
    medications: ["NS 1L bolus", "Insulin 10U IV", "Dextrose 25% 100ml"],
    notes: "DKA with sepsis. Blood sugar 45 mg/dL on arrival - severe hypoglycemia. Corrected with D25. Now 180. ICU bed requested.",
    mlcCase: false,
    branch: "Klinivate Indiranagar",
  },
  {
    id: "ER-008",
    registrationNumber: "ER-2026-0317-001",
    patientId: "PAT-004",
    patientName: "Vikrant Singh",
    age: 42,
    gender: "Male",
    phone: "+91 76512 34567",
    broughtBy: "Self",
    modeOfArrival: "Walk-in",
    triageLevel: "Blue",
    chiefComplaint: "Mild cough and cold for 2 days. Wants quick checkup.",
    vitals: { bp: "120/80", pulse: 76, temp: 99.0, spo2: 98, respiratoryRate: 16, gcs: 15 },
    status: "Discharged",
    assignedDoctor: "Dr. Ananya Reddy",
    assignedNurse: "Nurse Anita Sharma",
    arrivalTime: "2026-03-17T14:00:00",
    triageTime: "2026-03-17T14:10:00",
    treatmentStartTime: "2026-03-17T15:00:00",
    dispositionTime: "2026-03-17T15:30:00",
    disposition: "Discharged with OPD advice",
    investigations: [],
    procedures: [],
    medications: ["Cetirizine 10mg", "Ambroxol syrup"],
    notes: "URTI. Advised OPD follow-up if symptoms persist beyond 5 days.",
    mlcCase: false,
    branch: "Klinivate Indiranagar",
  },
];

export const traumaSheetsData: TraumaSheet[] = [
  {
    id: "TS-001",
    erPatientId: "ER-002",
    patientName: "Rajan Pillai",
    injuryType: "Road Traffic Accident",
    mechanism: "Bike vs Car collision at 40-50 kmph. Patient thrown off bike. Helmet worn.",
    injuries: [
      { area: "Head", description: "Scalp laceration 3cm parietal region", severity: "Moderate" },
      { area: "Right Lower Limb", description: "Fracture Tibia mid-shaft with angulation", severity: "Severe" },
      { area: "Right Upper Limb", description: "Multiple abrasions forearm", severity: "Minor" },
      { area: "Chest", description: "Tenderness right lower ribs, no crepitus", severity: "Moderate" },
    ],
    primarySurvey: {
      airway: "Patent, no obstruction. C-spine immobilized.",
      breathing: "Bilateral air entry present. Mild tachypnea. No pneumothorax.",
      circulation: "Pulse palpable. Mild tachycardia. No active hemorrhage. 2 large bore IV lines.",
      disability: "GCS 13 (E3V4M6). Pupils equal, reactive. Moving all limbs except right leg (splinted).",
      exposure: "Multiple abrasions. No other injuries on log roll.",
    },
    gcs: { eye: 3, verbal: 4, motor: 6, total: 13 },
    interventions: [
      "Cervical collar applied",
      "Right leg splinted with Thomas splint",
      "Wound cleaned and sutured (scalp)",
      "Tetanus toxoid administered",
      "IV fluids - NS 1L",
      "Pain management - Tramadol 50mg IV",
    ],
    status: "Completed",
    createdAt: "2026-03-18T09:35:00",
    createdBy: "Dr. Vikram Patel",
  },
  {
    id: "TS-002",
    erPatientId: "ER-007",
    patientName: "Fatima Begum",
    injuryType: "Medical Emergency",
    mechanism: "Found unresponsive on floor at home. No evidence of fall or trauma.",
    injuries: [
      { area: "Head", description: "Small contusion right forehead (likely from fall)", severity: "Minor" },
    ],
    primarySurvey: {
      airway: "Gurgling sounds. Suctioned. Oropharyngeal airway inserted.",
      breathing: "Tachypnea RR 30. Bilateral crepts. O2 via NRB mask 15L.",
      circulation: "Hypotensive 80/50. Tachycardia 130. 2 IV lines. NS bolus initiated.",
      disability: "GCS 6 (E1V2M3). Pupils sluggish but reactive. No lateralizing signs.",
      exposure: "Cold clammy skin. No external injuries. Insulin injection marks on abdomen.",
    },
    gcs: { eye: 1, verbal: 2, motor: 3, total: 6 },
    interventions: [
      "Airway secured with OPA",
      "O2 via NRB mask",
      "2 large bore IV lines",
      "NS bolus 1L",
      "D25% 100ml IV for hypoglycemia",
      "Foley catheter - 200ml urine drained",
      "Ryles tube - aspiration done",
    ],
    status: "In Progress",
    createdAt: "2026-03-18T12:05:00",
    createdBy: "Dr. Suresh Menon",
  },
];

