"use client";

/**
 * The consultation's Referral section: refer the patient onward without
 * leaving the consultation, and see what this visit has already referred.
 *
 * A referral is made on "Refer", not with Save Draft / Complete - it is its
 * own record, the same one OPD › Referrals lists, and the other doctor is
 * told about it as soon as it exists.
 */

import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ComponentProps,
} from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowRightLeft, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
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
import { Textarea } from "@/components/ui/textarea";
import { getTodayIsoDate } from "@/lib/iso-date";
import {
  resolveStatusTone,
  statusToneBadge,
  type StatusTone,
} from "@/lib/status-tone";
import {
  appointmentsService,
  type AppointmentDoctorMeta,
  type AppointmentReferralItem,
} from "@/services/appointments.service";
import {
  buildConsultationReferralPayload,
  buildConsultationReferralSchema,
  CONSULTATION_REFERRAL_URGENCIES,
  describeReferralDoctorAvailability,
  describeReferralTarget,
  emptyConsultationReferral,
  referralErrorField,
  type ConsultationReferralFormValues,
} from "./consultation-referral.helpers";

const LABEL =
  "text-[0.6875rem] text-gray-500 dark:text-zinc-400 mb-1.5 block";

const urgencyTones: Record<string, StatusTone> = {
  Routine: "neutral",
  Urgent: "warning",
  Emergency: "danger",
};

const statusTones: Record<string, StatusTone> = {
  Pending: "warning",
  Accepted: "info",
  Completed: "success",
  Declined: "danger",
  Cancelled: "neutral",
  "No Show": "warning",
};

export function ConsultationReferralPanel({
  appointmentId,
  currentDoctorId,
  diagnosis,
}: {
  appointmentId: string;
  /** The consulting doctor: not offered as a referral target. */
  currentDoctorId: string | null | undefined;
  /** This visit's diagnoses as one line, pre-filled until edited. */
  diagnosis: string;
}) {
  const today = getTodayIsoDate();
  const schema = useMemo(
    () => buildConsultationReferralSchema({ currentDoctorId, today }),
    [currentDoctorId, today],
  );
  const form = useForm<ConsultationReferralFormValues>({
    resolver: zodResolver(schema),
    defaultValues: emptyConsultationReferral(diagnosis),
  });
  const { errors, isSubmitting, dirtyFields } = form.formState;
  const referralType = form.watch("referralType");
  const targetDoctorId = form.watch("targetDoctorId");
  const targetAppointmentDate = form.watch("targetAppointmentDate");

  const [doctors, setDoctors] = useState<AppointmentDoctorMeta[]>([]);
  const [referrals, setReferrals] = useState<AppointmentReferralItem[]>([]);
  const [isLoadingReferrals, setIsLoadingReferrals] = useState(true);

  // The diagnosis follows the consultation's until the doctor writes their own.
  useEffect(() => {
    if (!dirtyFields.diagnosis) {
      form.setValue("diagnosis", diagnosis);
    }
  }, [diagnosis, dirtyFields.diagnosis, form]);

  useEffect(() => {
    let active = true;
    appointmentsService
      .getAppointmentDoctors()
      .then((list) => active && setDoctors(list))
      .catch(() => active && setDoctors([]));
    return () => {
      active = false;
    };
  }, []);

  const loadReferrals = useCallback(async () => {
    try {
      setReferrals(
        await appointmentsService.listConsultationReferrals(appointmentId),
      );
    } catch {
      // The section still refers; only the list of earlier ones is missing.
      setReferrals([]);
    } finally {
      setIsLoadingReferrals(false);
    }
  }, [appointmentId]);

  useEffect(() => {
    void loadReferrals();
  }, [loadReferrals]);

  const targetDoctors = useMemo(
    () => doctors.filter((doctor) => doctor.id !== currentDoctorId),
    [doctors, currentDoctorId],
  );
  const targetDoctor =
    targetDoctors.find((doctor) => doctor.id === targetDoctorId) ?? null;
  const targetDoctorBranchId = targetDoctor?.branchId ?? null;

  // A warning, not a block: the referral books no slot, but the doctor
  // should know when the colleague does not work that day.
  const [availabilityWarning, setAvailabilityWarning] = useState<
    string | null
  >(null);
  useEffect(() => {
    setAvailabilityWarning(null);
    if (
      referralType !== "Internal" ||
      !targetDoctorId ||
      !targetDoctorBranchId ||
      !/^\d{4}-\d{2}-\d{2}$/.test(targetAppointmentDate ?? "")
    ) {
      return;
    }
    let active = true;
    appointmentsService
      .getAvailability({
        doctorId: targetDoctorId,
        branchId: targetDoctorBranchId,
        appointmentDate: targetAppointmentDate,
      })
      .then((availability) => describeReferralDoctorAvailability(availability))
      .catch((error: unknown) =>
        describeReferralDoctorAvailability({
          error: error instanceof Error ? error.message : "",
        }),
      )
      .then((warning) => active && setAvailabilityWarning(warning));
    return () => {
      active = false;
    };
  }, [referralType, targetDoctorId, targetDoctorBranchId, targetAppointmentDate]);

  const onSubmit = form.handleSubmit(async (values) => {
    try {
      const created = await appointmentsService.createConsultationReferral(
        appointmentId,
        buildConsultationReferralPayload(values, targetDoctor),
      );
      toast.success(`Referral ${created.referralNumber} created`);
      setReferrals((current) => [created, ...current]);
      form.reset(emptyConsultationReferral(diagnosis));
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Could not create the referral";
      const field = referralErrorField(message);
      form.setError(field ?? "root", { type: "server", message });
    }
  });

  const setType = (next: ConsultationReferralFormValues["referralType"]) => {
    form.setValue("referralType", next);
    form.clearErrors();
  };

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-1 gap-3 md:grid-cols-[minmax(0,1fr)_160px_170px]">
        <div>
          <Label className={LABEL}>Refer to</Label>
          <div
            role="radiogroup"
            aria-label="Refer to"
            className="inline-flex h-8 rounded-md border border-gray-200 p-0.5 dark:border-zinc-800"
          >
            {(
              [
                ["Internal", "Doctor in this clinic"],
                ["External-Out", "Outside doctor / hospital"],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={referralType === value}
                onClick={() => setType(value)}
                className={`rounded px-2.5 text-xs ${
                  referralType === value
                    ? "bg-[var(--brand-primary)] font-semibold text-white"
                    : "text-gray-600 hover:bg-gray-50 dark:text-zinc-400 dark:hover:bg-zinc-900"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        <div>
          <Label htmlFor="referral-urgency" className={LABEL}>
            Urgency
          </Label>
          <Select
            value={form.watch("urgency")}
            onValueChange={(value) =>
              form.setValue(
                "urgency",
                value as ConsultationReferralFormValues["urgency"],
              )
            }
          >
            <SelectTrigger id="referral-urgency" className="h-8 text-sm">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {CONSULTATION_REFERRAL_URGENCIES.map((urgency) => (
                <SelectItem key={urgency} value={urgency}>
                  {urgency}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div>
          <Label htmlFor="referral-date" className={LABEL}>
            See patient by
          </Label>
          <Input
            id="referral-date"
            type="date"
            min={today}
            aria-invalid={Boolean(errors.targetAppointmentDate)}
            {...form.register("targetAppointmentDate")}
            className="h-8 text-sm [&::-webkit-calendar-picker-indicator]:ml-auto"
          />
          <FieldError message={errors.targetAppointmentDate?.message} />
        </div>
      </div>

      {referralType === "Internal" ? (
        <div>
          <Label htmlFor="referral-doctor" className={LABEL}>
            Doctor
          </Label>
          <Select
            value={targetDoctorId || undefined}
            onValueChange={(value) =>
              form.setValue("targetDoctorId", value, { shouldValidate: true })
            }
          >
            <SelectTrigger
              id="referral-doctor"
              className="h-8 text-sm"
              aria-invalid={Boolean(errors.targetDoctorId)}
            >
              <SelectValue placeholder="Select doctor to refer to" />
            </SelectTrigger>
            <SelectContent>
              {targetDoctors.map((doctor) => (
                <SelectItem key={doctor.id} value={doctor.id}>
                  {doctor.fullName}
                  {doctor.departmentName ? (
                    <span className="text-gray-500 dark:text-zinc-400">
                      {" "}
                      · {doctor.departmentName}
                    </span>
                  ) : null}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <FieldError message={errors.targetDoctorId?.message} />
          {availabilityWarning && !errors.targetDoctorId ? (
            <p role="status" className="mt-1 text-[0.6875rem] text-amber-600">
              {availabilityWarning}
            </p>
          ) : null}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          <TextField
            id="referral-doctor-name"
            label="Doctor name"
            placeholder="e.g. Dr. Sneha Nair"
            error={errors.targetDoctorName?.message}
            {...form.register("targetDoctorName")}
          />
          <TextField
            id="referral-department"
            label="Department"
            placeholder="e.g. Cardiology"
            error={errors.targetDepartmentName?.message}
            {...form.register("targetDepartmentName")}
          />
          <TextField
            id="referral-hospital"
            label="Hospital"
            placeholder="e.g. Manipal Hospital"
            error={errors.targetHospitalName?.message}
            {...form.register("targetHospitalName")}
          />
          <TextField
            id="referral-phone"
            label="Doctor phone"
            type="tel"
            placeholder="e.g. +91 98450 12345"
            error={errors.targetDoctorPhone?.message}
            {...form.register("targetDoctorPhone")}
          />
          <div className="md:col-span-2">
            <TextField
              id="referral-email"
              label="Doctor email"
              type="email"
              placeholder="e.g. dr.sneha@hospital.com - they are emailed the referral"
              error={errors.targetDoctorEmail?.message}
              {...form.register("targetDoctorEmail")}
            />
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <TextField
          id="referral-reason"
          label="Reason for referral"
          placeholder="What the other doctor should look at, and why"
          error={errors.reason?.message}
          {...form.register("reason")}
        />
        <TextField
          id="referral-diagnosis"
          label="Diagnosis"
          placeholder="e.g. Chronic plaque psoriasis"
          error={errors.diagnosis?.message}
          {...form.register("diagnosis")}
        />
      </div>
      <div>
        <Label htmlFor="referral-notes" className={LABEL}>
          Notes
        </Label>
        <Textarea
          id="referral-notes"
          rows={2}
          placeholder="e.g. Kindly evaluate and advise"
          aria-invalid={Boolean(errors.notes)}
          {...form.register("notes")}
          className="min-h-0 text-sm"
        />
        <FieldError message={errors.notes?.message} />
      </div>

      <div className="flex items-center justify-end gap-3">
        {errors.root?.message ? (
          <p role="alert" className="mr-auto text-xs text-red-600">
            {errors.root.message}
          </p>
        ) : null}
        <Button
          type="button"
          size="sm"
          onClick={() => void onSubmit()}
          disabled={isSubmitting}
          className="h-8 bg-[var(--brand-primary)] text-xs text-white hover:opacity-90"
        >
          {isSubmitting ? (
            <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
          ) : (
            <ArrowRightLeft className="mr-1.5 h-3.5 w-3.5" />
          )}
          Refer
        </Button>
      </div>

      {isLoadingReferrals || referrals.length > 0 ? (
        <div className="border-t border-gray-100 pt-3 dark:border-zinc-800">
          <p className="mb-2 text-[0.6875rem] font-semibold uppercase tracking-wide text-gray-500 dark:text-zinc-400">
            Referred this visit
          </p>
          {isLoadingReferrals ? (
            <p className="text-xs text-gray-400">Loading…</p>
          ) : (
            <ul className="space-y-1.5">
              {referrals.map((referral) => (
                <li
                  key={referral.id}
                  className="flex flex-wrap items-center gap-2 rounded-md bg-gray-50 px-2.5 py-1.5 text-xs dark:bg-zinc-900/50"
                >
                  <span className="font-semibold text-gray-900 dark:text-white">
                    {describeReferralTarget(referral) || "Referral"}
                  </span>
                  <span className="text-gray-500 dark:text-zinc-400">
                    {referral.referralNumber}
                    {referral.reason ? ` · ${referral.reason}` : ""}
                  </span>
                  <span className="ml-auto flex items-center gap-1.5">
                    <Badge
                      variant="outline"
                      className={`px-1.5 py-0 text-[0.625rem] ${statusToneBadge(
                        resolveStatusTone(referral.urgency, urgencyTones),
                      )}`}
                    >
                      {referral.urgency}
                    </Badge>
                    <Badge
                      variant="outline"
                      className={`px-1.5 py-0 text-[0.625rem] ${statusToneBadge(
                        resolveStatusTone(referral.status, statusTones),
                      )}`}
                    >
                      {referral.status}
                    </Badge>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}
    </div>
  );
}

function FieldError({ message }: { message?: string }) {
  return message ? (
    <p role="alert" className="mt-1 text-[0.6875rem] text-red-600">
      {message}
    </p>
  ) : null;
}

function TextField({
  id,
  label,
  error,
  ...input
}: ComponentProps<typeof Input> & {
  id: string;
  label: string;
  error?: string;
}) {
  return (
    <div>
      <Label htmlFor={id} className={LABEL}>
        {label}
      </Label>
      <Input
        id={id}
        aria-invalid={Boolean(error)}
        className="h-8 text-sm"
        {...input}
      />
      <FieldError message={error} />
    </div>
  );
}
