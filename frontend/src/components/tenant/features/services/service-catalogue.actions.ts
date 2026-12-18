import {
  consultationServicesService,
  type ConsultationServiceDetail,
} from "@/services/consultation-services.service";
import {
  procedureCatalogService,
  type ProcedureCatalogDetail,
} from "@/services/procedure-catalog.service";
import {
  effectiveServiceGstPercent,
  procedureNeedsDepartment,
  readServiceCatalogueSettings,
  splitDuration,
  toDurationMinutes,
  toServiceCatalogueSettingsInput,
  type ServiceCatalogueDraft,
  type ServiceKind,
} from "@/components/tenant/features/services/service-catalogue.helpers";
import type { ServiceRow } from "@/components/tenant/features/services/services-master.helpers";

/**
 * Turning a catalogue row into an editable draft and back again.
 *
 * The two stores disagree on the names of the four fields they both have —
 * `price`/`baseCost`, `durationMinutes`/`estimatedDurationMinutes`,
 * `visitType`/`category`, `notes`/`description` — so the translation lives here
 * rather than being repeated at every field in the editor.
 */

/** What a procedure needs on create but this screen does not ask about. */
const PROCEDURE_CLINICAL_DEFAULTS = {
  anesthesiaRequired: false,
  anesthesiaType: "None" as const,
  consentRequired: true,
  equipmentRequired: [] as ProcedureClinicalHalf["equipmentRequired"],
  materialsRequired: [] as ProcedureClinicalHalf["materialsRequired"],
  preOpChecklist: [] as string[],
  postOpInstructions: [] as string[],
  sessions: [] as ProcedureClinicalHalf["sessions"],
};

interface ProcedureClinicalHalf {
  anesthesiaRequired: boolean;
  anesthesiaType: string;
  consentRequired: boolean;
  equipmentRequired: Array<{
    equipmentId?: string | null;
    label: string;
    quantity: number;
    notes?: string | null;
  }>;
  materialsRequired: Array<{
    consumableId?: string | null;
    name: string;
    category: string;
    quantity: number;
    unit: string;
    unitCost: number;
    notes?: string | null;
  }>;
  preOpChecklist: string[];
  postOpInstructions: string[];
  sessions: Array<{
    id?: string;
    name: string;
    description?: string | null;
    estimatedDurationMinutes?: number | null;
    recommendedGapDays?: number | null;
    status: string;
  }>;
}

/**
 * The clinical half of a procedure, picked field by field off what was loaded.
 *
 * The procedure endpoint replaces the whole record, so this has to be sent back
 * on every save or it would be wiped — but it cannot be sent by spreading the
 * loaded detail either: the API validates with `forbidNonWhitelisted`, so a
 * response-only field like `gstAmount` or `createdAt` riding along would have
 * the whole request rejected. Hence the explicit pick.
 */
/**
 * The generated spec widens a nullable text or uuid column to an object, so a
 * value coming off a loaded record is only trusted when it really is a string.
 */
function asNullableString(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value : null;
}

export function readProcedureClinicalHalf(
  detail: ProcedureCatalogDetail | null | undefined,
): ProcedureClinicalHalf {
  if (!detail) {
    return { ...PROCEDURE_CLINICAL_DEFAULTS };
  }

  return {
    anesthesiaRequired: detail.anesthesiaRequired ?? false,
    anesthesiaType: detail.anesthesiaRequired
      ? (detail.anesthesiaType ?? "None")
      : "None",
    consentRequired: detail.consentRequired ?? true,
    equipmentRequired: (detail.equipmentRequired ?? []).map((item) => ({
      equipmentId: asNullableString(item.equipmentId),
      label: item.label,
      quantity: Number(item.quantity) || 1,
      notes: asNullableString(item.notes),
    })),
    materialsRequired: (detail.materialsRequired ?? []).map((item) => ({
      consumableId: asNullableString(item.consumableId),
      name: item.name,
      category: item.category,
      quantity: Number(item.quantity) || 1,
      unit: item.unit,
      unitCost: Number(item.unitCost) || 0,
      notes: asNullableString(item.notes),
    })),
    preOpChecklist: [...(detail.preOpChecklist ?? [])],
    postOpInstructions: [...(detail.postOpInstructions ?? [])],
    // `order` is derived on read and rejected on write, so only the stored
    // fields of a session travel back.
    sessions: (detail.sessions ?? []).map((session) => ({
      id: session.id,
      name: session.name,
      description: asNullableString(session.description),
      estimatedDurationMinutes: session.estimatedDurationMinutes ?? null,
      recommendedGapDays: session.recommendedGapDays ?? null,
      status: session.status,
    })),
  };
}

export function toDraft(row: ServiceRow): ServiceCatalogueDraft {
  const duration = splitDuration(row.durationMinutes);

  return {
    ...readServiceCatalogueSettings(row),
    kind: row.type,
    id: row.id,
    code: row.code,
    name: row.name,
    subType: row.subType ?? (row.type === "consultation" ? "New Visit" : "Minor"),
    departmentId: row.departmentId ?? "",
    systemKey: row.systemKey ?? null,
    description: row.description ?? "",
    durationValue: duration.value,
    durationUnit: duration.unit,
    price: String(row.price ?? 0),
    gstPercent: String(row.gstPercent ?? 0),
    isActive: row.isActive,
  };
}

export interface ServiceDraftValidationError {
  message: string;
}

/**
 * What must be true before a save is attempted.
 *
 * Deliberately short: everything else the API validates for itself and reports
 * back, and duplicating those rules here would only let the two disagree.
 */
export function validateDraft(
  draft: ServiceCatalogueDraft,
): ServiceDraftValidationError | null {
  if (draft.name.trim().length < 2) {
    return { message: "Service name is required." };
  }

  const price = Number(draft.price);
  if (!Number.isFinite(price) || price < 0) {
    return { message: "Price cannot be negative." };
  }

  if (draft.kind === "procedure") {
    if (!draft.code.trim()) {
      return { message: "A procedure needs a code." };
    }
    if (!draft.departmentId && procedureNeedsDepartment(draft)) {
      return { message: "Pick the department that performs this procedure." };
    }
    if (!toDurationMinutes(draft.durationValue, draft.durationUnit)) {
      return { message: "A procedure needs a duration." };
    }
  }

  return null;
}

export interface SavedService {
  kind: ServiceKind;
  id: string;
  name: string;
  /** Rupees, as saved — what a booking line would be charged. */
  price: number;
}

/**
 * Saves a draft back to whichever store it came from.
 *
 * `existingProcedure` is the procedure as it was loaded: its endpoint replaces
 * the whole record, so the clinical half this screen never shows has to be sent
 * back untouched or it would be wiped on every save from here.
 */
export async function saveDraft(
  draft: ServiceCatalogueDraft,
  existingProcedure?: ProcedureCatalogDetail | null,
): Promise<SavedService> {
  const name = draft.name.trim();
  const price = Number(draft.price) || 0;
  // The rate the GST field shows, so a taxable service is never saved at 0%.
  const gstPercent = effectiveServiceGstPercent(draft);
  const durationMinutes = toDurationMinutes(
    draft.durationValue,
    draft.durationUnit,
  );
  const settings = toServiceCatalogueSettingsInput(draft);

  if (draft.kind === "consultation") {
    const payload = {
      ...settings,
      name,
      code: draft.code.trim() || undefined,
      visitType: draft.subType as "New Visit",
      price,
      gstPercent,
      durationMinutes,
      description: draft.description.trim() || null,
      departmentId: draft.departmentId || null,
      isActive: draft.isActive,
    };

    const saved: ConsultationServiceDetail = draft.id
      ? await consultationServicesService.updateService(draft.id, payload)
      : await consultationServicesService.createService(payload);

    return {
      kind: "consultation",
      id: saved.id,
      name: saved.name,
      price: Number(saved.price ?? 0),
    };
  }

  const procedurePayload = {
    ...readProcedureClinicalHalf(existingProcedure),
    ...settings,
    name,
    code: draft.code.trim(),
    category: draft.subType,
    // A default row (Aesthetic Consultation) may have none; "" is not a uuid.
    departmentId: draft.departmentId || undefined,
    baseCost: price,
    gstPercent,
    estimatedDurationMinutes: durationMinutes ?? 1,
    description: draft.description.trim() || undefined,
    isActive: draft.isActive,
  } as Parameters<typeof procedureCatalogService.createProcedure>[0];

  const saved: ProcedureCatalogDetail = draft.id
    ? await procedureCatalogService.updateProcedure(
        draft.id,
        procedurePayload as Parameters<
          typeof procedureCatalogService.updateProcedure
        >[1],
      )
    : await procedureCatalogService.createProcedure(procedurePayload);

  return {
    kind: "procedure",
    id: saved.id,
    name: saved.name,
    price: Number(saved.baseCost ?? 0),
  };
}
