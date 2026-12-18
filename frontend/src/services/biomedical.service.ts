"use client";

import { clientApi } from "@/lib/client-api";

/** Biomedical Equipment Maintenance (BRD 6.21); mirrors `modules-tenant/biomedical` on the server. */

export const BME_EQUIPMENT_STATUSES = ["In Service", "Under Maintenance", "Breakdown", "Out of Service", "Condemned"] as const;
export type BmeEquipmentStatus = (typeof BME_EQUIPMENT_STATUSES)[number];
export const BME_MANUAL_STATUSES = ["In Service", "Under Maintenance", "Out of Service"] as const;
export const BME_CRITICALITIES = ["Critical", "High", "Normal"] as const;
export type BmeCriticality = (typeof BME_CRITICALITIES)[number];
export const BME_CONTRACT_TYPES = ["Warranty", "AMC", "CMC"] as const;
export type BmeContractType = (typeof BME_CONTRACT_TYPES)[number];
export type BmeResult = "Pass" | "Fail";
export const BME_TICKET_PRIORITIES = ["Low", "Medium", "High", "Critical"] as const;
export type BmeTicketPriority = (typeof BME_TICKET_PRIORITIES)[number];
export type BmeTicketStatus = "Open" | "Assigned" | "In Progress" | "Resolved" | "Closed" | "Cancelled";
export type BmeContractState = "Active" | "Expiring" | "Expired" | "Upcoming" | "Cancelled";
export type BmeCalibrationState = "Expired" | "Expiring" | "Valid" | "Never";
export type BmePmDueState = "Overdue" | "Due soon" | "Scheduled";

export interface BmePage<T> {
  items: T[];
  total: number;
  page: number;
  limit: number;
}

export interface BmeCategory {
  id: string;
  name: string;
  description: string | null;
  pmIntervalDays: number | null;
  calibrationIntervalDays: number | null;
  isActive: boolean;
  equipmentCount: number;
}

export interface BmeVendor {
  id: string;
  name: string;
  contactPerson: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  gstin: string | null;
  notes: string | null;
  isActive: boolean;
}

export interface BmeSettings {
  expiryAlertDays: number;
  pmDueSoonDays: number;
}

export interface BmeOption {
  id: string;
  name: string;
  wardId?: string | null;
}

export interface BmeLocations {
  wards: BmeOption[];
  rooms: BmeOption[];
  departments: BmeOption[];
}

export interface BmeEquipment {
  id: string;
  assetCode: string;
  name: string;
  branchId: string;
  branchName: string;
  categoryId: string;
  categoryName: string;
  make: string | null;
  model: string | null;
  serialNumber: string | null;
  departmentId: string | null;
  departmentName: string | null;
  wardId: string | null;
  wardName: string | null;
  roomId: string | null;
  roomName: string | null;
  locationNote: string | null;
  criticality: BmeCriticality;
  status: BmeEquipmentStatus;
  purchaseDate: string | null;
  purchaseCost: number | null;
  installationDate: string | null;
  supplierVendorId: string | null;
  supplierVendorName: string | null;
  procedureAssetId: string | null;
  notes: string | null;
  condemnedAt: string | null;
  condemnReason: string | null;
  nextPmDue: string | null;
  calibrationValidUntil: string | null;
  contractEndDate: string | null;
  contractType: BmeContractType | null;
  openTickets: number;
  createdAt: string;
}

export interface SaveBmeEquipment {
  branchId: string;
  name: string;
  categoryId: string;
  make?: string | null;
  model?: string | null;
  serialNumber?: string | null;
  departmentId?: string | null;
  wardId?: string | null;
  roomId?: string | null;
  locationNote?: string | null;
  criticality: BmeCriticality;
  purchaseDate?: string | null;
  purchaseCost?: number | null;
  installationDate?: string | null;
  supplierVendorId?: string | null;
  notes?: string | null;
}

export interface BmeProcedureAsset {
  id: string;
  code: string;
  name: string;
  category: string;
  branchId: string | null;
  serialNumber: string | null;
  locationLabel: string | null;
  status: string;
}

export interface BmeContract {
  id: string;
  equipmentId: string;
  assetCode: string;
  equipmentName: string;
  vendorId: string | null;
  vendorName: string | null;
  contractType: BmeContractType;
  contractNumber: string | null;
  startDate: string;
  endDate: string;
  contractValue: number | null;
  visitsPerYear: number | null;
  terms: string | null;
  documentFileId: string | null;
  state: BmeContractState;
  daysLeft: number;
  cancelledAt: string | null;
  cancelReason: string | null;
}

export interface CreateBmeContract {
  equipmentId: string;
  vendorId?: string | null;
  contractType: BmeContractType;
  contractNumber?: string | null;
  startDate: string;
  endDate: string;
  contractValue?: number | null;
  visitsPerYear?: number | null;
  terms?: string | null;
  documentFileId?: string | null;
}

/** The equipment is fixed; leaving out the document keeps the one on file. */
export type UpdateBmeContract = Omit<CreateBmeContract, "equipmentId">;

export interface BmeImportResult {
  imported: number;
  skipped: number;
  alreadyImported: number;
  notFound: number;
}

export interface BmePmSchedule {
  id: string;
  equipmentId: string;
  assetCode: string;
  equipmentName: string;
  wardName: string | null;
  criticality: string;
  title: string;
  intervalDays: number;
  checklist: string[];
  nextDueDate: string;
  lastDoneDate: string | null;
  isActive: boolean;
  dueState: BmePmDueState;
  daysToDue: number;
}

export interface BmeChecklistResult {
  item: string;
  ok: boolean;
  remark?: string | null;
}

export interface BmePmVisit {
  id: string;
  scheduleId: string;
  scheduleTitle: string;
  equipmentId: string;
  doneOn: string;
  doneByName: string | null;
  vendorName: string | null;
  result: BmeResult;
  checklistResults: BmeChecklistResult[];
  notes: string | null;
  nextDueDate: string;
  reportFileId: string | null;
  recordedBy: string;
  recordedAt: string;
}

export interface RecordBmePmVisit {
  doneOn: string;
  doneByName?: string | null;
  vendorId?: string | null;
  result: BmeResult;
  checklistResults?: BmeChecklistResult[];
  notes?: string | null;
  nextDueDate?: string;
  reportFileId?: string | null;
}

export interface BmeCalibrationStatus {
  equipmentId: string;
  assetCode: string;
  equipmentName: string;
  categoryName: string;
  wardName: string | null;
  criticality: string;
  lastCalibratedOn: string | null;
  validUntil: string | null;
  certificateNumber: string | null;
  lastResult: BmeResult | null;
  state: BmeCalibrationState;
  daysLeft: number | null;
}

export interface BmeCalibration {
  id: string;
  equipmentId: string;
  calibratedOn: string;
  validUntil: string;
  vendorName: string | null;
  agencyName: string | null;
  certificateNumber: string | null;
  result: BmeResult;
  notes: string | null;
  certificateFileId: string | null;
  recordedBy: string;
  recordedAt: string;
}

export interface RecordBmeCalibration {
  equipmentId: string;
  calibratedOn: string;
  validUntil?: string;
  vendorId?: string | null;
  agencyName?: string | null;
  certificateNumber?: string | null;
  result: BmeResult;
  notes?: string | null;
  certificateFileId?: string | null;
}

export interface BmeTicketEvent {
  fromStatus: BmeTicketStatus | null;
  toStatus: BmeTicketStatus;
  by: string;
  at: string;
  note: string | null;
}

export interface BmeTicket {
  id: string;
  ticketNumber: string;
  equipmentId: string;
  assetCode: string;
  equipmentName: string;
  equipmentCriticality: string;
  wardName: string | null;
  branchName: string;
  problem: string;
  priority: BmeTicketPriority;
  status: BmeTicketStatus;
  equipmentDown: boolean;
  reportedBy: string;
  reportedByUserId: string;
  reportedAt: string;
  assignedToUserId: string | null;
  assignedTo: string | null;
  vendorId: string | null;
  vendorName: string | null;
  startedAt: string | null;
  resolvedAt: string | null;
  closedAt: string | null;
  rootCause: string | null;
  actionTaken: string | null;
  downtimeMinutes: number | null;
  cancelReason: string | null;
  ageMinutes: number;
  history?: BmeTicketEvent[];
}

export interface BmeCount {
  label: string;
  count: number;
}

export interface BmeDashboard {
  today: string;
  totalEquipment: number;
  byStatus: BmeCount[];
  pmOverdue: number;
  pmDueSoon: number;
  calibrationExpired: number;
  calibrationExpiring: number;
  calibrationNever: number;
  contractsExpiring: number;
  itemsWithoutContract: number;
  openTicketsByPriority: BmeCount[];
  criticalUptimePercent: number | null;
  criticalDown: Array<{
    equipmentId: string;
    assetCode: string;
    name: string;
    wardName: string | null;
    since: string;
    ticketNumber: string;
  }>;
}

export interface BmeReport {
  from: string;
  to: string;
  ticketsRaised: number;
  breakdowns: number;
  ticketsResolved: number;
  mttrMinutes: number | null;
  downtimeMinutes: number;
  pmVisitsDone: number;
  pmVisitsFailed: number;
  pmCompliancePercent: number | null;
  calibrationsDone: number;
  calibrationCompliancePercent: number | null;
  byEquipment: Array<{
    equipmentId: string;
    assetCode: string;
    name: string;
    categoryName: string;
    wardName: string | null;
    criticality: string;
    breakdowns: number;
    downtimeMinutes: number;
    mttrMinutes: number | null;
    uptimePercent: number | null;
  }>;
  byWard: Array<{
    wardId: string | null;
    branchName: string;
    wardName: string;
    equipment: number;
    breakdowns: number;
    downtimeMinutes: number;
  }>;
}

/** Query string from the defined, non-empty values. */
export function bmeQuery(params: Record<string, string | number | boolean | null | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === "") continue;
    search.set(key, String(value));
  }
  const text = search.toString();
  return text ? `?${text}` : "";
}

const get = <T,>(path: string) => clientApi<T>(path, { cache: "no-store" });
const send = <T,>(method: "POST" | "PUT" | "PATCH" | "DELETE", path: string, body?: unknown) =>
  clientApi<T>(path, { method, body: body === undefined ? undefined : JSON.stringify(body) });

export const biomedicalService = {
  // Masters
  categories: (all = false) => get<BmeCategory[]>(`/biomedical/categories${bmeQuery({ all: all || undefined })}`),
  createCategory: (body: Partial<BmeCategory>) => send<BmeCategory>("POST", "/biomedical/categories", body),
  updateCategory: (id: string, body: Partial<BmeCategory>) => send<BmeCategory>("PUT", `/biomedical/categories/${id}`, body),
  setCategoryActive: (id: string, isActive: boolean) =>
    send<BmeCategory>("PATCH", `/biomedical/categories/${id}/active`, { isActive }),
  vendors: (all = false) => get<BmeVendor[]>(`/biomedical/vendors${bmeQuery({ all: all || undefined })}`),
  createVendor: (body: Partial<BmeVendor>) => send<BmeVendor>("POST", "/biomedical/vendors", body),
  updateVendor: (id: string, body: Partial<BmeVendor>) => send<BmeVendor>("PUT", `/biomedical/vendors/${id}`, body),
  setVendorActive: (id: string, isActive: boolean) =>
    send<BmeVendor>("PATCH", `/biomedical/vendors/${id}/active`, { isActive }),
  settings: () => get<BmeSettings>("/biomedical/settings"),
  updateSettings: (body: BmeSettings) => send<BmeSettings>("PUT", "/biomedical/settings", body),
  locations: (branchId: string) => get<BmeLocations>(`/biomedical/locations${bmeQuery({ branchId })}`),

  // Equipment register
  equipment: (params: Record<string, string | number | undefined>) =>
    get<BmePage<BmeEquipment>>(`/biomedical/equipment${bmeQuery(params)}`),
  equipmentById: (id: string) => get<BmeEquipment>(`/biomedical/equipment/${id}`),
  createEquipment: (body: SaveBmeEquipment) => send<BmeEquipment>("POST", "/biomedical/equipment", body),
  updateEquipment: (id: string, body: SaveBmeEquipment) => send<BmeEquipment>("PUT", `/biomedical/equipment/${id}`, body),
  setEquipmentStatus: (id: string, status: string) =>
    send<BmeEquipment>("POST", `/biomedical/equipment/${id}/status`, { status }),
  condemnEquipment: (id: string, reason: string) =>
    send<BmeEquipment>("POST", `/biomedical/equipment/${id}/condemn`, { reason }),
  deleteEquipment: (id: string) => send<{ id: string }>("DELETE", `/biomedical/equipment/${id}`),
  importable: () => get<BmeProcedureAsset[]>("/biomedical/equipment/import/procedures"),
  importAssets: (body: { assetIds: string[]; branchId: string; categoryId: string }) =>
    send<BmeImportResult>("POST", "/biomedical/equipment/import/procedures", body),

  // Contracts
  contracts: (params: Record<string, string | number | undefined>) =>
    get<BmePage<BmeContract>>(`/biomedical/contracts${bmeQuery(params)}`),
  createContract: (body: CreateBmeContract) => send<BmeContract>("POST", "/biomedical/contracts", body),
  updateContract: (id: string, body: UpdateBmeContract) => send<BmeContract>("PUT", `/biomedical/contracts/${id}`, body),
  cancelContract: (id: string, reason: string) => send<BmeContract>("POST", `/biomedical/contracts/${id}/cancel`, { reason }),

  // Preventive maintenance and calibration
  pm: (params: Record<string, string | number | undefined>) =>
    get<BmePage<BmePmSchedule>>(`/biomedical/pm${bmeQuery(params)}`),
  createPm: (body: { equipmentId: string; title: string; intervalDays: number; checklist?: string[]; nextDueDate: string }) =>
    send<BmePmSchedule>("POST", "/biomedical/pm", body),
  updatePm: (
    id: string,
    body: { title: string; intervalDays: number; checklist?: string[]; nextDueDate: string; isActive: boolean },
  ) => send<BmePmSchedule>("PUT", `/biomedical/pm/${id}`, body),
  recordVisit: (scheduleId: string, body: RecordBmePmVisit) =>
    send<BmePmVisit>("POST", `/biomedical/pm/${scheduleId}/visits`, body),
  visits: (equipmentId: string) => get<BmePmVisit[]>(`/biomedical/pm-visits${bmeQuery({ equipmentId })}`),
  calibrationStatus: (params: Record<string, string | number | undefined>) =>
    get<BmePage<BmeCalibrationStatus>>(`/biomedical/calibrations/status${bmeQuery(params)}`),
  calibrations: (equipmentId: string) => get<BmeCalibration[]>(`/biomedical/calibrations${bmeQuery({ equipmentId })}`),
  recordCalibration: (body: RecordBmeCalibration) => send<BmeCalibration>("POST", "/biomedical/calibrations", body),

  // Breakdown complaints
  tickets: (params: Record<string, string | number | boolean | undefined>) =>
    get<BmePage<BmeTicket>>(`/biomedical/tickets${bmeQuery(params)}`),
  ticket: (id: string) => get<BmeTicket>(`/biomedical/tickets/${id}`),
  assignees: () => get<BmeOption[]>("/biomedical/tickets/assignees"),
  createTicket: (body: { equipmentId: string; problem: string; priority: BmeTicketPriority; equipmentDown: boolean }) =>
    send<BmeTicket>("POST", "/biomedical/tickets", body),
  assignTicket: (id: string, body: { assignedToUserId?: string | null; vendorId?: string | null; note?: string | null }) =>
    send<BmeTicket>("POST", `/biomedical/tickets/${id}/assign`, body),
  startTicket: (id: string, note?: string) => send<BmeTicket>("POST", `/biomedical/tickets/${id}/start`, { note: note || null }),
  resolveTicket: (id: string, body: { actionTaken: string; rootCause?: string | null }) =>
    send<BmeTicket>("POST", `/biomedical/tickets/${id}/resolve`, body),
  closeTicket: (id: string, note?: string) => send<BmeTicket>("POST", `/biomedical/tickets/${id}/close`, { note: note || null }),
  cancelTicket: (id: string, reason: string) => send<BmeTicket>("POST", `/biomedical/tickets/${id}/cancel`, { reason }),

  // Dashboard and reports
  dashboard: (branchId?: string) => get<BmeDashboard>(`/biomedical/dashboard${bmeQuery({ branchId })}`),
  report: (params: { branchId?: string; from?: string; to?: string }) =>
    get<BmeReport>(`/biomedical/reports${bmeQuery(params)}`),
};
