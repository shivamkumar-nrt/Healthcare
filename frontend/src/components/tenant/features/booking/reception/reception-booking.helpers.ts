// Pure, framework-free helpers for the reception booking wizard. Kept in one
// self-contained module (no runtime cross-imports) so it runs under `node
// --test` alongside the rest of the frontend unit tests.

export const SEQUENTIAL_GAP_MIN = 20; // consult → procedure gap (same-day sequential)
export const PROCEDURE_PAD_MIN = 30; // padding around procedure room bookings

/**
 * Pre-paid package lines wear the gold the package picker already uses, so a
 * chip that costs nothing does not look like a service someone forgot to price.
 */
export const PACKAGE_LINE_COLOR = "#B58A3C";

export type TimingMode = "sequential" | "parallel";
export type ProcedureSource = "package" | "new";

/**
 * A service chosen for one half of the visit while it is being booked.
 *
 * Held as a draft rather than written straight away: nothing exists to attach
 * it to until the visit is created, and reception must be able to change its
 * mind — including abandoning the booking — without leaving charges behind.
 */
export interface BookingServiceDraft {
  /** Local list key. The same service may legitimately be added twice. */
  key: string;
  kind: "service" | "procedure" | "package";
  id: string;
  name: string;
  price: number;
  color: string;
  /**
   * Already paid for by the patient's package, so it is shown as part of the
   * session but never billed again and never removed by hand — it is there
   * because the package is, and it goes when the package does.
   */
  prepaid?: boolean;
  /** A default procedure's marker, e.g. "aesthetic-consultation". */
  systemKey?: string | null;
}

/** The default service booked with an Aesthetic Consultant, not a therapist. */
export const AESTHETIC_CONSULTATION_SYSTEM_KEY = "aesthetic-consultation";

/** What the create-visit API takes for one service line. */
export interface VisitServiceLineInput {
  procedureCatalogId?: string;
  name?: string;
  quantity: number;
  unitPrice: number;
}

/**
 * Turns the drafts into API lines.
 *
 * A procedure goes by id so the line keeps its link to the catalogue; a
 * consultation service or a package has no column on the line, so it goes as a
 * name and a price — the same rule the appointment's own service picker uses,
 * so a service added at booking and one added later come out identical.
 */
export function toVisitServiceLines(
  drafts: BookingServiceDraft[],
): VisitServiceLineInput[] {
  return drafts.map((draft) =>
    draft.kind === "procedure"
      ? {
          procedureCatalogId: draft.id,
          quantity: 1,
          unitPrice: draft.price,
        }
      : { name: draft.name, quantity: 1, unitPrice: draft.price },
  );
}

/**
 * The procedure a "new procedure" session is actually booking, read off its own
 * service lines.
 *
 * There is no separate pick-from-the-master step any more: the procedure is
 * chosen in Services like everything else billable, and the first procedure line
 * on the panel *is* the session's procedure. Keeping it derived rather than
 * stored is the point — the procedure that gets scheduled and the procedure that
 * gets billed cannot drift apart, which they could while reception picked them
 * in two places. Any further procedure lines are billed as extras on the same
 * session.
 */
export function selectedProcedureId(panel: PanelState): string {
  return (
    panel.services.find(
      // A pre-paid line belongs to a package, not to a procedure being chosen.
      (service) => service.kind === "procedure" && !service.prepaid,
    )?.id ?? ""
  );
}

/**
 * The procedure a package sitting is for.
 *
 * The package's own (pre-paid) line when it lists one. A package that lists
 * none — recorded free-hand, or from a template with no procedure — leaves it
 * to reception: the first procedure added under Services is the sitting's
 * procedure, covered by the package rather than charged. "" until there is one.
 */
/**
 * Whether the session's procedure is the default Aesthetic Consultation, which
 * is booked against an Aesthetic Consultant (therapist optional) instead of a
 * therapist.
 */
export function isAestheticConsultationPanel(panel: PanelState): boolean {
  const procedureId =
    panel.source === "new"
      ? selectedProcedureId(panel)
      : packageSittingProcedureId(panel);
  if (!procedureId) return false;
  return panel.services.some(
    (service) =>
      service.kind === "procedure" &&
      service.id === procedureId &&
      service.systemKey === AESTHETIC_CONSULTATION_SYSTEM_KEY,
  );
}

export function packageSittingProcedureId(panel: PanelState): string {
  const covered = panel.services.find(
    (service) => service.kind === "procedure" && service.prepaid,
  );
  return covered?.id ?? selectedProcedureId(panel);
}

/**
 * A package sitting's own lines, shown as selected so reception can see what
 * the sitting covers without picking anything.
 *
 * Priced at zero and flagged pre-paid: the patient bought these sittings
 * already, and the API resolves the sitting's procedure from the package
 * itself, so nothing here is billed or sent.
 */
export function packageServiceDrafts(pkg: {
  id: string;
  procedures?: Array<{ procedureId: string; procedureName: string }>;
}): BookingServiceDraft[] {
  return (pkg.procedures ?? []).map((procedure, index) => ({
    key: `pkg-${pkg.id}-${procedure.procedureId}-${index}`,
    kind: "procedure",
    id: procedure.procedureId,
    name: procedure.procedureName,
    price: 0,
    color: PACKAGE_LINE_COLOR,
    prepaid: true,
  }));
}

/** The package's own lines swapped for another package's — extras untouched. */
export function withPackageServices(
  services: BookingServiceDraft[],
  packageLines: BookingServiceDraft[],
): BookingServiceDraft[] {
  return [...services.filter((service) => !service.prepaid), ...packageLines];
}

/**
 * The patient's own purchase of a procedure package, for a booking started
 * from that package ("Book" on Procedure Master > Packages, QA A230). One with
 * sittings left comes first; null when they have not bought it.
 */
export function findPatientPackageFromTemplate<
  T extends { procedurePackageId?: string | null; sittingsRemaining: number },
>(packages: T[], procedurePackageId: string): T | null {
  if (!procedurePackageId) return null;
  const bought = packages.filter(
    (item) => item.procedurePackageId === procedurePackageId,
  );
  return bought.find((item) => item.sittingsRemaining > 0) ?? bought[0] ?? null;
}

/**
 * The procedure block's service lines as the API should receive them — the
 * session's own procedure removed.
 *
 * The API prices the scheduled procedure from the catalogue itself and holds it
 * as the block's `totalCost`, then bills these lines on top. Sending the
 * procedure through both doors would charge the patient for it twice. The same
 * reasoning drops a package's pre-paid lines: the sittings are already bought.
 * A second procedure line is a genuine extra and stays.
 */
export function procedureExtraServices(
  panel: PanelState,
): BookingServiceDraft[] {
  const billable = panel.services.filter((service) => !service.prepaid);
  if (
    panel.source !== "new" &&
    panel.services.some(
      (service) => service.kind === "procedure" && service.prepaid,
    )
  ) {
    return billable;
  }
  // A new procedure, or a package that lists none: the first procedure line is
  // the session itself, priced by the API (or covered by the package).
  const sessionLine = billable.find((service) => service.kind === "procedure");
  return sessionLine
    ? billable.filter((service) => service.key !== sessionLine.key)
    : billable;
}

export function sumBookingServices(drafts: BookingServiceDraft[]): number {
  return Number(
    drafts.reduce((total, draft) => total + (draft.price || 0), 0).toFixed(2),
  );
}

/**
 * The kinds of consultation reception can book, in the order the picker lists
 * them.
 *
 * Listed here rather than in the wizard because the reducer needs the default
 * too, and the two disagreeing is the bug this shape prevents.
 */
export const CONSULT_TYPES = [
  "Follow-up",
  "New consultation",
  "Procedure review",
] as const;

export type ConsultType = (typeof CONSULT_TYPES)[number];

/**
 * What a consultation is unless reception says otherwise.
 *
 * Named, rather than taken as "whatever happens to be first in the list". The
 * picker read `CONSULT_TYPES[0]` when the field was empty, so the array's
 * display order was silently also the default, and a list written with
 * Follow-up first meant every new booking presented as a follow-up — wrong for
 * the common case, which is a patient who has not been seen before.
 */
export const DEFAULT_CONSULT_TYPE: ConsultType = "New consultation";

const SLOT_BLOCK_LABELS: Record<string, string> = {
  reserved: "Room already booked",
  "consultant-busy": "Consultant already booked",
  "consultant-off": "Outside the consultant's timings",
  "consultant-on-leave": "Consultant on leave",
  "therapist-busy": "Therapist already booked",
  "therapist-off": "Outside the therapist's procedure timings",
  "therapist-on-leave": "Therapist on leave",
  "clinic-closed": "Clinic closed",
  "outside-hours": "Outside the room's hours",
  elapsed: "Time has passed",
};

/** Why a slot cannot be booked, in words, for its tooltip. */
export function describeSlotBlock(
  reason: string | null | undefined,
): string | undefined {
  if (!reason) return undefined;
  return SLOT_BLOCK_LABELS[reason] ?? reason;
}

/** The parts of a doctor the consult-type picker and its fee read. */
export interface ConsultTypeDoctor {
  fee: number;
  consultationTypes?: { name: string; amount: number }[];
}

const sameConsultType = (
  a: string | null | undefined,
  b: string | null | undefined,
) => (a ?? "").trim().toLowerCase() === (b ?? "").trim().toLowerCase();

/**
 * The consult types to offer for a doctor: the consultations they set up in
 * staff onboarding, or the generic list when they have none (or none is
 * chosen yet). A type already on the booking stays listed even if the doctor
 * no longer offers it, so editing a visit never shows an empty picker.
 */
export function consultTypeOptions(
  doctor: ConsultTypeDoctor | null | undefined,
  current?: string,
): string[] {
  const offered = (doctor?.consultationTypes ?? []).map((type) => type.name);
  const options = offered.length > 0 ? offered : [...CONSULT_TYPES];
  if (current && !options.some((name) => sameConsultType(name, current))) {
    options.push(current);
  }
  return options;
}

/**
 * The consult type to land on when a doctor is picked: the current one if the
 * doctor offers it, else their first consultation, else the generic default.
 */
export function consultTypeForDoctor(
  doctor: ConsultTypeDoctor | null | undefined,
  current: string,
): string {
  const offered = doctor?.consultationTypes ?? [];
  if (offered.length === 0) {
    return current || DEFAULT_CONSULT_TYPE;
  }
  const kept = offered.find((type) => sameConsultType(type.name, current));
  return (kept ?? offered[0]).name;
}

/** The length of the chosen consult type as the doctor set it, if any. */
export function consultDurationFor(
  doctor:
    | { consultationTypes?: { name: string; durationMinutes?: number }[] }
    | null
    | undefined,
  consultType: string,
): number | null {
  const match = (doctor?.consultationTypes ?? []).find((type) =>
    sameConsultType(type.name, consultType),
  );
  return match?.durationMinutes && match.durationMinutes > 0
    ? match.durationMinutes
    : null;
}

/** The duration choices, with a consult type's own length added if new. */
export function consultDurationOptions(
  base: number[],
  extra: number | null,
): number[] {
  return [...new Set([...base, ...(extra ? [extra] : [])])].sort(
    (a, b) => a - b,
  );
}

/**
 * What the therapist's fee comes to: the chosen fee type's amount as the
 * therapist priced it, or 0 when none is chosen (or the therapist no longer
 * offers it). Unlike a consultation there is no fallback fee — a procedure
 * carries a therapist fee only when reception picks one.
 */
export function therapistFeeFor(
  therapist:
    | { consultationTypes?: { name: string; amount: number }[] }
    | null
    | undefined,
  feeType: string,
): number {
  if (!feeType.trim()) return 0;
  return (
    (therapist?.consultationTypes ?? []).find((type) =>
      sameConsultType(type.name, feeType),
    )?.amount ?? 0
  );
}

/**
 * What the consultation costs: the amount of the chosen consult type as the

 * doctor priced it; else the doctor's base fee; else their first priced type.
 * The API charges by the same rule (`resolveConsultFeeAmount`), so the quote
 * matches the bill.
 *
 * The last step matters for doctors set up through staff onboarding, whose
 * fee lives only on their consultation types: without it a type they do not
 * list (the generic "New consultation") was quoted and billed at 0.
 */
export function consultFeeFor(
  doctor: ConsultTypeDoctor | null | undefined,
  consultType: string,
): number {
  if (!doctor) return 0;
  const offered = doctor.consultationTypes ?? [];
  const match = offered.find((type) => sameConsultType(type.name, consultType));
  if (match) return match.amount;
  if (doctor.fee > 0) return doctor.fee;
  return offered.find((type) => type.amount > 0)?.amount ?? 0;
}

export interface PanelState {
  branchId: string;
  date: string; // "yyyy-mm-dd"
  duration: number; // minutes
  selectedTime: string; // "HH:MM" or ""
  // consult-only
  doctorId: string;
  departmentId: string;
  consultType: string;
  // procedure-only
  source: ProcedureSource;
  packageId: string;
  /** The Aesthetic Consultant of an Aesthetic Consultation; "" otherwise. */
  consultantId: string;
  therapistId: string;
  /**
   * The therapist's fee type charged on this session ("" = none): one of the
   * consultation types on the therapist's own profile. The API prices it.
   */
  therapistFeeType: string;
  /** Billable services chosen for this half of the visit. */
  services: BookingServiceDraft[];
}

export interface ReceptionBookingState {
  step: 1 | 2 | 3 | 4;
  furthestStep: number;
  includeConsult: boolean;
  includeProcedure: boolean;
  consult: PanelState;
  procedure: PanelState;
  timingMode: TimingMode;
  gapOverride: boolean;
}

export interface ReceptionSlot {
  startTime: string;
  endTime: string;
  label: string;
  isAvailable: boolean;
  availableCount: number;
  blockedReason?: string | null;
}

export interface ReceptionSlotSource {
  startTime: string;
  endTime: string;
  isAvailable: boolean;
  availableCount: number;
  blockedReason?: string | null;
}

export interface ReceptionSlotGroups {
  morning: ReceptionSlot[];
  evening: ReceptionSlot[];
}

export type ChipState =
  "available" | "booked" | "selected" | "conflict" | "overlap-ok";

export interface QuickPick {
  date: string;
  startTime: string;
  label: string;
  branchId: string;
  otherLocation: boolean;
}

export interface DerivedBooking {
  sameDay: boolean;
  consultStart: number | null;
  consultEnd: number | null;
  procStart: number | null;
  procEnd: number | null;
}

export interface ReceptionValidation {
  canProceedToSlots: boolean;
  canReview: boolean;
  missing: string[];
  hasConflict: boolean;
}

// ---- time utilities ----

export function timeToMinutes(value: string): number | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec((value ?? "").trim());
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) return null;
  return hours * 60 + minutes;
}

export function minutesToTime(total: number): string {
  const normalized = ((total % 1440) + 1440) % 1440;
  const hours = Math.floor(normalized / 60);
  const minutes = normalized % 60;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

export function normalizeSlotTime(value: string): string {
  const minutes = timeToMinutes(value);
  return minutes == null ? value : minutesToTime(minutes);
}

export function formatTimeLabel(value: string): string {
  const minutes = timeToMinutes(value);
  if (minutes == null) return value;
  let hours = Math.floor(minutes / 60);
  const mins = minutes % 60;
  const suffix = hours >= 12 ? "PM" : "AM";
  hours = hours % 12 || 12;
  return `${hours}:${String(mins).padStart(2, "0")} ${suffix}`;
}

export function formatDateInputValue(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function addDays(dateIso: string, days: number): string {
  const date = new Date(`${dateIso}T00:00:00`);
  date.setDate(date.getDate() + days);
  return formatDateInputValue(date);
}

export function formatDateShort(dateIso: string): string {
  try {
    return new Date(`${dateIso}T00:00:00`).toLocaleDateString("en-IN", {
      weekday: "short",
      day: "numeric",
      month: "short",
    });
  } catch {
    return dateIso;
  }
}

// ---- slot mapping ----

export function toReceptionSlots(
  slots: ReceptionSlotSource[],
): ReceptionSlot[] {
  return slots.map((slot) => ({
    startTime: slot.startTime,
    endTime: slot.endTime,
    label: formatTimeLabel(slot.startTime),
    isAvailable: slot.isAvailable,
    availableCount: slot.availableCount,
    blockedReason: slot.blockedReason ?? null,
  }));
}

/**
 * Greys out slots that have already gone by, as a second line behind the API.
 *
 * The slot endpoints already mark elapsed slots, but the grid is fetched once
 * and then sits open at the desk: a list loaded at 11 am still offered 11:30
 * as free at 5 pm. Applied whenever the slots are shown, against the clock at
 * that moment. Same rule as the server — a slot is gone once its START has
 * passed (at 11:15 the 11:00 slot is no longer offered) — and a slot already
 * blocked for another reason keeps that reason.
 */
export function markElapsedReceptionSlots(
  slots: ReceptionSlot[] | null,
  dateIso: string,
  now: Date,
): ReceptionSlot[] | null {
  if (!slots || !dateIso) return slots;
  const today = formatDateInputValue(now);
  if (dateIso > today) return slots;
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  let changed = false;
  const marked = slots.map((slot) => {
    if (!slot.isAvailable) return slot;
    const startMinutes = timeToMinutes(slot.startTime.slice(0, 5));
    const elapsed =
      dateIso < today || (startMinutes != null && startMinutes < nowMinutes);
    if (!elapsed) return slot;
    changed = true;
    return {
      ...slot,
      isAvailable: false,
      availableCount: 0,
      blockedReason: "elapsed",
    };
  });
  return changed ? marked : slots;
}

/** Split into morning/evening at 12:00 — parity with groupAppointmentSlotsByPeriod. */
export function groupReceptionSlotsByPeriod(
  slots: ReceptionSlot[],
): ReceptionSlotGroups {
  const morning: ReceptionSlot[] = [];
  const evening: ReceptionSlot[] = [];
  for (const slot of slots) {
    const minutes = timeToMinutes(slot.startTime);
    if (minutes != null && minutes >= 12 * 60) {
      evening.push(slot);
    } else {
      morning.push(slot);
    }
  }
  return { morning, evening };
}

// ---- chip state ----

export function computeChipState(args: {
  slot: ReceptionSlot;
  panel: "consult" | "procedure";
  panelSelectedTime: string;
  otherStart: number | null;
  otherEnd: number | null;
  duration: number;
  sameDay: boolean;
  timingMode: TimingMode;
  gapOverride: boolean;
}): ChipState {
  const { slot } = args;
  if (!slot.isAvailable || slot.availableCount <= 0) {
    return "booked";
  }
  if (
    args.panelSelectedTime &&
    normalizeSlotTime(slot.startTime) ===
      normalizeSlotTime(args.panelSelectedTime)
  ) {
    return "selected";
  }
  // The consultation grid never conflicts — it is picked first; only the
  // procedure grid reacts to the chosen consult slot.
  if (args.panel === "consult") {
    return "available";
  }
  if (!args.sameDay || args.otherStart == null || args.otherEnd == null) {
    return "available";
  }
  const start = timeToMinutes(slot.startTime);
  if (start == null) {
    return "available";
  }
  const end = start + args.duration;
  const overlaps = start < args.otherEnd && end > args.otherStart;
  if (args.timingMode === "parallel") {
    return overlaps ? "overlap-ok" : "available";
  }
  const tooClose = start < args.otherEnd + SEQUENTIAL_GAP_MIN;
  if ((overlaps || tooClose) && !args.gapOverride) {
    return "conflict";
  }
  return "available";
}

// ---- quick picks (earliest free slot across dates) ----

export function firstAvailableSlot(
  slots: ReceptionSlot[],
): ReceptionSlot | null {
  let best: ReceptionSlot | null = null;
  let bestMinutes = Number.POSITIVE_INFINITY;
  for (const slot of slots) {
    if (!slot.isAvailable || slot.availableCount <= 0) continue;
    const minutes = timeToMinutes(slot.startTime);
    if (minutes != null && minutes < bestMinutes) {
      bestMinutes = minutes;
      best = slot;
    }
  }
  return best;
}

export function pickNextAvailable(input: {
  slotsByDate: Record<string, ReceptionSlot[]>;
  orderedDates: string[];
  baseDate: string;
  panelBranchId: string;
  branchByDate?: Record<string, string>;
  count?: number;
}): QuickPick[] {
  const out: QuickPick[] = [];
  const count = input.count ?? 3;
  for (const date of input.orderedDates) {
    if (out.length >= count) break;
    const first = firstAvailableSlot(input.slotsByDate[date] ?? []);
    if (!first) continue;
    const branchId = input.branchByDate?.[date] ?? input.panelBranchId;
    const label =
      date === input.baseDate
        ? "Selected date"
        : out.length === 0
          ? "Next available"
          : "Same day next week";
    out.push({
      date,
      startTime: first.startTime,
      label,
      branchId,
      otherLocation: branchId !== input.panelBranchId,
    });
  }
  return out;
}

// ---- derived state + validation ----

export function isSameDay(state: ReceptionBookingState): boolean {
  return (
    state.includeConsult &&
    state.includeProcedure &&
    Boolean(state.consult.date) &&
    state.consult.date === state.procedure.date
  );
}

export function getDerived(state: ReceptionBookingState): DerivedBooking {
  const consultStart = state.consult.selectedTime
    ? timeToMinutes(state.consult.selectedTime)
    : null;
  const consultEnd =
    consultStart == null ? null : consultStart + state.consult.duration;
  const procStart = state.procedure.selectedTime
    ? timeToMinutes(state.procedure.selectedTime)
    : null;
  const procEnd =
    procStart == null ? null : procStart + state.procedure.duration;
  return {
    sameDay: isSameDay(state),
    consultStart,
    consultEnd,
    procStart,
    procEnd,
  };
}

export function getReceptionValidation(
  state: ReceptionBookingState,
  derived: DerivedBooking,
): ReceptionValidation {
  const hasType = state.includeConsult || state.includeProcedure;

  const consultComplete =
    !state.includeConsult ||
    Boolean(
      state.consult.branchId &&
      state.consult.date &&
      state.consult.doctorId &&
      state.consult.selectedTime,
    );
  const procedureComplete =
    !state.includeProcedure ||
    Boolean(
      state.procedure.branchId &&
      state.procedure.date &&
      // Booked against people (02-11-2026): the consultant of an Aesthetic
      // Consultation (therapist optional), the therapist of anything else.
      (isAestheticConsultationPanel(state.procedure)
        ? state.procedure.consultantId
        : state.procedure.therapistId) &&
      state.procedure.selectedTime &&
      (state.procedure.source === "new"
        ? selectedProcedureId(state.procedure)
        : state.procedure.packageId &&
          packageSittingProcedureId(state.procedure)),
    );

  /*
   * What is still missing, named field by field.
   *
   * The footer used to say only "complete every selected appointment", which
   * is true and useless: a booking held up by an unchosen therapist looked
   * identical to one held up by anything else, and the therapist field said
   * "Any available" as though it had already been answered. Every condition
   * `canReview` tests is listed here so the screen can say which one it is.
   */
  const missing: string[] = [];
  if (state.includeConsult) {
    if (!state.consult.doctorId) missing.push("a doctor for the consultation");
    if (!state.consult.selectedTime) missing.push("a consultation slot");
  }
  if (state.includeProcedure) {
    if (
      state.procedure.source === "new"
        ? !selectedProcedureId(state.procedure)
        : !state.procedure.packageId
    ) {
      missing.push(
        state.procedure.source === "new"
          ? "a procedure from Services"
          : "a package",
      );
    } else if (
      state.procedure.source !== "new" &&
      !packageSittingProcedureId(state.procedure)
    ) {
      missing.push("the sitting's procedure (add it under Services)");
    }
    if (isAestheticConsultationPanel(state.procedure)) {
      if (!state.procedure.consultantId) {
        missing.push("an Aesthetic Consultant");
      }
    } else if (!state.procedure.therapistId) {
      missing.push("a therapist");
    }
    if (!state.procedure.selectedTime) missing.push("a procedure slot");
  }

  let hasConflict = false;
  if (
    derived.sameDay &&
    state.timingMode === "sequential" &&
    derived.consultEnd != null &&
    derived.procStart != null &&
    !state.gapOverride
  ) {
    hasConflict = derived.procStart < derived.consultEnd + SEQUENTIAL_GAP_MIN;
  }

  return {
    canProceedToSlots: hasType,
    canReview: hasType && consultComplete && procedureComplete && !hasConflict,
    missing,
    hasConflict,
  };
}

/**
 * Everything that still stops the booking, in the order the screen asks for
 * it. The review button stays clickable; pressing it early lists these in a
 * toast instead of leaving reception to guess why nothing happens.
 */
export function getBookingBlockers(
  state: Pick<ReceptionBookingState, "includeConsult" | "includeProcedure">,
  validation: Pick<ReceptionValidation, "missing" | "hasConflict">,
  hasPatient: boolean,
): string[] {
  const blockers: string[] = [];
  if (!hasPatient) blockers.push("a patient");
  if (!state.includeConsult && !state.includeProcedure) {
    blockers.push("tick Consultation or Procedure");
  }
  blockers.push(...validation.missing);
  if (validation.hasConflict) {
    blockers.push(
      `a procedure slot at least ${SEQUENTIAL_GAP_MIN} min after the consultation ends, or switch the same-visit flow to Parallel`,
    );
  }
  return blockers;
}

/**
 * Seeds the quick-register dialog from whatever reception already typed in the
 * patient search box: a query made only of phone characters is treated as the
 * number, anything else as the patient's name.
 */
export function splitPatientSearchQuery(query: string): {
  name?: string;
  phone?: string;
} {
  const trimmed = query.trim();
  if (!trimmed) return {};
  if (/^[\d\s+()-]+$/.test(trimmed)) {
    return { phone: trimmed };
  }
  return { name: trimmed };
}
