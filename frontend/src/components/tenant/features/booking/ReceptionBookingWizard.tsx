"use client";

import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useReducer,
  useRef,
  useState,
} from "react";
import {
  AlertTriangle,
  CalendarClock,
  IndianRupee,
  Link2,
  Loader2,
  Package,
  Plus,
  Search,
  Sparkles,
  Stethoscope,
  User,
  UserPlus,
  X,
  Zap,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/components/ui/utils";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { usePickerKeyboard } from "@/lib/use-picker-keyboard";
import { statusToneGround, statusToneText } from "@/lib/status-tone";
import {
  appointmentsService,
  type AppointmentPatientMeta,
} from "@/services/appointments.service";
import {
  bookingService,
  type BookingProvider,
  type PatientBookingSnapshot,
  type PatientPackageSummary,
  type ReceptionVisitPayload,
  type ReceptionVisitResult,
  type VisitEditState,
} from "@/services/booking.service";
import {
  buildEditVisitSeed,
  droppedHalves,
  freeOwnSlots,
  type EditVisitSeed,
} from "./reception/edit-visit.helpers";
import {
  procedureCatalogService,
  type ProcedureCatalogListItem,
} from "@/services/procedure-catalog.service";
import { procedureRoomsService } from "@/services/procedure-rooms.service";
import {
  createInitialState,
  receptionBookingReducer,
} from "./reception/booking-reducer";
import { QuickAddPatientDialog } from "./reception/QuickAddPatientDialog";
import {
  computeChipState,
  formatDateInputValue,
  formatDateShort,
  formatTimeLabel,
  getDerived,
  DEFAULT_CONSULT_TYPE,
  consultDurationFor,
  consultDurationOptions,
  describeSlotBlock,
  consultFeeFor,
  therapistFeeFor,

  consultTypeForDoctor,
  consultTypeOptions,
  getBookingBlockers,
  getReceptionValidation,
  groupReceptionSlotsByPeriod,
  isAestheticConsultationPanel,
  AESTHETIC_CONSULTATION_SYSTEM_KEY,
  markElapsedReceptionSlots,
  packageServiceDrafts,
  packageSittingProcedureId,
  procedureExtraServices,
  selectedProcedureId,
  splitPatientSearchQuery,
  sumBookingServices,
  toReceptionSlots,
  toVisitServiceLines,
  withPackageServices,
  type BookingServiceDraft,
  type ChipState,
  type ProcedureSource,
  type ReceptionBookingState,
  type ReceptionSlot,
  type TimingMode,
} from "./reception/reception-booking.helpers";
import { useAuth } from "@/contexts/AuthContext";
import { hasPermissionSlug } from "@/components/tenant/features/consultations/consultations-list.helpers";
import { consultationServicesService } from "@/services/consultation-services.service";
import { ServicePickerSheet } from "@/components/tenant/features/services/ServicePickerSheet";
import {
  buildServicePickerOptions,
  filterEligiblePerformers,
  resolveDefaultPerformer,
  resolveServiceColor,
  resolveServiceLineColor,
  serviceChipStyle,
  type ServiceBranchPrice,
  type ServiceKind,
  type ServicePickerOption,
} from "@/components/tenant/features/services/service-catalogue.helpers";
import {
  describeSameDayDoctorBookings,
  type ExistingBookingLike,
} from "./same-day-booking.helpers";
import { lookupSameDayDoctorBookings } from "./same-day-booking.lookup";
import { getTodayIsoDate } from "@/lib/iso-date";
import {
  procedurePackagesService,
  type ProcedurePackage,
} from "@/services/procedure-packages.service";
import {
  convertAdvisedPlan,
  createAdvisedPlan,
} from "@/services/patient-journey.service";
import { SellPackageDialog } from "./reception/SellPackageDialog";
import {
  PackageSaleError,
  bookablePurchaseOfPackage,
  canSellPackage,
  packageNotBoughtMessage,
  packageSaleOffer,
  packageSaleQuote,
  packageSittingPatch,
  sellPackage,
  type PackageSaleFormValues,
  type PackageSaleResult,
} from "./reception/package-sale.helpers";

// Radix Select/Dialog portal to document.body, outside the page's font wrapper,
// so re-apply the Poppins scope on their content.
const POPPINS_SCOPE = "[font-family:var(--font-poppins),system-ui,sans-serif]";

const CONSULT_DURATIONS = [15, 20, 30];
const PROCEDURE_DURATIONS = [30, 45, 60];

/** The minimum a caller needs to hand over to skip the patient search. */
export interface SelectedPatient {
  id: string;
  fullName: string;
  patientNumber: string;
  phone: string | null;
}

type Dispatch = React.Dispatch<Parameters<typeof receptionBookingReducer>[1]>;
type Derived = ReturnType<typeof getDerived>;
type BranchOption = { id: string; name: string };

function formatDate(value: string | null): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function formatCurrency(value: number): string {
  return `₹${value.toLocaleString("en-IN")}`;
}

/** The therapist-fee picker's "none" item; a Select item cannot be "". */
const NO_THERAPIST_FEE = "__none__";
/** "No therapist" on an Aesthetic Consultation, whose therapist is optional. */
const NO_THERAPIST = "__no_therapist__";

/**
 * What the caller already knows, so reception is not asked for it again.
 *
 * `patient` is the one that removes real friction: a follow-up or a repeat
 * booking starts from someone who has already been seen, so their snapshot is
 * loaded straight away and the wizard opens on the slot grid rather than on a
 * search box.
 */
export interface ReceptionBookingPrefill {
  branchId?: string;
  doctorId?: string;
  /** yyyy-MM-dd */
  date?: string;
  /** HH:mm */
  time?: string;
  /**
   * An empty slot clicked in a person's column on the procedure calendar: the
   * wizard opens on a procedure for them at that time instead of a consult.
   */
  procedureStaff?: { id: string; role: "therapist" | "consultant" };
  patient?: SelectedPatient;
  /**
   * Open on this booked consultation's visit to change it ("Full edit" on the
   * appointment popup): the panels are seeded from the booking, the patient is
   * locked, and saving updates the visit instead of booking a new one.
   */
  editAppointmentId?: string;
  /**
   * "Book" on a procedure package (QA A230): the wizard opens on a procedure,
   * and once the patient is chosen their purchase of this package is selected
   * under "From Active Package" — what reception otherwise picked by hand.
   */
  procedurePackageId?: string;
}

export interface ReceptionBookingWizardProps {
  fontVariableClass?: string;
  prefill?: ReceptionBookingPrefill;
  /**
   * Fired once the confirmation has been sent, so the host can close and
   * refresh. Carries the booked visit so a host that is not the calendar can
   * send reception to the booked day.
   */
  onBooked?: (result: ReceptionVisitResult) => void;
  /**
   * Closes the wizard, when the host is a dialog.
   *
   * The dialog's own close button is dark and half-transparent, which is
   * unreadable against this wizard's coloured header — present, clickable, and
   * invisible. Hosts turn that one off and pass this instead, so the control
   * lives in the header it sits on and is styled for it.
   */
  onClose?: () => void;
}

/**
 * Reception's four-step booking wizard. It has no route of its own — the OPD
 * calendar owns every way in (an empty slot, or the sidebar's add button), so
 * this renders as the body of a dialog and hands closing back to the host.
 */
export function ReceptionBookingWizard({
  fontVariableClass,
  prefill,
  onBooked,
  onClose,
}: ReceptionBookingWizardProps) {
  const { activeBranch, availableBranches } = useTenantDashboardContext();

  const today = useMemo(() => formatDateInputValue(new Date()), []);
  const branchId = activeBranch?.id ?? "";

  const [state, dispatch] = useReducer(
    receptionBookingReducer,
    createInitialState(branchId, today),
  );

  const [query, setQuery] = useState("");
  const [results, setResults] = useState<AppointmentPatientMeta[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  /**
   * The query whose search has finished, which is not the one being typed.
   *
   * "No patient found" used to be gated on `!isSearching`, and `isSearching`
   * turns true on every keystroke — so the row unmounted and remounted for each
   * character typed, and the dialog collapsed and grew back every time. That is
   * the flicker. Deciding from a settled result instead means the row appears
   * once, when a search has genuinely come back empty, and stays put while the
   * next one runs.
   *
   * It also makes the sentence true: naming the query that was actually
   * searched, rather than the one still being typed, stops the row claiming a
   * result for text nobody has looked up yet.
   */
  const [settledQuery, setSettledQuery] = useState("");
  // Escape hides the matches without discarding them, so ↓ or typing can
  // bring the same list straight back.
  const [isResultListDismissed, setIsResultListDismissed] = useState(false);
  const [selectedPatient, setSelectedPatient] =
    useState<SelectedPatient | null>(null);
  const [snapshot, setSnapshot] = useState<PatientBookingSnapshot | null>(null);
  /**
   * The patient's existing bookings with the chosen doctor on the chosen date,
   * remembered with the patient|doctor|date they were looked up for — so a
   * warning for the previous pick never shows against a new one while its
   * lookup is still on the way.
   */
  const [sameDayLookup, setSameDayLookup] = useState<{
    key: string;
    bookings: ExistingBookingLike[];
  } | null>(null);
  const [isLoadingSnapshot, setIsLoadingSnapshot] = useState(false);
  const [isAddPatientOpen, setIsAddPatientOpen] = useState(false);

  const [doctors, setDoctors] = useState<BookingProvider[]>([]);
  const [therapists, setTherapists] = useState<BookingProvider[]>([]);
  const [consultants, setConsultants] = useState<BookingProvider[]>([]);
  const [catalog, setCatalog] = useState<ProcedureCatalogListItem[]>([]);
  // Bumped when a procedure is created from the service picker, so it is in
  // the list straight away rather than after a page reload.
  const [catalogReloadKey, setCatalogReloadKey] = useState(0);
  // Consultation-side services, offered in the same picker as procedures so
  // reception picks from one list whichever panel it is filling in.
  const [consultationServices, setConsultationServices] = useState<
    Array<{
      id: string;
      name: string;
      visitType: string;
      price: number;
      calendarColor: string | null;
      branchPrices: ServiceBranchPrice[];
    }>
  >([]);
  const [servicePickerTarget, setServicePickerTarget] = useState<
    "consult" | "procedure" | null
  >(null);
  // Line keys, not service keys: the same service may be added twice.
  const serviceKeySeq = useRef(0);
  const { permissionSlugs, permissionsLoading } = useAuth();
  // Add Patient registers one (POST /patients).
  const canCreatePatient =
    !permissionsLoading &&
    hasPermissionSlug(permissionSlugs, "tenant:patient.registration:create");
  const allowedServiceKinds = useMemo<ServiceKind[]>(
    () =>
      permissionsLoading
        ? []
        : [
            ...(hasPermissionSlug(
              permissionSlugs,
              "tenant:medical-masters.services:create",
            )
              ? (["consultation"] as const)
              : []),
            // The picker only adds new procedures: POST /procedures/catalog.
            ...(hasPermissionSlug(
              permissionSlugs,
              "tenant:procedure.catalog:create",
            )
              ? (["procedure"] as const)
              : []),
          ],
    [permissionSlugs, permissionsLoading],
  );
  const [procedureBackendAvailable, setProcedureBackendAvailable] =
    useState(true);

  const [consultSlots, setConsultSlots] = useState<ReceptionSlot[] | null>(
    null,
  );
  const [isLoadingConsult, setIsLoadingConsult] = useState(false);
  const [procedureSlots, setProcedureSlots] = useState<ReceptionSlot[] | null>(
    null,
  );
  /** The chosen therapist has no procedure timings, so no slots can show. */
  const [therapistWithoutTimings, setTherapistWithoutTimings] = useState(false);
  const [isLoadingProcedure, setIsLoadingProcedure] = useState(false);

  const [isBooking, setIsBooking] = useState(false);
  const [isSending, setIsSending] = useState(false);

  // Edit mode: the booked visit, what it seeds, and why a dropped half went.
  const editAppointmentId = prefill?.editAppointmentId ?? null;
  const isEditing = Boolean(editAppointmentId);
  const [editVisit, setEditVisit] = useState<VisitEditState | null>(null);
  const [editSeed, setEditSeed] = useState<EditVisitSeed | null>(null);
  const [cancelReason, setCancelReason] = useState("");
  const [visitResult, setVisitResult] = useState<ReceptionVisitResult | null>(
    null,
  );

  const derived = useMemo(() => getDerived(state), [state]);
  const procedureIsConsultation = isAestheticConsultationPanel(
    state.procedure,
  );
  const validation = useMemo(
    () => getReceptionValidation(state, derived),
    [state, derived],
  );

  const branchOptions: BranchOption[] = availableBranches.length
    ? availableBranches
    : activeBranch
      ? [activeBranch]
      : [];

  // Seed both panels with the active branch once it resolves.
  const didSeedBranch = useRef(false);
  useEffect(() => {
    // An edit seeds its own branches with the slots; a bare branch patch here
    // would clear the slot the booking holds.
    if (!didSeedBranch.current && branchId && !isEditing) {
      didSeedBranch.current = true;
      dispatch({ type: "PATCH_CONSULT", patch: { branchId } });
      dispatch({ type: "PATCH_PROCEDURE", patch: { branchId } });
    }
  }, [branchId, isEditing]);

  // A caller-supplied slot (e.g. an empty slot clicked on the OPD calendar)
  // seeds the consultation panel once, so reception only has to pick a patient.
  // `selectedTime` travels in the same patch because PATCH_CONSULT clears the
  // chosen slot whenever the doctor/date change on their own.
  const applyPrefill = useCallback(() => {
    const prefillBranchId = prefill?.branchId ?? branchId;
    // An edit is seeded from the booking itself, once it has loaded.
    if (prefill?.editAppointmentId) return true;
    if (!prefill || !prefillBranchId) return false;
    if (prefill.procedureStaff) {
      // Procedure on, consultation off — in that order, since one of the two
      // must always stay ticked.
      dispatch({ type: "TOGGLE_PROCEDURE" });
      dispatch({ type: "TOGGLE_CONSULT" });
      dispatch({
        type: "PATCH_PROCEDURE",
        patch: {
          branchId: prefillBranchId,
          source: "new",
          ...(prefill.date ? { date: prefill.date } : {}),
          ...(prefill.procedureStaff.role === "consultant"
            ? { consultantId: prefill.procedureStaff.id }
            : { therapistId: prefill.procedureStaff.id }),
          selectedTime: prefill.time ?? "",
        },
      });
      dispatch({ type: "PATCH_CONSULT", patch: { branchId: prefillBranchId } });
      return true;
    }
    if (prefill.procedurePackageId) {
      // A package sitting: procedure on, consultation off, as above. The
      // package itself is selected once the patient's packages load.
      dispatch({ type: "TOGGLE_PROCEDURE" });
      dispatch({ type: "TOGGLE_CONSULT" });
      dispatch({
        type: "PATCH_PROCEDURE",
        patch: { branchId: prefillBranchId, source: "package" },
      });
      dispatch({ type: "PATCH_CONSULT", patch: { branchId: prefillBranchId } });
      return true;
    }
    dispatch({
      type: "PATCH_CONSULT",
      patch: {
        branchId: prefillBranchId,
        ...(prefill.doctorId ? { doctorId: prefill.doctorId } : {}),
        ...(prefill.date ? { date: prefill.date } : {}),
        selectedTime: prefill.time ?? "",
      },
    });
    dispatch({
      type: "PATCH_PROCEDURE",
      patch: {
        branchId: prefillBranchId,
        ...(prefill.date ? { date: prefill.date } : {}),
      },
    });
    return true;
  }, [branchId, prefill]);

  // Consult doctors for the chosen consult branch.
  useEffect(() => {
    const consultBranch = state.consult.branchId;
    if (!consultBranch) return;
    let cancelled = false;
    void bookingService
      .listProviders({ type: "doctor", branchId: consultBranch })
      .then((data) => {
        if (!cancelled) setDoctors(data);
      })
      .catch(() => {
        if (!cancelled) setDoctors([]);
      });
    return () => {
      cancelled = true;
    };
  }, [state.consult.branchId]);

  // A doctor pre-filled from the calendar is set before their consultations
  // load, so land on one they offer once they do. Not when editing: the visit
  // keeps the type it was booked with.
  const consultDoctor = doctors.find((d) => d.id === state.consult.doctorId);
  const consultTypeForSelectedDoctor = consultTypeForDoctor(
    consultDoctor,
    state.consult.consultType,
  );
  useEffect(() => {
    if (isEditing || !consultDoctor) return;
    if (consultTypeForSelectedDoctor === state.consult.consultType) return;
    dispatch({
      type: "PATCH_CONSULT",
      patch: {
        consultType: consultTypeForSelectedDoctor,
        duration:
          consultDurationFor(consultDoctor, consultTypeForSelectedDoctor) ??
          state.consult.duration,
      },
    });
  }, [
    isEditing,
    consultDoctor,
    consultTypeForSelectedDoctor,
    state.consult.consultType,
    state.consult.duration,
  ]);

  // Therapists + Aesthetic Consultants for the chosen procedure branch
  // (doubles as the capability probe — a 404/501 disables the procedure flow).
  // Sittings are booked against these people, not rooms (02-11-2026).
  // Therapists fall back to the branch's doctors when no dedicated therapist
  // is set up.
  useEffect(() => {
    const procedureBranch = state.procedure.branchId;
    if (!procedureBranch) return;
    let cancelled = false;
    void (async () => {
      try {
        const [initialTherapists, consultantList] = await Promise.all([
          bookingService.listProviders({
            type: "therapist",
            branchId: procedureBranch,
          }),
          bookingService.listProviders({
            type: "aesthetic-consultant",
            branchId: procedureBranch,
          }),
        ]);
        let therapistList = initialTherapists;
        // No dedicated therapists → let reception pick a doctor as the
        // procedure provider (a doctor id is a valid provider end-to-end).
        if (therapistList.length === 0) {
          therapistList = await bookingService.listProviders({
            type: "doctor",
            branchId: procedureBranch,
          });
        }
        if (cancelled) return;
        setTherapists(therapistList);
        setConsultants(consultantList);
        setProcedureBackendAvailable(true);
      } catch {
        if (cancelled) return;
        setTherapists([]);
        setConsultants([]);
        setProcedureBackendAvailable(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [state.procedure.branchId]);

  // Only what the branch being booked into actually offers. A procedure with
  // no branches set is offered everywhere, so a clinic that has not narrowed
  // its catalogue sees exactly what it saw before.
  useEffect(() => {
    let cancelled = false;
    void procedureCatalogService
      .listProcedures(
        { branchId: state.procedure.branchId || undefined },
        { pageSize: 200 },
      )
      .then((res) => {
        if (!cancelled) setCatalog(res.data ?? []);
      })
      .catch(() => {
        if (!cancelled) setCatalog([]);
      });
    return () => {
      cancelled = true;
    };
  }, [state.procedure.branchId, catalogReloadKey]);

  const loadConsultationServices = useCallback(async () => {
    try {
      const response = await consultationServicesService.listServices({
        status: "Active",
        pageSize: 200,
        branchId: state.consult.branchId || undefined,
      });
      setConsultationServices(
        response.data.map((item) => ({
          id: item.id,
          name: item.name,
          visitType: item.visitType ?? "",
          price: Number(item.price ?? 0),
          calendarColor: item.calendarColor ?? null,
          branchPrices: item.branchPrices ?? [],
        })),
      );
    } catch {
      // The picker still offers procedures; nothing to report to reception.
    }
  }, [state.consult.branchId]);

  useEffect(() => {
    void loadConsultationServices();
  }, [loadConsultationServices]);

  // Patient search (debounced).
  const searchSeq = useRef(0);
  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 2 || selectedPatient) {
      setResults([]);
      setSettledQuery("");
      setIsSearching(false);
      return;
    }
    const seq = ++searchSeq.current;
    setIsSearching(true);
    const handle = setTimeout(() => {
      void appointmentsService
        .getAppointmentPatients(trimmed, 10)
        .then((patients) => {
          if (seq === searchSeq.current) {
            setResults(patients);
            setSettledQuery(trimmed);
          }
        })
        .catch(() => {
          if (seq === searchSeq.current) {
            setResults([]);
            setSettledQuery(trimmed);
          }
        })
        .finally(() => {
          if (seq === searchSeq.current) setIsSearching(false);
        });
    }, 250);
    return () => clearTimeout(handle);
  }, [query, selectedPatient]);

  const loadPatient = useCallback(async (patient: SelectedPatient) => {
    setSelectedPatient(patient);
    setResults([]);
    setQuery(patient.fullName);
    setSnapshot(null);
    // Whoever was selected before, their package does not travel to this one.
    dispatch({ type: "CLEAR_PACKAGE" });
    setIsLoadingSnapshot(true);
    try {
      const data = await bookingService.getPatientSnapshot(patient.id);
      setSnapshot(data);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to load snapshot",
      );
    } finally {
      setIsLoadingSnapshot(false);
    }
  }, []);

  const patientListboxId = `booking-patient-results-${useId()}`;
  const isResultListOpen = results.length > 0 && !isResultListDismissed;

  // One path for the click and for Enter, so a keyboard pick loads the patient
  // snapshot exactly as a mouse pick does.
  const pickPatient = (patient: AppointmentPatientMeta) =>
    void loadPatient({
      id: patient.id,
      fullName: patient.fullName,
      patientNumber: patient.patientNumber,
      phone: patient.phone,
    });

  // Stable, so the hook's Escape listener is not re-subscribed on every render.
  const setResultListOpen = useCallback(
    (open: boolean) => setIsResultListDismissed(!open),
    [],
  );

  const patientKeyboard = usePickerKeyboard({
    open: isResultListOpen,
    setOpen: setResultListOpen,
    options: results,
    selectable: !isSearching,
    onPick: pickPatient,
    listboxId: patientListboxId,
  });

  /**
   * Seed the slot the caller arrived with, once the branch has resolved.
   *
   * Declared after `loadPatient` on purpose: a hook listing it as a dependency
   * any earlier would read it inside its own temporal dead zone.
   */
  const didSeedPrefill = useRef(false);
  useEffect(() => {
    if (didSeedPrefill.current) return;
    if (!applyPrefill()) return;
    didSeedPrefill.current = true;
    didSeedBranch.current = true;
  }, [applyPrefill]);

  /**
   * Seed the patient, kept separate from the slot on purpose: loading them does
   * not depend on a branch being known, and tying the two together would mean a
   * tenant whose branch has not resolved silently lands on a search box with the
   * patient the caller named nowhere in sight.
   */
  const didSeedPatient = useRef(false);
  useEffect(() => {
    if (didSeedPatient.current || !prefill?.patient) return;
    didSeedPatient.current = true;
    void loadPatient(prefill.patient);
  }, [loadPatient, prefill?.patient]);

  const prefillPackageId = prefill?.procedurePackageId ?? "";
  const canSell = canSellPackage(permissionSlugs, permissionsLoading);

  /**
   * The package a booking was started from, for selling it to a patient who
   * has not bought it: `undefined` while it loads, null when it cannot be read.
   * Only loaded for someone who may sell it.
   */
  const [saleTemplate, setSaleTemplate] = useState<
    ProcedurePackage | null | undefined
  >(undefined);
  useEffect(() => {
    if (!prefillPackageId || !canSell) return;
    let cancelled = false;
    void procedurePackagesService
      .getPackageById(prefillPackageId)
      .then((template) => {
        if (!cancelled) setSaleTemplate(template);
      })
      .catch(() => {
        if (!cancelled) setSaleTemplate(null);
      });
    return () => {
      cancelled = true;
    };
  }, [canSell, prefillPackageId]);
  const saleQuote = useMemo(
    () => (saleTemplate ? packageSaleQuote(saleTemplate) : null),
    [saleTemplate],
  );
  const [isSellOpen, setIsSellOpen] = useState(false);
  // The plan a failed sale had already advised, so a retry only bills it.
  const salePlanRef = useRef<{ patientId: string; planId: string } | null>(
    null,
  );

  /**
   * A booking started from a package (QA A230): once each chosen patient's
   * packages load, select their purchase of it, exactly as picking it under
   * "From Active Package" does. Once per patient, so reception can still
   * change it. A patient with no purchase to book from is offered the sale in
   * the procedure panel, or — when the user may not sell — told who can.
   */
  const packageSeededFor = useRef<PatientBookingSnapshot | null>(null);
  useEffect(() => {
    if (!prefillPackageId || !snapshot || !selectedPatient) return;
    if (packageSeededFor.current === snapshot) return;
    // What the desk is told depends on who may sell, so wait for both.
    if (permissionsLoading || (canSell && saleTemplate === undefined)) return;
    packageSeededFor.current = snapshot;
    const bought = bookablePurchaseOfPackage(
      snapshot.activePackages,
      prefillPackageId,
    );
    if (!bought) {
      const offer = packageSaleOffer({
        procedurePackageId: prefillPackageId,
        packages: snapshot.activePackages,
        template: saleTemplate ?? null,
        canSell,
      });
      if (offer !== "sell") {
        toast.info(packageNotBoughtMessage(selectedPatient.fullName, offer));
      }
      return;
    }
    if (!state.includeProcedure) dispatch({ type: "TOGGLE_PROCEDURE" });
    dispatch({
      type: "PATCH_PROCEDURE",
      patch: packageSittingPatch(state.procedure.services, bought),
    });
  }, [
    canSell,
    permissionsLoading,
    prefillPackageId,
    saleTemplate,
    selectedPatient,
    snapshot,
    state.includeProcedure,
    state.procedure.services,
  ]);

  const saleOffer =
    prefillPackageId &&
    selectedPatient &&
    snapshot &&
    saleTemplate &&
    saleQuote &&
    packageSaleOffer({
      procedurePackageId: prefillPackageId,
      packages: snapshot.activePackages,
      template: saleTemplate,
      canSell,
    }) === "sell"
      ? {
          packageName: saleTemplate.name,
          payable: saleQuote.payable,
          sittings: saleQuote.sittings,
          onSell: () => setIsSellOpen(true),
        }
      : null;

  /**
   * Sells the package (advise it as a plan, convert it to billing — the
   * clinic's normal sale), then reloads the patient's packages and books this
   * sitting from the new one, as if it had been picked under "From Active
   * Package". The package is billed by the sale; the sitting is not billed
   * again. A refusal is thrown back to the dialog, which shows it.
   */
  const handleSellPackage = useCallback(
    async (form: PackageSaleFormValues) => {
      if (!selectedPatient || !saleTemplate) return;
      const patient = selectedPatient;
      const retainedPlanId =
        salePlanRef.current?.patientId === patient.id
          ? salePlanRef.current.planId
          : null;
      let sale: PackageSaleResult;
      try {
        sale = await sellPackage(
          { createPlan: createAdvisedPlan, convertPlan: convertAdvisedPlan },
          {
            patientId: patient.id,
            template: saleTemplate,
            form,
            existingPlanId: retainedPlanId,
          },
        );
      } catch (error) {
        // The wizard is left exactly as it was; only the advised plan, if one
        // was written before the billing failed, is remembered for the retry.
        if (error instanceof PackageSaleError && error.planId) {
          salePlanRef.current = { patientId: patient.id, planId: error.planId };
        }
        throw error;
      }
      salePlanRef.current = null;
      setIsSellOpen(false);
      toast.success(
        `Invoice ${sale.invoiceNumber ?? ""} generated · ${formatCurrency(
          sale.amountNow,
        )} collected (${form.paymentMode}) — ${saleTemplate.name} sold. This sitting is taken from it.`,
      );
      try {
        const data = await bookingService.getPatientSnapshot(patient.id);
        // The sale selects the new package itself, below.
        packageSeededFor.current = data;
        setSnapshot(data);
        const sold = data.activePackages.find(
          (pkg) => pkg.id === sale.patientPackageId,
        );
        if (!sold) {
          toast.info("Pick the new package under From Active Package.");
          return;
        }
        if (!state.includeProcedure) dispatch({ type: "TOGGLE_PROCEDURE" });
        dispatch({
          type: "PATCH_PROCEDURE",
          patch: packageSittingPatch(state.procedure.services, sold),
        });
      } catch {
        toast.error(
          "The package was sold, but the patient's packages could not be reloaded. Pick it under From Active Package.",
        );
      }
    },
    [
      saleTemplate,
      selectedPatient,
      state.includeProcedure,
      state.procedure.services,
    ],
  );

  // Edit mode: load the booked visit once.
  useEffect(() => {
    if (!editAppointmentId) return;
    let cancelled = false;
    void bookingService
      .getVisitForEdit(editAppointmentId)
      .then((visit) => {
        if (!cancelled) setEditVisit(visit);
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          toast.error(
            error instanceof Error
              ? error.message
              : "Could not load the booking to edit",
          );
        }
      });
    return () => {
      cancelled = true;
    };
  }, [editAppointmentId]);

  /**
   * Puts the booked visit into the panels — on load, and again for "Undo
   * changes". Each panel goes in one patch with its slot, since the reducer
   * clears a chosen slot when the doctor, room or date change on their own.
   */
  const seedFromEditVisit = useCallback(
    (visit: VisitEditState) => {
      const seed = buildEditVisitSeed(visit, (line) =>
        resolveServiceLineColor(
          { name: line.name, procedureCatalogId: line.procedureCatalogId },
          [],
        ),
      );
      dispatch({ type: "RESET", branchId, today });
      didSeedBranch.current = true;
      if (seed.includeProcedure) dispatch({ type: "TOGGLE_PROCEDURE" });
      if (!seed.includeConsult && seed.includeProcedure) {
        dispatch({ type: "TOGGLE_CONSULT" });
      }
      if (seed.consult) {
        dispatch({ type: "PATCH_CONSULT", patch: seed.consult });
      }
      if (seed.procedure) {
        dispatch({ type: "PATCH_PROCEDURE", patch: seed.procedure });
      }
      dispatch({ type: "SET_TIMING_MODE", mode: seed.timingMode });
      setEditSeed(seed);
      setCancelReason("");
    },
    [branchId, today],
  );

  const didSeedEdit = useRef(false);
  useEffect(() => {
    if (!editVisit || didSeedEdit.current) return;
    didSeedEdit.current = true;
    seedFromEditVisit(editVisit);
  }, [editVisit, seedFromEditVisit]);

  /*
   * The clock the slot grids are judged against, ticking each minute: slots
   * are fetched once, and a wizard left open at the desk must still grey out
   * the times that pass while it sits there (see markElapsedReceptionSlots).
   */
  const [slotClock, setSlotClock] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setSlotClock(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  /**
   * The booking's own slots read as free, so its current time can be kept —
   * availability otherwise counts the booking against itself. Only on its own
   * doctor / room and day; the server still refuses a real clash.
   */
  const shownConsultSlots = useMemo(() => {
    const live = markElapsedReceptionSlots(
      consultSlots,
      state.consult.date,
      slotClock,
    );
    return editVisit?.consult &&
      state.consult.doctorId === editVisit.consult.doctorId
      ? freeOwnSlots(
          live,
          {
            date: editVisit.consult.appointmentDate,
            start: editVisit.consult.startTime,
            durationMinutes: editVisit.consult.durationMinutes,
          },
          state.consult,
        )
      : live;
  }, [consultSlots, editVisit, state.consult, slotClock]);
  const shownProcedureSlots = useMemo(() => {
    const live = markElapsedReceptionSlots(
      procedureSlots,
      state.procedure.date,
      slotClock,
    );
    // The booking's own slot is free to itself while the same people hold it.
    return editVisit?.procedure &&
      state.procedure.therapistId === (editVisit.procedure.therapistId ?? "") &&
      state.procedure.consultantId === (editVisit.procedure.consultantId ?? "")
      ? freeOwnSlots(
          live,
          {
            date: editVisit.procedure.scheduledDate,
            start: editVisit.procedure.scheduledTime,
            durationMinutes: editVisit.procedure.durationMinutes,
          },
          state.procedure,
        )
      : live;
  }, [procedureSlots, editVisit, state.procedure, slotClock]);

  // What saving would cancel, so the reason box shows only when it is needed.
  const editDrops = useMemo(
    () =>
      editVisit
        ? droppedHalves(editVisit, {
            consult: state.includeConsult,
            procedure:
              state.includeProcedure || Boolean(editSeed?.lockedProcedure),
          })
        : { consult: false, procedure: false },
    [editVisit, editSeed, state.includeConsult, state.includeProcedure],
  );

  // Consult availability.
  useEffect(() => {
    if (!state.includeConsult) {
      setConsultSlots(null);
      return;
    }
    const { branchId: b, doctorId, date } = state.consult;
    if (!b || !doctorId || !date) {
      setConsultSlots(null);
      return;
    }
    let cancelled = false;
    setIsLoadingConsult(true);
    void appointmentsService
      .getAvailability({
        doctorId,
        branchId: b,
        appointmentDate: date,
        visitType: "OPD",
        // An edit's own consultation does not take its own slot.
        excludeAppointmentId: editAppointmentId ?? undefined,
        // Slots are laid out at the length chosen for this consultation.
        durationMinutes: state.consult.duration,
      })
      .then((availability) => {
        if (!cancelled) setConsultSlots(toReceptionSlots(availability.slots));
      })
      .catch(() => {
        if (!cancelled) setConsultSlots([]);
      })
      .finally(() => {
        if (!cancelled) setIsLoadingConsult(false);
      });
    return () => {
      cancelled = true;
    };
    // Refetch only when the slot-defining fields change (not on consultType etc.).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    state.includeConsult,
    state.consult.branchId,
    state.consult.doctorId,
    state.consult.date,
    state.consult.duration,
  ]);

  /*
   * Same patient, same doctor, same day: look for a booking that already exists
   * before reception adds another. A warning, not a refusal — a second visit on
   * one day can be genuine — but it has to be said while it can still change the
   * booking, not discovered on the calendar afterwards.
   */
  const sameDayKey =
    state.includeConsult &&
    selectedPatient?.id &&
    state.consult.doctorId &&
    state.consult.date
      ? `${selectedPatient.id}|${state.consult.doctorId}|${state.consult.date}`
      : null;

  useEffect(() => {
    if (!sameDayKey) return;
    const [patientId, doctorId, date] = sameDayKey.split("|");
    let cancelled = false;
    void lookupSameDayDoctorBookings({ patientId, doctorId, date })
      .then((bookings) => {
        if (!cancelled) setSameDayLookup({ key: sameDayKey, bookings });
      })
      .catch(() => {
        // A failed lookup must not block booking; it just cannot warn.
        if (!cancelled) setSameDayLookup({ key: sameDayKey, bookings: [] });
      });
    return () => {
      cancelled = true;
    };
  }, [sameDayKey]);

  // The booking being edited is not a duplicate of itself.
  const sameDayBookings = (
    sameDayKey && sameDayLookup?.key === sameDayKey ? sameDayLookup.bookings : []
  ).filter((booking) => booking.id !== editAppointmentId);
  const sameDayWarning =
    selectedPatient && sameDayBookings.length > 0
      ? describeSameDayDoctorBookings({
          count: sameDayBookings.length,
          patientName: selectedPatient.fullName,
          doctorName:
            doctors.find((doctor) => doctor.id === state.consult.doctorId)
              ?.fullName ?? "this doctor",
          dateLabel: formatDateShort(state.consult.date),
          times: sameDayBookings.map((booking) =>
            formatTimeLabel(booking.startTime),
          ),
        })
      : null;

  // Procedure availability.
  useEffect(() => {
    if (!state.includeProcedure) {
      setProcedureSlots(null);
      return;
    }
    const {
      branchId: b,
      consultantId,
      therapistId,
      date,
      duration,
    } = state.procedure;
    // An Aesthetic Consultation's slots come from its consultant (and its
    // optional therapist); any other sitting's from its therapist.
    const staffId = procedureIsConsultation ? consultantId : therapistId;
    if (!b || !staffId || !date) {
      setProcedureSlots(null);
      setTherapistWithoutTimings(false);
      return;
    }
    let cancelled = false;
    setIsLoadingProcedure(true);
    void procedureRoomsService
      .getStaffAvailability({
        staffId,
        role: procedureIsConsultation ? "consultant" : "therapist",
        therapistId:
          procedureIsConsultation && therapistId ? therapistId : undefined,
        date,
        durationMinutes: duration,
        branchId: b,
        // An edit's own sitting and its own consultation do not make its
        // people busy.
        excludeScheduledCaseId: editVisit?.procedure?.scheduledCaseId,
        excludeAppointmentId: editAppointmentId ?? undefined,
      })
      .then((availability) => {
        if (cancelled) return;
        setProcedureSlots(toReceptionSlots(availability.slots));
        setTherapistWithoutTimings(!availability.staffHasTimings);
      })
      .catch(() => {
        if (!cancelled) setProcedureSlots([]);
      })
      .finally(() => {
        if (!cancelled) setIsLoadingProcedure(false);
      });
    return () => {
      cancelled = true;
    };
    // Refetch only when the slot-defining fields change (not on source/package).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    state.includeProcedure,
    state.procedure.branchId,
    state.procedure.consultantId,
    state.procedure.therapistId,
    procedureIsConsultation,
    state.procedure.date,
    state.procedure.duration,
    editVisit?.procedure?.scheduledCaseId,
    editAppointmentId,
  ]);

  /**
   * "Start over" returns to the state the caller arrived in, not to a blank
   * wizard — it undoes the booking being built, not the context it started
   * from. So the slot is re-applied, and a patient the caller supplied is
   * reloaded; only a patient reception searched for by hand is cleared.
   */
  const handleReset = useCallback(() => {
    if (editVisit) {
      // In an edit, "start over" means back to the booking as it is saved.
      seedFromEditVisit(editVisit);
      setVisitResult(null);
      return;
    }
    dispatch({ type: "RESET", branchId, today });
    didSeedBranch.current = Boolean(branchId);
    applyPrefill();
    setSnapshot(null);
    setResults([]);
    setVisitResult(null);
    if (prefill?.patient) {
      void loadPatient(prefill.patient);
      return;
    }
    setSelectedPatient(null);
    setQuery("");
  }, [
    applyPrefill,
    branchId,
    editVisit,
    loadPatient,
    prefill?.patient,
    seedFromEditVisit,
    today,
  ]);

  const servicePickerOptions = useMemo(
    () =>
      buildServicePickerOptions({
        consultationServices,
        procedures: catalog,
        // Whichever panel opened the picker is booking into its own branch;
        // they are the same branch in the overwhelmingly common case, and the
        // consult branch is the one reception starts from.
        branchId: state.consult.branchId || state.procedure.branchId || null,
      }),
    [
      catalog,
      consultationServices,
      state.consult.branchId,
      state.procedure.branchId,
    ],
  );

  /** Adds a service to whichever panel opened the picker. */
  const addServiceToPanel = useCallback(
    (option: ServicePickerOption) => {
      if (!servicePickerTarget) {
        return;
      }

      const draft: BookingServiceDraft = {
        // The same service may legitimately be added twice, so the key belongs
        // to the line rather than to the service.
        key: `${option.kind}-${option.id}-${serviceKeySeq.current++}`,
        kind: option.kind,
        id: option.id,
        name: option.name,
        price: option.price,
        color: option.color,
        systemKey:
          option.kind === "procedure"
            ? (catalog.find((item) => item.id === option.id)?.systemKey ??
              null)
            : null,
      };
      const panel =
        servicePickerTarget === "consult" ? state.consult : state.procedure;
      const services = [...panel.services, draft];

      if (servicePickerTarget === "consult") {
        dispatch({ type: "PATCH_CONSULT", patch: { services } });
        return;
      }

      // The procedure master picker is gone: on the procedure panel the first
      // procedure line added here *is* the session's procedure, so it has to
      // carry the settings that picker used to apply — the catalogue's own
      // duration, and a performer who is actually allowed to do it. A second
      // procedure line is a billable extra and changes neither.
      const isSessionProcedure =
        option.kind === "procedure" && !selectedProcedureId(panel);
      if (!isSessionProcedure) {
        dispatch({ type: "PATCH_PROCEDURE", patch: { services } });
        return;
      }

      const proc = catalog.find((item) => item.id === option.id);
      // An Aesthetic Consultation is booked with a consultant: the default
      // performer when they are one, the one already picked otherwise; its
      // therapist is optional and starts empty.
      if (proc?.systemKey === AESTHETIC_CONSULTATION_SYSTEM_KEY) {
        const consultantId =
          consultants.find((item) => item.id === proc.defaultPerformerId)
            ?.id ??
          (consultants.some((item) => item.id === panel.consultantId)
            ? panel.consultantId
            : "");
        dispatch({
          type: "PATCH_PROCEDURE",
          patch: {
            services,
            duration: proc.estimatedDurationMinutes ?? panel.duration,
            consultantId,
            therapistId: "",
            therapistFeeType: "",
          },
        });
        return;
      }
      // A therapist already chosen only stands if the procedure allows them;
      // otherwise the procedure's own default performer takes over, and failing
      // that the field clears rather than keeping someone who may not do it.
      const allowed = proc
        ? filterEligiblePerformers(therapists, proc.eligibleStaffIds)
        : therapists;
      const therapistId =
        panel.therapistId && allowed.some((t) => t.id === panel.therapistId)
          ? panel.therapistId
          : (resolveDefaultPerformer(allowed, proc?.defaultPerformerId) ?? "");

      dispatch({
        type: "PATCH_PROCEDURE",
        patch: {
          services,
          duration: proc?.estimatedDurationMinutes ?? panel.duration,
          therapistId,
          // A fee type belongs to the therapist it was picked for.
          therapistFeeType:
            therapistId === panel.therapistId ? panel.therapistFeeType : "",
        },
      });
    },
    [
      catalog,
      consultants,
      servicePickerTarget,
      state.consult,
      state.procedure,
      therapists,
    ],
  );

  const handlePickService = useCallback(
    (value: string) => {
      const [kind, id] = value.split(":");
      const option = servicePickerOptions.find(
        (item) => item.kind === kind && item.id === id,
      );
      if (option) {
        addServiceToPanel(option);
      }
    },
    [addServiceToPanel, servicePickerOptions],
  );

  const handleBook = useCallback(async () => {
    if (!selectedPatient || !validation.canReview) {
      // The button stays clickable so pressing it early says what is missing.
      const blockers = getBookingBlockers(
        state,
        validation,
        Boolean(selectedPatient),
      );
      toast.error("Complete these to continue", {
        description: (
          <ul className="list-disc space-y-0.5 pl-4">
            {(blockers.length
              ? blockers
              : ["every selected appointment"]
            ).map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        ),
      });
      return;
    }
    const payload: ReceptionVisitPayload = {
      patientId: selectedPatient.id,
      timingMode: derived.sameDay ? state.timingMode : "independent",
      gapOverride: state.gapOverride,
      sendConfirmation: false,
    };
    if (state.includeConsult) {
      const doctor = doctors.find((d) => d.id === state.consult.doctorId);
      const departmentId =
        state.consult.departmentId || doctor?.departmentId || "";
      if (!departmentId) {
        toast.error("The selected doctor has no department configured");
        return;
      }
      payload.consult = {
        doctorId: state.consult.doctorId,
        departmentId,
        branchId: state.consult.branchId,
        appointmentDate: state.consult.date,
        startTime: state.consult.selectedTime,
        durationMinutes: state.consult.duration,
        visitType: "OPD",
        consultType: state.consult.consultType || undefined,
        services: toVisitServiceLines(state.consult.services),
      };
    }
    if (state.includeProcedure) {
      payload.procedure = {
        kind: state.procedure.source === "new" ? "catalog" : "package-sitting",
        branchId: state.procedure.branchId,
        // Booked against people (02-11-2026): an Aesthetic Consultation's
        // consultant, with its therapist optional; any other sitting's
        // therapist. No room is sent.
        therapistId: state.procedure.therapistId || undefined,
        consultantId: procedureIsConsultation
          ? state.procedure.consultantId || undefined
          : undefined,
        // Priced by the API from the therapist's own fee types.
        therapistFeeType: state.procedure.therapistFeeType || undefined,
        // A package sitting names its procedure too: the API can only work it
        // out from a package template, and a package without one would fail.
        procedureId:
          (state.procedure.source === "new"
            ? selectedProcedureId(state.procedure)
            : packageSittingProcedureId(state.procedure)) || undefined,
        patientPackageId:
          state.procedure.source === "package"
            ? state.procedure.packageId
            : undefined,
        scheduledDate: state.procedure.date,
        scheduledTime: state.procedure.selectedTime,
        durationMinutes: state.procedure.duration,
        // Everything except the line that *is* the procedure — the API prices
        // that one from the catalogue itself.
        services: toVisitServiceLines(procedureExtraServices(state.procedure)),
      };
    }
    if (editAppointmentId) {
      // A package sitting is kept exactly as booked: it is changed on the
      // procedure calendar, where its package can be handled.
      if (!payload.procedure && editSeed?.lockedProcedure) {
        payload.procedure = editSeed.lockedProcedure;
      }
      if ((editDrops.consult || editDrops.procedure) && !cancelReason.trim()) {
        toast.error(
          `Give a reason for removing the ${
            editDrops.consult ? "consultation" : "procedure"
          } from this visit`,
        );
        return;
      }
    }
    setIsBooking(true);
    try {
      const result = editAppointmentId
        ? await bookingService.updateVisit(editAppointmentId, {
            ...payload,
            ...(cancelReason.trim()
              ? { cancelReason: cancelReason.trim() }
              : {}),
          })
        : await bookingService.createVisit(payload);
      setVisitResult(result);
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : editAppointmentId
            ? "Failed to update the booking"
            : "Failed to book the visit",
      );
    } finally {
      setIsBooking(false);
    }
  }, [
    selectedPatient,
    validation,
    derived,
    state,
    doctors,
    procedureIsConsultation,
    editAppointmentId,
    editSeed,
    editDrops,
    cancelReason,
  ]);

  const handleSend = useCallback(async () => {
    if (!visitResult) return;
    // Kept before the state resets below, so the host still gets the visit it
    // just booked.
    const booked = visitResult;
    setIsSending(true);
    try {
      await bookingService.confirmVisit(booked.visitId);
      toast.success(`Confirmation sent — ${booked.reference}`);
      setVisitResult(null);
      handleReset();
      // The host (the OPD calendar) closes the dialog and refreshes the grid.
      onBooked?.(booked);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to send confirmation",
      );
    } finally {
      setIsSending(false);
    }
  }, [visitResult, handleReset, onBooked]);

  /**
   * Dismissing the confirmation preview without sending it.
   *
   * The visit is already booked by the time this dialog is on screen — the
   * preview is about the WhatsApp message, not about the booking. So closing it
   * has to finish the flow exactly as sending does, and only the message
   * differs.
   *
   * It did not. `onClose` cleared the preview and nothing else, so a booking
   * made and then closed rather than confirmed never reached the host: the
   * calendar behind stayed on its stale grid and the new appointment was
   * invisible until someone reloaded the page. The booking was real the whole
   * time, which is the worst version of that bug.
   */
  const handleDismissConfirmation = useCallback(() => {
    const booked = visitResult;
    setVisitResult(null);
    handleReset();
    if (booked) {
      onBooked?.(booked);
    }
  }, [visitResult, handleReset, onBooked]);

  const activePackages = snapshot?.activePackages ?? [];

  return (
    <>
      <div
        className={cn(
          fontVariableClass,
          POPPINS_SCOPE,
          "min-h-0 flex-1 overflow-y-auto bg-reception-canvas px-4 py-4",
        )}
      >
        <div className="space-y-4">
          <WizardHeader
            branchName={activeBranch?.name ?? "All locations"}
            onClose={onClose}
            isEditing={isEditing}
            reference={editVisit?.reference ?? null}
          />

          {/* STEP 1 — Select patient */}
          <StepCard
            n={1}
            title="Select Patient"
            hint="Search by name / phone / UHID"
          >
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative min-w-[240px] flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  className="pl-9"
                  placeholder="e.g. Meera / 98110xxxxx / TW-2024-0187"
                  aria-label="Search patient by name, phone or UHID"
                  // The patient of a booking does not change in an edit —
                  // that is cancel and book again.
                  disabled={isEditing}
                  {...patientKeyboard.comboboxProps}
                  onKeyDown={patientKeyboard.onKeyDown}
                  value={query}
                  onChange={(event) => {
                    setQuery(event.target.value);
                    setIsResultListDismissed(false);
                    if (selectedPatient) {
                      setSelectedPatient(null);
                      setSnapshot(null);
                    }
                  }}
                />
                {isSearching ? (
                  <Loader2 className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-muted-foreground" />
                ) : null}
              </div>
              {isEditing || !canCreatePatient ? null : (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setIsAddPatientOpen(true)}
                >
                  <UserPlus className="mr-2 h-4 w-4" />
                  Add Patient
                </Button>
              )}
            </div>

            {isResultListOpen ? (
              <ul
                id={patientListboxId}
                role="listbox"
                aria-label="Matching patients"
                className="mt-2 divide-y divide-border rounded-md border border-border"
              >
                {results.map((patient, index) => (
                  <li key={patient.id} role="presentation">
                    <button
                      type="button"
                      id={patientKeyboard.optionId(index)}
                      role="option"
                      aria-selected={index === patientKeyboard.activeIndex}
                      // Focus stays in the search field; the highlight is
                      // announced through aria-activedescendant instead.
                      tabIndex={-1}
                      onMouseMove={() => patientKeyboard.setActiveIndex(index)}
                      onClick={() => pickPatient(patient)}
                      className={cn(
                        "flex w-full items-center justify-between px-3 py-2 text-left hover:bg-accent",
                        index === patientKeyboard.activeIndex && "bg-accent",
                      )}
                    >
                      <span className="text-sm text-foreground">
                        {patient.fullName}
                      </span>
                      <span className="text-xs text-muted-foreground">
                        {patient.patientNumber}
                        {patient.phone ? ` · ${patient.phone}` : ""}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}

            {/*
              * Driven by the settled search, not by the one in flight, so this
              * row does not unmount on every keystroke and take the dialog's
              * height with it. It carries no button of its own: "Add Patient"
              * sits above and is always there, and a second control opening the
              * very same dialog only made reception choose between two
              * identical doors — "Add this patient" also implied it would carry
              * the typed name across, which it never did.
              */}
            {!selectedPatient &&
            results.length === 0 &&
            settledQuery.length >= 2 ? (
              <div className="mt-2 rounded-md border border-dashed border-border px-3 py-2.5">
                <span className="text-xs text-muted-foreground">
                  No patient found for “{settledQuery}”.
                  {canCreatePatient
                    ? " Use Add Patient above to create one."
                    : null}
                </span>
              </div>
            ) : null}

            {selectedPatient ? (
              <PatientSnapshotPanel
                patientName={selectedPatient.fullName}
                patientNumber={selectedPatient.patientNumber}
                snapshot={snapshot}
                isLoading={isLoadingSnapshot}
              />
            ) : (
              <p className="mt-3 text-xs text-muted-foreground">
                Reception starts here — the patient snapshot loads before any
                slot is offered.
              </p>
            )}
          </StepCard>

          {/* STEP 2 — Select appointments */}
          <StepCard
            n={2}
            title="Select Appointments"
            hint="Tick one or both — each is booked on its own availability"
          >
            {!selectedPatient ? (
              <p className="text-xs text-muted-foreground">
                Load a patient first.
              </p>
            ) : (
              <div className="flex flex-wrap gap-3">
                <ApptTypeCard
                  active={state.includeConsult}
                  accent="consult"
                  icon={<Stethoscope className="h-4 w-4" />}
                  title="Consultation"
                  description="Doctor consult — booked against the doctor's own calendar."
                  onToggle={() => dispatch({ type: "TOGGLE_CONSULT" })}
                />
                <ApptTypeCard
                  active={state.includeProcedure}
                  accent="procedure"
                  disabled={!procedureBackendAvailable}
                  icon={<Sparkles className="h-4 w-4" />}
                  title="Procedure / Package Session"
                  description={
                    procedureBackendAvailable
                      ? "Booked against the therapist's (or consultant's) availability at the chosen location."
                      : "Procedure booking is not enabled for this workspace yet."
                  }
                  onToggle={() => dispatch({ type: "TOGGLE_PROCEDURE" })}
                />
              </div>
            )}
          </StepCard>

          {/* STEP 3 — Pick slots */}
          {selectedPatient &&
          (state.includeConsult || state.includeProcedure) ? (
            <StepCard
              n={3}
              title="Pick Slots — Individual Availability"
              hint="Grey = booked • Amber = too close to consult"
            >
              {derived.sameDay ? (
                <SameDayBanner
                  date={state.consult.date}
                  timingMode={state.timingMode}
                  onModeChange={(mode) =>
                    dispatch({ type: "SET_TIMING_MODE", mode })
                  }
                />
              ) : null}

              {sameDayWarning ? (
                <div
                  role="status"
                  className={cn(
                    "mb-4 flex items-start gap-2 rounded-lg border px-3.5 py-2.5 text-xs",
                    statusToneGround("warning"),
                    statusToneText("warning"),
                  )}
                >
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>
                    <b>Possible duplicate booking.</b> {sameDayWarning} Check
                    before booking another.
                  </span>
                </div>
              ) : null}

              <div className="grid gap-4 lg:grid-cols-2">
                {state.includeConsult ? (
                  <ConsultPanel
                    state={state}
                    branchOptions={branchOptions}
                    doctors={doctors}
                    slots={shownConsultSlots}
                    isLoading={isLoadingConsult}
                    derived={derived}
                    dispatch={dispatch}
                    onAddService={() => setServicePickerTarget("consult")}
                  />
                ) : null}
                {state.includeProcedure ? (
                  <ProcedurePanel
                    state={state}
                    branchOptions={branchOptions}
                    therapists={therapists}
                    consultants={consultants}
                    catalog={catalog}
                    packages={activePackages}
                    slots={shownProcedureSlots}
                    isLoading={isLoadingProcedure}
                    therapistWithoutTimings={therapistWithoutTimings}
                    derived={derived}
                    dispatch={dispatch}
                    onAddService={() => setServicePickerTarget("procedure")}
                    saleOffer={saleOffer}
                  />
                ) : null}
              </div>

              <Legend />

              {validation.missing.length > 0 ? (
                <div className="mt-3 flex items-center gap-2 rounded-md border border-chip-conflict/40 bg-chip-conflict/10 px-3 py-2 text-xs text-chip-conflict">
                  <AlertTriangle className="h-3.5 w-3.5" />
                  {validation.missing.join(" and ")} slot still needed — tap a
                  chip or a ⚡ quick pick.
                </div>
              ) : null}
            </StepCard>
          ) : null}

          {/* STEP 4 — Review */}
          {selectedPatient ? (
            <StepCard
              n={4}
              title={
                isEditing
                  ? "Review Changes & Send Confirmation"
                  : "Review & Send Confirmation"
              }
            >
              <ReviewGrid
                state={state}
                doctors={doctors}
                therapists={therapists}
                consultants={consultants}
                catalog={catalog}
                packages={activePackages}
              />
              {editSeed?.lockedProcedure ? (
                <p className="mt-3 text-xs text-muted-foreground">
                  The package sitting on this visit stays as booked. Change it
                  from the procedure calendar, where its package is handled.
                </p>
              ) : null}
              {editDrops.consult || editDrops.procedure ? (
                <div className="mt-3 space-y-1">
                  <label
                    htmlFor="edit-cancel-reason"
                    className={cn("text-xs font-medium", statusToneText("warning"))}
                  >
                    {editDrops.consult && editDrops.procedure
                      ? "Saving cancels the consultation and the procedure. Reason"
                      : editDrops.consult
                        ? "Saving cancels the booked consultation. Reason"
                        : "Saving cancels the booked procedure. Reason"}
                  </label>
                  <Input
                    id="edit-cancel-reason"
                    value={cancelReason}
                    onChange={(event) => setCancelReason(event.target.value)}
                    placeholder="e.g. Patient asked to skip the procedure today"
                    maxLength={500}
                  />
                </div>
              ) : null}
            </StepCard>
          ) : null}
        </div>
      </div>

      {/* Dialog footer */}
      {selectedPatient ? (
        <div
          className={cn(
            fontVariableClass,
            POPPINS_SCOPE,
            "flex shrink-0 items-center justify-end gap-3 border-t border-border bg-card px-6 py-3",
          )}
        >
          <span
            className={cn(
              "mr-auto text-xs",
              sameDayWarning && validation.canReview
                ? statusToneText("warning")
                : "text-muted-foreground",
            )}
          >
            {/* Said again beside the button that books, since the banner can
                be scrolled out of sight by the time reception gets here. */}
            {validation.canReview && sameDayWarning
              ? "Ready to confirm — this patient is already booked with this doctor that day"
              : validation.canReview
              ? "Ready to confirm"
              : validation.missing.length > 0
                ? `Still needed: ${validation.missing.join(", ")}`
                : "Complete every selected appointment to continue"}
          </span>
          <Button type="button" variant="outline" onClick={handleReset}>
            {isEditing ? "Undo changes" : "Start over"}
          </Button>
          <Button
            type="button"
            onClick={() => void handleBook()}
            disabled={isBooking}
          >
            {isBooking ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : null}
            {isEditing ? "Save changes →" : "Review & Send Confirmation →"}
          </Button>
        </div>
      ) : null}

      <QuickAddPatientDialog
        open={isAddPatientOpen}
        onOpenChange={setIsAddPatientOpen}
        defaultName={splitPatientSearchQuery(query).name}
        defaultPhone={splitPatientSearchQuery(query).phone}
        onCreated={(patient) => void loadPatient(patient)}
        fontVariableClass={fontVariableClass}
      />

      {saleTemplate && saleQuote && selectedPatient ? (
        <SellPackageDialog
          open={isSellOpen}
          onOpenChange={setIsSellOpen}
          packageName={saleTemplate.name}
          patientName={selectedPatient.fullName}
          quote={saleQuote}
          onSell={handleSellPackage}
          fontVariableClass={fontVariableClass}
        />
      ) : null}

      <WhatsAppPreviewDialog
        result={visitResult}
        isSending={isSending}
        onClose={handleDismissConfirmation}
        onSend={() => void handleSend()}
        fontVariableClass={fontVariableClass}
      />

      {/* One picker, whichever panel asked for it — and the Services master's
          own create form is inside it, so a service that does not exist yet
          does not send reception away mid-booking. */}
      <ServicePickerSheet
        open={servicePickerTarget !== null}
        onOpenChange={(open) => {
          if (!open) {
            setServicePickerTarget(null);
          }
        }}
        services={servicePickerOptions}
        // A package sitting is booked by the Procedure panel itself and is
        // already paid for, so it is not something to charge again here.
        packages={[]}
        isAdding={false}
        onSelect={handlePickService}
        allowedKinds={allowedServiceKinds}
        onCreated={(saved) => {
          // Added from what was just saved rather than by looking it up: the
          // reload is in flight, so the picker's list does not have it yet.
          // Whichever list it belongs to is re-read — a new procedure used to
          // stay missing from the picker until the page was reloaded.
          if (saved.kind === "consultation") {
            void loadConsultationServices();
          } else {
            setCatalogReloadKey((key) => key + 1);
          }

          addServiceToPanel({
            kind: saved.kind === "consultation" ? "service" : "procedure",
            id: saved.id,
            name: saved.name,
            subtitle:
              saved.kind === "consultation" ? "Consultation" : "Procedure",
            price: saved.price,
            color: resolveServiceColor(null, saved.id),
          });
        }}
      />
    </>
  );
}

// ---------------------------------------------------------------------------
// Presentational pieces
// ---------------------------------------------------------------------------

function WizardHeader({
  branchName,
  onClose,
  isEditing = false,
  reference = null,
}: {
  branchName: string;
  onClose?: () => void;
  isEditing?: boolean;
  reference?: string | null;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[linear-gradient(135deg,var(--procedure),var(--consult))] px-6 py-4 text-white">
      <div>
        <h1 className="text-lg font-semibold tracking-tight">
          {isEditing ? "Edit Booking" : "Appointment Booking"}
          {isEditing && reference ? (
            <span className="ml-2 text-sm font-normal text-white/85">
              {reference}
            </span>
          ) : null}
        </h1>
        <p className="text-xs font-light text-white/85">
          {isEditing
            ? "Change the consultation and/or procedure • one updated confirmation"
            : "Independent consult & procedure slots • one confirmation"}
        </p>
      </div>
      <div className="flex items-center gap-2">
        <span className="rounded-full border border-white/40 bg-white/15 px-3 py-1 text-xs">
          👤 Reception — {branchName}
        </span>
        {/* In the band rather than floating over it, and in the band's own
            palette — the same treatment as the chip beside it, so it reads as
            part of the header instead of a dark smudge on the gradient. */}
        {onClose ? (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            title="Close"
            className="flex size-8 items-center justify-center rounded-full border border-white/40 bg-white/15 text-white transition-colors hover:bg-white/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
          >
            <X className="h-4 w-4" />
          </button>
        ) : null}
      </div>
    </div>
  );
}

function StepCard({
  n,
  title,
  hint,
  children,
}: {
  n: number;
  title: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="overflow-hidden rounded-xl border border-border bg-card shadow-sm">
      <div className="flex items-center gap-2.5 border-b border-border bg-card/60 px-4 py-3">
        <span className="flex h-6 w-6 items-center justify-center rounded-full bg-primary text-xs font-semibold text-primary-foreground">
          {n}
        </span>
        <h2 className="text-sm font-semibold text-foreground">{title}</h2>
        {hint ? (
          <span className="ml-auto text-[0.6875rem] font-light text-muted-foreground">
            {hint}
          </span>
        ) : null}
      </div>
      <div className="px-4 py-4">{children}</div>
    </section>
  );
}

function ApptTypeCard({
  active,
  accent,
  icon,
  title,
  description,
  disabled,
  onToggle,
}: {
  active: boolean;
  accent: "consult" | "procedure";
  icon: React.ReactNode;
  title: string;
  description: string;
  disabled?: boolean;
  onToggle: () => void;
}) {
  const activeBorder =
    accent === "consult"
      ? "border-consult bg-consult-soft"
      : "border-procedure bg-procedure-soft";
  return (
    <label
      className={cn(
        "flex min-w-[240px] flex-1 cursor-pointer items-start gap-3 rounded-xl border-2 px-4 py-3.5 transition-colors",
        disabled
          ? "cursor-not-allowed border-border opacity-60"
          : active
            ? activeBorder
            : "border-border bg-card hover:bg-accent",
      )}
    >
      <Checkbox
        checked={active}
        disabled={disabled}
        onCheckedChange={() => onToggle()}
        className="mt-0.5"
      />
      <div>
        <div
          className={cn(
            "flex items-center gap-1.5 text-sm font-semibold",
            accent === "consult" ? "text-consult" : "text-procedure",
          )}
        >
          {icon}
          {title}
        </div>
        <p className="mt-1 text-[0.6875rem] leading-relaxed text-muted-foreground">
          {description}
        </p>
      </div>
    </label>
  );
}

function SameDayBanner({
  date,
  timingMode,
  onModeChange,
}: {
  date: string;
  timingMode: TimingMode;
  onModeChange: (mode: TimingMode) => void;
}) {
  return (
    <div className="mb-4 flex flex-wrap items-center gap-3 rounded-lg border border-consult/30 bg-consult-soft px-3.5 py-2.5 text-xs">
      <span className="flex items-center gap-1.5">
        <Link2 className="h-3.5 w-3.5 text-consult" />
        Both appointments fall on the <b>
          same day ({formatDateShort(date)})
        </b>{" "}
        — same-visit flow:
      </span>
      <Select
        value={timingMode}
        onValueChange={(v) => onModeChange(v as TimingMode)}
      >
        <SelectTrigger size="sm" className="w-auto min-w-[220px]">
          <SelectValue />
        </SelectTrigger>
        <SelectContent hideSearch className={POPPINS_SCOPE}>
          <SelectItem value="sequential">
            Sequential — consult first, then procedure
          </SelectItem>
          <SelectItem value="parallel">
            Parallel — prep may overlap consult
          </SelectItem>
        </SelectContent>
      </Select>
    </div>
  );
}

function Field({
  label,
  children,
  className,
}: {
  label: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex-1", className)}>
      <label className="mb-1 block text-[0.6875rem] font-semibold uppercase tracking-wide text-muted-foreground">
        {label}
      </label>
      {children}
    </div>
  );
}

function BranchSelect({
  value,
  options,
  onChange,
}: {
  value: string;
  options: BranchOption[];
  onChange: (id: string) => void;
}) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger className="w-full">
        <SelectValue placeholder="Select location" />
      </SelectTrigger>
      <SelectContent hideSearch className={POPPINS_SCOPE}>
        {options.map((option) => (
          <SelectItem key={option.id} value={option.id}>
            {option.name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function DurationSelect({
  value,
  options,
  onChange,
}: {
  value: number;
  options: number[];
  onChange: (value: number) => void;
}) {
  return (
    <Select value={String(value)} onValueChange={(v) => onChange(Number(v))}>
      <SelectTrigger className="w-full">
        <SelectValue />
      </SelectTrigger>
      <SelectContent hideSearch className={POPPINS_SCOPE}>
        {options.map((option) => (
          <SelectItem key={option} value={String(option)}>
            {option} min
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/**
 * The services chosen for one half of the visit.
 *
 * Sits on the panel it belongs to rather than once for the whole booking,
 * because "what does this patient need" is answered separately for the
 * consultation and for the procedure session — and the two are charged and
 * carried out by different people.
 */
function PanelServices({
  services,
  onAdd,
  onRemove,
  hint,
}: {
  services: BookingServiceDraft[];
  onAdd: () => void;
  onRemove: (key: string) => void;
  /** Says which of these lines is the procedure being booked, or asks for one. */
  hint?: string | null;
}) {
  return (
    <Field label="Services">
      <div className="flex flex-wrap items-center gap-1.5">
        {services.map((service) => (
          <span
            key={service.key}
            className="flex items-center gap-1.5 rounded-md border px-2 py-1 text-xs"
            style={serviceChipStyle(service.color)}
          >
            {service.name}
            {/* A pre-paid line says so instead of showing ₹0, and carries no
                remove button: it is there because the package is, and it goes
                when the package does. */}
            <span className="opacity-70">
              {service.prepaid ? "Pre-paid" : formatCurrency(service.price)}
            </span>
            {service.prepaid ? null : (
              <button
                type="button"
                onClick={() => onRemove(service.key)}
                aria-label={`Remove ${service.name}`}
                title={`Remove ${service.name}`}
                className="opacity-60 hover:opacity-100"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </span>
        ))}
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-7 text-xs"
          onClick={onAdd}
        >
          <Plus className="mr-1 h-3 w-3" />
          Add Service
        </Button>
        {services.some((service) => !service.prepaid) ? (
          <span className="text-xs text-muted-foreground">
            {formatCurrency(sumBookingServices(services))}
          </span>
        ) : null}
      </div>
      {hint ? (
        <p className="mt-1.5 text-[0.6875rem] text-muted-foreground">{hint}</p>
      ) : null}
    </Field>
  );
}

function ConsultPanel({
  state,
  branchOptions,
  doctors,
  slots,
  isLoading,
  derived,
  dispatch,
  onAddService,
}: {
  state: ReceptionBookingState;
  branchOptions: BranchOption[];
  doctors: BookingProvider[];
  slots: ReceptionSlot[] | null;
  isLoading: boolean;
  derived: Derived;
  dispatch: Dispatch;
  onAddService: () => void;
}) {
  const panel = state.consult;
  const branchDoctors = doctors.filter(
    (d) => !d.branchId || d.branchId === panel.branchId,
  );
  const selectedDoctor = doctors.find((d) => d.id === panel.doctorId);
  const consultTypes = consultTypeOptions(selectedDoctor, panel.consultType);
  return (
    <div className="overflow-hidden rounded-xl border border-border bg-card">
      <div className="flex items-center gap-2 bg-consult px-4 py-2.5 text-sm font-semibold text-consult-foreground">
        <Stethoscope className="h-4 w-4" /> Consultation
        {derived.sameDay ? (
          <span className="ml-auto rounded-lg bg-white/20 px-2.5 py-0.5 text-[0.625rem] font-medium">
            SAME-DAY LINKED
          </span>
        ) : null}
      </div>
      <div className="space-y-3 px-4 py-4">
        <div className="flex gap-2.5">
          <Field label="Location">
            <BranchSelect
              value={panel.branchId}
              options={branchOptions}
              onChange={(id) =>
                dispatch({ type: "PATCH_CONSULT", patch: { branchId: id } })
              }
            />
          </Field>
          <Field label="Date">
            <Input
              type="date"
              min={getTodayIsoDate()}
              value={panel.date}
              onChange={(event) =>
                dispatch({
                  type: "PATCH_CONSULT",
                  patch: { date: event.target.value },
                })
              }
            />
          </Field>
        </div>
        <div className="flex gap-2.5">
          <Field label="Doctor">
            <Select
              value={panel.doctorId}
              onValueChange={(id) => {
                const doctor = doctors.find((d) => d.id === id);
                dispatch({
                  type: "PATCH_CONSULT",
                  patch: (() => {
                    const consultType = consultTypeForDoctor(
                      doctor,
                      panel.consultType,
                    );
                    return {
                      doctorId: id,
                      departmentId: doctor?.departmentId ?? "",
                      consultType,
                      // The consultation's own length, as the doctor set it.
                      duration:
                        consultDurationFor(doctor, consultType) ??
                        panel.duration,
                    };
                  })(),
                });
              }}
            >
              <SelectTrigger className="w-full">
                <SelectValue placeholder="Select doctor" />
              </SelectTrigger>
              <SelectContent
                searchPlaceholder="Search doctor..."
                className={POPPINS_SCOPE}
              >
                {branchDoctors.map((doctor) => (
                  <SelectItem
                    key={doctor.id}
                    value={doctor.id}
                    searchText={`${doctor.fullName} ${doctor.specialization ?? ""}`}
                  >
                    {doctor.fullName}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field label="Duration" className="max-w-[110px]">
            <DurationSelect
              value={panel.duration}
              options={consultDurationOptions(
                CONSULT_DURATIONS,
                consultDurationFor(selectedDoctor, panel.consultType),
              )}
              onChange={(duration) =>
                dispatch({ type: "PATCH_CONSULT", patch: { duration } })
              }
            />
          </Field>
        </div>
        <Field label="Consult Type">
          <Select
            value={panel.consultType || DEFAULT_CONSULT_TYPE}
            onValueChange={(consultType) =>
              dispatch({
                type: "PATCH_CONSULT",
                patch: {
                  consultType,
                  duration:
                    consultDurationFor(selectedDoctor, consultType) ??
                    panel.duration,
                },
              })
            }
          >
            <SelectTrigger className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent hideSearch className={POPPINS_SCOPE}>
              {consultTypes.map((type) => (
                <SelectItem key={type} value={type}>
                  {type}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>

        <PanelServices
          services={panel.services}
          onAdd={onAddService}
          onRemove={(key) =>
            dispatch({
              type: "PATCH_CONSULT",
              patch: {
                services: panel.services.filter(
                  (service) => service.key !== key,
                ),
              },
            })
          }
        />

        <SlotChipGrid
          slots={slots}
          isLoading={isLoading}
          accent="consult"
          panel="consult"
          selectedTime={panel.selectedTime}
          otherStart={derived.procStart}
          otherEnd={derived.procEnd}
          duration={panel.duration}
          sameDay={derived.sameDay}
          timingMode={state.timingMode}
          gapOverride={state.gapOverride}
          emptyLabel={
            !panel.doctorId
              ? "Select a doctor to see slots"
              : "No slots available"
          }
          onSelect={(time) =>
            dispatch({ type: "PATCH_CONSULT", patch: { selectedTime: time } })
          }
        />
      </div>
    </div>
  );
}

function ProcedurePanel({
  state,
  branchOptions,
  therapists,
  consultants,
  catalog,
  packages,
  slots,
  isLoading,
  therapistWithoutTimings = false,
  derived,
  dispatch,
  onAddService,
  saleOffer = null,
}: {
  therapistWithoutTimings?: boolean;
  state: ReceptionBookingState;
  branchOptions: BranchOption[];
  therapists: BookingProvider[];
  consultants: BookingProvider[];
  catalog: ProcedureCatalogListItem[];
  packages: PatientPackageSummary[];
  slots: ReceptionSlot[] | null;
  isLoading: boolean;
  derived: Derived;
  dispatch: Dispatch;
  onAddService: () => void;
  /**
   * The package the booking was started from, which this patient has not
   * bought, offered for sale here (QA A230). Null when not on offer.
   */
  saleOffer?: {
    packageName: string;
    payable: number;
    sittings: number;
    onSell: () => void;
  } | null;
}) {
  const panel = state.procedure;
  // The procedure being booked is the panel's own first procedure service — a
  // package sitting carries its procedure on the package instead, so a
  // procedure line there is only a billable extra.
  // Who may perform it: until one is picked the whole branch list stands, which
  // is what reception sees today.
  const selectedProcedure =
    panel.source === "new"
      ? catalog.find((c) => c.id === selectedProcedureId(panel))
      : undefined;
  const selectedPackage =
    panel.source === "package"
      ? packages.find((pkg) => pkg.id === panel.packageId)
      : undefined;
  const eligibleTherapists = selectedProcedure
    ? filterEligiblePerformers(therapists, selectedProcedure.eligibleStaffIds)
    : therapists;
  const therapistFeeTypes =
    therapists.find((item) => item.id === panel.therapistId)
      ?.consultationTypes ?? [];
  const isConsultation = isAestheticConsultationPanel(panel);

  /**
   * Picking a package puts what it covers into Services as pre-paid lines, so
   * the sitting reads the same way a new procedure does — reception sees what
   * is being done without choosing it a second time. Extras already added stay.
   */
  const selectPackage = (id: string) => {
    const pkg = packages.find((item) => item.id === id);
    dispatch({
      type: "PATCH_PROCEDURE",
      patch: {
        packageId: id,
        services: withPackageServices(
          panel.services,
          pkg ? packageServiceDrafts(pkg) : [],
        ),
      },
    });
  };

  /** Switching source re-answers "what is this session?", so the lines follow. */
  const selectSource = (source: ProcedureSource) => {
    const pkg =
      source === "package"
        ? packages.find((item) => item.id === panel.packageId)
        : undefined;
    dispatch({
      type: "PATCH_PROCEDURE",
      patch: {
        source,
        services: withPackageServices(
          panel.services,
          pkg ? packageServiceDrafts(pkg) : [],
        ),
      },
    });
  };
  return (
    <div className="overflow-hidden rounded-xl border border-border bg-card">
      <div className="flex items-center gap-2 bg-procedure px-4 py-2.5 text-sm font-semibold text-procedure-foreground">
        <Sparkles className="h-4 w-4" /> Procedure / Package Session
        {derived.sameDay ? (
          <span className="ml-auto rounded-lg bg-white/20 px-2.5 py-0.5 text-[0.625rem] font-medium">
            SAME-DAY LINKED
          </span>
        ) : null}
      </div>
      <div className="space-y-3 px-4 py-4">
        <div className="flex gap-2.5">
          <Field label="Location">
            <BranchSelect
              value={panel.branchId}
              options={branchOptions}
              onChange={(id) =>
                dispatch({ type: "PATCH_PROCEDURE", patch: { branchId: id } })
              }
            />
          </Field>
          <Field label="Date">
            <Input
              type="date"
              min={getTodayIsoDate()}
              value={panel.date}
              onChange={(event) =>
                dispatch({
                  type: "PATCH_PROCEDURE",
                  patch: { date: event.target.value },
                })
              }
            />
          </Field>
        </div>

        <div className="flex overflow-hidden rounded-lg border border-border">
          <button
            type="button"
            onClick={() => selectSource("package")}
            className={cn(
              "flex-1 px-3 py-2 text-xs font-medium transition-colors",
              panel.source === "package"
                ? "bg-procedure text-procedure-foreground"
                : "bg-card text-muted-foreground hover:bg-accent",
            )}
          >
            📦 From Active Package
          </button>
          <button
            type="button"
            onClick={() => selectSource("new")}
            className={cn(
              "flex-1 px-3 py-2 text-xs font-medium transition-colors",
              panel.source === "new"
                ? "bg-procedure text-procedure-foreground"
                : "bg-card text-muted-foreground hover:bg-accent",
            )}
          >
            🆕 New Procedure
          </button>
        </div>

        {panel.source === "package" ? (
          <PackagePicker
            packages={packages}
            selectedId={panel.packageId}
            onSelect={selectPackage}
          />
        ) : null}

        {panel.source === "package" && saleOffer ? (
          <div className="flex items-center justify-between gap-3 rounded-lg border border-dashed border-gold px-3 py-2.5">
            <div className="min-w-0 text-xs">
              <p className="font-semibold text-foreground">
                {saleOffer.packageName} — not bought yet
              </p>
              <p className="mt-0.5 text-[0.6875rem] text-muted-foreground">
                Sell it here: {formatCurrency(Math.round(saleOffer.payable))}{" "}
                incl. GST for {saleOffer.sittings} sittings. This booking takes
                the first.
              </p>
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="shrink-0"
              onClick={saleOffer.onSell}
            >
              <Package className="mr-1.5 h-3.5 w-3.5" />
              Sell this package
            </Button>
          </div>
        ) : null}

        {/* A warning, not a block: the clinic decides whether the sitting goes
            ahead before the rest of the package is paid. */}
        {panel.source === "package" &&
        selectedPackage &&
        (selectedPackage.balanceDue ?? 0) > 0 ? (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200"
          >
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>
              <span className="font-semibold">
                {formatCurrency(selectedPackage.balanceDue ?? 0)} is still due
              </span>{" "}
              on {selectedPackage.packageName}
              {selectedPackage.balanceInvoiceNumber
                ? ` (${selectedPackage.balanceInvoiceNumber})`
                : ""}
              . Collect it before this sitting — or book anyway; the balance
              stays on the package bill and can be collected from the ₹ on the
              procedure calendar.
            </span>
          </div>
        ) : null}


        {/* The session's procedure and its billable extras, in one list: the
            first procedure line added here is what is being booked. It sits
            where the procedure master picker used to, because it still feeds
            the room, therapist and duration below it. */}
        <PanelServices
          services={panel.services}
          onAdd={onAddService}
          hint={
            panel.source === "package"
              ? selectedPackage
                ? (selectedPackage.procedures ?? []).length > 0
                  ? `Sitting ${selectedPackage.sittingsCompleted + 1} of ${selectedPackage.sittingsPurchased} — covered by ${selectedPackage.packageName}. Anything else added here is charged.`
                  : `Sitting ${selectedPackage.sittingsCompleted + 1} of ${selectedPackage.sittingsPurchased} of ${selectedPackage.packageName}, which does not list its procedure — add it here and it is covered by the package; anything after it is charged.`
                : "Pick the package above to see what the sitting covers."
              : selectedProcedure
                ? `Booking ${selectedProcedure.name}`
                : "Add the procedure from Services — the first procedure added is the one being booked."
          }
          onRemove={(key) =>
            dispatch({
              type: "PATCH_PROCEDURE",
              patch: {
                services: panel.services.filter(
                  (service) => service.key !== key,
                ),
              },
            })
          }
        />

        <div className="flex gap-2.5">
          {/* Booked against people, not rooms (02-11-2026): an Aesthetic
              Consultation takes its consultant where the room used to be, and
              its therapist becomes optional. */}
          {isConsultation ? (
            <Field label="Aesthetic Consultant">
              <Select
                value={panel.consultantId}
                onValueChange={(id) =>
                  dispatch({
                    type: "PATCH_PROCEDURE",
                    patch: { consultantId: id },
                  })
                }
              >
                <SelectTrigger className="w-full">
                  <SelectValue placeholder="Select consultant" />
                </SelectTrigger>
                <SelectContent
                  searchPlaceholder="Search consultant..."
                  className={POPPINS_SCOPE}
                >
                  {consultants.map((consultant) => (
                    <SelectItem
                      key={consultant.id}
                      value={consultant.id}
                      searchText={consultant.fullName}
                    >
                      {consultant.fullName}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          ) : null}
          <Field label={isConsultation ? "Therapist (optional)" : "Therapist"}>
            <Select
              value={panel.therapistId || (isConsultation ? NO_THERAPIST : "")}
              onValueChange={(value) => {
                const id = value === NO_THERAPIST ? "" : value;
                dispatch({
                  type: "PATCH_PROCEDURE",
                  // A fee type belongs to the therapist it was picked for.
                  patch: {
                    therapistId: id,
                    therapistFeeType:
                      id === panel.therapistId ? panel.therapistFeeType : "",
                  },
                });
              }}
            >
              <SelectTrigger className="w-full">
                {/* Not "Any available": there is no such option below, and the
                    booking gate requires a named therapist. Reading it as a
                    choice already made is what left the submit button dead
                    with nothing on screen explaining why. */}
                <SelectValue placeholder="Select therapist" />
              </SelectTrigger>
              <SelectContent
                searchPlaceholder="Search therapist..."
                className={POPPINS_SCOPE}
              >
                {isConsultation ? (
                  <SelectItem value={NO_THERAPIST}>No therapist</SelectItem>
                ) : null}
                {eligibleTherapists.map((therapist) => (
                  <SelectItem
                    key={therapist.id}
                    value={therapist.id}
                    searchText={therapist.fullName}
                  >
                    {therapist.fullName}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field label="Duration" className="max-w-[110px]">
            <DurationSelect
              value={panel.duration}
              options={PROCEDURE_DURATIONS}
              onChange={(duration) =>
                dispatch({ type: "PATCH_PROCEDURE", patch: { duration } })
              }
            />
          </Field>
        </div>

        {/* The therapist's own fees (the consultation types on their staff
            profile), charged on top of the procedure when one is picked —
            the procedure-side counterpart of the doctor's consult type. */}
        {therapistFeeTypes.length > 0 ? (
          <Field label="Therapist fee">
            <Select
              value={panel.therapistFeeType || NO_THERAPIST_FEE}
              onValueChange={(value) =>
                dispatch({
                  type: "PATCH_PROCEDURE",
                  patch: {
                    therapistFeeType: value === NO_THERAPIST_FEE ? "" : value,
                  },
                })
              }
            >
              <SelectTrigger className="w-full">
                <SelectValue placeholder="No therapist fee" />
              </SelectTrigger>
              <SelectContent className={POPPINS_SCOPE}>
                <SelectItem value={NO_THERAPIST_FEE}>No therapist fee</SelectItem>
                {therapistFeeTypes.map((type) => (
                  <SelectItem key={type.id} value={type.name}>
                    {type.name} · {formatCurrency(type.amount)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        ) : null}

        <SlotChipGrid
          slots={slots}
          isLoading={isLoading}
          accent="procedure"
          panel="procedure"
          selectedTime={panel.selectedTime}
          otherStart={derived.consultStart}
          otherEnd={derived.consultEnd}
          duration={panel.duration}
          sameDay={derived.sameDay}
          timingMode={state.timingMode}
          gapOverride={state.gapOverride}
          emptyLabel={
            isConsultation && !panel.consultantId
              ? "Select a consultant to see slots"
              : !isConsultation && !panel.therapistId
                ? "Select a therapist to see slots"
                : therapistWithoutTimings
                  ? isConsultation
                    ? `${consultants.find((item) => item.id === panel.consultantId)?.fullName ?? "This consultant"} has no timings. Set them in Edit Staff › Booking setup.`
                    : `${therapists.find((item) => item.id === panel.therapistId)?.fullName ?? "This therapist"} has no procedure timings. Set them in Edit Staff › Booking setup.`
                  : "No slots available"
          }
          onSelect={(time) =>
            dispatch({ type: "PATCH_PROCEDURE", patch: { selectedTime: time } })
          }
        />
      </div>
    </div>
  );
}

function chipClasses(chip: ChipState, accent: "consult" | "procedure"): string {
  switch (chip) {
    case "booked":
      return "border-transparent bg-muted text-muted-foreground line-through cursor-not-allowed";
    case "conflict":
      return "border-chip-conflict/40 bg-chip-conflict/15 text-chip-conflict cursor-not-allowed";
    case "overlap-ok":
      return "border-gold bg-gold-soft text-gold-foreground hover:bg-gold/20";
    case "selected":
      return accent === "consult"
        ? "border-consult bg-consult text-consult-foreground"
        : "border-procedure bg-procedure text-procedure-foreground";
    default:
      return accent === "consult"
        ? "border-border bg-card text-foreground hover:border-consult hover:bg-consult-soft"
        : "border-border bg-card text-foreground hover:border-procedure hover:bg-procedure-soft";
  }
}

function SlotChipGrid({
  slots,
  isLoading,
  accent,
  panel,
  selectedTime,
  otherStart,
  otherEnd,
  duration,
  sameDay,
  timingMode,
  gapOverride,
  emptyLabel,
  onSelect,
}: {
  slots: ReceptionSlot[] | null;
  isLoading: boolean;
  accent: "consult" | "procedure";
  panel: "consult" | "procedure";
  selectedTime: string;
  otherStart: number | null;
  otherEnd: number | null;
  duration: number;
  sameDay: boolean;
  timingMode: TimingMode;
  gapOverride: boolean;
  emptyLabel: string;
  onSelect: (time: string) => void;
}) {
  const quickPicks = useMemo(() => {
    if (!slots) return [] as ReceptionSlot[];
    return slots
      .filter((slot) => slot.isAvailable && slot.availableCount > 0)
      .slice(0, 3);
  }, [slots]);

  if (isLoading) {
    return (
      <div className="grid grid-cols-4 gap-1.5">
        {Array.from({ length: 12 }).map((_, index) => (
          <Skeleton key={index} className="h-7" />
        ))}
      </div>
    );
  }

  if (!slots || slots.length === 0) {
    return (
      <p className="rounded-md border border-dashed border-border px-3 py-4 text-center text-xs text-muted-foreground">
        {emptyLabel}
      </p>
    );
  }

  const groups = groupReceptionSlotsByPeriod(slots);
  const renderGroup = (label: string, groupSlots: ReceptionSlot[]) => {
    if (groupSlots.length === 0) return null;
    return (
      <div>
        <p className="mb-1.5 mt-2 text-[0.65625rem] font-medium text-muted-foreground">
          {label}
        </p>
        <div className="flex flex-wrap gap-1.5">
          {groupSlots.map((slot) => {
            const chip = computeChipState({
              slot,
              panel,
              panelSelectedTime: selectedTime,
              otherStart,
              otherEnd,
              duration,
              sameDay,
              timingMode,
              gapOverride,
            });
            const interactive =
              chip === "available" ||
              chip === "overlap-ok" ||
              chip === "selected";
            return (
              <button
                key={slot.startTime}
                type="button"
                disabled={!interactive}
                title={describeSlotBlock(slot.blockedReason)}
                onClick={() => interactive && onSelect(slot.startTime)}
                className={cn(
                  "rounded-md border px-2 py-1.5 text-[0.71875rem] font-medium transition-colors",
                  chipClasses(chip, accent),
                )}
              >
                {slot.label}
              </button>
            );
          })}
        </div>
      </div>
    );
  };

  return (
    <div>
      {quickPicks.length > 0 ? (
        <div className="mb-2 rounded-lg border border-dashed border-border bg-accent/40 px-3 py-2">
          <p className="mb-1.5 flex items-center gap-1 text-[0.65625rem] font-semibold uppercase tracking-wide text-muted-foreground">
            <Zap className="h-3 w-3" /> Next available
          </p>
          <div className="flex flex-wrap gap-1.5">
            {quickPicks.map((slot) => (
              <button
                key={slot.startTime}
                type="button"
                onClick={() => onSelect(slot.startTime)}
                className={cn(
                  "rounded-full border px-2.5 py-1 text-[0.6875rem] font-semibold transition-colors",
                  accent === "consult"
                    ? "border-consult text-consult hover:bg-consult hover:text-consult-foreground"
                    : "border-procedure text-procedure hover:bg-procedure hover:text-procedure-foreground",
                )}
              >
                {slot.label}
              </button>
            ))}
          </div>
        </div>
      ) : null}
      {renderGroup("Morning", groups.morning)}
      {renderGroup("Evening", groups.evening)}
    </div>
  );
}

function Legend() {
  const items: { label: string; className: string }[] = [
    { label: "Available", className: "border-border bg-card" },
    { label: "Booked / unavailable", className: "border-transparent bg-muted" },
    { label: "Selected", className: "border-consult bg-consult" },
    {
      label: "Too close to consult",
      className: "border-chip-conflict/40 bg-chip-conflict/20",
    },
    {
      label: "Overlaps consult (parallel)",
      className: "border-gold bg-gold-soft",
    },
  ];
  return (
    <div className="mt-3 flex flex-wrap gap-3.5 text-[0.65625rem] text-muted-foreground">
      {items.map((item) => (
        <span key={item.label} className="flex items-center gap-1.5">
          <span
            className={cn(
              "inline-block h-3 w-3 rounded border",
              item.className,
            )}
          />
          {item.label}
        </span>
      ))}
    </div>
  );
}

function PackagePicker({
  packages,
  selectedId,
  onSelect,
}: {
  packages: PatientPackageSummary[];
  selectedId: string;
  onSelect: (id: string) => void;
}) {
  const bookable = packages.filter(
    (pkg) => pkg.status === "active" && pkg.sittingsRemaining > 0,
  );
  if (bookable.length === 0) {
    return (
      <p className="rounded-md border border-dashed border-border px-3 py-3 text-xs text-muted-foreground">
        No active package with sittings left. Switch to “New Procedure”.
      </p>
    );
  }
  return (
    <div className="space-y-2">
      {bookable.map((pkg) => {
        const isSelected = pkg.id === selectedId;
        return (
          <button
            key={pkg.id}
            type="button"
            onClick={() => onSelect(pkg.id)}
            className={cn(
              "w-full rounded-lg border px-3 py-2.5 text-left transition-colors",
              isSelected
                ? "border-gold bg-gold-soft"
                : "border-border hover:border-gold",
            )}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-foreground">
                {pkg.packageName}
              </span>
              <span className="shrink-0 text-[0.6875rem] font-semibold text-gold-foreground">
                {pkg.sittingsRemaining} of {pkg.sittingsPurchased} left
              </span>
            </div>
            <p className="mt-1 text-[0.6875rem] text-muted-foreground">
              {pkg.nextEligibleDate
                ? `Next eligible ${formatDate(pkg.nextEligibleDate)}`
                : "Eligible now"}
              {" · "}Expires {formatDate(pkg.expiryDate)}
            </p>
            <SessionDots
              purchased={pkg.sittingsPurchased}
              completed={pkg.sittingsCompleted}
            />
          </button>
        );
      })}
    </div>
  );
}

function SessionDots({
  purchased,
  completed,
}: {
  purchased: number;
  completed: number;
}) {
  return (
    <div className="mt-2 flex flex-wrap gap-1">
      {Array.from({ length: purchased }).map((_, index) => {
        const done = index < completed;
        const next = index === completed;
        return (
          <span
            key={index}
            className={cn(
              "flex h-4 w-4 items-center justify-center rounded text-[0.5625rem] font-semibold",
              done
                ? "bg-green-600 text-white"
                : next
                  ? "bg-gold text-gold-foreground ring-2 ring-gold-soft"
                  : "bg-muted text-muted-foreground",
            )}
          >
            {index + 1}
          </span>
        );
      })}
    </div>
  );
}

function ReviewGrid({
  state,
  doctors,
  therapists,
  consultants,
  catalog,
  packages,
}: {
  state: ReceptionBookingState;
  doctors: BookingProvider[];
  therapists: BookingProvider[];
  consultants: BookingProvider[];
  catalog: ProcedureCatalogListItem[];
  packages: PatientPackageSummary[];
}) {
  const doctor = doctors.find((d) => d.id === state.consult.doctorId);
  const therapist = therapists.find(
    (t) => t.id === state.procedure.therapistId,
  );
  const isConsultation = isAestheticConsultationPanel(state.procedure);
  const consultant = isConsultation
    ? consultants.find((c) => c.id === state.procedure.consultantId)
    : undefined;
  const pkg = packages.find((p) => p.id === state.procedure.packageId);
  const proc = catalog.find(
    (c) => c.id === selectedProcedureId(state.procedure),
  );
  const consultFee = state.includeConsult
    ? consultFeeFor(
        doctor,
        state.consult.consultType || DEFAULT_CONSULT_TYPE,
      )
    : 0;
  // Services are part of what the patient is being quoted; leaving them out
  // here would promise one number at the desk and charge another on the bill.
  const consultServicesFee = state.includeConsult
    ? sumBookingServices(state.consult.services)
    : 0;
  // The procedure now has a price of its own here — it is a service line like
  // any other — so it is quoted on the Fee row and left out of the extras
  // beside it, rather than the desk quoting ₹0 for the main thing being booked.
  const procedureLine =
    state.procedure.source === "new"
      ? state.procedure.services.find(
          (service) => service.kind === "procedure" && !service.prepaid,
        )
      : undefined;
  const procedureExtras = state.includeProcedure
    ? procedureExtraServices(state.procedure)
    : [];
  const procedureFee = state.includeProcedure ? (procedureLine?.price ?? 0) : 0;
  const procedureServicesFee = sumBookingServices(procedureExtras);
  const therapistFee = state.includeProcedure
    ? therapistFeeFor(therapist, state.procedure.therapistFeeType)
    : 0;
  const totalPayable =
    consultFee +
    consultServicesFee +
    procedureFee +
    procedureServicesFee +
    therapistFee;

  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        {state.includeConsult ? (
          <div className="rounded-xl border border-l-4 border-border border-l-consult px-4 py-3">
            <h4 className="mb-2 text-[0.6875rem] font-semibold uppercase tracking-wide text-muted-foreground">
              Consultation
            </h4>
            <ReviewRow label="Doctor" value={doctor?.fullName ?? "—"} />
            <ReviewRow
              label="Date & time"
              value={
                state.consult.selectedTime
                  ? `${formatDateShort(state.consult.date)}, ${formatTimeLabel(state.consult.selectedTime)}`
                  : "— pick a slot"
              }
            />
            <ReviewRow
              label="Type"
              value={state.consult.consultType || DEFAULT_CONSULT_TYPE}
            />
            <ReviewRow label="Fee" value={formatCurrency(consultFee)} />
            {state.consult.services.length > 0 ? (
              <ReviewRow
                label="Services"
                value={`${state.consult.services
                  .map((service) => service.name)
                  .join(", ")} • ${formatCurrency(consultServicesFee)}`}
              />
            ) : null}
          </div>
        ) : null}
        {state.includeProcedure ? (
          <div className="rounded-xl border border-l-4 border-border border-l-procedure px-4 py-3">
            <h4 className="mb-2 text-[0.6875rem] font-semibold uppercase tracking-wide text-muted-foreground">
              Procedure
            </h4>
            <ReviewRow
              label="Procedure"
              value={
                state.procedure.source === "package"
                  ? (pkg?.packageName ?? "Package sitting")
                  : (proc?.name ?? "New procedure")
              }
            />
            <ReviewRow
              label="Source"
              value={
                state.procedure.source === "package"
                  ? "📦 Package (session reserved)"
                  : "🆕 New procedure"
              }
            />
            <ReviewRow
              label="Date & time"
              value={`${
                state.procedure.selectedTime
                  ? `${formatDateShort(state.procedure.date)}, ${formatTimeLabel(state.procedure.selectedTime)}`
                  : "— pick a slot"
              }`}
            />
            {isConsultation ? (
              <ReviewRow
                label="Aesthetic Consultant"
                value={consultant?.fullName ?? "— pick a consultant"}
              />
            ) : null}
            <ReviewRow
              label="Therapist"
              value={
                therapist?.fullName ?? (isConsultation ? "None" : "Any available")
              }
            />
            <ReviewRow
              label="Fee"
              value={
                state.procedure.source === "package"
                  ? "₹0 (pre-paid package)"
                  : formatCurrency(procedureFee)
              }
            />
            {therapistFee > 0 ? (
              <ReviewRow
                label={`Therapist fee (${state.procedure.therapistFeeType})`}
                value={formatCurrency(therapistFee)}
              />
            ) : null}
            {state.procedure.source === "package" &&
            (pkg?.balanceDue ?? 0) > 0 ? (
              <ReviewRow
                label="⚠ Package balance still due"
                value={`${formatCurrency(pkg?.balanceDue ?? 0)}${
                  pkg?.balanceInvoiceNumber
                    ? ` on ${pkg.balanceInvoiceNumber}`
                    : ""
                } (not in this total)`}
              />
            ) : null}

            {procedureExtras.length > 0 ? (
              <ReviewRow
                label="Services"
                value={`${procedureExtras
                  .map((service) => service.name)
                  .join(", ")} • ${formatCurrency(procedureServicesFee)}`}
              />
            ) : null}

          </div>
        ) : null}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[linear-gradient(135deg,var(--procedure-soft),var(--consult-soft))] px-4 py-3 text-xs">
        <span>
          <Link2 className="mr-1 inline h-3.5 w-3.5" />
          One WhatsApp confirmation covers every selected appointment.
        </span>
        <span className="font-semibold text-procedure">
          Total payable: {formatCurrency(totalPayable)}
        </span>
      </div>
    </div>
  );
}

function ReviewRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between border-b border-dashed border-border/60 py-1 text-[0.78125rem] last:border-none">
      <span className="text-muted-foreground">{label}</span>
      <span className="text-right font-medium text-foreground">{value}</span>
    </div>
  );
}

function WhatsAppPreviewDialog({
  result,
  isSending,
  onClose,
  onSend,
  fontVariableClass,
}: {
  result: ReceptionVisitResult | null;
  isSending: boolean;
  onClose: () => void;
  onSend: () => void;
  fontVariableClass?: string;
}) {
  const open = Boolean(result);
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => (!next ? onClose() : undefined)}
    >
      <DialogContent
        className={cn(fontVariableClass, POPPINS_SCOPE, "max-w-md")}
      >
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[#075E54] text-xs font-bold text-white">
              W
            </span>
            WhatsApp confirmation
            {result ? (
              <span className="ml-auto rounded-full border border-white/40 bg-white/15 px-3 py-1 text-xs font-normal">
                {result.reference}
              </span>
            ) : null}
          </DialogTitle>
        </DialogHeader>
        <div className="rounded-lg bg-[#ECE5DD] p-3">
          <div className="whitespace-pre-wrap rounded-lg rounded-tl-sm bg-[#DCF8C6] px-3 py-2.5 text-[0.78125rem] leading-relaxed text-[#1f2c33] shadow-sm">
            {result?.confirmation.message}
          </div>
        </div>
        <p className="text-center text-[0.6875rem] text-muted-foreground">
          {result?.confirmation.whatsappTo
            ? `Sends to ${result.confirmation.whatsappTo} via WhatsApp + email.`
            : "No WhatsApp number on file — email only."}
        </p>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={isSending}>
            Edit
          </Button>
          <Button
            onClick={onSend}
            disabled={isSending}
            className="bg-[#25D366] text-white hover:bg-[#1eb457]"
          >
            {isSending ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : null}
            Send confirmation
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function PatientSnapshotPanel({
  patientName,
  patientNumber,
  snapshot,
  isLoading,
}: {
  patientName: string;
  patientNumber: string;
  snapshot: PatientBookingSnapshot | null;
  isLoading: boolean;
}) {
  return (
    <div className="mt-4 rounded-lg border border-consult/30 bg-consult-soft px-4 py-3">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <User className="h-4 w-4 text-consult" />
        <span className="text-sm font-semibold text-foreground">
          {patientName}
        </span>
        <Badge variant="outline" className="font-normal">
          {patientNumber}
        </Badge>
        {snapshot?.patient.age != null ? (
          <span className="text-xs text-muted-foreground">
            {snapshot.patient.age} yrs
            {snapshot.patient.gender ? ` · ${snapshot.patient.gender}` : ""}
          </span>
        ) : null}
      </div>
      {isLoading ? (
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading snapshot…
        </div>
      ) : snapshot ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <SnapshotStat
            icon={<CalendarClock className="h-3.5 w-3.5" />}
            label="Last visit"
            value={formatDate(snapshot.lastVisit)}
          />
          <SnapshotStat
            icon={<Stethoscope className="h-3.5 w-3.5" />}
            label="Last doctor"
            value={snapshot.lastDoctorSeen ?? "—"}
          />
          <SnapshotStat
            icon={<Package className="h-3.5 w-3.5" />}
            label="Active packages"
            value={String(snapshot.activePackages.length)}
          />
          <SnapshotStat
            icon={<IndianRupee className="h-3.5 w-3.5" />}
            label="Outstanding"
            value={formatCurrency(snapshot.outstandingBalance)}
            highlight={snapshot.outstandingBalance > 0}
          />
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">Snapshot unavailable.</p>
      )}
    </div>
  );
}

function SnapshotStat({
  icon,
  label,
  value,
  highlight,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  highlight?: boolean;
}) {
  return (
    <div>
      <p className="flex items-center gap-1 text-[0.6875rem] uppercase tracking-wide text-muted-foreground">
        {icon}
        {label}
      </p>
      <p
        className={cn(
          "mt-0.5 text-sm font-medium",
          highlight ? "text-destructive" : "text-foreground",
        )}
      >
        {value}
      </p>
    </div>
  );
}
