"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Loader2, Plus, X } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import { isTenantAdminRoleName } from "@/lib/tenant-admin-role";
import { hasPermissionSlug } from "@/components/tenant/features/consultations/consultations-list.helpers";
import {
  convertAdvisedPlan,
  listAdvisedPlans,
  reviseAdvisedPlan,
  withdrawAdvisedPlan,
  approveAdvisedPlan,
  type AdvisedPlan,
  type AdvisedPlanItemInput,
  type AdvisedPlanStatus,
} from "@/services/patient-journey.service";
import {
  advisedDiscountError,
  advisedIntervalPayload,
  advisedItemIntervalDays,
  advisedPlanNeedsApproval,
  discountCapFor,
  advisedPlanTotals,
  calculateAdvisedPlanTotals,
  calculatePackagePlanTotals,
  formatAdvisedIntervalDays,
  formatRupees,
  DISCOUNT_REASONS,
  INJECTABLE_GATE_CHECKS,
  INTERVAL_OPTIONS,
  PACKAGE_VALIDITIES,
  PAYMENT_MODES,
  PAYMENT_PLANS,
} from "./journey.helpers";
import { journeyFontClass } from "./journey-fonts";

const STATUS_LABELS: Record<AdvisedPlanStatus, string> = {
  ADVISED: "Advised",
  PROVISIONAL: "Provisional — approval pending",
  CONVERTED: "Converted to billing",
  WITHDRAWN: "Withdrawn",
  EXPIRED: "Expired",
  SUPERSEDED: "Superseded",
};

const STATUS_STYLES: Record<AdvisedPlanStatus, string> = {
  ADVISED:
    "bg-[var(--journey-slate-tint)] text-[var(--journey-slate-dark)] border-[#dfe3ee]",
  PROVISIONAL: "bg-[var(--gold-soft)] text-[#8a6a1e] border-[#e5cf94]",
  CONVERTED:
    "bg-[var(--journey-green-tint)] text-[var(--journey-green)] border-[#bcdfc9]",
  WITHDRAWN: "bg-[var(--journey-canvas-deep)] text-[var(--journey-ink-soft)] border-[var(--journey-line)]",
  EXPIRED: "bg-[var(--journey-canvas-deep)] text-[var(--journey-ink-soft)] border-[var(--journey-line)]",
  SUPERSEDED: "bg-[var(--journey-canvas-deep)] text-[var(--journey-ink-soft)] border-[var(--journey-line)]",
};

/** A row in the editor, kept as strings so a half-typed number is not clobbered. */
interface DraftItem {
  procedureId: string | null;
  name: string;
  sessions: string;
  rate: string;
  catalogRate: number | null;
  gstPercent: number;
  taxTreatment: "exempt" | "taxable";
  area: string;
  interval: string;
  isInjectable: boolean;
}

function toDraftItems(plan: AdvisedPlan): DraftItem[] {
  return plan.items.map((item) => ({
    procedureId: item.procedureId,
    name: item.name,
    sessions: String(item.sessions),
    rate: String(item.rate),
    catalogRate: item.catalogRate,
    gstPercent: item.gstPercent,
    taxTreatment: item.taxTreatment,
    area: item.area ?? "",
    interval: formatAdvisedIntervalDays(advisedItemIntervalDays(item)),
    isInjectable: item.isInjectable,
  }));
}

function toItemInputs(items: DraftItem[]): AdvisedPlanItemInput[] {
  return items
    .filter((item) => item.name.trim())
    .map((item) => ({
      procedureId: item.procedureId,
      name: item.name.trim(),
      sessions: Math.max(1, Number(item.sessions) || 1),
      rate: Math.max(0, Number(item.rate) || 0),
      area: item.area.trim() || null,
      // "10 days" is not a whole number of weeks; parsing it as weeks would
      // have saved it as 10 weeks.
      ...advisedIntervalPayload(item.interval),
    }));
}

/**
 * The edit, withdraw and convert dialogs, on the shared Dialog primitive.
 *
 * This card is rendered inside other modals — the Procedure Record and the
 * Patient Journey popup — and its dialogs used to be a hand-built
 * `fixed inset-0` overlay placed right there in the card. A fixed element
 * inside a transformed ancestor (every DialogContent is centred with a
 * translate) is positioned against that ancestor, not the screen, so the
 * convert dialog opened jammed against the top of the Procedure Record and
 * clipped by its scroll box; and Radix did not know it was a layer, so Escape
 * in it went to the modal underneath. Through the primitive it is portaled to
 * the body, centred on the screen, and stacked as a child layer: Escape, the
 * close button and Cancel close this dialog only.
 *
 * Outside clicks are ignored, as they always were here — these are forms, and
 * a stray click must not throw away a half-typed revision or payment.
 *
 * Portaled out of the card, it is also out of the `journey-scope` wrapper the
 * card sits in, so the scope and its fonts are put back on the content.
 */
function Modal({
  title,
  subtitle,
  onClose,
  size = "default",
  children,
}: {
  title: string;
  subtitle?: string;
  onClose: () => void;
  /** "small" for a single question, such as a withdrawal reason. */
  size?: "default" | "small";
  children: React.ReactNode;
}) {
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent
        onInteractOutside={(event) => event.preventDefault()}
        className={`journey-scope ${journeyFontClass} flex max-h-[90dvh] w-full flex-col gap-4 overflow-y-auto text-[var(--journey-ink)] ${
          size === "small" ? "sm:max-w-[460px]" : "sm:max-w-[720px]"
        }`}
      >
        <DialogHeader>
          <DialogTitle className="journey-display text-[0.9375rem] font-semibold text-white">
            {title}
          </DialogTitle>
          <DialogDescription className={subtitle ? "journey-mono" : "sr-only"}>
            {subtitle ?? title}
          </DialogDescription>
        </DialogHeader>
        <div>{children}</div>
      </DialogContent>
    </Dialog>
  );
}

function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <label className="block">
      <span className="journey-display mb-1 block text-[0.65625rem] font-semibold tracking-[.8px] text-[var(--journey-ink-soft)] uppercase">
        {label}
      </span>
      {children}
    </label>
  );
}

const inputClass =
  "w-full rounded-[8px] border border-[var(--journey-line)] bg-card px-2.5 py-1.5 text-[0.8125rem] text-[var(--journey-ink)] outline-none focus:border-[var(--journey-plum)]";

/** The same box in its error state, red like other required-field errors. */
const invalidInputClass =
  "w-full rounded-[8px] border border-red-500 bg-card px-2.5 py-1.5 text-[0.8125rem] text-[var(--journey-ink)] outline-none focus:border-red-500";

const buttonClass =
  "journey-display cursor-pointer rounded-[8px] border border-[var(--journey-line)] px-3 py-1.5 text-[0.71875rem] font-semibold text-[var(--journey-ink)] transition-colors hover:bg-[var(--journey-canvas-deep)] disabled:cursor-not-allowed disabled:opacity-50";

const primaryButtonClass =
  "journey-display cursor-pointer rounded-[8px] border border-transparent bg-[var(--journey-plum)] px-3 py-1.5 text-[0.71875rem] font-semibold text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50";

/** For an action that takes something away, such as withdrawing a plan. */
const dangerButtonClass =
  "journey-display cursor-pointer rounded-[8px] border border-transparent bg-[var(--journey-red)] px-3 py-1.5 text-[0.71875rem] font-semibold text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50";

/**
 * Advised procedures and packages — the gap between a finished consultation and
 * a bill.
 *
 * Two rights, deliberately apart: the physician who advised the plan (or a
 * Director) may revise or withdraw it, while turning it into money belongs to
 * the front desk. The buttons reflect what the signed-in user actually holds,
 * and the API enforces the same split again — this is presentation, not
 * security.
 */
export function JourneyAdvisedPlans({
  patientId,
  onAdvise,
}: {
  patientId: string;
  /**
   * Where a new plan gets written. Optional because this component is also
   * embedded inside the Procedure Record wizard, which has the plan builder
   * on the same screen and would be offering a route to itself.
   */
  onAdvise?: () => void;
}) {
  const { user, permissionSlugs, permissionsLoading } = useAuth();
  // Only a Director gives the second signature a provisional plan waits for;
  // the API checks the same role.
  const canApprove =
    user?.userType === "TENANT" && isTenantAdminRoleName(user.role?.name);

  const canRead =
    !permissionsLoading &&
    hasPermissionSlug(permissionSlugs, "tenant:patient.advised-plan:read");
  const canEdit =
    !permissionsLoading &&
    hasPermissionSlug(permissionSlugs, "tenant:patient.advised-plan:update");
  const canWithdraw =
    !permissionsLoading &&
    hasPermissionSlug(permissionSlugs, "tenant:patient.advised-plan:delete");
  const canConvert =
    !permissionsLoading &&
    hasPermissionSlug(permissionSlugs, "tenant:patient.advised-plan:convert");
  // Advising writes a new plan (POST .../advised-plans), a create, not an edit.
  const canCreate =
    !permissionsLoading &&
    hasPermissionSlug(permissionSlugs, "tenant:patient.advised-plan:create");

  const [plans, setPlans] = useState<AdvisedPlan[]>([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<AdvisedPlan | null>(null);
  const [converting, setConverting] = useState<AdvisedPlan | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    if (!canRead) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      setPlans(await listAdvisedPlans(patientId));
    } catch {
      // A record without advised plans is the ordinary case; the rest of the
      // page must not fail because this list could not be read.
      setPlans([]);
    } finally {
      setLoading(false);
    }
  }, [canRead, patientId]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!canRead) {
    return null;
  }

  // A patient with no advised plan used to render nothing at all — which also
  // meant the record offered no way to write the first one, and the only route
  // in was to already have one. When a caller supplies somewhere to go, the
  // empty state becomes that route instead of a blank.
  if (!loading && plans.length === 0) {
    if (!onAdvise || !canCreate) {
      return null;
    }
    return (
      <section className="mb-4 rounded-[var(--journey-radius)] border border-dashed border-[var(--journey-line)] bg-card px-[18px] py-4">
        <h3 className="journey-display text-[0.65625rem] font-semibold tracking-[1.4px] text-[var(--journey-ink-soft)] uppercase">
          Advised procedures &amp; packages
        </h3>
        <p className="mt-1 text-[0.6875rem] text-[var(--journey-ink-soft)]">
          Nothing advised yet. A plan is written against today&apos;s
          consultation, so it opens on the procedure record.
        </p>
        <button
          type="button"
          className={`${primaryButtonClass} mt-3`}
          onClick={onAdvise}
        >
          <Plus className="mr-1 inline h-3 w-3" aria-hidden />
          Advise a procedure or package
        </button>
      </section>
    );
  }

  return (
    <section className="mb-4 rounded-[var(--journey-radius)] border border-[var(--journey-line)] bg-card px-[18px] py-4">
      <div className="mb-3">
        <h3 className="journey-display text-[0.65625rem] font-semibold tracking-[1.4px] text-[var(--journey-ink-soft)] uppercase">
          Advised procedures &amp; packages
        </h3>
        <p className="mt-1 text-[0.6875rem] text-[var(--journey-ink-soft)]">
          From finalised consultations. Revising or withdrawing is the advising
          physician or a Director; converting to billing is reception, floor
          manager or admin.
        </p>
        {onAdvise && canCreate ? (
          <button
            type="button"
            className={`${buttonClass} mt-2`}
            onClick={onAdvise}
          >
            <Plus className="mr-1 inline h-3 w-3" aria-hidden />
            Advise another
          </button>
        ) : null}
      </div>

      {loading ? (
        <p className="flex items-center gap-2 text-[0.75rem] text-[var(--journey-ink-soft)]">
          <Loader2 className="h-3 w-3 animate-spin" aria-hidden />
          Loading…
        </p>
      ) : (
        <div className="flex flex-col gap-2.5">
          {plans.map((plan) => (
            <PlanRow
              key={plan.id}
              plan={plan}
              canEdit={canEdit}
              canWithdraw={canWithdraw}
              canConvert={canConvert}
              // Approving is the update permission plus the Director role.
              canApprove={canApprove && canEdit}
              onApproved={load}
              onEdit={() => setEditing(plan)}
              onConvert={() => setConverting(plan)}
              onWithdrawn={load}
              patientId={patientId}
            />
          ))}
        </div>
      )}

      {editing ? (
        <EditPlanModal
          patientId={patientId}
          plan={editing}
          saving={saving}
          setSaving={setSaving}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            void load();
          }}
        />
      ) : null}

      {converting ? (
        <ConvertPlanModal
          patientId={patientId}
          plan={converting}
          saving={saving}
          setSaving={setSaving}
          onClose={() => setConverting(null)}
          onConverted={() => {
            setConverting(null);
            void load();
          }}
        />
      ) : null}
    </section>
  );
}

function PlanRow({
  plan,
  canEdit,
  canWithdraw,
  canConvert,
  canApprove,
  onApproved,
  onEdit,
  onConvert,
  onWithdrawn,
  patientId,
}: {
  plan: AdvisedPlan;
  canEdit: boolean;
  canWithdraw: boolean;
  canConvert: boolean;
  canApprove: boolean;
  onApproved: () => void;
  onEdit: () => void;
  onConvert: () => void;
  onWithdrawn: () => void;
  patientId: string;
}) {
  // A plan advised from a saved package costs that package's price.
  const totals = advisedPlanTotals(plan);
  const live = plan.status === "ADVISED" || plan.status === "PROVISIONAL";
  const discount = Number(plan.discountPercent) || 0;
  // The reason is asked in the journey's own modal. It was a browser
  // `window.prompt`: unstyled, headed with the site's address, and able to
  // send a reason the API then refused for being too short.
  const [isWithdrawOpen, setIsWithdrawOpen] = useState(false);
  const [isApproving, setIsApproving] = useState(false);

  const approve = async () => {
    setIsApproving(true);
    try {
      await approveAdvisedPlan(patientId, plan.id);
      toast.success("Plan approved — it can now be converted to billing.");
      onApproved();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Could not approve the plan.",
      );
    } finally {
      setIsApproving(false);
    }
  };

  return (
    <div
      className={`rounded-[10px] border px-3 py-2.5 ${
        plan.status === "CONVERTED"
          ? "border-[#bcdfc9] bg-[var(--journey-green-tint)]/40"
          : "border-[var(--journey-line)]"
      }`}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[0.8125rem] font-semibold text-[var(--journey-ink)]">
            {plan.name}{" "}
            <span className="text-[0.6875rem] font-normal text-[var(--journey-ink-soft)]">
              · {plan.planType === "PACKAGE" ? "Package" : "Single"}
            </span>
          </p>
          <p className="mt-0.5 text-[0.71875rem] text-[var(--journey-ink-soft)]">
            <span className="journey-mono">
              {plan.estimateNo}
              {plan.version > 1 ? ` · v${plan.version}` : ""}
            </span>{" "}
            · advised {plan.advisedOn}
            {plan.advisedByName ? ` · ${plan.advisedByName}` : ""} ·{" "}
            <b className="font-semibold text-[var(--journey-ink)]">
              {formatRupees(totals.payable)}
            </b>
            {discount > 0 ? ` after ${discount}% discount` : ""}
            {plan.packageValidity ? ` · validity ${plan.packageValidity}` : ""}
            {live ? ` · estimate valid till ${plan.validTill}` : ""}
            {plan.invoiceNumber ? (
              <>
                {" "}
                · invoice{" "}
                <span className="journey-mono">{plan.invoiceNumber}</span>
              </>
            ) : null}
          </p>
          {plan.screeningCautions.length ? (
            <p className="mt-0.5 text-[0.71875rem] text-[#a05a1e]">
              ⚑ {plan.screeningCautions.length} screening caution
              {plan.screeningCautions.length === 1 ? "" : "s"}
            </p>
          ) : null}
          {plan.note ? (
            <p className="mt-0.5 text-[0.71875rem] text-[#a05a1e]">{plan.note}</p>
          ) : null}
          {plan.injectablesGate ? (
            <p className="mt-0.5 text-[0.71875rem] text-[var(--journey-green)]">
              ✓ Injectables safety gate confirmed
              {plan.injectablesGate.acknowledgedByName
                ? ` by ${plan.injectablesGate.acknowledgedByName}`
                : ""}
            </p>
          ) : null}
          {plan.discountReason && Number(plan.discountPercent) > 0 ? (
            <p className="mt-0.5 text-[0.71875rem] text-[var(--journey-ink-soft)]">
              Discount reason: {plan.discountReason}
            </p>
          ) : null}
          {plan.status === "WITHDRAWN" && plan.changeReason ? (
            <p className="mt-0.5 text-[0.71875rem] text-[var(--journey-ink-soft)]">
              Reason: {plan.changeReason}
            </p>
          ) : null}
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {plan.items.map((item, index) => (
              <span
                key={`${item.name}-${index}`}
                className="rounded-md border border-[var(--journey-line)] px-1.5 py-0.5 text-[0.6875rem] text-[var(--journey-ink-soft)]"
              >
                {item.isInjectable ? "💉 " : ""}
                {item.name}
                {item.area ? ` · ${item.area}` : ""} × {item.sessions}
                {advisedItemIntervalDays(item)
                  ? ` · every ${formatAdvisedIntervalDays(advisedItemIntervalDays(item))}`
                  : ""}
              </span>
            ))}
          </div>
        </div>

        <span
          className={`journey-display shrink-0 rounded-full border px-2.5 py-1 text-[0.65625rem] font-semibold ${
            STATUS_STYLES[plan.status]
          }`}
        >
          {STATUS_LABELS[plan.status]}
        </span>
      </div>

      {live &&
      (canEdit ||
        canWithdraw ||
        canConvert ||
        (canApprove && plan.status === "PROVISIONAL")) ? (
        <div className="mt-2.5 flex flex-wrap gap-2">
          {plan.status === "PROVISIONAL" && canApprove ? (
            <button
              type="button"
              className={primaryButtonClass}
              disabled={isApproving}
              onClick={() => void approve()}
              title="Agree to this plan as a Director so it can be billed"
            >
              {isApproving ? "Approving…" : "Approve"}
            </button>
          ) : null}
          {/* Each action shows only to a role the API lets do it. */}
          {canEdit ? (
            <button type="button" className={buttonClass} onClick={onEdit}>
              Edit
            </button>
          ) : null}
          {canWithdraw ? (
            <button
              type="button"
              className={`${buttonClass} hover:text-[var(--journey-red)]`}
              onClick={() => setIsWithdrawOpen(true)}
            >
              Withdraw
            </button>
          ) : null}
          {canConvert ? (
            <button
              type="button"
              className={primaryButtonClass}
              disabled={plan.status === "PROVISIONAL"}
              onClick={onConvert}
              title={
                plan.status === "PROVISIONAL"
                  ? "Blocked until a Director approves this plan"
                  : undefined
              }
            >
              Convert to billing
            </button>
          ) : null}
        </div>
      ) : null}
      {isWithdrawOpen ? (
        <WithdrawPlanModal
          patientId={patientId}
          plan={plan}
          onClose={() => setIsWithdrawOpen(false)}
          onWithdrawn={() => {
            setIsWithdrawOpen(false);
            onWithdrawn();
          }}
        />
      ) : null}
    </div>
  );
}

/** The API's own limits on a withdrawal reason (WithdrawAdvisedPlanDto). */
const WITHDRAW_REASON_MIN = 3;
const WITHDRAW_REASON_MAX = 500;

function WithdrawPlanModal({
  patientId,
  plan,
  onClose,
  onWithdrawn,
}: {
  patientId: string;
  plan: AdvisedPlan;
  onClose: () => void;
  onWithdrawn: () => void;
}) {
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const trimmed = reason.trim();
  const tooShort = trimmed.length < WITHDRAW_REASON_MIN;

  const submit = async () => {
    if (tooShort || saving) return;
    setSaving(true);
    try {
      await withdrawAdvisedPlan(patientId, plan.id, trimmed);
      toast.success(`${plan.estimateNo} withdrawn`);
      onWithdrawn();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Could not withdraw this plan",
      );
      setSaving(false);
    }
  };

  return (
    <Modal
      title={`Withdraw ${plan.estimateNo}?`}
      subtitle={plan.name}
      size="small"
      onClose={onClose}
    >
      <p className="mb-3 text-[0.75rem] text-[var(--journey-ink-soft)]">
        This is audited, and the plan is kept as withdrawn rather than erased.
      </p>
      <Field label="Reason for withdrawal *">
        <textarea
          autoFocus
          rows={3}
          maxLength={WITHDRAW_REASON_MAX}
          className={inputClass}
          placeholder="e.g. Advised in error — wrong patient"
          value={reason}
          aria-required="true"
          aria-invalid={reason.length > 0 && tooShort}
          onChange={(event) => setReason(event.target.value)}
        />
      </Field>
      <p className="mt-1 flex justify-between text-[0.6875rem] text-[var(--journey-ink-soft)]">
        <span>
          {reason.length > 0 && tooShort
            ? `At least ${WITHDRAW_REASON_MIN} characters.`
            : ""}
        </span>
        <span>
          {reason.length}/{WITHDRAW_REASON_MAX}
        </span>
      </p>
      <DialogFooter className="mt-3">
        <button
          type="button"
          className={buttonClass}
          onClick={onClose}
          disabled={saving}
        >
          Cancel
        </button>
        <button
          type="button"
          className={dangerButtonClass}
          disabled={tooShort || saving}
          onClick={() => void submit()}
        >
          {saving ? (
            <Loader2 className="mr-1 inline h-3 w-3 animate-spin" aria-hidden />
          ) : null}
          Withdraw plan
        </button>
      </DialogFooter>
    </Modal>
  );
}

function EditPlanModal({
  patientId,
  plan,
  saving,
  setSaving,
  onClose,
  onSaved,
}: {
  patientId: string;
  plan: AdvisedPlan;
  saving: boolean;
  setSaving: (value: boolean) => void;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [name, setName] = useState(plan.name);
  const [validity, setValidity] = useState(
    plan.packageValidity ?? PACKAGE_VALIDITIES[1],
  );
  const [items, setItems] = useState<DraftItem[]>(toDraftItems(plan));
  const [discount, setDiscount] = useState(String(Number(plan.discountPercent) || 0));
  const [discountReason, setDiscountReason] = useState(
    plan.discountReason ?? DISCOUNT_REASONS[0],
  );
  const [reason, setReason] = useState("");
  // Set by a save attempt with no reason, so the box itself shows the error.
  const [reasonMissing, setReasonMissing] = useState(false);
  // Re-confirmed per revision rather than carried forward: an edit can add an
  // injectable the previous version's gate never covered.
  const [gateChecked, setGateChecked] = useState<boolean[]>(
    INJECTABLE_GATE_CHECKS.map(() => false),
  );

  const discountValue = Number(discount) || 0;
  // A revision keeps the package price the plan was quoted at — the API
  // carries it forward when no package is sent — so it is costed the same way.
  const packagePricing =
    plan.planType === "PACKAGE" ? (plan.packagePricing ?? null) : null;
  const totals = useMemo(
    () =>
      packagePricing
        ? calculatePackagePlanTotals(packagePricing, discountValue)
        : calculateAdvisedPlanTotals(
            items.map((item) => ({
              sessions: Number(item.sessions) || 0,
              rate: Number(item.rate) || 0,
              gstPercent: item.gstPercent,
              taxTreatment: item.taxTreatment,
            })),
            discountValue,
          ),
    [items, discountValue, packagePricing],
  );

  const approvalWarning = advisedPlanNeedsApproval(
    packagePricing
      ? []
      : items.map((item) => ({
          rate: Number(item.rate) || 0,
          catalogRate: item.catalogRate,
        })),
    discountValue,
    { paymentPlan: plan.paymentPlan, discountReason },
  );
  // The revision keeps the payment plan the plan was quoted on (04-11-2026).
  const discountCap = discountCapFor(plan.paymentPlan);
  const discountError = advisedDiscountError(
    discountValue,
    plan.paymentPlan,
    discountReason,
  );

  const patch = (index: number, changes: Partial<DraftItem>) =>
    setItems((current) =>
      current.map((item, i) => (i === index ? { ...item, ...changes } : item)),
    );

  const needsGate = items.some((item) => item.isInjectable);
  const gateComplete = gateChecked.every(Boolean);

  const save = async () => {
    if (!reason.trim()) {
      setReasonMissing(true);
      toast.error("Enter a reason — revisions are audited.");
      return;
    }
    const payload = toItemInputs(items);
    if (payload.length === 0) {
      toast.error("A plan needs at least one procedure.");
      return;
    }
    if (needsGate && !gateComplete) {
      toast.error(
        "Confirm all four injectables safety checks before saving this plan.",
      );
      return;
    }

    setSaving(true);
    try {
      const saved = await reviseAdvisedPlan(patientId, plan.id, {
        name: name.trim(),
        planType: plan.planType,
        items: payload,
        packageValidity: plan.planType === "PACKAGE" ? validity : null,
        discountPercent: discountValue,
        discountReason: discountReason.trim() || undefined,
        changeReason: reason.trim(),
        injectablesAcknowledgements: needsGate
          ? [...INJECTABLE_GATE_CHECKS]
          : undefined,
      });
      toast.success(
        `Saved as ${saved.estimateNo} v${saved.version}${
          saved.status === "PROVISIONAL" ? " — sent for Director approval" : ""
        }`,
      );
      onSaved();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Could not save this revision",
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      title="Edit advised plan"
      subtitle={`${plan.estimateNo} · advised ${plan.advisedOn}${
        plan.advisedByName ? ` by ${plan.advisedByName}` : ""
      }`}
      onClose={onClose}
    >
      <div className="grid gap-3 md:grid-cols-2">
        <Field label="Plan / package name">
          <input
            className={inputClass}
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
        </Field>
        {plan.planType === "PACKAGE" ? (
          <Field label="Package validity">
            <select
              className={inputClass}
              value={validity}
              onChange={(event) => setValidity(event.target.value)}
            >
              {PACKAGE_VALIDITIES.map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </select>
          </Field>
        ) : null}
      </div>

      {/* Fixed column widths: with auto layout the long procedure name took
          the row and squeezed Interval until "4 weeks" was clipped (QA #249). */}
      <div className="mt-3 overflow-x-auto">
      <table className="w-full min-w-[560px] table-fixed text-[0.78125rem]">
        <thead>
          <tr className="text-left align-bottom text-[0.65625rem] tracking-[.6px] text-[var(--journey-ink-soft)] uppercase">
            <th className="pb-1 pr-2 font-semibold">Procedure (from Services catalogue)</th>
            <th className="w-[20%] pb-1 pr-2 font-semibold">Area</th>
            <th className="w-[5rem] pb-1 pr-2 text-right font-semibold">Sessions</th>
            <th className="w-[7.5rem] pb-1 pr-2 font-semibold">Interval</th>
            <th className="w-[6.5rem] pb-1 pr-2 text-right font-semibold">Rate (₹)</th>
            <th className="w-11" />
          </tr>
        </thead>
        <tbody>
          {items.map((item, index) => (
            <tr key={index}>
              <td className="py-1 pr-2">
                <input
                  className={inputClass}
                  value={item.name}
                  title={item.name}
                  onChange={(event) => patch(index, { name: event.target.value })}
                />
              </td>
              <td className="py-1 pr-2">
                <input
                  className={inputClass}
                  value={item.area}
                  placeholder="e.g. Infraorbital"
                  onChange={(event) => patch(index, { area: event.target.value })}
                />
              </td>
              <td className="py-1 pr-2">
                <input
                  type="number"
                  min={1}
                  className={`${inputClass} text-right`}
                  value={item.sessions}
                  onChange={(event) =>
                    patch(index, { sessions: event.target.value })
                  }
                />
              </td>
              <td className="py-1 pr-2">
                <select
                  className={inputClass}
                  value={item.interval}
                  onChange={(event) =>
                    patch(index, { interval: event.target.value })
                  }
                >
                  {/* A plan written with a typed interval ("10 days") keeps it
                      as an option, rather than showing a preset it is not. */}
                  {(
                    (INTERVAL_OPTIONS as readonly string[]).includes(item.interval)
                      ? INTERVAL_OPTIONS
                      : [...INTERVAL_OPTIONS, item.interval]
                  ).map((option) => (
                    <option key={option} value={option}>
                      {option}
                    </option>
                  ))}
                </select>
              </td>
              <td className="py-1 pr-2">
                <input
                  type="number"
                  min={0}
                  className={`${inputClass} text-right`}
                  value={item.rate}
                  onChange={(event) => patch(index, { rate: event.target.value })}
                />
              </td>
              <td className="py-1">
                <button
                  type="button"
                  className={buttonClass}
                  aria-label={`Remove ${item.name || "line"}`}
                  onClick={() =>
                    setItems((current) => current.filter((_, i) => i !== index))
                  }
                >
                  <X className="h-3 w-3" aria-hidden />
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      </div>

      <button
        type="button"
        className={`${buttonClass} mt-2`}
        onClick={() =>
          setItems((current) => [
            ...current,
            {
              procedureId: null,
              name: "",
              sessions: "1",
              rate: "0",
              catalogRate: null,
              gstPercent: 0,
              taxTreatment: "exempt",
              area: "",
              interval: "—",
              // A hand-typed line is not a catalogue injectable; only a service
              // flagged in the catalogue can raise the gate.
              isInjectable: false,
            },
          ])
        }
      >
        <Plus className="mr-1 inline h-3 w-3" aria-hidden />
        Add procedure
      </button>

      <div className="mt-3 grid gap-3 md:grid-cols-3">
        <Field label="Discount %">
          <input
            type="number"
            min={0}
            max={100}
            className={inputClass}
            value={discount}
            onChange={(event) => setDiscount(event.target.value)}
          />
        </Field>
        <Field label="Discount reason">
          <select
            className={inputClass}
            value={discountReason}
            onChange={(event) => setDiscountReason(event.target.value)}
          >
            {DISCOUNT_REASONS.map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Reason for edit (audited)">
          <input
            className={reasonMissing ? invalidInputClass : inputClass}
            value={reason}
            placeholder="e.g. patient opted out of MNRF"
            aria-required="true"
            aria-invalid={reasonMissing}
            onChange={(event) => {
              setReason(event.target.value);
              if (event.target.value.trim()) setReasonMissing(false);
            }}
          />
          {reasonMissing ? (
            <span className="mt-1 block text-[0.6875rem] text-red-600">
              Enter a reason — revisions are audited.
            </span>
          ) : null}
        </Field>
      </div>

      {/* Raised by the catalogue's own injectable flag, so it cannot be missed
          by wording — and every statement is stored on the plan, not just the
          fact that somebody ticked four boxes. */}
      {needsGate ? (
        <div className="mt-3 rounded-[10px] border border-[#ecc7c9] bg-[var(--journey-red-tint)] px-3 py-2.5">
          <p className="journey-display mb-2 text-[0.71875rem] font-semibold text-[#7e3438]">
            Injectables safety gate — required before this plan can be costed
          </p>
          {INJECTABLE_GATE_CHECKS.map((check, index) => (
            <label
              key={check}
              className="mb-1.5 flex cursor-pointer items-start gap-2 text-[0.71875rem] text-[#7e3438] last:mb-0"
            >
              <input
                type="checkbox"
                className="mt-0.5 shrink-0"
                checked={gateChecked[index]}
                onChange={(event) =>
                  setGateChecked((current) =>
                    current.map((value, i) =>
                      i === index ? event.target.checked : value,
                    ),
                  )
                }
              />
              <span>{check}</span>
            </label>
          ))}
        </div>
      ) : null}

      <p className="mt-3 rounded-[8px] bg-[var(--journey-canvas-deep)] px-3 py-2 text-[0.71875rem] text-[var(--journey-ink-soft)]">
        Saving writes a new estimate version; the previous one stays on record.
        Up to {discountCap}%
        {plan.paymentPlan ? ` for "${plan.paymentPlan}"` : ""}. More needs
        &ldquo;Director-approved special&rdquo;, which — like a rate priced under
        the catalogue — sends the plan for Director approval and marks it
        provisional.
      </p>

      {discountError ? (
        <p className="mt-2 rounded-[8px] border border-red-300 bg-red-50 px-3 py-2 text-[0.71875rem] font-semibold text-red-700">
          {discountError}
        </p>
      ) : null}

      {approvalWarning ? (
        <p className="mt-2 rounded-[8px] border border-[#e5cf94] bg-[var(--gold-soft)] px-3 py-2 text-[0.71875rem] text-[#7a5c17]">
          ⚠ {approvalWarning}
        </p>
      ) : null}

      <div className="mt-3 flex items-center justify-between border-t border-[var(--journey-line)] pt-3">
        <span className="journey-display text-[0.75rem] font-semibold text-[var(--journey-ink-soft)]">
          Payable
        </span>
        <span className="journey-mono text-[0.9375rem] font-semibold text-[var(--journey-ink)]">
          {formatRupees(totals.payable)}
        </span>
      </div>

      <DialogFooter className="mt-3">
        <button type="button" className={buttonClass} onClick={onClose}>
          Cancel
        </button>
        <button
          type="button"
          className={primaryButtonClass}
          disabled={
            saving || (needsGate && !gateComplete) || Boolean(discountError)
          }
          title={
            needsGate && !gateComplete
              ? "Confirm all four injectables safety checks first"
              : undefined
          }
          onClick={() => void save()}
        >
          {saving ? (
            <Loader2 className="mr-1 inline h-3 w-3 animate-spin" aria-hidden />
          ) : null}
          Save new version
        </button>
      </DialogFooter>
    </Modal>
  );
}

function ConvertPlanModal({
  patientId,
  plan,
  saving,
  setSaving,
  onClose,
  onConverted,
}: {
  patientId: string;
  plan: AdvisedPlan;
  saving: boolean;
  setSaving: (value: boolean) => void;
  onClose: () => void;
  onConverted: () => void;
}) {
  // A plan advised from a saved package costs that package's price.
  const totals = advisedPlanTotals(plan);
  const sessions = plan.items.reduce((sum, item) => sum + item.sessions, 0);

  const [paymentPlan, setPaymentPlan] = useState<string>(
    plan.planType === "PACKAGE" ? PAYMENT_PLANS[0] : PAYMENT_PLANS[1],
  );
  const [mode, setMode] = useState<(typeof PAYMENT_MODES)[number]>("UPI");

  const suggested = useCallback(
    (selected: string) => {
      if (selected === "Full payment now") return totals.payable;
      if (selected.startsWith("50%")) return Math.round(totals.payable / 2);
      return Math.round(totals.payable / Math.max(1, sessions));
    },
    [totals.payable, sessions],
  );

  const [amountNow, setAmountNow] = useState(String(suggested(paymentPlan)));

  const convert = async () => {
    setSaving(true);
    try {
      const saved = await convertAdvisedPlan(patientId, plan.id, {
        amountNow: Number(amountNow) || 0,
        paymentMode: mode,
        paymentPlan,
      });
      toast.success(
        `Invoice ${saved.invoiceNumber} generated · ${formatRupees(
          Number(amountNow) || 0,
        )} collected (${mode})`,
      );
      onConverted();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Could not convert this plan",
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      title="Convert to billing"
      subtitle={`${plan.estimateNo} · ${plan.name}`}
      onClose={onClose}
    >
      <table className="w-full text-[0.78125rem]">
        <thead>
          <tr className="text-left text-[0.65625rem] tracking-[.6px] text-[var(--journey-ink-soft)] uppercase">
            <th className="pb-1 font-semibold">Item</th>
            <th className="pb-1 text-right font-semibold">Sessions</th>
            <th className="pb-1 text-right font-semibold">Amount (₹)</th>
          </tr>
        </thead>
        <tbody>
          {plan.items.map((item, index) => (
            <tr
              key={`${item.name}-${index}`}
              className="border-t border-dashed border-[var(--journey-line)]"
            >
              <td className="py-1.5">{item.name}</td>
              <td className="py-1.5 text-right">{item.sessions}</td>
              <td className="journey-mono py-1.5 text-right">
                {(item.sessions * item.rate).toLocaleString("en-IN")}
              </td>
            </tr>
          ))}
          {totals.discountAmount > 0 ? (
            <tr className="border-t border-dashed border-[var(--journey-line)]">
              <td className="py-1.5">
                Discount {Number(plan.discountPercent)}%
              </td>
              <td />
              <td className="journey-mono py-1.5 text-right">
                – {Math.round(totals.discountAmount).toLocaleString("en-IN")}
              </td>
            </tr>
          ) : null}
          {totals.taxAmount > 0 ? (
            <tr className="border-t border-dashed border-[var(--journey-line)]">
              <td className="py-1.5">GST</td>
              <td />
              <td className="journey-mono py-1.5 text-right">
                {Math.round(totals.taxAmount).toLocaleString("en-IN")}
              </td>
            </tr>
          ) : null}
        </tbody>
      </table>

      <div className="mt-2 flex items-center justify-between border-t border-[var(--journey-line)] pt-2">
        <span className="journey-display text-[0.75rem] font-semibold text-[var(--journey-ink-soft)]">
          Payable (incl. GST)
        </span>
        <span className="journey-mono text-[0.9375rem] font-semibold text-[var(--journey-ink)]">
          {formatRupees(totals.payable)}
        </span>
      </div>

      <div className="mt-3 grid gap-3 md:grid-cols-3">
        <Field label="Payment plan">
          <select
            className={inputClass}
            value={paymentPlan}
            onChange={(event) => {
              setPaymentPlan(event.target.value);
              setAmountNow(String(suggested(event.target.value)));
            }}
          >
            {PAYMENT_PLANS.map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Amount now (₹)">
          <input
            type="number"
            min={0}
            className={inputClass}
            value={amountNow}
            onChange={(event) => setAmountNow(event.target.value)}
          />
        </Field>
        <Field label="Mode">
          <select
            className={inputClass}
            value={mode}
            onChange={(event) =>
              setMode(event.target.value as (typeof PAYMENT_MODES)[number])
            }
          >
            {PAYMENT_MODES.map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </select>
        </Field>
      </div>

      {plan.screeningCautions.length ? (
        <p className="mt-3 rounded-[8px] border border-[#e5cf94] bg-[var(--gold-soft)] px-3 py-2 text-[0.71875rem] text-[#7a5c17]">
          ⚑ Screening caution on this plan — the physician&apos;s
          acknowledgement is on the estimate and carries to the procedure
          record. This is not a billing block.
        </p>
      ) : null}

      <p className="mt-2 rounded-[8px] bg-[var(--journey-canvas-deep)] px-3 py-2 text-[0.71875rem] text-[var(--journey-ink-soft)]">
        On convert: an invoice is generated with GST per service
        {plan.planType === "PACKAGE"
          ? ", the package is created with its validity running from purchase"
          : ""}
        , and the plan is locked — later changes are billing adjustments.
      </p>

      <DialogFooter className="mt-3">
        <button type="button" className={buttonClass} onClick={onClose}>
          Cancel
        </button>
        <button
          type="button"
          className={primaryButtonClass}
          disabled={saving}
          onClick={() => void convert()}
        >
          {saving ? (
            <Loader2 className="mr-1 inline h-3 w-3 animate-spin" aria-hidden />
          ) : null}
          Generate invoice &amp; collect
        </button>
      </DialogFooter>
    </Modal>
  );
}
