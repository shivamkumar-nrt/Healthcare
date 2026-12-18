import { clientApi } from "@/lib/client-api";
import type { ProcedureScheduledCaseDetail } from "./procedure-workflow.service";

export type ProcedureBookingType = "catalog" | "package";

export interface ProcedureBookingPayload {
  patientId: string;
  doctorId: string;
  branchId: string;
  appointmentDate: string;
  startTime: string;
  bookingType: ProcedureBookingType;
  procedureId?: string;
  packageId?: string;
  roomId?: string;
  roomLabel?: string;
  consentStatus?: "Pending" | "Signed" | "Waived";
  anesthesiaType?: string;
  anesthesiologist?: string;
  specialInstructions?: string;
  paymentState?: "pending" | "paid";
  paymentMethod?: string;
}

export interface ProcedureBookingDetail {
  id: string;
  appointmentId: string;
  patientId: string;
  patientName: string;
  doctorId: string;
  doctorName: string;
  branchId: string;
  branchName: string;
  bookingType: ProcedureBookingType;
  procedureId: string | null;
  packageId: string | null;
  packageName: string | null;
  displayName: string;
  scheduledDate: string;
  scheduledTime: string;
  totalCost: number;
  scheduledCases: ProcedureScheduledCaseDetail[];
  createdAt: string;
  updatedAt: string;
}

export const procedureBookingsService = {
  async createProcedureBooking(payload: ProcedureBookingPayload) {
    return clientApi<ProcedureBookingDetail>("/procedures/bookings", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  async getProcedureBookingById(id: string) {
    return clientApi<ProcedureBookingDetail>(`/procedures/bookings/${id}`, {
      cache: "no-store",
    });
  },
};
