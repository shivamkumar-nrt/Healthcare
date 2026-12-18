"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm, type FieldErrors, type Path } from "react-hook-form";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  BedDouble,
  Check,
  ChevronRight,
  Droplets,
  FileCheck2,
  Loader2,
  Pencil,
  Phone,
  RotateCcw,
  Search,
  ShieldAlert,
  Stethoscope,
  User,
  Upload,
  UserPlus,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Checkbox } from "@/components/ui/checkbox";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { confirmAction } from "@/components/ui/confirm-dialog";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { useTenantPhoneCurrency } from "@/hooks/use-tenant-phone-currency";
import { formatPhoneForInput, normalizePhoneForApi } from "@/lib/phone-format";
import {
  getPatientById,
  getPatients,
  type PatientDetail,
  type PatientListItem,
} from "@/services/patients.service";
import { bookingService, type BookingProvider } from "@/services/booking.service";
import { departmentsService, type DepartmentOption } from "@/services/departments.service";
import {
  ipdAdmissionsService,
  type AdmissionDraftSummary,
  type AdmissionResponseDto,
  type CreateAdmissionDto,
  type IpdBedResponseDto,
  IPD_ATTENDANT_GENDERS,
  IPD_ATTENDANT_ID_PROOF_TYPES,
  IPD_ATTENDANT_RELATIONSHIPS,
} from "@/services/ipd-admissions.service";
import {
  QuickAddPatientDialog,
  type QuickAddedPatient,
} from "@/components/tenant/features/booking/reception/QuickAddPatientDialog";
import {
  createAdmissionSchema,
  emptyForm,
  serverErrorField,
  type AdmissionFormField,
  type AdmissionFormValues,
} from "./admission-form";
import { AdmissionSuccessDialog } from "./AdmissionSuccessDialog";
import { BedPicker, describeBed } from "./beds/BedPicker";
import { formatRupees, isBedFreeFor } from "./beds/bed-board.helpers";
import {
  NEW_ADMISSION_STEPS,
  expectedStayDays,
  firstStepWithError,
  splitComplaints,
  stepsWithErrors,
} from "./admission-stepper/steps";
import { useAdmissionAutosave } from "./admission-stepper/use-admission-autosave";
import { DraftResumeList, DraftStatus } from "./admission-stepper/drafts-ui";
import { CONSENT_ACCEPT, consentFileProblem, formatFileSize } from "./consent-file";
import {
  ChoiceCards,
  ConfirmDiscard,
  Field,
  FieldGroup,
  QuickChips,
  ReviewRow,
  StepHeading,
  StepProgress,
  StepRail,
} from "./admission-stepper/ui";
import {
  ClinicalSection,
  EmergencyContactFields,
  MlcSection,
  PaymentSection,
  type Binder,
} from "./admission-stepper/sections";

const STEPS = NEW_ADMISSION_STEPS;
const STEP = { patient: 0, admission: 1, bed: 2, attendant: 3, payment: 4, review: 5 } as const;

const ID_NUMBER_PLACEHOLDERS: Record<string, string> = {
  Aadhaar: "e.g. 2345 6789 1234",
  PAN: "e.g. ABCDE1234F",
  "Voter ID": "e.g. ABC1234567",
  "Driving Licence": "e.g. KA01 2019 0001234",
  Passport: "e.g. K1234567",
};

function toLocalDateTimeInputValue(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

const initials = (name: string) =>
  name
    .split(" ")
    .map((n) => n[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

const formatDateTime = (value: string) =>
  value
    ? new Date(value).toLocaleString("en-IN", {
        day: "2-digit",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "";

const formatDate = (value: string) =>
  value ? new Date(value).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }) : "";

export interface NewAdmissionModalProps {
  /** Closes the modal without admitting anyone (Cancel / X / Escape). */
  onClose: () => void;
  /** Fired once the admission has been created successfully. */
  onAdmitted: (result: AdmissionResponseDto) => void;
  /** Pre-selects a bed, e.g. when admitting from the bed board. */
  initialBedId?: string;
  /**
   * A draft to open straight away, instead of offering the resume list. Set
   * when the admission was started from an OPD or Emergency visit (BR-02.2).
   */
  initialDraftId?: string;
}

/**
 * New Admission as six short steps — patient, admission, bed, attendant,
 * payment & consent, review — so the desk deals with one thing at a time. Each
 * step is checked before moving on; the rail on the left shows what has been
 * filled in and lets them jump back to any step already reached.
 */
export function NewAdmissionModal({ onClose, onAdmitted, initialBedId, initialDraftId }: NewAdmissionModalProps) {
  const phoneCurrency = useTenantPhoneCurrency();
  const { activeBranch } = useTenantDashboardContext();

  const admissionSchema = useMemo(() => createAdmissionSchema(phoneCurrency), [phoneCurrency]);
  const {
    watch,
    setValue,
    setError,
    clearErrors,
    reset,
    trigger,
    handleSubmit: handleFormSubmit,
    formState: { errors, isDirty },
  } = useForm<AdmissionFormValues>({
    resolver: zodResolver(admissionSchema),
    defaultValues: { ...emptyForm, admittedOn: toLocalDateTimeInputValue(new Date()) },
  });
  const formData = watch();

  const [step, setStep] = useState<number>(STEP.patient);
  const [reached, setReached] = useState<number>(STEP.patient);
  const [completed, setCompleted] = useState<Set<number>>(new Set());
  const [confirmClose, setConfirmClose] = useState(false);
  const [emergencySameAsAttendant, setEmergencySameAsAttendant] = useState(false);
  // Set once a saved draft has been picked up, so autosave carries on with it.
  const [resumed, setResumed] = useState(false);
  const [drafts, setDrafts] = useState<AdmissionDraftSummary[]>([]);
  const [resumingId, setResumingId] = useState<string | null>(null);
  /*
   * The OPD or Emergency visit this admission was started from (BR-02.2). It
   * is not a form field - nobody types it and nothing on screen changes it -
   * so it rides alongside the form and is sent with the admission.
   */
  const [sourceAppointmentId, setSourceAppointmentId] = useState<string | null>(null);
  // A scan of the signed form chosen up front; it is uploaded once the
  // admission exists, and is not kept in drafts.
  const [consentFile, setConsentFile] = useState<File | null>(null);
  const consentInputRef = useRef<HTMLInputElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);

  // A field with an error is re-checked as it changes, so the message clears
  // the moment it is fixed; untouched fields stay quiet until Next.
  const setField = useCallback(
    (field: AdmissionFormField, value: string | boolean) =>
      setValue(field, value as never, {
        shouldDirty: true,
        shouldValidate: Boolean(errors[field]),
      }),
    [setValue, errors],
  );
  const bind: Binder<string> = {
    value: (name) => String(formData[name as AdmissionFormField] ?? ""),
    checked: (name) => Boolean(formData[name as AdmissionFormField]),
    set: (name, value) => setField(name as AdmissionFormField, value),
    error: (name) => errors[name as AdmissionFormField]?.message,
  };

  // ── Patient ──
  const [selectedPatient, setSelectedPatient] = useState<PatientDetail | null>(null);
  const [isLoadingPatientDetail, setIsLoadingPatientDetail] = useState(false);
  const [patientSearch, setPatientSearch] = useState("");
  const [searchResults, setSearchResults] = useState<PatientListItem[]>([]);
  const [isSearchingPatients, setIsSearchingPatients] = useState(false);
  const [isQuickAddOpen, setIsQuickAddOpen] = useState(false);
  const searchSeq = useRef(0);

  // ── Reference data ──
  const [doctors, setDoctors] = useState<BookingProvider[]>([]);
  const [doctorsLoaded, setDoctorsLoaded] = useState(false);
  const [departments, setDepartments] = useState<DepartmentOption[]>([]);
  const [beds, setBeds] = useState<IpdBedResponseDto[]>([]);
  const [isLoadingBeds, setIsLoadingBeds] = useState(true);
  const [showBedPicker, setShowBedPicker] = useState(true);

  const [isSubmitting, setIsSubmitting] = useState(false);

  // ── Emergency contact = attendant ──
  const { attendantName, attendantPhone, attendantRelationship } = formData;
  // Depend on whether an error exists, not on the error object: validating
  // replaces that object every time, which would re-run this effect forever.
  const hasEmergencyContactError = Boolean(errors.emergencyContact);
  const hasEmergencyPhoneError = Boolean(errors.emergencyPhone);
  useEffect(() => {
    if (!emergencySameAsAttendant) return;
    setValue("emergencyContact", attendantName, { shouldDirty: true, shouldValidate: hasEmergencyContactError });
    setValue("emergencyPhone", attendantPhone, { shouldDirty: true, shouldValidate: hasEmergencyPhoneError });
    setValue("relationship", attendantRelationship, { shouldDirty: true });
  }, [emergencySameAsAttendant, attendantName, attendantPhone, attendantRelationship, setValue, hasEmergencyContactError, hasEmergencyPhoneError]);

  const loadBeds = useCallback(async () => {
    setIsLoadingBeds(true);
    try {
      // All statuses, so the picker's counts match the ward; scoped to the
      // header's branch, which is where the admission is created.
      const data = await ipdAdmissionsService.listBeds(
        activeBranch?.id ? { branchId: activeBranch.id } : undefined,
      );
      setBeds(data);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to load beds");
    } finally {
      setIsLoadingBeds(false);
    }
  }, [activeBranch?.id]);

  useEffect(() => {
    void loadBeds();
  }, [loadBeds]);

  // Admitting from the bed board: start with that bed picked.
  const initialBedApplied = useRef(false);
  useEffect(() => {
    if (!initialBedId || initialBedApplied.current || beds.length === 0) return;
    const bed = beds.find((b) => b.id === initialBedId);
    if (bed) {
      setValue("bedId", bed.id, { shouldDirty: true });
      setValue("ward", bed.wardId, { shouldDirty: true });
      setShowBedPicker(false);
    }
    initialBedApplied.current = true;
  }, [beds, initialBedId, setValue]);

  useEffect(() => {
    bookingService
      .listProviders({ type: "doctor", branchId: activeBranch?.id })
      .then((list) => {
        setDoctors(list);
        setDoctorsLoaded(true);
      })
      .catch((error) => toast.error(error instanceof Error ? error.message : "Failed to load doctors"));
  }, [activeBranch?.id]);

  useEffect(() => {
    departmentsService
      .getDepartmentOptions()
      .then(setDepartments)
      .catch((error) => toast.error(error instanceof Error ? error.message : "Failed to load departments"));
  }, []);

  // Patient search (debounced), same pattern as the reception booking wizard.
  useEffect(() => {
    const trimmed = patientSearch.trim();
    if (trimmed.length < 2) {
      setSearchResults([]);
      setIsSearchingPatients(false);
      return;
    }
    const seq = ++searchSeq.current;
    setIsSearchingPatients(true);
    const handle = setTimeout(() => {
      void getPatients({ search: trimmed }, { page: 1, pageSize: 8 })
        .then((page) => {
          if (seq === searchSeq.current) setSearchResults(page.data);
        })
        .catch(() => {
          if (seq === searchSeq.current) setSearchResults([]);
        })
        .finally(() => {
          if (seq === searchSeq.current) setIsSearchingPatients(false);
        });
    }, 250);
    return () => clearTimeout(handle);
  }, [patientSearch]);

  // Each step starts at its top.
  useEffect(() => {
    contentRef.current?.scrollTo({ top: 0 });
  }, [step]);

  const selectedBed = useMemo(
    () => beds.find((b) => b.id === formData.bedId) ?? null,
    [beds, formData.bedId],
  );
  const reservedForPatient = useMemo(
    () =>
      formData.patientId
        ? beds.find((b) => b.status === "Reserved" && b.reservedForPatientId === formData.patientId) ?? null
        : null,
    [beds, formData.patientId],
  );

  const applyPatientDetail = (patient: PatientDetail) => {
    setSelectedPatient(patient);
    setPatientSearch("");
    setSearchResults([]);
    setField("patientId", patient.id);
    clearErrors("patientId");
    setValue("emergencyContact", patient.emergencyContact || "", { shouldDirty: true });
    setValue(
      "emergencyPhone",
      patient.emergencyPhone ? formatPhoneForInput(patient.emergencyPhone, phoneCurrency) : "",
      { shouldDirty: true },
    );
    setValue("relationship", patient.relationship || "", { shouldDirty: true });
    // No contact on record: the attendant is the obvious one.
    setEmergencySameAsAttendant(!patient.emergencyContact);
    if (patient.insuranceProvider) setValue("paymentMode", "Insurance", { shouldDirty: true });
    setValue("insuranceProvider", patient.insuranceProvider || "", { shouldDirty: true });
    setValue("policyNumber", patient.policyNumber || "", { shouldDirty: true });

    // A bed held for this patient is the bed they came for.
    const held = beds.find((b) => b.status === "Reserved" && b.reservedForPatientId === patient.id);
    if (held && !formData.bedId) {
      setValue("bedId", held.id, { shouldDirty: true });
      setValue("ward", held.wardId, { shouldDirty: true });
      setShowBedPicker(false);
      toast.info(`Bed ${held.wardName} / ${held.bedNumber} is reserved for ${patient.name} and has been picked.`);
    }
  };

  const loadAndApplyPatient = async (patientId: string) => {
    setIsLoadingPatientDetail(true);
    try {
      applyPatientDetail(await getPatientById(patientId));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to load patient details");
    } finally {
      setIsLoadingPatientDetail(false);
    }
  };

  const handleSelectPatient = (patient: PatientListItem) => void loadAndApplyPatient(patient.id);
  const handleQuickAdded = (patient: QuickAddedPatient) => void loadAndApplyPatient(patient.id);

  const handleClearPatient = () => {
    setSelectedPatient(null);
    const patientFields = [
      "patientId",
      "emergencyContact",
      "emergencyPhone",
      "relationship",
      "paymentMode",
      "insuranceProvider",
      "policyNumber",
      "attendantName",
      "attendantPhone",
      "attendantRelationship",
      "attendantGender",
      "attendantAge",
      "attendantIdProofType",
      "attendantIdNumber",
      "attendantAddress",
      "consentGivenBy",
      "consentSignerName",
    ] as const;
    setEmergencySameAsAttendant(false);
    // Consent belongs to the patient it was taken for.
    setValue("consentObtained", false, { shouldDirty: true });
    for (const field of patientFields) setValue(field, "", { shouldDirty: true });
    clearErrors([...patientFields, "consentObtained"]);
    // A bed reserved for the previous patient can't be used for the next.
    if (selectedBed?.status === "Reserved") {
      setValue("bedId", "", { shouldDirty: true });
      setShowBedPicker(true);
    }
  };

  const handleSelectBed = (bed: IpdBedResponseDto) => {
    if (!isBedFreeFor(bed, formData.patientId)) return;
    setField("ward", bed.wardId);
    setField("bedId", bed.id);
    clearErrors("bedId");
    setShowBedPicker(false);
  };

  // Picking who consents fills in their name; the desk can still correct it.
  const handleConsentGiverChange = (giver: string) => {
    setField("consentGivenBy", giver);
    const name = giver === "Patient" ? selectedPatient?.name : formData.attendantName;
    if (name?.trim()) setField("consentSignerName", name.trim());
  };

  // ── Autosave: the form is kept on the server as a private draft ──
  const autosave = useAdmissionAutosave({
    payload: {
      branchId: activeBranch?.id,
      step,
      reachedStep: reached,
      completedSteps: [...completed],
      emergencySameAsAttendant,
      data: {
        ...(formData as Record<string, string | boolean>),
        // Kept in the draft, or the next autosave would drop the visit the
        // admission came from.
        ...(sourceAppointmentId ? { appointmentId: sourceAppointmentId } : {}),
      },
    },
    enabled: isDirty || resumed,
    saveImmediately: step,
  });

  // Unfinished drafts from earlier, offered on the first step.
  useEffect(() => {
    ipdAdmissionsService
      .listAdmissionDrafts()
      .then(setDrafts)
      .catch(() => setDrafts([]));
  }, []);

  const resumeDraft = async (id: string) => {
    setResumingId(id);
    try {
      const draft = await ipdAdmissionsService.getAdmissionDraft(id);
      const values = { ...emptyForm } as Record<string, string | boolean>;
      for (const [key, value] of Object.entries(draft.data)) {
        if (key in emptyForm) values[key] = value;
      }
      if (!values.admittedOn) values.admittedOn = toLocalDateTimeInputValue(new Date());
      // A bed that has been taken since is dropped; the desk picks again.
      const bed = beds.find((b) => b.id === values.bedId);
      if (values.bedId && beds.length > 0 && (!bed || !isBedFreeFor(bed, String(values.patientId)))) {
        values.bedId = "";
        values.ward = "";
        toast.info("The bed saved in this draft is no longer free. Please pick another.");
      }
      reset(values as unknown as AdmissionFormValues);
      setSourceAppointmentId(
        typeof draft.data.appointmentId === "string" && draft.data.appointmentId
          ? draft.data.appointmentId
          : null,
      );
      setEmergencySameAsAttendant(draft.emergencySameAsAttendant);
      setStep(Math.min(draft.step, STEPS.length - 1));
      setReached(Math.min(Math.max(draft.reachedStep, draft.step), STEPS.length - 1));
      setCompleted(new Set(draft.completedSteps));
      setShowBedPicker(!values.bedId);
      if (values.patientId) {
        try {
          setSelectedPatient(await getPatientById(String(values.patientId)));
        } catch {
          setValue("patientId", "");
          toast.error("The patient in this draft could not be loaded. Please search for them again.");
        }
      }
      autosave.adopt(id);
      setResumed(true);
      setDrafts((current) => current.filter((d) => d.id !== id));
      toast.success("Draft restored. Carry on where you left off.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not open the draft");
      setDrafts((current) => current.filter((d) => d.id !== id));
    } finally {
      setResumingId(null);
    }
  };

  /*
   * Opened from an OPD or Emergency visit (BR-02.2): the draft is already
   * prefilled from the consultation, so resume it instead of showing the
   * resume list. The ref makes it happen exactly once - resuming replaces
   * everything on the form, and doing it twice would undo the desk's typing.
   */
  const autoResumedDraft = useRef(false);
  useEffect(() => {
    if (!initialDraftId || autoResumedDraft.current) return;
    autoResumedDraft.current = true;
    void resumeDraft(initialDraftId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialDraftId]);

  const deleteDraft = async (id: string) => {
    const patientName = drafts.find((d) => d.id === id)?.patientName;
    const confirmed = await confirmAction({
      title: patientName ? `Delete the admission draft for ${patientName}?` : "Delete this admission draft?",
      description: "Everything entered in the draft is lost. This cannot be undone.",
      confirmLabel: "Delete draft",
    });
    if (!confirmed) return;
    try {
      await ipdAdmissionsService.deleteAdmissionDraft(id);
      setDrafts((current) => current.filter((d) => d.id !== id));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not delete the draft");
    }
  };

  const discardDraftQuietly = () =>
    autosave.discard().catch(() => toast.error("The saved draft could not be deleted."));

  const handleReset = async () => {
    const confirmed = await confirmAction({
      title: "Start this admission over?",
      description: "Everything entered so far is cleared and the saved draft is deleted. This cannot be undone.",
      confirmLabel: "Start over",
    });
    if (!confirmed) return;
    setConsentFile(null);
    void discardDraftQuietly();
    setResumed(false);
    reset({ ...emptyForm, admittedOn: toLocalDateTimeInputValue(new Date()) });
    setEmergencySameAsAttendant(false);
    setSelectedPatient(null);
    setPatientSearch("");
    setSearchResults([]);
    setShowBedPicker(true);
    setStep(STEP.patient);
    setReached(STEP.patient);
    setCompleted(new Set());
  };

  const requestClose = () => {
    if ((isDirty || resumed) && !isSubmitting) setConfirmClose(true);
    else onClose();
  };

  const saveDraftAndClose = async () => {
    setConfirmClose(false);
    try {
      await autosave.flush();
      toast.success("Draft saved. You can resume it from New Admission.");
      onClose();
    } catch {
      toast.error("The draft could not be saved. Your entries are still on screen.");
    }
  };

  // ── Step navigation ──
  const goTo = (index: number) => {
    setStep(index);
    setReached((current) => Math.max(current, index));
  };

  // The rail and the fields already say what is wrong; bring the first
  // message into view rather than covering the buttons with a toast.
  const scrollToFirstError = () =>
    requestAnimationFrame(() =>
      contentRef.current
        ?.querySelector('[role="alert"]')
        ?.scrollIntoView({ behavior: "smooth", block: "center" }),
    );

  const goNext = async () => {
    const fields = STEPS[step].fields as readonly Path<AdmissionFormValues>[];
    const ok = fields.length === 0 || (await trigger([...fields], { shouldFocus: true }));
    if (!ok) {
      scrollToFirstError();
      return;
    }
    setCompleted((current) => new Set(current).add(step));
    goTo(Math.min(step + 1, STEPS.length - 1));
  };

  const goBack = () => setStep((current) => Math.max(0, current - 1));

  const errorFields = Object.keys(errors);
  const erroredSteps = stepsWithErrors(STEPS, errorFields);

  const submitAdmission = async (values: AdmissionFormValues) => {
    if (!activeBranch?.id) {
      toast.error("Select a branch from the header before admitting a patient");
      return;
    }
    const chiefComplaints = splitComplaints(values.chiefComplaints);
    const payload: CreateAdmissionDto = {
      patientId: values.patientId,
      doctorId: values.doctorId,
      branchId: activeBranch.id,
      departmentId: values.departmentId || undefined,
      bedId: values.bedId,
      admissionType: values.admissionType as CreateAdmissionDto["admissionType"],
      admittedOn: new Date(values.admittedOn).toISOString(),
      expectedDischarge: values.expectedDischarge || undefined,
      provisionalDiagnosis: values.provisionalDiagnosis,
      icdCode: values.icdCode.trim() || undefined,
      chiefComplaints: chiefComplaints.length ? chiefComplaints : undefined,
      referralSource: values.referralSource.trim() || undefined,
      paymentMode: values.paymentMode as CreateAdmissionDto["paymentMode"],
      insuranceProvider:
        values.paymentMode === "Insurance" ? values.insuranceProvider.trim() || undefined : undefined,
      policyNumber: values.paymentMode === "Insurance" ? values.policyNumber.trim() || undefined : undefined,
      advanceDeposit: values.advanceDeposit ? Number(values.advanceDeposit) : undefined,
      emergencyContact: values.emergencyContact,
      emergencyPhone: normalizePhoneForApi(values.emergencyPhone, phoneCurrency),
      relationship: values.relationship || undefined,
      notes: values.notes.trim() || undefined,
      consentObtained: values.consentObtained,
      consentGivenBy: values.consentGivenBy as CreateAdmissionDto["consentGivenBy"],
      consentSignerName: values.consentSignerName,
      isMlc: values.isMlc,
      ...(values.isMlc
        ? {
            mlcNumber: values.mlcNumber.trim(),
            mlcPoliceStation: values.mlcPoliceStation.trim(),
            mlcInformedOn: values.mlcInformedOn ? new Date(values.mlcInformedOn).toISOString() : undefined,
            mlcOfficerName: values.mlcOfficerName.trim() || undefined,
          }
        : {}),
      attendant: {
        name: values.attendantName,
        phone: normalizePhoneForApi(values.attendantPhone, phoneCurrency),
        relationship: values.attendantRelationship as CreateAdmissionDto["attendant"]["relationship"],
        gender: values.attendantGender as CreateAdmissionDto["attendant"]["gender"],
        age: Number(values.attendantAge),
        idProofType: values.attendantIdProofType as CreateAdmissionDto["attendant"]["idProofType"],
        idNumber: values.attendantIdNumber,
        address: values.attendantAddress,
      },
    };

    setIsSubmitting(true);
    try {
      // Save the last keystrokes so the admission can delete exactly this draft.
      let draftId = autosave.draftId;
      try {
        draftId = await autosave.flush();
      } catch {
        // Admitting does not depend on the draft being saved.
      }
      const result = await ipdAdmissionsService.createAdmission({
        ...payload,
        ...(draftId ? { draftId } : {}),
        ...(sourceAppointmentId ? { appointmentId: sourceAppointmentId } : {}),
      });
      autosave.forget();
      if (consentFile) {
        try {
          await ipdAdmissionsService.uploadConsentDocument(result.id, consentFile, {
            signedBy: values.consentGivenBy === "Attendant" ? "Attendant" : "Patient",
            signerName: values.consentSignerName,
          });
        } catch (uploadError) {
          // The admission is made; only the file is missing, and can be added
          // from the admission page.
          toast.warning(
            `Admitted, but the signed consent could not be uploaded${
              uploadError instanceof Error ? `: ${uploadError.message}` : ""
            }. Upload it from the admission.`,
          );
        }
      }
      onAdmitted(result);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Failed to create admission";
      toast.error(message);
      const field = serverErrorField(message);
      if (field) {
        setError(field, { type: "server", message });
        const owner = firstStepWithError(STEPS, [field]);
        if (owner >= 0) setStep(owner);
      }
      // Someone else took the bed between load and submit: show the picker
      // again with fresh beds rather than retrying a bed that is gone.
      if (field === "bedId") {
        setValue("bedId", "");
        setShowBedPicker(true);
        void loadBeds();
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleInvalid = (formErrors: FieldErrors<AdmissionFormValues>) => {
    const fields = Object.keys(formErrors);
    const owner = firstStepWithError(STEPS, fields);
    if (owner >= 0) {
      setStep(owner);
      scrollToFirstError();
      toast.error(`Please complete the ${STEPS[owner].title} step`, { position: "top-center" });
    } else {
      toast.error("Check the highlighted fields");
    }
  };

  const admit = handleFormSubmit(submitAdmission, handleInvalid);

  // ── Rail summaries ──
  const doctor = doctors.find((d) => d.id === formData.doctorId);
  const summaries: Record<string, ReactNode> = {
    patient: selectedPatient ? `${selectedPatient.name} · ${selectedPatient.patientNumber}` : undefined,
    admission: formData.admissionType
      ? [formData.admissionType, doctor?.fullName].filter(Boolean).join(" · ")
      : undefined,
    bed: selectedBed ? `${selectedBed.wardName} / ${selectedBed.bedNumber} · ${formatRupees(selectedBed.ratePerDay)}/day` : undefined,
    attendant: formData.attendantName
      ? [formData.attendantName, formData.attendantRelationship].filter(Boolean).join(" · ")
      : undefined,
    payment: formData.paymentMode
      ? [formData.paymentMode === "Cash" ? "Self pay" : formData.paymentMode, formData.advanceDeposit && `${formatRupees(Number(formData.advanceDeposit))} deposit`]
          .filter(Boolean)
          .join(" · ")
      : undefined,
  };

  const isLastStep = step === STEP.review;
  const stayDays = expectedStayDays(formData.admittedOn, formData.expectedDischarge);

  return (
    <>
      {/* ═══ Header ═══ */}
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-gray-200 bg-white px-5 py-3.5 dark:border-zinc-800 dark:bg-black">
        <div className="min-w-0">
          <h2 className="text-base text-gray-900 dark:text-white" style={{ fontWeight: 700 }}>
            New Admission
          </h2>
          <p className="truncate text-xs text-gray-500 dark:text-zinc-400">
            {selectedPatient
              ? `${selectedPatient.name} · ${selectedPatient.patientNumber}${activeBranch ? ` · ${activeBranch.name}` : ""}`
              : activeBranch
                ? `Admitting to ${activeBranch.name}`
                : "Admit a patient in a few short steps"}
          </p>
        </div>
        <div className="flex items-center gap-1">
          <DraftStatus status={autosave.status} savedAt={autosave.savedAt} />
          {(isDirty || resumed) && (
            <Button type="button" variant="ghost" size="sm" className="text-xs" onClick={() => void handleReset()} disabled={isSubmitting}>
              <RotateCcw className="mr-1.5 h-3.5 w-3.5" /> Start over
            </Button>
          )}
          <button
            type="button"
            onClick={requestClose}
            aria-label="Close"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md transition-colors hover:bg-gray-100 dark:hover:bg-zinc-800"
          >
            <X className="h-4 w-4 text-gray-500 dark:text-zinc-400" />
          </button>
        </div>
      </div>

      <form
        className="flex min-h-0 flex-1 flex-col"
        onSubmit={(e) => {
          e.preventDefault();
          if (isLastStep) void admit();
          else void goNext();
        }}
      >
        <div className="flex min-h-0 flex-1">
          {/* ═══ Step rail ═══ */}
          <aside className="hidden w-72 shrink-0 overflow-y-auto border-r border-gray-200 bg-gray-50 p-3 dark:border-zinc-800 dark:bg-zinc-950 lg:block">
            <StepRail
              steps={STEPS}
              current={step}
              completed={completed}
              errored={erroredSteps}
              summaries={summaries}
              canSelect={(index) => index <= reached}
              onSelect={setStep}
            />
            {selectedPatient && selectedPatient.allergies.length > 0 && (
              <div className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300">
                <div className="mb-1 flex items-center gap-1.5" style={{ fontWeight: 700 }}>
                  <AlertTriangle className="h-3.5 w-3.5" /> Allergies
                </div>
                {selectedPatient.allergies.join(", ")}
              </div>
            )}
          </aside>

          {/* ═══ Step content ═══ */}
          <div ref={contentRef} className="min-h-0 flex-1 overflow-y-auto bg-gray-50/60 dark:bg-zinc-950/40">
            <div className="mx-auto max-w-4xl px-4 py-5 md:px-8">
              <div className="mb-4 lg:hidden">
                <StepProgress steps={STEPS} current={step} errored={erroredSteps} />
              </div>

              {step === STEP.patient && (
                <>
                  <StepHeading title="Who is being admitted?" description="Search by name, phone or UHID. New to the hospital? Register them in a few seconds." />
                  {sourceAppointmentId && (
                    <div className="mb-4 flex items-start gap-2 rounded-xl border border-sky-200 bg-sky-50 p-3 text-sm text-sky-900 dark:border-sky-900 dark:bg-sky-950/40 dark:text-sky-200">
                      <Stethoscope className="mt-0.5 h-4 w-4 shrink-0" />
                      <span>
                        Started from an OPD consultation. The patient, doctor, department and
                        diagnosis are carried over - check them, then pick a bed and take consent
                        as usual.
                      </span>
                    </div>
                  )}
                  {drafts.length > 0 && !isDirty && !resumed && !selectedPatient && (
                    <DraftResumeList
                      drafts={drafts}
                      resumingId={resumingId}
                      onResume={(id) => void resumeDraft(id)}
                      onDelete={(id) => void deleteDraft(id)}
                    />
                  )}
                  {isLoadingPatientDetail ? (
                    <div className="flex items-center gap-2 rounded-xl border border-gray-200 bg-white p-6 text-sm text-gray-500 dark:border-zinc-800 dark:bg-black">
                      <Loader2 className="h-4 w-4 animate-spin" /> Loading patient details...
                    </div>
                  ) : selectedPatient ? (
                    <PatientCard patient={selectedPatient} onChange={handleClearPatient} reservedBed={reservedForPatient} />
                  ) : (
                    <PatientSearch
                      search={patientSearch}
                      onSearch={setPatientSearch}
                      results={searchResults}
                      isSearching={isSearchingPatients}
                      onSelect={handleSelectPatient}
                      onAddNew={() => setIsQuickAddOpen(true)}
                      error={errors.patientId?.message}
                    />
                  )}
                  {selectedPatient && errors.patientId?.message && (
                    <p role="alert" className="mt-2 text-xs text-red-600">{errors.patientId.message}</p>
                  )}
                </>
              )}

              {step === STEP.admission && (
                <>
                  <StepHeading title="Admission details" description="How the patient came in, who is treating them and why." />
                  <div className="space-y-4">
                    <ClinicalSection
                      bind={bind}
                      doctors={doctors}
                      doctorsLoaded={doctorsLoaded}
                      departments={departments}
                      showAdmittedOn
                      admittedOnForQuickDates={formData.admittedOn}
                    />
                    <MlcSection bind={bind} isEmergency={formData.admissionType === "Emergency"} />
                  </div>
                </>
              )}

              {step === STEP.bed && (
                <>
                  <StepHeading title="Choose a bed or room" description="Pick the building and floor, then a ward or room type. Choose a free bed, or a private room for the patient. The daily charge comes from the ward." />
                  {selectedBed && (
                    <div
                      className="mb-3 flex flex-wrap items-center gap-3 rounded-xl border-2 bg-white p-4 dark:bg-black"
                      style={{ borderColor: "var(--brand-primary)" }}
                    >
                      <span
                        className="flex h-10 w-10 items-center justify-center rounded-lg text-white"
                        style={{ backgroundColor: "var(--brand-primary)" }}
                      >
                        <BedDouble className="h-5 w-5" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 700 }}>
                          {selectedBed.wardName} / Bed {selectedBed.bedNumber}
                        </div>
                        <div className="truncate text-xs text-gray-500 dark:text-zinc-400">
                          {describeBed(selectedBed).split(" · ").slice(1).join(" · ")} · {selectedBed.category}
                        </div>
                      </div>
                      <div className="text-right">
                        <div className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 700 }}>
                          {formatRupees(selectedBed.ratePerDay)}
                        </div>
                        <div className="text-[0.6875rem] text-gray-500">per day</div>
                      </div>
                      {!showBedPicker && (
                        <Button type="button" variant="outline" size="sm" onClick={() => setShowBedPicker(true)}>
                          Change bed
                        </Button>
                      )}
                    </div>
                  )}
                  {selectedBed?.status === "Reserved" && selectedBed.reservedForPatientId !== formData.patientId && (
                    <p className="mb-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-300">
                      This bed is reserved for {selectedBed.reservedForPatientName ?? "another patient"}. Pick a different bed, or go back and select that patient.
                    </p>
                  )}
                  {errors.bedId?.message && (
                    <p role="alert" className="mb-3 text-xs text-red-600 dark:text-red-400">{errors.bedId.message}</p>
                  )}
                  {(showBedPicker || !selectedBed) && (
                    <BedPicker
                      beds={beds}
                      isLoading={isLoadingBeds}
                      value={formData.bedId}
                      onChange={handleSelectBed}
                      patientId={formData.patientId}
                    />
                  )}
                </>
              )}

              {step === STEP.attendant && (
                <>
                  <StepHeading title="Attendant & emergency contact" description="The person staying with the patient. Their ID is checked at the ward." />
                  <div className="space-y-4">
                    <FieldGroup title="Attendant">
                      <div className="grid gap-4 md:grid-cols-2">
                        <Field label="Full name" required error={errors.attendantName?.message}>
                          <Input
                            autoFocus
                            placeholder="e.g. Priya Sharma"
                            value={formData.attendantName}
                            onChange={(e) => setField("attendantName", e.target.value)}
                          />
                        </Field>
                        <Field label="Phone" required error={errors.attendantPhone?.message}>
                          <Input
                            type="tel"
                            inputMode="tel"
                            autoComplete="off"
                            placeholder="+91 98765 43211"
                            value={formData.attendantPhone}
                            onChange={(e) => setField("attendantPhone", formatPhoneForInput(e.target.value, phoneCurrency))}
                          />
                        </Field>
                        <Field label="Relationship to patient" required error={errors.attendantRelationship?.message} className="md:col-span-2">
                          <QuickChips
                            options={IPD_ATTENDANT_RELATIONSHIPS.map((r) => ({
                              label: r,
                              active: formData.attendantRelationship === r,
                              onClick: () => setField("attendantRelationship", r),
                            }))}
                          />
                        </Field>
                        <Field label="Gender" required error={errors.attendantGender?.message}>
                          <QuickChips
                            options={IPD_ATTENDANT_GENDERS.map((g) => ({
                              label: g,
                              active: formData.attendantGender === g,
                              onClick: () => setField("attendantGender", g),
                            }))}
                          />
                        </Field>
                        <Field label="Age" required error={errors.attendantAge?.message}>
                          <Input
                            type="number"
                            min={1}
                            max={120}
                            inputMode="numeric"
                            placeholder="e.g. 34"
                            value={formData.attendantAge}
                            onChange={(e) => setField("attendantAge", e.target.value)}
                            className="max-w-32"
                          />
                        </Field>
                        <Field label="ID proof" required error={errors.attendantIdProofType?.message} className="md:col-span-2">
                          <QuickChips
                            options={IPD_ATTENDANT_ID_PROOF_TYPES.map((t) => ({
                              label: t,
                              active: formData.attendantIdProofType === t,
                              onClick: () => setField("attendantIdProofType", t),
                            }))}
                          />
                        </Field>
                        <Field
                          label={formData.attendantIdProofType ? `${formData.attendantIdProofType} number` : "ID number"}
                          required
                          error={errors.attendantIdNumber?.message}
                        >
                          <Input
                            autoComplete="off"
                            disabled={!formData.attendantIdProofType}
                            placeholder={ID_NUMBER_PLACEHOLDERS[formData.attendantIdProofType] ?? "Pick the ID proof first"}
                            value={formData.attendantIdNumber}
                            onChange={(e) => setField("attendantIdNumber", e.target.value)}
                          />
                        </Field>
                        <Field label="Address" required error={errors.attendantAddress?.message}>
                          <Input
                            placeholder="House no., street, city"
                            value={formData.attendantAddress}
                            onChange={(e) => setField("attendantAddress", e.target.value)}
                          />
                        </Field>
                      </div>
                    </FieldGroup>

                    <FieldGroup
                      title="Emergency contact"
                      description={
                        selectedPatient?.emergencyContact && !emergencySameAsAttendant
                          ? "Filled in from the patient's record."
                          : "Who the hospital calls in an emergency."
                      }
                      aside={
                        <label className="flex cursor-pointer items-center gap-2 text-xs text-gray-700 dark:text-zinc-300">
                          Same as attendant
                          <Switch
                            checked={emergencySameAsAttendant}
                            onCheckedChange={(checked) => setEmergencySameAsAttendant(checked)}
                            aria-label="Emergency contact same as attendant"
                          />
                        </label>
                      }
                    >
                      <EmergencyContactFields
                        bind={bind}
                        disabled={emergencySameAsAttendant}
                        formatPhone={(value) => formatPhoneForInput(value, phoneCurrency)}
                      />
                    </FieldGroup>
                  </div>
                </>
              )}

              {step === STEP.payment && (
                <>
                  <StepHeading title="Payment & consent" description="How the stay is paid for, the deposit, and the general consent." />
                  <div className="space-y-4">
                    <PaymentSection
                      bind={bind}
                      estimate={selectedBed ? { ratePerDay: selectedBed.ratePerDay, days: stayDays } : null}
                      autoFilledFromRecord={Boolean(selectedPatient?.insuranceProvider)}
                    />
                    <FieldGroup title="Consent" description="General consent for admission & treatment. The signer signs the printed admission slip.">
                      <label
                        className={`flex cursor-pointer items-start gap-3 rounded-lg border p-3 ${
                          errors.consentObtained ? "border-red-300 dark:border-red-900" : "border-gray-200 dark:border-zinc-800"
                        } ${formData.consentObtained ? "bg-emerald-50 dark:bg-emerald-950/20" : ""}`}
                      >
                        <Checkbox
                          className="mt-0.5"
                          checked={formData.consentObtained}
                          onCheckedChange={(checked) => setField("consentObtained", checked === true)}
                        />
                        <span className="text-sm text-gray-900 dark:text-white">
                          General consent for admission &amp; treatment has been obtained <span className="text-red-500">*</span>
                        </span>
                      </label>
                      {errors.consentObtained?.message && (
                        <p role="alert" className="mt-1 text-xs text-red-600 dark:text-red-400">{errors.consentObtained.message}</p>
                      )}
                      <div className="mt-4 grid gap-4 md:grid-cols-2">
                        <Field label="Consent given by" required error={errors.consentGivenBy?.message}>
                          <ChoiceCards
                            ariaLabel="Consent given by"
                            columns={2}
                            value={formData.consentGivenBy}
                            onChange={handleConsentGiverChange}
                            options={[
                              { value: "Patient", label: "Patient", description: selectedPatient?.name },
                              { value: "Attendant", label: "Attendant", description: formData.attendantName || undefined },
                            ]}
                            invalid={!!errors.consentGivenBy}
                          />
                        </Field>
                        <Field label="Signer's name" required error={errors.consentSignerName?.message}>
                          <Input
                            placeholder="Name of the person signing"
                            value={formData.consentSignerName}
                            onChange={(e) => setField("consentSignerName", e.target.value)}
                          />
                        </Field>
                      </div>
                    </FieldGroup>
                    <FieldGroup
                      title="Signed consent form"
                      description="Optional now. If the form is already signed, attach the scan; otherwise upload it after admitting."
                    >
                      <input
                        ref={consentInputRef}
                        type="file"
                        accept={CONSENT_ACCEPT}
                        className="sr-only"
                        aria-label="Signed consent file"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (!file) return;
                          const problem = consentFileProblem(file);
                          if (problem) {
                            toast.error(problem);
                            e.target.value = "";
                            return;
                          }
                          setConsentFile(file);
                        }}
                      />
                      {consentFile ? (
                        <div className="flex items-center gap-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2.5 dark:border-emerald-900 dark:bg-emerald-950/20">
                          <FileCheck2 className="h-4 w-4 shrink-0 text-emerald-600" />
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
                              {consentFile.name}
                            </div>
                            <div className="text-xs text-gray-500 dark:text-zinc-400">
                              {formatFileSize(consentFile.size)} · uploaded when you admit the patient
                            </div>
                          </div>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => {
                              setConsentFile(null);
                              if (consentInputRef.current) consentInputRef.current.value = "";
                            }}
                          >
                            Remove
                          </Button>
                        </div>
                      ) : (
                        <Button type="button" variant="outline" size="sm" onClick={() => consentInputRef.current?.click()}>
                          <Upload className="mr-1.5 h-3.5 w-3.5" /> Attach signed form (PDF, JPEG or PNG)
                        </Button>
                      )}
                    </FieldGroup>
                    <FieldGroup title="Notes for the ward" description="Optional">
                      <Textarea
                        rows={3}
                        placeholder="e.g. Diabetic diet, wheelchair needed, fall risk"
                        value={formData.notes}
                        onChange={(e) => setField("notes", e.target.value)}
                      />
                    </FieldGroup>
                  </div>
                </>
              )}

              {step === STEP.review && (
                <ReviewStep
                  patient={selectedPatient}
                  values={formData}
                  doctorName={doctor?.fullName}
                  departmentName={departments.find((d) => d.id === formData.departmentId)?.name}
                  bed={selectedBed}
                  stayDays={stayDays}
                  emergencySameAsAttendant={emergencySameAsAttendant}
                  erroredSteps={erroredSteps}
                  onEdit={setStep}
                />
              )}
            </div>
          </div>
        </div>

        {/* ═══ Footer ═══ */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-t border-gray-200 bg-white px-5 py-3 dark:border-zinc-800 dark:bg-black">
          <Button type="button" variant="outline" onClick={step === 0 ? requestClose : goBack} disabled={isSubmitting}>
            {step === 0 ? (
              "Cancel"
            ) : (
              <>
                <ArrowLeft className="mr-1.5 h-4 w-4" /> Back
              </>
            )}
          </Button>
          <span className="hidden text-xs text-gray-500 dark:text-zinc-400 sm:block">
            Step {step + 1} of {STEPS.length}
            {!isLastStep && <span className="ml-2 text-gray-400">Press Enter to continue</span>}
          </span>
          <Button
            type="submit"
            disabled={isSubmitting || (step === STEP.patient && isLoadingPatientDetail)}
            className="text-white"
            style={{ backgroundColor: "var(--brand-primary)" }}
          >
            {isSubmitting ? (
              <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
            ) : isLastStep ? (
              <Check className="mr-1.5 h-4 w-4" />
            ) : null}
            {isLastStep ? "Admit patient" : `Next: ${STEPS[step + 1].title}`}
            {!isLastStep && <ArrowRight className="ml-1.5 h-4 w-4" />}
          </Button>
        </div>
      </form>

      <QuickAddPatientDialog
        open={isQuickAddOpen}
        onOpenChange={setIsQuickAddOpen}
        defaultName={/^\d/.test(patientSearch.trim()) ? undefined : patientSearch.trim() || undefined}
        defaultPhone={/^\d/.test(patientSearch.trim()) ? patientSearch.trim() : undefined}
        onCreated={handleQuickAdded}
      />
      <ConfirmDiscard
        open={confirmClose}
        title="Discard this admission?"
        description="Save it as a draft to finish later, or discard what you've entered."
        confirmLabel="Discard"
        secondaryLabel="Save draft & close"
        onCancel={() => setConfirmClose(false)}
        onSecondary={() => void saveDraftAndClose()}
        onConfirm={() => {
          setConfirmClose(false);
          void discardDraftQuietly();
          onClose();
        }}
      />
    </>
  );
}

// ─── Patient step ────────────────────────────────────────────────────────────

function PatientSearch({
  search,
  onSearch,
  results,
  isSearching,
  onSelect,
  onAddNew,
  error,
}: {
  search: string;
  onSearch: (value: string) => void;
  results: PatientListItem[];
  isSearching: boolean;
  onSelect: (patient: PatientListItem) => void;
  onAddNew: () => void;
  error?: string;
}) {
  const term = search.trim();
  return (
    <div className="space-y-3">
      <div className="relative">
        <Search className="absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-gray-400" />
        <Input
          autoFocus
          aria-label="Search patient"
          placeholder="Name, phone number or UHID"
          value={search}
          onChange={(e) => onSearch(e.target.value)}
          onKeyDown={(e) => {
            // Enter picks the top match instead of moving to the next step.
            if (e.key === "Enter") {
              e.preventDefault();
              if (results[0]) onSelect(results[0]);
            }
          }}
          className={`h-12 pl-12 text-base ${error ? "border-red-400" : ""}`}
        />
        {isSearching && <Loader2 className="absolute right-4 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-gray-400" />}
      </div>
      {error && !term && <p role="alert" className="text-xs text-red-600 dark:text-red-400">{error}</p>}

      {term.length >= 2 && (
        <div className="overflow-hidden rounded-xl border border-gray-200 bg-white dark:border-zinc-800 dark:bg-black">
          {results.length > 0 ? (
            results.map((patient, index) => (
              <button
                key={patient.id}
                type="button"
                onClick={() => onSelect(patient)}
                className="flex w-full items-center gap-3 border-b border-gray-100 px-4 py-3 text-left transition-colors last:border-b-0 hover:bg-gray-50 dark:border-zinc-900 dark:hover:bg-zinc-900"
              >
                <Avatar className="h-9 w-9 shrink-0">
                  <AvatarFallback className="text-xs text-white" style={{ backgroundColor: "var(--brand-primary)" }}>
                    {initials(patient.name)}
                  </AvatarFallback>
                </Avatar>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
                    {patient.name}
                  </div>
                  <div className="truncate text-xs text-gray-500 dark:text-zinc-400">
                    UHID {patient.patientNumber} · {patient.gender}
                    {patient.age != null ? `, ${patient.age}y` : ""} · {patient.phone}
                  </div>
                </div>
                {patient.bloodGroup && (
                  <span className="rounded border border-red-200 px-1.5 text-[0.625rem] text-red-600 dark:border-red-900 dark:text-red-400">
                    {patient.bloodGroup}
                  </span>
                )}
                {index === 0 && <span className="hidden text-[0.625rem] text-gray-400 sm:block">Enter ↵</span>}
                <ChevronRight className="h-4 w-4 text-gray-400" />
              </button>
            ))
          ) : isSearching ? (
            <div className="flex items-center justify-center gap-2 px-4 py-8 text-sm text-gray-500">
              <Loader2 className="h-4 w-4 animate-spin" /> Searching...
            </div>
          ) : (
            <div className="px-4 py-8 text-center">
              <User className="mx-auto mb-2 h-8 w-8 text-gray-300 dark:text-zinc-600" />
              <p className="text-sm text-gray-700 dark:text-zinc-300">No patient matches “{term}”</p>
              <p className="mt-0.5 text-xs text-gray-500 dark:text-zinc-400">Check the spelling, or register them as a new patient.</p>
            </div>
          )}
        </div>
      )}

      <button
        type="button"
        onClick={onAddNew}
        className="flex w-full items-center gap-3 rounded-xl border-2 border-dashed border-gray-300 bg-white px-4 py-3.5 text-left transition-colors hover:border-gray-400 dark:border-zinc-700 dark:bg-black dark:hover:border-zinc-500"
      >
        <span className="flex h-9 w-9 items-center justify-center rounded-full bg-gray-100 dark:bg-zinc-900">
          <UserPlus className="h-4 w-4" style={{ color: "var(--brand-primary)" }} />
        </span>
        <span>
          <span className="block text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
            Register a new patient
          </span>
          <span className="block text-xs text-gray-500 dark:text-zinc-400">
            {term ? `Starts with “${term}” filled in` : "Name, phone and a few basics"}
          </span>
        </span>
      </button>
    </div>
  );
}

function PatientCard({
  patient,
  onChange,
  reservedBed,
}: {
  patient: PatientDetail;
  onChange: () => void;
  reservedBed: IpdBedResponseDto | null;
}) {
  return (
    <div className="space-y-3">
      <div
        className="rounded-xl border-2 bg-white p-5 dark:bg-black"
        style={{ borderColor: "var(--brand-primary)" }}
      >
        <div className="flex items-start gap-4">
          <Avatar className="h-14 w-14 shrink-0">
            <AvatarFallback className="text-lg text-white" style={{ backgroundColor: "var(--brand-primary)" }}>
              {initials(patient.name)}
            </AvatarFallback>
          </Avatar>
          <div className="min-w-0 flex-1">
            <div className="text-lg text-gray-900 dark:text-white" style={{ fontWeight: 700 }}>
              {patient.name}
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-gray-600 dark:text-zinc-400">
              <span className="flex items-center gap-1">
                <User className="h-3.5 w-3.5" /> UHID {patient.patientNumber}
              </span>
              <span>
                {patient.gender}
                {patient.age != null ? `, ${patient.age} yrs` : ""}
              </span>
              {patient.bloodGroup && (
                <span className="flex items-center gap-1">
                  <Droplets className="h-3.5 w-3.5 text-red-500" /> {patient.bloodGroup}
                </span>
              )}
              <span className="flex items-center gap-1">
                <Phone className="h-3.5 w-3.5" /> {patient.phone}
              </span>
            </div>
            {patient.medicalHistory.length > 0 && (
              <div className="mt-2 text-xs text-gray-500 dark:text-zinc-400">
                History: {patient.medicalHistory.join(", ")}
              </div>
            )}
          </div>
          <Button type="button" variant="outline" size="sm" onClick={onChange}>
            Change
          </Button>
        </div>
      </div>
      {patient.allergies.length > 0 && (
        <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            <span style={{ fontWeight: 700 }}>Allergies:</span> {patient.allergies.join(", ")}
          </span>
        </div>
      )}
      {reservedBed && (
        <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-300">
          <BedDouble className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            Bed <span style={{ fontWeight: 700 }}>{reservedBed.wardName} / {reservedBed.bedNumber}</span> is reserved for this patient and has been picked for you.
          </span>
        </div>
      )}
    </div>
  );
}

// ─── Review step ─────────────────────────────────────────────────────────────

function ReviewStep({
  patient,
  values,
  doctorName,
  departmentName,
  bed,
  stayDays,
  emergencySameAsAttendant,
  erroredSteps,
  onEdit,
}: {
  patient: PatientDetail | null;
  values: AdmissionFormValues;
  doctorName?: string;
  departmentName?: string;
  bed: IpdBedResponseDto | null;
  stayDays: number | null;
  emergencySameAsAttendant: boolean;
  erroredSteps: Set<number>;
  onEdit: (step: number) => void;
}) {
  const card = (title: string, stepIndex: number, rows: ReactNode) => (
    <section
      className={`rounded-xl border bg-white p-4 dark:bg-black ${
        erroredSteps.has(stepIndex) ? "border-red-300 dark:border-red-900" : "border-gray-200 dark:border-zinc-800"
      }`}
    >
      <div className="mb-1 flex items-center justify-between">
        <h4 className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 700 }}>
          {title}
        </h4>
        <Button type="button" variant="ghost" size="sm" className="h-7 text-xs" onClick={() => onEdit(stepIndex)}>
          <Pencil className="mr-1 h-3 w-3" /> Edit
        </Button>
      </div>
      <div className="divide-y divide-gray-100 dark:divide-zinc-900">{rows}</div>
    </section>
  );
  const complaints = splitComplaints(values.chiefComplaints);
  return (
    <>
      <StepHeading title="Review & admit" description="Check everything once. Use Edit to fix anything before admitting." />
      {(values.isMlc || (patient?.allergies.length ?? 0) > 0) && (
        <div className="mb-4 space-y-2">
          {values.isMlc && (
            <div className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300">
              <AlertTriangle className="h-3.5 w-3.5" /> Medico-legal case · {values.mlcNumber} · {values.mlcPoliceStation}
            </div>
          )}
          {patient && patient.allergies.length > 0 && (
            <div className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300">
              <ShieldAlert className="h-3.5 w-3.5" /> Allergies: {patient.allergies.join(", ")}
            </div>
          )}
        </div>
      )}
      <div className="grid gap-3 md:grid-cols-2">
        {card(
          "Patient",
          STEP.patient,
          <>
            <ReviewRow label="Name" value={patient?.name} />
            <ReviewRow label="UHID" value={patient?.patientNumber} />
            <ReviewRow label="Age / gender" value={patient ? `${patient.age ?? "—"} / ${patient.gender}` : ""} />
            <ReviewRow label="Phone" value={patient?.phone} />
          </>,
        )}
        {card(
          "Bed",
          STEP.bed,
          <>
            <ReviewRow label="Ward / bed" value={bed ? `${bed.wardName} / ${bed.bedNumber}` : ""} />
            <ReviewRow label="Room" value={bed ? `${bed.roomName} · ${bed.floorName}` : ""} />
            <ReviewRow label="Rate" value={bed ? `${formatRupees(bed.ratePerDay)} / day` : ""} />
            <ReviewRow
              label="Est. bed charges"
              value={bed && stayDays ? `${formatRupees(bed.ratePerDay * stayDays)} for ${stayDays} days` : "Set an expected discharge to estimate"}
            />
          </>,
        )}
        {card(
          "Admission",
          STEP.admission,
          <>
            <ReviewRow label="Type" value={values.admissionType} />
            <ReviewRow label="Admitted on" value={formatDateTime(values.admittedOn)} />
            <ReviewRow label="Expected discharge" value={formatDate(values.expectedDischarge)} />
            <ReviewRow label="Doctor" value={doctorName} />
            <ReviewRow label="Department" value={departmentName} />
            <ReviewRow label="Diagnosis" value={[values.provisionalDiagnosis, values.icdCode && `(${values.icdCode})`].filter(Boolean).join(" ")} />
            <ReviewRow label="Complaints" value={complaints.join(", ")} />
            <ReviewRow label="Referral" value={values.referralSource} />
          </>,
        )}
        {card(
          "Attendant & contact",
          STEP.attendant,
          <>
            <ReviewRow label="Attendant" value={[values.attendantName, values.attendantRelationship].filter(Boolean).join(" · ")} />
            <ReviewRow label="Phone" value={values.attendantPhone} />
            <ReviewRow label="ID proof" value={values.attendantIdProofType && `${values.attendantIdProofType} ····${values.attendantIdNumber.replace(/[\s-]/g, "").slice(-4)}`} />
            <ReviewRow
              label="Emergency contact"
              value={emergencySameAsAttendant ? "Same as attendant" : [values.emergencyContact, values.emergencyPhone].filter(Boolean).join(" · ")}
            />
          </>,
        )}
        {card(
          "Payment & consent",
          STEP.payment,
          <>
            <ReviewRow
              label="Payment"
              value={[values.paymentMode === "Cash" ? "Self pay" : values.paymentMode, values.paymentMode === "Insurance" && values.insuranceProvider]
                .filter(Boolean)
                .join(" · ")}
            />
            <ReviewRow label="Advance deposit" value={values.advanceDeposit ? formatRupees(Number(values.advanceDeposit)) : "None"} />
            <ReviewRow
              label="Consent"
              value={values.consentObtained ? `Given by ${values.consentGivenBy.toLowerCase()} · ${values.consentSignerName}` : <span className="text-red-600">Not recorded</span>}
            />
            <ReviewRow label="Notes" value={values.notes} />
          </>,
        )}
      </div>
    </>
  );
}

/**
 * Deep-link entry point (`/ipd/admissions/new`). Renders the same modal
 * content as the IPD dashboard's "New Admission" action, always open, so a
 * bookmarked or shared link still works instead of diverging into its own
 * full-page form.
 */
export function NewAdmissionRoutePage() {
  const { navigateTo } = useTenantDashboardContext();
  const [open, setOpen] = useState(true);
  const [admitted, setAdmitted] = useState<AdmissionResponseDto | null>(null);
  /*
   * `?draft=` is how "Admit" on an OPD consultation hands the prefilled draft
   * over (BR-02.2). Read from the address bar rather than through a router
   * hook, because this page is rendered inside the dashboard shell.
   */
  const [initialDraftId, setInitialDraftId] = useState<string | undefined>();
  useEffect(() => {
    if (typeof window === "undefined") return;
    const draft = new URLSearchParams(window.location.search).get("draft");
    if (draft) setInitialDraftId(draft);
  }, []);

  const goToAdmissions = () => navigateTo("/ipd/admissions");

  return (
    <>
      <Dialog
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next) goToAdmissions();
        }}
      >
        <DialogContent
          showCloseButton={false}
          className="flex h-[92dvh] w-[min(1280px,96vw)] max-w-none flex-col gap-0 overflow-hidden p-0 sm:max-w-none"
          // A half-filled admission is only closed through its own Cancel / X,
          // which asks before discarding.
          onEscapeKeyDown={(e) => e.preventDefault()}
          onInteractOutside={(e) => e.preventDefault()}
        >
          <DialogTitle className="sr-only">New Admission</DialogTitle>
          <DialogDescription className="sr-only">
            Admit a patient step by step: patient, admission details, bed, attendant, payment and consent.
          </DialogDescription>
          {open ? (
            <NewAdmissionModal
              onClose={() => {
                setOpen(false);
                goToAdmissions();
              }}
              onAdmitted={(result) => {
                setOpen(false);
                setAdmitted(result);
              }}
              initialDraftId={initialDraftId}
            />
          ) : null}
        </DialogContent>
      </Dialog>
      <AdmissionSuccessDialog
        admission={admitted}
        onClose={() => {
          setAdmitted(null);
          goToAdmissions();
        }}
      />
    </>
  );
}
