"use client";

import { useCallback, useEffect, useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2, RotateCcw, Save } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { bloodBankSettingsService } from "@/services/blood-bank-settings.service";
import { BloodBankMatrixEditor } from "./BloodBankSettingsMatrixEditor";
import {
  BloodBankErrorBanner,
  BloodBankFormSection,
  RequiredMark,
} from "./blood-bank-ui";
import { buildListQuery, mapServerErrorToField } from "./blood-bank.helpers";
import {
  buildMasterOptions,
  normalizeMatrix,
  toggleCode,
  withSelectedOptions,
} from "./settings.helpers";
import {
  settingsFormSchema,
  settingsToFormValues,
  toSettingsPayload,
  type SettingsFormValues,
} from "./settings.validation";

const SERVER_FIELDS = ["unitNumberPrefix", "compatibilityMatrix"] as const;

type NumberField =
  | "nearExpiryHours"
  | "criticalStockThreshold"
  | "reservationExpiryHours"
  | "assessmentValidityHours";

const NUMBER_FIELDS: Array<{
  name: NumberField;
  label: string;
  unit: string;
  step: string;
  help: string;
}> = [
  {
    name: "nearExpiryHours",
    label: "Near-expiry window",
    unit: "hours",
    step: "any",
    help: "Components expiring within this many hours count as near expiry. Leave blank to switch the feature off; the dashboard then shows Not configured, never 0.",
  },
  {
    name: "criticalStockThreshold",
    label: "Critical stock threshold",
    unit: "units per blood group",
    step: "1",
    help: "A blood group is flagged Critical when available stock falls below this. Leave blank and no group is ever flagged.",
  },
  {
    name: "reservationExpiryHours",
    label: "Reservation expiry",
    unit: "hours",
    step: "any",
    help: "How long a reservation holds stock before it lapses. Leave blank and reservations do not expire automatically.",
  },
  {
    name: "assessmentValidityHours",
    label: "Donor assessment validity",
    unit: "hours",
    step: "any",
    help: "How long an eligibility assessment stays valid for a collection. Leave blank and an assessment does not lapse by time.",
  },
];

function CodeMultiSelect({
  options,
  value,
  onChange,
  disabled,
  loading,
  emptyText,
  label,
}: {
  options: Array<{ value: string; label: string }>;
  value: string[];
  onChange: (next: string[]) => void;
  disabled?: boolean;
  loading: boolean;
  emptyText: string;
  label: string;
}) {
  if (loading) return <Skeleton className="h-16 w-full" />;
  if (options.length === 0) {
    return <p className="text-xs text-gray-500 dark:text-zinc-400">{emptyText}</p>;
  }
  return (
    <div
      role="group"
      aria-label={label}
      className="flex flex-wrap gap-2 rounded-md border border-gray-200 p-2 dark:border-zinc-800"
    >
      {options.map((option) => (
        <label
          key={option.value}
          className="flex cursor-pointer items-center gap-2 rounded-md bg-gray-50 px-2.5 py-1.5 text-xs text-gray-900 dark:bg-zinc-900 dark:text-white"
        >
          <Checkbox
            checked={value.includes(option.value)}
            disabled={disabled}
            onCheckedChange={() => onChange(toggleCode(value, option.value))}
          />
          {option.label}
        </label>
      ))}
    </div>
  );
}

export function BloodBankSettingsGeneralTab({ canEdit }: { canEdit: boolean }) {
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [rootError, setRootError] = useState<string | null>(null);
  const [testOptions, setTestOptions] = useState<
    Array<{ value: string; label: string }>
  >([]);
  const [optionsLoading, setOptionsLoading] = useState(true);

  const {
    register,
    control,
    handleSubmit,
    reset,
    setError,
    watch,
    formState: { errors, isSubmitting, isDirty },
  } = useForm<SettingsFormValues>({
    resolver: zodResolver(settingsFormSchema),
    defaultValues: settingsToFormValues({
      nearExpiryHours: null,
      criticalStockThreshold: null,
      reservationExpiryHours: null,
      assessmentValidityHours: null,
      requiredScreeningTestTypes: [],
      requiredUnitTestTypes: [],
      compatibilityMatrix: null,
      disposalRequireDistinctApprover: false,
      disposalRequireDistinctDisposer: false,
      unitNumberPrefix: "",
    }),
  });

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const settings = await bloodBankSettingsService.getSettings();
      reset(
        settingsToFormValues({
          ...settings,
          compatibilityMatrix: normalizeMatrix(settings.compatibilityMatrix),
        }),
      );
    } catch (error) {
      setLoadError(
        error instanceof Error ? error.message : "Failed to load settings",
      );
    } finally {
      setLoading(false);
    }
  }, [reset]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    let cancelled = false;
    const loadOptions = async () => {
      try {
        const response = await bloodBankSettingsService.listMasters(
          buildListQuery({
            limit: 100,
            sortBy: "sortOrder:ASC",
            filters: { type: "TEST_TYPE", isActive: "true" },
          }),
        );
        if (!cancelled) setTestOptions(buildMasterOptions(response.data));
      } catch (error) {
        if (!cancelled) {
          toast.error(
            error instanceof Error ? error.message : "Failed to load test types",
          );
        }
      } finally {
        if (!cancelled) setOptionsLoading(false);
      }
    };
    void loadOptions();
    return () => {
      cancelled = true;
    };
  }, []);

  const onSubmit = async (values: SettingsFormValues) => {
    setRootError(null);
    try {
      const saved = await bloodBankSettingsService.updateSettings(
        toSettingsPayload(values),
      );
      reset(
        settingsToFormValues({
          ...saved,
          compatibilityMatrix: normalizeMatrix(saved.compatibilityMatrix),
        }),
      );
      toast.success("Blood Bank settings saved");
    } catch (error) {
      const mapped = mapServerErrorToField(error, SERVER_FIELDS);
      if (mapped.field === "root") setRootError(mapped.message);
      else setError(mapped.field, { type: "server", message: mapped.message });
      toast.error(mapped.message);
    }
  };

  const submit = handleSubmit(onSubmit, (invalid) => {
    const first = Object.keys(invalid)[0];
    if (first) document.getElementById(`settings-${first}`)?.focus();
  });

  if (loading) {
    return (
      <div className="space-y-3">
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-40 w-full" />
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="space-y-3">
        <BloodBankErrorBanner message={loadError} />
        <Button variant="outline" size="sm" onClick={() => void load()}>
          Try again
        </Button>
      </div>
    );
  }

  return (
    <form
      onSubmit={(event) => void submit(event)}
      noValidate
      className="overflow-hidden rounded-lg border border-gray-200 bg-white dark:border-zinc-800 dark:bg-black"
    >
      {rootError ? (
        <div className="p-4">
          <BloodBankErrorBanner message={rootError} />
        </div>
      ) : null}

      <BloodBankFormSection
        title="Timing & thresholds"
        description="Each value left blank switches its feature off rather than assuming a default."
      >
        <div className="grid gap-4 md:grid-cols-2">
          {NUMBER_FIELDS.map((field) => (
            <div key={field.name}>
              <Label htmlFor={`settings-${field.name}`} className="mb-2 block text-xs font-medium">
                {field.label} <span className="text-gray-400">({field.unit})</span>
              </Label>
              <Input
                id={`settings-${field.name}`}
                type="number"
                inputMode="decimal"
                min={0}
                step={field.step}
                placeholder="Not configured"
                disabled={!canEdit}
                aria-invalid={Boolean(errors[field.name])}
                {...register(field.name)}
              />
              {errors[field.name]?.message ? (
                <p className="mt-1 text-xs text-red-500">{errors[field.name]?.message}</p>
              ) : null}
              <p className="mt-1 text-[0.6875rem] leading-relaxed text-gray-500 dark:text-zinc-400">
                {field.help}
              </p>
            </div>
          ))}
        </div>
      </BloodBankFormSection>

      <BloodBankFormSection
        title="Mandatory tests"
        description="Which test types must be recorded before a donor sample or a unit can move on. Test types are managed under Masters."
      >
        <div>
          <Label className="mb-2 block text-xs font-medium">
            Donor screening tests
          </Label>
          <Controller
            control={control}
            name="requiredScreeningTestTypes"
            render={({ field }) => (
              <CodeMultiSelect
                label="Required screening test types"
                options={withSelectedOptions(testOptions, field.value)}
                value={field.value}
                onChange={field.onChange}
                disabled={!canEdit}
                loading={optionsLoading}
                emptyText="No active test types yet. Add them under Masters."
              />
            )}
          />
          <p className="mt-1 text-[0.6875rem] text-gray-500 dark:text-zinc-400">
            With none selected, no screening test is mandatory.
          </p>
        </div>
        <div>
          <Label className="mb-2 block text-xs font-medium">
            Unit tests required before release
          </Label>
          <Controller
            control={control}
            name="requiredUnitTestTypes"
            render={({ field }) => (
              <CodeMultiSelect
                label="Required unit test types"
                options={withSelectedOptions(testOptions, field.value)}
                value={field.value}
                onChange={field.onChange}
                disabled={!canEdit}
                loading={optionsLoading}
                emptyText="No active test types yet. Add them under Masters."
              />
            )}
          />
          {watch("requiredUnitTestTypes").length === 0 ? (
            <p className="mt-1 text-[0.6875rem] text-amber-600 dark:text-amber-400">
              Release is blocked until at least one mandatory unit test is configured.
            </p>
          ) : null}
        </div>
      </BloodBankFormSection>

      <BloodBankFormSection
        title="Compatibility matrix"
        description="Recipient blood group to the donor groups it may receive."
      >
        <Controller
          control={control}
          name="compatibilityMatrix"
          render={({ field }) => (
            <BloodBankMatrixEditor
              value={field.value}
              onChange={field.onChange}
              disabled={!canEdit}
            />
          )}
        />
        {typeof errors.compatibilityMatrix?.message === "string" ? (
          <p className="text-xs text-red-500">{String(errors.compatibilityMatrix.message)}</p>
        ) : null}
      </BloodBankFormSection>

      <BloodBankFormSection
        title="Disposal controls"
        description="Segregation of duties for disposing of blood products."
      >
        {(
          [
            [
              "disposalRequireDistinctApprover",
              "Approver must differ from requester",
              "Off: the person who requests a disposal may also approve it.",
            ],
            [
              "disposalRequireDistinctDisposer",
              "Disposer must differ from approver",
              "Off: the person who approves a disposal may also carry it out.",
            ],
          ] as const
        ).map(([name, label, help]) => (
          <Controller
            key={name}
            control={control}
            name={name}
            render={({ field }) => (
              <label className="flex items-start gap-3">
                <Switch
                  checked={field.value}
                  onCheckedChange={field.onChange}
                  disabled={!canEdit}
                  aria-label={label}
                />
                <span>
                  <span className="block text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
                    {label}
                  </span>
                  <span className="block text-[0.6875rem] text-gray-500 dark:text-zinc-400">
                    {help}
                  </span>
                </span>
              </label>
            )}
          />
        ))}
      </BloodBankFormSection>

      <BloodBankFormSection
        title="Numbering"
        description="Prefix used when unit numbers are generated."
      >
        <div className="max-w-xs">
          <Label htmlFor="settings-unitNumberPrefix" className="mb-2 block text-xs font-medium">
            Unit number prefix <RequiredMark />
          </Label>
          <Input
            id="settings-unitNumberPrefix"
            maxLength={8}
            className="uppercase"
            disabled={!canEdit}
            aria-invalid={Boolean(errors.unitNumberPrefix)}
            {...register("unitNumberPrefix")}
          />
          {errors.unitNumberPrefix?.message ? (
            <p className="mt-1 text-xs text-red-500">{errors.unitNumberPrefix.message}</p>
          ) : null}
          <p className="mt-1 text-[0.6875rem] text-gray-500 dark:text-zinc-400">
            1-8 letters or digits. Affects units created from now on.
          </p>
        </div>
      </BloodBankFormSection>

      {canEdit ? (
        <div className="flex justify-end gap-2 border-t border-gray-200 px-4 py-3 dark:border-zinc-800 md:px-6">
          <Button
            type="button"
            variant="outline"
            disabled={isSubmitting || !isDirty}
            onClick={() => void load()}
          >
            <RotateCcw className="h-3.5 w-3.5" /> Discard changes
          </Button>
          <Button type="submit" disabled={isSubmitting || !isDirty}>
            {isSubmitting ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Save className="h-4 w-4" />
            )}
            Save settings
          </Button>
        </div>
      ) : (
        <div className="border-t border-gray-200 px-4 py-3 text-xs text-gray-500 dark:border-zinc-800 dark:text-zinc-400 md:px-6">
          You can view these settings but not change them.
        </div>
      )}
    </form>
  );
}
