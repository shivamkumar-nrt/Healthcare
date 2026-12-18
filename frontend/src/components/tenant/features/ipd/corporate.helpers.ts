import type { BillPayer, BillSummary } from "../../../../services/ipd-billing.service.ts";
import type {
  AdmissionSponsorState,
  Corporate,
  CorporateRelation,
  LinkCorporatePayload,
  Sponsor,
  UpsertCorporatePayload,
} from "../../../../services/ipd-corporate.service.ts";
import { CORPORATE_RELATIONS } from "../../../../services/ipd-corporate.service";
import { formatMoney } from "./billing.helpers";

/** Indian GSTIN, as the server checks it. */
export const GSTIN_PATTERN = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

const twoDecimals = (n: number) => Math.round(n * 100) === n * 100;

// ── The company list ──

export interface CorporateForm {
  id?: string;
  code: string;
  name: string;
  gstin: string;
  billingAddress: string;
  contactName: string;
  contactEmail: string;
  contactPhone: string;
  creditDays: string;
  isActive: boolean;
}

export const emptyCorporateForm = (): CorporateForm => ({
  code: "",
  name: "",
  gstin: "",
  billingAddress: "",
  contactName: "",
  contactEmail: "",
  contactPhone: "",
  creditDays: "30",
  isActive: true,
});

export function corporateToForm(c: Corporate): CorporateForm {
  return {
    id: c.id,
    code: c.code,
    name: c.name,
    gstin: c.gstin ?? "",
    billingAddress: c.billingAddress ?? "",
    contactName: c.contactName ?? "",
    contactEmail: c.contactEmail ?? "",
    contactPhone: c.contactPhone ?? "",
    creditDays: String(c.creditDays),
    isActive: c.isActive,
  };
}

export function corporateFormProblem(form: CorporateForm): string | null {
  const code = form.code.trim();
  if (code.length < 2 || code.length > 30) return "The code needs 2 to 30 characters.";
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(code)) return "The code can hold letters, numbers, - and _ only.";
  const name = form.name.trim();
  if (name.length < 3 || name.length > 150) return "The company name needs 3 to 150 characters.";
  const gstin = form.gstin.trim().toUpperCase();
  if (gstin && !GSTIN_PATTERN.test(gstin)) return "The GSTIN is not in the right format.";
  if (form.billingAddress.length > 500) return "Keep the address under 500 characters.";
  const email = form.contactEmail.trim();
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return "Enter a valid email.";
  const phone = form.contactPhone.trim();
  if (phone && !/^[0-9+\-() ]{6,20}$/.test(phone)) return "Enter a valid phone number.";
  const days = Number(form.creditDays);
  if (form.creditDays.trim() === "" || !Number.isInteger(days) || days < 0 || days > 365) {
    return "Credit days must be a whole number from 0 to 365.";
  }
  return null;
}

const optional = (value: string) => (value.trim() ? value.trim() : undefined);

export function corporateFormPayload(form: CorporateForm): UpsertCorporatePayload {
  const payload: UpsertCorporatePayload = {
    code: form.code.trim().toUpperCase(),
    name: form.name.trim(),
    creditDays: Number(form.creditDays),
    isActive: form.isActive,
  };
  if (form.id) payload.id = form.id;
  const gstin = optional(form.gstin)?.toUpperCase();
  if (gstin) payload.gstin = gstin;
  const billingAddress = optional(form.billingAddress);
  if (billingAddress) payload.billingAddress = billingAddress;
  const contactName = optional(form.contactName);
  if (contactName) payload.contactName = contactName;
  const contactEmail = optional(form.contactEmail);
  if (contactEmail) payload.contactEmail = contactEmail;
  const contactPhone = optional(form.contactPhone);
  if (contactPhone) payload.contactPhone = contactPhone;
  return payload;
}

// ── A sponsor on a stay ──

export interface SponsorForm {
  corporateId: string;
  employeeId: string;
  relation: CorporateRelation;
  employeeName: string;
  authorisationRef: string;
  coverLimit: string;
}

export const emptySponsorForm = (): SponsorForm => ({
  corporateId: "",
  employeeId: "",
  relation: "Self",
  employeeName: "",
  authorisationRef: "",
  coverLimit: "",
});

export function sponsorFormProblem(form: SponsorForm): string | null {
  if (!form.corporateId) return "Choose the company.";
  const employeeId = form.employeeId.trim();
  if (!employeeId || employeeId.length > 50) return "Enter the employee id.";
  if (!(CORPORATE_RELATIONS as readonly string[]).includes(form.relation)) return "Choose who the patient is to the employee.";
  if (form.relation !== "Self" && !form.employeeName.trim()) return "Enter the employee’s name: the patient is a dependant.";
  if (form.coverLimit.trim()) {
    const limit = Number(form.coverLimit.replace(/,/g, ""));
    if (!Number.isFinite(limit) || limit < 1 || !twoDecimals(limit)) return "Enter a cover limit of at least ₹1, or leave it empty.";
  }
  return null;
}

export function sponsorFormPayload(form: SponsorForm): LinkCorporatePayload {
  const payload: LinkCorporatePayload = {
    corporateId: form.corporateId,
    employeeId: form.employeeId.trim(),
    relation: form.relation,
  };
  if (form.relation !== "Self" && form.employeeName.trim()) payload.employeeName = form.employeeName.trim();
  if (form.authorisationRef.trim()) payload.authorisationRef = form.authorisationRef.trim();
  if (form.coverLimit.trim()) payload.coverLimit = Number(form.coverLimit.replace(/,/g, ""));
  return payload;
}

const RELATION_WORDS: Record<string, string> = {
  Spouse: "Spouse",
  Child: "Child",
  Parent: "Parent",
  Other: "Dependant",
};

/** "Employee EMP-1" or "Spouse of R. Mehta (EMP-1)". */
export function describeSponsor(s: Pick<Sponsor, "employeeId" | "employeeName" | "relation">): string {
  if (s.relation === "Self") return `Employee ${s.employeeId}`;
  return `${RELATION_WORDS[s.relation] ?? "Dependant"} of ${s.employeeName ?? "the employee"} (${s.employeeId})`;
}

/** How much of the company's cover the stay has used, in words. */
export function coverText(state: Pick<AdmissionSponsorState, "active" | "billedToCompany" | "limitLeft">): string {
  if (!state.active) return "";
  if (state.active.coverLimit === null) {
    return state.billedToCompany > 0
      ? `No limit. ${formatMoney(state.billedToCompany)} billed to the company so far.`
      : "No limit: the company pays every bill in full.";
  }
  const left = state.limitLeft ?? 0;
  return left > 0
    ? `${formatMoney(state.billedToCompany)} billed of a ${formatMoney(state.active.coverLimit)} limit; ${formatMoney(left)} left.`
    : `The ${formatMoney(state.active.coverLimit)} limit is used up. Further bills are the patient’s.`;
}

// ── Collecting ──

export interface PayerChoice {
  payer: BillPayer;
  label: string;
  due: number;
}

/** Who can still pay on this bill, and how much each owes. */
export function payerChoices(bill: BillSummary): PayerChoice[] {
  if (bill.payerType !== "Corporate") {
    return bill.due > 0.004 ? [{ payer: "Patient", label: "Patient", due: bill.due }] : [];
  }
  const choices: PayerChoice[] = [];
  if (bill.corporateDue > 0.004) {
    choices.push({ payer: "Corporate", label: bill.billToName ?? "Company", due: bill.corporateDue });
  }
  if (bill.patientDue > 0.004) choices.push({ payer: "Patient", label: "Patient", due: bill.patientDue });
  return choices;
}

/** "Due 09 Jan 2027", "Due today" or "12 days overdue". */
export function receivableAge(r: { dueDate: string; daysOverdue: number }, today: string): string {
  if (r.daysOverdue > 0) return `${r.daysOverdue} ${r.daysOverdue === 1 ? "day" : "days"} overdue`;
  if (r.dueDate === today) return "Due today";
  const [y, m, d] = r.dueDate.split("-").map(Number);
  const label = new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
  return `Due ${label}`;
}
