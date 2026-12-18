"use client";

import { useEffect, useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  bloodBankSettingsService,
  type BloodBankMaster,
} from "@/services/blood-bank-settings.service";
import { BloodBankErrorBanner, RequiredMark } from "./blood-bank-ui";
import { humanizeStatus, mapServerErrorToField } from "./blood-bank.helpers";
import {
  buildMasterConfig,
  masterTypeLabel,
  reasonClassesFor,
  type MasterType,
} from "./settings.helpers";
import { masterFormSchema, type MasterFormValues } from "./settings.validation";

const SERVER_FIELDS = ["name", "shelfLifeHours"] as const;
const NO_CLASS = "__none__";

function asConfig(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

export interface MasterDialogState {
  editing?: BloodBankMaster;
}

export function BloodBankMasterDialog({
  type,
  state,
  onClose,
  onSaved,
}: {
  type: MasterType;
  state: MasterDialogState | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const editing = state?.editing;
  const [rootError, setRootError] = useState<string | null>(null);
  const {
    register,
    control,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<MasterFormValues>({
    resolver: zodResolver(masterFormSchema),
    defaultValues: {
      type,
      name: "",
      description: "",
      sortOrder: "0",
      isActive: true,
      shelfLifeHours: "",
      reasonClass: "",
    },
  });

  useEffect(() => {
    if (!state) return;
    const config = asConfig(editing?.config);
    reset({
      type,
      name: editing?.name ?? "",
      description: editing?.description ?? "",
      sortOrder: String(editing?.sortOrder ?? 0),
      isActive: editing?.isActive ?? true,
      shelfLifeHours:
        typeof config.shelfLifeHours === "number"
          ? String(config.shelfLifeHours)
          : "",
      reasonClass:
        typeof config.reasonClass === "string" ? config.reasonClass : "",
    });
  }, [state, editing, type, reset]);

  const reasonClasses = reasonClassesFor(type);

  const close = () => {
    setRootError(null);
    onClose();
  };

  const submit = handleSubmit(
    async (values) => {
      setRootError(null);
      const sortOrder = values.sortOrder === "" ? 0 : Number(values.sortOrder);
      const config = buildMasterConfig(
        type,
        values,
        asConfig(editing?.config),
      );
      try {
        if (editing) {
          await bloodBankSettingsService.updateMaster(editing.id, {
            name: values.name,
            description: values.description || null,
            sortOrder,
            isActive: values.isActive,
            config,
          });
          toast.success(`${values.name} updated`);
        } else {
          await bloodBankSettingsService.createMaster({
            type,
            name: values.name,
            description: values.description || null,
            sortOrder,
            isActive: values.isActive,
            config,
          });
          toast.success(`${values.name} added`);
        }
        onSaved();
        close();
      } catch (error) {
        const mapped = mapServerErrorToField(error, SERVER_FIELDS);
        if (mapped.field === "root") setRootError(mapped.message);
        else setError(mapped.field, { type: "server", message: mapped.message });
        toast.error(mapped.message);
      }
    },
    (invalid) => {
      const first = Object.keys(invalid)[0];
      if (first) document.getElementById(`master-${first}`)?.focus();
    },
  );

  return (
    <Dialog
      open={state !== null}
      onOpenChange={(open) => {
        if (!open && !isSubmitting) close();
      }}
    >
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>
            {editing ? "Edit" : "Add"} {masterTypeLabel(type).toLowerCase()}
          </DialogTitle>
          <DialogDescription>
            {editing
              ? `Code ${editing.code} is what other records store, so it cannot change.`
              : "The code is generated from the name and cannot be changed afterwards."}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={(event) => void submit(event)} noValidate className="space-y-4">
          {rootError ? <BloodBankErrorBanner message={rootError} /> : null}
          <div>
            <Label htmlFor="master-name" className="mb-2 block text-xs font-medium">
              Name <RequiredMark />
            </Label>
            <Input
              id="master-name"
              maxLength={160}
              aria-invalid={Boolean(errors.name)}
              {...register("name")}
            />
            {errors.name?.message ? (
              <p className="mt-1 text-xs text-red-500">{errors.name.message}</p>
            ) : null}
          </div>

          {type === "COMPONENT" ? (
            <div>
              <Label htmlFor="master-shelfLifeHours" className="mb-2 block text-xs font-medium">
                Shelf life (hours) <RequiredMark />
              </Label>
              <Input
                id="master-shelfLifeHours"
                type="number"
                inputMode="decimal"
                min={0}
                step="any"
                aria-invalid={Boolean(errors.shelfLifeHours)}
                {...register("shelfLifeHours")}
              />
              {errors.shelfLifeHours?.message ? (
                <p className="mt-1 text-xs text-red-500">{errors.shelfLifeHours.message}</p>
              ) : null}
              <p className="mt-1 text-[0.6875rem] text-amber-600 dark:text-amber-400">
                Components cannot be processed until a shelf life is set; none is
                ever assumed.
              </p>
            </div>
          ) : null}

          {reasonClasses.length > 0 ? (
            <div>
              <Label htmlFor="master-reasonClass" className="mb-2 block text-xs font-medium">
                Report class
              </Label>
              <Controller
                control={control}
                name="reasonClass"
                render={({ field }) => (
                  <Select
                    value={field.value || NO_CLASS}
                    onValueChange={(value) =>
                      field.onChange(value === NO_CLASS ? "" : value)
                    }
                  >
                    <SelectTrigger id="master-reasonClass">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={NO_CLASS}>Not classified</SelectItem>
                      {reasonClasses.map((option) => (
                        <SelectItem key={option} value={option}>
                          {humanizeStatus(option)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              />
              {errors.reasonClass?.message ? (
                <p className="mt-1 text-xs text-red-500">{errors.reasonClass.message}</p>
              ) : null}
              <p className="mt-1 text-[0.6875rem] text-gray-500 dark:text-zinc-400">
                Groups this reason in disposal and wastage reports.
              </p>
            </div>
          ) : null}

          <div>
            <Label htmlFor="master-description" className="mb-2 block text-xs font-medium">
              Description
            </Label>
            <Textarea
              id="master-description"
              rows={2}
              maxLength={1000}
              {...register("description")}
            />
            {errors.description?.message ? (
              <p className="mt-1 text-xs text-red-500">{errors.description.message}</p>
            ) : null}
          </div>

          <div className="grid items-end gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="master-sortOrder" className="mb-2 block text-xs font-medium">
                Sort order
              </Label>
              <Input
                id="master-sortOrder"
                type="number"
                min={0}
                max={100000}
                step={1}
                aria-invalid={Boolean(errors.sortOrder)}
                {...register("sortOrder")}
              />
              {errors.sortOrder?.message ? (
                <p className="mt-1 text-xs text-red-500">{errors.sortOrder.message}</p>
              ) : null}
            </div>
            <Controller
              control={control}
              name="isActive"
              render={({ field }) => (
                <label className="flex items-center gap-3 pb-2 text-sm text-gray-900 dark:text-white">
                  <Switch
                    checked={field.value}
                    onCheckedChange={field.onChange}
                    aria-label="Active"
                  />
                  Active
                </label>
              )}
            />
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" disabled={isSubmitting} onClick={close}>
              Cancel
            </Button>
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              {editing ? "Save" : "Add"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
