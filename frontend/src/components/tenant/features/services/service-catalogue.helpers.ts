/**
 * The Services Catalogue model — everything the editor works with that is true
 * of a consultation charge and a procedure alike.
 *
 * The two live in separate stores (`/consultation-services`, `/procedures/catalog`)
 * because a procedure carries consent, anesthesia, equipment and sessions a
 * consultation charge has no use for. This file is the part they share, so the
 * one editor screen can drive both without branching on the store at every
 * field. It mirrors `common/service-catalogue/service-catalogue.types.ts` on the
 * backend; the two are kept in step by name.
 */

export const SERVICE_INCENTIVE_BENEFICIARIES = [
  "Referring Doctor",
  "Performing Doctor",
  "Therapist",
  "Reception",
] as const;

export type ServiceIncentiveBeneficiary =
  (typeof SERVICE_INCENTIVE_BENEFICIARIES)[number];

export const SERVICE_INCENTIVE_BASES = [
  "% of case net income",
  "% of NCAC",
  "Work points / sitting",
  "Fixed amount / sitting",
] as const;

export type ServiceIncentiveBasis = (typeof SERVICE_INCENTIVE_BASES)[number];

export const SERVICE_BOOKING_PATHS = ["direct", "consultation_first"] as const;

export type ServiceBookingPath = (typeof SERVICE_BOOKING_PATHS)[number];

export const SERVICE_TAX_TREATMENTS = ["exempt", "taxable"] as const;

export type ServiceTaxTreatment = (typeof SERVICE_TAX_TREATMENTS)[number];

/** The rates a clinic actually bills at. */
export const SERVICE_GST_RATES = [5, 12, 18] as const;

/**
 * The calendar palette. Chosen so two services sitting next to each other on a
 * day view stay tellable apart, and each stays legible under white text.
 */
export const SERVICE_COLOR_PALETTE = [
  "#5B2A56",
  "#8A4E84",
  "#4E5D82",
  "#6C7BA3",
  "#3E8E7E",
  "#5E7E4B",
  "#B0673F",
  "#C4573C",
  "#A23B3B",
  "#946A9C",
  "#2F6E8E",
] as const;

export interface ServiceIncentiveLine {
  beneficiary: ServiceIncentiveBeneficiary;
  basis: ServiceIncentiveBasis;
  value: number;
}

export interface ServiceBranchPrice {
  branchId: string;
  price: number;
}

/** As the API returns them. */
export interface ServiceCatalogueSettings {
  calendarColor: string | null;
  /**
   * Delivered by injection. Drives the injectables safety gate on an advised
   * plan, so it is a stored fact rather than one inferred from the name — a
   * gate that stops firing when somebody renames a service is worse than none.
   */
  isInjectable: boolean;
  branchIds: string[];
  branchPrices: ServiceBranchPrice[];
  eligibleStaffIds: string[];
  defaultPerformerId: string | null;
  supervisionRequired: boolean;
  incentives: ServiceIncentiveLine[];
  consumablesCost: string;
  isOnlineBookable: boolean;
  bookingPath: ServiceBookingPath;
  showBodyAreaSelector: boolean;
  taxTreatment: ServiceTaxTreatment;
  sacCode: string | null;
  priceIncludesGst: boolean;
  /** The GST & Taxes entry it follows (04-11-2026); null before one is picked. */
  taxRateId: string | null;
}

/** As they are sent on a write. */
export interface ServiceCatalogueSettingsInput {
  calendarColor?: string | null;
  isInjectable?: boolean;
  branchIds?: string[];
  branchPrices?: ServiceBranchPrice[];
  eligibleStaffIds?: string[];
  defaultPerformerId?: string | null;
  supervisionRequired?: boolean;
  incentives?: ServiceIncentiveLine[];
  consumablesCost?: number;
  isOnlineBookable?: boolean;
  bookingPath?: ServiceBookingPath;
  showBodyAreaSelector?: boolean;
  taxTreatment?: ServiceTaxTreatment;
  sacCode?: string | null;
  priceIncludesGst?: boolean;
  taxRateId?: string | null;
}

export type ServiceKind = "consultation" | "procedure";

export type ServiceDurationUnit = "minutes" | "hours";

/** What the editor holds while a service is being edited. */
export interface ServiceCatalogueDraft extends ServiceCatalogueSettings {
  kind: ServiceKind;
  id: string | null;
  code: string;
  name: string;
  /** Visit type on a consultation service, clinical category on a procedure. */
  subType: string;
  departmentId: string;
  description: string;
  durationValue: string;
  durationUnit: ServiceDurationUnit;
  price: string;
  gstPercent: string;
  isActive: boolean;
  /** A default row every clinic gets, e.g. "aesthetic-consultation". */
  systemKey?: string | null;
}

/**
 * Whether a procedure has to name its department. Only a default row such as
 * Aesthetic Consultation, which belongs to none, may be saved without one.
 */
export function procedureNeedsDepartment(draft: {
  systemKey?: string | null;
}): boolean {
  return !draft.systemKey;
}

export function emptyServiceCatalogueSettings(): ServiceCatalogueSettings {
  return {
    calendarColor: null,
    isInjectable: false,
    branchIds: [],
    branchPrices: [],
    eligibleStaffIds: [],
    defaultPerformerId: null,
    supervisionRequired: false,
    incentives: [],
    consumablesCost: "0.00",
    isOnlineBookable: false,
    bookingPath: "direct",
    showBodyAreaSelector: false,
    taxTreatment: "taxable",
    sacCode: null,
    priceIncludesGst: false,
    taxRateId: null,
  };
}

/**
 * Reads catalogue settings off an API row.
 *
 * Every field falls back, because a row saved before these columns existed
 * comes back without them and must still open in the editor rather than crash
 * it — the same reason the backend defaults them on read.
 */
export function readServiceCatalogueSettings(
  row: Partial<ServiceCatalogueSettings> | null | undefined,
): ServiceCatalogueSettings {
  const empty = emptyServiceCatalogueSettings();
  if (!row) {
    return empty;
  }

  return {
    calendarColor: row.calendarColor ?? empty.calendarColor,
    isInjectable: row.isInjectable ?? empty.isInjectable,
    branchIds: row.branchIds ?? empty.branchIds,
    branchPrices: row.branchPrices ?? empty.branchPrices,
    eligibleStaffIds: row.eligibleStaffIds ?? empty.eligibleStaffIds,
    defaultPerformerId: row.defaultPerformerId ?? empty.defaultPerformerId,
    supervisionRequired: row.supervisionRequired ?? empty.supervisionRequired,
    incentives: row.incentives ?? empty.incentives,
    consumablesCost: row.consumablesCost ?? empty.consumablesCost,
    isOnlineBookable: row.isOnlineBookable ?? empty.isOnlineBookable,
    bookingPath: row.bookingPath ?? empty.bookingPath,
    showBodyAreaSelector:
      row.showBodyAreaSelector ?? empty.showBodyAreaSelector,
    taxTreatment: row.taxTreatment ?? empty.taxTreatment,
    sacCode: row.sacCode ?? empty.sacCode,
    priceIncludesGst: row.priceIncludesGst ?? empty.priceIncludesGst,
    taxRateId: row.taxRateId ?? empty.taxRateId,
  };
}

export type ServiceCatalogueSettingsPayload = Required<
  Omit<
    ServiceCatalogueSettingsInput,
    "calendarColor" | "sacCode" | "defaultPerformerId"
  >
> &
  Pick<
    ServiceCatalogueSettingsInput,
    "calendarColor" | "sacCode" | "defaultPerformerId"
  >;

/**
 * The settings half of a write payload.
 *
 * The one place the read shape becomes the write shape — `consumablesCost` in
 * particular arrives as a decimal string and must go back as a number, which
 * the API's validation is strict about.
 */
export function settingsToPayload(
  settings: ServiceCatalogueSettings,
): ServiceCatalogueSettingsPayload {
  return {
    calendarColor: settings.calendarColor,
    isInjectable: settings.isInjectable,
    // Only the branches the service is offered at, so a price for a branch that
    // was unticked does not travel back and reappear later.
    branchIds: settings.branchIds,
    branchPrices: settings.branchPrices.filter((item) =>
      settings.branchIds.includes(item.branchId),
    ),
    eligibleStaffIds: settings.eligibleStaffIds,
    defaultPerformerId: settings.defaultPerformerId,
    supervisionRequired: settings.supervisionRequired,
    incentives: settings.incentives.filter((item) => item.value > 0),
    consumablesCost: Number(settings.consumablesCost) || 0,
    isOnlineBookable: settings.isOnlineBookable,
    bookingPath: settings.bookingPath,
    showBodyAreaSelector: settings.showBodyAreaSelector,
    taxTreatment: settings.taxTreatment,
    sacCode: settings.sacCode,
    priceIncludesGst: settings.priceIncludesGst,
    taxRateId: settings.taxRateId,
  };
}

/** The same, taken off the draft the editor holds. */
export function toServiceCatalogueSettingsInput(
  draft: ServiceCatalogueDraft,
): ServiceCatalogueSettingsPayload {
  return settingsToPayload(draft);
}

/**
 * Minutes, as the API stores them, split into the number and unit a doctor
 * reads. A four-hour laser session is "4 hours", not "240 minutes".
 */
export function splitDuration(minutes: number | null | undefined): {
  value: string;
  unit: ServiceDurationUnit;
} {
  if (!minutes || minutes <= 0) {
    return { value: "", unit: "minutes" };
  }

  // Only a clean multiple becomes hours; 90 minutes stays 90 minutes rather
  // than being shown as 1.5 and rounded on the way back.
  if (minutes >= 60 && minutes % 60 === 0) {
    return { value: String(minutes / 60), unit: "hours" };
  }

  return { value: String(minutes), unit: "minutes" };
}

export function toDurationMinutes(
  value: string,
  unit: ServiceDurationUnit,
): number | null {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return null;
  }

  const minutes = Math.round(unit === "hours" ? parsed * 60 : parsed);
  return minutes > 0 ? minutes : null;
}

export function formatDuration(minutes: number | null | undefined): string {
  const { value, unit } = splitDuration(minutes);
  if (!value) {
    return "—";
  }

  if (unit === "hours") {
    return `${value} hr`;
  }

  return `${value} min`;
}

export interface ServiceGstBreakdown {
  /** The value GST is charged on. */
  taxableValue: number;
  cgst: number;
  sgst: number;
  /** What the patient is billed, GST included. */
  total: number;
  rate: number;
}

/**
 * The GST rate a draft is actually at.
 *
 * A taxable service has no 0% option, so a draft that holds 0 or nothing (a
 * new one, or one just switched from exempt) is at the first rate — the one
 * the GST rate field already shows. Reading the raw field instead let the
 * split and the save use 0% while the field said 5%, until the rate was
 * changed by hand. Exempt is 0 whatever the field holds.
 */
export function effectiveServiceGstPercent(draft: {
  gstPercent: string;
  taxTreatment: ServiceTaxTreatment;
  taxRateId?: string | null;
}): number {
  if (draft.taxTreatment === "exempt") {
    return 0;
  }
  // A picked tax is the rate, 0% included (04-11-2026).
  if (draft.taxRateId) {
    return Number(draft.gstPercent) || 0;
  }
  return Number(draft.gstPercent) || SERVICE_GST_RATES[0];
}

/**
 * The GST split shown under the price.
 *
 * Two rules do all the work: an exempt service is never taxed whatever rate is
 * sitting in the field, and a GST-inclusive price is worked backwards out of
 * the total rather than having tax added on top of it. CGST and SGST are half
 * the rate each — intra-state supply, which is what a clinic bills.
 */
export function calculateServiceGst(input: {
  price: number;
  gstPercent: number;
  taxTreatment: ServiceTaxTreatment;
  priceIncludesGst: boolean;
}): ServiceGstBreakdown {
  const price = Number.isFinite(input.price) ? Math.max(0, input.price) : 0;
  const rate =
    input.taxTreatment === "exempt"
      ? 0
      : Number.isFinite(input.gstPercent)
        ? Math.max(0, input.gstPercent)
        : 0;

  if (rate === 0) {
    return { taxableValue: price, cgst: 0, sgst: 0, total: price, rate: 0 };
  }

  const taxableValue = input.priceIncludesGst
    ? price / (1 + rate / 100)
    : price;
  const tax = (taxableValue * rate) / 100;
  const half = round2(tax / 2);

  return {
    taxableValue: round2(taxableValue),
    cgst: half,
    sgst: half,
    // Built from the halves so the rows on screen always add up to the total,
    // even where halving the tax needed rounding.
    total: round2(round2(taxableValue) + half * 2),
    rate,
  };
}

function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function formatRupees(value: number): string {
  return `₹${Math.round(value).toLocaleString("en-IN")}`;
}

/**
 * The colour a service shows in on the calendar. Falls back to the palette,
 * picked from the service id, so a service with no colour set still reads as
 * itself rather than as every other uncoloured service.
 */
export function resolveServiceColor(
  color: string | null | undefined,
  seed: string,
): string {
  if (color?.trim()) {
    return color.trim();
  }

  const index =
    [...seed].reduce((sum, char) => sum + char.charCodeAt(0), 0) %
    SERVICE_COLOR_PALETTE.length;

  return SERVICE_COLOR_PALETTE[index];
}

/** Per-branch price if one is set, otherwise the headline price. */
export function priceForBranch(
  draft: Pick<ServiceCatalogueDraft, "price" | "branchPrices">,
  branchId: string,
): number {
  const override = draft.branchPrices.find(
    (item) => item.branchId === branchId,
  );
  return override ? override.price : Number(draft.price) || 0;
}

/**
 * What a branch charges for a service, off a saved row rather than a draft.
 *
 * The per-branch price is an override, not a replacement: a branch with no row
 * of its own bills the headline price, and a booking made with no branch in
 * hand does the same. Mirrors `resolveBranchPrice` on the backend so the price
 * reception sees is the price that gets billed.
 */
export function resolveBranchPrice(
  basePrice: number | string | null | undefined,
  branchPrices: ServiceBranchPrice[] | null | undefined,
  branchId: string | null | undefined,
): number {
  const base = Number(basePrice ?? 0);
  const fallback = Number.isFinite(base) ? base : 0;

  if (!branchId || !branchPrices?.length) {
    return fallback;
  }

  const override = branchPrices.find((item) => item.branchId === branchId);
  if (!override) {
    return fallback;
  }

  const price = Number(override.price);
  return Number.isFinite(price) ? price : fallback;
}

/**
 * What one row of the catalogue says about a service beyond its name.
 *
 * Derived rather than stored: the list has to answer "what does this cost the
 * patient, where is it offered, who can do it, is it public" without opening
 * anything, and every one of those is a computation over fields that are kept
 * separately.
 */
export interface ServiceListSummary {
  /** Headline price, and what the patient is billed once GST is applied. */
  price: number;
  patientPays: number;
  gstLabel: string;
  /** "All branches" (including when none are set), a branch name, or "2 branches". */
  availabilityLabel: string;
  /** "Any staff" until performers are assigned, else how many. */
  teamLabel: string;
}

export function summarizeServiceRow(
  row: {
    price: number;
    gstPercent: number;
    branchIds: string[];
    eligibleStaffIds: string[];
    taxTreatment: ServiceTaxTreatment;
    priceIncludesGst: boolean;
  },
  branches: Array<{ id: string; name: string }>,
): ServiceListSummary {
  const gst = calculateServiceGst({
    price: row.price,
    gstPercent: row.gstPercent,
    taxTreatment: row.taxTreatment,
    priceIncludesGst: row.priceIncludesGst,
  });

  const named = row.branchIds
    .map((id) => branches.find((branch) => branch.id === id)?.name)
    .filter((name): name is string => Boolean(name));

  // An empty list is "no branch restriction", not "offered nowhere" — the
  // column was added defaulted to `'{}'`, and booking reads it the same way, so
  // a service nobody has narrowed is genuinely offered everywhere. Anything
  // between is named when there is one and counted when there are several.
  const availabilityLabel =
    row.branchIds.length === 0
      ? "All branches"
      : branches.length > 0 && row.branchIds.length >= branches.length
        ? "All branches"
        : named.length === 1
          ? named[0]
          : `${row.branchIds.length} branches`;

  return {
    price: row.price,
    patientPays: gst.total,
    gstLabel: row.taxTreatment === "exempt" ? "Exempt" : `${gst.rate}%`,
    availabilityLabel,
    teamLabel:
      row.eligibleStaffIds.length === 0
        ? "Any staff"
        : `${row.eligibleStaffIds.length} assigned`,
  };
}

/**
 * One line in the picker a booking adds services from.
 *
 * The three sources a booking can charge for — consultation services,
 * procedures and packages — are flattened into one shape here so the picker
 * lists them together, the way reception thinks of them, while `kind` keeps
 * enough to add each the way its API needs.
 */
export interface ServicePickerOption {
  kind: "service" | "procedure" | "package";
  id: string;
  name: string;
  /** Visit type, procedure category or code — whatever tells two apart. */
  subtitle: string;
  price: number;
  /** The same colour this service shows in on the calendar. */
  color: string;
}

/** The value the appointment's add-service handler parses back. */
export function servicePickerValue(option: ServicePickerOption): string {
  return `${option.kind}:${option.id}`;
}

export function buildServicePickerOptions(input: {
  consultationServices: Array<{
    id: string;
    name: string;
    visitType?: string | null;
    price: number;
    calendarColor?: string | null;
    branchPrices?: ServiceBranchPrice[] | null;
  }>;
  procedures: Array<{
    id: string;
    name: string;
    code?: string | null;
    category?: string | null;
    baseCost: string | number;
    calendarColor?: string | null;
    branchPrices?: ServiceBranchPrice[] | null;
  }>;
  /**
   * The branch the booking is being made at. Given one, a service priced
   * differently there is offered at that branch's price rather than the
   * headline price — which is the whole point of setting one.
   */
  branchId?: string | null;
}): ServicePickerOption[] {
  return [
    ...input.consultationServices.map((item) => ({
      kind: "service" as const,
      id: item.id,
      name: item.name,
      // The visit type is part of the answer: the same name is priced one way
      // for a new visit and another for a follow-up.
      subtitle: item.visitType?.trim() || "Consultation",
      price: resolveBranchPrice(item.price, item.branchPrices, input.branchId),
      color: resolveServiceColor(item.calendarColor, item.id),
    })),
    ...input.procedures.map((item) => ({
      kind: "procedure" as const,
      id: item.id,
      name: item.name,
      subtitle:
        [item.category?.trim(), item.code?.trim()].filter(Boolean).join(" · ") ||
        "Procedure",
      price: resolveBranchPrice(
        item.baseCost,
        item.branchPrices,
        input.branchId,
      ),
      color: resolveServiceColor(item.calendarColor, item.id),
    })),
  ];
}

/**
 * The colour a service line on a booking should be shown in.
 *
 * A line does not store a colour: a procedure line keeps a link to the
 * catalogue, and a consultation service goes on as a custom line carrying only
 * its name and price. So the colour is resolved back — by id where there is
 * one, by name otherwise — and falls back to a stable colour derived from the
 * name, so even a hand-typed line reads as itself rather than as grey.
 */
export function resolveServiceLineColor(
  line: { procedureCatalogId?: string | null; name: string },
  options: ServicePickerOption[],
): string {
  if (line.procedureCatalogId) {
    const procedure = options.find(
      (option) =>
        option.kind === "procedure" && option.id === line.procedureCatalogId,
    );
    if (procedure) {
      return procedure.color;
    }
  }

  const name = line.name.trim().toLowerCase();
  const byName = options.find(
    (option) => option.name.trim().toLowerCase() === name,
  );

  return byName ? byName.color : resolveServiceColor(null, line.name);
}

/**
 * The colour a booking shows in on the calendar.
 *
 * Taken from the service the visit is for, so a doctor reading the day can tell
 * a full consultation from a ten-minute review from a laser session by colour
 * alone — which is the whole point of setting a colour on a service.
 *
 * Returns null when the booking has no service on it, which is every booking
 * made before services could be attached. The caller keeps its existing
 * category colour in that case rather than showing a colour that means nothing.
 */
export function resolveAppointmentCardColor(
  appointment: {
    primaryService?: { name: string; procedureCatalogId: string | null } | null;
  },
  options: ServicePickerOption[],
): string | null {
  const service = appointment.primaryService;
  if (!service?.name?.trim()) {
    return null;
  }

  return resolveServiceLineColor(
    {
      procedureCatalogId: service.procedureCatalogId,
      name: service.name,
    },
    options,
  );
}

/**
 * The distinct services on the bookings currently shown, for the legend.
 *
 * Built from what is on screen rather than from the whole catalogue: a clinic
 * with sixty services would otherwise get a legend nobody reads, and the only
 * colours worth explaining are the ones actually in front of the doctor.
 */
export function collectVisibleServiceLegend(
  appointments: Array<{
    primaryService?: { name: string; procedureCatalogId: string | null } | null;
  }>,
  options: ServicePickerOption[],
): Array<{ name: string; color: string }> {
  const byName = new Map<string, string>();

  for (const appointment of appointments) {
    const name = appointment.primaryService?.name?.trim();
    if (!name || byName.has(name)) {
      continue;
    }
    const color = resolveAppointmentCardColor(appointment, options);
    if (color) {
      byName.set(name, color);
    }
  }

  return [...byName.entries()]
    .map(([name, color]) => ({ name, color }))
    .sort((left, right) => left.name.localeCompare(right.name));
}

/**
 * The tinted chip a coloured service is shown in — a wash of its own colour
 * behind text in the same colour, matching how the booking's category and
 * visit-type badges already read.
 */
export function serviceChipStyle(color: string): {
  backgroundColor: string;
  borderColor: string;
  color: string;
} {
  return {
    backgroundColor: `color-mix(in srgb, ${color} 12%, transparent)`,
    borderColor: `color-mix(in srgb, ${color} 30%, transparent)`,
    color,
  };
}

/** Matches on name and on the subtitle, so "follow-up" or a code both find a row. */
export function filterServicePickerOptions(
  options: ServicePickerOption[],
  search: string,
): ServicePickerOption[] {
  const needle = search.trim().toLowerCase();
  if (!needle) {
    return options;
  }

  return options.filter(
    (option) =>
      option.name.toLowerCase().includes(needle) ||
      option.subtitle.toLowerCase().includes(needle),
  );
}

/**
 * The staff a service may actually be booked with.
 *
 * An empty `eligibleStaffIds` means "anyone" rather than "nobody" — the column
 * was added defaulted to `'{}'`, so reading it the other way would empty the
 * performer picker on every service a clinic has not yet restricted. A clinic
 * narrows a service by naming the staff who *may* perform it.
 */
export function filterEligiblePerformers<T extends { id: string }>(
  staff: T[],
  eligibleStaffIds: string[] | null | undefined,
): T[] {
  if (!eligibleStaffIds?.length) {
    return staff;
  }

  const eligible = staff.filter((member) =>
    eligibleStaffIds.includes(member.id),
  );

  // A service whose named performers are all off-duty or unlisted at this
  // branch would otherwise leave reception with an empty dropdown and no way
  // to book at all; showing everyone is the lesser failure.
  return eligible.length > 0 ? eligible : staff;
}

/**
 * The performer a booking should open on: the service's default, but only if
 * that person is actually offered in the picker.
 */
export function resolveDefaultPerformer<T extends { id: string }>(
  staff: T[],
  defaultPerformerId: string | null | undefined,
): string | null {
  if (!defaultPerformerId) {
    return null;
  }

  return staff.some((member) => member.id === defaultPerformerId)
    ? defaultPerformerId
    : null;
}

export function setBranchPrice(
  branchPrices: ServiceBranchPrice[],
  branchId: string,
  price: number,
): ServiceBranchPrice[] {
  const rest = branchPrices.filter((item) => item.branchId !== branchId);
  return [...rest, { branchId, price }];
}
