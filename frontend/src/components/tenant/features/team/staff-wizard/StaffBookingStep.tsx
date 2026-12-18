"use client";

import { useMemo } from "react";
import { Controller, UseFormReturn } from "react-hook-form";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/components/ui/utils";
import type { AssignableBranch } from "@/services/users.service";
import { resolveSlotStep } from "../staff-schedule.helpers";
import { WeeklyTimingsTable } from "./WeeklyTimingsTable";
import { StaffLeaveManager } from "./StaffLeaveManager";
import type { StaffWizardValues } from "../staff-onboarding.schema";
import { emptyConsultationType } from "../staff-onboarding.schema";
import { TaxRateSelect } from "@/components/tenant/features/settings/TaxRateSelect";
import { useTaxRates } from "@/components/tenant/features/settings/use-tax-rates";
import {
  LEAVE_NOTICE_OPTIONS,
  SLOT_RULE_DEFINITIONS,
  WEEKDAYS,
} from "../staff-onboarding.constants";
import {
  AddRowButton,
  EmptyRowsNote,
  Field,
  FieldRow,
  Fieldset,
  NoteBox,
  RepeatHead,
  RepeatRow,
  SmallSwitch,
  ToggleRow,
  compactInput,
  compactSelectTrigger,
} from "./fields";
import { previewSlots } from "./schedule-math";

interface Props {
  form: UseFormReturn<StaffWizardValues>;
  /**
   * The member being edited. Leave history and Apply leave need an existing
   * record, so they are left out for a new or self-onboarding member.
   */
  staffId?: string | null;
  /** A therapist's timings are all procedure timings. */
  procedureOnly?: boolean;
  branches: AssignableBranch[];
  /** Clinic defaults each override is compared against. */
  clinicStandards: Record<
    string,
    {
      numericValue: number | null;
      unit: string | null;
      textValue: string | null;
      isLocked: boolean;
    }
  >;
}

const CONSULT_GRID =
  "grid-cols-[1fr] sm:grid-cols-[minmax(0,1.6fr)_150px_120px_130px_auto]";

const describeStandard = (
  ruleKey: string,
  standard: Props["clinicStandards"][string] | undefined,
): string => {
  if (!standard) {
    return "—";
  }
  const definition = SLOT_RULE_DEFINITIONS.find(
    (item) => item.ruleKey === ruleKey,
  );
  if (definition?.kind === "choice") {
    const choice = definition.choices?.find(
      (option) => option.value === standard.textValue,
    );
    return choice?.label ?? standard.textValue ?? "—";
  }
  if (standard.numericValue == null) {
    return "—";
  }
  return `${standard.numericValue} ${standard.unit ?? ""}`.trim();
};

export function StaffBookingStep({
  form,
  branches,
  clinicStandards,
  staffId,
  procedureOnly = false,
}: Props) {
  const slotStep = resolveSlotStep(
    form.watch("onboarding.slotRules"),
    clinicStandards,
  );
  const { control, register, watch, setValue } = form;

  const slotRules = watch("onboarding.slotRules");
  const weeklySchedule = watch("onboarding.weeklySchedule");
  const consultationTypes = watch("onboarding.consultationTypes");
  // Each type's GST, from GST & Taxes (04-11-2026); exempt until picked.
  const { rates: taxRates } = useTaxRates();
  const exemptTaxId = taxRates.find((rate) => rate.isExempt)?.id ?? null;
  const recurringDaysOff = watch("onboarding.recurringDaysOff");

  const ruleValue = (ruleKey: string) =>
    slotRules.find((rule) => rule.ruleKey === ruleKey);

  const effectiveNumber = (ruleKey: string, fallback: number) => {
    const rule = ruleValue(ruleKey);
    if (rule?.useCustom && rule.numericValue.trim() !== "") {
      const parsed = Number(rule.numericValue);
      return Number.isFinite(parsed) ? parsed : fallback;
    }
    return clinicStandards[ruleKey]?.numericValue ?? fallback;
  };

  const firstSitting =
    weeklySchedule.find((day) => day.isWorking)?.sessions[0]?.startTime ??
    "10:00";

  const preview = useMemo(
    () =>
      previewSlots(
        effectiveNumber("default_appointment_length", 15),
        effectiveNumber("gap_between_appointments", 5),
        Number(
          ruleValue("patients_per_slot")?.useCustom
            ? ruleValue("patients_per_slot")?.textValue
            : (clinicStandards.patients_per_slot?.textValue ?? "1"),
        ) || 1,
        firstSitting,
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [slotRules, clinicStandards, firstSitting],
  );

  const setRule = (
    ruleKey: string,
    patch: Partial<StaffWizardValues["onboarding"]["slotRules"][number]>,
  ) => {
    setValue(
      "onboarding.slotRules",
      slotRules.map((rule) =>
        rule.ruleKey === ruleKey ? { ...rule, ...patch } : rule,
      ),
      { shouldDirty: true },
    );
  };

  const resetAllRules = () =>
    setValue(
      "onboarding.slotRules",
      slotRules.map((rule) => ({ ...rule, useCustom: false })),
      { shouldDirty: true },
    );

  const toggleDayOff = (day: string) =>
    setValue(
      "onboarding.recurringDaysOff",
      recurringDaysOff.includes(day)
        ? recurringDaysOff.filter((item) => item !== day)
        : [...recurringDaysOff, day],
      { shouldDirty: true },
    );

  return (
    <>
      <Fieldset legend="Availability">
        <div className="rounded-[9px] border border-border">
          <Controller
            control={control}
            name="onboarding.acceptingOnlineBookings"
            render={({ field }) => (
              <ToggleRow
                title="Accepting online bookings"
                hint="Turn off and this member stays bookable at the front desk only."
                checked={field.value}
                onCheckedChange={field.onChange}
              />
            )}
          />
          <Controller
            control={control}
            name="onboarding.acceptingNewPatients"
            render={({ field }) => (
              <ToggleRow
                title="Accepting new patients"
                hint="When off, only existing patients can book a follow-up."
                checked={field.value}
                onCheckedChange={field.onChange}
              />
            )}
          />
          <Controller
            control={control}
            name="onboarding.teleconsultationEnabled"
            render={({ field }) => (
              <ToggleRow
                title="Teleconsultation"
                hint="Video consults, billed separately from in-clinic visits."
                checked={field.value}
                onCheckedChange={field.onChange}
              />
            )}
          />
        </div>
      </Fieldset>

      <Fieldset legend="Slot rules">
        <div className="mb-3.5 flex items-start gap-3.5 rounded-[9px] border border-border bg-muted/30 px-3.5 py-3">
          <div className="flex-1">
            <p className="text-xs font-medium text-foreground">
              Clinic standard applies
            </p>
            <p className="mt-0.5 text-[11.5px] leading-[1.5] text-muted-foreground">
              An administrator sets one standard for the whole clinic so the
              calendar behaves the same at every branch. Override any row —
              changes apply only to this member&apos;s calendar.
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={resetAllRules}
            className="h-auto shrink-0 px-3 py-1.5 text-[11.5px]"
          >
            Reset all to standard
          </Button>
        </div>

        <div className="overflow-hidden rounded-[9px] border border-border">
          <div className="hidden grid-cols-[minmax(0,1.55fr)_118px_52px_minmax(0,1fr)] gap-3 border-b border-border bg-muted/40 px-3.5 py-2.5 text-[9.5px] font-semibold uppercase tracking-[0.13em] text-muted-foreground md:grid">
            <span>Setting</span>
            <span>Clinic standard</span>
            <span>Mine</span>
            <span>Value</span>
          </div>

          {SLOT_RULE_DEFINITIONS.map((definition) => {
            const rule = ruleValue(definition.ruleKey);
            const standard = clinicStandards[definition.ruleKey];
            const isLocked = standard?.isLocked ?? false;
            const isOn = Boolean(rule?.useCustom) && !isLocked;

            return (
              <div
                key={definition.ruleKey}
                className={cn(
                  "grid grid-cols-1 items-center gap-3 border-b border-border px-3.5 py-2.5 last:border-b-0 md:grid-cols-[minmax(0,1.55fr)_118px_52px_minmax(0,1fr)]",
                  isOn && "bg-primary/[0.04]",
                )}
              >
                <div>
                  <p className="text-xs font-medium text-foreground">
                    {definition.label}
                  </p>
                  <p className="mt-0.5 text-[11px] leading-[1.45] text-muted-foreground">
                    {definition.hint}
                  </p>
                </div>

                <span
                  className={cn(
                    "font-mono text-[11.5px] text-muted-foreground",
                    isOn && "line-through opacity-60",
                  )}
                >
                  {describeStandard(definition.ruleKey, standard)}
                </span>

                {isLocked ? (
                  <span className="text-[10.5px] tracking-[0.04em] text-muted-foreground/70">
                    Locked
                  </span>
                ) : (
                  <SmallSwitch
                    label={`Override ${definition.label}`}
                    checked={isOn}
                    onCheckedChange={(next) =>
                      setRule(definition.ruleKey, { useCustom: next })
                    }
                  />
                )}

                {definition.kind === "quantity" ? (
                  <div className="flex items-center gap-1.5">
                    <Input
                      inputMode="numeric"
                      disabled={!isOn}
                      value={rule?.numericValue ?? ""}
                      onChange={(event) =>
                        setRule(definition.ruleKey, {
                          numericValue: event.target.value,
                        })
                      }
                      className={cn(compactInput, "w-[68px] text-right")}
                      aria-label={`${definition.label} value`}
                    />
                    <Select
                      disabled={!isOn}
                      value={rule?.unit || definition.units?.[0]?.value}
                      onValueChange={(value) =>
                        setRule(definition.ruleKey, { unit: value })
                      }
                    >
                      <SelectTrigger
                        className={cn(
                          compactSelectTrigger,
                          "min-w-[88px] flex-1",
                        )}
                        aria-label={`${definition.label} unit`}
                      >
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {definition.units?.map((unit) => (
                          <SelectItem key={unit.value} value={unit.value}>
                            {unit.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                ) : (
                  <Select
                    disabled={!isOn}
                    value={rule?.textValue || definition.choices?.[0]?.value}
                    onValueChange={(value) =>
                      setRule(definition.ruleKey, { textValue: value })
                    }
                  >
                    <SelectTrigger
                      className={compactSelectTrigger}
                      aria-label={definition.label}
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {definition.choices?.map((choice) => (
                        <SelectItem key={choice.value} value={choice.value}>
                          {choice.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              </div>
            );
          })}
        </div>

        <NoteBox title="What this produces" className="mt-3.5">
          {preview.slotLength} min appointment + {preview.gap} min gap → a slot
          every {preview.slotLength + preview.gap} min, {preview.perSlot}{" "}
          patient
          {preview.perSlot === 1 ? "" : "s"} per slot, about{" "}
          <strong className="text-foreground">
            {preview.patientsPerHour} patients an hour
          </strong>
          .
          <span className="mt-1 block font-mono text-[11.5px] text-primary">
            Starting {preview.firstSlots.join(" → ")} …
          </span>
        </NoteBox>
      </Fieldset>

      <Fieldset legend="Weekly timings">
        <WeeklyTimingsTable
          form={form}
          branches={branches}
          slotMinutes={slotStep.slotMinutes}
          procedureOnly={procedureOnly}
        />
      </Fieldset>

      <Fieldset legend="Consultations offered">
        <RepeatHead
          columns={["Type of consultation", "Duration", "Amount (₹)", "GST", ""]}
          className={CONSULT_GRID}
        />
        {consultationTypes.length === 0 ? (
          <EmptyRowsNote>
            None added — the consultation fee on the staff record is used.
          </EmptyRowsNote>
        ) : null}
        {consultationTypes.map((row, index) => (
          <RepeatRow
            key={row.key}
            className={CONSULT_GRID}
            onRemove={() =>
              setValue(
                "onboarding.consultationTypes",
                consultationTypes.filter((_, itemIndex) => itemIndex !== index),
                { shouldDirty: true },
              )
            }
            removeLabel="Remove consultation type"
          >
            <Input
              placeholder="New consultation"
              className={compactInput}
              {...register(`onboarding.consultationTypes.${index}.name`)}
            />
            <div className="flex items-center gap-1.5">
              <Input
                inputMode="numeric"
                className={cn(compactInput, "w-[64px] text-right")}
                aria-label="Duration"
                {...register(`onboarding.consultationTypes.${index}.duration`)}
              />
              <Controller
                control={control}
                name={`onboarding.consultationTypes.${index}.durationUnit`}
                render={({ field }) => (
                  <Select value={field.value} onValueChange={field.onChange}>
                    <SelectTrigger
                      className={cn(compactSelectTrigger, "flex-1")}
                      aria-label="Duration unit"
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="minutes">minutes</SelectItem>
                      <SelectItem value="hours">hours</SelectItem>
                    </SelectContent>
                  </Select>
                )}
              />
            </div>
            <Input
              inputMode="decimal"
              className={compactInput}
              aria-label="Amount"
              {...register(`onboarding.consultationTypes.${index}.amount`)}
            />
            <Controller
              control={control}
              name={`onboarding.consultationTypes.${index}.taxRateId`}
              render={({ field }) => (
                <TaxRateSelect
                  rates={taxRates}
                  ariaLabel={`GST for ${row.name || "this consultation"}`}
                  value={field.value ?? exemptTaxId}
                  onPick={(rate) => field.onChange(rate.id)}
                  className={compactSelectTrigger}
                />
              )}
            />
          </RepeatRow>
        ))}
        <div className="mb-2">
          <AddRowButton
            onClick={() =>
              setValue(
                "onboarding.consultationTypes",
                [...consultationTypes, emptyConsultationType()],
                { shouldDirty: true },
              )
            }
          >
            Add consultation type
          </AddRowButton>
        </div>
        <p className="text-[11px] leading-[1.5] text-muted-foreground">
          Amount zero means the consultation is included in a package or waived.
          Whether the fee shows on the booking page is a choice made in step 6.
          Procedure pricing lives in the clinic&apos;s service catalogue, not
          here.
        </p>
      </Fieldset>

      <Fieldset legend="Leave">
        <FieldRow>
          <Field
            label="Recurring days off"
            hint="Switch a day off in the timings table above instead if it varies by branch."
          >
            <div className="flex flex-wrap gap-1.5">
              {WEEKDAYS.map((day) => (
                <label
                  key={day}
                  className="flex items-center gap-1.5 rounded-md border border-border px-2 py-1.5 text-[11.5px]"
                >
                  <Checkbox
                    checked={recurringDaysOff.includes(day)}
                    onCheckedChange={() => toggleDayOff(day)}
                  />
                  {day.slice(0, 3)}
                </label>
              ))}
            </div>
          </Field>
          <Field
            label="Notice for planned leave"
            hint="Booked patients are auto-notified on WhatsApp when leave is approved."
          >
            <Controller
              control={control}
              name="onboarding.leaveNoticeDays"
              render={({ field }) => (
                <Select value={field.value} onValueChange={field.onChange}>
                  <SelectTrigger className={compactSelectTrigger}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {LEAVE_NOTICE_OPTIONS.map((option) => (
                      <SelectItem key={option.value} value={option.value}>
                        {option.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            />
          </Field>
        </FieldRow>
        {staffId ? <StaffLeaveManager doctorId={staffId} /> : null}
      </Fieldset>
    </>
  );
}
