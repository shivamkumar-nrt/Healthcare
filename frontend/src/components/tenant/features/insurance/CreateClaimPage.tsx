"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { FileText, Save, Send, X } from "lucide-react";
import { toast } from "sonner";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { useAuth } from "@/contexts/AuthContext";
import {
  insuranceClaimsService,
  type InsuranceClaimDoctorOption,
  type InsuranceClaimInvoiceOption,
  type InsuranceClaimPatientOption,
} from "@/services/insurance-claims.service";
import { ClaimPatientPicker } from "./components/ClaimPatientPicker";
import {
  ClaimDocumentDropzone,
  StagedDocumentRow,
  type StagedDocument,
} from "./components/ClaimDocumentDropzone";
import {
  CLAIM_TYPE_LABELS,
  CLAIM_TYPES,
  EMPTY_CLAIM_FORM,
  INSURER_SUGGESTIONS,
  TPA_SUGGESTIONS,
  claimFormSchema,
  formatClaimDate,
  formatRupees,
  guessClaimDocumentType,
  mapClaimServerError,
  prefillFromPatient,
  toClaimPayload,
  validateClaimDocumentFile,
  type ClaimFormValues,
} from "./insurance-claims.helpers";

const NO_INVOICE = "none";

function FieldError({ message }: { message?: string }) {
  return message ? <p className="mt-1 text-xs text-red-500">{message}</p> : null;
}

export function CreateClaimPage() {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } = useTenantDashboardContext();
  const { can, permissionsLoading } = useAuth();
  const canCreate = can("insurance.claims", "create");

  const [patient, setPatient] = useState<InsuranceClaimPatientOption | null>(null);
  const [doctors, setDoctors] = useState<InsuranceClaimDoctorOption[]>([]);
  const [invoices, setInvoices] = useState<InsuranceClaimInvoiceOption[]>([]);
  const [documents, setDocuments] = useState<StagedDocument[]>([]);
  const [saving, setSaving] = useState(false);
  // Guards against a double click starting two creates before React re-renders.
  const submittingRef = useRef(false);
  const submitModeRef = useRef<boolean>(true);

  const {
    register,
    control,
    handleSubmit,
    setValue,
    getValues,
    setError,
    formState: { errors },
  } = useForm<ClaimFormValues>({
    resolver: zodResolver(claimFormSchema),
    defaultValues: EMPTY_CLAIM_FORM,
    shouldFocusError: true,
  });

  useEffect(() => {
    if (!canCreate) return;
    insuranceClaimsService
      .lookupDoctors()
      .then(setDoctors)
      .catch((error: unknown) =>
        toast.error(error instanceof Error ? error.message : "Failed to load doctors"),
      );
  }, [canCreate]);

  useEffect(() => {
    if (!patient) {
      setInvoices([]);
      return;
    }
    let cancelled = false;
    insuranceClaimsService
      .lookupInvoices(patient.id)
      .then((rows) => {
        if (!cancelled) setInvoices(rows);
      })
      .catch(() => {
        if (!cancelled) setInvoices([]);
      });
    return () => {
      cancelled = true;
    };
  }, [patient]);

  const selectPatient = (option: InsuranceClaimPatientOption) => {
    const switching = patient !== null && patient.id !== option.id;
    setPatient(option);
    setValue("patientId", option.id, { shouldValidate: true });
    setValue("invoiceId", "");
    // A different patient's policy is never right for this one.
    if (switching) {
      setValue("insurerName", "");
      setValue("policyNumber", "");
    }
    const prefill = prefillFromPatient(getValues(), option);
    if (prefill.insurerName) setValue("insurerName", prefill.insurerName, { shouldValidate: true });
    if (prefill.policyNumber) setValue("policyNumber", prefill.policyNumber, { shouldValidate: true });
  };

  const addFiles = useCallback((files: File[]) => {
    const accepted: StagedDocument[] = [];
    for (const file of files) {
      const problem = validateClaimDocumentFile(file);
      if (problem) {
        toast.error(problem);
        continue;
      }
      accepted.push({
        key: `${file.name}-${file.size}-${file.lastModified}-${Math.random().toString(36).slice(2)}`,
        file,
        documentType: guessClaimDocumentType(file.name),
        state: "pending",
        progress: 0,
      });
    }
    if (accepted.length > 0) setDocuments((current) => [...current, ...accepted]);
  }, []);

  const updateDocument = (key: string, patch: Partial<StagedDocument>) =>
    setDocuments((current) =>
      current.map((item) => (item.key === key ? { ...item, ...patch } : item)),
    );

  const uploadStaged = async (claimId: string): Promise<number> => {
    let failed = 0;
    for (const item of documents) {
      if (item.state === "done") continue;
      updateDocument(item.key, { state: "uploading", progress: 0, error: undefined });
      try {
        await insuranceClaimsService.uploadDocument(
          claimId,
          item.file,
          item.documentType,
          (progress) => updateDocument(item.key, { progress }),
        );
        updateDocument(item.key, { state: "done", progress: 100 });
      } catch (error) {
        failed += 1;
        updateDocument(item.key, {
          state: "error",
          error: error instanceof Error ? error.message : "Upload failed",
        });
      }
    }
    return failed;
  };

  const onSubmit = async (values: ClaimFormValues) => {
    if (submittingRef.current) return;
    submittingRef.current = true;
    setSaving(true);
    const submit = submitModeRef.current;
    try {
      const claim = await insuranceClaimsService.create(toClaimPayload(values, submit));
      const failed = documents.length > 0 ? await uploadStaged(claim.id) : 0;
      if (failed > 0) {
        toast.warning(
          `Claim ${claim.claimNumber} saved, but ${failed} document${failed === 1 ? "" : "s"} could not be uploaded. Add ${failed === 1 ? "it" : "them"} from the claim's Documents tab.`,
        );
      } else {
        toast.success(
          submit
            ? `Claim ${claim.claimNumber} submitted`
            : `Claim ${claim.claimNumber} saved as draft`,
        );
      }
      navigateTo(`/insurance/claims/${claim.id}`, { replace: true });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Failed to create claim";
      const mapped = mapClaimServerError(message);
      if (mapped) {
        setError(mapped.field, { type: "server", message: mapped.message }, { shouldFocus: true });
      }
      toast.error(message);
    } finally {
      submittingRef.current = false;
      setSaving(false);
    }
  };

  const save = (submit: boolean) => {
    submitModeRef.current = submit;
    void handleSubmit(onSubmit, () => toast.error("Please fix the highlighted fields"))();
  };

  if (!permissionsLoading && !canCreate) {
    return (
      <div className="flex items-center justify-center py-24 px-4">
        <div className="text-center">
          <h2 className="text-xl text-gray-900 dark:text-white mb-2" style={{ fontWeight: 600 }}>
            Not allowed
          </h2>
          <p className="text-sm text-gray-600 dark:text-zinc-400">
            You do not have permission to raise insurance claims.
          </p>
        </div>
      </div>
    );
  }

  return (
    <>
      <PageHeader
        title="Create Claim"
        breadcrumbs={[
          { label: "Insurance & TPA", onClick: () => navigateTo("/insurance/claims") },
          { label: "Claims", onClick: () => navigateTo("/insurance/claims") },
          { label: "New Claim" },
        ]}
        actions={[
          { label: "Cancel", icon: X, onClick: () => navigateTo(-1), variant: "outline", disabled: saving },
          { label: "Save Draft", icon: Save, onClick: () => save(false), variant: "outline", disabled: saving },
          {
            label: saving ? "Saving..." : "Submit Claim",
            icon: Send,
            onClick: () => save(true),
            variant: "primary",
            disabled: saving,
          },
        ]}
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
      />

      <form
        className="px-4 py-4"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          save(true);
        }}
      >
        <div className="border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-black overflow-hidden">
          {/* Patient & Policy */}
          <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start">
            <div>
              <h3 className="text-sm text-gray-900 dark:text-white mb-1" style={{ fontWeight: 600 }}>Patient & Policy</h3>
              <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">Select the patient and insurance details</p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <Label htmlFor="claim-patient" className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">Patient <span className="text-red-500">*</span></Label>
                <ClaimPatientPicker
                  id="claim-patient"
                  value={patient}
                  onSelect={selectPatient}
                  invalid={Boolean(errors.patientId)}
                />
                <input type="hidden" {...register("patientId")} />
                <FieldError message={errors.patientId?.message} />
              </div>
              <div>
                <Label htmlFor="claim-policy" className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">Policy Number <span className="text-red-500">*</span></Label>
                <Input
                  id="claim-policy"
                  placeholder="e.g. STAR-2024-78451"
                  aria-invalid={Boolean(errors.policyNumber) || undefined}
                  {...register("policyNumber")}
                />
                <FieldError message={errors.policyNumber?.message} />
              </div>
              <div>
                <Label htmlFor="claim-insurer" className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">Insurance Provider <span className="text-red-500">*</span></Label>
                <Input
                  id="claim-insurer"
                  list="claim-insurer-suggestions"
                  placeholder="Select or type insurer"
                  aria-invalid={Boolean(errors.insurerName) || undefined}
                  {...register("insurerName")}
                />
                <datalist id="claim-insurer-suggestions">
                  {INSURER_SUGGESTIONS.map((name) => (
                    <option key={name} value={name} />
                  ))}
                </datalist>
                <FieldError message={errors.insurerName?.message} />
              </div>
              <div>
                <Label htmlFor="claim-tpa" className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">TPA</Label>
                <Input
                  id="claim-tpa"
                  list="claim-tpa-suggestions"
                  placeholder="Select or type TPA"
                  aria-invalid={Boolean(errors.tpaName) || undefined}
                  {...register("tpaName")}
                />
                <datalist id="claim-tpa-suggestions">
                  {TPA_SUGGESTIONS.map((name) => (
                    <option key={name} value={name} />
                  ))}
                </datalist>
                <FieldError message={errors.tpaName?.message} />
              </div>
              <div>
                <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">Claim Type <span className="text-red-500">*</span></Label>
                <Controller
                  control={control}
                  name="claimType"
                  render={({ field }) => (
                    <Select value={field.value} onValueChange={field.onChange}>
                      <SelectTrigger ref={field.ref} aria-invalid={Boolean(errors.claimType) || undefined}>
                        <SelectValue placeholder="Select type" />
                      </SelectTrigger>
                      <SelectContent>
                        {CLAIM_TYPES.map((type) => (
                          <SelectItem key={type} value={type}>
                            {CLAIM_TYPE_LABELS[type]}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                />
                <FieldError message={errors.claimType?.message} />
              </div>
              <div>
                <Label htmlFor="claim-admission" className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">Admission ID (if any)</Label>
                <Input id="claim-admission" placeholder="e.g. ADM-001" {...register("admissionReference")} />
                <FieldError message={errors.admissionReference?.message} />
              </div>
              <div className="md:col-span-2">
                <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">Linked Invoice (if any)</Label>
                <Controller
                  control={control}
                  name="invoiceId"
                  render={({ field }) => (
                    <Select
                      value={field.value ? field.value : NO_INVOICE}
                      onValueChange={(value) => field.onChange(value === NO_INVOICE ? "" : value)}
                      disabled={!patient}
                    >
                      <SelectTrigger ref={field.ref}>
                        <SelectValue placeholder={patient ? "Select invoice" : "Select a patient first"} />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value={NO_INVOICE}>No linked invoice</SelectItem>
                        {invoices.map((invoice) => (
                          <SelectItem key={invoice.id} value={invoice.id}>
                            {invoice.invoiceNumber} · {formatClaimDate(invoice.invoiceDate)} · {formatRupees(invoice.total)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                />
                <FieldError message={errors.invoiceId?.message} />
              </div>
            </div>
          </div>
          <div className="border-t border-gray-200 dark:border-zinc-800" />

          {/* Medical Info */}
          <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start">
            <div>
              <h3 className="text-sm text-gray-900 dark:text-white mb-1" style={{ fontWeight: 600 }}>Medical Details</h3>
              <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">Diagnosis and treatment information</p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <Label htmlFor="claim-icd" className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">Diagnosis Code (ICD-10) <span className="text-red-500">*</span></Label>
                <Input
                  id="claim-icd"
                  placeholder="e.g. I10"
                  aria-invalid={Boolean(errors.diagnosisCode) || undefined}
                  {...register("diagnosisCode")}
                />
                <FieldError message={errors.diagnosisCode?.message} />
              </div>
              <div>
                <Label htmlFor="claim-diagnosis" className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">Diagnosis <span className="text-red-500">*</span></Label>
                <Input
                  id="claim-diagnosis"
                  placeholder="e.g. Essential Hypertension"
                  aria-invalid={Boolean(errors.diagnosis) || undefined}
                  {...register("diagnosis")}
                />
                <FieldError message={errors.diagnosis?.message} />
              </div>
              <div>
                <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">Treating Doctor <span className="text-red-500">*</span></Label>
                <Controller
                  control={control}
                  name="doctorId"
                  render={({ field }) => (
                    <Select value={field.value || undefined} onValueChange={field.onChange}>
                      <SelectTrigger ref={field.ref} aria-invalid={Boolean(errors.doctorId) || undefined}>
                        <SelectValue placeholder="Select doctor" />
                      </SelectTrigger>
                      <SelectContent>
                        {doctors.length === 0 ? (
                          <div className="px-2 py-3 text-xs text-gray-500">No doctors found</div>
                        ) : (
                          doctors.map((doctor) => (
                            <SelectItem key={doctor.id} value={doctor.id}>
                              {doctor.name}
                            </SelectItem>
                          ))
                        )}
                      </SelectContent>
                    </Select>
                  )}
                />
                <FieldError message={errors.doctorId?.message} />
              </div>
              <div>
                <Label htmlFor="claim-amount" className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">Claim Amount ({"₹"}) <span className="text-red-500">*</span></Label>
                <Input
                  id="claim-amount"
                  type="number"
                  inputMode="decimal"
                  min="1"
                  step="0.01"
                  placeholder="e.g. 85000"
                  aria-invalid={Boolean(errors.claimedAmount) || undefined}
                  {...register("claimedAmount")}
                />
                <FieldError message={errors.claimedAmount?.message} />
              </div>
            </div>
          </div>
          <div className="border-t border-gray-200 dark:border-zinc-800" />

          {/* Remarks */}
          <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start">
            <div>
              <h3 className="text-sm text-gray-900 dark:text-white mb-1" style={{ fontWeight: 600 }}>Additional Details</h3>
              <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">Remarks and documents</p>
            </div>
            <div className="space-y-4">
              <div>
                <Label htmlFor="claim-remarks" className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">Remarks</Label>
                <Textarea id="claim-remarks" placeholder="Add any notes..." rows={3} {...register("remarks")} />
                <FieldError message={errors.remarks?.message} />
              </div>
              <div>
                <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">Upload Documents</Label>
                <ClaimDocumentDropzone onFiles={addFiles} disabled={saving} />
                {documents.length > 0 ? (
                  <div className="mt-3 space-y-2">
                    {documents.map((item) => (
                      <StagedDocumentRow
                        key={item.key}
                        item={item}
                        locked={saving}
                        onTypeChange={(documentType) => updateDocument(item.key, { documentType })}
                        onRemove={() =>
                          setDocuments((current) => current.filter((entry) => entry.key !== item.key))
                        }
                      />
                    ))}
                    <p className="flex items-center gap-1.5 text-[0.6875rem] text-gray-500 dark:text-zinc-500">
                      <FileText className="w-3 h-3" />
                      {documents.length} file{documents.length === 1 ? "" : "s"} will be uploaded with the claim
                    </p>
                  </div>
                ) : null}
              </div>
            </div>
          </div>
        </div>
      </form>
    </>
  );
}
