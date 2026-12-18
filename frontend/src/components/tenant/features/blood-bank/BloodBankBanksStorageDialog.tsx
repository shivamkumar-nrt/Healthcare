"use client";

import { useEffect, useMemo, useState } from "react";
import { Controller, useForm, useWatch } from "react-hook-form";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  bloodBankBanksService,
  type BloodBankStorageLocation,
} from "@/services/blood-bank-banks.service";
import { BloodBankErrorBanner, RequiredMark } from "./blood-bank-ui";
import { humanizeStatus, mapServerErrorToField } from "./blood-bank.helpers";
import {
  requiredParentLevel,
  STORAGE_LEVELS,
  storageFormSchema,
  type StorageFormValues,
  type StorageLevel,
} from "./banks.validation";

const SERVER_FIELDS = ["name"] as const;

export interface StorageDialogState {
  /** Present when editing; level and parent are fixed once created. */
  editing?: BloodBankStorageLocation;
  /** Pre-selected level/parent when adding from a tree node. */
  presetLevel?: StorageLevel;
  presetParentId?: string;
}

export function BloodBankStorageDialog({
  bloodBankId,
  locations,
  state,
  onClose,
  onSaved,
}: {
  bloodBankId: string;
  locations: BloodBankStorageLocation[];
  state: StorageDialogState | null;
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
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<StorageFormValues>({
    resolver: zodResolver(storageFormSchema),
    defaultValues: { level: "AREA", parentId: "", name: "" },
  });

  useEffect(() => {
    if (!state) return;
    reset({
      level: editing?.level ?? state.presetLevel ?? "AREA",
      parentId: editing?.parentId ?? state.presetParentId ?? "",
      name: editing?.name ?? "",
    });
  }, [state, editing, reset]);

  const level = useWatch({ control, name: "level" });
  const parentLevel = requiredParentLevel(level);
  const parentOptions = useMemo(
    () =>
      parentLevel
        ? locations.filter(
            (location) =>
              location.level === parentLevel && location.status === "ACTIVE",
          )
        : [],
    [locations, parentLevel],
  );

  const close = () => {
    setRootError(null);
    onClose();
  };

  const submit = handleSubmit(
    async (values) => {
      setRootError(null);
      try {
        if (editing) {
          await bloodBankBanksService.updateStorage(editing.id, {
            name: values.name,
          });
          toast.success(`${values.name} updated`);
        } else {
          await bloodBankBanksService.createStorage({
            bloodBankId,
            level: values.level,
            parentId: values.parentId || null,
            name: values.name,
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
      if (first) document.getElementById(`storage-${first}`)?.focus();
    },
  );

  return (
    <Dialog
      open={state !== null}
      onOpenChange={(open) => {
        if (!open && !isSubmitting) close();
      }}
    >
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>
            {editing ? "Edit storage location" : "Add storage location"}
          </DialogTitle>
          <DialogDescription>
            An area has no parent, a unit sits under an area and a shelf under a
            unit.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={(event) => void submit(event)} noValidate className="space-y-4">
          {rootError ? <BloodBankErrorBanner message={rootError} /> : null}
          <div>
            <Label htmlFor="storage-level" className="mb-2 block text-xs font-medium">
              Level <RequiredMark />
            </Label>
            <Controller
              control={control}
              name="level"
              render={({ field }) => (
                <Select
                  value={field.value}
                  disabled={Boolean(editing)}
                  onValueChange={(value) => {
                    field.onChange(value);
                    setValue("parentId", "");
                  }}
                >
                  <SelectTrigger id="storage-level">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {STORAGE_LEVELS.map((option) => (
                      <SelectItem key={option} value={option}>
                        {humanizeStatus(option)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            />
          </div>
          {parentLevel ? (
            <div>
              <Label htmlFor="storage-parentId" className="mb-2 block text-xs font-medium">
                {humanizeStatus(parentLevel)} <RequiredMark />
              </Label>
              <Controller
                control={control}
                name="parentId"
                render={({ field }) => (
                  <Select
                    value={field.value || undefined}
                    disabled={Boolean(editing)}
                    onValueChange={field.onChange}
                  >
                    <SelectTrigger id="storage-parentId">
                      <SelectValue
                        placeholder={
                          parentOptions.length === 0 && !editing
                            ? `No active ${parentLevel.toLowerCase()} yet`
                            : `Choose ${parentLevel.toLowerCase()}`
                        }
                      />
                    </SelectTrigger>
                    <SelectContent>
                      {(editing
                        ? locations.filter((l) => l.id === editing.parentId)
                        : parentOptions
                      ).map((location) => (
                        <SelectItem key={location.id} value={location.id}>
                          {location.code} · {location.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              />
              {errors.parentId?.message ? (
                <p className="mt-1 text-xs text-red-500">{errors.parentId.message}</p>
              ) : null}
            </div>
          ) : null}
          <div>
            <Label htmlFor="storage-name" className="mb-2 block text-xs font-medium">
              Name <RequiredMark />
            </Label>
            <Input
              id="storage-name"
              maxLength={160}
              {...register("name")}
              aria-invalid={Boolean(errors.name)}
            />
            {errors.name?.message ? (
              <p className="mt-1 text-xs text-red-500">{errors.name.message}</p>
            ) : null}
            <p className="mt-1 text-xs text-gray-500 dark:text-zinc-400">
              {editing
                ? `Code ${editing.code} was generated when this location was added.`
                : "A code is generated automatically when you save."}
            </p>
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
