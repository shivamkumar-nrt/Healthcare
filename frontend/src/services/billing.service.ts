"use client";

import { clientApi, clientPaginatedApi } from "@/lib/client-api";
import type {
  ApiOperationData,
  ApiOperationRequest,
} from "@/types/openapi.helpers";
import type { components } from "@/types/openapi.generated";

export type BillingInvoiceItem =
  components["schemas"]["BillingInvoiceItemResponseDto"];
export interface BillingInvoicePayment {
  id: string;
  amount: number;
  method: string;
  source: string;
  status: string;
  paidAt: string | null;
  transactionReference: string | null;
  gatewayPaymentId: string | null;
  notes: string | null;
  recordedBy: string | null;
}
export type BillingInvoice =
  components["schemas"]["BillingInvoiceResponseDto"] & {
    invoiceNumber?: string;
    patientNumber?: string;
    consultationDisplayId?: string | null;
    payments?: BillingInvoicePayment[];
    refundStatus?: string | null;
    refundAmount?: number | null;
    refundRequestedDate?: string | null;
    refundProcessedDate?: string | null;
    /**
     * The status the list shows, worked out by the server by the clinic's
     * calendar: the stored status, or Overdue.
     */
    displayStatus?: string;
  };
export type BillingDashboard =
  ApiOperationData<"TenantBillingController_getDashboard">;
type RecordManualPaymentRequest =
  ApiOperationRequest<"TenantBillingController_recordManualPayment">;
type CreateRefundRequest =
  ApiOperationRequest<"TenantBillingController_createRefundRequest">;

export interface BillingServiceItem {
  code: string;
  description: string;
  hsnSac: string;
  /** The taxable value; the GST below goes on top. */
  rate: number;
  taxRateId: string | null;
  gstPercent: string;
  taxTreatment: string;
}

/**
 * A patient visit the invoice screen can bill: an appointment, or a procedure
 * or package booking. `invoice` is set when it is already billed, in which case
 * the screen opens that bill instead of raising a second one.
 */
export interface BillableVisit {
  kind: "appointment" | "procedure";
  /** Appointment id, or the procedure booking id for a procedure. */
  id: string;
  appointmentId: string;
  label: string;
  date: string;
  time: string | null;
  status: string;
  doctorId: string | null;
  doctorName: string | null;
  branchId: string | null;
  branchName: string | null;
  invoice: { id: string; invoiceNumber: string; status: string } | null;
  suggestedItems: Array<{
    code: string | null;
    description: string;
    hsnSac: string;
    qty: number;
    rate: number;
    /** The GST the line is charged at; none is exempt. */
    taxRateId?: string | null;
  }>;
}

export interface CreateBillingInvoiceRequest {
  patientId: string;
  doctorId?: string;
  /** Links the invoice to this appointment; it then counts as billed. */
  appointmentId?: string;
  /** Links the invoice to this procedure or package booking. */
  procedureBookingId?: string;
  invoiceDate: string;
  dueDate?: string;
  paymentMethod?: string;
  discount?: number;
  tax?: number;
  notes?: string;
  finalize?: boolean;
  items: Array<{
    code?: string;
    description: string;
    qty: number;
    rate: number;
    amount?: number;
    /** The GST & Taxes entry this line is charged at; none is exempt. */
    taxRateId?: string | null;
  }>;
}

export interface ProcessRefundRequest {
  notes?: string;
}

export interface RejectRefundRequest {
  notes: string;
}

export interface BillingInvoiceFilters {
  status?: string;
  /** Free-text search (matched server-side against the invoice number). */
  search?: string;
  page?: number;
  limit?: number;
}

function downloadBase64File(
  fileName: string,
  contentType: string,
  base64: string,
) {
  const link = document.createElement("a");
  link.href = `data:${contentType};base64,${base64}`;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
}

export const billingService = {
  async getDashboard() {
    return clientApi<BillingDashboard>("/billing/invoices/dashboard", {
      method: "GET",
    });
  },

  async getInvoices(filters: BillingInvoiceFilters = {}) {
    const params = new URLSearchParams();
    params.set("page", String(filters.page ?? 1));
    params.set("limit", String(filters.limit ?? 100));
    params.append("sortBy", "invoiceNumber:DESC");
    params.append("sortBy", "invoiceDate:DESC");
    params.append("sortBy", "createdAt:DESC");
    if (filters.status && filters.status !== "all") {
      params.set("filter.status", `$eq:${filters.status.toLowerCase()}`);
    }
    if (filters.search?.trim()) {
      params.set("search", filters.search.trim());
    }

    return clientPaginatedApi<BillingInvoice>(
      `/billing/invoices?${params.toString()}`,
      { method: "GET" },
    );
  },

  async getServiceItems() {
    return clientApi<BillingServiceItem[]>("/billing/invoices/service-items", {
      method: "GET",
      cache: "no-store",
    });
  },

  async getBillableVisits(patientId: string) {
    const params = new URLSearchParams({ patientId });
    return clientApi<BillableVisit[]>(
      `/billing/invoices/billable-visits?${params.toString()}`,
      { method: "GET", cache: "no-store" },
    );
  },

  async createInvoice(payload: CreateBillingInvoiceRequest) {
    return clientApi<BillingInvoice>("/billing/invoices", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  /**
   * The invoices the list shows under its current filters, in its order, as
   * a CSV. The list works its filters (date, doctor, search, status) out on
   * the rows it loaded, so it sends those rows' ids; the server reads them
   * through the same clinic and branch scope as the list.
   */
  async exportInvoices(invoiceIds: string[]) {
    const response = await clientApi<{
      fileName: string;
      contentType: string;
      base64: string;
    }>("/billing/invoices/export", {
      method: "POST",
      body: JSON.stringify({ invoiceIds }),
      cache: "no-store",
    });

    downloadBase64File(
      response.fileName,
      response.contentType,
      response.base64,
    );
  },

  async getInvoiceById(id: string) {
    return clientApi<BillingInvoice>(`/billing/invoices/${id}`, {
      method: "GET",
    });
  },

  getInvoicePdfUrl(id: string) {
    return `/api/v1/billing/invoices/${id}/pdf`;
  },

  /**
   * A payment on a bill in one or more parts (cash, UPI, card…) — e.g. the
   * balance of a package at its last sitting.
   */
  async recordSplitPayment(
    id: string,
    payload: {
      payments: Array<{ method: string; amount: number; reference?: string }>;
      notes?: string;
    },
  ) {
    return clientApi<BillingInvoice>(`/billing/invoices/${id}/payments/split`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  /** Additional discount off what is still due, to settle the bill. */
  async applyInvoiceDiscount(
    id: string,
    payload: { amount: number; reason: string },
  ) {
    return clientApi<BillingInvoice>(`/billing/invoices/${id}/discount`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  async recordManualPayment(id: string, payload: RecordManualPaymentRequest) {

    return clientApi<BillingInvoice>(
      `/billing/invoices/${id}/payments/manual`,
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
    );
  },

  async sendInvoiceToPatient(id: string) {
    return clientApi<BillingInvoice>(`/billing/invoices/${id}/send`, {
      method: "POST",
    });
  },

  async cancelInvoice(id: string) {
    return clientApi<BillingInvoice>(`/billing/invoices/${id}/cancel`, {
      method: "PATCH",
    });
  },

  async createRefundRequest(id: string, payload: CreateRefundRequest) {
    return clientApi<BillingInvoice>(`/billing/invoices/${id}/refunds`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  async processRefund(id: string, payload: ProcessRefundRequest) {
    return clientApi<BillingInvoice>(`/billing/invoices/${id}/refunds/process`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    });
  },

  async rejectRefund(id: string, payload: RejectRefundRequest) {
    return clientApi<BillingInvoice>(`/billing/invoices/${id}/refunds/reject`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    });
  },
};
