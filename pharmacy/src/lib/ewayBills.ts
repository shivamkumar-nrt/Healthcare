/**
 * E-way bills for purchase returns and stock transfers over ₹50,000.
 * Typed against `pharmacy-eway-bills.controller.ts`.
 *
 * The clinic prepares the portal's bulk-upload JSON here, uploads it on
 * ewaybillgst.gov.in, and records the number the portal issues.
 */

import { apiGet, apiPatch, apiPost, saveBlob, toQueryString } from './http';

export type EwayDocumentType = 'purchase_return' | 'stock_transfer';
export const EWAY_TRANSPORT_MODES = ['Road', 'Rail', 'Air', 'Ship'] as const;
export type EwayTransportMode = (typeof EWAY_TRANSPORT_MODES)[number];

export interface EwayBill {
  id: string;
  documentType: EwayDocumentType;
  documentId: string;
  documentNo: string;
  documentDate: string;
  consignmentValue: number | string;
  partyName: string;
  status: 'Draft' | 'Generated';
  transportMode: EwayTransportMode;
  distanceKm: number;
  vehicleNo: string | null;
  transporterName: string | null;
  transporterId: string | null;
  ewayBillNo: string | null;
  ewayBillDate: string | null;
  validUpto: string | null;
}

export interface EwayCandidate {
  documentType: EwayDocumentType;
  documentId: string;
  documentNo: string;
  documentDate: string;
  consignmentValue: number;
  partyName: string;
  ewayBill: EwayBill | null;
}

export interface PrepareEwayPayload {
  documentType: EwayDocumentType;
  documentId: string;
  transportMode: EwayTransportMode;
  distanceKm: number;
  vehicleNo?: string;
  transporterName?: string;
  transporterId?: string;
}

const BASE = '/pharmacy/eway-bills';

export const ewayBillsApi = {
  candidates(params: { dateFrom?: string; dateTo?: string } = {}): Promise<EwayCandidate[]> {
    return apiGet<EwayCandidate[]>(`${BASE}/candidates${toQueryString(params)}`);
  },
  prepare(payload: PrepareEwayPayload): Promise<{ ewayBill: EwayBill; json: unknown }> {
    return apiPost<{ ewayBill: EwayBill; json: unknown }>(`${BASE}/prepare`, payload);
  },
  record(id: string, payload: { ewayBillNo: string; ewayBillDate: string; validUpto?: string }): Promise<EwayBill> {
    return apiPatch<EwayBill>(`${BASE}/${id}/record`, payload);
  },
};

export const DOCUMENT_LABEL: Record<EwayDocumentType, string> = {
  purchase_return: 'Purchase return',
  stock_transfer: 'Stock transfer',
};

export function normalizeVehicleNo(value: string): string {
  return value.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export type PrepareFormResult =
  | { ok: true; payload: Omit<PrepareEwayPayload, 'documentType' | 'documentId'> }
  | { ok: false; field: 'distanceKm' | 'vehicleNo' | 'transporterId'; error: string };

/** The transport details as typed, checked as the portal will check them. */
export function buildPrepareForm(form: {
  transportMode: EwayTransportMode;
  distanceKm: string;
  vehicleNo: string;
  transporterName: string;
  transporterId: string;
}): PrepareFormResult {
  const distance = Number(form.distanceKm);
  if (!Number.isInteger(distance) || distance < 1 || distance > 4000) {
    return { ok: false, field: 'distanceKm', error: 'A whole number of kilometres, 1 to 4000.' };
  }
  const vehicleNo = normalizeVehicleNo(form.vehicleNo);
  const transporterId = form.transporterId.toUpperCase().replace(/\s/g, '');
  if (transporterId && !/^[0-9A-Z]{15}$/.test(transporterId)) {
    return { ok: false, field: 'transporterId', error: 'A 15-character GSTIN or TRANSIN.' };
  }
  if (vehicleNo && !/^[A-Z]{2}[0-9]{1,2}[A-Z]{0,3}[0-9]{4}$/.test(vehicleNo)) {
    return { ok: false, field: 'vehicleNo', error: 'A registration number such as KA01AB1234.' };
  }
  if (form.transportMode === 'Road' && !vehicleNo && !transporterId) {
    return { ok: false, field: 'vehicleNo', error: 'By road, give the vehicle number or the transporter ID.' };
  }
  return {
    ok: true,
    payload: {
      transportMode: form.transportMode,
      distanceKm: distance,
      ...(vehicleNo ? { vehicleNo } : {}),
      ...(form.transporterName.trim() ? { transporterName: form.transporterName.trim() } : {}),
      ...(transporterId ? { transporterId } : {}),
    },
  };
}

/** The 12-digit number, or the reason it is not one. */
export function ewayBillNoProblem(value: string): string | null {
  return /^[0-9]{12}$/.test(value.replace(/\s/g, '')) ? null : 'An e-way bill number is 12 digits.';
}

/** Save the portal JSON as a file named after the document. */
export function downloadEwayJson(json: unknown, documentNo: string): void {
  const safe = documentNo.replace(/[^A-Za-z0-9-]/g, '_');
  saveBlob(new Blob([JSON.stringify(json, null, 2)], { type: 'application/json' }), `eway-bill-${safe}.json`);
}
