import {
  BedDouble,
  Bot,
  Building2,
  ClipboardList,
  FlaskConical,
  HeartPulse,
  Pill,
  Receipt,
  ShieldCheck,
  Stethoscope,
  Syringe,
  UserRound,
  type LucideIcon,
} from "lucide-react";

/*
 * Copy shared by the platform's marketing pages: the home page, /features and
 * one page per module. Kept in one place so the nav, footer, module showcase
 * and SEO pages never disagree about what a module is called or links to.
 */

export interface ModuleCapability {
  title: string;
  detail: string;
}

export interface ModuleCard {
  slug: string;
  icon: LucideIcon;
  title: string;
  /** Short line for cards and the home showcase. */
  description: string;
  /** Three short highlights shown on the module's card. */
  points: [string, string, string];
  /** SEO title for the module's own page. */
  seoTitle: string;
  /** Longer introduction for the module's own page. */
  overview: string;
  capabilities: ModuleCapability[];
  /** Who works in this module day to day. */
  usedBy: string[];
}

export const MODULES: ModuleCard[] = [
  {
    slug: "opd-appointments",
    icon: Stethoscope,
    title: "OPD & Appointments",
    description:
      "Queue, appointments and the consultation desk: vitals, diagnosis and prescriptions in one flow.",
    points: [
      "Token queue and appointment calendar",
      "Vitals, diagnosis and e-prescription",
      "Follow-ups and full visit history",
    ],
    seoTitle: "OPD Management & Appointment Scheduling Software",
    overview:
      "Run the outpatient department from one screen. Patients book online or at the desk, get a token, and reach the doctor with their vitals already recorded. The doctor sees the full visit history, records the diagnosis and prints or shares the prescription, and the follow-up is booked before the patient leaves.",
    capabilities: [
      {
        title: "Appointments and walk-ins",
        detail:
          "Doctor-wise calendars with slots from each doctor's schedule, online booking from the hospital website and walk-in tokens at the desk.",
      },
      {
        title: "Live token queue",
        detail:
          "Every doctor's queue on one board, with a display screen for the waiting area and call-next from the consultation room.",
      },
      {
        title: "Consultation desk",
        detail:
          "Vitals, complaints, diagnosis, investigations and an e-prescription in one flow, with templates for common cases.",
      },
      {
        title: "Follow-ups and history",
        detail:
          "Every past visit, report and prescription on the patient's record, and follow-up reminders that book themselves.",
      },
    ],
    usedBy: ["Front desk", "Doctors", "Nurses"],
  },
  {
    slug: "ipd-bed-management",
    icon: BedDouble,
    title: "IPD & Bed Management",
    description:
      "Admissions, floors, wards and beds, doctor rounds, transfers and discharge summaries.",
    points: [
      "Live floor, ward and bed map",
      "Doctor rounds and bed transfers",
      "Discharge summary with the final bill",
    ],
    seoTitle: "IPD & Hospital Bed Management Software",
    overview:
      "See every bed in the hospital as it is right now: occupied, reserved, under cleaning or free. Admit from OPD or emergency, record rounds and orders, move patients between wards, and discharge with the summary and final bill ready together.",
    capabilities: [
      {
        title: "Bed map",
        detail:
          "Buildings, floors, wards and beds laid out as they are, with live status and the patient in each bed.",
      },
      {
        title: "Admission and transfers",
        detail:
          "Admit with the deposit and attendant details, transfer between beds and wards, and keep the stay history accurate for billing.",
      },
      {
        title: "Rounds and orders",
        detail:
          "Doctor visits, clinical notes, medication and investigation orders that reach nursing, pharmacy and lab straight away.",
      },
      {
        title: "Discharge",
        detail:
          "Discharge summary drafted from the stay, final bill settled and follow-up booked in one step.",
      },
    ],
    usedBy: ["Doctors", "Nurses", "Admission desk", "Accounts"],
  },
  {
    slug: "ot-procedures",
    icon: Syringe,
    title: "OT & Procedures",
    description:
      "OT scheduling, case records, pre-op checklists and post-operative recovery.",
    points: [
      "OT calendar and team booking",
      "Pre-op checklist and case notes",
      "Post-operative recovery records",
    ],
    seoTitle: "Operation Theatre (OT) Management Software",
    overview:
      "Plan the theatre calendar, book the surgical team and room, and take every case from pre-op checklist to recovery on the patient's record, with consumables and procedure charges flowing to the bill.",
    capabilities: [
      {
        title: "OT calendar",
        detail:
          "Rooms, surgeons, anaesthetists and staff booked together, with clashes flagged before they happen.",
      },
      {
        title: "Pre-op checklist",
        detail:
          "Consent, fitness, investigations and site marking checked off before the patient is wheeled in.",
      },
      {
        title: "Case records",
        detail:
          "Procedure notes, implants and consumables recorded during the case and charged to the bill.",
      },
      {
        title: "Recovery",
        detail:
          "Post-operative observations and instructions handed over to the ward with the patient.",
      },
    ],
    usedBy: ["Surgeons", "OT staff", "Anaesthetists"],
  },
  {
    slug: "nursing-station",
    icon: HeartPulse,
    title: "Nursing Station",
    description:
      "Medication administration, nursing notes, rosters and the ward's own store.",
    points: [
      "Medication administration record",
      "Nursing notes and shift handover",
      "Ward store and duty rosters",
    ],
    seoTitle: "Nursing Station & eMAR Software for Hospitals",
    overview:
      "Give every ward a nursing station that knows what is due. Doctors' orders turn into a medication schedule, nurses record each dose and observation as they go, and the next shift picks up from a clean handover.",
    capabilities: [
      {
        title: "Medication administration",
        detail:
          "Doses due, given, held or missed, from the doctor's orders, with the time and nurse recorded.",
      },
      {
        title: "Vitals and nursing notes",
        detail:
          "Charts and notes recorded at the bedside, visible to the doctor on rounds.",
      },
      {
        title: "Shift handover",
        detail:
          "What happened and what is pending, handed over per patient at every shift change.",
      },
      {
        title: "Ward store and rosters",
        detail:
          "Indent from pharmacy into the ward store, and plan nurse duty rosters per ward.",
      },
    ],
    usedBy: ["Nurses", "Ward in-charge"],
  },
  {
    slug: "pharmacy-pos",
    icon: Pill,
    title: "Pharmacy & POS",
    description:
      "Purchase, batches and expiry, counter sales and issue to admitted patients.",
    points: [
      "Purchase, batches and expiry alerts",
      "Counter sales and returns",
      "Issue to admitted patients",
    ],
    seoTitle: "Hospital Pharmacy Management & POS Software",
    overview:
      "Run the hospital pharmacy with stock you can trust. Purchase by batch and expiry, sell at the counter against prescriptions, issue to admitted patients on their running bill, and see what is about to expire before it does.",
    capabilities: [
      {
        title: "Purchase and stock",
        detail:
          "Purchase orders, goods receipt by batch and expiry, and stock by location.",
      },
      {
        title: "Counter POS",
        detail:
          "Prescription-linked sales, returns, discounts and multiple payment modes at the counter.",
      },
      {
        title: "IPD issue",
        detail:
          "Medicines issued to admitted patients go straight onto their running bill.",
      },
      {
        title: "Expiry and reorder alerts",
        detail:
          "Near-expiry and low-stock lists so nothing runs out or goes to waste.",
      },
    ],
    usedBy: ["Pharmacists", "Store keepers"],
  },
  {
    slug: "laboratory",
    icon: FlaskConical,
    title: "Laboratory",
    description:
      "Orders from OPD and IPD, sample tracking and printable reports.",
    points: [
      "Orders straight from OPD and IPD",
      "Sample collection and tracking",
      "Printable, shareable reports",
    ],
    seoTitle: "Laboratory Information System (LIS) for Hospitals",
    overview:
      "Tests ordered in the consultation room or on the ward arrive in the lab instantly. Collect and track samples, enter results against reference ranges, and release reports the doctor and patient can see right away.",
    capabilities: [
      {
        title: "Orders from anywhere",
        detail:
          "OPD, IPD and walk-in orders in one worklist, already billed or marked for the running bill.",
      },
      {
        title: "Sample tracking",
        detail:
          "Collection, barcode, dispatch and receipt in the lab, with every step timed.",
      },
      {
        title: "Results and approval",
        detail:
          "Parameters with reference ranges, abnormal values flagged and reports approved before release.",
      },
      {
        title: "Reports",
        detail:
          "Branded, printable reports shared with the doctor and on the patient portal.",
      },
    ],
    usedBy: ["Lab technicians", "Pathologists", "Doctors"],
  },
  {
    slug: "billing-gst",
    icon: Receipt,
    title: "Billing & GST",
    description:
      "OPD invoices, running IPD bills, packages, corporate billing and receipts.",
    points: [
      "OPD invoices and IPD running bills",
      "Packages and corporate billing",
      "GST-ready receipts",
    ],
    seoTitle: "Hospital Billing Software with GST",
    overview:
      "Every charge from every department lands on one bill. OPD invoices at the desk, a running bill for admitted patients that updates as services are given, packages, corporate and insurance splits, and GST-ready receipts.",
    capabilities: [
      {
        title: "OPD billing",
        detail:
          "Consultation, procedure and investigation charges billed at the desk with receipts.",
      },
      {
        title: "IPD running bill",
        detail:
          "Bed, pharmacy, lab, OT and doctor charges added as they happen, with deposits and refunds.",
      },
      {
        title: "Packages and corporates",
        detail:
          "Procedure packages and corporate tariffs applied automatically, with payer splits.",
      },
      {
        title: "Tax and collections",
        detail:
          "GST-ready invoices, daily collection reports and exports for accounts.",
      },
    ],
    usedBy: ["Billing desk", "Accounts", "Management"],
  },
  {
    slug: "insurance-tpa",
    icon: ShieldCheck,
    title: "Insurance & TPA",
    description:
      "Policies, pre-authorisation, cashless and reimbursement claims, through to settlement.",
    points: [
      "Policy and TPA records",
      "Pre-authorisation and cashless claims",
      "Reimbursement and settlement tracking",
    ],
    seoTitle: "Insurance & TPA Claim Management Software",
    overview:
      "Take every claim from pre-authorisation to settlement without losing track. Record the patient's policy at admission, raise pre-auth with the right documents, answer queries, and reconcile what the insurer actually paid.",
    capabilities: [
      {
        title: "Policies and payers",
        detail:
          "Insurers, TPAs and the patient's policy on record, with hospital tariffs per payer.",
      },
      {
        title: "Pre-authorisation",
        detail:
          "Pre-auth requests with documents attached, enhancements and query responses tracked.",
      },
      {
        title: "Cashless and reimbursement",
        detail:
          "Claims raised from the final bill with the payer and patient shares split correctly.",
      },
      {
        title: "Settlement",
        detail:
          "Amounts settled, deductions and pending claims tracked against service levels.",
      },
    ],
    usedBy: ["Insurance desk", "Accounts"],
  },
  {
    slug: "ai-scribe",
    icon: Bot,
    title: "AI Scribe",
    description:
      "Turn the consultation into structured notes and prescriptions, ready to review.",
    points: [
      "Listens to the consultation",
      "Drafts notes and prescriptions",
      "Doctor reviews before anything is saved",
    ],
    seoTitle: "AI Medical Scribe for Doctors",
    overview:
      "Let doctors look at the patient instead of the keyboard. The AI scribe listens to the consultation and drafts structured notes and a prescription, and the doctor reviews and edits before anything is saved to the record.",
    capabilities: [
      {
        title: "Ambient capture",
        detail:
          "Records the consultation with the patient's consent, in the languages your doctors use.",
      },
      {
        title: "Structured drafts",
        detail:
          "Complaints, findings, diagnosis, advice and medicines drafted into the right fields.",
      },
      {
        title: "Doctor in control",
        detail:
          "Nothing is saved until the doctor reviews and accepts it; every change stays theirs.",
      },
      {
        title: "Faster OPD",
        detail:
          "Less typing per patient, so the queue moves and notes are complete.",
      },
    ],
    usedBy: ["Doctors"],
  },
  {
    slug: "patient-portal",
    icon: UserRound,
    title: "Patient Portal",
    description:
      "Patients book, pay, chat and download their records from their own login.",
    points: [
      "Online booking and payments",
      "Chat with the hospital",
      "Download reports and bills",
    ],
    seoTitle: "Patient Portal & Online Appointment Booking",
    overview:
      "Give patients their own login on your hospital's website. They book appointments, pay online, chat with the hospital and download their reports, prescriptions and bills whenever they need them.",
    capabilities: [
      {
        title: "Your own website",
        detail:
          "A public site for the hospital with doctors, departments, timings and online booking.",
      },
      {
        title: "Online booking and payment",
        detail:
          "Patients pick a doctor and slot from the real schedule and pay online.",
      },
      {
        title: "Records on demand",
        detail:
          "Reports, prescriptions and bills available to download as soon as they are released.",
      },
      {
        title: "Chat",
        detail:
          "Patients message the hospital and get answers from the right desk.",
      },
    ],
    usedBy: ["Patients", "Front desk"],
  },
  {
    slug: "multi-branch",
    icon: Building2,
    title: "Multi-branch",
    description:
      "Run every branch from one account, with data and staff scoped per branch.",
    points: [
      "One account for every branch",
      "Branch-wise data and staff",
      "Consolidated reports across branches",
    ],
    seoTitle: "Multi-branch Hospital & Clinic Management Software",
    overview:
      "Grow from one clinic to many without a second system. Each branch has its own staff, schedules and stock, patients are shared across branches, and management sees the whole group in one place.",
    capabilities: [
      {
        title: "One account",
        detail:
          "All branches under one hospital account, with one patient record across them.",
      },
      {
        title: "Branch-scoped access",
        detail:
          "Staff see and work only in the branches they are assigned to.",
      },
      {
        title: "Branch settings",
        detail:
          "Timings, doctors, tariffs and pharmacy stock configured per branch.",
      },
      {
        title: "Group reports",
        detail:
          "Collections, footfall and occupancy compared across branches.",
      },
    ],
    usedBy: ["Management", "Branch managers"],
  },
  {
    slug: "reports-dashboards",
    icon: ClipboardList,
    title: "Reports & Dashboards",
    description:
      "Role-wise dashboards and reports for doctors, front desk, accounts and management.",
    points: [
      "Dashboards for every role",
      "Daily collection and bed census",
      "Exports for accounts",
    ],
    seoTitle: "Hospital Reports & Management Dashboards",
    overview:
      "Everyone opens to the numbers they need. Doctors see their day, the front desk sees the queue, accounts see collections and management sees the whole hospital, with exports when the numbers need to go elsewhere.",
    capabilities: [
      {
        title: "Role dashboards",
        detail:
          "A home screen per role with the figures and tasks that role works on.",
      },
      {
        title: "Operations",
        detail:
          "OPD footfall, admissions, discharges and bed census by day, department and doctor.",
      },
      {
        title: "Finance",
        detail:
          "Daily collections, outstanding bills, refunds and payer-wise revenue.",
      },
      {
        title: "Exports",
        detail:
          "Download reports for accounts and audits whenever you need them.",
      },
    ],
    usedBy: ["Management", "Accounts", "Doctors"],
  },
];

export function findModule(slug: string): ModuleCard | undefined {
  return MODULES.find((module) => module.slug === slug);
}

export function moduleHref(module: Pick<ModuleCard, "slug">): string {
  return `/features/${module.slug}`;
}

export interface NavLink {
  href: string;
  label: string;
}

/** Main navigation of the platform site. */
export const MARKETING_NAV: NavLink[] = [
  { href: "/features", label: "Features" },
  { href: "/pricing", label: "Pricing" },
  { href: "/hospitals", label: "Find a hospital" },
  { href: "/doctors", label: "Find a doctor" },
  { href: "/security", label: "Security" },
  { href: "/about", label: "About" },
];
