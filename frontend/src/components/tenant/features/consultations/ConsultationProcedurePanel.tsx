"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { CalendarClock, Save } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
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
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  SHEET_BRAND_HEADER_TILE_CLASS,
} from "@/components/ui/sheet-styles";
import { cn } from "@/components/ui/utils";
import type { DepartmentOption } from "@/services/departments.service";
import { procedurePackagesService } from "@/services/procedure-packages.service";
import {
  CustomPackageBuilder,
  createCustomPackage,
} from "@/components/tenant/features/procedures/CustomPackageBuilder";
import {
  customPackageFormSchema,
  emptyCustomPackageFormValues,
  type CustomPackageFormValues,
} from "@/components/tenant/features/procedures/schedule-procedure.helpers";
import {
  CONSULTATION_PROCEDURE_ANESTHESIA_TYPES,
  CONSULTATION_PROCEDURE_STATUSES,
  buildExpandedPackageDrafts,
  consultationProcedureFormSchema,
  type ConsultationProcedureDraft,
  type ConsultationProcedureFormValues,
} from "./consultation-procedures.helpers";
import { getTodayIsoDate } from "@/lib/iso-date";

type ProcedureOption = {
  id: string;
  name: string;
  code?: string;
  departmentId: string;
  departmentName?: string | null;
  totalCost?: number | null;
};

type SimpleOption = {
  id: string;
  name: string;
};

type PackageOption = {
  id: string;
  name: string;
  department?: string;
  procedures: Array<{
    procedureId: string;
    name: string;
    code?: string;
    totalCost?: number | null;
  }>;
};

type SourceMode = "single" | "package" | "custom";

export function ConsultationProcedurePanel({
  open,
  onOpenChange,
  draft,
  patientName,
  patientCode,
  procedureOptions,
  doctorOptions,
  roomOptions,
  packageOptions = [],
  departments = [],
  onSave,
  onSaveMany,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  draft: ConsultationProcedureDraft | null;
  patientName: string;
  patientCode: string;
  procedureOptions: ProcedureOption[];
  doctorOptions: SimpleOption[];
  roomOptions: SimpleOption[];
  packageOptions?: PackageOption[];
  departments?: DepartmentOption[];
  onSave: (draft: ConsultationProcedureDraft) => void;
  onSaveMany?: (drafts: ConsultationProcedureDraft[]) => void;
}) {
  const isEditing = Boolean(draft?.scheduledCaseId);
  // Package / Custom Package add multiple procedures at once, so they are only
  // available when adding fresh (not editing an existing case / deferred booking)
  // and the parent supplied an onSaveMany handler.
  const allowPackageModes =
    !isEditing && !draft?.isDeferredBooking && Boolean(onSaveMany);

  const [sourceMode, setSourceMode] = useState<SourceMode>("single");
  const [selectedPackageId, setSelectedPackageId] = useState("");
  const [packageError, setPackageError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const form = useForm<ConsultationProcedureFormValues>({
    resolver: zodResolver(consultationProcedureFormSchema),
    defaultValues: {
      scheduledCaseId: draft?.scheduledCaseId,
      procedureId: draft?.procedureId ?? "",
      doctorId: draft?.doctorId ?? "",
      branchId: draft?.branchId ?? "",
      roomId: draft?.roomId,
      scheduledDate: draft?.scheduledDate ?? "",
      scheduledTime: draft?.scheduledTime ?? "",
      consentStatus: draft?.consentStatus ?? "Pending",
      status: draft?.status ?? "Scheduled",
      anesthesiaType: draft?.anesthesiaType ?? "None",
      anesthesiologist: draft?.anesthesiologist ?? "",
      specialInstructions: draft?.specialInstructions ?? "",
    },
  });

  const customForm = useForm<CustomPackageFormValues>({
    resolver: zodResolver(customPackageFormSchema),
    defaultValues: emptyCustomPackageFormValues,
  });

  useEffect(() => {
    form.reset({
      scheduledCaseId: draft?.scheduledCaseId,
      procedureId: draft?.procedureId ?? "",
      doctorId: draft?.doctorId ?? "",
      branchId: draft?.branchId ?? "",
      roomId: draft?.roomId,
      scheduledDate: draft?.scheduledDate ?? "",
      scheduledTime: draft?.scheduledTime ?? "",
      consentStatus: draft?.consentStatus ?? "Pending",
      status: draft?.status ?? "Scheduled",
      anesthesiaType: draft?.anesthesiaType ?? "None",
      anesthesiologist: draft?.anesthesiologist ?? "",
      specialInstructions: draft?.specialInstructions ?? "",
    });
    customForm.reset(emptyCustomPackageFormValues);
    // Source mode / package selection / saving are remounted fresh per draft via
    // the `key` the parent sets on this panel (see StartConsultationPage), so they
    // are intentionally not reset here to avoid setState-in-effect churn.
  }, [draft, form, customForm]);

  const watchedValues = useWatch({
    control: form.control,
  });
  const selectedProcedureId = watchedValues?.procedureId;
  const selectedProcedure =
    procedureOptions.find((item) => item.id === selectedProcedureId) ?? null;
  const selectedPackage =
    packageOptions.find((item) => item.id === selectedPackageId) ?? null;

  const submitSingle = form.handleSubmit((values) => {
    if (!draft) {
      return;
    }

    const selectedDoctor =
      doctorOptions.find((item) => item.id === values.doctorId) ?? null;
    const selectedRoom =
      roomOptions.find((item) => item.id === values.roomId) ?? null;

    onSave({
      ...draft,
      scheduledCaseId: values.scheduledCaseId,
      isDeferredBooking: false,
      procedureId: values.procedureId,
      procedureName: selectedProcedure?.name ?? draft.procedureName,
      procedureCode: selectedProcedure?.code ?? draft.procedureCode,
      departmentName:
        selectedProcedure?.departmentName ?? draft.departmentName ?? null,
      doctorId: values.doctorId,
      doctorName: selectedDoctor?.name ?? draft.doctorName,
      branchId: draft.branchId,
      branchName: draft.branchName,
      roomId: values.roomId,
      roomLabel: selectedRoom?.name ?? null,
      scheduledDate: values.scheduledDate,
      scheduledTime: values.scheduledTime,
      consentStatus: values.consentStatus,
      status: values.status,
      anesthesiaType: values.anesthesiaType,
      anesthesiologist: values.anesthesiologist ?? "",
      specialInstructions: values.specialInstructions ?? "",
    });
    onOpenChange(false);
  });

  const submitExpanded = async () => {
    if (!draft || !onSaveMany) {
      return;
    }

    const sharedValid = await form.trigger([
      "doctorId",
      "scheduledDate",
      "scheduledTime",
      "consentStatus",
    ]);
    if (!sharedValid) {
      return;
    }

    const shared = form.getValues();
    const selectedDoctor =
      doctorOptions.find((item) => item.id === shared.doctorId) ?? null;
    const selectedRoom = shared.roomId
      ? (roomOptions.find((item) => item.id === shared.roomId) ?? null)
      : null;

    let expansion: {
      id: string;
      name: string;
      department?: string;
      procedures: Array<{ procedureId: string; name?: string; code?: string }>;
    } | null = null;
    let createdPackageId: string | null = null;

    if (sourceMode === "package") {
      if (!selectedPackage) {
        setPackageError("Select a package");
        return;
      }
      expansion = selectedPackage;
    } else {
      const customValid = await customForm.trigger();
      if (!customValid) {
        return;
      }
      setSaving(true);
      try {
        const created = await createCustomPackage(
          customForm.getValues(),
          procedureOptions,
          shared.branchId || draft?.branchId,
        );
        createdPackageId = created.id;
        expansion = {
          id: created.id,
          name: created.name,
          department: created.department,
          procedures: created.procedures.map((procedure) => ({
            procedureId: procedure.procedureId,
            name: procedure.name,
            code: procedure.code,
          })),
        };
      } catch (error) {
        toast.error(
          error instanceof Error
            ? error.message
            : "Failed to create custom package",
        );
        setSaving(false);
        return;
      }
    }

    const drafts = buildExpandedPackageDrafts({
      packageId: expansion.id,
      packageName: expansion.name,
      departmentName: expansion.department ?? null,
      procedures: expansion.procedures,
      doctorId: shared.doctorId,
      doctorName: selectedDoctor?.name,
      branchId: draft.branchId,
      branchName: draft.branchName,
      roomId: shared.roomId,
      roomLabel: selectedRoom?.name ?? null,
      scheduledDate: shared.scheduledDate,
      scheduledTime: shared.scheduledTime,
      consentStatus: shared.consentStatus,
      status: shared.status,
      anesthesiaType: shared.anesthesiaType,
      anesthesiologist: shared.anesthesiologist ?? "",
      specialInstructions: shared.specialInstructions ?? "",
    });

    if (!drafts.length) {
      toast.error("This package has no procedures to add");
      if (createdPackageId) {
        void procedurePackagesService
          .deletePackage(createdPackageId)
          .catch(() => {
            /* best-effort cleanup of the orphaned package */
          });
      }
      setSaving(false);
      return;
    }

    onSaveMany(drafts);
    setSaving(false);
    onOpenChange(false);
  };

  const handleFormSubmit = (event: FormEvent<HTMLFormElement>) => {
    if (sourceMode === "single" || !allowPackageModes) {
      void submitSingle(event);
      return;
    }
    event.preventDefault();
    void submitExpanded();
  };

  const footerHint =
    sourceMode === "single"
      ? selectedProcedure?.departmentName
        ? `Department: ${selectedProcedure.departmentName}`
        : "Select a procedure to continue"
      : sourceMode === "package"
        ? selectedPackage
          ? `${selectedPackage.procedures.length} procedure(s) will be added`
          : "Select a package to continue"
        : "Build a custom package, then save";

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="w-full sm:max-w-xl bg-white dark:bg-black border-l border-gray-200 dark:border-zinc-800 p-0 gap-0 flex flex-col h-screen [&>button:last-child]:hidden">
        <SheetHeader variant="brand">
          <div className="flex items-start gap-3 pr-8">
            <div className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 ${SHEET_BRAND_HEADER_TILE_CLASS}`}>
              <CalendarClock className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <SheetTitle>
                {draft?.scheduledCaseId
                  ? "Edit Procedure"
                  : draft?.isDeferredBooking
                    ? "Schedule Procedure"
                    : "Add Procedure"}
              </SheetTitle>
              <SheetDescription className="mt-1">
                Schedule a real procedure record from this consultation without leaving the screen.
              </SheetDescription>
            </div>
          </div>
        </SheetHeader>

        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
          {allowPackageModes ? (
            <div>
              <p className="text-[0.625rem] uppercase tracking-wider text-gray-400 dark:text-zinc-500 mb-2" style={{ fontWeight: 600 }}>
                Source
              </p>
              <div className="inline-flex rounded-lg border border-gray-200 bg-gray-50 p-1 dark:border-zinc-800 dark:bg-zinc-900">
                {(["single", "package", "custom"] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setSourceMode(mode)}
                    className={cn(
                      "h-8 rounded-md px-3 text-xs font-medium transition",
                      sourceMode === mode
                        ? "bg-white text-gray-900 shadow-sm dark:bg-black dark:text-white"
                        : "text-gray-500 hover:text-gray-900 dark:text-zinc-400 dark:hover:text-white",
                    )}
                  >
                    {mode === "single"
                      ? "Single Procedure"
                      : mode === "package"
                        ? "Package"
                        : "Custom Package"}
                  </button>
                ))}
              </div>
            </div>
          ) : null}

          <div className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-gray-50 dark:bg-zinc-900/40 p-4">
            <p className="text-[0.625rem] uppercase tracking-wider text-gray-400 dark:text-zinc-500" style={{ fontWeight: 600 }}>
              Patient Context
            </p>
            <p className="mt-2 text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
              {patientName}
            </p>
            <p className="text-xs text-gray-500 dark:text-zinc-400">{patientCode}</p>
          </div>

          <form id="consultation-procedure-form" className="space-y-4" onSubmit={handleFormSubmit}>
            {sourceMode === "single" ? (
              <div>
                <Label className="mb-2 block">Procedure <span className="text-red-500">*</span></Label>
                <Select
                  value={watchedValues?.procedureId || undefined}
                  onValueChange={(value) => form.setValue("procedureId", value, { shouldValidate: true })}
                >
                  <SelectTrigger className="h-10 text-sm">
                    <SelectValue placeholder="Select procedure" />
                  </SelectTrigger>
                  <SelectContent searchable searchPlaceholder="Search procedure...">
                    {procedureOptions.map((item) => (
                      <SelectItem key={item.id} value={item.id}>
                        {item.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {form.formState.errors.procedureId && (
                  <p className="mt-1 text-xs text-red-500">{form.formState.errors.procedureId.message as string}</p>
                )}
              </div>
            ) : null}

            {sourceMode === "package" ? (
              <div className="space-y-3">
                <div>
                  <Label className="mb-2 block">Package <span className="text-red-500">*</span></Label>
                  <Select
                    value={selectedPackageId || undefined}
                    onValueChange={(value) => {
                      setSelectedPackageId(value);
                      setPackageError(null);
                    }}
                  >
                    <SelectTrigger className="h-10 text-sm">
                      <SelectValue placeholder="Select package" />
                    </SelectTrigger>
                    <SelectContent searchable searchPlaceholder="Search package...">
                      {packageOptions.map((item) => (
                        <SelectItem key={item.id} value={item.id}>
                          {item.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {packageError ? (
                    <p className="mt-1 text-xs text-red-500">{packageError}</p>
                  ) : null}
                </div>

                {selectedPackage ? (
                  <div className="rounded-lg border border-gray-200 dark:border-zinc-800 p-3">
                    <p className="text-[0.625rem] uppercase tracking-wider text-gray-400 dark:text-zinc-500" style={{ fontWeight: 600 }}>
                      Included procedures
                    </p>
                    <div className="mt-2 space-y-1.5">
                      {selectedPackage.procedures.map((procedure, index) => (
                        <div
                          key={`${procedure.procedureId}-${index}`}
                          className="flex items-center justify-between text-xs text-gray-700 dark:text-zinc-300"
                        >
                          <span className="truncate">
                            {index + 1}. {procedure.name}
                            {procedure.code ? (
                              <span className="ml-1 text-gray-400 dark:text-zinc-500">
                                {procedure.code}
                              </span>
                            ) : null}
                          </span>
                          {procedure.totalCost != null ? (
                            <span className="shrink-0 text-gray-500 dark:text-zinc-400">
                              ₹{Number(procedure.totalCost).toLocaleString("en-IN")}
                            </span>
                          ) : null}
                        </div>
                      ))}
                    </div>
                    <p className="mt-2 text-[0.6875rem] text-gray-500 dark:text-zinc-500">
                      Each procedure is added as its own scheduled case using the
                      shared scheduling below.
                    </p>
                  </div>
                ) : null}
              </div>
            ) : null}

            {sourceMode === "custom" ? (
              <CustomPackageBuilder
                form={customForm}
                procedures={procedureOptions}
                departments={departments}
              />
            ) : null}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <Label className="mb-2 block">Doctor <span className="text-red-500">*</span></Label>
                <Select
                  value={watchedValues?.doctorId || undefined}
                  onValueChange={(value) => form.setValue("doctorId", value, { shouldValidate: true })}
                >
                  <SelectTrigger className="h-10 text-sm">
                    <SelectValue placeholder="Select doctor" />
                  </SelectTrigger>
                  <SelectContent>
                    {doctorOptions.map((item) => (
                      <SelectItem key={item.id} value={item.id}>
                        {item.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {form.formState.errors.doctorId && (
                  <p className="mt-1 text-xs text-red-500">{form.formState.errors.doctorId.message as string}</p>
                )}
              </div>

              <div>
                <Label className="mb-2 block">Scheduled Date <span className="text-red-500">*</span></Label>
                <Input
                  type="date"
                  min={getTodayIsoDate()}
                  value={watchedValues?.scheduledDate ?? ""}
                  onChange={(event) => form.setValue("scheduledDate", event.target.value, { shouldValidate: true })}
                />
                {form.formState.errors.scheduledDate && (
                  <p className="mt-1 text-xs text-red-500">{form.formState.errors.scheduledDate.message as string}</p>
                )}
              </div>

              <div>
                <Label className="mb-2 block">Scheduled Time <span className="text-red-500">*</span></Label>
                <Input
                  type="time"
                  value={watchedValues?.scheduledTime ?? ""}
                  onChange={(event) => form.setValue("scheduledTime", event.target.value, { shouldValidate: true })}
                />
                {form.formState.errors.scheduledTime && (
                  <p className="mt-1 text-xs text-red-500">{form.formState.errors.scheduledTime.message as string}</p>
                )}
              </div>

              <div>
                <Label className="mb-2 block">Room</Label>
                <Select
                  value={watchedValues?.roomId ?? "none"}
                  onValueChange={(value) =>
                    form.setValue("roomId", value === "none" ? undefined : value)
                  }
                >
                  <SelectTrigger className="h-10 text-sm">
                    <SelectValue placeholder="Select room" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">No room selected</SelectItem>
                    {roomOptions.map((item) => (
                      <SelectItem key={item.id} value={item.id}>
                        {item.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div>
                <Label className="mb-2 block">Consent Status <span className="text-red-500">*</span></Label>
                <Input
                  value={watchedValues?.consentStatus ?? ""}
                  onChange={(event) => form.setValue("consentStatus", event.target.value, { shouldValidate: true })}
                  placeholder="Pending"
                />
                {form.formState.errors.consentStatus && (
                  <p className="mt-1 text-xs text-red-500">{form.formState.errors.consentStatus.message as string}</p>
                )}
              </div>

              <div>
                <Label className="mb-2 block">Workflow Status</Label>
                <Select
                  value={watchedValues?.status}
                  onValueChange={(value) => form.setValue("status", value as ConsultationProcedureFormValues["status"])}
                >
                  <SelectTrigger className="h-10 text-sm">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {CONSULTATION_PROCEDURE_STATUSES.map((item) => (
                      <SelectItem key={item} value={item}>
                        {item}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div>
                <Label className="mb-2 block">Anesthesia Type</Label>
                <Select
                  value={watchedValues?.anesthesiaType}
                  onValueChange={(value) =>
                    form.setValue("anesthesiaType", value as ConsultationProcedureFormValues["anesthesiaType"])
                  }
                >
                  <SelectTrigger className="h-10 text-sm">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {CONSULTATION_PROCEDURE_ANESTHESIA_TYPES.map((item) => (
                      <SelectItem key={item} value={item}>
                        {item}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div>
                <Label className="mb-2 block">Anesthesiologist</Label>
                <Input
                  value={watchedValues?.anesthesiologist ?? ""}
                  onChange={(event) => form.setValue("anesthesiologist", event.target.value)}
                  placeholder="Optional"
                />
              </div>
            </div>

            <div>
              <Label className="mb-2 block">Special Instructions</Label>
              <Textarea
                rows={4}
                value={watchedValues?.specialInstructions ?? ""}
                onChange={(event) => form.setValue("specialInstructions", event.target.value)}
                placeholder="Procedure preparation, fasting note, room instruction..."
              />
            </div>
          </form>
        </div>

        <SheetFooter className="border-t border-gray-200 dark:border-zinc-800 bg-white dark:bg-black sm:flex-row sm:justify-between">
          <div className="text-xs text-gray-500 dark:text-zinc-400">
            {footerHint}
          </div>
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" form="consultation-procedure-form" disabled={saving}>
              <Save className="w-4 h-4 mr-1.5" />
              {sourceMode === "single" ? "Save Procedure" : "Add Procedures"}
            </Button>
          </div>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
