"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  CalendarClock,
  Check,
  CheckCircle2,
  ArrowLeft,
  ArrowRight,
  ChevronsUpDown,
  ClipboardList,
  Loader2,
  Lock,
  Plus,
  RotateCcw,
  Search,
  X,
} from "lucide-react";
import {
  MODAL_HEADER_BAND_CLASS,
  MODAL_HEADER_CLOSE_CLASS,
} from "@/components/ui/dialog";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Command,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/components/ui/utils";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import {
  appointmentsService,
  type AppointmentPatientMeta,
} from "@/services/appointments.service";
import {
  bookingService,
  type BookingProvider,
} from "@/services/booking.service";
import {
  calculateFollowUpDate,
  formatFollowUpDateLabel,
  formatFollowUpInterval,
  type FollowUpFrequency,
} from "@/components/tenant/features/consultations/follow-up-date.helpers";
import {
  formatProcedureFollowUpInterval,
  parseProcedureFollowUpInterval,
} from "@/components/tenant/features/procedures/procedure-follow-up.helpers";
import { procedureInventoryService } from "@/services/procedure-inventory.service";
import {
  procedureRecordService,
  type ProcedureDoctorDecision,
  type ProcedureRecord,
  type ProcedureRecordBookingContext,
} from "@/services/procedure-record.service";
import { formatCurrencyAmount } from "@/lib/currency-format";
import type { BillingInvoice } from "@/services/billing.service";
import {
  AppointmentPaymentDialog,
  type AppointmentPaymentTarget,
} from "@/components/tenant/features/schedule/AppointmentPaymentDialog";



import {
  createAdvisedPlan,
  getPatientJourney,
  type JourneyHeader,
  type JourneySidebar,
} from "@/services/patient-journey.service";
import { settingsService } from "@/services/settings.service";
import { JourneyAdvisedPlans } from "@/components/tenant/features/patients/journey/JourneyAdvisedPlans";
import { journeyFontClass } from "@/components/tenant/features/patients/journey/journey-fonts";
import {
  Chip,
  ChipRow,
  Field,
  NativeSelect,
  SectionCard,
  Segmented,
  YesNo,
} from "./procedure-record-ui";
import {
  ProcedureRecordPatientBar,
  ProcedureRecordSteps,
  WIZARD_STEPS,
  WIZARD_STEP_PERMISSIONS,
  isWizardStep,
  type WizardStepId,
} from "./ProcedureRecordWizard";
import { ProcedureRecordSessionsStep } from "./ProcedureRecordSessionsStep";
import { ProcedureRecordConsultStep } from "./ProcedureRecordConsultStep";
import {
  ProcedureRecordCostsStep,
  ProcedureRecordPlanStep,
  emptyPlanDraft,
  planName,
  planNeedsGate,
  usablePlanItems,
  type PlanDraft,
} from "./ProcedureRecordPlanStep";
import { planIntervalError } from "./procedure-record-plan.helpers";
import { hasPreviousSessions, landingStep } from "./procedure-record-landing";
import { ProcedureRecordEstimateSheet } from "./ProcedureRecordEstimateSheet";
import {
  carryTechniqueForward,
  findLastSession,
  positiveScreeningCautions,
  sortSessionsNewestFirst,
  toPreviousSession,
} from "./procedure-record-consult.helpers";
import {
  CATEGORY_NOTES,
  COMPLICATION_ITEM,
  PROCEDURE_TEMPLATES,
  doctorReviewMandatoryReason,
  normaliseFlagLabels,
  splitMulti,
  toggleMulti,
  type TemplateField,
} from "./procedure-record-templates";
import {
  INJECTABLE_GATE_CHECKS,
  advisedIntervalPayload,
} from "@/components/tenant/features/patients/journey/journey.helpers";
import { useAuth } from "@/contexts/AuthContext";
import { hasPermissionSlug } from "@/components/tenant/features/consultations/consultations-list.helpers";
import { getTodayIsoDate } from "@/lib/iso-date";

const CATEGORIES = [
  "MediFacial / Cleanup",
  "Chemical Peel",
  "Laser Hair Reduction",
  "Q-Switched / Pico Laser",
  "IPL",
  "MNRF / Microneedling",
  "Skin Booster / Mesotherapy",
  "PRP / GFC / Hair Treatment",
  "RF Cautery / Wart / Skin Tag Removal",
  "Intralesional Injection",
  "Nail Procedure",
  "Other",
];
const DIAGNOSES = [
  "Acne",
  "Acne marks",
  "Acne scars",
  "Melasma",
  "Pigmentation",
  "Hair fall",
  "Hair reduction",
  "Skin rejuvenation",
  "Wart / skin tag",
  "Keloid / alopecia areata",
  "Other",
];
const AREAS = [
  "Face",
  "Neck",
  "Underarms",
  "Arms",
  "Legs",
  "Back",
  "Chest",
  "Bikini",
  "Scalp",
  "Localized area",
  "Other",
];
const PRE_FLAGS = [
  "Consent taken",
  "Photos taken",
  "Allergy checked",
  "Pregnancy status checked",
  "Patient counselled about expected response",
  "Numbing applied",
  "Test patch done",
];
const POST_FLAGS = [
  "Patient tolerated procedure well",
  "Sunscreen and moisturizer advised",
  "WhatsApp post-care sent",
  "Medicines prescribed",
  "Next session advised",
];
const RESPONSE_ITEMS = [
  "Normal redness",
  "Swelling",
  "Pinpoint bleeding",
  "Frosting",
  "Burning",
  "Bruising",
  COMPLICATION_ITEM,
];
const ANAESTHESIA = ["None", "Topical", "Local"];
const TOLERANCE = ["Good", "Average", "Poor"];

interface SelectedPatient {
  id: string;
  fullName: string;
  patientNumber: string;
  phone?: string | null;
}

interface ConsumableRow {
  productName: string;
  qty: string;
  batchNo: string;
  expiry: string;
  /** Master consumable id — null for free-text items (no stock movement). */
  consumableId: string | null;
  unitCost: number | null;
  openedById: string;
  verifiedById: string;
}

interface EquipmentRow {
  equipmentId: string;
  label: string;
}

interface FormState {
  procedureCategory: string;
  recordDate: string;
  treatingDoctor: string;
  performedBy: string;
  assistedBy: string;
  diagnosis: string[];
  /** Free text behind the "Other" diagnosis chip. */
  diagnosisOther: string;
  areaTreated: string[];
  /** Free text behind the "Other" area chip. */
  areaOther: string;
  // Step 02 — the aesthetic consultation, held on the same record as the
  // sitting it led to rather than as a document of its own: the two are read
  // together, and a consultation filed separately is one nobody opens.
  concernZones: string[];
  patientExpectation: string;
  treatmentsTried: string;
  timelineDriver: string;
  fitzpatrickType: string;
  glogauType: string;
  attachedReports: string;
  areaFindings: string;
  screeningFlags: Record<string, boolean>;
  preFlags: string[];
  preNotes: string;
  procedureName: string;
  sessionNumber: string;
  productDevice: string;
  machineSettings: string;
  areaCovered: string;
  duration: string;
  anaesthesia: string;
  tolerance: string;
  painScore: string;
  categorySpecific: Record<string, string>;
  consumables: ConsumableRow[];
  equipment: EquipmentRow[];
  /** Only answered items are present — an absent key is an unanswered question. */
  response: Record<string, boolean>;
  responseDetails: string;
  postFlags: string[];
  postNotes: string;
  /** The follow-up interval, as the consultation screen holds it: "2" + "weekly". */
  followUpCount: string;
  followUpFrequency: FollowUpFrequency | "";
  doctorReviewRequired: string;
  followUpDate: string;
  /** True once a date was picked by hand, which stops the calculation overwriting it. */
  followUpDateTouched: boolean;
  followUpPlan: string;
}

const emptyForm = (): FormState => ({
  procedureCategory: CATEGORIES[0],
  recordDate: new Date().toISOString().slice(0, 10),
  treatingDoctor: "",
  performedBy: "",
  assistedBy: "",
  diagnosis: [],
  diagnosisOther: "",
  areaTreated: [],
  areaOther: "",
  concernZones: [],
  patientExpectation: "",
  treatmentsTried: "",
  timelineDriver: "",
  fitzpatrickType: "",
  glogauType: "",
  attachedReports: "",
  areaFindings: "",
  screeningFlags: {},
  preFlags: [],
  preNotes: "",
  // Starts as the default category, so the two are in step from the first
  // render rather than only once a chip is clicked.
  procedureName: CATEGORIES[0],
  sessionNumber: "",
  productDevice: "",
  machineSettings: "",
  areaCovered: "",
  duration: "",
  anaesthesia: ANAESTHESIA[0],
  tolerance: TOLERANCE[0],
  painScore: "0",
  categorySpecific: {},
  consumables: [],
  equipment: [],
  response: {},
  responseDetails: "",
  postFlags: [],
  postNotes: "",
  followUpCount: "",
  followUpFrequency: "",
  doctorReviewRequired: "",
  followUpDate: "",
  followUpDateTouched: false,
  followUpPlan: "",
});

function flagsToLabels(flags: Record<string, boolean>): string[] {
  return Object.entries(flags)
    .filter(([, on]) => on)
    .map(([label]) => label);
}

function labelsToFlags(labels: string[]): Record<string, boolean> {
  return labels.reduce<Record<string, boolean>>((acc, label) => {
    acc[label] = true;
    return acc;
  }, {});
}

function detailString(
  details: Record<string, unknown>,
  key: string,
  fallback = "",
): string {
  const value = details[key];
  return value == null ? fallback : String(value);
}

// Best-effort mapping from a catalog procedure name to a record category — used
// when pre-filling the record from a scheduled procedure on the calendar.
function guessCategory(name: string): string {
  const n = name.toLowerCase();
  if (n.includes("peel")) return "Chemical Peel";
  if (n.includes("q-switch") || n.includes("qswitch") || n.includes("pico"))
    return "Q-Switched / Pico Laser";
  if (
    n.includes("hair reduction") ||
    n.includes("lhr") ||
    n.includes("laser hair")
  )
    return "Laser Hair Reduction";
  if (n.includes("ipl")) return "IPL";
  if (n.includes("mnrf") || n.includes("microneedl"))
    return "MNRF / Microneedling";
  if (n.includes("booster") || n.includes("meso"))
    return "Skin Booster / Mesotherapy";
  if (n.includes("prp") || n.includes("gfc"))
    return "PRP / GFC / Hair Treatment";
  if (n.includes("wart") || n.includes("skin tag") || n.includes("cautery"))
    return "RF Cautery / Wart / Skin Tag Removal";
  if (n.includes("intralesional") || n.includes("injection"))
    return "Intralesional Injection";
  if (n.includes("nail")) return "Nail Procedure";
  if (
    n.includes("facial") ||
    n.includes("hydra") ||
    n.includes("cleanup") ||
    n.includes("carbon")
  )
    return "MediFacial / Cleanup";
  return "Other";
}

/**
 * Where the record was opened from, when it is not a URL.
 *
 * The wizard has always bootstrapped from `window.location.search`, which is
 * the only thing a route can hand it. Opened as a modal from the calendar there
 * is no URL to read, so the same fields arrive as props instead — identical
 * keys, so the two entry points cannot mean different things by `step`.
 */
export interface ProcedureRecordEntry {
  patientId?: string | null;
  patientName?: string | null;
  procedureName?: string | null;
  doctorId?: string | null;
  date?: string | null;
  scheduledCaseId?: string | null;
  step?: string | null;
}

export function ProcedureRecordPage({
  layoutMode = "page",
  entry,
  onClose,
}: {
  /**
   * `page` renders the breadcrumb-and-pin bar the route needs. `modal` drops
   * it: a dialog supplies its own frame, and pinning a header inside one is
   * meaningless. Everything below the bar is identical either way.
   */
  layoutMode?: "page" | "modal";
  entry?: ProcedureRecordEntry;
  onClose?: () => void;
} = {}) {
  const isModal = layoutMode === "modal";
  const { activeBranch, isHeaderPinned, setIsHeaderPinned } =
    useTenantDashboardContext();
  const { permissionSlugs, permissionsLoading } = useAuth();

  /**
   * Advising and costing are the doctor's and the counsellor's work; a
   * therapist documenting a sitting has neither right and would be refused by
   * the API on save. Hide those steps rather than let somebody fill one in and
   * lose it. Permissions load asynchronously — assume allowed until they
   * arrive, so the steps do not flicker away and back on every open.
   */
  const canAdvise =
    permissionsLoading ||
    hasPermissionSlug(permissionSlugs, "tenant:patient.advised-plan:update");

  /*
   * What this user may do to a saved record, per the API's own guards. The
   * front desk (Reception) can start a record but not change one or sign it,
   * so those controls are not shown to them at all instead of failing with
   * "Permission denied" on click.
   */
  const canUpdateRecord =
    permissionsLoading ||
    hasPermissionSlug(permissionSlugs, "tenant:procedure.workflow:update");
  // Each sign-off has its own permission: the therapist signs only their own
  // part, and only the Floor Manager role (and the Director) holds the
  // floor-manager sign-off.
  const canSignAsTherapist =
    permissionsLoading ||
    hasPermissionSlug(
      permissionSlugs,
      "tenant:procedure.workflow:therapist-sign-off",
    );
  const canSignAsFloorManager =
    permissionsLoading ||
    hasPermissionSlug(
      permissionSlugs,
      "tenant:procedure.workflow:floor-sign-off",
    );
  const canSignAsDoctor =
    permissionsLoading ||
    hasPermissionSlug(permissionSlugs, "tenant:opd.consultation:emr");

  const [query, setQuery] = useState("");
  const [results, setResults] = useState<AppointmentPatientMeta[]>([]);
  const [patient, setPatient] = useState<SelectedPatient | null>(null);
  const [patientInfo, setPatientInfo] = useState<{
    age: number | null;
    gender: string | null;
    phone: string | null;
  } | null>(null);
  const [record, setRecord] = useState<ProcedureRecord | null>(null);
  const [form, setForm] = useState<FormState>(emptyForm());
  // Links this record to a calendar scheduled case; on lock the case is marked
  // Completed so it appears in the Procedure Log.
  const [scheduledCaseId, setScheduledCaseId] = useState<string | null>(null);
  // The booked sitting itself — its services, amounts and branch — so the
  // desk sees what was booked and what it costs alongside the record.
  const [bookingContext, setBookingContext] =
    useState<ProcedureRecordBookingContext | null>(null);
  // Bumped after a payment so the package's balance is read again.
  const [bookingReloadKey, setBookingReloadKey] = useState(0);

  const [doctors, setDoctors] = useState<BookingProvider[]>([]);
  const [staff, setStaff] = useState<BookingProvider[]>([]);
  const [isSaving, setIsSaving] = useState(false);
  const [signingAs, setSigningAs] = useState<string | null>(null);
  const [amendment, setAmendment] = useState("");

  // ── Wizard ──
  // Opens on step 01. The sitting is read before it is written — last time's
  // device settings and how the skin reacted are what today's are chosen
  // against — so the history is the landing step rather than something a
  // clinician has to remember to go back for. An entry point that already
  // knows which sitting is being documented says so with `?step=` and lands
  // straight on the record.
  const [step, setStep] = useState<WizardStepId>("sessions");
  const [journeyHeader, setJourneyHeader] = useState<JourneyHeader | null>(null);
  const [journeySidebar, setJourneySidebar] = useState<JourneySidebar | null>(
    null,
  );
  // The raw records, not just their one-line summaries: carrying a sitting
  // forward and showing last time's parameters both need the real fields.
  const [pastRecords, setPastRecords] = useState<ProcedureRecord[]>([]);
  const [sessionsLoading, setSessionsLoading] = useState(false);
  // Cleared on save and on load; drives the leave-the-page warning.
  const [isDirty, setIsDirty] = useState(false);
  const [planDraft, setPlanDraft] = useState<PlanDraft>(emptyPlanDraft());
  const [planSaving, setPlanSaving] = useState(false);
  const [savedEstimateNo, setSavedEstimateNo] = useState<string | null>(null);
  const [savedValidTill, setSavedValidTill] = useState<string | null>(null);
  const [planReloadKey, setPlanReloadKey] = useState(0);
  const [clinic, setClinic] = useState<{
    name: string | null;
    contact: string | null;
  }>({ name: null, contact: null });

  const locked = record?.status === "locked";
  /** A saved record this user may read but not change. */
  const readOnly = Boolean(record) && !canUpdateRecord;
  const disabled = locked || isSaving || readOnly;
  const searchSeq = useRef(0);
  const didHydrate = useRef(false);

  const patchForm = (patch: Partial<FormState>) => {
    setIsDirty(true);
    setForm((prev) => ({ ...prev, ...patch }));
  };

  /**
   * "2" + "Week" means two weeks after the procedure — the number is the
   * distance to the next session, not a count of sessions. Counted from the
   * record's own date rather than today, since a record written up a day late
   * still schedules from the day the procedure happened. A date picked by hand
   * is never overwritten.
   */
  const followUpCount = form.followUpCount;
  const followUpFrequency = form.followUpFrequency;
  const followUpAnchorDate = form.recordDate;
  const followUpDateTouched = form.followUpDateTouched;
  useEffect(() => {
    if (followUpDateTouched) {
      return;
    }
    const next = calculateFollowUpDate(
      followUpAnchorDate,
      followUpCount,
      followUpFrequency || "",
    );
    setForm((prev) =>
      prev.followUpDate === (next ?? "")
        ? prev
        : { ...prev, followUpDate: next ?? "" },
    );
  }, [
    followUpAnchorDate,
    followUpCount,
    followUpDateTouched,
    followUpFrequency,
  ]);

  // Doctors + procedure staff for the record + sign-off pickers.
  useEffect(() => {
    const branchId = activeBranch?.id;
    let cancelled = false;
    void Promise.all([
      bookingService.listProviders(
        branchId ? { type: "doctor", branchId } : { type: "doctor" },
      ),
      bookingService.listProviders(
        branchId ? { type: "therapist", branchId } : { type: "therapist" },
      ),
    ])
      .then(([doctorList, staffList]) => {
        if (cancelled) return;
        setDoctors(doctorList);
        setStaff(staffList.length ? staffList : doctorList);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [activeBranch?.id]);

  // Patient age / gender / mobile for the read-only display (from patient master).
  useEffect(() => {
    const patientId = patient?.id;
    if (!patientId) {
      setPatientInfo(null);
      return;
    }
    let cancelled = false;
    void bookingService
      .getPatientSnapshot(patientId)
      .then((snap) => {
        if (!cancelled) {
          setPatientInfo({
            age: snap.patient.age,
            gender: snap.patient.gender,
            phone: snap.patient.phone,
          });
        }
      })
      .catch(() => {
        if (!cancelled) {
          setPatientInfo({ age: null, gender: null, phone: patient?.phone ?? null });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [patient?.id, patient?.phone]);

  // Clinic identity for the printed estimate. Read once — it is tenant-level
  // settings, not per patient, and an estimate with no letterhead is worse
  // than one that took a moment to appear.
  useEffect(() => {
    let cancelled = false;
    void settingsService
      .getGeneralSettings()
      .then((general) => {
        if (cancelled) return;
        setClinic({
          name: general.clinicName || null,
          contact:
            [general.phoneNumber, general.emailAddress]
              .filter(Boolean)
              .join(" · ") || null,
        });
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  // Allergies, the running package and contact consent — the patient banner
  // above every step. A journey that cannot be read leaves the banner showing
  // only what the record itself knows rather than failing the screen.
  useEffect(() => {
    const patientId = patient?.id;
    if (!patientId) {
      setJourneyHeader(null);
      setJourneySidebar(null);
      return;
    }
    let cancelled = false;
    void getPatientJourney(patientId)
      .then((journey) => {
        if (cancelled) return;
        setJourneyHeader(journey.header);
        setJourneySidebar(journey.sidebar);
      })
      .catch(() => {
        if (cancelled) return;
        setJourneyHeader(null);
        setJourneySidebar(null);
      });
    return () => {
      cancelled = true;
    };
  }, [patient?.id]);

  const applyRecordToForm = useCallback((loaded: ProcedureRecord) => {
    setScheduledCaseId(loaded.procedureScheduledCaseId ?? null);
    const details = loaded.procedureDetails as Record<string, unknown>;
    setForm({
      procedureCategory: loaded.procedureCategory,
      recordDate: loaded.recordDate,
      treatingDoctor: detailString(details, "treatingDoctor"),
      performedBy: detailString(details, "performedBy"),
      assistedBy: detailString(details, "assistedBy"),
      diagnosis: loaded.diagnosis,
      diagnosisOther: detailString(details, "diagnosisOther"),
      areaTreated: loaded.areaTreated,
      areaOther: detailString(details, "areaOther"),
      // Columns rather than `procedureDetails` keys, and read defensively:
      // records written before the consultation existed have none of them.
      concernZones: loaded.concernZones ?? [],
      patientExpectation: loaded.patientExpectation ?? "",
      treatmentsTried: loaded.treatmentsTried ?? "",
      timelineDriver: loaded.timelineDriver ?? "",
      fitzpatrickType: loaded.fitzpatrickType ?? "",
      glogauType: loaded.glogauType ?? "",
      attachedReports: loaded.attachedReports ?? "",
      areaFindings: loaded.areaFindings ?? "",
      screeningFlags: loaded.screeningFlags ?? {},
      preFlags: normaliseFlagLabels(flagsToLabels(loaded.preFlags)),
      preNotes: loaded.preNotes ?? "",
      procedureName: detailString(details, "procedureName"),
      sessionNumber: detailString(details, "sessionNumber"),
      productDevice: detailString(details, "productDevice"),
      machineSettings: detailString(details, "machineSettings"),
      areaCovered: detailString(details, "areaCovered"),
      duration: detailString(details, "duration"),
      anaesthesia: detailString(details, "anaesthesia", ANAESTHESIA[0]),
      tolerance: detailString(details, "tolerance", TOLERANCE[0]),
      painScore: detailString(details, "painScore", "0"),
      categorySpecific:
        (details.categorySpecific as Record<string, string>) ?? {},
      consumables: loaded.consumables.map((c) => ({
        productName: c.productName,
        qty: String(c.qty),
        batchNo: c.batchNo ?? "",
        expiry: c.expiry ?? "",
        consumableId: c.consumableId ?? null,
        unitCost: c.unitCost ?? null,
        openedById: c.openedById ?? "",
        verifiedById: c.verifiedById ?? "",
      })),
      equipment: (loaded.equipmentUsed ?? []).map((e) => ({
        equipmentId: e.equipmentId,
        label: e.label,
      })),
      response: RESPONSE_ITEMS.reduce<Record<string, boolean>>((acc, item) => {
        const answer = (loaded.immediateResponse as Record<string, unknown>)[
          item
        ];
        // Absent means the question was never answered; only a real boolean
        // becomes a Yes or a No.
        if (typeof answer === "boolean") {
          acc[item] = answer;
        }
        return acc;
      }, {}),
      responseDetails: detailString(
        loaded.immediateResponse as Record<string, unknown>,
        "details",
      ),
      postFlags: normaliseFlagLabels(flagsToLabels(loaded.postFlags)),
      postNotes: loaded.postNotes ?? "",
      // Records saved before the interval was structured carry only the
      // phrase, so it is read back into the pair; anything unparseable simply
      // leaves the fields blank rather than guessing.
      ...(() => {
        const stored = {
          count: detailString(details, "followUpCount"),
          frequency: detailString(details, "followUpFrequency"),
        };
        const parsed = stored.count
          ? {
              count: stored.count,
              frequency: stored.frequency as FollowUpFrequency | "",
            }
          : parseProcedureFollowUpInterval(
              detailString(details, "nextSessionAfter"),
            );
        return {
          followUpCount: parsed.count,
          followUpFrequency: parsed.frequency,
        };
      })(),
      doctorReviewRequired: detailString(details, "doctorReviewRequired"),
      followUpDate: detailString(details, "followUpDate"),
      // A stored date was somebody's decision, so the calculation leaves it be.
      followUpDateTouched: Boolean(detailString(details, "followUpDate")),
      followUpPlan: loaded.followUpPlan ?? "",
    });
  }, []);

  const loadLatestForPatient = useCallback(
    /** Resolves to whether the patient has a sitting before today's. */
    async (selected: SelectedPatient): Promise<boolean> => {
      setPatient(selected);
      setRecord(null);
      setForm(emptyForm());
      setScheduledCaseId(null);
      setPastRecords([]);
      setPlanDraft(emptyPlanDraft());
      setSavedEstimateNo(null);
      setSavedValidTill(null);
      setSessionsLoading(true);
      try {
        const list = await procedureRecordService.listForPatient(selected.id);
        // One request serves both the draft to resume and step 01's history —
        // the same list, read two ways, rather than two round trips.
        const draft = list.find((r) => r.status !== "locked") ?? null;
        setPastRecords(list);
        if (draft) {
          setRecord(draft);
          applyRecordToForm(draft);
          setIsDirty(false);
        }
        return hasPreviousSessions(list, draft?.id ?? null);
      } catch {
        // A patient with no history is the ordinary first-visit case, and a
        // history that cannot be read must not stop today's record being written.
        setPastRecords([]);
        return false;
      } finally {
        setSessionsLoading(false);
      }
    },
    [applyRecordToForm],
  );

  /** Open a past sitting read-only, without losing the draft in progress. */
  const openPastSession = useCallback(
    async (sessionId: string) => {
      try {
        const loaded = await procedureRecordService.get(sessionId);
        setRecord(loaded);
        applyRecordToForm(loaded);
        setIsDirty(false);
        setStep("record");
        toast.info(
          loaded.status === "locked"
            ? "Opened a locked session — read-only."
            : "Opened an earlier draft.",
        );
      } catch (error) {
        toast.error(
          error instanceof Error ? error.message : "Could not open that session",
        );
      }
    },
    [applyRecordToForm],
  );

  // Patient search (min 2 chars) — disabled once a patient is chosen.
  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 2 || patient) {
      setResults([]);
      return;
    }
    const seq = ++searchSeq.current;
    const handle = setTimeout(() => {
      void appointmentsService
        .getAppointmentPatients(trimmed, 10)
        .then((patients) => {
          if (seq === searchSeq.current) setResults(patients);
        })
        .catch(() => {
          if (seq === searchSeq.current) setResults([]);
        });
    }, 250);
    return () => clearTimeout(handle);
  }, [query, patient]);

  // Deep-link: /procedures/record?patientId=<id> — with optional pre-fill from a
  // scheduled procedure on the calendar (patientName, procedureName, doctorId,
  // date). The record fields the user still needs are left for them to fill.
  useEffect(() => {
    if (didHydrate.current) return;
    didHydrate.current = true;
    // Props win when the record was opened from the calendar; the URL is read
    // only when there is nothing else to read.
    const urlParams = new URLSearchParams(
      typeof window === "undefined" ? "" : window.location.search,
    );
    const params = {
      get: (key: keyof ProcedureRecordEntry) =>
        (entry ? (entry[key] ?? null) : null) ?? urlParams.get(key),
    };
    const patientId = params.get("patientId");
    if (!patientId) return;
    void (async () => {
      const previous = await loadLatestForPatient({
        id: patientId,
        fullName: params.get("patientName") ?? "Selected patient",
        patientNumber: "",
      });
      const caseId = params.get("scheduledCaseId");
      if (caseId) setScheduledCaseId(caseId);
      // An entry point that named a sitting is asking for it to be written up,
      // so it lands on the record rather than on the history it already knows
      // the clinician came past. Anything else opens at step 01. A patient
      // with no earlier sitting starts at the consultation either way.
      const requested = params.get("step");
      if (requested && isWizardStep(requested)) {
        setStep(landingStep(requested, previous));
      } else if (caseId || params.get("procedureName")) {
        setStep(landingStep("record", previous));
      } else {
        setStep(landingStep("sessions", previous));
      }
      const patch: Partial<FormState> = {};
      const procedureName = params.get("procedureName");
      if (procedureName) {
        patch.procedureName = procedureName;
        patch.procedureCategory = guessCategory(procedureName);
      }
      const doctorId = params.get("doctorId");
      if (doctorId) patch.treatingDoctor = doctorId;
      const date = params.get("date");
      if (date) patch.recordDate = date;
      if (Object.keys(patch).length > 0) patchForm(patch);
    })();
  }, [loadLatestForPatient]);

  /**
   * The booking this sitting is written for, with its services and amounts.
   *
   * Named by the entry point when there is one (the calendar passes the
   * sitting). Opened from the Procedure Record tab there is none, which left
   * the record "Not linked to a booking" with no sign of the procedure the
   * patient was booked and billed for — so the patient's unclaimed sitting on
   * the record's date, in the active branch, is looked up and linked. A locked
   * record is history and is not re-linked.
   */
  const bookingRecordId = record?.id ?? null;
  const bookingPatientId = patient?.id ?? null;
  const bookingDate = form.recordDate;
  useEffect(() => {
    if (!bookingPatientId || (!scheduledCaseId && (locked || !bookingDate))) {
      setBookingContext(null);
      return;
    }
    let cancelled = false;
    void procedureRecordService
      .getBookingContext({
        patientId: bookingPatientId,
        scheduledCaseId,
        date: bookingDate,
        recordId: bookingRecordId,
      })
      .then((found) => {
        if (cancelled) return;
        setBookingContext(found);
        if (found && !scheduledCaseId) {
          setScheduledCaseId((current) => current ?? found.scheduledCaseId);
        }
      })
      .catch(() => {
        if (!cancelled) setBookingContext(null);
      });
    return () => {
      cancelled = true;
    };
  }, [
    activeBranch?.id,
    bookingDate,
    bookingPatientId,
    bookingRecordId,
    bookingReloadKey,
    locked,
    scheduledCaseId,
  ]);

  /*
   * The bill this sitting is charged on — its own appointment's, or the
   * consultation booked with it in the same visit — so Costs shows what was
   * booked today and whether it has been paid, not only a new estimate.
   * Re-read on entering Costs, so a payment taken meanwhile shows.
   */
  const [visitBill, setVisitBill] = useState<BillingInvoice | null>(null);
  const [billReloadKey, setBillReloadKey] = useState(0);
  const [paymentTarget, setPaymentTarget] =
    useState<AppointmentPaymentTarget | null>(null);
  const canCollectPayments =
    !permissionsLoading &&
    hasPermissionSlug(permissionSlugs, "tenant:finance.billing:payment");
  const billingAppointmentId = bookingContext?.billingAppointmentId ?? null;
  const packageBilling = bookingContext?.packageBilling ?? null;
  const packageBalanceBill =
    packageBilling?.invoiceId && packageBilling.amountDue > 0
      ? {
          invoiceId: packageBilling.invoiceId,
          label: `${packageBilling.packageName} balance`,
          amountDue: packageBilling.amountDue,
        }
      : null;
  useEffect(() => {
    if (!billingAppointmentId || step !== "costs") {
      return;
    }
    let cancelled = false;
    void appointmentsService
      .getAppointmentBill(billingAppointmentId)
      .then((bill) => {
        if (!cancelled) setVisitBill(bill);
      })
      .catch(() => {
        if (!cancelled) setVisitBill(null);
      });
    return () => {
      cancelled = true;
    };
  }, [billingAppointmentId, step, billReloadKey]);

  const toInput = useCallback(
    () => ({
      procedureScheduledCaseId: scheduledCaseId ?? undefined,
      procedureCategory: form.procedureCategory,
      recordDate: form.recordDate,
      diagnosis: form.diagnosis,
      areaTreated: form.areaTreated,
      concernZones: form.concernZones,
      patientExpectation: form.patientExpectation,
      treatmentsTried: form.treatmentsTried,
      timelineDriver: form.timelineDriver,
      fitzpatrickType: form.fitzpatrickType,
      glogauType: form.glogauType,
      attachedReports: form.attachedReports,
      areaFindings: form.areaFindings,
      screeningFlags: form.screeningFlags,
      preNotes: form.preNotes,
      preFlags: labelsToFlags(form.preFlags),
      procedureDetails: {
        procedureName: form.procedureName,
        sessionNumber: form.sessionNumber,
        productDevice: form.productDevice,
        machineSettings: form.machineSettings,
        areaCovered: form.areaCovered,
        duration: form.duration,
        anaesthesia: form.anaesthesia,
        tolerance: form.tolerance,
        painScore: Number(form.painScore) || 0,
        categorySpecific: form.categorySpecific,
        diagnosisOther: form.diagnosis.includes("Other")
          ? form.diagnosisOther.trim()
          : "",
        areaOther: form.areaTreated.includes("Other")
          ? form.areaOther.trim()
          : "",
        treatingDoctor: form.treatingDoctor,
        performedBy: form.performedBy,
        assistedBy: form.assistedBy,
        followUpCount: form.followUpCount,
        followUpFrequency: form.followUpFrequency,
        // Kept as the phrase it has always been stored as, so anything reading
        // the old key still reads "2 weeks".
        nextSessionAfter: formatProcedureFollowUpInterval(
          form.followUpCount,
          form.followUpFrequency,
        ),
        doctorReviewRequired: form.doctorReviewRequired,
        followUpDate: form.followUpDate,
      },
      immediateResponse: { ...form.response, details: form.responseDetails },
      postNotes: form.postNotes,
      postFlags: labelsToFlags(form.postFlags),
      followUpPlan: form.followUpPlan,
      consumables: form.consumables
        .filter((c) => c.productName.trim())
        .map((c) => ({
          productName: c.productName.trim(),
          qty: Math.max(0, Math.trunc(Number(c.qty) || 0)),
          batchNo: c.batchNo || undefined,
          expiry: c.expiry || undefined,
          consumableId: c.consumableId ?? undefined,
          unitCost: c.unitCost ?? undefined,
          openedById: c.openedById || undefined,
          verifiedById: c.verifiedById || undefined,
        })),
      equipmentUsed: form.equipment
        .filter((e) => e.equipmentId)
        .map((e) => ({ equipmentId: e.equipmentId, label: e.label })),
    }),
    [form, scheduledCaseId],
  );

  const handleSave = async () => {
    if (!patient) return;
    setIsSaving(true);
    try {
      const saved = record
        ? await procedureRecordService.update(record.id, toInput())
        : await procedureRecordService.create({
            patientId: patient.id,
            ...toInput(),
          });
      setRecord(saved);
      setIsDirty(false);
      setPastRecords((current) => {
        const others = current.filter((entry) => entry.id !== saved.id);
        return [saved, ...others];
      });
      toast.success("Procedure record saved");
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to save record",
      );
    } finally {
      setIsSaving(false);
    }
  };

  const runSign = async (
    who: string,
    action: () => Promise<ProcedureRecord>,
  ) => {
    setSigningAs(who);
    try {
      const updated = await action();
      setRecord(updated);
      toast.success(
        updated.status === "locked" ? "Record locked" : `${who} signed`,
      );
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Sign-off failed");
    } finally {
      setSigningAs(null);
    }
  };

  const handleAmend = async () => {
    if (!record || !amendment.trim()) return;
    try {
      const updated = await procedureRecordService.amend(
        record.id,
        amendment.trim(),
      );
      setRecord(updated);
      setAmendment("");
      toast.success("Amendment recorded");
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to record amendment",
      );
    }
  };

  const handleReset = () => {
    setPatient(null);
    setRecord(null);
    setForm(emptyForm());
    setQuery("");
    setResults([]);
    setAmendment("");
    setPastRecords([]);
    setIsDirty(false);
    setJourneyHeader(null);
    setJourneySidebar(null);
    setPlanDraft(emptyPlanDraft());
    setSavedEstimateNo(null);
    setSavedValidTill(null);
    setStep("sessions");
  };

  // The history list, and the record still open in the form kept out of it —
  // today's draft is not one of the patient's previous sittings.
  const sessions = useMemo(
    () =>
      sortSessionsNewestFirst(
        pastRecords
          .filter((entry) => entry.id !== record?.id)
          .map(toPreviousSession),
      ),
    [pastRecords, record?.id],
  );

  /** The unfinished record waiting to be picked back up, if there is one. */
  const openDraft = useMemo(
    () => pastRecords.find((entry) => entry.status !== "locked") ?? null,
    [pastRecords],
  );

  /**
   * Last time's settings for this same procedure, shown beside the fields being
   * set today. A laser is titrated against the last pass, so the number the
   * clinician is deciding from belongs on the screen where the decision is
   * made — not one step away in the history.
   */
  const lastSession = useMemo(
    () => findLastSession(pastRecords, form.procedureCategory, record?.id),
    [pastRecords, form.procedureCategory, record?.id],
  );

  /**
   * Fill today's record from the last sitting of the same procedure.
   *
   * Only the technique — the helper refuses to carry consent, photos, the
   * immediate response, the pain score, batches or equipment, because those
   * record what happened rather than what was planned. Everything it does fill
   * stays editable; this is a starting point, not an assertion.
   */
  const repeatLastSession = () => {
    const source = pastRecords.find((entry) => entry.id === lastSession?.id);
    if (!source) return;
    const carried = carryTechniqueForward(source);
    patchForm({
      procedureCategory: carried.procedureCategory,
      procedureName: carried.procedureName,
      diagnosis: carried.diagnosis,
      areaTreated: carried.areaTreated,
      productDevice: carried.productDevice,
      machineSettings: carried.machineSettings,
      areaCovered: carried.areaCovered,
      duration: carried.duration,
      anaesthesia: carried.anaesthesia,
      categorySpecific: carried.categorySpecific,
      sessionNumber: carried.sessionNumber,
    });
    toast.success(
      `Filled from ${lastSession?.date}. Consent, photos and today's response are not carried — record those yourself.`,
    );
  };

  /**
   * A half-written record is many minutes of somebody's afternoon, and this
   * screen is one stray click from the calendar. The browser prompt is the only
   * thing that survives a tab close.
   */
  useEffect(() => {
    if (!isDirty) {
      return;
    }
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [isDirty]);

  // Screening answered Yes at step 02, as the sentences that go onto the plan
  // and print on the estimate. Derived rather than stored twice, so editing an
  // answer changes the plan that has not been saved yet.
  const screeningCautions = useMemo(
    () => positiveScreeningCautions(form.screeningFlags),
    [form.screeningFlags],
  );

  /**
   * How long the printed estimate stands. Before it is saved this is the same
   * 30 days from today the API will stamp, so the sheet a patient is shown
   * before saving does not disagree with the one saved a moment later; after
   * saving it is the date the API actually returned.
   */
  const estimateValidTill = useMemo(() => {
    if (savedValidTill) {
      return savedValidTill;
    }
    const date = new Date();
    date.setUTCDate(date.getUTCDate() + 30);
    return date.toISOString().slice(0, 10);
  }, [savedValidTill]);

  const handleSavePlan = async () => {
    if (!patient) return;
    const items = usablePlanItems(planDraft);
    if (items.length === 0) {
      toast.error("A plan needs at least one procedure.");
      return;
    }
    // Never saved as "no interval" behind the user's back — step 04 blocks
    // costing on this too, so reaching here means the draft changed since.
    const badInterval = items.find((item) => planIntervalError(item.interval));
    if (badInterval) {
      toast.error(
        `Fix the interval on ${badInterval.name.trim()}: ${planIntervalError(badInterval.interval)}`,
      );
      return;
    }
    const needsGate = planNeedsGate(planDraft);
    if (needsGate && !planDraft.gateChecked.every(Boolean)) {
      toast.error(
        "Confirm all four injectables safety checks before saving this plan.",
      );
      return;
    }
    setPlanSaving(true);
    try {
      const saved = await createAdvisedPlan(patient.id, {
        // A single procedure is named from its lines; a package keeps its own.
        name: planName(planDraft),
        planType: planDraft.planType,
        items: items.map((item) => ({
          procedureId: item.procedureId,
          name: item.name.trim(),
          sessions: Math.max(1, Number(item.sessions) || 1),
          rate: Math.max(0, Number(item.rate) || 0),
          area: item.area.trim() || null,
          ...advisedIntervalPayload(item.interval),
        })),
        // The API prices the plan from the package itself; only the id goes.
        procedurePackageId:
          planDraft.planType === "PACKAGE" && planDraft.packagePricing
            ? planDraft.packagePricing.packageId
            : null,
        packageValidity:
          planDraft.planType === "PACKAGE" ? planDraft.packageValidity : null,
        discountPercent: Number(planDraft.discountPercent) || 0,
        discountReason: planDraft.discountReason || undefined,
        // Sets how much discount the plan may carry (04-11-2026).
        paymentPlan: planDraft.paymentPlan || undefined,
        // GST picked on a package plan (04-11-2026).
        taxRateId: planDraft.planTax?.taxRateId ?? undefined,
        screeningCautions,
        // Sent only when the plan actually carries an injectable: the API
        // refuses one that does without them, and recording a gate nobody
        // needed to pass would be a false attestation.
        injectablesAcknowledgements: needsGate
          ? [...INJECTABLE_GATE_CHECKS]
          : undefined,
      });
      setSavedEstimateNo(saved.estimateNo);
      setSavedValidTill(saved.validTill);
      setPlanReloadKey((key) => key + 1);
      toast.success(
        saved.status === "PROVISIONAL"
          ? `${saved.estimateNo} saved — sent for Director approval`
          : `${saved.estimateNo} saved to the patient's advised plans`,
      );
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Could not save this plan",
      );
    } finally {
      setPlanSaving(false);
    }
  };

  // Each step is shown by its own permission (28-10-2026); Plan and Costs
  // also still need the advised-plan right, as before.
  const availableSteps = useMemo<WizardStepId[]>(
    () =>
      WIZARD_STEPS.map((item) => item.id).filter(
        (id) =>
          (permissionsLoading ||
            hasPermissionSlug(permissionSlugs, WIZARD_STEP_PERMISSIONS[id])) &&
          (canAdvise || (id !== "plan" && id !== "costs")),
      ),
    [canAdvise, permissionSlugs, permissionsLoading],
  );
  /** A handler that opens `target`, or nothing when this user cannot. */
  const openStep = (target: WizardStepId) =>
    availableSteps.includes(target) ? () => setStep(target) : undefined;

  // A deep link, or a permission that arrives late, can leave the wizard on a
  // step this user cannot see. Fall back rather than render nothing.
  useEffect(() => {
    if (!availableSteps.includes(step) && availableSteps.length > 0) {
      setStep(
        availableSteps.includes("record") ? "record" : availableSteps[0]!,
      );
    }
  }, [availableSteps, step]);

  const template = PROCEDURE_TEMPLATES[form.procedureCategory] ?? null;
  const categoryNote = CATEGORY_NOTES[form.procedureCategory] ?? null;
  const setCategoryValue = (key: string, value: string) =>
    patchForm({
      categorySpecific: { ...form.categorySpecific, [key]: value },
    });

  /**
   * A recorded complication, or an injectable, takes "review not required"
   * away from the doctor. The API refuses it on the same grounds; this only
   * stops somebody pressing a button that would be refused.
   */
  const doctorReviewMandatory = doctorReviewMandatoryReason(
    form.procedureCategory,
    form.response,
  );

  /**
   * The sitting this record is, from the patient's running package — filled
   * by the system rather than typed, and only into an empty field on a draft,
   * so a number already on the record (or carried from the last sitting) is
   * never overwritten.
   */
  const activePackage = journeySidebar?.activePackage ?? null;
  const packageSession = activePackage
    ? `${Math.min(activePackage.sittingsCompleted + 1, activePackage.sittingsPurchased)} of ${activePackage.sittingsPurchased}`
    : "";
  const sessionNumberEmpty = !form.sessionNumber;
  useEffect(() => {
    if (!packageSession || locked || !sessionNumberEmpty) return;
    setForm((prev) =>
      prev.sessionNumber ? prev : { ...prev, sessionNumber: packageSession },
    );
  }, [packageSession, locked, sessionNumberEmpty]);

  const toggle = (list: string[], value: string): string[] =>
    list.includes(value)
      ? list.filter((item) => item !== value)
      : [...list, value];

  const doctorOptions = useMemo(
    () => doctors.map((d) => ({ value: d.id, label: d.fullName })),
    [doctors],
  );
  const staffOptions = useMemo(
    () => staff.map((s) => ({ value: s.id, label: s.fullName })),
    [staff],
  );
  // Doctors perform procedures too — injectables normally are — so the
  // performer list is both masters, each person once.
  const performerOptions = useMemo(() => {
    const seen = new Set<string>();
    return [...doctorOptions, ...staffOptions].filter((option) => {
      if (seen.has(option.value)) return false;
      seen.add(option.value);
      return true;
    });
  }, [doctorOptions, staffOptions]);

  const renderTemplateField = (field: TemplateField) => {
    const value = form.categorySpecific[field.key] ?? "";
    switch (field.kind) {
      case "single":
        return (
          <ChipRow>
            {(field.options ?? []).map((option) => (
              <Chip
                key={option}
                active={value === option}
                disabled={disabled}
                onClick={() =>
                  setCategoryValue(field.key, value === option ? "" : option)
                }
              >
                {option}
              </Chip>
            ))}
          </ChipRow>
        );
      case "multi": {
        const chosen = splitMulti(value);
        return (
          <ChipRow>
            {(field.options ?? []).map((option) => (
              <Chip
                key={option}
                active={chosen.includes(option)}
                disabled={disabled}
                onClick={() =>
                  setCategoryValue(field.key, toggleMulti(value, option))
                }
              >
                {option}
              </Chip>
            ))}
          </ChipRow>
        );
      }
      case "segment":
        return (
          <Segmented
            options={field.options ?? []}
            value={value}
            disabled={disabled}
            // Pressing the chosen answer again clears it: unanswered and
            // "No" are different things on a clinical record.
            onChange={(v) => setCategoryValue(field.key, value === v ? "" : v)}
          />
        );
      default:
        return (
          <Input
            type={field.kind === "number" ? "number" : "text"}
            placeholder={field.placeholder}
            value={value}
            disabled={disabled}
            onChange={(e) => setCategoryValue(field.key, e.target.value)}
          />
        );
    }
  };

  return (
    <>
      {isModal ? null : (
        <PageHeader
          title="Procedure Record"
          breadcrumbs={[{ label: "Procedures" }, { label: "Procedure Record" }]}
          actions={[
            {
              label: "Start over",
              onClick: handleReset,
              variant: "outline",
              disabled: !patient,
            },
          ]}
          layout="breadcrumb-left"
          isPinned={isHeaderPinned}
          onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
        />
      )}

      {/* `shrink-0` matters inside the modal: this is a flex item in a
          height-capped column, so without it `min-h-full` resolves to the
          container height and the item shrinks to that while its content
          spills out below — taking this padding, and the gap under the last
          row of buttons, with it. */}
      {/*
          Room under the last row, which is where every step keeps the way
          on. `py-4` left it sixteen pixels from the fold at the end of a
          3,700px scroll, so the step navigation read as cut off rather than
          reached — and the floating help widget sits in that same band at
          the bottom-left. The extra padding is only at the foot: the header
          above is unchanged.
        */}
        <div
          className={`min-h-full shrink-0 bg-background ${
            isModal ? "px-5 pt-5 pb-20" : "px-4 pt-4 pb-20"
          }`}
        >
        {/*
          Header band. In a modal it is the dialog's own band — the shared
          modal look, inset like every other dialog's, with the round close in
          it — and it sticks: the record is a long form, and a way out that
          scrolls off the top is not a way out. The white strip around it keeps
          the scrolling content from showing round its corners.
        */}
        <div
          className={
            isModal
              ? "sticky top-0 z-40 -mx-5 -mt-5 mb-4 bg-background px-5 pt-5"
              : "mb-4"
          }
        >
        <div
          className={
            isModal
              ? `flex flex-wrap items-center justify-between gap-2 ${MODAL_HEADER_BAND_CLASS}`
              : "flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[linear-gradient(135deg,var(--primary),var(--brand-primary-hover))] px-6 py-4 text-white"
          }
        >
          <div>
            <h1 className="flex items-center gap-2 text-lg font-semibold tracking-tight">
              <ClipboardList className="h-5 w-5" /> Procedure Record
            </h1>
            <p className="text-xs font-light text-white/85">
              Document the procedure and collect the therapist, doctor and
              floor-manager sign-offs
            </p>
          </div>
          <div className="flex items-center gap-2 text-xs">
            <span className="rounded-full border border-white/40 bg-white/15 px-3 py-1">
              {activeBranch?.name ?? "All locations"}
            </span>
            <StatusBadge status={record?.status ?? "draft"} />
            {isModal ? (
              <>
                <button
                  type="button"
                  onClick={handleReset}
                  disabled={!patient}
                  className="rounded-full border border-white/40 bg-white/15 px-3 py-1 text-xs transition-colors hover:bg-white/25 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  Start over
                </button>
                {onClose ? (
                  <button
                    type="button"
                    onClick={onClose}
                    className="rounded-full border border-white/40 bg-white/15 px-3 py-1 text-xs transition-colors hover:bg-white/25"
                  >
                    Done
                  </button>
                ) : null}
              </>
            ) : null}
          </div>
          {isModal && onClose ? (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              title="Close"
              className={MODAL_HEADER_CLOSE_CLASS}
            >
              <X />
            </button>
          ) : null}
        </div>
        </div>

        {/* Every step is about one patient, so choosing one is the gate rather
            than something each step has to guard against. Until then this is
            the whole screen — a step nav over an empty subject is five dead
            tabs. */}
        {!patient ? (
          <SectionCard
            n="1"
            title="Select a patient"
            hint="Search by name, phone or UHID"
          >
            <div>
              {/* The icon is centred on the input alone, so the results list
                  below cannot push it down (QA #247). */}
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  className="pl-9"
                  placeholder="Search patient by name / phone / UHID"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                />
              </div>
              {results.length > 0 ? (
                <ul className="mt-2 divide-y divide-border rounded-md border border-border">
                  {results.map((result) => (
                    <li key={result.id}>
                      <button
                        type="button"
                        onClick={() =>
                          void loadLatestForPatient({
                            id: result.id,
                            fullName: result.fullName,
                            patientNumber: result.patientNumber,
                            phone: result.phone,
                          }).then((previous) =>
                            setStep(landingStep("sessions", previous)),
                          )
                        }
                        className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left hover:bg-accent"
                      >
                        <span className="min-w-0 truncate text-sm text-foreground" title={result.fullName}>
                          {result.fullName}
                        </span>
                        <span className="shrink-0 text-xs text-muted-foreground">
                          {result.patientNumber}
                          {result.phone ? ` · ${result.phone}` : ""}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          </SectionCard>
        ) : (
          <>
        <ProcedureRecordPatientBar
          header={journeyHeader}
          sidebar={journeySidebar}
          fallbackName={patient.fullName}
        />

        {/* The sitting is read before it is written: step 01 is what happened
            last time, which is what today's settings are chosen against. */}
        <ProcedureRecordSteps
          active={step}
          available={availableSteps}
          onChange={setStep}
        />

        {availableSteps.length === 0 ? (
          <p className="rounded-lg border border-dashed border-gray-200 p-6 text-center text-sm text-gray-500 dark:border-zinc-800 dark:text-zinc-400">
            Your role has none of the procedure record steps. Ask your
            administrator to tick the steps you need under Procedures in Roles.
          </p>
        ) : step === "record" ? (
        <div className="grid gap-4 lg:grid-cols-[1fr_300px]">
          {/* Main column */}
          <div className="space-y-4">
            {/* 1 — Patient details */}
            <SectionCard
              n="1"
              title="Patient Details"
              hint="Auto-fills from patient master · linked to booking"
            >
              <div className="space-y-3">
                  <div className="flex flex-wrap items-center gap-2 rounded-lg border border-primary/30 bg-primary/5 px-3 py-2">
                    <span className="text-sm font-semibold text-foreground">
                      {patient.fullName}
                    </span>
                    {patient.patientNumber ? (
                      <Badge variant="outline" className="font-normal">
                        {patient.patientNumber}
                      </Badge>
                    ) : null}
                    {patient.phone ? (
                      <span className="text-xs text-muted-foreground">
                        {patient.phone}
                      </span>
                    ) : null}
                  </div>
                  <div className="grid gap-3 sm:grid-cols-3">
                    <Field label="Age / Gender">
                      <div className="flex h-9 items-center rounded-md border border-input bg-muted/40 px-3 text-sm text-foreground">
                        {patientInfo
                          ? `${patientInfo.age != null ? `${patientInfo.age} yrs` : "—"}${patientInfo.gender ? ` · ${patientInfo.gender}` : ""}`
                          : "—"}
                      </div>
                    </Field>
                    <Field label="UHID / Patient ID">
                      <div className="flex h-9 items-center rounded-md border border-input bg-muted/40 px-3 text-sm text-foreground">
                        {journeyHeader?.uhid || patient.patientNumber || "—"}
                      </div>
                    </Field>
                    <Field label="Mobile number">
                      <div className="flex h-9 items-center rounded-md border border-input bg-muted/40 px-3 text-sm text-foreground">
                        {patientInfo?.phone ?? patient.phone ?? "—"}
                      </div>
                    </Field>
                    <Field label="Date">
                      <Input
                        type="date"
                        value={form.recordDate}
                        disabled={disabled}
                        onChange={(e) =>
                          patchForm({ recordDate: e.target.value })
                        }
                      />
                    </Field>
                    {/* System-filled: the calendar booking this sitting was
                        opened from, and the package sitting it uses. Never
                        typed — a hand-entered session number is how a package
                        ends up with seven sittings out of six. */}
                    <Field label="Linked booking ID">
                      <div className="flex h-9 items-center rounded-md border border-input bg-muted/40 px-3 text-sm text-foreground">
                        <span className="truncate">
                          {scheduledCaseId
                            ? [
                                `BK-${scheduledCaseId.slice(0, 8).toUpperCase()}`,
                                bookingContext?.time,
                                bookingContext?.branchName,
                              ]
                                .filter(Boolean)
                                .join(" · ")
                            : "Not linked to a booking"}
                        </span>
                      </div>
                    </Field>
                    <Field label="Fitzpatrick type">
                      <div className="flex h-9 items-center rounded-md border border-input bg-muted/40 px-3 text-sm text-foreground">
                        {form.fitzpatrickType
                          ? `Type ${form.fitzpatrickType}`
                          : "— (set in Today's Consultation)"}
                      </div>
                    </Field>
                    <Field label="Linked package / session">
                      <div className="flex h-9 items-center rounded-md border border-input bg-muted/40 px-3 text-sm text-foreground">
                        <span className="truncate">
                          {activePackage
                            ? `${activePackage.packageName} · ${form.sessionNumber || packageSession}`
                            : form.sessionNumber
                              ? `Session ${form.sessionNumber}`
                              : "No active package"}
                        </span>
                      </div>
                    </Field>
                    <Field label="Treating doctor">
                      <NativeSelect
                        value={form.treatingDoctor}
                        disabled={disabled}
                        placeholder="Select doctor…"
                        options={doctorOptions}
                        onChange={(v) => patchForm({ treatingDoctor: v })}
                      />
                    </Field>
                    <Field label="Procedure performed by">
                      <NativeSelect
                        value={form.performedBy}
                        disabled={disabled}
                        placeholder="Select doctor / staff…"
                        options={performerOptions}
                        onChange={(v) => patchForm({ performedBy: v })}
                      />
                    </Field>
                    <Field label="Assisted by">
                      <NativeSelect
                        value={form.assistedBy}
                        disabled={disabled}
                        placeholder="Select staff…"
                        options={staffOptions}
                        onChange={(v) => patchForm({ assistedBy: v })}
                      />
                    </Field>
                    {/* Read-only: what the linked booking is for and what it
                        costs — the same lines and prices as the calendar. */}
                    {bookingContext ? (
                      <Field label="Booked services" className="sm:col-span-2">
                        <div className="flex min-h-9 flex-wrap items-center gap-x-3 gap-y-1 rounded-md border border-input bg-muted/40 px-3 py-1.5 text-sm text-foreground">
                          {bookingContext.services.map((line, index) => (
                            <span key={`${line.name}-${index}`}>
                              {line.name}
                              {line.quantity > 1 ? ` × ${line.quantity}` : ""}{" "}
                              <span className="text-muted-foreground">
                                {formatCurrencyAmount(line.amount)}
                              </span>
                            </span>
                          ))}
                          <span className="ml-auto font-semibold">
                            Total {formatCurrencyAmount(bookingContext.total)}
                          </span>
                        </div>
                      </Field>
                    ) : null}
                  </div>
              </div>
            </SectionCard>

                {/* 2 — Procedure category */}
                <SectionCard
                  n="2"
                  title="Procedure Category"
                  hint="Single select — opens the matching template"
                >
                  <ChipRow>
                    {CATEGORIES.map((category) => (
                      <Chip
                        key={category}
                        active={form.procedureCategory === category}
                        disabled={disabled}
                        // Category and name are one thing, not two. They used to
                        // be entered separately and could disagree — a record
                        // filed under "Chemical Peel" whose name said something
                        // else. Picking the category now sets the name with it.
                        onClick={() =>
                          patchForm({
                            procedureCategory: category,
                            procedureName: category,
                          })
                        }
                      >
                        {category}
                      </Chip>
                    ))}
                  </ChipRow>
                </SectionCard>

                {/* 3 — Diagnosis */}
                <SectionCard n="3" title="Diagnosis / Indication" hint="Multi-select">
                  <ChipRow>
                    {DIAGNOSES.map((item) => (
                      <Chip
                        key={item}
                        active={form.diagnosis.includes(item)}
                        disabled={disabled}
                        onClick={() =>
                          patchForm({ diagnosis: toggle(form.diagnosis, item) })
                        }
                      >
                        {item}
                      </Chip>
                    ))}
                  </ChipRow>
                  {form.diagnosis.includes("Other") ? (
                    <Input
                      className="mt-3"
                      placeholder="Type diagnosis…"
                      value={form.diagnosisOther}
                      disabled={disabled}
                      onChange={(e) =>
                        patchForm({ diagnosisOther: e.target.value })
                      }
                    />
                  ) : null}
                </SectionCard>

                {/* 4 — Area treated */}
                <SectionCard
                  n="4"
                  title="Area Treated"
                  hint="Multi-select · single source for area — templates do not repeat it"
                >
                  <ChipRow>
                    {AREAS.map((item) => (
                      <Chip
                        key={item}
                        active={form.areaTreated.includes(item)}
                        disabled={disabled}
                        onClick={() =>
                          patchForm({
                            areaTreated: toggle(form.areaTreated, item),
                          })
                        }
                      >
                        {item}
                      </Chip>
                    ))}
                  </ChipRow>
                  {form.areaTreated.includes("Other") ? (
                    <Input
                      className="mt-3"
                      placeholder="Describe area…"
                      value={form.areaOther}
                      disabled={disabled}
                      onChange={(e) => patchForm({ areaOther: e.target.value })}
                    />
                  ) : null}
                </SectionCard>

                {/* 5 — Pre-procedure notes */}
                <SectionCard
                  n="5"
                  title="Pre-Procedure Notes"
                  hint="Free text · tap a chip to insert"
                >
                  <ChipRow>
                    {PRE_FLAGS.map((flag) => (
                      <Chip
                        key={flag}
                        active={form.preFlags.includes(flag)}
                        disabled={disabled}
                        onClick={() =>
                          patchForm({ preFlags: toggle(form.preFlags, flag) })
                        }
                      >
                        {flag}
                      </Chip>
                    ))}
                  </ChipRow>
                  <Textarea
                    className="mt-3"
                    rows={3}
                    placeholder="Pre-procedure notes, special precautions…"
                    value={form.preNotes}
                    disabled={disabled}
                    onChange={(e) => patchForm({ preNotes: e.target.value })}
                  />
                </SectionCard>

                {/* 6 — Procedure details */}
                <SectionCard
                  n="6"
                  title="Procedure Details"
                  hint="Common to all categories"
                >
                  {/* Last time's settings, next to the ones being chosen now.
                      A laser is titrated against the previous pass — if this
                      strip is not here the number gets remembered, or guessed,
                      or the clinician leaves the screen to look it up. */}
                  {lastSession ? (
                    <div className="mb-4 rounded-lg border border-border bg-muted/40 px-3 py-2.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[0.6875rem] font-semibold uppercase tracking-wide text-muted-foreground">
                          Last {lastSession.procedureName} · {lastSession.date}
                        </span>
                        {!disabled ? (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="ml-auto h-7 text-xs"
                            onClick={repeatLastSession}
                          >
                            <RotateCcw className="mr-1 h-3.5 w-3.5" />
                            Repeat this session
                          </Button>
                        ) : null}
                      </div>
                      <p className="mt-1 text-xs text-foreground">
                        {[
                          lastSession.device,
                          ...lastSession.parameters.map(
                            (parameter) => `${parameter.key} ${parameter.value}`,
                          ),
                        ]
                          .filter(Boolean)
                          .join(" · ") || "No parameters recorded"}
                      </p>
                      {/* "Nothing went wrong" and "nobody wrote it down" must
                          not read the same beside a field somebody is about to
                          raise the energy on. */}
                      <p
                        className={cn(
                          "mt-1 text-xs",
                          lastSession.adverseEvents.length
                            ? "font-medium text-amber-700 dark:text-amber-400"
                            : "text-muted-foreground",
                        )}
                      >
                        {lastSession.adverseEvents.length
                          ? `Reacted: ${lastSession.adverseEvents.join(", ")} — review before raising settings`
                          : lastSession.responseRecorded
                            ? "No adverse events recorded"
                            : "Response was not recorded — do not read as uneventful"}
                      </p>
                    </div>
                  ) : null}
                  <div className="grid gap-3 sm:grid-cols-2">
                    {/* Mirrors the category chosen above, and the booking when
                        the record was opened from one. Left editable so a
                        clinician can be more specific than the category —
                        "Chemical Peel" becoming "Salicylic peel 20% — full
                        face" — without the two ever starting out disagreeing. */}
                    <Field label="Procedure name (from services catalogue)">
                      <Input
                        placeholder="e.g. Salicylic peel 20% — full face"
                        value={form.procedureName}
                        disabled={disabled}
                        onChange={(e) =>
                          patchForm({ procedureName: e.target.value })
                        }
                      />
                    </Field>
                    <Field label="Product / device used">
                      <Input
                        value={form.productDevice}
                        disabled={disabled}
                        onChange={(e) =>
                          patchForm({ productDevice: e.target.value })
                        }
                      />
                    </Field>
                    <Field label="Machine settings / parameters (summary)">
                      <Input
                        value={form.machineSettings}
                        disabled={disabled}
                        onChange={(e) =>
                          patchForm({ machineSettings: e.target.value })
                        }
                      />
                    </Field>
                    <Field label="Duration">
                      <Input
                        placeholder="e.g. 25 min"
                        value={form.duration}
                        disabled={disabled}
                        onChange={(e) => patchForm({ duration: e.target.value })}
                      />
                    </Field>
                    <Field label="Anaesthesia used">
                      <Segmented
                        options={ANAESTHESIA}
                        value={form.anaesthesia}
                        disabled={disabled}
                        onChange={(v) => patchForm({ anaesthesia: v })}
                      />
                    </Field>
                    <Field label="Patient tolerance">
                      <Segmented
                        options={TOLERANCE}
                        value={form.tolerance}
                        disabled={disabled}
                        onChange={(v) => patchForm({ tolerance: v })}
                      />
                    </Field>
                    <Field label="Pain score during procedure">
                      <div className="flex items-center gap-3">
                        <input
                          type="range"
                          min={0}
                          max={10}
                          value={form.painScore}
                          disabled={disabled}
                          onChange={(e) =>
                            patchForm({ painScore: e.target.value })
                          }
                          className="h-2 flex-1 cursor-pointer accent-[var(--primary)]"
                        />
                        <span className="w-12 text-right text-sm font-medium text-foreground">
                          {form.painScore} / 10
                        </span>
                      </div>
                    </Field>
                  </div>
                </SectionCard>

                {/* ◆ — Procedure-specific fields: only what is unique to the
                    category chosen in section 2. */}
                <SectionCard
                  n="◆"
                  title={
                    template
                      ? `${form.procedureCategory} — Specific Fields`
                      : "Procedure-Specific Fields"
                  }
                  hint="Opens from the category in section 2"
                >
                  {categoryNote ? (
                    <p className="mb-3 rounded-md bg-muted/50 px-3 py-2 text-xs text-muted-foreground">
                      {categoryNote}
                    </p>
                  ) : null}
                  {!template ? (
                    <p className="text-xs text-muted-foreground">
                      No extra template for &ldquo;{form.procedureCategory}
                      &rdquo; — the common sections above cover it.
                    </p>
                  ) : (
                    <div className="space-y-4">
                      {template.groups.map((group) => (
                        <div key={group.title}>
                          <h4 className="mb-2 text-[0.6875rem] font-semibold uppercase tracking-wide text-muted-foreground">
                            {group.title}
                          </h4>
                          <div className="grid gap-3 sm:grid-cols-2">
                            {group.fields.map((field) => {
                              const previous = lastSession?.parameters.find(
                                (parameter) => parameter.key === field.key,
                              );
                              const wide =
                                field.kind === "single" || field.kind === "multi";
                              return (
                                <Field
                                  key={field.key}
                                  // A group of one field under its own name
                                  // ("Skin condition") would print the name
                                  // twice; the group heading is enough.
                                  label={
                                    field.label.toLowerCase() ===
                                    group.title.toLowerCase()
                                      ? ""
                                      : field.label
                                  }
                                  className={wide ? "sm:col-span-2" : undefined}
                                >
                                  {renderTemplateField(field)}
                                  {/* The value the next setting is chosen
                                      from, under the field it is chosen in. */}
                                  {previous ? (
                                    <p className="mt-1 text-[0.6875rem] text-muted-foreground">
                                      Last session: {previous.value}
                                    </p>
                                  ) : null}
                                </Field>
                              );
                            })}
                          </div>
                          {group.note ? (
                            <p className="mt-2 text-[0.6875rem] text-muted-foreground">
                              {group.note}
                            </p>
                          ) : null}
                        </div>
                      ))}
                    </div>
                  )}
                </SectionCard>

                {/* 7 — Consumables */}
                <SectionCard
                  n="7"
                  title="Consumables / Medicines Used"
                  hint="Product lookup from stock master · deducted from inventory on lock"
                >
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[880px] text-sm">
                      <thead>
                        <tr className="border-b border-border text-left text-[0.6875rem] uppercase tracking-wide text-muted-foreground">
                          <th className="py-2 pr-2 font-medium">Product (stock master)</th>
                          <th className="py-2 pr-2 font-medium">Qty</th>
                          <th className="py-2 pr-2 font-medium">Batch no.</th>
                          <th className="py-2 pr-2 font-medium">Expiry</th>
                          <th className="py-2 pr-2 font-medium">Opened by</th>
                          <th className="py-2 pr-2 font-medium">Verified by</th>
                          <th className="py-2 font-medium" />
                        </tr>
                      </thead>
                      <tbody>
                        {form.consumables.length === 0 ? (
                          <tr>
                            <td
                              colSpan={7}
                              className="py-3 text-center text-xs text-muted-foreground"
                            >
                              No consumables added.
                            </td>
                          </tr>
                        ) : (
                          form.consumables.map((row, index) => (
                            <tr key={index} className="border-b border-border/60">
                              <td className="py-1.5 pr-2">
                                <ConsumablePicker
                                  value={row.productName}
                                  disabled={disabled}
                                  onChange={(picked) =>
                                    patchForm({
                                      consumables: form.consumables.map((c, i) =>
                                        i === index
                                          ? {
                                              ...c,
                                              productName: picked.name,
                                              consumableId: picked.consumableId,
                                              unitCost: picked.unitCost ?? null,
                                            }
                                          : c,
                                      ),
                                    })
                                  }
                                />
                              </td>
                              <td className="py-1.5 pr-2">
                                <Input
                                  type="number"
                                  className="w-16"
                                  value={row.qty}
                                  disabled={disabled}
                                  onChange={(e) =>
                                    patchForm({
                                      consumables: form.consumables.map((c, i) =>
                                        i === index
                                          ? { ...c, qty: e.target.value }
                                          : c,
                                      ),
                                    })
                                  }
                                />
                              </td>
                              <td className="py-1.5 pr-2">
                                <Input
                                  value={row.batchNo}
                                  disabled={disabled}
                                  onChange={(e) =>
                                    patchForm({
                                      consumables: form.consumables.map((c, i) =>
                                        i === index
                                          ? { ...c, batchNo: e.target.value }
                                          : c,
                                      ),
                                    })
                                  }
                                />
                              </td>
                              <td className="py-1.5 pr-2">
                                <Input
                                  type="date"
                                  value={row.expiry}
                                  disabled={disabled}
                                  onChange={(e) =>
                                    patchForm({
                                      consumables: form.consumables.map((c, i) =>
                                        i === index
                                          ? { ...c, expiry: e.target.value }
                                          : c,
                                      ),
                                    })
                                  }
                                />
                              </td>
                              {(["openedById", "verifiedById"] as const).map(
                                (key) => (
                                  <td key={key} className="py-1.5 pr-2">
                                    <NativeSelect
                                      value={row[key]}
                                      disabled={disabled}
                                      placeholder="Select…"
                                      options={staffOptions}
                                      onChange={(v) =>
                                        patchForm({
                                          consumables: form.consumables.map(
                                            (c, i) =>
                                              i === index ? { ...c, [key]: v } : c,
                                          ),
                                        })
                                      }
                                    />
                                  </td>
                                ),
                              )}
                              <td className="py-1.5 text-right">
                                <button
                                  type="button"
                                  disabled={disabled}
                                  onClick={() =>
                                    patchForm({
                                      consumables: form.consumables.filter(
                                        (_, i) => i !== index,
                                      ),
                                    })
                                  }
                                  className="text-muted-foreground hover:text-destructive"
                                  aria-label="Remove row"
                                >
                                  <X className="h-4 w-4" />
                                </button>
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="mt-3"
                    disabled={disabled}
                    onClick={() =>
                      patchForm({
                        consumables: [
                          ...form.consumables,
                          {
                            productName: "",
                            qty: "1",
                            batchNo: "",
                            expiry: "",
                            consumableId: null,
                            unitCost: null,
                            openedById: "",
                            verifiedById: "",
                          },
                        ],
                      })
                    }
                  >
                    <Plus className="mr-1 h-4 w-4" /> Add consumable
                  </Button>
                </SectionCard>

                {/* 7b — Equipment / Devices used */}
                <SectionCard n="7b" title="Equipment / Devices Used">
                  <p className="mb-3 text-xs text-muted-foreground">
                    Equipment selected here shows{" "}
                    <span className="font-medium text-foreground">In Use</span>{" "}
                    while this record is a draft and returns to{" "}
                    <span className="font-medium text-foreground">
                      Available
                    </span>{" "}
                    once the record is finalised.
                  </p>
                  {form.equipment.length === 0 ? (
                    <p className="text-xs text-muted-foreground">
                      No equipment added.
                    </p>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      {form.equipment.map((row, index) => (
                        <span
                          key={row.equipmentId}
                          className="inline-flex items-center gap-1.5 rounded-full border border-border bg-muted px-3 py-1 text-sm"
                        >
                          {row.label}
                          <button
                            type="button"
                            disabled={disabled}
                            aria-label="Remove equipment"
                            onClick={() =>
                              patchForm({
                                equipment: form.equipment.filter(
                                  (_, i) => i !== index,
                                ),
                              })
                            }
                            className="text-muted-foreground hover:text-destructive"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                  <div className="mt-3 max-w-xs">
                    <EquipmentPicker
                      disabled={disabled}
                      selectedIds={form.equipment.map((e) => e.equipmentId)}
                      onPick={(item) =>
                        patchForm({
                          equipment: [
                            ...form.equipment,
                            { equipmentId: item.equipmentId, label: item.label },
                          ],
                        })
                      }
                    />
                  </div>
                </SectionCard>

                {/* 8 — Immediate response */}
                <SectionCard
                  n="8"
                  title="Immediate Response"
                  hint="Common — templates add only procedure-specific end points"
                >
                  <div className="space-y-2">
                    {RESPONSE_ITEMS.map((item) => (
                      <div
                        key={item}
                        className="flex items-center justify-between gap-3 rounded-md border border-border px-3 py-2"
                      >
                        <span className="text-sm text-foreground">{item}</span>
                        <YesNo
                          value={form.response[item]}
                          disabled={disabled}
                          onChange={(v) => {
                            const next = { ...form.response };
                            // Cleared answers leave the map rather than sitting
                            // in it as `false`, which would read as "answered
                            // No" everywhere downstream.
                            if (v === undefined) {
                              delete next[item];
                            } else {
                              next[item] = v;
                            }
                            patchForm({ response: next });
                          }}
                        />
                      </div>
                    ))}
                  </div>
                  {form.response[COMPLICATION_ITEM] ? (
                    <p className="mt-3 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-800 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-300">
                      Complication recorded — doctor review is now mandatory.
                      Describe it below.
                    </p>
                  ) : null}
                  <Field label="Details" className="mt-3">
                    <Textarea
                      rows={2}
                      placeholder="Details of response / complication…"
                      value={form.responseDetails}
                      disabled={disabled}
                      onChange={(e) =>
                        patchForm({ responseDetails: e.target.value })
                      }
                    />
                  </Field>
                </SectionCard>

                {/* 9 — Post-procedure notes */}
                <SectionCard
                  n="9"
                  title="Post-Procedure Notes"
                  hint="Free text · tap a chip to insert"
                >
                  <ChipRow>
                    {POST_FLAGS.map((flag) => (
                      <Chip
                        key={flag}
                        active={form.postFlags.includes(flag)}
                        disabled={disabled}
                        onClick={() =>
                          patchForm({ postFlags: toggle(form.postFlags, flag) })
                        }
                      >
                        {flag}
                      </Chip>
                    ))}
                  </ChipRow>
                  <Textarea
                    className="mt-3"
                    rows={3}
                    placeholder="Post-procedure observations, advice given…"
                    value={form.postNotes}
                    disabled={disabled}
                    onChange={(e) => patchForm({ postNotes: e.target.value })}
                  />
                </SectionCard>

                {/* 10 — Follow-up plan.
                    Laid out like the consultation's Follow-Up section, and
                    driven by the same date calculation, so a clinician answers
                    "next visit in 2 weeks" the same way on both screens. */}
                <SectionCard n="10" title="Follow-Up Plan">
                  <div className="grid gap-3 md:grid-cols-[110px_minmax(0,1fr)_190px]">
                    <Field label="Numbers">
                      <Input
                        type="number"
                        min={1}
                        max={52}
                        inputMode="numeric"
                        placeholder="e.g. 2"
                        value={form.followUpCount}
                        disabled={disabled}
                        onChange={(e) =>
                          patchForm({ followUpCount: e.target.value })
                        }
                      />
                    </Field>
                    {/* Labelled as the unit, not the cadence: with Numbers
                        beside it the phrase reads "2 Week", where "2 Weekly"
                        would suggest a repeating schedule. */}
                    <Field label="Frequency">
                      <NativeSelect
                        value={form.followUpFrequency}
                        placeholder="Select frequency"
                        disabled={disabled}
                        options={[
                          { value: "daily", label: "Day" },
                          { value: "weekly", label: "Week" },
                          { value: "monthly", label: "Month" },
                        ]}
                        onChange={(v) =>
                          patchForm({
                            followUpFrequency: v as FollowUpFrequency | "",
                          })
                        }
                      />
                    </Field>
                    <Field label="Follow-up date">
                      {/* Filled from Numbers × Frequency and still editable —
                          once picked by hand it is left alone. */}
                      <Input
                        type="date"
                        min={getTodayIsoDate()}
                        value={form.followUpDate}
                        disabled={disabled}
                        onChange={(e) =>
                          patchForm({
                            followUpDate: e.target.value,
                            followUpDateTouched: true,
                          })
                        }
                      />
                    </Field>
                  </div>
                  <div className="mt-3 grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto]">
                    <Field label="Follow-Up Notes">
                      <Input
                        placeholder="e.g. Review response, plan next session"
                        value={form.followUpPlan}
                        disabled={disabled}
                        onChange={(e) =>
                          patchForm({ followUpPlan: e.target.value })
                        }
                      />
                    </Field>
                    <Field label="Doctor review required">
                      <YesNo
                        value={
                          form.doctorReviewRequired === ""
                            ? undefined
                            : form.doctorReviewRequired === "Yes"
                        }
                        disabled={disabled}
                        onChange={(v) =>
                          patchForm({
                            doctorReviewRequired:
                              v === undefined ? "" : v ? "Yes" : "No",
                          })
                        }
                      />
                    </Field>
                  </div>
                  {form.followUpDate ? (
                    <div className="mt-3 flex items-center gap-2 rounded-md bg-muted/50 p-2">
                      <CalendarClock className="h-3.5 w-3.5 text-primary" />
                      <span className="text-xs text-muted-foreground">
                        Follow-up due{" "}
                        <span className="font-semibold text-primary">
                          {formatFollowUpDateLabel(form.followUpDate)}
                        </span>
                        {form.followUpCount &&
                        form.followUpFrequency &&
                        !form.followUpDateTouched
                          ? ` — ${formatFollowUpInterval(
                              form.followUpCount,
                              form.followUpFrequency,
                            )} from today`
                          : ""}
                      </span>
                    </div>
                  ) : null}
                </SectionCard>

                {/* ✓ — Final sign-off */}
                <SectionCard
                  n="✓"
                  title="Final Sign-Off"
                  hint="Each user signs as their logged-in account"
                >
                  {!record ? (
                    <p className="text-xs text-muted-foreground">
                      Save the record first, then collect the sign-offs.
                    </p>
                  ) : (
                    <div className="grid gap-3 md:grid-cols-3">
                      <SignOffCard
                        title="Therapist / Procedure Staff"
                        subtitle="Confirms completion and entries"
                        checklist={[
                          "Procedure completed",
                          "Procedure notes entered",
                          "Consumables entered",
                          "Post-procedure notes entered",
                        ]}
                        signOff={record.signOffs.therapist}
                        busy={signingAs === "Therapist"}
                        disabled={locked}
                        canSign={canSignAsTherapist}
                        buttonLabel="Sign off as therapist"
                        onSign={() =>
                          void runSign("Therapist", () =>
                            procedureRecordService.signTherapist(record.id),
                          )
                        }
                      />
                      <SignOffCard
                        title="Doctor"
                        subtitle="Treating / supervising review"
                        signOff={record.signOffs.doctor}
                        busy={signingAs === "Doctor"}
                        disabled={locked}
                        canSign={canSignAsDoctor}
                        doctorDecision
                        notRequiredBlockedReason={doctorReviewMandatory}
                        onSignDoctor={(decision) =>
                          void runSign("Doctor", () =>
                            procedureRecordService.signDoctor(
                              record.id,
                              decision,
                            ),
                          )
                        }
                      />
                      <SignOffCard
                        title="Procedure Floor Manager"
                        subtitle="Operational check before closure"
                        checklist={[
                          "Procedure entry checked",
                          "Product / consumable entry checked",
                          "Billing / package entry checked",
                          "Next session / follow-up checked",
                        ]}
                        signOff={record.signOffs.floorManager}
                        busy={signingAs === "Floor manager"}
                        disabled={locked}
                        canSign={canSignAsFloorManager}
                        buttonLabel="Sign off as floor manager"
                        // Performed-by decides who the sitting is billed and
                        // credited to, so it has to be on the saved record
                        // before the floor manager closes it.
                        blockedReason={
                          detailString(
                            record.procedureDetails as Record<string, unknown>,
                            "performedBy",
                          )
                            ? null
                            : "Select and save “Procedure performed by” first."
                        }
                        onSign={() =>
                          void runSign("Floor manager", () =>
                            procedureRecordService.signFloorManager(record.id),
                          )
                        }
                      />
                    </div>
                  )}
                </SectionCard>

                {/* § — Amendments */}
                <SectionCard
                  n="§"
                  title="Amendments After Approval"
                  hint="Audit trail — original entry stays locked"
                >
                  {record && record.amendments.length > 0 ? (
                    <ul className="mb-3 space-y-2">
                      {record.amendments.map((a, index) => (
                        <li
                          key={index}
                          className="rounded-md border border-border px-3 py-2 text-xs"
                        >
                          <span className="text-muted-foreground">
                            {new Date(a.at).toLocaleString("en-IN")}
                          </span>
                          <p className="mt-0.5 text-foreground">{a.summary}</p>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-xs text-muted-foreground">
                      No amendments. Corrections made after final approval appear
                      here with date, time and user.
                    </p>
                  )}
                  {locked && canUpdateRecord ? (
                    <div className="mt-2 flex flex-wrap items-end gap-2">
                      <div className="flex-1">
                        <Textarea
                          rows={2}
                          placeholder="Describe the correction…"
                          value={amendment}
                          onChange={(e) => setAmendment(e.target.value)}
                        />
                      </div>
                      <Button
                        type="button"
                        variant="outline"
                        disabled={!amendment.trim()}
                        onClick={() => void handleAmend()}
                      >
                        Record amendment
                      </Button>
                    </div>
                  ) : null}
                </SectionCard>

                {/* The way on, alongside the step nav — a clinician who has
                    just finished writing the record is at the bottom of it,
                    not back at the top. */}
                <div className="flex flex-wrap justify-end gap-2">
                  {availableSteps.includes("consult") ? (
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => setStep("consult")}
                    >
                      <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                      Consultation
                    </Button>
                  ) : null}
                  {availableSteps.includes("plan") ? (
                    <Button type="button" onClick={() => setStep("plan")}>
                      Plan new procedure / package
                      <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    </Button>
                  ) : null}
                </div>
          </div>

          {/* Sign-off status sidebar */}
          <aside className="space-y-3 lg:sticky lg:top-4 lg:self-start">
            <div className="rounded-xl border border-border bg-card p-4 shadow-sm">
              <h3 className="mb-3 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Digital sign-off status
              </h3>
              <SignOffStatusRow label="Therapist" signOff={record?.signOffs.therapist} />
              <SignOffStatusRow label="Doctor" signOff={record?.signOffs.doctor} />
              <SignOffStatusRow
                label="Floor manager"
                signOff={record?.signOffs.floorManager}
              />
              <div className="mt-3 flex items-center justify-between border-t border-border pt-3">
                <span className="text-xs font-medium text-muted-foreground">
                  Record status
                </span>
                <StatusBadge status={record?.status ?? "draft"} subtle />
              </div>
              <p className="mt-2 text-[0.6875rem] leading-relaxed text-muted-foreground">
                The record locks automatically once the therapist and floor
                manager have signed and the doctor has approved (or review is
                marked not required).
              </p>
            </div>

            {readOnly && !locked ? (
              <p className="text-xs text-muted-foreground">
                View only: this account can start a record but not change a saved one.
              </p>
            ) : (
            <Button
              type="button"
              className="w-full"
              disabled={!patient || disabled}
              onClick={() => void handleSave()}
            >
              {isSaving ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : locked ? (
                <Lock className="mr-2 h-4 w-4" />
              ) : null}
              {locked ? "Record locked" : record ? "Update record" : "Save record"}
            </Button>
            )}
          </aside>
        </div>
        ) : step === "sessions" ? (
          <ProcedureRecordSessionsStep
            sessions={sessions}
            loading={sessionsLoading}
            currentRecordId={record?.id ?? null}
            draftDate={openDraft?.recordDate ?? null}
            onResumeDraft={openStep("record")}
            onOpen={(id) => void openPastSession(id)}
            onContinue={openStep("consult")}
          />
        ) : step === "consult" ? (
          <ProcedureRecordConsultStep
            value={{
              concernZones: form.concernZones,
              patientExpectation: form.patientExpectation,
              treatmentsTried: form.treatmentsTried,
              timelineDriver: form.timelineDriver,
              fitzpatrickType: form.fitzpatrickType,
              glogauType: form.glogauType,
              attachedReports: form.attachedReports,
              areaFindings: form.areaFindings,
              screeningFlags: form.screeningFlags,
            }}
            disabled={disabled}
            onChange={patchForm}
            onBack={openStep("sessions")}
            onContinue={openStep("record")}
          />
        ) : step === "plan" ? (
          <div className="space-y-4">
            <ProcedureRecordPlanStep
              draft={planDraft}
              cautions={screeningCautions}
              onChange={(patch) =>
                setPlanDraft((current) => ({ ...current, ...patch }))
              }
              onBack={openStep("record")}
              onContinue={openStep("costs")}
            />
            {/* The patient's existing plans — revised, withdrawn and converted
                here by the same module the patient record uses. It renders
                nothing when there are none.

                Wrapped in `journey-scope` because its type scale is defined
                under that class: without it the component still lays out but
                loses the display and mono faces it was drawn with. */}
            <div className={`journey-scope ${journeyFontClass}`}>
              <JourneyAdvisedPlans key={planReloadKey} patientId={patient.id} />
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <AppointmentPaymentDialog
              appointment={paymentTarget}
              onOpenChange={(open) => {
                if (!open) setPaymentTarget(null);
              }}
              // The bills shown here are re-read, so paid and due are current.
              onCollected={() => {
                setBillReloadKey((key) => key + 1);
                setBookingReloadKey((key) => key + 1);
              }}
            />
            <ProcedureRecordCostsStep
              booking={bookingContext}
              visitBill={billingAppointmentId ? visitBill : null}
              onCollectPayment={
                !canCollectPayments
                  ? undefined
                  : billingAppointmentId
                    ? () =>
                        setPaymentTarget({
                          id: billingAppointmentId,
                          patientName: patient?.fullName ?? "",
                          related: packageBalanceBill
                            ? [packageBalanceBill]
                            : [],
                        })
                    : bookingContext?.ownBill
                      ? () =>
                          setPaymentTarget({
                            id: bookingContext.ownBill!.invoiceId,
                            kind: "invoice",
                            label: `Procedure bill ${bookingContext.ownBill!.invoiceNumber}`,
                            patientName: patient?.fullName ?? "",
                            related: packageBalanceBill
                              ? [packageBalanceBill]
                              : [],
                          })
                      : undefined
              }

              onCollectPackageBalance={
                canCollectPayments && packageBalanceBill
                  ? () =>
                      setPaymentTarget({
                        id: packageBalanceBill.invoiceId,
                        kind: "invoice",
                        label: packageBalanceBill.label,
                        patientName: patient?.fullName ?? "",
                      })
                  : undefined
              }

              draft={planDraft}

              cautions={screeningCautions}
              saving={planSaving}
              savedEstimateNo={savedEstimateNo}
              onChange={(patch) =>
                setPlanDraft((current) => ({ ...current, ...patch }))
              }
              onBack={openStep("plan")}
              onSave={() => void handleSavePlan()}
              onPrint={() => window.print()}
            />
            <div className={`journey-scope ${journeyFontClass}`}>
              <JourneyAdvisedPlans key={planReloadKey} patientId={patient.id} />
            </div>
          </div>
        )}

        {/*
          Save, within reach on a tablet.

          The sign-off card and its Save button live in a sidebar that stacks
          *below* thirteen sections on anything narrower than lg — which is the
          screen a therapist actually documents on, in the procedure room. Saving
          part-way meant scrolling past the whole form to find the button. The
          bar only exists where the sidebar is not beside the form, and only on
          the record step, which is the only step that has a record to save.
        */}
        {step === "record" && !locked && !readOnly ? (
          <div className="sticky bottom-0 z-10 -mx-4 mt-4 flex items-center gap-3 border-t border-border bg-background/95 px-4 py-2.5 backdrop-blur lg:hidden">
            <span className="text-xs text-muted-foreground">
              {isDirty
                ? "Unsaved changes"
                : record
                  ? "Saved"
                  : "Not saved yet"}
            </span>
            <Button
              type="button"
              size="sm"
              className="ml-auto"
              disabled={disabled}
              onClick={() => void handleSave()}
            >
              {isSaving ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : null}
              {record ? "Update record" : "Save record"}
            </Button>
          </div>
        ) : null}

        {/* Rendered but invisible until print — see the sheet's own stylesheet. */}
        <ProcedureRecordEstimateSheet
          draft={planDraft}
          cautions={screeningCautions}
          clinicName={clinic.name}
          branchName={activeBranch?.name ?? null}
          clinicContact={clinic.contact}
          patientName={patient.fullName}
          patientNumber={journeyHeader?.uhid ?? patient.patientNumber ?? null}
          estimateNo={savedEstimateNo}
          estimateDate={form.recordDate}
          validTill={estimateValidTill}
        />
          </>
        )}
      </div>
    </>
  );
}

// ---------------------------------------------------------------------------
// Presentational helpers
// ---------------------------------------------------------------------------


interface ConsumableOption {
  id: string;
  name: string;
  consumableId: string | null;
  unitCost: number | null;
  availableQty: number | null;
}

function ConsumablePicker({
  value,
  disabled,
  onChange,
}: {
  value: string;
  disabled?: boolean;
  onChange: (picked: {
    name: string;
    consumableId: string | null;
    unitCost?: number | null;
  }) => void;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [results, setResults] = useState<ConsumableOption[]>([]);
  const [loading, setLoading] = useState(false);
  const trimmed = search.trim();
  const seq = useRef(0);

  // Fetch server-side: on open (empty query → the master list) and as the user
  // types (debounced) to narrow it.
  useEffect(() => {
    if (!open) return;
    const mySeq = ++seq.current;
    const timer = setTimeout(() => {
      setLoading(true);
      void procedureInventoryService
        .lookupConsumables(trimmed || undefined, 20)
        .then((list) => {
          if (seq.current !== mySeq) return;
          setResults(
            list.map((c, index) => {
              const consumableId =
                typeof c.consumableId === "string" && c.consumableId
                  ? c.consumableId
                  : null;
              return {
                id: consumableId ?? `c-${index}`,
                name: c.name,
                consumableId,
                unitCost:
                  typeof c.unitCost === "number" ? c.unitCost : null,
                availableQty:
                  typeof c.availableQty === "number" ? c.availableQty : null,
              };
            }),
          );
          setLoading(false);
        })
        .catch(() => {
          if (seq.current !== mySeq) return;
          setResults([]);
          setLoading(false);
        });
    }, 250);
    return () => clearTimeout(timer);
  }, [open, trimmed]);

  const hasExact = results.some(
    (o) => o.name.toLowerCase() === trimmed.toLowerCase(),
  );
  const pick = (picked: {
    name: string;
    consumableId: string | null;
    unitCost?: number | null;
  }) => {
    onChange(picked);
    setSearch("");
    setResults([]);
    setOpen(false);
  };
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) {
          setSearch("");
          setResults([]);
          setLoading(false);
        }
      }}
    >
      <PopoverTrigger asChild>
        <button
          type="button"
          disabled={disabled}
          className="flex h-9 w-full items-center justify-between gap-2 rounded-md border border-input bg-input-background px-3 text-left text-sm text-foreground disabled:cursor-not-allowed disabled:opacity-60"
        >
          <span className={cn("truncate", !value && "text-muted-foreground")}>
            {value || "Select consumable…"}
          </span>
          <ChevronsUpDown className="h-4 w-4 shrink-0 opacity-50" />
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-[280px] p-0" align="start">
        <Command shouldFilter={false}>
          <CommandInput
            placeholder="Search consumable…"
            value={search}
            onValueChange={setSearch}
          />
          <CommandList>
            {loading && results.length === 0 ? (
              <div className="py-6 text-center text-sm text-muted-foreground">
                Searching…
              </div>
            ) : (
              <CommandGroup>
                {results.map((option) => (
                  <CommandItem
                    key={option.id}
                    value={option.name}
                    onSelect={() =>
                      pick({
                        name: option.name,
                        consumableId: option.consumableId,
                        unitCost: option.unitCost,
                      })
                    }
                  >
                    <Check
                      className={cn(
                        "mr-2 h-4 w-4",
                        value === option.name ? "opacity-100" : "opacity-0",
                      )}
                    />
                    <span className="flex-1 truncate">{option.name}</span>
                    {option.availableQty !== null ? (
                      <span className="ml-2 shrink-0 text-[0.6875rem] text-muted-foreground">
                        {option.availableQty} left
                      </span>
                    ) : null}
                  </CommandItem>
                ))}
                {trimmed && !hasExact ? (
                  <CommandItem
                    value={`__add__${trimmed}`}
                    onSelect={() =>
                      pick({ name: trimmed, consumableId: null })
                    }
                  >
                    <Plus className="mr-2 h-4 w-4" /> Add “{trimmed}”
                  </CommandItem>
                ) : null}
                {results.length === 0 && !trimmed ? (
                  <div className="py-4 text-center text-xs text-muted-foreground">
                    No consumables in the master yet.
                  </div>
                ) : null}
              </CommandGroup>
            )}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

function EquipmentPicker({
  disabled,
  selectedIds,
  onPick,
}: {
  disabled?: boolean;
  selectedIds: string[];
  onPick: (item: { equipmentId: string; label: string }) => void;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [results, setResults] = useState<
    { equipmentId: string; label: string }[]
  >([]);
  const [loading, setLoading] = useState(false);
  const trimmed = search.trim();
  const seq = useRef(0);

  // Fetch server-side: on open (empty query → the master list) and as the user
  // types (debounced). Equipment must exist in the master — no free-text add.
  useEffect(() => {
    if (!open) return;
    const mySeq = ++seq.current;
    const timer = setTimeout(() => {
      setLoading(true);
      void procedureInventoryService
        .lookupEquipment(trimmed || undefined, 20)
        .then((list) => {
          if (seq.current !== mySeq) return;
          setResults(
            list
              .map((e) => ({
                equipmentId:
                  typeof e.equipmentId === "string" && e.equipmentId
                    ? e.equipmentId
                    : "",
                label: e.label,
              }))
              .filter((e) => e.equipmentId),
          );
          setLoading(false);
        })
        .catch(() => {
          if (seq.current !== mySeq) return;
          setResults([]);
          setLoading(false);
        });
    }, 250);
    return () => clearTimeout(timer);
  }, [open, trimmed]);

  const pick = (item: { equipmentId: string; label: string }) => {
    onPick(item);
    setSearch("");
    setResults([]);
    setOpen(false);
  };
  const selected = new Set(selectedIds);
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) {
          setSearch("");
          setResults([]);
          setLoading(false);
        }
      }}
    >
      <PopoverTrigger asChild>
        <button
          type="button"
          disabled={disabled}
          className="flex h-9 w-full items-center justify-between gap-2 rounded-md border border-input bg-input-background px-3 text-left text-sm text-muted-foreground disabled:cursor-not-allowed disabled:opacity-60"
        >
          <span className="truncate">Add equipment…</span>
          <ChevronsUpDown className="h-4 w-4 shrink-0 opacity-50" />
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-[280px] p-0" align="start">
        <Command shouldFilter={false}>
          <CommandInput
            placeholder="Search equipment…"
            value={search}
            onValueChange={setSearch}
          />
          <CommandList>
            {loading && results.length === 0 ? (
              <div className="py-6 text-center text-sm text-muted-foreground">
                Searching…
              </div>
            ) : results.length === 0 ? (
              <div className="py-6 text-center text-sm text-muted-foreground">
                {trimmed ? "No equipment found." : "No equipment in the master yet."}
              </div>
            ) : (
              <CommandGroup>
                {results.map((option) => {
                  const already = selected.has(option.equipmentId);
                  return (
                    <CommandItem
                      key={option.equipmentId}
                      value={option.equipmentId}
                      disabled={already}
                      onSelect={() => !already && pick(option)}
                    >
                      <Check
                        className={cn(
                          "mr-2 h-4 w-4",
                          already ? "opacity-100" : "opacity-0",
                        )}
                      />
                      {option.label}
                    </CommandItem>
                  );
                })}
              </CommandGroup>
            )}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

function StatusBadge({
  status,
  subtle,
}: {
  status: "draft" | "locked";
  subtle?: boolean;
}) {
  if (status === "locked") {
    return (
      <Badge
        variant={subtle ? "outline" : "secondary"}
        className={cn(
          "gap-1 font-medium",
          subtle
            ? "border-primary/40 text-primary"
            : "bg-white/20 text-white",
        )}
      >
        <Lock className="h-3 w-3" /> Locked
      </Badge>
    );
  }
  return (
    <Badge
      variant={subtle ? "outline" : "secondary"}
      className={cn("font-medium", subtle ? "" : "bg-white/20 text-white")}
    >
      Draft
    </Badge>
  );
}

function SignOffStatusRow({
  label,
  signOff,
}: {
  label: string;
  signOff?: { at: string } | undefined;
}) {
  return (
    <div className="flex items-center justify-between border-b border-dashed border-border/60 py-2 last:border-none">
      <div>
        <p className="text-xs font-medium text-foreground">{label}</p>
        <p className="text-[0.6875rem] text-muted-foreground">
          {signOff ? new Date(signOff.at).toLocaleString("en-IN") : "—"}
        </p>
      </div>
      {signOff ? (
        <Badge
          variant="secondary"
          className="gap-1 bg-primary/10 font-medium text-primary"
        >
          <CheckCircle2 className="h-3 w-3" /> Signed
        </Badge>
      ) : (
        <Badge variant="outline" className="font-normal text-muted-foreground">
          Pending
        </Badge>
      )}
    </div>
  );
}

function SignOffCard({
  title,
  subtitle,
  checklist,
  signOff,
  busy,
  disabled,
  buttonLabel,
  doctorDecision,
  notRequiredBlockedReason,
  blockedReason,
  onSign,
  onSignDoctor,
  canSign = true,
}: {
  title: string;
  subtitle: string;
  checklist?: string[];
  signOff?: { at: string } | undefined;
  busy?: boolean;
  disabled?: boolean;
  buttonLabel?: string;
  doctorDecision?: boolean;
  /** Set when the doctor may not mark review "not required", and why. */
  notRequiredBlockedReason?: string | null;
  /** Set when this sign-off cannot be given yet, and why. */
  blockedReason?: string | null;
  onSign?: () => void;
  onSignDoctor?: (decision: ProcedureDoctorDecision) => void;
  /** False when this user may not give this sign-off: status only, no controls. */
  canSign?: boolean;
}) {
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  const allChecked =
    !checklist || checklist.every((item) => checked[item]);
  const signed = Boolean(signOff);

  return (
    <div className="rounded-xl border border-border p-3">
      <h4 className="text-sm font-semibold text-foreground">{title}</h4>
      <p className="mt-0.5 text-[0.6875rem] text-muted-foreground">{subtitle}</p>

      {signed ? (
        <div className="mt-3 flex items-center gap-1.5 rounded-md bg-primary/10 px-3 py-2 text-xs font-medium text-primary">
          <CheckCircle2 className="h-4 w-4" /> Signed ·{" "}
          {new Date(signOff!.at).toLocaleString("en-IN")}
        </div>
      ) : !canSign ? (
        <p className="mt-3 text-xs text-muted-foreground">Awaiting sign-off</p>
      ) : (
        <>
          {checklist ? (
            <ul className="mt-3 space-y-1.5">
              {checklist.map((item) => (
                <li key={item}>
                  <label className="flex cursor-pointer items-center gap-2 text-xs text-foreground">
                    <input
                      type="checkbox"
                      checked={Boolean(checked[item])}
                      disabled={disabled}
                      onChange={(e) =>
                        setChecked((prev) => ({
                          ...prev,
                          [item]: e.target.checked,
                        }))
                      }
                      className="h-3.5 w-3.5 accent-[var(--primary)]"
                    />
                    {item}
                  </label>
                </li>
              ))}
            </ul>
          ) : null}

          {doctorDecision ? (
            <div className="mt-3 grid gap-1.5">
              <Button
                type="button"
                size="sm"
                disabled={disabled || busy}
                onClick={() => onSignDoctor?.("approved")}
              >
                {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                Approve &amp; sign
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={disabled || busy || Boolean(notRequiredBlockedReason)}
                title={notRequiredBlockedReason ?? undefined}
                onClick={() => onSignDoctor?.("not_required")}
              >
                Review not required
              </Button>
              {notRequiredBlockedReason ? (
                <p className="text-[0.6875rem] text-amber-700 dark:text-amber-400">
                  {notRequiredBlockedReason}
                </p>
              ) : null}
            </div>
          ) : (
            <>
              <Button
                type="button"
                size="sm"
                className="mt-3 w-full"
                disabled={
                  disabled || busy || !allChecked || Boolean(blockedReason)
                }
                onClick={onSign}
              >
                {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                {buttonLabel}
              </Button>
              {blockedReason ? (
                <p className="mt-1.5 text-[0.6875rem] text-amber-700 dark:text-amber-400">
                  {blockedReason}
                </p>
              ) : null}
            </>
          )}
        </>
      )}
    </div>
  );
}
