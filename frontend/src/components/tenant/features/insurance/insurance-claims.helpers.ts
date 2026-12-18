import { z } from "zod";

/**
 * Pure helpers for the Insurance → Claims screens: labels, the list query,
 * the form and status-change schemas and the upload rules. Kept free of React
 * so they can be unit tested, and so the rules mirror the backend's in one
 * readable place.
 */

export const CLAIM_STATUSES = [
  "draft",
  "submitted",
  "under_review",
  "query_raised",
  "approved",
  "partially_approved",
  "rejected",
  "settled",
] as const;
export type ClaimStatus = (typeof CLAIM_STATUSES)[number];

export const CLAIM_STATUS_LABELS: Record<ClaimStatus, string> = {
  draft: "Draft",
  submitted: "Submitted",
  under_review: "Under Review",
  query_raised: "Query Raised",
  approved: "Approved",
  partially_approved: "Partially Approved",
  rejected: "Rejected",
  settled: "Settled",
};

export const CLAIM_TYPES = ["cashless", "reimbursement"] as const;
export type ClaimType = (typeof CLAIM_TYPES)[number];

export const CLAIM_TYPE_LABELS: Record<ClaimType, string> = {
  cashless: "Cashless",
  reimbursement: "Reimbursement",
};

export const CLAIM_DOCUMENT_TYPES = [
  "discharge_summary",
  "final_bill",
  "investigation_report",
  "prescription",
  "policy_copy",
  "id_proof",
  "pre_authorization",
  "query_response",
  "other",
] as const;
export type ClaimDocumentType = (typeof CLAIM_DOCUMENT_TYPES)[number];

export const CLAIM_DOCUMENT_TYPE_LABELS: Record<ClaimDocumentType, string> = {
  discharge_summary: "Discharge Summary",
  final_bill: "Final Bill",
  investigation_report: "Investigation Report",
  prescription: "Prescription",
  policy_copy: "Policy Copy",
  id_proof: "ID Proof",
  pre_authorization: "Pre-Authorization",
  query_response: "Query Response",
  other: "Other",
};

/** The action label offered for moving a claim into each status. */
export const CLAIM_STATUS_ACTION_LABELS: Record<ClaimStatus, string> = {
  draft: "Move to Draft",
  submitted: "Submit to Insurer",
  under_review: "Mark Under Review",
  query_raised: "Record Query",
  approved: "Record Approval",
  partially_approved: "Record Partial Approval",
  rejected: "Record Rejection",
  settled: "Record Settlement",
};

/**
 * Common insurers and TPAs, offered as suggestions only — the field takes any
 * text, and the patient's stored insurer is filled in first.
 */
export const INSURER_SUGGESTIONS = [
  "Star Health Insurance",
  "ICICI Lombard",
  "HDFC Ergo",
  "Niva Bupa",
  "Care Health",
  "Bajaj Allianz",
  "Aditya Birla Health",
  "Tata AIG",
  "New India Assurance",
  "United India Insurance",
] as const;

export const TPA_SUGGESTIONS = [
  "Medi Assist",
  "Paramount Health",
  "Vidal Health",
  "Raksha TPA",
  "MD India",
  "Health India TPA",
] as const;

export function isClaimStatus(value: string): value is ClaimStatus {
  return (CLAIM_STATUSES as readonly string[]).includes(value);
}

export function formatClaimStatus(status: string): string {
  return isClaimStatus(status) ? CLAIM_STATUS_LABELS[status] : status;
}

export function formatClaimType(type: string): string {
  return (CLAIM_TYPES as readonly string[]).includes(type)
    ? CLAIM_TYPE_LABELS[type as ClaimType]
    : type;
}

export function formatRupees(amount: number | null | undefined): string {
  if (amount === null || amount === undefined || !Number.isFinite(amount)) {
    return "—";
  }
  return `₹${amount.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
}

/** KPI style: ₹1.2L for lakhs, ₹85K for thousands, plain below that. */
export function formatRupeesCompact(amount: number | null | undefined): string {
  if (amount === null || amount === undefined || !Number.isFinite(amount)) {
    return "—";
  }
  if (Math.abs(amount) >= 100000) {
    return `₹${(amount / 100000).toFixed(1)}L`;
  }
  if (Math.abs(amount) >= 1000) {
    return `₹${(amount / 1000).toFixed(0)}K`;
  }
  return `₹${amount.toFixed(0)}`;
}

export function formatClaimDate(value: string | null | undefined): string {
  if (!value) return "N/A";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "N/A";
  return date.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 KB";
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function initialsOf(name: string): string {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .map((part) => part[0]?.toUpperCase() ?? "")
      .join("")
      .slice(0, 2) || "?"
  );
}

// ── List query ─────────────────────────────────────────────────────────────

export interface ClaimListFilters {
  search?: string;
  status?: string;
  claimType?: string;
  /** yyyy-mm-dd, inclusive. */
  fromDate?: string;
  /** yyyy-mm-dd, inclusive. */
  toDate?: string;
  page?: number;
  limit?: number;
  sortBy?: string;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Builds the nestjs-paginate query string. The date range filters the claim's
 * creation date and is inclusive of the whole "to" day.
 */
export function buildClaimListQuery(filters: ClaimListFilters): string {
  const query = new URLSearchParams();
  query.set("page", String(filters.page && filters.page > 0 ? filters.page : 1));
  query.set(
    "limit",
    String(filters.limit && filters.limit > 0 ? filters.limit : 10),
  );
  query.set("sortBy", filters.sortBy?.trim() || "createdAt:DESC");

  const search = filters.search?.trim();
  if (search) query.set("search", search);

  if (filters.status && filters.status !== "all" && isClaimStatus(filters.status)) {
    query.set("filter.status", `$eq:${filters.status}`);
  }
  if (
    filters.claimType &&
    (CLAIM_TYPES as readonly string[]).includes(filters.claimType)
  ) {
    query.set("filter.claimType", `$eq:${filters.claimType}`);
  }

  const from = filters.fromDate && ISO_DATE.test(filters.fromDate) ? filters.fromDate : "";
  const to = filters.toDate && ISO_DATE.test(filters.toDate) ? filters.toDate : "";
  const fromBound = from ? `${from}T00:00:00` : "";
  const toBound = to ? `${to}T23:59:59.999` : "";
  if (fromBound && toBound) {
    query.set("filter.createdAt", `$btw:${fromBound},${toBound}`);
  } else if (fromBound) {
    query.set("filter.createdAt", `$gte:${fromBound}`);
  } else if (toBound) {
    query.set("filter.createdAt", `$lte:${toBound}`);
  }

  return `?${query.toString()}`;
}

// ── Claim form ─────────────────────────────────────────────────────────────

/** The patient profile's rule for the same number, and the API's. */
const POLICY_NUMBER_REGEX = /^[A-Za-z0-9][A-Za-z0-9 ./-]*$/;

const optionalText = (max: number, label: string) =>
  z
    .string()
    .trim()
    .max(max, `${label} must be ${max} characters or fewer`)
    .optional()
    .or(z.literal(""));

export const claimFormSchema = z.object({
  patientId: z.string().min(1, "Select a patient"),
  policyNumber: z
    .string()
    .trim()
    .min(1, "Policy number is required")
    .max(120, "Policy number must be 120 characters or fewer")
    .regex(
      POLICY_NUMBER_REGEX,
      "Policy number can contain only letters, digits, spaces and - / .",
    ),
  insurerName: z
    .string()
    .trim()
    .min(1, "Insurance provider is required")
    .max(160, "Insurance provider must be 160 characters or fewer"),
  tpaName: optionalText(160, "TPA"),
  claimType: z.enum(CLAIM_TYPES, { message: "Select the claim type" }),
  admissionReference: optionalText(64, "Admission ID"),
  invoiceId: z.string().optional(),
  diagnosisCode: z
    .string()
    .trim()
    .min(1, "Diagnosis code is required")
    .max(32, "Diagnosis code must be 32 characters or fewer"),
  diagnosis: z
    .string()
    .trim()
    .min(1, "Diagnosis is required")
    .max(500, "Diagnosis must be 500 characters or fewer"),
  doctorId: z.string().min(1, "Select the treating doctor"),
  claimedAmount: z
    .string()
    .trim()
    .min(1, "Claim amount is required")
    .refine((value) => /^\d+(\.\d{1,2})?$/.test(value), {
      message: "Enter an amount in rupees, up to 2 decimals",
    })
    .refine((value) => Number(value) >= 1, {
      message: "Claim amount must be at least ₹1",
    })
    .refine((value) => Number(value) <= 9999999999.99, {
      message: "Claim amount is too large",
    }),
  remarks: optionalText(4000, "Remarks"),
});

export type ClaimFormValues = z.infer<typeof claimFormSchema>;

export const EMPTY_CLAIM_FORM: ClaimFormValues = {
  patientId: "",
  policyNumber: "",
  insurerName: "",
  tpaName: "",
  claimType: "cashless",
  admissionReference: "",
  invoiceId: "",
  diagnosisCode: "",
  diagnosis: "",
  doctorId: "",
  claimedAmount: "",
  remarks: "",
};

export interface ClaimPayload {
  patientId: string;
  policyNumber: string;
  insurerName: string;
  tpaName: string | null;
  claimType: ClaimType;
  admissionReference: string | null;
  invoiceId: string | null;
  diagnosisCode: string;
  diagnosis: string;
  doctorId: string;
  claimedAmount: number;
  remarks: string | null;
  submit: boolean;
}

const blankToNull = (value: string | undefined) => {
  const trimmed = value?.trim() ?? "";
  return trimmed === "" ? null : trimmed;
};

export function toClaimPayload(
  values: ClaimFormValues,
  submit: boolean,
): ClaimPayload {
  return {
    patientId: values.patientId,
    policyNumber: values.policyNumber.trim(),
    insurerName: values.insurerName.trim(),
    tpaName: blankToNull(values.tpaName),
    claimType: values.claimType,
    admissionReference: blankToNull(values.admissionReference),
    invoiceId: blankToNull(values.invoiceId),
    diagnosisCode: values.diagnosisCode.trim().toUpperCase(),
    diagnosis: values.diagnosis.trim(),
    doctorId: values.doctorId,
    claimedAmount: Number(values.claimedAmount),
    remarks: blankToNull(values.remarks),
    submit,
  };
}

/**
 * Fields the patient's record can prefill. Only empty fields are filled, so
 * switching patient never overwrites what the desk already typed.
 */
export function prefillFromPatient(
  current: Pick<ClaimFormValues, "insurerName" | "policyNumber">,
  patient: { insuranceProvider: string | null; policyNumber: string | null },
): Partial<Pick<ClaimFormValues, "insurerName" | "policyNumber">> {
  const next: Partial<Pick<ClaimFormValues, "insurerName" | "policyNumber">> = {};
  if (!current.insurerName.trim() && patient.insuranceProvider?.trim()) {
    next.insurerName = patient.insuranceProvider.trim();
  }
  if (!current.policyNumber.trim() && patient.policyNumber?.trim()) {
    next.policyNumber = patient.policyNumber.trim();
  }
  return next;
}

const SERVER_FIELD_PATTERNS: Array<[RegExp, keyof ClaimFormValues]> = [
  [/policy number/i, "policyNumber"],
  [/insurance provider|insurerName/i, "insurerName"],
  [/tpaName|\bTPA\b/i, "tpaName"],
  // Before "patient": the invoice message mentions the patient too.
  [/linked invoice|invoiceId/i, "invoiceId"],
  [/treating doctor|doctorId/i, "doctorId"],
  [/patient/i, "patientId"],
  [/claimedAmount|claim amount/i, "claimedAmount"],
  [/diagnosisCode/i, "diagnosisCode"],
  [/diagnosis/i, "diagnosis"],
  [/admissionReference|admission/i, "admissionReference"],
  [/remarks/i, "remarks"],
];

/** Maps a backend validation message to the form field it is about. */
export function mapClaimServerError(
  message: string,
): { field: keyof ClaimFormValues; message: string } | null {
  for (const [pattern, field] of SERVER_FIELD_PATTERNS) {
    if (pattern.test(message)) return { field, message };
  }
  return null;
}

// ── Status changes ─────────────────────────────────────────────────────────

const optionalAmount = z
  .string()
  .trim()
  .refine((value) => value === "" || /^\d+(\.\d{1,2})?$/.test(value), {
    message: "Enter an amount in rupees, up to 2 decimals",
  });

export function createStatusChangeSchema(amounts: {
  claimedAmount: number;
  approvedAmount: number | null;
}) {
  return z
    .object({
      status: z.enum(CLAIM_STATUSES),
      approvedAmount: optionalAmount,
      settledAmount: optionalAmount,
      settlementReference: z.string().trim().max(120).optional().or(z.literal("")),
      remarks: z.string().trim().max(4000, "Remarks are too long"),
    })
    .superRefine((values, ctx) => {
      const approved = values.approvedAmount === "" ? null : Number(values.approvedAmount);
      const settled = values.settledAmount === "" ? null : Number(values.settledAmount);

      if (
        (values.status === "rejected" || values.status === "query_raised") &&
        !values.remarks
      ) {
        ctx.addIssue({
          code: "custom",
          path: ["remarks"],
          message:
            values.status === "rejected"
              ? "Enter the reason the insurer gave"
              : "Enter the query raised by the insurer",
        });
      }
      if (values.status === "approved" && approved !== null) {
        if (approved <= 0 || approved > amounts.claimedAmount) {
          ctx.addIssue({
            code: "custom",
            path: ["approvedAmount"],
            message: "Must be above zero and not more than the claimed amount",
          });
        }
      }
      if (values.status === "partially_approved") {
        if (approved === null || approved <= 0 || approved >= amounts.claimedAmount) {
          ctx.addIssue({
            code: "custom",
            path: ["approvedAmount"],
            message: "Enter an amount above zero and below the claimed amount",
          });
        }
      }
      if (values.status === "settled" && settled !== null) {
        const ceiling = amounts.approvedAmount ?? amounts.claimedAmount;
        if (settled <= 0 || settled > ceiling) {
          ctx.addIssue({
            code: "custom",
            path: ["settledAmount"],
            message: "Must be above zero and not more than the approved amount",
          });
        }
      }
    });
}

export type StatusChangeValues = z.infer<ReturnType<typeof createStatusChangeSchema>>;

export interface StatusChangePayload {
  status: ClaimStatus;
  approvedAmount?: number;
  settledAmount?: number;
  settlementReference?: string;
  remarks?: string;
}

export function toStatusChangePayload(values: StatusChangeValues): StatusChangePayload {
  const payload: StatusChangePayload = { status: values.status };
  if (
    (values.status === "approved" || values.status === "partially_approved") &&
    values.approvedAmount !== ""
  ) {
    payload.approvedAmount = Number(values.approvedAmount);
  }
  if (values.status === "settled") {
    if (values.settledAmount !== "") payload.settledAmount = Number(values.settledAmount);
    if (values.settlementReference?.trim()) {
      payload.settlementReference = values.settlementReference.trim();
    }
  }
  if (values.remarks.trim()) payload.remarks = values.remarks.trim();
  return payload;
}

// ── Uploads ────────────────────────────────────────────────────────────────

export const CLAIM_DOCUMENT_MAX_BYTES = 10 * 1024 * 1024;
export const CLAIM_DOCUMENT_ACCEPT =
  ".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp";

const ACCEPTED_EXTENSIONS: Record<string, string> = {
  pdf: "application/pdf",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
};

/** Same rules as the server, checked before a byte is sent. */
export function validateClaimDocumentFile(file: {
  name: string;
  size: number;
  type: string;
}): string | null {
  const extension = file.name.split(".").pop()?.toLowerCase() ?? "";
  const expectedType = ACCEPTED_EXTENSIONS[extension];
  if (!expectedType || (file.type && file.type !== expectedType)) {
    return `${file.name}: upload a PDF, JPG, PNG or WebP file`;
  }
  if (file.size <= 0) {
    return `${file.name}: the file is empty`;
  }
  if (file.size > CLAIM_DOCUMENT_MAX_BYTES) {
    return `${file.name}: the file is larger than 10 MB`;
  }
  return null;
}

/** A best guess at the document type from its file name, editable after. */
export function guessClaimDocumentType(fileName: string): ClaimDocumentType {
  const name = fileName.toLowerCase();
  if (/discharge/.test(name)) return "discharge_summary";
  if (/bill|invoice|receipt/.test(name)) return "final_bill";
  if (/report|lab|scan|x-?ray|mri|ct\b|investigation/.test(name)) {
    return "investigation_report";
  }
  if (/prescription|rx/.test(name)) return "prescription";
  if (/policy/.test(name)) return "policy_copy";
  if (/aadhaar|aadhar|pan|passport|\bid\b|id[-_ ]?proof/.test(name)) return "id_proof";
  if (/pre[-_ ]?auth/.test(name)) return "pre_authorization";
  return "other";
}

/** The filename from a Content-Disposition header, if it carries one. */
export function fileNameFromContentDisposition(
  header: string | null,
  fallback: string,
): string {
  if (!header) return fallback;
  const star = /filename\*=UTF-8''([^;]+)/i.exec(header);
  if (star?.[1]) {
    try {
      return decodeURIComponent(star[1].trim());
    } catch {
      return fallback;
    }
  }
  const plain = /filename="?([^";]+)"?/i.exec(header);
  return plain?.[1]?.trim() || fallback;
}
