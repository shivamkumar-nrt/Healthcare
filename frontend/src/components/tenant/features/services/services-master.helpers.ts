import {
  consultationServicesService,
  type ConsultationServiceItem,
} from "@/services/consultation-services.service";
import {
  procedureCatalogService,
  type ProcedureCatalogListItem,
} from "@/services/procedure-catalog.service";
import {
  readServiceCatalogueSettings,
  type ServiceCatalogueSettings,
} from "@/components/tenant/features/services/service-catalogue.helpers";

export type ServiceTypeFilter = "all" | "consultation" | "procedure";

/**
 * Which kind of visit a consultation charge is for. Mirrors the backend enum on
 * `consultation_services.visitType`, and deliberately the same five words the
 * appointment dashboard breaks visits down by.
 */
export const CONSULTATION_VISIT_TYPE_OPTIONS = [
  "New Visit",
  "Follow-up",
  "Walk-in",
  "Emergency",
  "Teleconsult",
] as const;

export type ConsultationVisitType =
  (typeof CONSULTATION_VISIT_TYPE_OPTIONS)[number];

/** One row of the merged Services master, whichever store it came from. */
export interface ServiceRow extends ServiceCatalogueSettings {
  id: string;
  type: "consultation" | "procedure";
  code: string;
  name: string;
  /** Patient-facing text. `notes` on a consultation service is desk-only. */
  description: string;
  /**
   * What the row is *for*: the visit type on a consultation service, the
   * clinical category ("Minor", "Day Care") on a procedure. Different sources,
   * but the same question — so they share a column.
   */
  subType: string | null;
  price: number;
  gstPercent: number;
  durationMinutes: number | null;
  departmentId: string | null;
  departmentName: string | null;
  isActive: boolean;
  /** A default row every clinic gets; it cannot be deleted. */
  systemKey?: string | null;
}

const PROCEDURE_PAGE_SIZE = 100;
// Five pages. A clinic with more procedures than this searches instead of
// scrolling, and the caller is told the list was cut rather than left to
// assume it saw everything.
const PROCEDURE_MAX_PAGES = 5;

export function toConsultationServiceRow(
  item: ConsultationServiceItem,
): ServiceRow {
  return {
    ...readServiceCatalogueSettings(item),
    id: item.id,
    type: "consultation",
    code: item.code,
    name: item.name,
    description: typeof item.description === "string" ? item.description : "",
    subType: item.visitType ?? null,
    price: Number(item.price ?? 0),
    gstPercent: Number(item.gstPercent ?? 0),
    durationMinutes: item.durationMinutes ?? null,
    departmentId: item.departmentId ?? null,
    departmentName: item.departmentName ?? null,
    isActive: item.isActive,
  };
}

export function toProcedureServiceRow(
  item: ProcedureCatalogListItem,
): ServiceRow {
  const procedure = item as ProcedureCatalogListItem & {
    departmentName?: string | null;
    department?: { name?: string | null } | null;
    departmentId?: string | null;
    description?: unknown;
    estimatedDurationMinutes?: number | null;
    gstPercent?: string | number | null;
    category?: string | null;
  };

  return {
    ...readServiceCatalogueSettings(item),
    id: item.id,
    type: "procedure",
    code: item.code,
    name: item.name,
    description:
      typeof procedure.description === "string" ? procedure.description : "",
    subType: procedure.category ?? null,
    price: Number(item.baseCost ?? 0),
    gstPercent: Number(procedure.gstPercent ?? 0),
    durationMinutes: procedure.estimatedDurationMinutes ?? null,
    departmentId: procedure.departmentId ?? null,
    departmentName:
      procedure.departmentName ?? procedure.department?.name ?? null,
    isActive: item.isActive,
    systemKey: item.systemKey ?? null,
  };
}

/**
 * Next free `PROC-###`, suggested whenever a draft becomes a procedure — both
 * when one is started from the Services list and when the editor's category is
 * switched over to it. The editor shows the result in an editable field.
 *
 * Only codes already in that shape are counted: a clinic using its own scheme
 * (`XMLD-PROC-8`) keeps it, and gets a suggestion that cannot collide with it.
 * The field stays editable either way, and the API rejects a duplicate.
 */
export function nextProcedureCode(codes: Array<string | null | undefined>) {
  const highest = codes.reduce<number>((max, code) => {
    const match = /^PROC-(\d+)$/.exec((code ?? "").trim());
    return match ? Math.max(max, Number(match[1])) : max;
  }, 0);

  return `PROC-${String(highest + 1).padStart(3, "0")}`;
}

/** Consultation services first, then procedures; each group sorted by name. */
export function sortServiceRows(rows: ServiceRow[]): ServiceRow[] {
  return [...rows].sort((a, b) => {
    if (a.type !== b.type) {
      return a.type === "consultation" ? -1 : 1;
    }
    return a.name.localeCompare(b.name);
  });
}

/** Halves of the catalogue that could not be read at all. */
export type ServiceCatalogueHalf = "consultation" | "procedure";

/**
 * Both stores, merged.
 *
 * A failure in either half is swallowed on purpose: a tenant with no procedures
 * configured, or one whose role only covers consultation services, still gets a
 * usable list rather than an empty screen and an error toast. Which halves
 * failed is reported back, because degrading quietly is only acceptable while
 * the screen admits the list it is showing is partial — a role without
 * `procedure.catalog:read` was otherwise shown consultation services alone,
 * footed "Showing 7 of 7 services", with the whole procedure catalogue missing
 * and nothing to say so.
 */
/**
 * `branchId` is the branch picked in the header: the list then shows what that
 * branch offers — services set to every branch plus those assigned to it — as
 * booking already does. Without one the whole catalogue comes back.
 */
export async function loadAllServiceRows(branchId?: string | null): Promise<{
  rows: ServiceRow[];
  truncated: boolean;
  unavailableHalves: ServiceCatalogueHalf[];
}> {
  const unavailableHalves: ServiceCatalogueHalf[] = [];

  const [consultationRows, procedureResult] = await Promise.all([
    consultationServicesService
      .listServices({ pageSize: 200, branchId })
      .then((response) => response.data.map(toConsultationServiceRow))
      .catch(() => {
        unavailableHalves.push("consultation");
        return [] as ServiceRow[];
      }),
    loadProcedureRows(branchId).catch(() => {
      unavailableHalves.push("procedure");
      return {
        rows: [] as ServiceRow[],
        truncated: false,
      };
    }),
  ]);

  return {
    rows: sortServiceRows([...consultationRows, ...procedureResult.rows]),
    truncated: procedureResult.truncated,
    unavailableHalves,
  };
}

async function loadProcedureRows(branchId?: string | null): Promise<{
  rows: ServiceRow[];
  truncated: boolean;
}> {
  const rows: ServiceRow[] = [];
  let page = 1;
  let totalPages = 1;

  while (page <= Math.min(totalPages, PROCEDURE_MAX_PAGES)) {
    const response = await procedureCatalogService.listProcedures(
      { branchId },
      { page, pageSize: PROCEDURE_PAGE_SIZE },
    );
    rows.push(...response.data.map(toProcedureServiceRow));
    totalPages = response.meta?.totalPages ?? 1;
    page += 1;
  }

  return { rows, truncated: totalPages > PROCEDURE_MAX_PAGES };
}
