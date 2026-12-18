"use client";

import { useMemo } from "react";
import {
  AlertTriangle,
  Banknote,
  Building,
  CalendarCheck,
  IndianRupee,
  Share2,
  ShieldCheck,
  Siren,
} from "lucide-react";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { BookingProvider } from "@/services/booking.service";
import type { DepartmentOption } from "@/services/departments.service";
import { IPD_ATTENDANT_RELATIONSHIPS } from "@/services/ipd-admissions.service";
import { addDaysToDate } from "./steps";
import {
  ChoiceCards,
  ComplaintsInput,
  Field,
  FieldGroup,
  QuickChips,
  type ChoiceOption,
} from "./ui";
import { SetupRequiredNotice } from "../SetupRequiredNotice";
import { IPD_SETUP_LINKS } from "../setup-links";

/**
 * How a section reads and writes the form it sits in. New and Edit Admission
 * keep their own react-hook-form state; both use the same field names, so the
 * same sections serve both.
 */
export interface Binder<F extends string> {
  value: (name: F) => string;
  checked: (name: F) => boolean;
  set: (name: F, value: string | boolean) => void;
  error: (name: F) => string | undefined;
}

const NO_DEPARTMENT = "__none";

export const ADMISSION_TYPE_OPTIONS: ChoiceOption<"Emergency" | "Planned" | "Referral">[] = [
  { value: "Emergency", label: "Emergency", description: "Came through casualty", icon: Siren, accent: "#dc2626" },
  { value: "Planned", label: "Planned", description: "Scheduled surgery or treatment", icon: CalendarCheck },
  { value: "Referral", label: "Referral", description: "Sent by another doctor or hospital", icon: Share2 },
];

export const PAYMENT_MODE_OPTIONS: ChoiceOption<"Cash" | "Insurance" | "Corporate">[] = [
  { value: "Cash", label: "Self pay", description: "Cash, card or UPI", icon: Banknote },
  { value: "Insurance", label: "Insurance", description: "Cashless or reimbursement", icon: ShieldCheck },
  { value: "Corporate", label: "Corporate", description: "Billed to the employer", icon: Building },
];

const COMMON_COMPLAINTS = [
  "Fever",
  "Chest pain",
  "Breathlessness",
  "Abdominal pain",
  "Vomiting",
  "Headache",
  "Weakness",
  "Injury",
];

export type ClinicalField =
  | "admissionType"
  | "admittedOn"
  | "expectedDischarge"
  | "departmentId"
  | "doctorId"
  | "provisionalDiagnosis"
  | "icdCode"
  | "chiefComplaints"
  | "referralSource";

function nowLocalInput(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Type, timing, doctor and diagnosis. `admittedOn` only when creating. */
export function ClinicalSection({
  bind,
  doctors,
  departments,
  showAdmittedOn,
  admittedOnForQuickDates,
  minExpectedDischarge,
  doctorsLoaded = false,
}: {
  bind: Binder<ClinicalField>;
  doctors: BookingProvider[];
  /** True once the branch's doctor list has come back, so an empty list means none exist. */
  doctorsLoaded?: boolean;
  departments: DepartmentOption[];
  showAdmittedOn: boolean;
  /** What "+3 days" counts from: the admission time, or today when editing. */
  admittedOnForQuickDates: string;
  /** Earliest pickable discharge date; defaults to the quick-date base. */
  minExpectedDischarge?: string;
}) {
  const departmentId = bind.value("departmentId");
  const filteredDoctors = useMemo(
    () => (departmentId ? doctors.filter((d) => d.departmentId === departmentId) : doctors),
    [doctors, departmentId],
  );
  const type = bind.value("admissionType");
  const expected = bind.value("expectedDischarge");

  return (
    <div className="space-y-4">
      <FieldGroup title="Admission type">
        <ChoiceCards
          ariaLabel="Admission type"
          options={ADMISSION_TYPE_OPTIONS}
          value={type}
          onChange={(value) => bind.set("admissionType", value)}
          invalid={!!bind.error("admissionType")}
        />
        {bind.error("admissionType") && (
          <p role="alert" className="mt-1.5 text-xs text-red-600 dark:text-red-400">{bind.error("admissionType")}</p>
        )}
        <div className="mt-4 grid gap-4 md:grid-cols-2">
          {showAdmittedOn && (
            <Field label="Admitted on" required error={bind.error("admittedOn")} htmlFor="adm-admitted-on">
              <Input
                id="adm-admitted-on"
                type="datetime-local"
                value={bind.value("admittedOn")}
                max={nowLocalInput()}
                onChange={(e) => bind.set("admittedOn", e.target.value)}
              />
              <QuickChips options={[{ label: "Now", onClick: () => bind.set("admittedOn", nowLocalInput()) }]} />
            </Field>
          )}
          <Field
            label="Expected discharge"
            hint="Helps the ward plan beds"
            error={bind.error("expectedDischarge")}
            htmlFor="adm-expected-discharge"
          >
            <Input
              id="adm-expected-discharge"
              type="date"
              value={expected}
              min={minExpectedDischarge ?? admittedOnForQuickDates.slice(0, 10)}
              onChange={(e) => bind.set("expectedDischarge", e.target.value)}
            />
            <QuickChips
              options={[1, 3, 5, 7].map((days) => {
                const date = addDaysToDate(admittedOnForQuickDates, days);
                return {
                  label: `+${days} day${days > 1 ? "s" : ""}`,
                  active: expected === date,
                  onClick: () => bind.set("expectedDischarge", date),
                };
              })}
            />
          </Field>
          <Field
            label={type === "Referral" ? "Referred by" : "Referral source"}
            hint={type === "Referral" ? "Doctor or hospital that referred the patient" : "e.g. OPD, a doctor's name"}
            className={showAdmittedOn ? "md:col-span-2" : undefined}
            htmlFor="adm-referral"
          >
            <Input
              id="adm-referral"
              placeholder={type === "Referral" ? "e.g. Dr. Mehta, City Hospital" : "e.g. OPD"}
              value={bind.value("referralSource")}
              onChange={(e) => bind.set("referralSource", e.target.value)}
            />
          </Field>
        </div>
      </FieldGroup>

      <FieldGroup title="Doctor" description="Choose the department first; the doctor list narrows to it.">
        <div className="grid gap-4 md:grid-cols-2">
          <Field label="Department" error={bind.error("departmentId")}>
            <Select
              value={departmentId || NO_DEPARTMENT}
              onValueChange={(value) => {
                const next = value === NO_DEPARTMENT ? "" : value;
                bind.set("departmentId", next);
                const doctor = doctors.find((d) => d.id === bind.value("doctorId"));
                if (next && doctor && doctor.departmentId !== next) bind.set("doctorId", "");
              }}
            >
              <SelectTrigger>
                <SelectValue placeholder="Select department (optional)" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NO_DEPARTMENT}>Any department</SelectItem>
                {departments.map((d) => (
                  <SelectItem key={d.id} value={d.id}>
                    {d.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field label="Admitting doctor" required error={bind.error("doctorId")}>
            <Select
              value={bind.value("doctorId")}
              onValueChange={(value) => {
                bind.set("doctorId", value);
                const doctor = doctors.find((d) => d.id === value);
                if (doctor?.departmentId && !departmentId) bind.set("departmentId", doctor.departmentId);
              }}
            >
              <SelectTrigger aria-invalid={!!bind.error("doctorId")}>
                <SelectValue placeholder="Select doctor" />
              </SelectTrigger>
              <SelectContent>
                {filteredDoctors.map((d) => (
                  <SelectItem key={d.id} value={d.id}>
                    <span>{d.fullName}</span>
                    {d.specialization && (
                      <span className="ml-1.5 text-[0.6875rem] text-gray-400">{d.specialization}</span>
                    )}
                  </SelectItem>
                ))}
                {filteredDoctors.length === 0 && (
                  <SelectItem value="_none" disabled>
                    {departmentId ? "No doctors in this department" : "No doctors available"}
                  </SelectItem>
                )}
              </SelectContent>
            </Select>
          </Field>
        </div>
        {doctorsLoaded && doctors.length === 0 ? (
          <SetupRequiredNotice
            className="mt-3"
            message="No doctor works at this branch yet, so the admission cannot be assigned. Add a staff member with a Doctor role and assign them to this branch."
            link={IPD_SETUP_LINKS.staff}
          />
        ) : null}
      </FieldGroup>

      <FieldGroup title="Diagnosis">
        <div className="grid gap-4 md:grid-cols-[1fr_180px]">
          <Field label="Provisional diagnosis" required error={bind.error("provisionalDiagnosis")} htmlFor="adm-diagnosis">
            <Input
              id="adm-diagnosis"
              placeholder="e.g. Dengue fever"
              value={bind.value("provisionalDiagnosis")}
              aria-invalid={!!bind.error("provisionalDiagnosis")}
              onChange={(e) => bind.set("provisionalDiagnosis", e.target.value)}
            />
          </Field>
          <Field label="ICD code" hint="Optional" htmlFor="adm-icd">
            <Input
              id="adm-icd"
              placeholder="e.g. A90"
              value={bind.value("icdCode")}
              onChange={(e) => bind.set("icdCode", e.target.value.toUpperCase())}
            />
          </Field>
          <Field label="Chief complaints" className="md:col-span-2">
            <ComplaintsInput
              value={bind.value("chiefComplaints")}
              onChange={(value) => bind.set("chiefComplaints", value)}
              suggestions={COMMON_COMPLAINTS}
            />
          </Field>
        </div>
      </FieldGroup>
    </div>
  );
}

export type MlcField = "isMlc" | "mlcNumber" | "mlcPoliceStation" | "mlcInformedOn" | "mlcOfficerName";

/** Medico-legal case: off by default, with a nudge for emergency admissions. */
export function MlcSection({
  bind,
  isEmergency,
}: {
  bind: Binder<MlcField>;
  isEmergency: boolean;
}) {
  const isMlc = bind.checked("isMlc");
  return (
    <section
      className={`rounded-xl border p-4 md:p-5 ${
        isMlc
          ? "border-red-300 bg-red-50/60 dark:border-red-900 dark:bg-red-950/20"
          : "border-gray-200 bg-white dark:border-zinc-800 dark:bg-black"
      }`}
    >
      <label className="flex cursor-pointer items-start justify-between gap-3">
        <span className="flex items-start gap-2.5">
          <AlertTriangle className={`mt-0.5 h-4 w-4 shrink-0 ${isMlc ? "text-red-600" : "text-gray-400"}`} />
          <span>
            <span className="block text-sm text-gray-900 dark:text-white" style={{ fontWeight: 700 }}>
              Medico-legal case (MLC)
            </span>
            <span className="block text-xs text-gray-500 dark:text-zinc-400">
              Accident, assault, burns, poisoning or any case the police must be told about.
            </span>
            {isEmergency && !isMlc && (
              <span className="mt-1 block text-xs text-amber-600 dark:text-amber-400">
                Emergency admission: check whether this is an MLC.
              </span>
            )}
          </span>
        </span>
        <Switch checked={isMlc} onCheckedChange={(checked) => bind.set("isMlc", checked)} aria-label="Medico-legal case" />
      </label>
      {isMlc && (
        <div className="mt-4 grid gap-4 md:grid-cols-2">
          <Field label="MLC number" required error={bind.error("mlcNumber")}>
            <Input
              placeholder="e.g. MLC/2026/0045"
              value={bind.value("mlcNumber")}
              onChange={(e) => bind.set("mlcNumber", e.target.value)}
            />
          </Field>
          <Field label="Police station" required error={bind.error("mlcPoliceStation")}>
            <Input
              placeholder="e.g. Koramangala PS"
              value={bind.value("mlcPoliceStation")}
              onChange={(e) => bind.set("mlcPoliceStation", e.target.value)}
            />
          </Field>
          <Field label="Police informed on" error={bind.error("mlcInformedOn")}>
            <Input
              type="datetime-local"
              value={bind.value("mlcInformedOn")}
              onChange={(e) => bind.set("mlcInformedOn", e.target.value)}
            />
          </Field>
          <Field label="Officer / brought by">
            <Input
              placeholder="e.g. SI Rakesh Kumar"
              value={bind.value("mlcOfficerName")}
              onChange={(e) => bind.set("mlcOfficerName", e.target.value)}
            />
          </Field>
        </div>
      )}
    </section>
  );
}

export type PaymentField = "paymentMode" | "insuranceProvider" | "policyNumber" | "advanceDeposit" | "totalCharges";

const formatRupees = (value: number) => "₹" + Math.round(value).toLocaleString("en-IN");

/** How the stay is paid for, and the deposit taken at the desk. */
export function PaymentSection({
  bind,
  estimate,
  showTotalCharges,
  autoFilledFromRecord,
}: {
  bind: Binder<PaymentField>;
  /** The bed's daily rate and expected days, for a rough deposit guide. */
  estimate?: { ratePerDay: number; days: number | null } | null;
  showTotalCharges?: boolean;
  autoFilledFromRecord?: boolean;
}) {
  const mode = bind.value("paymentMode");
  const deposit = bind.value("advanceDeposit");
  const estimatedTotal = estimate?.days ? estimate.ratePerDay * estimate.days : null;
  return (
    <FieldGroup
      title="Payment"
      description={autoFilledFromRecord ? "Insurance filled in from the patient's record." : undefined}
    >
      <ChoiceCards
        ariaLabel="Payment mode"
        options={PAYMENT_MODE_OPTIONS}
        value={mode}
        onChange={(value) => bind.set("paymentMode", value)}
        invalid={!!bind.error("paymentMode")}
      />
      {bind.error("paymentMode") && (
        <p role="alert" className="mt-1.5 text-xs text-red-600 dark:text-red-400">{bind.error("paymentMode")}</p>
      )}
      <div className="mt-4 grid gap-4 md:grid-cols-2">
        {mode === "Insurance" && (
          <>
            <Field label="Insurance provider">
              <Input
                placeholder="e.g. Star Health"
                value={bind.value("insuranceProvider")}
                onChange={(e) => bind.set("insuranceProvider", e.target.value)}
              />
            </Field>
            <Field label="Policy / TPA number">
              <Input
                placeholder="e.g. SH-2024-78432"
                value={bind.value("policyNumber")}
                onChange={(e) => bind.set("policyNumber", e.target.value)}
              />
            </Field>
          </>
        )}
        <Field
          label="Advance deposit"
          error={bind.error("advanceDeposit")}
          hint={
            estimate
              ? estimatedTotal
                ? `Bed alone: ${formatRupees(estimate.ratePerDay)}/day × ${estimate.days} days ≈ ${formatRupees(estimatedTotal)}`
                : `Bed: ${formatRupees(estimate.ratePerDay)}/day`
              : undefined
          }
        >
          <div className="relative">
            <IndianRupee className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-gray-400" />
            <Input
              type="number"
              min="0"
              inputMode="decimal"
              placeholder="0"
              value={deposit}
              onChange={(e) => bind.set("advanceDeposit", e.target.value)}
              className="pl-8"
            />
          </div>
          <QuickChips
            options={[
              ...[5000, 10000, 25000].map((amount) => ({
                label: formatRupees(amount),
                active: Number(deposit) === amount,
                onClick: () => bind.set("advanceDeposit", String(amount)),
              })),
              ...(estimatedTotal
                ? [
                    {
                      label: `${formatRupees(estimatedTotal)} (stay estimate)`,
                      active: Number(deposit) === estimatedTotal,
                      onClick: () => bind.set("advanceDeposit", String(estimatedTotal)),
                    },
                  ]
                : []),
            ]}
          />
        </Field>
        {showTotalCharges && (
          <Field label="Total charges" error={bind.error("totalCharges")}>
            <div className="relative">
              <IndianRupee className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-gray-400" />
              <Input
                type="number"
                min="0"
                value={bind.value("totalCharges")}
                onChange={(e) => bind.set("totalCharges", e.target.value)}
                className="pl-8"
              />
            </div>
          </Field>
        )}
      </div>
    </FieldGroup>
  );
}

export type EmergencyField = "emergencyContact" | "emergencyPhone" | "relationship";

export function EmergencyContactFields({
  bind,
  disabled,
  formatPhone,
}: {
  bind: Binder<EmergencyField>;
  disabled?: boolean;
  formatPhone: (value: string) => string;
}) {
  return (
    <div className="grid gap-4 md:grid-cols-3">
      <Field label="Contact name" required error={bind.error("emergencyContact")}>
        <Input
          placeholder="e.g. Priya Sharma"
          value={bind.value("emergencyContact")}
          disabled={disabled}
          onChange={(e) => bind.set("emergencyContact", e.target.value)}
        />
      </Field>
      <Field label="Phone" required error={bind.error("emergencyPhone")}>
        <Input
          type="tel"
          inputMode="tel"
          placeholder="+91 98765 43211"
          value={bind.value("emergencyPhone")}
          disabled={disabled}
          onChange={(e) => bind.set("emergencyPhone", formatPhone(e.target.value))}
        />
      </Field>
      <Field label="Relationship">
        <Select
          value={bind.value("relationship") || undefined}
          disabled={disabled}
          onValueChange={(value) => bind.set("relationship", value)}
        >
          <SelectTrigger>
            <SelectValue placeholder="Select" />
          </SelectTrigger>
          <SelectContent>
            {IPD_ATTENDANT_RELATIONSHIPS.map((r) => (
              <SelectItem key={r} value={r}>
                {r}
              </SelectItem>
            ))}
            {bind.value("relationship") &&
              !(IPD_ATTENDANT_RELATIONSHIPS as readonly string[]).includes(bind.value("relationship")) && (
                <SelectItem value={bind.value("relationship")}>{bind.value("relationship")}</SelectItem>
              )}
          </SelectContent>
        </Select>
      </Field>
    </div>
  );
}
