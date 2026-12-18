"use client";

import { useEffect, useState } from "react";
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
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  bloodBankSettingsService,
  type BloodBankDonationRule,
} from "@/services/blood-bank-settings.service";
import { BloodBankErrorBanner, RequiredMark } from "./blood-bank-ui";
import { humanizeStatus, mapServerErrorToField, todayLocalDate } from "./blood-bank.helpers";
import {
  describeDonationInterval,
  INTERVAL_UNITS,
  withSelectedOptions,
} from "./settings.helpers";
import {
  donationRuleFormSchema,
  type DonationRuleFormValues,
} from "./settings.validation";

const ANY = "__any__";
const SERVER_FIELDS = ["name", "intervalValue", "effectiveFrom", "effectiveTo"] as const;

export interface RuleDialogState {
  editing?: BloodBankDonationRule;
}

export function BloodBankDonationRuleDialog({
  state,
  banks,
  donationTypes,
  onClose,
  onSaved,
}: {
  state: RuleDialogState | null;
  banks: Array<{ value: string; label: string }>;
  donationTypes: Array<{ value: string; label: string }>;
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
  } = useForm<DonationRuleFormValues>({
    resolver: zodResolver(donationRuleFormSchema),
    defaultValues: {
      name: "",
      bloodBankId: "",
      donationType: "",
      intervalValue: "",
      intervalUnit: "MONTHS",
      effectiveFrom: todayLocalDate(),
      effectiveTo: "",
      isActive: true,
    },
  });

  useEffect(() => {
    if (!state) return;
    reset({
      name: editing?.name ?? "",
      bloodBankId: editing?.bloodBankId ?? "",
      donationType: editing?.donationType ?? "",
      intervalValue: editing ? String(editing.intervalValue) : "",
      intervalUnit: editing?.intervalUnit ?? "MONTHS",
      effectiveFrom: editing?.effectiveFrom ?? todayLocalDate(),
      effectiveTo: editing?.effectiveTo ?? "",
      isActive: editing?.isActive ?? true,
    });
  }, [state, editing, reset]);

  const [intervalValue, intervalUnit] = useWatch({
    control,
    name: ["intervalValue", "intervalUnit"],
  });

  const close = () => {
    setRootError(null);
    onClose();
  };

  const submit = handleSubmit(
    async (values) => {
      setRootError(null);
      const body = {
        name: values.name,
        bloodBankId: values.bloodBankId || null,
        donationType: values.donationType || null,
        intervalValue: Number(values.intervalValue),
        intervalUnit: values.intervalUnit,
        effectiveFrom: values.effectiveFrom,
        effectiveTo: values.effectiveTo || null,
      };
      try {
        if (editing) {
          await bloodBankSettingsService.updateDonationRule(editing.id, body);
          if (values.isActive !== editing.isActive) {
            await bloodBankSettingsService.setDonationRuleActive(
              editing.id,
              values.isActive,
            );
          }
          toast.success(`${values.name} updated`);
        } else {
          await bloodBankSettingsService.createDonationRule({
            ...body,
            isActive: values.isActive,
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
      if (first) document.getElementById(`rule-${first}`)?.focus();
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
            {editing ? "Edit donation interval rule" : "Add donation interval rule"}
          </DialogTitle>
          <DialogDescription>
            How long a donor must wait between donations. A rule for a specific
            bank or donation type applies in place of a general one.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={(event) => void submit(event)} noValidate className="space-y-4">
          {rootError ? <BloodBankErrorBanner message={rootError} /> : null}
          <div>
            <Label htmlFor="rule-name" className="mb-2 block text-xs font-medium">
              Name <RequiredMark />
            </Label>
            <Input
              id="rule-name"
              maxLength={160}
              aria-invalid={Boolean(errors.name)}
              {...register("name")}
            />
            {errors.name?.message ? (
              <p className="mt-1 text-xs text-red-500">{errors.name.message}</p>
            ) : null}
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="rule-bloodBankId" className="mb-2 block text-xs font-medium">
                Blood bank
              </Label>
              <Controller
                control={control}
                name="bloodBankId"
                render={({ field }) => (
                  <Select
                    value={field.value || ANY}
                    onValueChange={(value) => field.onChange(value === ANY ? "" : value)}
                  >
                    <SelectTrigger id="rule-bloodBankId">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={ANY}>All blood banks</SelectItem>
                      {banks.map((bank) => (
                        <SelectItem key={bank.value} value={bank.value}>
                          {bank.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              />
            </div>
            <div>
              <Label htmlFor="rule-donationType" className="mb-2 block text-xs font-medium">
                Donation type
              </Label>
              <Controller
                control={control}
                name="donationType"
                render={({ field }) => (
                  <Select
                    value={field.value || ANY}
                    onValueChange={(value) => field.onChange(value === ANY ? "" : value)}
                  >
                    <SelectTrigger id="rule-donationType">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={ANY}>Any donation type</SelectItem>
                      {withSelectedOptions(
                        donationTypes,
                        field.value ? [field.value] : [],
                      ).map((option) => (
                        <SelectItem key={option.value} value={option.value}>
                          {option.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="rule-intervalValue" className="mb-2 block text-xs font-medium">
                Interval <RequiredMark />
              </Label>
              <Input
                id="rule-intervalValue"
                type="number"
                inputMode="numeric"
                min={1}
                step={1}
                aria-invalid={Boolean(errors.intervalValue)}
                {...register("intervalValue")}
              />
              {errors.intervalValue?.message ? (
                <p className="mt-1 text-xs text-red-500">{errors.intervalValue.message}</p>
              ) : null}
            </div>
            <div>
              <Label htmlFor="rule-intervalUnit" className="mb-2 block text-xs font-medium">
                Unit <RequiredMark />
              </Label>
              <Controller
                control={control}
                name="intervalUnit"
                render={({ field }) => (
                  <Select value={field.value} onValueChange={field.onChange}>
                    <SelectTrigger id="rule-intervalUnit">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {INTERVAL_UNITS.map((unit) => (
                        <SelectItem key={unit} value={unit}>
                          {humanizeStatus(unit)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              />
            </div>
          </div>

          <p
            className="rounded-md bg-gray-50 px-3 py-2 text-xs text-gray-700 dark:bg-zinc-900 dark:text-zinc-300"
            aria-live="polite"
          >
            {describeDonationInterval(Number(intervalValue), intervalUnit)}
          </p>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="rule-effectiveFrom" className="mb-2 block text-xs font-medium">
                Effective from <RequiredMark />
              </Label>
              <Input
                id="rule-effectiveFrom"
                type="date"
                aria-invalid={Boolean(errors.effectiveFrom)}
                {...register("effectiveFrom")}
              />
              {errors.effectiveFrom?.message ? (
                <p className="mt-1 text-xs text-red-500">{errors.effectiveFrom.message}</p>
              ) : null}
            </div>
            <div>
              <Label htmlFor="rule-effectiveTo" className="mb-2 block text-xs font-medium">
                Effective to
              </Label>
              <Input
                id="rule-effectiveTo"
                type="date"
                aria-invalid={Boolean(errors.effectiveTo)}
                {...register("effectiveTo")}
              />
              {errors.effectiveTo?.message ? (
                <p className="mt-1 text-xs text-red-500">{errors.effectiveTo.message}</p>
              ) : (
                <p className="mt-1 text-[0.6875rem] text-gray-500 dark:text-zinc-400">
                  Leave blank for no end date.
                </p>
              )}
            </div>
          </div>

          <Controller
            control={control}
            name="isActive"
            render={({ field }) => (
              <label className="flex items-center gap-3 text-sm text-gray-900 dark:text-white">
                <Switch
                  checked={field.value}
                  onCheckedChange={field.onChange}
                  aria-label="Active"
                />
                Active
              </label>
            )}
          />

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
