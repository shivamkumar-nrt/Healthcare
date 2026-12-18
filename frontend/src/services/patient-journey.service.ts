"use client";

import { clientApi } from "@/lib/client-api";

export type JourneyRecordCategory =
  | "CONSULT"
  | "PRESCRIPTION"
  | "PROCEDURE"
  | "COMMUNICATION"
  | "LAB"
  | "PAYMENT";

export type PreferredChannel = "WHATSAPP" | "SMS" | "CALL" | "EMAIL";

export type SeverityTier = "MILD" | "MODERATE" | "SEVERE";

export type CommunicationChannel =
  | "WHATSAPP"
  | "SMS"
  | "EMAIL"
  | "CALL"
  | "IN_APP";

export type CommunicationDirection = "INBOUND" | "OUTBOUND";

export type CommunicationPurpose = "CLINICAL" | "PROMOTIONAL";

export type DeliveryStatus =
  | "QUEUED"
  | "SENT"
  | "DELIVERED"
  | "READ"
  | "FAILED";

export interface JourneyConsent {
  whatsapp: boolean;
  promotional: boolean;
  capturedAt: string | null;
}

export interface JourneyHeader {
  id: string;
  uhid: string;
  fullName: string;
  avatar: string | null;
  age: number | null;
  gender: string | null;
  phone: string | null;
  phoneFamilyShared: boolean;
  consent: JourneyConsent;
  preferredChannel: PreferredChannel;
  preferredLanguage: string;
  /** When the patient first registered with this clinic. */
  registeredSince: string | null;
}

export interface JourneyGradePoint {
  assessedAt: string;
  grade: number | null;
}

export interface JourneyDiagnosis {
  name: string;
  code: string | null;
  severityTier: SeverityTier;
  gradeScale: string | null;
  gradeTrend: JourneyGradePoint[];
  gradeDelta: number | null;
}

export interface JourneyPackage {
  id: string;
  packageName: string;
  sittingsPurchased: number;
  sittingsCompleted: number;
  lastSittingDate: string | null;
  /** Last sitting plus the package's gap; null until a first sitting exists. */
  nextDueDate: string | null;
  expiryDate: string;
  status: string;
}

export interface JourneyMedication {
  name: string;
  safetyFlags: string[];
  /** How it is actually taken, off the latest prescription line. */
  regimen: string | null;
  /** Named monitoring, e.g. "LFT + lipids" — what the desk has to book. */
  monitoringLabs: string | null;
  daysSinceLastLab: number | null;
}

export interface JourneyRelation {
  patientId: string;
  uhid: string;
  fullName: string;
  relationship: string | null;
}

export interface JourneyVitals {
  recordedAt: string | null;
  bp: string | null;
  pulse: number | null;
  temp: string | null;
  weight: string | null;
  height: string | null;
  respiratoryRate: number | null;
  /** Weight change since the previous visit; null when there is no comparison. */
  weightDelta: number | null;
  previousBp: string | null;
}

export interface JourneyLabResult {
  paramName: string;
  value: string;
  unit: string;
  refRange: string;
  flag: string;
  reportedAt: string | null;
}

export interface JourneyProcedureHistory {
  name: string;
  date: string | null;
  status: string | null;
}

export interface JourneySidebar {
  /** Anything the patient reacts to. Shown as a warning, never buried. */
  allergies: string[];
  /** Conditions on record (intake ticks + clinician entries), under Safety flags. */
  medicalHistory: string[];
  vitals: JourneyVitals | null;
  /** Out-of-range results only, worst first. */
  abnormalLabs: JourneyLabResult[];
  /** Attendance, not record count — the register also holds labs and messages. */
  totalVisits: number;
  noShowCount: number;
  chiefComplaints: string[];
  procedures: JourneyProcedureHistory[];
  diagnoses: JourneyDiagnosis[];
  activePackage: JourneyPackage | null;
  medications: JourneyMedication[];
  relations: JourneyRelation[];
  canViewBilling: boolean;
}

export interface JourneyAiPoint {
  id: string;
  monthTag: string;
  text: string;
  sourceType: string;
  sourceRecordId: string | null;
}

export interface JourneyAiHistory {
  points: JourneyAiPoint[];
  generatedAt: string | null;
  stale: boolean;
  provider: string;
  model: string;
}

export interface JourneyEscalation {
  step: number;
  stage: "AGENT" | "DOCTOR" | "OUTCOME";
  actorName: string | null;
  note: string | null;
  occurredAt: string;
}

/**
 * `detail` is shaped per category — the register renders a different expanded
 * body for each — so it stays an index signature rather than a union that every
 * row would have to narrow.
 */
export interface JourneyRecord {
  id: string;
  category: JourneyRecordCategory;
  date: string;
  /** HH:mm in the clinic timezone; null when only the date is known. */
  time: string | null;
  title: string;
  statusMarker: string | null;
  detail: Record<string, unknown> | null;
}

export interface JourneyCounts {
  all: number;
  consultations: number;
  prescriptions: number;
  procedures: number;
  communications: number;
  labs: number;
  payments: number;
}

export interface PatientJourney {
  header: JourneyHeader;
  sidebar: JourneySidebar;
  aiHistory: JourneyAiHistory | null;
  records: JourneyRecord[];
  counts: JourneyCounts;
  /**
   * The clinic's last contact (YYYY-MM-DD): a call or message the clinic
   * logged, or a chat message either way. Null when there has been none.
   */
  lastContactDate?: string | null;
}

export interface JourneyPayment {
  id: string;
  date: string;
  item: string;
  mode: string;
  amount: number;
}

export interface JourneyLedgerSection {
  payments: JourneyPayment[];
  totalCount: number;
}

export interface JourneyLedger {
  consultations: JourneyLedgerSection;
  proceduresAndPackages: JourneyLedgerSection;
  pharmacy: JourneyLedgerSection;
  pendingAmount: number;
  currency: string;
}

export type LedgerSectionKey =
  | "consultations"
  | "proceduresAndPackages"
  | "pharmacy";

export interface MessageTemplate {
  key: string;
  label: string;
  purpose: CommunicationPurpose;
  body: string;
}

export interface ConsentInput {
  whatsappConsent: boolean;
  promotionalConsent: boolean;
  preferredChannel: PreferredChannel;
  preferredLanguage: string;
}

export interface LogCommunicationInput {
  channel: CommunicationChannel;
  direction: CommunicationDirection;
  purpose?: CommunicationPurpose;
  title: string;
  body?: string;
  templateKey?: string;
  conversionTag?: string;
}

export async function getPatientJourney(
  patientId: string,
): Promise<PatientJourney> {
  return clientApi<PatientJourney>(`/patients/${patientId}/journey`);
}

/** One medicine the pharmacy handed over. No prices: this is a clinical view. */
export interface PatientDispensedMedication {
  saleId: string;
  saleCode: string;
  date: string;
  medicineName: string;
  strength: string | null;
  qty: number;
  returnedQty: number;
  substitutedForName: string | null;
  consultationId: string | null;
  prescriptionId: string | null;
  doctorName: string | null;
}

/** What the pharmacy dispensed to the patient, newest first. */
export async function getPatientDispensedMedications(
  patientId: string,
  limit = 100,
): Promise<PatientDispensedMedication[]> {
  return clientApi<PatientDispensedMedication[]>(
    `/patients/${patientId}/dispensed-medications?limit=${limit}`,
  );
}

/**
 * Amounts live behind their own request: a user without billing permission gets
 * a 403 here rather than a journey payload with the figures stripped out.
 */
export async function getPatientLedger(
  patientId: string,
  section?: LedgerSectionKey,
): Promise<JourneyLedger> {
  const query = section ? `?section=${section}` : "";
  return clientApi<JourneyLedger>(
    `/patients/${patientId}/journey/billing${query}`,
  );
}

export async function regeneratePatientHistory(
  patientId: string,
): Promise<JourneyAiHistory> {
  return clientApi<JourneyAiHistory>(
    `/patients/${patientId}/journey/history/regenerate`,
    { method: "POST" },
  );
}

export async function updatePatientConsent(
  patientId: string,
  input: ConsentInput,
): Promise<JourneyConsent> {
  return clientApi<JourneyConsent>(`/patients/${patientId}/journey/consent`, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}

export async function getMessageTemplates(
  patientId: string,
): Promise<MessageTemplate[]> {
  return clientApi<MessageTemplate[]>(
    `/patients/${patientId}/journey/message-templates`,
  );
}

export async function logPatientCommunication(
  patientId: string,
  input: LogCommunicationInput,
): Promise<{ id: string }> {
  return clientApi<{ id: string }>(
    `/patients/${patientId}/journey/communications`,
    { method: "POST", body: JSON.stringify(input) },
  );
}

// ── Advised procedures & packages ──
// The estimate a doctor writes after a consultation, before anybody has paid.
// Kept in this service because it is read and acted on entirely from the
// patient record.

export type AdvisedPlanType = "PACKAGE" | "SINGLE";

/**
 * `ADVISED` is live. `PROVISIONAL` carries a discount or rate override big
 * enough to need the Director and cannot be billed. `CONVERTED` is locked.
 * `WITHDRAWN` is a delete that keeps the record.
 */
export type AdvisedPlanStatus =
  | "ADVISED"
  | "PROVISIONAL"
  | "CONVERTED"
  | "WITHDRAWN"
  | "EXPIRED"
  | "SUPERSEDED";

export interface AdvisedPlanItem {
  procedureId: string | null;
  name: string;
  sessions: number;
  rate: number;
  /** The catalogue price when the line was written; null on a free-text line. */
  catalogRate: number | null;
  gstPercent: number;
  taxTreatment: "exempt" | "taxable";
  /** Where on the body — a plan is written per area, not per service alone. */
  area: string | null;
  /** Weeks between sittings; null on a single-sitting line or a days interval. */
  intervalWeeks: number | null;
  /** Days between sittings, exactly as advised. Absent on older plans. */
  intervalDays?: number | null;
  /** Snapshotted, so a later catalogue edit cannot undo a gate already passed. */
  isInjectable: boolean;
}

/**
 * The saved package a package plan was advised from, with its price as it was
 * quoted. Such a plan is costed from this, not from its lines.
 */
export interface AdvisedPlanPackagePricing {
  packageId: string;
  packageCode: string | null;
  packageName: string;
  packagePrice: number;
  roomCharges: number;
  packageSubtotal: number;
  gstPercent: number;
  gstAmount: number;
  finalPrice: number;
  individualTotal: number;
  savings: number;
  /** GST picked on the plan from GST & Taxes, when it charges one (04-11-2026). */
  taxRateId?: string | null;
}

/** What was actually confirmed at the injectables gate, by whom and when. */
export interface AdvisedPlanInjectablesGate {
  acknowledgements: string[];
  acknowledgedByUserId: string;
  acknowledgedByName: string | null;
  acknowledgedAt: string;
}

export interface AdvisedPlan {
  id: string;
  /** Stable across every version of the same advice. */
  estimateNo: string;
  version: number;
  name: string;
  planType: AdvisedPlanType;
  items: AdvisedPlanItem[];
  /** Present when advised from a saved package — the plan's price comes from it. */
  packagePricing?: AdvisedPlanPackagePricing | null;
  packageValidity: string | null;
  discountPercent: string;
  status: AdvisedPlanStatus;
  advisedByUserId: string;
  advisedByName: string | null;
  advisedOn: string;
  /** How long the quote stands, as distinct from the package's own validity. */
  validTill: string;
  screeningCautions: string[];
  note: string | null;
  invoiceId: string | null;
  invoiceNumber: string | null;
  patientPackageId: string | null;
  /** Why the discount was given. Printed on the estimate. */
  discountReason: string | null;
  /** How the patient will pay; sets the discount cap (04-11-2026). */
  paymentPlan: string | null;
  /** Present only once the gate has been completed on an injectable plan. */
  injectablesGate: AdvisedPlanInjectablesGate | null;
  changeReason: string | null;
}

export interface AdvisedPlanItemInput {
  procedureId?: string | null;
  name: string;
  sessions: number;
  rate: number;
  area?: string | null;
  intervalWeeks?: number | null;
  /** Takes precedence over `intervalWeeks` — "10 days" is not whole weeks. */
  intervalDays?: number | null;
}

export interface AdvisedPlanInput {
  name: string;
  planType: AdvisedPlanType;
  items: AdvisedPlanItemInput[];
  /**
   * The saved package a package plan is advised from; the API prices the plan
   * from it. Omitted on a revision keeps the price already quoted.
   */
  procedurePackageId?: string | null;
  packageValidity?: string | null;
  discountPercent?: number;
  validTill?: string;
  screeningCautions?: string[];
  discountReason?: string;
  paymentPlan?: string;
  /** GST picked on a package plan from GST & Taxes (04-11-2026). */
  taxRateId?: string | null;
  /**
   * The four injectables statements, sent as confirmed. Required by the API
   * whenever any line on the plan is an injectable.
   */
  injectablesAcknowledgements?: string[];
}

export interface ConvertAdvisedPlanInput {
  amountNow: number;
  paymentMode: "UPI" | "Card" | "Cash";
  paymentPlan?: string;
}

export async function listAdvisedPlans(
  patientId: string,
): Promise<AdvisedPlan[]> {
  return clientApi<AdvisedPlan[]>(
    `/patients/${patientId}/journey/advised-plans`,
  );
}

export async function createAdvisedPlan(
  patientId: string,
  input: AdvisedPlanInput,
): Promise<AdvisedPlan> {
  return clientApi<AdvisedPlan>(`/patients/${patientId}/journey/advised-plans`, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

/** A revision is a new version, not an overwrite — hence the mandatory reason. */
export async function reviseAdvisedPlan(
  patientId: string,
  planId: string,
  input: AdvisedPlanInput & { changeReason: string },
): Promise<AdvisedPlan> {
  return clientApi<AdvisedPlan>(
    `/patients/${patientId}/journey/advised-plans/${planId}`,
    { method: "PUT", body: JSON.stringify(input) },
  );
}

export async function withdrawAdvisedPlan(
  patientId: string,
  planId: string,
  reason: string,
): Promise<AdvisedPlan> {
  return clientApi<AdvisedPlan>(
    `/patients/${patientId}/journey/advised-plans/${planId}`,
    { method: "DELETE", body: JSON.stringify({ reason }) },
  );
}

/** A Director's sign-off on a plan waiting for approval. */
export async function approveAdvisedPlan(
  patientId: string,
  planId: string,
): Promise<AdvisedPlan> {
  return clientApi<AdvisedPlan>(
    `/patients/${patientId}/journey/advised-plans/${planId}/approve`,
    { method: "POST" },
  );
}

export async function convertAdvisedPlan(

  patientId: string,
  planId: string,
  input: ConvertAdvisedPlanInput,
): Promise<AdvisedPlan> {
  return clientApi<AdvisedPlan>(
    `/patients/${patientId}/journey/advised-plans/${planId}/convert`,
    { method: "POST", body: JSON.stringify(input) },
  );
}
