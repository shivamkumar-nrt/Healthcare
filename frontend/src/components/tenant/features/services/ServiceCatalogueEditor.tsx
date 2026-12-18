"use client";

import { Loader2, Plus, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import type { BranchOption } from "@/services/branches.service";
import type { DepartmentOption } from "@/services/departments.service";
import { PROCEDURE_CATEGORY_OPTIONS } from "@/components/tenant/features/procedures/procedure-catalog.helpers";
import { CONSULTATION_VISIT_TYPE_OPTIONS } from "@/components/tenant/features/services/services-master.helpers";
import { TaxRateSelect } from "@/components/tenant/features/settings/TaxRateSelect";
import {
  taxRateForMaster,
  taxTermsOf,
} from "@/components/tenant/features/settings/tax-rates.helpers";
import { useTaxRates } from "@/components/tenant/features/settings/use-tax-rates";
import {
  calculateServiceGst,
  effectiveServiceGstPercent,
  formatRupees,
  priceForBranch,
  resolveServiceColor,
  SERVICE_COLOR_PALETTE,
  SERVICE_INCENTIVE_BASES,
  SERVICE_INCENTIVE_BENEFICIARIES,
  setBranchPrice,
  type ServiceCatalogueDraft,
  type ServiceIncentiveBasis,
  type ServiceIncentiveBeneficiary,
  type ServiceKind,
} from "@/components/tenant/features/services/service-catalogue.helpers";

export interface StaffOption {
  id: string;
  name: string;
  subtitle?: string | null;
}

interface ServiceCatalogueEditorProps {
  draft: ServiceCatalogueDraft;
  onChange: (patch: Partial<ServiceCatalogueDraft>) => void;
  branches: BranchOption[];
  staff: StaffOption[];
  departments: DepartmentOption[];
  /** Kinds the user may create. Only consulted while the service is new. */
  allowedKinds: ServiceKind[];
  /**
   * Next free `PROC-###`, asked for when the category is switched to procedure
   * and no code has been entered yet. A procedure cannot be saved without one,
   * so the field is prefilled rather than left for the user to discover on the
   * first failed save. Optional: a caller that cannot see the existing codes
   * just leaves the field empty for the user to fill in.
   */
  suggestProcedureCode?: () => string;
  canEdit: boolean;
  saving: boolean;
  isDirty: boolean;
  /** e.g. "SVC-005 · 30 min". Absent on a service that has not been saved. */
  statusLabel: string | null;
  onSave: () => void;
  onDiscard: () => void;
  /** Closes the editor and returns to the list on its own. */
  onClose: () => void;
  onOpenFullProcedureEditor?: () => void;
}

/** A numbered card, as the catalogue is worked through top to bottom. */
function Section({
  number,
  title,
  hint,
  children,
}: {
  number: number;
  title: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black">
      <div className="flex items-center gap-2.5 px-4 py-2.5 border-b border-gray-100 dark:border-zinc-800">
        <span
          className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md text-[0.6875rem] text-white"
          style={{ backgroundColor: "var(--brand-primary)", fontWeight: 700 }}
        >
          {number}
        </span>
        <span
          className="text-sm text-gray-900 dark:text-white"
          style={{ fontWeight: 600 }}
        >
          {title}
        </span>
        {hint ? (
          <span className="ml-auto text-[0.6875rem] text-gray-400 dark:text-zinc-500 text-right">
            {hint}
          </span>
        ) : null}
      </div>
      <div className="p-4">{children}</div>
    </div>
  );
}

function FieldLabel({ children }: { children: React.ReactNode }) {
  return (
    <Label className="mb-1.5 block text-[0.6875rem] uppercase tracking-wide text-gray-500 dark:text-zinc-400">
      {children}
    </Label>
  );
}

/** A toggle chip — used for branches and eligible staff. */
function Chip({
  label,
  selected,
  disabled,
  onToggle,
}: {
  label: string;
  selected: boolean;
  disabled?: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onToggle}
      className={`rounded-full border px-3 py-1.5 text-xs transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${
        selected
          ? "border-transparent text-white"
          : "border-gray-200 text-gray-700 hover:border-gray-400 dark:border-zinc-700 dark:text-zinc-300"
      }`}
      style={
        selected ? { backgroundColor: "var(--brand-primary)" } : undefined
      }
    >
      {selected ? "✓ " : ""}
      {label}
    </button>
  );
}

function RuleNote({ children }: { children: React.ReactNode }) {
  return (
    <p className="rounded-md bg-amber-50 px-3 py-2 text-[0.6875rem] text-amber-700 dark:bg-amber-950/40 dark:text-amber-300">
      {children}
    </p>
  );
}

export function ServiceCatalogueEditor({
  draft,
  onChange,
  branches,
  staff,
  departments,
  allowedKinds,
  suggestProcedureCode,
  canEdit,
  saving,
  isDirty,
  statusLabel,
  onSave,
  onDiscard,
  onClose,
  onOpenFullProcedureEditor,
}: ServiceCatalogueEditorProps) {
  const isProcedure = draft.kind === "procedure";
  const isNew = draft.id === null;
  const { rates: taxRates } = useTaxRates();
  const selectedBranches = branches.filter((branch) =>
    draft.branchIds.includes(branch.id),
  );
  const eligibleStaff = staff.filter((member) =>
    draft.eligibleStaffIds.includes(member.id),
  );
  const color = resolveServiceColor(draft.calendarColor, draft.id ?? draft.name);
  const gst = calculateServiceGst({
    price: Number(draft.price) || 0,
    gstPercent: effectiveServiceGstPercent(draft),
    taxTreatment: draft.taxTreatment,
    priceIncludesGst: draft.priceIncludesGst,
  });

  const toggleBranch = (branchId: string) => {
    const next = draft.branchIds.includes(branchId)
      ? draft.branchIds.filter((id) => id !== branchId)
      : [...draft.branchIds, branchId];
    onChange({
      branchIds: next,
      // A price for a branch just removed would never be read again.
      branchPrices: draft.branchPrices.filter((item) =>
        next.includes(item.branchId),
      ),
    });
  };

  const toggleStaff = (staffId: string) => {
    const next = draft.eligibleStaffIds.includes(staffId)
      ? draft.eligibleStaffIds.filter((id) => id !== staffId)
      : [...draft.eligibleStaffIds, staffId];
    onChange({
      eligibleStaffIds: next,
      // Booking must never be able to default to someone who is no longer
      // allowed to perform the service.
      defaultPerformerId:
        draft.defaultPerformerId && next.includes(draft.defaultPerformerId)
          ? draft.defaultPerformerId
          : null,
    });
  };

  return (
    <div className="space-y-4">
      {/* A procedure shows its code in the editable field below; only a
          consultation, whose code is API-allocated and read-only, needs it
          repeated in the section header. */}
      <Section
        number={1}
        title="Service details"
        hint={isProcedure ? undefined : draft.code || undefined}
      >
        <div className="grid gap-3 md:grid-cols-2">
          <div className="md:col-span-2">
            <FieldLabel>Service name</FieldLabel>
            <Input
              value={draft.name}
              disabled={!canEdit}
              onChange={(event) => onChange({ name: event.target.value })}
              className="h-9 text-sm"
            />
          </div>

          <div>
            <FieldLabel>Category</FieldLabel>
            {/* Chosen once, at creation. The two kinds live in different
                stores, so switching afterwards would mean moving the record,
                not editing a field. */}
            {isNew && allowedKinds.length > 1 ? (
              <Select
                value={draft.kind}
                disabled={!canEdit}
                onValueChange={(value) => {
                  const kind = value as ServiceKind;
                  onChange({
                    kind,
                    // The sub-type means a different thing in each store, so it
                    // resets rather than carrying a word the other one rejects.
                    subType: kind === "procedure" ? "Minor" : "New Visit",
                    departmentId:
                      kind === "procedure"
                        ? draft.departmentId || (departments[0]?.id ?? "")
                        : draft.departmentId,
                    // Only a procedure carries a code, and it is required. A
                    // draft that started as a consultation has none, so one is
                    // suggested on the way in; anything already typed stands.
                    code:
                      kind === "procedure" && !draft.code.trim()
                        ? (suggestProcedureCode?.() ?? "")
                        : draft.code,
                  });
                }}
              >
                <SelectTrigger className="h-9 text-sm">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {allowedKinds.includes("consultation") ? (
                    <SelectItem value="consultation">Consultation</SelectItem>
                  ) : null}
                  {allowedKinds.includes("procedure") ? (
                    <SelectItem value="procedure">Procedure</SelectItem>
                  ) : null}
                </SelectContent>
              </Select>
            ) : (
              <Input
                value={isProcedure ? "Procedure" : "Consultation"}
                readOnly
                disabled
                className="h-9 text-sm"
              />
            )}
          </div>

          {/* Procedures only: consultation codes are allocated by the API,
              procedure codes are the clinic's own and have to be entered. The
              save is refused without one, so it cannot be a header hint. */}
          {isProcedure ? (
            <div>
              <FieldLabel>Procedure code</FieldLabel>
              <Input
                value={draft.code}
                disabled={!canEdit}
                placeholder="PROC-001"
                onChange={(event) => onChange({ code: event.target.value })}
                className="h-9 text-sm"
              />
            </div>
          ) : null}

          <div>
            <FieldLabel>
              {isProcedure ? "Procedure category" : "Visit type"}
            </FieldLabel>
            <Select
              value={draft.subType}
              disabled={!canEdit}
              onValueChange={(value) => onChange({ subType: value })}
            >
              <SelectTrigger className="h-9 text-sm">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(isProcedure
                  ? PROCEDURE_CATEGORY_OPTIONS
                  : CONSULTATION_VISIT_TYPE_OPTIONS
                ).map((option) => (
                  <SelectItem key={option} value={option}>
                    {option}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div>
            <FieldLabel>Duration</FieldLabel>
            <div className="flex gap-2">
              <Input
                type="number"
                min={1}
                value={draft.durationValue}
                disabled={!canEdit}
                onChange={(event) =>
                  onChange({ durationValue: event.target.value })
                }
                className="h-9 text-sm"
              />
              <Select
                value={draft.durationUnit}
                disabled={!canEdit}
                onValueChange={(value) =>
                  onChange({ durationUnit: value as "minutes" | "hours" })
                }
              >
                <SelectTrigger className="h-9 w-[120px] text-sm">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="minutes">minutes</SelectItem>
                  <SelectItem value="hours">hours</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <div>
            <FieldLabel>Department</FieldLabel>
            <Select
              value={draft.departmentId || "none"}
              disabled={!canEdit}
              onValueChange={(value) =>
                onChange({ departmentId: value === "none" ? "" : value })
              }
            >
              <SelectTrigger className="h-9 text-sm">
                <SelectValue placeholder="Any department" />
              </SelectTrigger>
              <SelectContent>
                {!isProcedure ? (
                  <SelectItem value="none">Any department</SelectItem>
                ) : null}
                {departments.map((department) => (
                  <SelectItem key={department.id} value={department.id}>
                    {department.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="md:col-span-2">
            <FieldLabel>Available at</FieldLabel>
            {branches.length > 0 ? (
              <div className="flex flex-wrap gap-2">
                {branches.map((branch) => (
                  <Chip
                    key={branch.id}
                    label={branch.name}
                    selected={draft.branchIds.includes(branch.id)}
                    disabled={!canEdit}
                    onToggle={() => toggleBranch(branch.id)}
                  />
                ))}
              </div>
            ) : (
              <p className="text-xs text-gray-500 dark:text-zinc-400">
                No branches configured yet.
              </p>
            )}
          </div>

          <div>
            <FieldLabel>Status</FieldLabel>
            <div className="flex items-center gap-2">
              <Switch
                checked={draft.isActive}
                disabled={!canEdit}
                onCheckedChange={(checked) => onChange({ isActive: checked })}
              />
              <span className="text-sm text-gray-700 dark:text-zinc-300">
                {draft.isActive ? "Active" : "Inactive"}
              </span>
            </div>
          </div>

          {/* Flagged here rather than guessed from the name downstream: this is
              what raises the injectables safety gate on a treatment plan, and a
              gate that stops firing when a service is renamed is worse than no
              gate at all. */}
          <div>
            <FieldLabel>Delivered by injection</FieldLabel>
            <div className="flex items-center gap-2">
              <Switch
                checked={draft.isInjectable}
                disabled={!canEdit}
                onCheckedChange={(checked) =>
                  onChange({ isInjectable: checked })
                }
              />
              <span className="text-sm text-gray-700 dark:text-zinc-300">
                {draft.isInjectable
                  ? "Yes — raises the injectables safety gate"
                  : "No"}
              </span>
            </div>
          </div>

          <div className="md:col-span-2">
            <FieldLabel>
              Description (shown on the patient portal if visible online)
            </FieldLabel>
            <Textarea
              rows={2}
              value={draft.description}
              disabled={!canEdit}
              onChange={(event) => onChange({ description: event.target.value })}
              className="text-sm"
            />
          </div>
        </div>
      </Section>

      <Section
        number={2}
        title="Calendar colour"
        hint="Booking block colour on the appointment calendar"
      >
        <div className="flex flex-wrap items-center gap-2">
          {SERVICE_COLOR_PALETTE.map((option) => (
            <button
              key={option}
              type="button"
              disabled={!canEdit}
              title={option}
              aria-label={`Calendar colour ${option}`}
              onClick={() => onChange({ calendarColor: option })}
              className={`h-7 w-7 rounded-md border-2 transition-transform disabled:cursor-not-allowed ${
                draft.calendarColor === option
                  ? "border-gray-900 scale-110 dark:border-white"
                  : "border-transparent"
              }`}
              style={{ backgroundColor: option }}
            />
          ))}
          <input
            type="color"
            value={color}
            disabled={!canEdit}
            aria-label="Custom calendar colour"
            onChange={(event) =>
              onChange({ calendarColor: event.target.value.toUpperCase() })
            }
            className="h-7 w-7 cursor-pointer rounded-md border-0 bg-transparent p-0"
          />
        </div>

        <div className="mt-3 rounded-md border border-gray-200 bg-gray-50 p-3 dark:border-zinc-800 dark:bg-zinc-900/40">
          <p className="mb-2 text-[0.625rem] uppercase tracking-wide text-gray-500 dark:text-zinc-400">
            Calendar preview
          </p>
          <div
            className="max-w-[320px] rounded-md px-3 py-2 text-white"
            style={{ backgroundColor: color }}
          >
            <p className="text-[0.6875rem] opacity-85">
              {selectedBranches[0]?.name ?? "Any branch"}
            </p>
            <p className="text-xs" style={{ fontWeight: 600 }}>
              {draft.name || "Untitled service"}
            </p>
          </div>
        </div>
      </Section>

      <Section
        number={3}
        title="Staff assignment"
        hint="Only assigned staff appear in booking for this service"
      >
        <FieldLabel>Eligible performers</FieldLabel>
        {staff.length > 0 ? (
          <div className="flex flex-wrap gap-2">
            {staff.map((member) => (
              <Chip
                key={member.id}
                label={member.name}
                selected={draft.eligibleStaffIds.includes(member.id)}
                disabled={!canEdit}
                onToggle={() => toggleStaff(member.id)}
              />
            ))}
          </div>
        ) : (
          <p className="text-xs text-gray-500 dark:text-zinc-400">
            Staff could not be listed here. Anyone may be booked for this
            service until performers are assigned.
          </p>
        )}
        <p className="mt-2 text-[0.6875rem] text-gray-500 dark:text-zinc-400">
          Pulled from staff profiles. Staff not listed here cannot be booked for
          this service.
        </p>

        <div className="mt-4 grid gap-3 md:grid-cols-2">
          <div>
            <FieldLabel>Default performer</FieldLabel>
            <Select
              value={draft.defaultPerformerId ?? "none"}
              disabled={!canEdit || eligibleStaff.length === 0}
              onValueChange={(value) =>
                onChange({
                  defaultPerformerId: value === "none" ? null : value,
                })
              }
            >
              <SelectTrigger className="h-9 text-sm">
                <SelectValue placeholder="No default" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">No default</SelectItem>
                {eligibleStaff.map((member) => (
                  <SelectItem key={member.id} value={member.id}>
                    {member.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div>
            <FieldLabel>Doctor supervision required</FieldLabel>
            <div className="flex items-center gap-2 pt-1.5">
              <Switch
                checked={draft.supervisionRequired}
                disabled={!canEdit}
                onCheckedChange={(checked) =>
                  onChange({ supervisionRequired: checked })
                }
              />
              <span className="text-sm text-gray-700 dark:text-zinc-300">
                {draft.supervisionRequired
                  ? "Yes — a doctor must be on the floor"
                  : "Not required"}
              </span>
            </div>
          </div>
        </div>
      </Section>

      <Section
        number={4}
        title="Incentives"
        hint="Multiple beneficiaries allowed"
      >
        <div className="space-y-2">
          {draft.incentives.map((incentive, index) => (
            <div
              key={`${incentive.beneficiary}-${index}`}
              className="grid grid-cols-1 gap-2 rounded-md border border-gray-200 bg-gray-50/60 p-3 md:grid-cols-[1.3fr_1.3fr_0.7fr_auto] md:items-end dark:border-zinc-800 dark:bg-zinc-900/30"
            >
              <div>
                <FieldLabel>Beneficiary</FieldLabel>
                <Select
                  value={incentive.beneficiary}
                  disabled={!canEdit}
                  onValueChange={(value) =>
                    onChange({
                      incentives: draft.incentives.map((item, itemIndex) =>
                        itemIndex === index
                          ? {
                              ...item,
                              beneficiary: value as ServiceIncentiveBeneficiary,
                            }
                          : item,
                      ),
                    })
                  }
                >
                  <SelectTrigger className="h-9 text-sm">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {SERVICE_INCENTIVE_BENEFICIARIES.map((option) => (
                      <SelectItem key={option} value={option}>
                        {option}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <FieldLabel>Basis</FieldLabel>
                <Select
                  value={incentive.basis}
                  disabled={!canEdit}
                  onValueChange={(value) =>
                    onChange({
                      incentives: draft.incentives.map((item, itemIndex) =>
                        itemIndex === index
                          ? { ...item, basis: value as ServiceIncentiveBasis }
                          : item,
                      ),
                    })
                  }
                >
                  <SelectTrigger className="h-9 text-sm">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {SERVICE_INCENTIVE_BASES.map((option) => (
                      <SelectItem key={option} value={option}>
                        {option}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <FieldLabel>Value</FieldLabel>
                <Input
                  type="number"
                  min={0}
                  value={String(incentive.value)}
                  disabled={!canEdit}
                  onChange={(event) =>
                    onChange({
                      incentives: draft.incentives.map((item, itemIndex) =>
                        itemIndex === index
                          ? { ...item, value: Number(event.target.value) || 0 }
                          : item,
                      ),
                    })
                  }
                  className="h-9 text-sm"
                />
              </div>
              <Button
                variant="ghost"
                size="icon"
                disabled={!canEdit}
                title="Remove beneficiary"
                onClick={() =>
                  onChange({
                    incentives: draft.incentives.filter(
                      (_, itemIndex) => itemIndex !== index,
                    ),
                  })
                }
                className="h-9 w-9 text-gray-400 hover:text-red-500"
              >
                <X className="h-4 w-4" />
              </Button>
            </div>
          ))}
        </div>

        <Button
          variant="outline"
          size="sm"
          disabled={!canEdit}
          className="mt-2 h-8 text-xs"
          onClick={() =>
            onChange({
              incentives: [
                ...draft.incentives,
                {
                  beneficiary: "Performing Doctor",
                  basis: "% of case net income",
                  value: 0,
                },
              ],
            })
          }
        >
          <Plus className="mr-1 h-3 w-3" />
          Add beneficiary
        </Button>

        <div className="mt-4 grid gap-3 md:grid-cols-3">
          <div>
            <FieldLabel>Consumables cost / sitting (₹)</FieldLabel>
            <Input
              type="number"
              min={0}
              value={draft.consumablesCost}
              disabled={!canEdit}
              onChange={(event) =>
                onChange({ consumablesCost: event.target.value })
              }
              className="h-9 text-sm"
            />
            <p className="mt-1 text-[0.6875rem] text-gray-500 dark:text-zinc-400">
              Deducted before net income.
            </p>
          </div>
          <div className="md:col-span-2 md:pt-6">
            <RuleNote>
              Recorded here for the incentive rules. Payouts are not calculated
              or paid out by the app yet — this is the catalogue side of it.
            </RuleNote>
          </div>
        </div>
      </Section>

      <Section
        number={5}
        title="Online booking"
        hint="Patient portal visibility"
      >
        <div className="flex items-center gap-2">
          <Switch
            checked={draft.isOnlineBookable}
            disabled={!canEdit}
            onCheckedChange={(checked) =>
              onChange({
                isOnlineBookable: checked,
                // The two options below only mean anything on the portal.
                ...(checked
                  ? {}
                  : {
                      bookingPath: "direct" as const,
                      showBodyAreaSelector: false,
                    }),
              })
            }
          />
          <span className="text-sm text-gray-700 dark:text-zinc-300">
            Visible on the patient portal
          </span>
        </div>

        {draft.isOnlineBookable ? (
          <div className="mt-4 grid gap-4 md:grid-cols-2">
            <div>
              <FieldLabel>Booking path</FieldLabel>
              <RadioGroup
                value={draft.bookingPath}
                disabled={!canEdit}
                onValueChange={(value) =>
                  onChange({
                    bookingPath: value as "direct" | "consultation_first",
                  })
                }
                className="flex flex-wrap gap-4"
              >
                <div className="flex items-center gap-2">
                  <RadioGroupItem value="direct" id="booking-path-direct" />
                  <Label
                    htmlFor="booking-path-direct"
                    className="text-sm font-normal"
                  >
                    Book directly
                  </Label>
                </div>
                <div className="flex items-center gap-2">
                  <RadioGroupItem
                    value="consultation_first"
                    id="booking-path-consultation"
                  />
                  <Label
                    htmlFor="booking-path-consultation"
                    className="text-sm font-normal"
                  >
                    Consultation first
                  </Label>
                </div>
              </RadioGroup>
              <p className="mt-1.5 text-[0.6875rem] text-gray-500 dark:text-zinc-400">
                Injectables and anything dosed per patient belong on
                consultation first.
              </p>
            </div>

            <div>
              <FieldLabel>Body-area selector</FieldLabel>
              <div className="flex items-center gap-2 pt-1.5">
                <Switch
                  checked={draft.showBodyAreaSelector}
                  disabled={!canEdit}
                  onCheckedChange={(checked) =>
                    onChange({ showBodyAreaSelector: checked })
                  }
                />
                <span className="text-sm text-gray-700 dark:text-zinc-300">
                  Ask which area when booking
                </span>
              </div>
            </div>

            <div className="md:col-span-2">
              <RuleNote>
                The portal shows the description only — never the price or any
                discount. Stored here for the portal to read; the public booking
                site does not filter on it yet.
              </RuleNote>
            </div>
          </div>
        ) : null}
      </Section>

      <Section
        number={6}
        title="Price & GST"
        hint="Used on the invoice; never shown on the portal"
      >
        <div className="grid gap-3 md:grid-cols-3">
          <div className="md:col-span-2">
            {/* From General Settings → GST & Taxes (04-11-2026): the tax
                sets both the rate and whether the service is exempt. */}
            <FieldLabel>Tax</FieldLabel>
            <TaxRateSelect
              rates={taxRates}
              value={
                // The rate it will be saved at, so the field and the save
                // agree before a tax is picked.
                taxRateForMaster(taxRates, {
                  ...draft,
                  gstPercent: String(effectiveServiceGstPercent(draft)),
                })?.id ?? null
              }
              disabled={!canEdit}
              onPick={(rate) => onChange(taxTermsOf(rate))}
            />
          </div>

          {draft.taxTreatment === "taxable" ? (
            <>
              <div>
                <FieldLabel>SAC code</FieldLabel>
                <Input
                  value={draft.sacCode ?? ""}
                  disabled={!canEdit}
                  placeholder="999722"
                  onChange={(event) =>
                    onChange({ sacCode: event.target.value || null })
                  }
                  className="h-9 text-sm font-mono"
                />
              </div>
            </>
          ) : null}

          <div>
            <FieldLabel>Price (₹)</FieldLabel>
            <Input
              type="number"
              min={0}
              value={draft.price}
              disabled={!canEdit}
              onChange={(event) => onChange({ price: event.target.value })}
              className="h-9 text-sm"
            />
          </div>

          {selectedBranches.map((branch) => (
            <div key={branch.id}>
              <FieldLabel>Price — {branch.name} (₹)</FieldLabel>
              <Input
                type="number"
                min={0}
                value={String(priceForBranch(draft, branch.id))}
                disabled={!canEdit}
                onChange={(event) =>
                  onChange({
                    branchPrices: setBranchPrice(
                      draft.branchPrices,
                      branch.id,
                      Number(event.target.value) || 0,
                    ),
                  })
                }
                className="h-9 text-sm"
              />
            </div>
          ))}

          {draft.taxTreatment === "taxable" ? (
            <div>
              <FieldLabel>Price entered as</FieldLabel>
              <RadioGroup
                value={draft.priceIncludesGst ? "incl" : "excl"}
                disabled={!canEdit}
                onValueChange={(value) =>
                  onChange({ priceIncludesGst: value === "incl" })
                }
                className="flex flex-wrap gap-4 pt-1.5"
              >
                <div className="flex items-center gap-2">
                  <RadioGroupItem value="incl" id="price-incl" />
                  <Label htmlFor="price-incl" className="text-sm font-normal">
                    GST-inclusive
                  </Label>
                </div>
                <div className="flex items-center gap-2">
                  <RadioGroupItem value="excl" id="price-excl" />
                  <Label htmlFor="price-excl" className="text-sm font-normal">
                    + GST
                  </Label>
                </div>
              </RadioGroup>
            </div>
          ) : null}
        </div>

        <div className="mt-4 rounded-md bg-gray-50 p-3 dark:bg-zinc-900/40">
          <div className="flex justify-between py-0.5 text-xs text-gray-600 dark:text-zinc-300">
            <span>Taxable value</span>
            <span className="font-mono">{formatRupees(gst.taxableValue)}</span>
          </div>
          <div className="flex justify-between py-0.5 text-xs text-gray-600 dark:text-zinc-300">
            <span>CGST {gst.rate / 2}%</span>
            <span className="font-mono">{formatRupees(gst.cgst)}</span>
          </div>
          <div className="flex justify-between py-0.5 text-xs text-gray-600 dark:text-zinc-300">
            <span>SGST {gst.rate / 2}%</span>
            <span className="font-mono">{formatRupees(gst.sgst)}</span>
          </div>
          <div
            className="mt-1.5 flex justify-between border-t border-gray-200 pt-2 text-sm text-gray-900 dark:border-zinc-700 dark:text-white"
            style={{ fontWeight: 600 }}
          >
            <span>Patient pays</span>
            <span className="font-mono">{formatRupees(gst.total)}</span>
          </div>
        </div>
      </Section>

      <div className="sticky bottom-0 flex flex-wrap items-center gap-2 rounded-lg border border-gray-200 bg-white px-4 py-3 shadow-[0_-4px_18px_rgba(0,0,0,0.06)] dark:border-zinc-800 dark:bg-black">
        <span className="text-[0.6875rem] text-gray-500 dark:text-zinc-400">
          {statusLabel ?? "New service — not saved yet"}
          {statusLabel && isDirty ? " · unsaved changes" : ""}
        </span>
        {isProcedure && draft.id && onOpenFullProcedureEditor ? (
          <Button
            variant="ghost"
            size="sm"
            className="h-8 text-xs"
            onClick={onOpenFullProcedureEditor}
          >
            Clinical detail
          </Button>
        ) : null}
        <div className="ml-auto flex gap-2">
          {!isNew ? (
            <Button
              variant="ghost"
              size="sm"
              className="h-8 text-xs"
              disabled={saving}
              onClick={onClose}
            >
              Close
            </Button>
          ) : null}
          <Button
            variant="outline"
            size="sm"
            className="h-8 text-xs"
            disabled={saving || (!isDirty && !isNew)}
            onClick={onDiscard}
          >
            {isNew ? "Cancel" : "Discard"}
          </Button>
          <Button
            size="sm"
            className="h-8 text-xs"
            disabled={!canEdit || saving || (!isDirty && !isNew)}
            onClick={onSave}
          >
            {saving ? <Loader2 className="mr-1.5 h-3 w-3 animate-spin" /> : null}
            {isNew ? "Create service" : "Save service"}
          </Button>
        </div>
      </div>

      {!canEdit ? (
        <Badge variant="outline" className="text-[0.6875rem]">
          You do not have permission to edit this service.
        </Badge>
      ) : null}
    </div>
  );
}
