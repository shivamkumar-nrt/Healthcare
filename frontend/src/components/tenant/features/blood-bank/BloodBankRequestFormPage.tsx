"use client";

import { useEffect, useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2, Save } from "lucide-react";
import { toast } from "sonner";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { bloodBankRequestsService } from "@/services/blood-bank-requests.service";
import {
  BloodBankErrorBanner,
  BloodBankFormSection,
  RequiredMark,
} from "./blood-bank-ui";
import { BLOOD_GROUPS, mapServerErrorToField } from "./blood-bank.helpers";
import { toDateTimeLocal } from "./collection.helpers";
import { BloodBankBankSelect } from "./BloodBankBankSelect";
import { BloodBankDonorPatientLink } from "./BloodBankDonorPatientLink";
import { generateUuid } from "@/lib/uuid";
import { BloodBankMasterSelect } from "./BloodBankMasterSelect";
import { useStaffNames } from "./BloodBankFlowLabels";
import {
  BloodBankDepartmentSelect,
  BloodBankStaffPicker,
} from "./BloodBankRequestPickers";
import { ENCOUNTER_TYPES } from "./request.helpers";
import {
  requestFormSchema,
  toCreateRequestPayload,
  toUpdateRequestPayload,
  type RequestFormValues,
} from "./request.validation";

const LABEL = "text-xs";
const NO_ENCOUNTER = "__none__";
const FORM_FIELDS = [
  "quantity",
  "priority",
  "requiredAt",
  "componentCode",
  "bloodGroup",
  "encounterId",
] as const;

function FieldError({ message }: { message?: string }) {
  return message ? <p className="text-xs text-red-600 mt-1">{message}</p> : null;
}

function defaultRequiredAt(): string {
  return toDateTimeLocal(new Date(Date.now() + 60 * 60_000));
}

const EMPTY_VALUES: RequestFormValues = {
  patientId: "",
  encounterType: "",
  encounterId: "",
  bloodBankId: "",
  departmentId: "",
  wardName: "",
  bedLabel: "",
  doctorUserId: "",
  componentCode: "",
  bloodGroup: "",
  quantity: "1",
  priority: "",
  requiredAt: "",
  clinicalIndication: "",
  notes: "",
  submit: false,
};

export function BloodBankRequestFormPage({ id }: { id?: string }) {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } =
    useTenantDashboardContext();
  const isEdit = Boolean(id);
  const staffNames = useStaffNames();

  // One key per mount: a double click or a network retry returns the same request.
  const [idempotencyKey] = useState(() => generateUuid());
  const [loading, setLoading] = useState(isEdit);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [requestNumber, setRequestNumber] = useState<string | null>(null);
  const [patientLabel, setPatientLabel] = useState<string | null>(null);
  const [doctorName, setDoctorName] = useState<string | null>(null);
  const [minRequiredAt] = useState(() => toDateTimeLocal(new Date()));

  const {
    register,
    control,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<RequestFormValues>({
    resolver: zodResolver(requestFormSchema),
    defaultValues: { ...EMPTY_VALUES, requiredAt: defaultRequiredAt() },
  });

  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    bloodBankRequestsService
      .get(id)
      .then((request) => {
        if (cancelled) return;
        if (request.status !== "DRAFT") {
          setLoadError(
            `Request ${request.requestNumber} is ${request.status.toLowerCase().replace(/_/g, " ")}; only drafts can be edited.`,
          );
          return;
        }
        setRequestNumber(request.requestNumber);
        setPatientLabel(
          request.patient
            ? `${request.patient.patientNumber} · ${request.patient.fullName}`
            : "Patient",
        );
        reset({
          patientId: request.patientId,
          encounterType: request.encounterType ?? "",
          encounterId: request.encounterId ?? "",
          bloodBankId: request.bloodBankId ?? "",
          departmentId: request.departmentId ?? "",
          wardName: request.wardName ?? "",
          bedLabel: request.bedLabel ?? "",
          doctorUserId: request.doctorUserId ?? "",
          componentCode: request.componentCode,
          bloodGroup: request.bloodGroup,
          quantity: String(request.quantity),
          priority: request.priority,
          requiredAt: toDateTimeLocal(new Date(request.requiredAt)),
          clinicalIndication: request.clinicalIndication ?? "",
          notes: request.notes ?? "",
          submit: false,
        });
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        const message = error instanceof Error ? error.message : "Failed to load request";
        setLoadError(message);
        toast.error(message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [id, reset]);

  const onSubmit = async (values: RequestFormValues) => {
    try {
      if (id) {
        const updated = await bloodBankRequestsService.update(
          id,
          toUpdateRequestPayload(values),
        );
        toast.success(`Request ${updated.requestNumber} updated`);
        navigateTo(`/blood-bank/requests/${updated.id}`, { replace: true });
        return;
      }
      const created = await bloodBankRequestsService.create(
        toCreateRequestPayload(values, idempotencyKey),
      );
      toast.success(
        values.submit
          ? `Request ${created.requestNumber} submitted`
          : `Request ${created.requestNumber} saved as draft`,
      );
      navigateTo(`/blood-bank/requests/${created.id}`, { replace: true });
    } catch (error) {
      const { field, message } = mapServerErrorToField(
        error,
        FORM_FIELDS,
        "Failed to save request",
      );
      setError(field === "root" ? "root" : field, { type: "server", message });
      toast.error(message);
    }
  };

  const focusFirstInvalid = (invalid: Partial<Record<keyof RequestFormValues, unknown>>) => {
    const first = Object.keys(invalid)[0];
    if (first) document.getElementById(`request-${first}`)?.focus();
  };

  if (loading) {
    return (
      <div className="px-4 pt-4 space-y-4">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-72 w-full" />
      </div>
    );
  }

  const title = isEdit ? `Edit request ${requestNumber ?? ""}`.trim() : "New blood request";

  return (
    <>
      <PageHeader
        title={title}
        breadcrumbs={[
          { label: "Blood Bank", onClick: () => navigateTo("/blood-bank/dashboard") },
          { label: "Requests", onClick: () => navigateTo("/blood-bank/requests") },
          { label: isEdit ? "Edit" : "New" },
        ]}
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
        showBack
        onBack={() => navigateTo(id ? `/blood-bank/requests/${id}` : "/blood-bank/requests")}
      />

      <div className="px-4 pt-4 pb-6">
        {loadError ? (
          <BloodBankErrorBanner message={loadError} />
        ) : (
          <form
            noValidate
            onSubmit={handleSubmit(onSubmit, focusFirstInvalid)}
            className="border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-black overflow-hidden"
          >
            {errors.root?.message ? (
              <div className="px-4 md:px-6 pt-4">
                <BloodBankErrorBanner message={errors.root.message} />
              </div>
            ) : null}

            <BloodBankFormSection
              title="Patient and encounter"
              description="Who needs the blood and where they are being treated."
            >
              <div className="grid gap-4 md:grid-cols-2">
                <div className="md:col-span-2">
                  <Label htmlFor="request-patientId" className={LABEL}>
                    Patient <RequiredMark />
                  </Label>
                  <Controller
                    control={control}
                    name="patientId"
                    render={({ field }) => (
                      <BloodBankDonorPatientLink
                        linkedLabel={patientLabel}
                        disabled={isEdit}
                        onPick={(patient) => {
                          field.onChange(patient.id);
                          setPatientLabel(`${patient.patientNumber} · ${patient.name}`);
                        }}
                        onClear={() => {
                          field.onChange("");
                          setPatientLabel(null);
                        }}
                      />
                    )}
                  />
                  <FieldError message={errors.patientId?.message} />
                </div>
                <div>
                  <Label htmlFor="request-encounterType" className={LABEL}>
                    Encounter type
                  </Label>
                  <Controller
                    control={control}
                    name="encounterType"
                    render={({ field }) => (
                      <Select
                        value={field.value || NO_ENCOUNTER}
                        onValueChange={(next) => field.onChange(next === NO_ENCOUNTER ? "" : next)}
                      >
                        <SelectTrigger id="request-encounterType" className="h-9 text-sm w-full">
                          <SelectValue placeholder="Select encounter type" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value={NO_ENCOUNTER}>Not specified</SelectItem>
                          {ENCOUNTER_TYPES.map((type) => (
                            <SelectItem key={type} value={type}>
                              {type}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    )}
                  />
                  <FieldError message={errors.encounterType?.message} />
                </div>
                <div>
                  <Label htmlFor="request-encounterId" className={LABEL}>
                    Encounter ID
                  </Label>
                  <Input
                    id="request-encounterId"
                    maxLength={64}
                    className="h-9 text-sm"
                    {...register("encounterId")}
                  />
                  <FieldError message={errors.encounterId?.message} />
                </div>
                <div>
                  <Label htmlFor="request-departmentId" className={LABEL}>
                    Department
                  </Label>
                  <Controller
                    control={control}
                    name="departmentId"
                    render={({ field }) => (
                      <BloodBankDepartmentSelect
                        id="request-departmentId"
                        value={field.value}
                        onChange={field.onChange}
                      />
                    )}
                  />
                </div>
                <div>
                  <Label htmlFor="request-doctorUserId" className={LABEL}>
                    Requesting doctor
                  </Label>
                  <Controller
                    control={control}
                    name="doctorUserId"
                    render={({ field }) => (
                      <BloodBankStaffPicker
                        id="request-doctorUserId"
                        selectedName={
                          field.value
                            ? (doctorName ?? staffNames[field.value] ?? "Selected doctor")
                            : null
                        }
                        onChange={(staff) => {
                          field.onChange(staff?.id ?? "");
                          setDoctorName(staff?.name ?? null);
                        }}
                      />
                    )}
                  />
                </div>
                <div>
                  <Label htmlFor="request-wardName" className={LABEL}>
                    Ward
                  </Label>
                  <Input
                    id="request-wardName"
                    maxLength={80}
                    className="h-9 text-sm"
                    {...register("wardName")}
                  />
                  <FieldError message={errors.wardName?.message} />
                </div>
                <div>
                  <Label htmlFor="request-bedLabel" className={LABEL}>
                    Bed
                  </Label>
                  <Input
                    id="request-bedLabel"
                    maxLength={40}
                    className="h-9 text-sm"
                    {...register("bedLabel")}
                  />
                  <FieldError message={errors.bedLabel?.message} />
                </div>
              </div>
            </BloodBankFormSection>

            <BloodBankFormSection
              title="Blood requirement"
              description="What is needed, how many units, and by when."
            >
              <div className="grid gap-4 md:grid-cols-2">
                <div>
                  <Label htmlFor="request-componentCode" className={LABEL}>
                    Component <RequiredMark />
                  </Label>
                  <Controller
                    control={control}
                    name="componentCode"
                    render={({ field }) => (
                      <BloodBankMasterSelect
                        id="request-componentCode"
                        type="COMPONENT"
                        value={field.value}
                        onChange={(code) => field.onChange(code)}
                        placeholder="Select component"
                      />
                    )}
                  />
                  <FieldError message={errors.componentCode?.message} />
                </div>
                <div>
                  <Label htmlFor="request-bloodGroup" className={LABEL}>
                    Blood group <RequiredMark />
                  </Label>
                  <Controller
                    control={control}
                    name="bloodGroup"
                    render={({ field }) => (
                      <Select value={field.value} onValueChange={field.onChange}>
                        <SelectTrigger id="request-bloodGroup" className="h-9 text-sm w-full">
                          <SelectValue placeholder="Select blood group" />
                        </SelectTrigger>
                        <SelectContent>
                          {BLOOD_GROUPS.map((group) => (
                            <SelectItem key={group} value={group}>
                              {group}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    )}
                  />
                  <FieldError message={errors.bloodGroup?.message} />
                </div>
                <div>
                  <Label htmlFor="request-quantity" className={LABEL}>
                    Quantity (units) <RequiredMark />
                  </Label>
                  <Input
                    id="request-quantity"
                    type="number"
                    inputMode="numeric"
                    min={1}
                    step={1}
                    className="h-9 text-sm"
                    aria-invalid={Boolean(errors.quantity)}
                    {...register("quantity")}
                  />
                  <FieldError message={errors.quantity?.message} />
                </div>
                <div>
                  <Label htmlFor="request-priority" className={LABEL}>
                    Priority <RequiredMark />
                  </Label>
                  <Controller
                    control={control}
                    name="priority"
                    render={({ field }) => (
                      <BloodBankMasterSelect
                        id="request-priority"
                        type="REQUEST_PRIORITY"
                        value={field.value}
                        onChange={(code) => field.onChange(code)}
                        placeholder="Select priority"
                      />
                    )}
                  />
                  <FieldError message={errors.priority?.message} />
                </div>
                <div>
                  <Label htmlFor="request-requiredAt" className={LABEL}>
                    Required by <RequiredMark />
                  </Label>
                  <Input
                    id="request-requiredAt"
                    type="datetime-local"
                    min={minRequiredAt}
                    className="h-9 text-sm"
                    aria-invalid={Boolean(errors.requiredAt)}
                    {...register("requiredAt")}
                  />
                  <FieldError message={errors.requiredAt?.message} />
                </div>
                <div>
                  <Label htmlFor="request-bloodBankId" className={LABEL}>
                    Preferred blood bank
                  </Label>
                  <Controller
                    control={control}
                    name="bloodBankId"
                    render={({ field }) => (
                      <BloodBankBankSelect
                        id="request-bloodBankId"
                        value={field.value}
                        onChange={(bankId) => field.onChange(bankId)}
                        allowAll
                        allLabel="Any blood bank"
                      />
                    )}
                  />
                </div>
              </div>
            </BloodBankFormSection>

            <BloodBankFormSection
              title="Clinical details"
              description="Why the blood is needed, and anything the blood bank should know."
            >
              <div className="space-y-4">
                <div>
                  <Label htmlFor="request-clinicalIndication" className={LABEL}>
                    Clinical indication
                  </Label>
                  <Textarea
                    id="request-clinicalIndication"
                    rows={3}
                    maxLength={2000}
                    {...register("clinicalIndication")}
                  />
                  <FieldError message={errors.clinicalIndication?.message} />
                </div>
                <div>
                  <Label htmlFor="request-notes" className={LABEL}>
                    Notes
                  </Label>
                  <Textarea id="request-notes" rows={3} maxLength={2000} {...register("notes")} />
                  <FieldError message={errors.notes?.message} />
                </div>
                {!isEdit ? (
                  <Controller
                    control={control}
                    name="submit"
                    render={({ field }) => (
                      <div className="flex items-center gap-3">
                        <Switch
                          id="request-submit"
                          checked={field.value}
                          onCheckedChange={field.onChange}
                        />
                        <Label htmlFor="request-submit" className="text-sm">
                          Submit immediately
                          <span className="block text-xs text-gray-500 dark:text-zinc-400">
                            Off saves a draft you can edit and submit later.
                          </span>
                        </Label>
                      </div>
                    )}
                  />
                ) : null}
              </div>
            </BloodBankFormSection>

            <div className="flex justify-end gap-2 px-4 md:px-6 py-4 border-t border-gray-200 dark:border-zinc-800">
              <Button
                type="button"
                variant="outline"
                disabled={isSubmitting}
                onClick={() => navigateTo(id ? `/blood-bank/requests/${id}` : "/blood-bank/requests")}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={isSubmitting}
                style={{ backgroundColor: "var(--brand-primary)", color: "white" }}
              >
                {isSubmitting ? (
                  <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                ) : (
                  <Save className="w-4 h-4 mr-2" />
                )}
                {isEdit ? "Save changes" : "Save request"}
              </Button>
            </div>
          </form>
        )}
      </div>
    </>
  );
}
