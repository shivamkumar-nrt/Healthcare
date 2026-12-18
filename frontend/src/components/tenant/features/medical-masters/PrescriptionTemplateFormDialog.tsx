"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Controller, useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2, Save, X } from "lucide-react";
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
  MODAL_HEADER_BAND_CLASS,
  MODAL_HEADER_CLOSE_CLASS,
} from "@/components/ui/dialog";
import {
  ManualPrescriptionTable,
  type PrescriptionTableMedicine,
  type PrescriptionTableRow,
} from "@/components/tenant/features/consultations/ManualPrescriptionTable";
import {
  filterMedicationSuggestions,
  mergeMedicineCatalogues,
} from "@/components/tenant/features/consultations/start-consultation-prescription.helpers";
import {
  pharmacyService,
  type PharmacyMedicineSuggestion,
} from "@/services/pharmacy.service";
import {
  prescriptionTemplateMastersService,
  type PrescriptionTemplate,
  type PrescriptionTemplateDoctor,
} from "@/services/prescription-templates.service";
import { PrescriptionTemplateDiagnosisPicker } from "./PrescriptionTemplateDiagnosisPicker";
import {
  emptyTemplateRow,
  itemsErrorMessage,
  prescriptionTemplateMasterSchema,
  toTemplateFormValues,
  toTemplateInput,
  type PrescriptionTemplateMasterFormValues,
} from "./prescription-template-form.helpers";

/** Select value for "All doctors"; Radix Select cannot hold "". */
const ALL_DOCTORS_VALUE = "__all__";

const FIELD_LABEL =
  "text-xs font-medium text-gray-900 dark:text-white mb-2 block";

/**
 * Add / Edit a prescription template (18-11-2026). The medicines use the
 * consultation's own table, so a template carries exactly what the EMR's
 * Prescriptions section does: medicine (with generic), dose, frequency,
 * timing, duration, start from and instructions, plus general instructions.
 *
 * Not a `<form>`: several cells of the shared table take Enter for their own
 * use without stopping it, which would submit the template half-filled.
 */
export function PrescriptionTemplateFormDialog({
  open,
  template,
  doctors,
  defaultDoctorId,
  onClose,
  onSaved,
}: {
  open: boolean;
  /** null = Add. */
  template: PrescriptionTemplate | null;
  doctors: PrescriptionTemplateDoctor[];
  /** For Add: the signed-in doctor, or "" for All doctors. */
  defaultDoctorId: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [saving, setSaving] = useState(false);
  const [catalogue, setCatalogue] = useState<PharmacyMedicineSuggestion[]>([]);
  const [remoteMatches, setRemoteMatches] = useState<
    PharmacyMedicineSuggestion[]
  >([]);
  const [medicineQuery, setMedicineQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");

  const {
    register,
    control,
    handleSubmit,
    reset,
    setValue,
    getValues,
    setError,
    formState: { errors, isSubmitted },
  } = useForm<PrescriptionTemplateMasterFormValues>({
    resolver: zodResolver(prescriptionTemplateMasterSchema),
    defaultValues: toTemplateFormValues(null, defaultDoctorId),
  });

  // The default doctor is read when the modal opens, not tracked: the doctor
  // list landing late must not wipe a half-filled form.
  const defaultDoctorRef = useRef(defaultDoctorId);
  useEffect(() => {
    defaultDoctorRef.current = defaultDoctorId;
  }, [defaultDoctorId]);
  useEffect(() => {
    if (!open) return;
    reset(toTemplateFormValues(template, defaultDoctorRef.current));
    setMedicineQuery("");
  }, [open, template, reset]);

  // The same catalogue the consultation prefetches, plus a server search for
  // whatever is typed, so a medicine outside the first 500 can still be found.
  useEffect(() => {
    if (!open || catalogue.length > 0) return;
    let active = true;
    pharmacyService
      .listMedicineSuggestions({ limit: 500 })
      .then((items) => {
        if (active) setCatalogue(items.filter((item) => item.isActive));
      })
      .catch(() => {
        if (active) setCatalogue([]);
      });
    return () => {
      active = false;
    };
  }, [open, catalogue.length]);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedQuery(medicineQuery.trim()), 300);
    return () => clearTimeout(timer);
  }, [medicineQuery]);

  useEffect(() => {
    if (debouncedQuery.length < 2) {
      setRemoteMatches([]);
      return;
    }
    let active = true;
    pharmacyService
      .listMedicineSuggestions({ search: debouncedQuery, limit: 100 })
      .then((items) => {
        if (active) setRemoteMatches(items.filter((item) => item.isActive));
      })
      .catch(() => {
        if (active) setRemoteMatches([]);
      });
    return () => {
      active = false;
    };
  }, [debouncedQuery]);

  const rxCatalogue = useMemo(
    () => mergeMedicineCatalogues(catalogue, remoteMatches),
    [catalogue, remoteMatches],
  );
  const suggestions = useMemo(
    () => filterMedicationSuggestions(rxCatalogue, medicineQuery),
    [rxCatalogue, medicineQuery],
  );

  const rows = useWatch({ control, name: "items" }) ?? [];

  const setRows = (next: PrescriptionTableRow[]) =>
    setValue("items", next, { shouldValidate: isSubmitted, shouldDirty: true });

  const findMedicine = (
    row: PrescriptionTableRow,
  ): PrescriptionTableMedicine | null => {
    if (row.medicineId) {
      const byId = rxCatalogue.find((item) => item.id === row.medicineId);
      if (byId) return byId;
    }
    const name = row.medication.trim().toLowerCase();
    return name
      ? (rxCatalogue.find((item) => item.name.toLowerCase() === name) ?? null)
      : null;
  };

  const appendRow = (partial: Partial<PrescriptionTableRow>) =>
    setRows([...getValues("items"), emptyTemplateRow(partial)]);

  const save = async (values: PrescriptionTemplateMasterFormValues) => {
    const input = toTemplateInput(values);
    try {
      setSaving(true);
      if (template) {
        await prescriptionTemplateMastersService.update(template.id, input);
      } else {
        await prescriptionTemplateMastersService.create(input);
      }
      toast.success(
        template
          ? `Template "${input.name}" updated`
          : `Template "${input.name}" created`,
      );
      onSaved();
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Could not save the template";
      if (/name/i.test(message)) {
        setError("name", { type: "server", message });
      } else if (/doctor/i.test(message)) {
        setError("doctorId", { type: "server", message });
      } else {
        setError("root", { type: "server", message });
      }
      toast.error(message);
    } finally {
      setSaving(false);
    }
  };

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      <div className="fixed inset-0 bg-black/50" onClick={onClose} />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="prescription-template-form-title"
        className="relative mx-4 flex max-h-[92vh] w-full max-w-6xl flex-col rounded-lg border border-gray-200 bg-white shadow-xl dark:border-zinc-800 dark:bg-zinc-950"
      >
        <div className={`m-5 mb-0 ${MODAL_HEADER_BAND_CLASS}`}>
          <h2
            id="prescription-template-form-title"
            className="text-lg leading-tight font-semibold tracking-tight"
          >
            {template ? "Edit Prescription Template" : "Add Prescription Template"}
          </h2>
          <button
            type="button"
            aria-label="Close"
            className={MODAL_HEADER_CLOSE_CLASS}
            onClick={onClose}
          >
            <X />
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto px-6 py-4">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-[2fr_1.4fr_1fr]">
            <div>
              <Label htmlFor="template-name" className={FIELD_LABEL}>
                Template Name *
              </Label>
              <Input
                id="template-name"
                {...register("name")}
                className="h-9 text-sm"
                placeholder="e.g. Acne – mild"
                aria-invalid={Boolean(errors.name)}
                aria-describedby={errors.name ? "template-name-error" : undefined}
              />
              {errors.name?.message ? (
                <p id="template-name-error" className="mt-1 text-xs text-red-500">
                  {errors.name.message}
                </p>
              ) : null}
            </div>
            <div>
              <Label className={FIELD_LABEL}>Doctor</Label>
              <Controller
                control={control}
                name="doctorId"
                render={({ field }) => (
                  <Select
                    value={field.value || ALL_DOCTORS_VALUE}
                    onValueChange={(value) =>
                      field.onChange(value === ALL_DOCTORS_VALUE ? "" : value)
                    }
                  >
                    <SelectTrigger
                      className="h-9 text-sm"
                      aria-label="Doctor"
                      aria-invalid={Boolean(errors.doctorId)}
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={ALL_DOCTORS_VALUE}>All doctors</SelectItem>
                      {doctors.map((doctor) => (
                        <SelectItem key={doctor.id} value={doctor.id}>
                          {doctor.fullName}
                        </SelectItem>
                      ))}
                      {field.value &&
                      !doctors.some((doctor) => doctor.id === field.value) ? (
                        // A template whose doctor is outside the caller's list
                        // keeps showing its doctor rather than a blank.
                        <SelectItem value={field.value}>
                          {template?.doctorName ?? "Current doctor"}
                        </SelectItem>
                      ) : null}
                    </SelectContent>
                  </Select>
                )}
              />
              {errors.doctorId?.message ? (
                <p className="mt-1 text-xs text-red-500">
                  {errors.doctorId.message}
                </p>
              ) : null}
            </div>
            <div>
              <Label className={FIELD_LABEL}>Status</Label>
              <Controller
                control={control}
                name="status"
                render={({ field }) => (
                  <Select value={field.value} onValueChange={field.onChange}>
                    <SelectTrigger className="h-9 text-sm" aria-label="Status">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="Active">Active</SelectItem>
                      <SelectItem value="Inactive">Inactive</SelectItem>
                    </SelectContent>
                  </Select>
                )}
              />
            </div>
          </div>

          <div>
            <Label className={FIELD_LABEL}>Diagnoses</Label>
            <p className="-mt-1 mb-2 text-xs text-gray-500 dark:text-zinc-400">
              The template is suggested on a consultation that has one of these
              diagnoses.
            </p>
            <Controller
              control={control}
              name="diagnoses"
              render={({ field }) => (
                <PrescriptionTemplateDiagnosisPicker
                  value={field.value}
                  onChange={field.onChange}
                  invalid={Boolean(errors.diagnoses)}
                />
              )}
            />
            {errors.diagnoses?.message ? (
              <p className="mt-1 text-xs text-red-500">
                {errors.diagnoses.message}
              </p>
            ) : null}
          </div>

          <div>
            <Label className={FIELD_LABEL}>Medicines *</Label>
            <ManualPrescriptionTable
              rows={rows}
              findMedicine={findMedicine}
              onUpdate={(id, field, value) =>
                setRows(
                  getValues("items").map((row) =>
                    row.id === id
                      ? {
                          ...row,
                          [field]: value,
                          // A hand-edited name is no longer the medicine picked.
                          ...(field === "medication"
                            ? { medicineId: undefined }
                            : {}),
                        }
                      : row,
                  ),
                )
              }
              onRemove={(id) =>
                setRows(getValues("items").filter((row) => row.id !== id))
              }
              onReorder={(order) => setRows(order)}
              query={medicineQuery}
              onQueryChange={setMedicineQuery}
              suggestions={suggestions}
              onPickMedicine={(medicine) =>
                appendRow({
                  medication: medicine.name,
                  medicineId: medicine.id,
                  type: medicine.type,
                })
              }
              onAddByName={(name) => appendRow({ medication: name })}
            />
            {itemsErrorMessage(errors.items) ? (
              <p className="mt-1 text-xs text-red-500">
                {itemsErrorMessage(errors.items)}
              </p>
            ) : null}
          </div>

          <div className="border-t border-gray-100 pt-3 dark:border-zinc-800">
            <Label htmlFor="template-general-instructions" className={FIELD_LABEL}>
              General Instructions
            </Label>
            <Textarea
              id="template-general-instructions"
              {...register("generalInstructions")}
              placeholder="Instructions for the whole prescription - take after food, complete the full course, do not skip doses..."
              className="min-h-[80px] text-sm"
            />
            {errors.generalInstructions?.message ? (
              <p className="mt-1 text-xs text-red-500">
                {errors.generalInstructions.message}
              </p>
            ) : null}
          </div>

          {errors.root?.message ? (
            <p className="text-sm text-red-600">{errors.root.message}</p>
          ) : null}
        </div>

        <div className="flex justify-end gap-2 border-t border-gray-200 px-6 py-4 dark:border-zinc-800">
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="button"
            disabled={saving}
            onClick={() => void handleSubmit(save)()}
            style={{ backgroundColor: "var(--brand-primary)" }}
            className="text-white hover:opacity-90"
          >
            {saving ? (
              <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
            ) : (
              <Save className="mr-1.5 h-4 w-4" />
            )}
            {template ? "Update" : "Create"}
          </Button>
        </div>
      </div>
    </div>
  );
}
