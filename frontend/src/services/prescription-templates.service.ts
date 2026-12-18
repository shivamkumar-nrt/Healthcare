import { clientApi, clientPaginatedApi } from "@/lib/client-api";
import {
  buildMedicalMasterListQuery,
  type MedicalMasterStatusFilter,
  type NamedMedicalMasterSort,
} from "@/components/tenant/features/medical-masters/medical-masters.helpers";

/** One medicine row of a template, as it is applied to a prescription. */
export interface PrescriptionTemplateItem {
  medication: string;
  medicineId?: string | null;
  type?: string | null;
  dosage?: string | null;
  frequency?: string | null;
  timing?: string | null;
  duration?: string | null;
  startFrom?: string | null;
  instructions?: string | null;
}

export interface PrescriptionTemplateDiagnosis {
  code: string;
  description: string;
}

/**
 * A prescription template (18-11-2026), for one doctor or, when `doctorId` is
 * null, for all doctors.
 */
export interface PrescriptionTemplate {
  id: string;
  name: string;
  doctorId: string | null;
  doctorName: string | null;
  isActive: boolean;
  diagnoses: PrescriptionTemplateDiagnosis[];
  items: PrescriptionTemplateItem[];
  generalInstructions: string | null;
  lastUsedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

/** What Add/Edit in Medical Masters sends. `doctorId: null` = All doctors. */
export interface PrescriptionTemplateInput {
  name: string;
  doctorId: string | null;
  isActive: boolean;
  items: PrescriptionTemplateItem[];
  diagnoses: PrescriptionTemplateDiagnosis[];
  generalInstructions: string | null;
}

export interface PrescriptionTemplateDoctor {
  id: string;
  fullName: string;
}

/** The doctor filter: one doctor's id, or only the all-doctors templates. */
export const ALL_DOCTORS_FILTER = "all-doctors";

const MASTERS = "/medical-masters/prescription-templates";

/** The consultation: select only, from the appointment doctor's templates. */
export const prescriptionTemplatesService = {
  forAppointment: async (
    appointmentId: string,
  ): Promise<PrescriptionTemplate[]> =>
    clientApi<PrescriptionTemplate[]>(
      `/prescription-templates/for-appointment/${encodeURIComponent(appointmentId)}`,
      { cache: "no-store" },
    ),

  markUsed: async (appointmentId: string, templateId: string): Promise<void> => {
    await clientApi<{ id: string }>(
      `/prescription-templates/for-appointment/${encodeURIComponent(
        appointmentId,
      )}/${encodeURIComponent(templateId)}/used`,
      { method: "POST" },
    );
  },
};

/** Medical Masters → Prescription Templates. */
export const prescriptionTemplateMastersService = {
  list: async (input: {
    search?: string;
    status?: MedicalMasterStatusFilter;
    /** A doctor's id, `ALL_DOCTORS_FILTER`, or nothing for every template. */
    doctorId?: string;
    page?: number;
    pageSize?: number;
    sort?: NamedMedicalMasterSort;
  }) => {
    const query = buildMedicalMasterListQuery(input);
    const params = new URLSearchParams(query.replace(/^\?/, ""));
    if (input.doctorId === ALL_DOCTORS_FILTER) {
      params.set("filter.doctorId", "$null");
    } else if (input.doctorId) {
      params.set("filter.doctorId", `$eq:${input.doctorId}`);
    }
    const suffix = params.toString();
    return clientPaginatedApi<PrescriptionTemplate>(
      `${MASTERS}${suffix ? `?${suffix}` : ""}`,
      { cache: "no-store" },
    );
  },

  get: async (id: string) =>
    clientApi<PrescriptionTemplate>(`${MASTERS}/${encodeURIComponent(id)}`, {
      cache: "no-store",
    }),

  create: async (input: PrescriptionTemplateInput) =>
    clientApi<PrescriptionTemplate>(MASTERS, {
      method: "POST",
      body: JSON.stringify(input),
    }),

  update: async (id: string, input: PrescriptionTemplateInput) =>
    clientApi<PrescriptionTemplate>(`${MASTERS}/${encodeURIComponent(id)}`, {
      method: "PUT",
      body: JSON.stringify(input),
    }),

  remove: async (id: string) => {
    await clientApi<{ id: string }>(`${MASTERS}/${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
  },

  listDoctors: async () =>
    clientApi<PrescriptionTemplateDoctor[]>(`${MASTERS}/meta/doctors`, {
      cache: "no-store",
    }),
};
