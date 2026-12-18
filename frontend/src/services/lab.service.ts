"use client";

import { ApiEndpoints } from "@/config/api";
import { clientApi, clientPaginatedApi } from "@/lib/client-api";
import type { PaginatedData } from "@/types/api";

export const testCategories = [
  "Hematology",
  "Biochemistry",
  "Microbiology",
  "Immunology",
  "Pathology",
  "Radiology",
  "Cardiology",
  "Endocrinology",
  "Urology",
  "Serology",
] as const;

export const sampleTypes = [
  "Blood",
  "Urine",
  "Stool",
  "Sputum",
  "Swab",
  "Tissue",
  "CSF",
  "Synovial Fluid",
  "Serum",
  "Plasma",
  "N/A",
] as const;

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
  /** The GST & Taxes entry it is charged at; none is exempt. */
  taxRateId?: string | null;
  gstPercent?: number;
  taxTreatment?: string;
  tatHours: number;
  parameters: TestParameter[];
  instructions: string;
  isActive: boolean;
  isPanel: boolean;
  panelTests: string[];
  createdDate: string;
  homeCollection: boolean;
  fastingRequired: boolean;
  reportFormat: "Numeric" | "Descriptive" | "Image";
}

export type LabOrderStatus =
  | "Pending"
  | "Sample Collected"
  | "Processing"
  | "Completed"
  | "Report Ready"
  | "Report Sent"
  | "Delivered"
  | "Cancelled";

export type LabOrderTimelineEventType =
  | "StatusChange"
  | "ResultsVerified"
  | "ReportGenerated"
  | "ReportSent"
  | "AiExtraction";

export interface LabOrderTimelineEntry {
  id: string;
  eventType: LabOrderTimelineEventType;
  status: string | null;
  channel: string | null;
  recipientType: string | null;
  detail: string | null;
  performedBy: string | null;
  timestamp: string;
}

export type LabOrderPriority = "Routine" | "Urgent" | "STAT";

export interface LabOrderResult {
  paramName: string;
  value: string;
  unit: string;
  refRange: string;
  flag: "Normal" | "High" | "Low" | "Critical";
}

export interface LabOrderTest {
  testId: string;
  testName: string;
  shortName: string;
  price: number;
  status: LabOrderStatus;
  /** When this test was verified; null while its results are still open. */
  verifiedAt?: string | null;
  /** Where it was done: the clinic's lab, or an outside lab. */
  source?: "IN_HOUSE" | "EXTERNAL";
  externalLabName?: string | null;
  externalReportDate?: string | null;
  /** The outside lab's own report, to view beside the values. */
  externalReportUrl?: string | null;
  /** That report on the patient's record (to read its results into a table). */
  externalDocumentId?: string | null;
  results?: LabOrderResult[];
}

export interface LabOrder {
  id: string;
  patientId: string;
  patientName: string;
  patientAge: number | null;
  patientPhone?: string | null;
  patientGender: string | null;
  doctorId: string;
  doctorName: string;
  consultationId: string | null;
  orderDate: string;
  sampleCollectedDate: string | null;
  completedDate: string | null;
  deliveredDate: string | null;
  reportReadyAt: string | null;
  reportSentAt: string | null;
  verifiedBy: string | null;
  orderTimeline?: LabOrderTimelineEntry[];
  status: LabOrderStatus;
  priority: LabOrderPriority;
  tests: LabOrderTest[];
  sampleId: string | null;
  collectedBy: string | null;
  subtotal: number;
  discount: number;
  totalAmount: number;
  paymentStatus: "Paid" | "Pending" | "Partial";
  /** The Lab Instructions - the doctor's, read-only to the lab. */
  notes: string;
  clinicalNotes: string;
  /** What the lab observed; printed on the report under the results. */
  labObservations: string;
  reportFileUrl: string | null;
  reportFileName: string | null;
  reportUploadedAt: string | null;
  /** When the ordering doctor marked the report received, if they have. */
  reportAcknowledgedAt?: string | null;
  reportAcknowledgedByName?: string | null;
}

export type SampleStatus =
  | "Pending Collection"
  | "Collected"
  | "In Transit"
  | "Received at Lab"
  | "Processing"
  | "Completed"
  // The order's report stages; a sample follows its order, never set by hand.
  | "Report Ready"
  | "Report Sent"
  | "Delivered"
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
  patientAge: number | null;
  patientGender: string | null;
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

export interface LabDashboardTrendPoint {
  date: string;
  orders: number;
  completed: number;
}

export interface LabDashboardDistributionItem {
  name: string;
  value: number;
}

export interface LabDashboardTatItem {
  category: string;
  avgTAT: number;
}

export interface LabPendingReportItem {
  id: string;
  patient: string;
  test: string;
  sample: string;
  time: string;
  priority: LabOrderPriority;
}

export interface LabDashboard {
  todaysOrders: number;
  pendingReports: number;
  averageTatHours: number;
  completedToday: number;
  activeTests: number;
  samplesInTransit: number;
  criticalResults: number;
  todayRevenue: number;
  ordersTrend: LabDashboardTrendPoint[];
  testCategoryDistribution: LabDashboardDistributionItem[];
  tatByCategory: LabDashboardTatItem[];
  pendingReportItems: LabPendingReportItem[];
}

export interface LabMetaOption {
  id: string;
  name: string;
  age?: number | null;
  gender?: string | null;
}

export interface ListLabFilters {
  search?: string;
  status?: string;
  category?: string;
  priority?: string;
  consultationId?: string;
  /** A patient's orders, e.g. their earlier tests for a retest. */
  patientId?: string;
  sampleType?: string;
  type?: string;
  page?: number;
  limit?: number;
  sortBy?: string;
  sortOrder?: "ASC" | "DESC";
}

export interface SaveLabResultsPayload {
  tests: Array<{
    testId: string;
    results: Array<{
      paramName: string;
      value: string;
    }>;
  }>;
  /** Left out, the saved observations stay as they are. */
  labObservations?: string;
}

export interface LabAiExtractResult {
  tests: Array<{
    testId: string;
    results: Array<{
      paramName: string;
      value: string;
    }>;
  }>;
  source?: string;
}

export interface LabExportResponse {
  fileName: string;
  mimeType: string;
  contentBase64: string;
}

function buildQuery(filters: ListLabFilters): string {
  const params = new URLSearchParams();
  if (filters.search?.trim()) {
    params.set("search", filters.search.trim());
  }
  if (filters.status && filters.status !== "all") {
    params.set("filter.status", `$eq:${filters.status}`);
  }
  if (filters.category && filters.category !== "all") {
    params.set("filter.category", `$eq:${filters.category}`);
  }
  if (filters.priority && filters.priority !== "all") {
    params.set("filter.priority", `$eq:${filters.priority}`);
  }
  if (filters.consultationId?.trim()) {
    params.set("filter.consultationId", `$eq:${filters.consultationId.trim()}`);
  }
  if (filters.patientId?.trim()) {
    params.set("filter.patientId", `$eq:${filters.patientId.trim()}`);
  }
  if (filters.sampleType && filters.sampleType !== "all") {
    params.set("filter.sampleType", `$eq:${filters.sampleType}`);
  }
  if (filters.type && filters.type !== "all") {
    if (filters.type === "panel") {
      params.set("filter.isPanel", "$eq:true");
    }
    if (filters.type === "individual") {
      params.set("filter.isPanel", "$eq:false");
    }
  }
  if (filters.page) {
    params.set("page", String(filters.page));
  }
  if (filters.limit) {
    params.set("limit", String(filters.limit));
  }
  if (filters.sortBy) {
    params.set("sortBy", `${filters.sortBy}:${filters.sortOrder ?? "DESC"}`);
  }
  const query = params.toString();
  return query ? `?${query}` : "";
}

function downloadBase64File(response: LabExportResponse) {
  const binary = window.atob(response.contentBase64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  const url = URL.createObjectURL(
    new Blob([bytes], { type: response.mimeType }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = response.fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export interface LabReportSettings {
  reportColor: string;
  labName: string | null;
  logoUrl: string | null;
  showWatermark: boolean;
  labEmail: string | null;
  labPhone: string | null;
}

export const labService = {
  getDashboard() {
    return clientApi<LabDashboard>(ApiEndpoints.Lab.Dashboard, {
      method: "GET",
    });
  },
  listPatients() {
    return clientApi<LabMetaOption[]>(ApiEndpoints.Lab.Patients, { method: "GET" });
  },
  listDoctors() {
    return clientApi<LabMetaOption[]>(ApiEndpoints.Lab.Doctors, { method: "GET" });
  },
  listCategories() {
    return clientApi<string[]>(ApiEndpoints.Lab.Categories, { method: "GET" });
  },
  getReportSettings() {
    return clientApi<LabReportSettings>(ApiEndpoints.Lab.ReportSettings, {
      method: "GET",
    });
  },
  updateReportSettings(payload: LabReportSettings) {
    return clientApi<LabReportSettings>(ApiEndpoints.Lab.ReportSettings, {
      method: "PUT",
      body: JSON.stringify(payload),
    });
  },
  listSampleTypes() {
    return clientApi<string[]>(ApiEndpoints.Lab.SampleTypes, { method: "GET" });
  },
  listTests(filters: ListLabFilters = {}) {
    return clientPaginatedApi<LabTest>(
      `${ApiEndpoints.Lab.Tests}${buildQuery(filters)}`,
      { method: "GET" },
    );
  },
  exportTests(filters: ListLabFilters = {}) {
    return clientApi<LabExportResponse>(
      `${ApiEndpoints.Lab.TestsExport}${buildQuery(filters)}`,
      { method: "GET" },
    );
  },
  async downloadTestsExport(filters: ListLabFilters = {}) {
    downloadBase64File(await this.exportTests(filters));
  },
  getTestById(id: string) {
    return clientApi<LabTest>(ApiEndpoints.Lab.TestById(id), { method: "GET" });
  },
  createTest(payload: Omit<LabTest, "id" | "createdDate">) {
    return clientApi<LabTest>(ApiEndpoints.Lab.Tests, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },
  updateTest(id: string, payload: Omit<LabTest, "id" | "createdDate">) {
    return clientApi<LabTest>(ApiEndpoints.Lab.TestById(id), {
      method: "PUT",
      body: JSON.stringify(payload),
    });
  },
  updateTestStatus(id: string, isActive: boolean) {
    return clientApi<LabTest>(ApiEndpoints.Lab.TestStatus(id), {
      method: "PATCH",
      body: JSON.stringify({ isActive }),
    });
  },
  listOrders(filters: ListLabFilters = {}) {
    return clientPaginatedApi<LabOrder>(
      `${ApiEndpoints.Lab.Orders}${buildQuery(filters)}`,
      { method: "GET" },
    );
  },
  exportOrders(filters: ListLabFilters = {}) {
    return clientApi<LabExportResponse>(
      `${ApiEndpoints.Lab.OrdersExport}${buildQuery(filters)}`,
      { method: "GET" },
    );
  },
  async downloadOrdersExport(filters: ListLabFilters = {}) {
    downloadBase64File(await this.exportOrders(filters));
  },
  getOrderById(id: string) {
    return clientApi<LabOrder>(ApiEndpoints.Lab.OrderById(id), { method: "GET" });
  },
  createOrder(payload: {
    patientId: string;
    doctorId: string;
    consultationId?: string;
    orderDate?: string;
    priority: LabOrderPriority;
    tests: Array<{ testId: string }>;
    discount?: number;
    paymentStatus?: "Paid" | "Pending" | "Partial";
    notes?: string;
    clinicalNotes?: string;
  }) {
    return clientApi<LabOrder>(ApiEndpoints.Lab.Orders, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },
  updateOrder(
    id: string,
    payload: {
      patientId: string;
      doctorId: string;
      consultationId?: string;
      orderDate?: string;
      priority: LabOrderPriority;
      tests: Array<{ testId: string }>;
      discount?: number;
      paymentStatus?: "Paid" | "Pending" | "Partial";
      notes?: string;
      clinicalNotes?: string;
    },
  ) {
    return clientApi<LabOrder>(ApiEndpoints.Lab.OrderById(id), {
      method: "PUT",
      body: JSON.stringify(payload),
    });
  },
  updateOrderStatus(
    id: string,
    status: LabOrderStatus,
    extra?: { labObservations?: string },
  ) {
    return clientApi<LabOrder>(ApiEndpoints.Lab.OrderStatus(id), {
      method: "PATCH",
      body: JSON.stringify({ status, ...extra }),
    });
  },
  /** The ordering doctor marks the report received; the lab status stays. */
  acknowledgeReport(id: string, note?: string) {
    return clientApi<LabOrder>(ApiEndpoints.Lab.OrderAcknowledge(id), {
      method: "POST",
      body: JSON.stringify(note ? { note } : {}),
    });
  },
  sendReport(id: string, recipients?: ("patient" | "doctor")[]) {

    return clientApi<LabOrder>(ApiEndpoints.Lab.OrderReportSend(id), {
      method: "POST",
      body: JSON.stringify(recipients ? { recipients } : {}),
    });
  },
  listSamples(filters: ListLabFilters = {}) {
    return clientPaginatedApi<Sample>(
      `${ApiEndpoints.Lab.Samples}${buildQuery(filters)}`,
      { method: "GET" },
    );
  },
  exportSamples(filters: ListLabFilters = {}) {
    return clientApi<LabExportResponse>(
      `${ApiEndpoints.Lab.SamplesExport}${buildQuery(filters)}`,
      { method: "GET" },
    );
  },
  async downloadSamplesExport(filters: ListLabFilters = {}) {
    downloadBase64File(await this.exportSamples(filters));
  },
  getSampleById(id: string) {
    return clientApi<Sample>(ApiEndpoints.Lab.SampleById(id), { method: "GET" });
  },
  updateSampleStatus(
    id: string,
    payload: {
      status: SampleStatus;
      collectionSite?: Sample["collectionSite"];
      collectedBy?: string;
      temperature?: string;
      volume?: string;
      notes?: string;
      rejectionReason?: string;
    },
  ) {
    return clientApi<Sample>(ApiEndpoints.Lab.SampleStatus(id), {
      method: "PATCH",
      body: JSON.stringify(payload),
    });
  },
  listResults(filters: ListLabFilters = {}) {
    return clientPaginatedApi<LabOrder>(
      `${ApiEndpoints.Lab.Results}${buildQuery(filters)}`,
      { method: "GET" },
    );
  },
  exportResults(filters: ListLabFilters = {}) {
    return clientApi<LabExportResponse>(
      `${ApiEndpoints.Lab.ResultsExport}${buildQuery(filters)}`,
      { method: "GET" },
    );
  },
  async downloadResultsExport(filters: ListLabFilters = {}) {
    downloadBase64File(await this.exportResults(filters));
  },
  getResultsByOrderId(orderId: string) {
    return clientApi<LabOrder>(ApiEndpoints.Lab.ResultByOrderId(orderId), {
      method: "GET",
    });
  },
  saveResults(orderId: string, payload: SaveLabResultsPayload) {
    return clientApi<LabOrder>(ApiEndpoints.Lab.ResultByOrderId(orderId), {
      method: "PUT",
      body: JSON.stringify(payload),
    });
  },
  /**
   * Verifies the tests that are ready — the chosen ones, or every test with
   * results. Until the last test is verified this sends an interim report.
   */
  verifyResults(orderId: string, testIds?: string[]) {
    return clientApi<LabOrder>(ApiEndpoints.Lab.VerifyResults(orderId), {
      method: "PATCH",
      body: JSON.stringify(testIds?.length ? { testIds } : {}),
    });
  },
  aiExtractResults(orderId: string, file: File) {
    const formData = new FormData();
    formData.append("file", file);
    return clientApi<LabAiExtractResult>(
      ApiEndpoints.Lab.ResultAiExtract(orderId),
      { method: "POST", body: formData },
    );
  },
  uploadOrderReport(orderId: string, file: File) {
    const formData = new FormData();
    formData.append("file", file);
    return clientApi<LabOrder>(ApiEndpoints.Lab.OrderReportUpload(orderId), {
      method: "POST",
      body: formData,
    });
  },
  /**
   * Marks tests as done at an outside lab from that lab's report. AI reads the
   * values into those tests for review; nothing is verified by this.
   */
  importExternalReport(
    orderId: string,
    input: {
      testIds: string[];
      externalLabName?: string;
      reportDate?: string;
      file: File;
    },
  ) {
    const formData = new FormData();
    // Fields before the file, as the multipart reader takes them in order.
    formData.append("testIds", input.testIds.join(","));
    if (input.externalLabName?.trim()) {
      formData.append("externalLabName", input.externalLabName.trim());
    }
    if (input.reportDate) formData.append("reportDate", input.reportDate);
    formData.append("file", input.file);
    return clientApi<ExternalReportImportResult>(
      ApiEndpoints.Lab.ExternalReport(orderId),
      { method: "POST", body: formData },
    );
  },
  /** The same, from a report the patient already uploaded in the portal. */
  linkExternalReport(
    orderId: string,
    input: {
      documentId: string;
      testIds: string[];
      externalLabName?: string;
      reportDate?: string;
    },
  ) {
    return clientApi<ExternalReportImportResult>(
      ApiEndpoints.Lab.ExternalReportLink(orderId),
      {
        method: "POST",
        body: JSON.stringify({
          documentId: input.documentId,
          testIds: input.testIds,
          ...(input.externalLabName?.trim()
            ? { externalLabName: input.externalLabName.trim() }
            : {}),
          ...(input.reportDate ? { reportDate: input.reportDate } : {}),
        }),
      },
    );
  },
  /** Tests to be done at an outside lab: off the bill now, report later. */
  sendTestsOutside(
    orderId: string,
    input: { testIds: string[]; externalLabName?: string },
  ) {
    return clientApi<ExternalReportImportResult>(
      ApiEndpoints.Lab.ExternalTests(orderId),
      {
        method: "POST",
        body: JSON.stringify({
          testIds: input.testIds,
          ...(input.externalLabName?.trim()
            ? { externalLabName: input.externalLabName.trim() }
            : {}),
        }),
      },
    );
  },
  /** The patient's outside lab reports, for the consultation's Lab Reports. */
  listPatientExternalReports(patientId: string) {
    return clientApi<ExternalLabReport[]>(
      ApiEndpoints.Lab.PatientExternalReports(patientId),
      { cache: "no-store" },
    );
  },
  /** AI reads every test on the outside report into a table (unverified). */
  generateExternalReportTable(patientId: string, documentId: string) {
    return clientApi<ExternalLabReport>(
      ApiEndpoints.Lab.PatientExternalReportGenerate(patientId, documentId),
      { method: "POST" },
    );
  },
  listExternalReports(orderId: string) {
    return clientApi<ExternalLabReport[]>(
      ApiEndpoints.Lab.ExternalReports(orderId),
      { cache: "no-store" },
    );
  },
  /** Takes a test back to the clinic's own lab (before it is verified). */
  revertExternalTest(orderId: string, testId: string) {
    return clientApi<LabOrder>(
      ApiEndpoints.Lab.ExternalReportTest(orderId, testId),
      { method: "DELETE" },
    );
  },
  getOrderReportPdfUrl(id: string) {
    return `/api/v1${ApiEndpoints.Lab.OrderReportPdf(id)}`;
  },
};

export type LabPaginatedResponse<T> = PaginatedData<T>;

/** An outside lab report on the patient's record, to link to an order. */
export interface ExternalLabReport {
  id: string;
  title: string;
  fileUrl: string | null;
  externalLabName: string | null;
  reportDate: string | null;
  labOrderId: string | null;
  uploadedByPatient: boolean;
  createdAt: string;
  aiExtraction: {
    source: string;
    tests: Array<{
      testId: string;
      testName: string;
      results: Array<{ paramName: string; value: string }>;
    }>;
    /** Every test on the report, as the outside lab printed it. */
    fullReport?: ExternalLabFullReport | null;
  } | null;
}

export interface ExternalLabFullReport {
  generatedAt: string;
  source: string;
  tests: Array<{
    testName: string;
    results: Array<{
      paramName: string;
      value: string;
      unit: string;
      refRange: string;
      flag: string;
    }>;
  }>;
}

export interface ExternalReportImportResult {
  order: LabOrder;
  /** Values AI read into the tests — entered, still to be verified. */
  extractedValues: number;
  /** Why AI did not read the report, when it did not. */
  aiMessage: string | null;
  /** When the bill could not follow (already paid / every test outside). */
  billingMessage: string | null;
}
