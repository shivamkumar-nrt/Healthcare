"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { ArrowLeft, ArrowRight, BedDouble, Check, Loader2, X } from "lucide-react";
import { toast } from "sonner";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { useTenantPhoneCurrency } from "@/hooks/use-tenant-phone-currency";
import {
  formatPhoneForInput,
  isPhoneValidForCurrency,
  normalizePhoneForApi,
} from "@/lib/phone-format";
import { bookingService, type BookingProvider } from "@/services/booking.service";
import { departmentsService, type DepartmentOption } from "@/services/departments.service";
import {
  ipdAdmissionsService,
  type AdmissionResponseDto,
  type UpdateAdmissionDto,
} from "@/services/ipd-admissions.service";
import {
  EDIT_ADMISSION_STEPS,
  firstStepWithError,
  splitComplaints,
  stepsWithErrors,
} from "./admission-stepper/steps";
import { ConfirmDiscard, FieldGroup, StepHeading, StepProgress, StepRail } from "./admission-stepper/ui";
import {
  ClinicalSection,
  EmergencyContactFields,
  MlcSection,
  PaymentSection,
  type Binder,
} from "./admission-stepper/sections";

const STEPS = EDIT_ADMISSION_STEPS;
const REVIEW_STEP = STEPS.length - 1;

function createEditSchema(phoneCurrency: string, admittedOnDate: string) {
  return z
    .object({
      doctorId: z.string().min(1, "Select the admitting doctor"),
      departmentId: z.string(),
      admissionType: z.string().min(1, "Select an admission type"),
      expectedDischarge: z.string(),
      provisionalDiagnosis: z.string().trim().min(1, "Enter a provisional diagnosis"),
      icdCode: z.string(),
      chiefComplaints: z.string(),
      referralSource: z.string(),
      paymentMode: z.string().min(1, "Select a payment mode"),
      insuranceProvider: z.string(),
      policyNumber: z.string(),
      advanceDeposit: z
        .string()
        .refine((v) => !v || (Number.isFinite(Number(v)) && Number(v) >= 0), "Enter a valid deposit amount"),
      totalCharges: z
        .string()
        .refine((v) => !v || (Number.isFinite(Number(v)) && Number(v) >= 0), "Enter a valid amount"),
      emergencyContact: z.string().trim().min(1, "Enter an emergency contact name"),
      emergencyPhone: z
        .string()
        .refine((v) => isPhoneValidForCurrency(v, phoneCurrency), "Enter a valid emergency contact phone number"),
      relationship: z.string(),
      notes: z.string(),
      isMlc: z.boolean(),
      mlcNumber: z.string(),
      mlcPoliceStation: z.string(),
      mlcInformedOn: z.string(),
      mlcOfficerName: z.string(),
    })
    .superRefine((values, ctx) => {
      if (values.expectedDischarge && values.expectedDischarge < admittedOnDate) {
        ctx.addIssue({
          code: "custom",
          path: ["expectedDischarge"],
          message: "Expected discharge can't be before admission",
        });
      }
      if (!values.isMlc) return;
      if (!values.mlcNumber.trim()) {
        ctx.addIssue({ code: "custom", path: ["mlcNumber"], message: "Enter the MLC number" });
      }
      if (!values.mlcPoliceStation.trim()) {
        ctx.addIssue({ code: "custom", path: ["mlcPoliceStation"], message: "Enter the police station" });
      }
    });
}

type EditValues = z.infer<ReturnType<typeof createEditSchema>>;
type EditField = keyof EditValues;

function toLocalDateTimeInput(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function toValues(a: AdmissionResponseDto, phoneCurrency: string): EditValues {
  return {
    doctorId: a.doctorId,
    departmentId: a.departmentId ?? "",
    admissionType: a.admissionType,
    expectedDischarge: a.expectedDischarge ? a.expectedDischarge.slice(0, 10) : "",
    provisionalDiagnosis: a.provisionalDiagnosis,
    icdCode: a.icdCode ?? "",
    chiefComplaints: (a.chiefComplaints ?? []).join(", "),
    referralSource: a.referralSource ?? "",
    paymentMode: a.paymentMode,
    insuranceProvider: a.insuranceProvider ?? "",
    policyNumber: a.policyNumber ?? "",
    advanceDeposit: String(a.advanceDeposit ?? 0),
    totalCharges: String(a.totalCharges ?? 0),
    emergencyContact: a.emergencyContact,
    emergencyPhone: formatPhoneForInput(a.emergencyPhone, phoneCurrency),
    relationship: a.relationship ?? "",
    notes: a.notes ?? "",
    isMlc: a.isMlc,
    mlcNumber: a.mlcNumber ?? "",
    mlcPoliceStation: a.mlcPoliceStation ?? "",
    mlcInformedOn: toLocalDateTimeInput(a.mlcInformedOn),
    mlcOfficerName: a.mlcOfficerName ?? "",
  };
}

/** Maps an API rejection onto the field it names. */
function serverErrorField(message: string): EditField | null {
  const m = message.toLowerCase().replace(/[\s.]/g, "");
  const rules: Array<[string, EditField]> = [
    ["mlcnumber", "mlcNumber"],
    ["mlcpolicestation", "mlcPoliceStation"],
    ["doctor", "doctorId"],
    ["department", "departmentId"],
    ["emergencyphone", "emergencyPhone"],
    ["emergencycontact", "emergencyContact"],
    ["diagnosis", "provisionalDiagnosis"],
    ["deposit", "advanceDeposit"],
  ];
  return rules.find(([needle]) => m.includes(needle))?.[1] ?? null;
}

const FIELD_LABELS: Record<EditField, string> = {
  doctorId: "Admitting doctor",
  departmentId: "Department",
  admissionType: "Admission type",
  expectedDischarge: "Expected discharge",
  provisionalDiagnosis: "Diagnosis",
  icdCode: "ICD code",
  chiefComplaints: "Chief complaints",
  referralSource: "Referral",
  paymentMode: "Payment mode",
  insuranceProvider: "Insurance provider",
  policyNumber: "Policy number",
  advanceDeposit: "Advance deposit",
  totalCharges: "Total charges",
  emergencyContact: "Emergency contact",
  emergencyPhone: "Emergency phone",
  relationship: "Relationship",
  notes: "Notes",
  isMlc: "Medico-legal case",
  mlcNumber: "MLC number",
  mlcPoliceStation: "Police station",
  mlcInformedOn: "Police informed on",
  mlcOfficerName: "Officer / brought by",
};

export interface EditAdmissionDialogProps {
  /** The admission being edited; the dialog is closed while this is null. */
  admission: AdmissionResponseDto | null;
  onClose: () => void;
  onSaved: (updated: AdmissionResponseDto) => void;
}

export function EditAdmissionDialog({ admission, onClose, onSaved }: EditAdmissionDialogProps) {
  return (
    <Dialog open={admission !== null} onOpenChange={(next) => !next && onClose()}>
      <DialogContent
        showCloseButton={false}
        className="flex h-[88dvh] w-[min(1120px,96vw)] max-w-none flex-col gap-0 overflow-hidden p-0 sm:max-w-none"
        // Unsaved edits are only dropped through Cancel / X, which ask first.
        onEscapeKeyDown={(e) => e.preventDefault()}
        onInteractOutside={(e) => e.preventDefault()}
      >
        <DialogTitle className="sr-only">Edit Admission</DialogTitle>
        <DialogDescription className="sr-only">
          Edit the clinical, payment and contact details of an active admission.
        </DialogDescription>
        {admission ? <EditAdmissionForm admission={admission} onClose={onClose} onSaved={onSaved} /> : null}
      </DialogContent>
    </Dialog>
  );
}

/**
 * Editing as tabs: Clinical, Payment, Contact & Notes, and a review of what
 * changed. Any tab can be opened in any order, and Save works from every tab.
 */
function EditAdmissionForm({
  admission,
  onClose,
  onSaved,
}: {
  admission: AdmissionResponseDto;
  onClose: () => void;
  onSaved: (updated: AdmissionResponseDto) => void;
}) {
  const phoneCurrency = useTenantPhoneCurrency();
  const admittedOnDate = toLocalDateTimeInput(admission.admittedOn).slice(0, 10);
  const schema = useMemo(() => createEditSchema(phoneCurrency, admittedOnDate), [phoneCurrency, admittedOnDate]);
  const initialValues = useMemo(() => toValues(admission, phoneCurrency), [admission, phoneCurrency]);
  const {
    watch,
    setValue,
    setError,
    handleSubmit,
    formState: { errors, isDirty },
  } = useForm<EditValues>({
    resolver: zodResolver(schema),
    defaultValues: initialValues,
  });
  const values = watch();
  const [doctors, setDoctors] = useState<BookingProvider[]>([]);
  const [departments, setDepartments] = useState<DepartmentOption[]>([]);
  const [isSaving, setIsSaving] = useState(false);
  const [step, setStep] = useState(0);
  const [confirmClose, setConfirmClose] = useState(false);
  const contentRef = useRef<HTMLDivElement>(null);

  const bind: Binder<string> = {
    value: (name) => String(values[name as EditField] ?? ""),
    checked: (name) => Boolean(values[name as EditField]),
    set: (name, value) =>
      setValue(name as EditField, value as never, {
        shouldDirty: true,
        shouldValidate: Boolean(errors[name as EditField]),
      }),
    error: (name) => errors[name as EditField]?.message,
  };

  useEffect(() => {
    bookingService
      .listProviders({ type: "doctor", branchId: admission.branchId })
      .then(setDoctors)
      .catch((error) => toast.error(error instanceof Error ? error.message : "Failed to load doctors"));
    departmentsService
      .getDepartmentOptions()
      .then(setDepartments)
      .catch((error) => toast.error(error instanceof Error ? error.message : "Failed to load departments"));
  }, [admission.branchId]);

  useEffect(() => {
    contentRef.current?.scrollTo({ top: 0 });
  }, [step]);

  // The current doctor stays selectable even if the provider list omits them.
  const doctorOptions = useMemo(
    () =>
      doctors.some((d) => d.id === admission.doctorId)
        ? doctors
        : [
            {
              id: admission.doctorId,
              fullName: admission.doctorName,
              departmentId: admission.departmentId,
            } as BookingProvider,
            ...doctors,
          ],
    [doctors, admission.doctorId, admission.doctorName, admission.departmentId],
  );

  const displayValue = (field: EditField, v: EditValues): string => {
    const raw = v[field];
    if (field === "isMlc") return raw ? "Yes" : "No";
    if (field === "doctorId") return doctorOptions.find((d) => d.id === raw)?.fullName ?? "";
    if (field === "departmentId") return departments.find((d) => d.id === raw)?.name ?? (raw ? "" : "Any");
    if (field === "paymentMode") return raw === "Cash" ? "Self pay" : String(raw);
    if (field === "advanceDeposit" || field === "totalCharges") return raw ? `₹${Number(raw).toLocaleString("en-IN")}` : "₹0";
    if (field === "expectedDischarge" && raw) {
      return new Date(String(raw)).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
    }
    if (field === "mlcInformedOn" && raw) {
      return new Date(String(raw)).toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
    }
    return String(raw ?? "");
  };
  const changes = (Object.keys(FIELD_LABELS) as EditField[])
    .filter((field) => {
      const before = initialValues[field];
      const after = values[field];
      if (field === "chiefComplaints") {
        return splitComplaints(String(before)).join("|") !== splitComplaints(String(after)).join("|");
      }
      return typeof before === "string" ? before.trim() !== String(after).trim() : before !== after;
    })
    .map((field) => ({
      field,
      label: FIELD_LABELS[field],
      before: displayValue(field, initialValues),
      after: displayValue(field, values),
    }));

  const erroredSteps = stepsWithErrors(STEPS, Object.keys(errors));

  const submit = handleSubmit(
    async (v) => {
      const chiefComplaints = splitComplaints(v.chiefComplaints);
      const isInsurance = v.paymentMode === "Insurance";
      const payload: UpdateAdmissionDto = {
        doctorId: v.doctorId,
        departmentId: v.departmentId || null,
        admissionType: v.admissionType as UpdateAdmissionDto["admissionType"],
        expectedDischarge: v.expectedDischarge || null,
        provisionalDiagnosis: v.provisionalDiagnosis.trim(),
        icdCode: v.icdCode.trim() || null,
        chiefComplaints: chiefComplaints.length ? chiefComplaints : null,
        referralSource: v.referralSource.trim() || null,
        paymentMode: v.paymentMode as UpdateAdmissionDto["paymentMode"],
        insuranceProvider: isInsurance ? v.insuranceProvider.trim() || null : null,
        policyNumber: isInsurance ? v.policyNumber.trim() || null : null,
        advanceDeposit: v.advanceDeposit ? Number(v.advanceDeposit) : 0,
        totalCharges: v.totalCharges ? Number(v.totalCharges) : 0,
        emergencyContact: v.emergencyContact.trim(),
        emergencyPhone: normalizePhoneForApi(v.emergencyPhone, phoneCurrency),
        relationship: v.relationship.trim() || null,
        notes: v.notes.trim() || null,
        isMlc: v.isMlc,
        ...(v.isMlc
          ? {
              mlcNumber: v.mlcNumber.trim(),
              mlcPoliceStation: v.mlcPoliceStation.trim(),
              mlcInformedOn: v.mlcInformedOn ? new Date(v.mlcInformedOn).toISOString() : null,
              mlcOfficerName: v.mlcOfficerName.trim() || null,
            }
          : {}),
      };

      setIsSaving(true);
      try {
        const updated = await ipdAdmissionsService.updateAdmission(admission.id, payload);
        toast.success("Admission updated");
        onSaved(updated);
      } catch (error) {
        const message = error instanceof Error ? error.message : "Failed to update admission";
        toast.error(message);
        const field = serverErrorField(message);
        if (field) {
          setError(field, { type: "server", message });
          const owner = firstStepWithError(STEPS, [field]);
          if (owner >= 0) setStep(owner);
        }
      } finally {
        setIsSaving(false);
      }
    },
    (formErrors) => {
      const owner = firstStepWithError(STEPS, Object.keys(formErrors));
      if (owner >= 0) setStep(owner);
      toast.error(owner >= 0 ? `Please fix the ${STEPS[owner].title} tab` : "Check the highlighted fields", {
        position: "top-center",
      });
    },
  );

  const requestClose = () => {
    if (isDirty && !isSaving) setConfirmClose(true);
    else onClose();
  };

  const isReview = step === REVIEW_STEP;

  return (
    <>
      <div className="flex shrink-0 items-center justify-between gap-3 border-b border-gray-200 bg-white px-5 py-3.5 dark:border-zinc-800 dark:bg-black">
        <div className="min-w-0">
          <h2 className="text-base text-gray-900 dark:text-white" style={{ fontWeight: 700 }}>
            Edit Admission
          </h2>
          <p className="flex flex-wrap items-center gap-x-2 text-xs text-gray-500 dark:text-zinc-400">
            <span className="text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>{admission.patientName}</span>
            <span>{admission.admissionNumber}</span>
            <span className="flex items-center gap-1">
              <BedDouble className="h-3 w-3" /> {admission.ward} / {admission.bedNumber}
            </span>
          </p>
        </div>
        <button
          type="button"
          onClick={requestClose}
          aria-label="Close"
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md transition-colors hover:bg-gray-100 dark:hover:bg-zinc-800"
        >
          <X className="h-4 w-4 text-gray-500 dark:text-zinc-400" />
        </button>
      </div>

      <form
        className="flex min-h-0 flex-1 flex-col"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <div className="flex min-h-0 flex-1">
          <aside className="hidden w-64 shrink-0 overflow-y-auto border-r border-gray-200 bg-gray-50 p-3 dark:border-zinc-800 dark:bg-zinc-950 lg:block">
            <StepRail
              steps={STEPS}
              current={step}
              completed={new Set()}
              errored={erroredSteps}
              summaries={{ review: changes.length ? `${changes.length} change${changes.length > 1 ? "s" : ""}` : "No changes yet" }}
              canSelect={() => true}
              onSelect={setStep}
            />
            <p className="mt-4 px-3 text-[0.6875rem] leading-relaxed text-gray-500 dark:text-zinc-400">
              The patient, bed and attendant aren&apos;t changed here. To move the patient, use <b>Transfer Bed</b>.
            </p>
          </aside>

          <div ref={contentRef} className="min-h-0 flex-1 overflow-y-auto bg-gray-50/60 dark:bg-zinc-950/40">
            <div className="mx-auto max-w-4xl px-4 py-5 md:px-8">
              <div className="mb-4 space-y-3 lg:hidden">
                <StepProgress steps={STEPS} current={step} errored={erroredSteps} />
                <div className="flex gap-1 overflow-x-auto">
                  {STEPS.map((s, index) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => setStep(index)}
                      className={`shrink-0 rounded-full border px-3 py-1 text-xs ${
                        index === step ? "border-transparent text-white" : "border-gray-200 text-gray-600 dark:border-zinc-700 dark:text-zinc-300"
                      }`}
                      style={index === step ? { backgroundColor: "var(--brand-primary)" } : undefined}
                    >
                      {s.title}
                    </button>
                  ))}
                </div>
              </div>

              {step === 0 && (
                <>
                  <StepHeading title="Clinical" description="Doctor, diagnosis, expected discharge and MLC." />
                  <div className="space-y-4">
                    <ClinicalSection
                      bind={bind}
                      doctors={doctorOptions}
                      departments={departments}
                      showAdmittedOn={false}
                      admittedOnForQuickDates={toLocalDateTimeInput(new Date().toISOString())}
                      minExpectedDischarge={admittedOnDate}
                    />
                    <MlcSection bind={bind} isEmergency={values.admissionType === "Emergency"} />
                  </div>
                </>
              )}

              {step === 1 && (
                <>
                  <StepHeading title="Payment" description="Payment mode, insurance and amounts." />
                  <PaymentSection
                    bind={bind}
                    showTotalCharges
                    estimate={admission.ratePerDay ? { ratePerDay: admission.ratePerDay, days: null } : null}
                  />
                </>
              )}

              {step === 2 && (
                <>
                  <StepHeading title="Contact & notes" description="Who to call in an emergency, and notes for the ward." />
                  <div className="space-y-4">
                    <FieldGroup title="Emergency contact">
                      <EmergencyContactFields bind={bind} formatPhone={(value) => formatPhoneForInput(value, phoneCurrency)} />
                    </FieldGroup>
                    <FieldGroup title="Notes for the ward" description="Optional">
                      <Textarea
                        rows={4}
                        placeholder="e.g. Diabetic diet, wheelchair needed, fall risk"
                        value={values.notes}
                        onChange={(e) => bind.set("notes", e.target.value)}
                      />
                    </FieldGroup>
                  </div>
                </>
              )}

              {isReview && (
                <>
                  <StepHeading title="Review changes" description="Only these fields will be saved." />
                  {changes.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-gray-300 bg-white px-6 py-12 text-center text-sm text-gray-500 dark:border-zinc-700 dark:bg-black dark:text-zinc-400">
                      Nothing has been changed yet.
                    </div>
                  ) : (
                    <div className="overflow-hidden rounded-xl border border-gray-200 bg-white dark:border-zinc-800 dark:bg-black">
                      <table className="w-full text-sm">
                        <thead className="bg-gray-50 text-xs text-gray-500 dark:bg-zinc-900 dark:text-zinc-400">
                          <tr>
                            <th className="px-4 py-2 text-left font-medium">Field</th>
                            <th className="px-4 py-2 text-left font-medium">Before</th>
                            <th className="px-4 py-2 text-left font-medium">After</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-100 dark:divide-zinc-900">
                          {changes.map((change) => (
                            <tr key={change.field}>
                              <td className="px-4 py-2.5 text-gray-700 dark:text-zinc-300" style={{ fontWeight: 600 }}>
                                <button
                                  type="button"
                                  className="text-left text-sm hover:underline"
                                  onClick={() => setStep(Math.max(0, firstStepWithError(STEPS, [change.field])))}
                                >
                                  {change.label}
                                </button>
                              </td>
                              <td className="px-4 py-2.5 text-gray-500 line-through decoration-gray-300 dark:text-zinc-500">
                                {change.before || "—"}
                              </td>
                              <td className="px-4 py-2.5 text-gray-900 dark:text-white" style={{ fontWeight: 500 }}>
                                {change.after || "—"}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        </div>

        <div className="flex shrink-0 items-center justify-between gap-3 border-t border-gray-200 bg-white px-5 py-3 dark:border-zinc-800 dark:bg-black">
          <Button type="button" variant="outline" onClick={requestClose} disabled={isSaving}>
            Cancel
          </Button>
          <div className="flex items-center gap-2">
            {step > 0 && (
              <Button type="button" variant="ghost" onClick={() => setStep(step - 1)} disabled={isSaving}>
                <ArrowLeft className="mr-1.5 h-4 w-4" /> Back
              </Button>
            )}
            {!isReview && (
              <Button type="button" variant="outline" onClick={() => setStep(step + 1)} disabled={isSaving}>
                {step + 1 === REVIEW_STEP ? "Review changes" : `Next: ${STEPS[step + 1].title}`}
                <ArrowRight className="ml-1.5 h-4 w-4" />
              </Button>
            )}
            <Button
              type="submit"
              disabled={isSaving || !isDirty}
              className="text-white"
              style={{ backgroundColor: "var(--brand-primary)" }}
            >
              {isSaving ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Check className="mr-1.5 h-4 w-4" />}
              Save changes{changes.length ? ` (${changes.length})` : ""}
            </Button>
          </div>
        </div>
      </form>

      <ConfirmDiscard
        open={confirmClose}
        title="Discard your changes?"
        description="The admission will stay as it was."
        confirmLabel="Discard changes"
        onCancel={() => setConfirmClose(false)}
        onConfirm={() => {
          setConfirmClose(false);
          onClose();
        }}
      />
    </>
  );
}
